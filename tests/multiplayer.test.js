import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Server } from 'socket.io';
import { io as ioClient } from 'socket.io-client';
import { GameManager } from '../server/gameManager.js';

function startTestServer() {
  return new Promise((resolve) => {
    const httpServer = http.createServer();
    const io = new Server(httpServer, { cors: { origin: '*' } });
    const gameManager = new GameManager(io);

    io.on('connection', (socket) => {
      socket.on('create-room', (p, ack) => ack?.(gameManager.createRoom(socket, p)));
      socket.on('join-room', (p, ack) => ack?.(gameManager.joinRoom(socket, p)));
      socket.on('update-room-config', (p, ack) => ack?.(gameManager.updateRoomConfig(socket, p)));
      socket.on('start-game', (_p, ack) => ack?.(gameManager.startGame(socket)));
      socket.on('player-shoot', (p, ack) => ack?.(gameManager.handleShoot(socket, p)));
      socket.on('player-reload', (_p, ack) => ack?.(gameManager.handleReload(socket)));
      socket.on('return-to-lobby', (_p, ack) => ack?.(gameManager.returnToLobby(socket)));
      socket.on('leave-room', (_p, ack) => ack?.(gameManager.leaveRoom(socket)));
      socket.on('disconnect', () => gameManager.handleDisconnect(socket));
    });

    httpServer.listen(0, '127.0.0.1', () => {
      const { port } = httpServer.address();
      resolve({ httpServer, io, port, url: `http://127.0.0.1:${port}` });
    });
  });
}

function connectClient(url) {
  return new Promise((resolve, reject) => {
    const client = ioClient(url, { transports: ['websocket'], forceNew: true });
    client.on('connect', () => resolve(client));
    client.on('connect_error', reject);
  });
}

function emitAck(client, event, payload = {}) {
  return new Promise((resolve) => {
    client.emit(event, payload, resolve);
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('Authoritative multiplayer flow: lobby, shooting, reload, elimination, game-over, leave', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.url);
  const c2 = await connectClient(srv.url);
  const c3 = await connectClient(srv.url);

  try {
    const createRes = await emitAck(c1, 'create-room', {
      nickname: 'Alpha',
      config: { maxPlayers: 8, startingHp: 60, damagePerShot: 20, ammoCapacity: 5, matchDurationSec: 300 },
    });
    assert.equal(createRes.ok, true);
    const roomId = createRes.room.roomId;
    assert.equal(roomId.length, 6);

    const joinRes2 = await emitAck(c2, 'join-room', { roomId, nickname: 'Bravo' });
    assert.equal(joinRes2.ok, true);
    assert.equal(joinRes2.room.players.length, 2);
    assert.notEqual(createRes.room.players[0].markerId, joinRes2.room.players[1].markerId);

    const joinRes3 = await emitAck(c3, 'join-room', { roomId, nickname: 'Charlie' });
    assert.equal(joinRes3.ok, true);
    assert.equal(joinRes3.room.players.length, 3);

    // Non-host cannot start match
    const nonHostStart = await emitAck(c2, 'start-game');
    assert.equal(nonHostStart.ok, false);

    // Host configures fast reload & 40 HP
    const cfgRes = await emitAck(c1, 'update-room-config', {
      ammoCapacity: 5,
      startingHp: 40,
      damagePerShot: 20,
      reloadDurationMs: 500,
    });
    assert.equal(cfgRes.ok, true);

    let gameOverPayload = null;
    c1.on('game-over', (payload) => {
      gameOverPayload = payload;
    });

    const startRes = await emitAck(c1, 'start-game');
    assert.equal(startRes.ok, true);
    assert.equal(startRes.room.status, 'playing');

    const p1Id = createRes.playerId;
    const p2Id = joinRes2.playerId;
    const p3Id = joinRes3.playerId;

    // Shot 1 hits Bravo (40 -> 20)
    const s1 = await emitAck(c1, 'player-shoot', { targetPlayerId: p2Id, shotId: 'shot-1' });
    assert.equal(s1.ok, true);
    assert.equal(s1.ammo, 4);
    assert.equal(s1.hit.targetHp, 20);

    // Duplicate shotId rejected
    const dup = await emitAck(c1, 'player-shoot', { targetPlayerId: p2Id, shotId: 'shot-1' });
    assert.equal(dup.ok, false);

    await wait(165);

    // Shot 2 eliminates Bravo (20 -> 0)
    const s2 = await emitAck(c1, 'player-shoot', { targetPlayerId: p2Id, shotId: 'shot-2' });
    assert.equal(s2.ok, true);
    assert.equal(s2.ammo, 3);
    assert.equal(s2.hit.eliminated, true);

    // Eliminated Bravo cannot shoot or reload
    const deadShoot = await emitAck(c2, 'player-shoot', { targetPlayerId: p1Id, shotId: 'dead-1' });
    assert.equal(deadShoot.ok, false);
    const deadReload = await emitAck(c2, 'player-reload');
    assert.equal(deadReload.ok, false);

    // Drain remaining 3 bullets
    for (let i = 3; i <= 5; i += 1) {
      await wait(165);
      const miss = await emitAck(c1, 'player-shoot', { targetPlayerId: null, shotId: `shot-${i}` });
      assert.equal(miss.ok, true);
      assert.equal(miss.ammo, 5 - i);
    }

    await wait(165);

    // Cannot shoot with 0 ammo
    const emptyShoot = await emitAck(c1, 'player-shoot', { targetPlayerId: p3Id, shotId: 'shot-6' });
    assert.equal(emptyShoot.ok, false);

    // Reload & verify cannot shoot while reloading
    const reloadRes = await emitAck(c1, 'player-reload');
    assert.equal(reloadRes.ok, true);
    const duringReload = await emitAck(c1, 'player-shoot', { targetPlayerId: p3Id, shotId: 'shot-7' });
    assert.equal(duringReload.ok, false);

    await wait(600);

    // After reload completes, ammo is restored to 5 and shooting succeeds
    const afterReload = await emitAck(c1, 'player-shoot', { targetPlayerId: p3Id, shotId: 'shot-8' });
    assert.equal(afterReload.ok, true);
    assert.equal(afterReload.ammo, 4);
    assert.equal(afterReload.hit.targetHp, 20);

    // Charlie leaves room -> Alpha is last survivor -> game-over emitted
    await emitAck(c3, 'leave-room');
    await wait(60);

    assert.ok(gameOverPayload, 'Expected game-over payload when only one player remains');
    assert.equal(gameOverPayload.winnerId, p1Id);
    assert.equal(gameOverPayload.status, 'ended');
  } finally {
    c1.disconnect();
    c2.disconnect();
    c3.disconnect();
    await new Promise((r) => srv.httpServer.close(r));
  }
});

test('Reconnection and unexpected disconnect handling', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.url);
  const c2 = await connectClient(srv.url);

  try {
    const createRes = await emitAck(c1, 'create-room', { nickname: 'HostOne' });
    const roomId = createRes.room.roomId;
    const joinRes = await emitAck(c2, 'join-room', { roomId, nickname: 'MobileTwo' });
    assert.equal(joinRes.ok, true);

    // Reconnect c2 with a new socket using sessionToken
    const c2Reconnected = await connectClient(srv.url);
    const reconRes = await emitAck(c2Reconnected, 'join-room', {
      roomId,
      playerId: joinRes.playerId,
      sessionToken: joinRes.sessionToken,
      nickname: 'MobileTwo',
    });
    assert.equal(reconRes.ok, true);
    assert.equal(reconRes.reconnected, true);
    assert.equal(reconRes.room.players.length, 2);

    c2.disconnect();
    c2Reconnected.disconnect();
  } finally {
    c1.disconnect();
    await new Promise((r) => srv.httpServer.close(r));
  }
});
