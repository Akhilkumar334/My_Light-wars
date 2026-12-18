import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { DEFAULT_CONFIG, SERVER_LIMITS } from './constants.js';
import { GameManager } from './gameManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.set('trust proxy', 1);
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    uptime: process.uptime(),
    timestamp: Date.now(),
  });
});

app.get('/api/server-info', (_req, res) => {
  res.json({
    defaultConfig: DEFAULT_CONFIG,
    limits: {
      minPlayersToStart: SERVER_LIMITS.minPlayersToStart,
      minPlayersCap: SERVER_LIMITS.minPlayersCap,
      maxPlayersCap: SERVER_LIMITS.maxPlayersCap,
      minHp: SERVER_LIMITS.minHp,
      maxHp: SERVER_LIMITS.maxHp,
      minDamage: SERVER_LIMITS.minDamage,
      maxDamage: SERVER_LIMITS.maxDamage,
      minAmmo: SERVER_LIMITS.minAmmo,
      maxAmmo: SERVER_LIMITS.maxAmmo,
      minMatchDurationSec: SERVER_LIMITS.minMatchDurationSec,
      maxMatchDurationSec: SERVER_LIMITS.maxMatchDurationSec,
    },
  });
});

let server;
const sslKeyPath = process.env.SSL_KEY_PATH;
const sslCertPath = process.env.SSL_CERT_PATH;

if (sslKeyPath && sslCertPath && fs.existsSync(sslKeyPath) && fs.existsSync(sslCertPath)) {
  server = https.createServer(
    {
      key: fs.readFileSync(sslKeyPath),
      cert: fs.readFileSync(sslCertPath),
    },
    app
  );
  console.log('[LightWars] HTTPS server enabled using SSL certificates');
} else {
  server = http.createServer(app);
}

const io = new Server(server, {
  cors: {
    origin: true,
    credentials: true,
  },
  pingInterval: 10000,
  pingTimeout: 8000,
});

const gameManager = new GameManager(io);

io.on('connection', (socket) => {
  socket.on('create-room', (payload, ack) => {
    const res = gameManager.createRoom(socket, payload);
    if (typeof ack === 'function') ack(res);
  });

  socket.on('join-room', (payload, ack) => {
    const res = gameManager.joinRoom(socket, payload);
    if (typeof ack === 'function') ack(res);
  });

  socket.on('update-room-config', (payload, ack) => {
    const res = gameManager.updateRoomConfig(socket, payload);
    if (typeof ack === 'function') ack(res);
  });

  socket.on('start-game', (_payload, ack) => {
    const res = gameManager.startGame(socket);
    if (typeof ack === 'function') ack(res);
  });

  socket.on('player-shoot', (payload, ack) => {
    const res = gameManager.handleShoot(socket, payload);
    if (typeof ack === 'function') ack(res);
  });

  socket.on('player-reload', (_payload, ack) => {
    const res = gameManager.handleReload(socket);
    if (typeof ack === 'function') ack(res);
  });

  socket.on('return-to-lobby', (_payload, ack) => {
    const res = gameManager.returnToLobby(socket);
    if (typeof ack === 'function') ack(res);
  });

  socket.on('leave-room', (_payload, ack) => {
    const res = gameManager.leaveRoom(socket);
    if (typeof ack === 'function') ack(res);
  });

  socket.on('disconnect', () => {
    gameManager.handleDisconnect(socket);
  });
});

if (fs.existsSync(DIST_DIR) && process.env.NODE_ENV !== 'development') {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

server.listen(PORT, HOST, () => {
  const protocol = sslKeyPath && sslCertPath ? 'https' : 'http';
  console.log(`[LightWars] Server running at ${protocol}://${HOST}:${PORT}`);
});
