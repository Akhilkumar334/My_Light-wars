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

test('Authoritative zone & range damage, 25-round default mag, auto-reload, elimination, and game-over', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.url);
  const c2 = await connectClient(srv.url);
  const c3 = await connectClient(srv.url);

  try {
    // Default magazine size is 25
    const createRes = await emitAck(c1, 'create-room', {
      nickname: 'Alpha',
    });
    assert.equal(createRes.ok, true);
    assert.equal(createRes.room.config.ammoCapacity, 25);
    const roomId = createRes.room.roomId;

    const joinRes2 = await emitAck(c2, 'join-room', { roomId, nickname: 'Bravo' });
    assert.equal(joinRes2.ok, true);
    assert.notEqual(createRes.room.players[0].markerId, joinRes2.room.players[1].markerId);

    const joinRes3 = await emitAck(c3, 'join-room', { roomId, nickname: 'Charlie' });
    assert.equal(joinRes3.ok, true);

    // Non-host cannot start match
    const nonHostStart = await emitAck(c2, 'start-game');
    assert.equal(nonHostStart.ok, false);

    // Configure 5-round mag & 100 HP & 500ms reload for fast deterministic test
    const cfgRes = await emitAck(c1, 'update-room-config', {
      ammoCapacity: 5,
      startingHp: 100,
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

    // 1. Bottom hit at close range (1.8m) -> 15 dmg (100 -> 85)
    const s1 = await emitAck(c1, 'player-shoot', {
      targetPlayerId: p2Id,
      hitZone: 'bottom',
      rangeMeters: 1.8,
      shotId: 'shot-1',
    });
    assert.equal(s1.ok, true);
    assert.equal(s1.ammo, 4);
    assert.equal(s1.hit.damage, 15);
    assert.equal(s1.hit.hitZone, 'bottom');
    assert.equal(s1.hit.targetHp, 85);

    // Duplicate shotId rejected
    const dup = await emitAck(c1, 'player-shoot', {
      targetPlayerId: p2Id,
      hitZone: 'head',
      rangeMeters: 1.8,
      shotId: 'shot-1',
    });
    assert.equal(dup.ok, false);

    await wait(165);

    // 2. Middle hit at close range (2.0m) -> 25 dmg (85 -> 60)
    const s2 = await emitAck(c1, 'player-shoot', {
      targetPlayerId: p2Id,
      hitZone: 'middle',
      rangeMeters: 2.0,
      shotId: 'shot-2',
    });
    assert.equal(s2.ok, true);
    assert.equal(s2.hit.damage, 25);
    assert.equal(s2.hit.targetHp, 60);

    await wait(165);

    // 3. Headshot at mid range (4.0m, 0.8x of 50) -> 40 dmg (60 -> 20)
    const s3 = await emitAck(c1, 'player-shoot', {
      targetPlayerId: p2Id,
      hitZone: 'head',
      rangeMeters: 4.0,
      shotId: 'shot-3',
    });
    assert.equal(s3.ok, true);
    assert.equal(s3.hit.damage, 40);
    assert.equal(s3.hit.rangeTier, 'MID');
    assert.equal(s3.hit.targetHp, 20);

    await wait(165);

    // 4. Headshot at close range (1.5m) -> 50 dmg eliminates Bravo (20 -> 0)
    const s4 = await emitAck(c1, 'player-shoot', {
      targetPlayerId: p2Id,
      hitZone: 'head',
      rangeMeters: 1.5,
      shotId: 'shot-4',
    });
    assert.equal(s4.ok, true);
    assert.equal(s4.ammo, 1);
    assert.equal(s4.hit.eliminated, true);

    // Eliminated Bravo cannot shoot or reload
    const deadShoot = await emitAck(c2, 'player-shoot', { targetPlayerId: p1Id, shotId: 'dead-1' });
    assert.equal(deadShoot.ok, false);
    const deadReload = await emitAck(c2, 'player-reload');
    assert.equal(deadReload.ok, false);

    await wait(165);

    // 5. 5th shot hits Charlie at far range (7.0m, 0.6x of 25 = 15) and triggers AUTO-RELOAD
    const s5 = await emitAck(c1, 'player-shoot', {
      targetPlayerId: p3Id,
      hitZone: 'middle',
      rangeMeters: 7.0,
      shotId: 'shot-5',
    });
    assert.equal(s5.ok, true);
    assert.equal(s5.ammo, 0);
    assert.equal(s5.autoReloading, true);
    assert.equal(s5.hit.damage, 15);
    assert.equal(s5.hit.rangeTier, 'FAR');

    await wait(165);

    // Shooting while auto-reloading is blocked
    const duringAutoReload = await emitAck(c1, 'player-shoot', {
      targetPlayerId: p3Id,
      hitZone: 'middle',
      rangeMeters: 2.0,
      shotId: 'shot-6',
    });
    assert.equal(duringAutoReload.ok, false);

    // Wait for auto-reload to finish -> mag #2 with 5 bullets restored
    await wait(450);

    const afterAutoReload = await emitAck(c1, 'player-shoot', {
      targetPlayerId: p3Id,
      hitZone: 'head',
      rangeMeters: 2.0,
      shotId: 'shot-7',
    });
    assert.equal(afterAutoReload.ok, true);
    assert.equal(afterAutoReload.ammo, 4);
    assert.equal(afterAutoReload.magazineNumber, 2);
    assert.equal(afterAutoReload.hit.damage, 50);

    // Charlie leaves room -> Alpha wins -> game-over emitted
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
