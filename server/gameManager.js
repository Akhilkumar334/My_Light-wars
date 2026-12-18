import crypto from 'node:crypto';
import {
  DEFAULT_CONFIG,
  HIT_ZONE_DAMAGE,
  MARKER_POOL,
  RANGE_TIERS,
  SERVER_LIMITS,
} from './constants.js';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function clamp(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizeNickname(name) {
  const cleaned = String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 18);
  return cleaned || `Player-${Math.floor(100 + Math.random() * 900)}`;
}

export class GameManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.socketToSession = new Map(); // socket.id -> { roomId, playerId }
  }

  generateRoomCode() {
    let code = '';
    do {
      code = Array.from({ length: 6 }, () => {
        const idx = crypto.randomInt(0, ROOM_CODE_CHARS.length);
        return ROOM_CODE_CHARS[idx];
      }).join('');
    } while (this.rooms.has(code));
    return code;
  }

  allocateMarkerId(room) {
    const used = new Set(Array.from(room.players.values()).map((p) => p.markerId));
    for (const id of MARKER_POOL) {
      if (!used.has(id)) return id;
    }
    let next = 33;
    while (used.has(next)) next += 1;
    return next;
  }

  serializePlayer(p) {
    return {
      id: p.id,
      nickname: p.nickname,
      markerId: p.markerId,
      hp: p.hp,
      maxHp: p.maxHp,
      ammo: p.ammo,
      maxAmmo: p.maxAmmo,
      magazineNumber: p.magazineNumber,
      kills: p.kills,
      deaths: p.deaths,
      damageDealt: p.damageDealt,
      shotsFired: p.shotsFired,
      shotsHit: p.shotsHit,
      alive: p.alive,
      reloading: p.reloading,
      reloadEndTime: p.reloadEndTime,
      connected: p.connected,
    };
  }

  serializeRoom(room) {
    const players = Array.from(room.players.values()).map((p) => this.serializePlayer(p));
    const aliveCount = players.filter((p) => p.alive && p.connected).length;
    return {
      roomId: room.roomId,
      hostId: room.hostId,
      status: room.status,
      config: { ...room.config },
      players,
      aliveCount,
      startedAt: room.startedAt,
      endsAt: room.endsAt,
      serverTime: Date.now(),
      winnerId: room.winnerId,
      endReason: room.endReason,
    };
  }

  broadcastRoomState(room) {
    this.io.to(room.roomId).emit('game-state-update', this.serializeRoom(room));
  }

  createPlayerRecord({ id, socketId, nickname, markerId, config }) {
    return {
      id: id || crypto.randomUUID(),
      sessionToken: crypto.randomUUID(),
      socketId,
      nickname: sanitizeNickname(nickname),
      markerId,
      hp: config.startingHp,
      maxHp: config.startingHp,
      ammo: config.ammoCapacity,
      maxAmmo: config.ammoCapacity,
      magazineNumber: 1,
      kills: 0,
      deaths: 0,
      damageDealt: 0,
      shotsFired: 0,
      shotsHit: 0,
      alive: true,
      reloading: false,
      reloadEndTime: 0,
      lastShotTime: 0,
      recentShotIds: new Set(),
      reloadTimer: null,
      disconnectTimer: null,
      connected: true,
    };
  }

  clearPlayerTimers(player) {
    if (player.reloadTimer) {
      clearTimeout(player.reloadTimer);
      player.reloadTimer = null;
    }
    if (player.disconnectTimer) {
      clearTimeout(player.disconnectTimer);
      player.disconnectTimer = null;
    }
  }

  clearRoomTimers(room) {
    if (room.matchTimer) {
      clearTimeout(room.matchTimer);
      room.matchTimer = null;
    }
    for (const player of room.players.values()) {
      this.clearPlayerTimers(player);
    }
  }

  createRoom(socket, payload = {}) {
    // Leave any prior room attached to this socket
    this.leaveRoom(socket, { silentIfMissing: true });

    const config = {
      ...DEFAULT_CONFIG,
      maxPlayers: clamp(
        payload.config?.maxPlayers,
        SERVER_LIMITS.minPlayersCap,
        SERVER_LIMITS.maxPlayersCap,
        DEFAULT_CONFIG.maxPlayers
      ),
      matchDurationSec: clamp(
        payload.config?.matchDurationSec,
        SERVER_LIMITS.minMatchDurationSec,
        SERVER_LIMITS.maxMatchDurationSec,
        DEFAULT_CONFIG.matchDurationSec
      ),
      damagePerShot: clamp(
        payload.config?.damagePerShot,
        SERVER_LIMITS.minDamage,
        SERVER_LIMITS.maxDamage,
        DEFAULT_CONFIG.damagePerShot
      ),
      startingHp: clamp(
        payload.config?.startingHp,
        SERVER_LIMITS.minHp,
        SERVER_LIMITS.maxHp,
        DEFAULT_CONFIG.startingHp
      ),
      ammoCapacity: clamp(
        payload.config?.ammoCapacity,
        SERVER_LIMITS.minAmmo,
        SERVER_LIMITS.maxAmmo,
        DEFAULT_CONFIG.ammoCapacity
      ),
    };

    const roomId = this.generateRoomCode();
    const room = {
      roomId,
      hostId: null,
      status: 'lobby',
      config,
      players: new Map(),
      startedAt: null,
      endsAt: null,
      matchTimer: null,
      winnerId: null,
      endReason: null,
    };

    const markerId = this.allocateMarkerId(room);
    const hostPlayer = this.createPlayerRecord({
      socketId: socket.id,
      nickname: payload.nickname,
      markerId,
      config,
    });

    room.hostId = hostPlayer.id;
    room.players.set(hostPlayer.id, hostPlayer);
    this.rooms.set(roomId, room);

    socket.join(roomId);
    this.socketToSession.set(socket.id, { roomId, playerId: hostPlayer.id });

    return {
      ok: true,
      playerId: hostPlayer.id,
      sessionToken: hostPlayer.sessionToken,
      room: this.serializeRoom(room),
    };
  }

  joinRoom(socket, payload = {}) {
    const roomId = String(payload.roomId || '')
      .trim()
      .toUpperCase();
    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, error: 'Room not found. Check the room code and try again.' };
    }

    // Handle reconnection if sessionToken matches an existing player in this room
    if (payload.playerId && payload.sessionToken) {
      const existing = room.players.get(payload.playerId);
      if (existing && existing.sessionToken === payload.sessionToken) {
        if (existing.disconnectTimer) {
          clearTimeout(existing.disconnectTimer);
          existing.disconnectTimer = null;
        }
        // Remove old socket mapping if any
        if (existing.socketId && existing.socketId !== socket.id) {
          this.socketToSession.delete(existing.socketId);
        }
        existing.socketId = socket.id;
        existing.connected = true;
        if (payload.nickname) {
          existing.nickname = sanitizeNickname(payload.nickname);
        }
        socket.join(roomId);
        this.socketToSession.set(socket.id, { roomId, playerId: existing.id });

        this.io.to(roomId).emit('player-joined', {
          player: this.serializePlayer(existing),
          reconnected: true,
        });
        this.broadcastRoomState(room);

        return {
          ok: true,
          reconnected: true,
          playerId: existing.id,
          sessionToken: existing.sessionToken,
          room: this.serializeRoom(room),
        };
      }
    }

    if (room.status !== 'lobby') {
      return { ok: false, error: 'Match already in progress in this room.' };
    }

    if (room.players.size >= room.config.maxPlayers) {
      return {
        ok: false,
        error: `Room is full (${room.config.maxPlayers}/${room.config.maxPlayers} players).`,
      };
    }

    this.leaveRoom(socket, { silentIfMissing: true });

    const markerId = this.allocateMarkerId(room);
    const player = this.createPlayerRecord({
      socketId: socket.id,
      nickname: payload.nickname,
      markerId,
      config: room.config,
    });

    room.players.set(player.id, player);
    socket.join(roomId);
    this.socketToSession.set(socket.id, { roomId, playerId: player.id });

    this.io.to(roomId).emit('player-joined', {
      player: this.serializePlayer(player),
      reconnected: false,
    });
    this.broadcastRoomState(room);

    return {
      ok: true,
      reconnected: false,
      playerId: player.id,
      sessionToken: player.sessionToken,
      room: this.serializeRoom(room),
    };
  }

  updateRoomConfig(socket, payload = {}) {
    const session = this.socketToSession.get(socket.id);
    if (!session) return { ok: false, error: 'Not in a room.' };

    const room = this.rooms.get(session.roomId);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.hostId !== session.playerId) {
      return { ok: false, error: 'Only the host can change match settings.' };
    }
    if (room.status !== 'lobby') {
      return { ok: false, error: 'Cannot change settings after the match has started.' };
    }

    const minMaxPlayers = Math.max(SERVER_LIMITS.minPlayersCap, room.players.size);
    room.config = {
      ...room.config,
      maxPlayers: clamp(
        payload.maxPlayers,
        minMaxPlayers,
        SERVER_LIMITS.maxPlayersCap,
        room.config.maxPlayers
      ),
      matchDurationSec: clamp(
        payload.matchDurationSec,
        SERVER_LIMITS.minMatchDurationSec,
        SERVER_LIMITS.maxMatchDurationSec,
        room.config.matchDurationSec
      ),
      damagePerShot: clamp(
        payload.damagePerShot,
        SERVER_LIMITS.minDamage,
        SERVER_LIMITS.maxDamage,
        room.config.damagePerShot
      ),
      startingHp: clamp(
        payload.startingHp,
        SERVER_LIMITS.minHp,
        SERVER_LIMITS.maxHp,
        room.config.startingHp
      ),
      ammoCapacity: clamp(
        payload.ammoCapacity,
        SERVER_LIMITS.minAmmo,
        SERVER_LIMITS.maxAmmo,
        room.config.ammoCapacity
      ),
      reloadDurationMs: clamp(
        payload.reloadDurationMs,
        500,
        5000,
        room.config.reloadDurationMs
      ),
    };

    for (const p of room.players.values()) {
      p.hp = room.config.startingHp;
      p.maxHp = room.config.startingHp;
      p.ammo = room.config.ammoCapacity;
      p.maxAmmo = room.config.ammoCapacity;
    }

    this.broadcastRoomState(room);
    return { ok: true, config: room.config };
  }

  startGame(socket) {
    const session = this.socketToSession.get(socket.id);
    if (!session) return { ok: false, error: 'Not in a room.' };

    const room = this.rooms.get(session.roomId);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.hostId !== session.playerId) {
      return { ok: false, error: 'Only the host can start the match.' };
    }
    if (room.status === 'playing') {
      return { ok: false, error: 'Match is already in progress.' };
    }

    // Remove disconnected players before starting
    for (const [id, p] of room.players.entries()) {
      if (!p.connected) {
        this.clearPlayerTimers(p);
        room.players.delete(id);
      }
    }

    if (room.players.size < SERVER_LIMITS.minPlayersToStart) {
      return {
        ok: false,
        error: `Need at least ${SERVER_LIMITS.minPlayersToStart} connected players to start.`,
      };
    }

    this.clearRoomTimers(room);

    for (const p of room.players.values()) {
      p.hp = room.config.startingHp;
      p.maxHp = room.config.startingHp;
      p.ammo = room.config.ammoCapacity;
      p.maxAmmo = room.config.ammoCapacity;
      p.magazineNumber = 1;
      p.kills = 0;
      p.deaths = 0;
      p.damageDealt = 0;
      p.shotsFired = 0;
      p.shotsHit = 0;
      p.alive = true;
      p.reloading = false;
      p.reloadEndTime = 0;
      p.lastShotTime = 0;
      p.recentShotIds.clear();
    }

    const now = Date.now();
    room.status = 'playing';
    room.startedAt = now;
    room.winnerId = null;
    room.endReason = null;
    room.endsAt =
      room.config.matchDurationSec > 0 ? now + room.config.matchDurationSec * 1000 : null;

    if (room.endsAt) {
      room.matchTimer = setTimeout(() => {
        this.finishMatchByTimer(room);
      }, room.config.matchDurationSec * 1000);
    }

    const serialized = this.serializeRoom(room);
    this.io.to(room.roomId).emit('start-game', serialized);
    this.broadcastRoomState(room);

    return { ok: true, room: serialized };
  }

  computeShotDamage(hitZone, rangeMeters) {
    const zone = Object.prototype.hasOwnProperty.call(HIT_ZONE_DAMAGE, hitZone)
      ? hitZone
      : 'middle';
    const baseDamage = HIT_ZONE_DAMAGE[zone];
    const parsedRange = Number(rangeMeters);
    const safeRange = Number.isFinite(parsedRange)
      ? Math.min(25, Math.max(0.5, Math.round(parsedRange * 10) / 10))
      : 2.0;

    const tier =
      RANGE_TIERS.find((t) => safeRange <= t.maxMeters) || RANGE_TIERS[RANGE_TIERS.length - 1];
    const damage = Math.max(1, Math.round(baseDamage * tier.multiplier));

    return {
      damage,
      hitZone: zone,
      rangeMeters: safeRange,
      rangeTier: tier.label,
    };
  }

  beginReload(room, player) {
    player.reloading = true;
    player.reloadEndTime = Date.now() + room.config.reloadDurationMs;

    if (player.reloadTimer) clearTimeout(player.reloadTimer);
    player.reloadTimer = setTimeout(() => {
      player.reloadTimer = null;
      if (room.status !== 'playing' || !player.alive) return;
      player.ammo = player.maxAmmo;
      player.magazineNumber += 1;
      player.reloading = false;
      player.reloadEndTime = 0;
      this.broadcastRoomState(room);
    }, room.config.reloadDurationMs);
  }

  handleShoot(socket, payload = {}) {
    const session = this.socketToSession.get(socket.id);
    if (!session) return { ok: false, error: 'Not in a room.' };

    const room = this.rooms.get(session.roomId);
    if (!room || room.status !== 'playing') {
      return { ok: false, error: 'Match is not active.' };
    }

    const shooter = room.players.get(session.playerId);
    if (!shooter || !shooter.connected || !shooter.alive) {
      return { ok: false, error: 'Eliminated players cannot shoot.' };
    }

    const now = Date.now();

    // Auto-complete reload if timer already elapsed
    if (shooter.reloading && now >= shooter.reloadEndTime) {
      shooter.reloading = false;
      shooter.reloadEndTime = 0;
      shooter.ammo = shooter.maxAmmo;
      shooter.magazineNumber += 1;
    }

    if (shooter.reloading) {
      return { ok: false, error: 'Cannot shoot while reloading.' };
    }

    const shotId = payload.shotId ? String(payload.shotId) : null;
    if (shotId) {
      if (shooter.recentShotIds.has(shotId)) {
        return { ok: false, error: 'Duplicate shot ignored.' };
      }
      shooter.recentShotIds.add(shotId);
      if (shooter.recentShotIds.size > 60) {
        const oldest = shooter.recentShotIds.values().next().value;
        shooter.recentShotIds.delete(oldest);
      }
    }

    if (now - shooter.lastShotTime < SERVER_LIMITS.minFireIntervalMs) {
      return { ok: false, error: 'Fire rate limit exceeded.' };
    }

    if (shooter.ammo <= 0) {
      if (room.config.autoReload !== false) {
        this.beginReload(room, shooter);
        this.broadcastRoomState(room);
      }
      return { ok: false, error: 'Magazine empty. Auto-reloading...' };
    }

    shooter.ammo -= 1;
    shooter.shotsFired += 1;
    shooter.lastShotTime = now;

    // Resolve target authoritatively by targetPlayerId or markerId within this room
    let target = null;
    if (payload.targetPlayerId) {
      target = room.players.get(String(payload.targetPlayerId)) || null;
    } else if (payload.markerId !== undefined && payload.markerId !== null) {
      const targetMarker = Number(payload.markerId);
      for (const candidate of room.players.values()) {
        if (candidate.markerId === targetMarker) {
          target = candidate;
          break;
        }
      }
    }

    let hitResult = null;
    if (target && target.id !== shooter.id && target.alive && target.connected) {
      const shotCalc = this.computeShotDamage(payload.hitZone, payload.rangeMeters);
      const actualDamage = Math.min(target.hp, shotCalc.damage);
      target.hp = Math.max(0, target.hp - shotCalc.damage);
      shooter.shotsHit += 1;
      shooter.damageDealt += actualDamage;

      const eliminated = target.hp === 0;
      if (eliminated) {
        target.alive = false;
        target.deaths += 1;
        target.reloading = false;
        target.reloadEndTime = 0;
        if (target.reloadTimer) {
          clearTimeout(target.reloadTimer);
          target.reloadTimer = null;
        }
        shooter.kills += 1;
      }

      hitResult = {
        shooterId: shooter.id,
        shooterNickname: shooter.nickname,
        targetId: target.id,
        targetNickname: target.nickname,
        damage: actualDamage,
        hitZone: shotCalc.hitZone,
        rangeMeters: shotCalc.rangeMeters,
        rangeTier: shotCalc.rangeTier,
        targetHp: target.hp,
        targetMaxHp: target.maxHp,
        eliminated,
      };

      this.io.to(room.roomId).emit('player-hit', hitResult);
      this.io.to(room.roomId).emit('player-damaged', {
        targetId: target.id,
        attackerId: shooter.id,
        attackerNickname: shooter.nickname,
        damage: actualDamage,
        hitZone: shotCalc.hitZone,
        rangeMeters: shotCalc.rangeMeters,
        rangeTier: shotCalc.rangeTier,
        hp: target.hp,
        maxHp: target.maxHp,
      });

      if (eliminated) {
        this.io.to(room.roomId).emit('player-eliminated', {
          targetId: target.id,
          targetNickname: target.nickname,
          killerId: shooter.id,
          killerNickname: shooter.nickname,
          reason: 'eliminated',
        });
      }
    }

    // Automatically trigger reload when magazine hits 0
    let autoReloading = false;
    if (shooter.ammo === 0 && shooter.alive && room.config.autoReload !== false) {
      this.beginReload(room, shooter);
      autoReloading = true;
    }

    this.broadcastRoomState(room);

    if (hitResult?.eliminated) {
      this.checkMatchEnd(room);
    }

    return {
      ok: true,
      ammo: shooter.ammo,
      magazineNumber: shooter.magazineNumber,
      autoReloading,
      hit: hitResult,
    };
  }

  handleReload(socket) {
    const session = this.socketToSession.get(socket.id);
    if (!session) return { ok: false, error: 'Not in a room.' };

    const room = this.rooms.get(session.roomId);
    if (!room || room.status !== 'playing') {
      return { ok: false, error: 'Match is not active.' };
    }

    const player = room.players.get(session.playerId);
    if (!player || !player.connected || !player.alive) {
      return { ok: false, error: 'Eliminated players cannot reload.' };
    }

    if (player.reloading) {
      return { ok: false, error: 'Already reloading.' };
    }

    if (player.ammo >= player.maxAmmo) {
      return { ok: false, error: 'Magazine is already full.' };
    }

    this.beginReload(room, player);
    this.broadcastRoomState(room);
    return { ok: true, reloadDurationMs: room.config.reloadDurationMs };
  }

  checkMatchEnd(room) {
    if (room.status !== 'playing') return false;
    const aliveConnected = Array.from(room.players.values()).filter(
      (p) => p.alive && p.connected
    );

    if (aliveConnected.length <= 1) {
      const winner = aliveConnected[0] || this.pickTopPlayer(room);
      this.endMatch(room, winner?.id || null, 'last-survivor');
      return true;
    }
    return false;
  }

  finishMatchByTimer(room) {
    if (room.status !== 'playing') return;
    const winner = this.pickTopPlayer(room);
    this.endMatch(room, winner?.id || null, 'time-expired');
  }

  pickTopPlayer(room) {
    const candidates = Array.from(room.players.values());
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
      return b.hp - a.hp;
    });
    return candidates[0];
  }

  endMatch(room, winnerId, endReason) {
    if (room.status === 'ended') return;
    this.clearRoomTimers(room);
    room.status = 'ended';
    room.winnerId = winnerId;
    room.endReason = endReason;

    const payload = {
      ...this.serializeRoom(room),
      winner: winnerId ? this.serializePlayer(room.players.get(winnerId)) : null,
      standings: Array.from(room.players.values())
        .map((p) => this.serializePlayer(p))
        .sort((a, b) => {
          if (a.id === winnerId) return -1;
          if (b.id === winnerId) return 1;
          if (b.kills !== a.kills) return b.kills - a.kills;
          return b.damageDealt - a.damageDealt;
        }),
    };

    this.io.to(room.roomId).emit('game-over', payload);
    this.broadcastRoomState(room);
  }

  returnToLobby(socket) {
    const session = this.socketToSession.get(socket.id);
    if (!session) return { ok: false, error: 'Not in a room.' };

    const room = this.rooms.get(session.roomId);
    if (!room) return { ok: false, error: 'Room not found.' };

    if (room.hostId !== session.playerId) {
      return { ok: false, error: 'Only the host can reset the room to lobby.' };
    }

    this.clearRoomTimers(room);
    room.status = 'lobby';
    room.startedAt = null;
    room.endsAt = null;
    room.winnerId = null;
    room.endReason = null;

    for (const [id, p] of room.players.entries()) {
      if (!p.connected) {
        room.players.delete(id);
      } else {
        p.hp = room.config.startingHp;
        p.maxHp = room.config.startingHp;
        p.ammo = room.config.ammoCapacity;
        p.maxAmmo = room.config.ammoCapacity;
        p.magazineNumber = 1;
        p.kills = 0;
        p.deaths = 0;
        p.damageDealt = 0;
        p.shotsFired = 0;
        p.shotsHit = 0;
        p.alive = true;
        p.reloading = false;
        p.reloadEndTime = 0;
      }
    }

    this.broadcastRoomState(room);
    return { ok: true, room: this.serializeRoom(room) };
  }

  reassignHostIfNeeded(room) {
    if (room.players.has(room.hostId) && room.players.get(room.hostId).connected) {
      return;
    }
    for (const p of room.players.values()) {
      if (p.connected) {
        room.hostId = p.id;
        return;
      }
    }
    const first = room.players.values().next().value;
    room.hostId = first ? first.id : null;
  }

  leaveRoom(socket, { silentIfMissing = false } = {}) {
    const session = this.socketToSession.get(socket.id);
    if (!session) {
      return silentIfMissing ? { ok: true } : { ok: false, error: 'Not in a room.' };
    }

    this.socketToSession.delete(socket.id);
    socket.leave(session.roomId);

    const room = this.rooms.get(session.roomId);
    if (!room) return { ok: true };

    const player = room.players.get(session.playerId);
    if (!player) return { ok: true };

    this.clearPlayerTimers(player);
    const wasAlive = player.alive;
    player.connected = false;

    if (room.status === 'lobby' || room.status === 'ended') {
      room.players.delete(player.id);
    } else if (room.status === 'playing') {
      player.alive = false;
      if (wasAlive) {
        this.io.to(room.roomId).emit('player-eliminated', {
          targetId: player.id,
          targetNickname: player.nickname,
          killerId: null,
          killerNickname: null,
          reason: 'left',
        });
      }
    }

    this.io.to(room.roomId).emit('player-left', {
      playerId: player.id,
      nickname: player.nickname,
      permanent: true,
    });

    const connectedCount = Array.from(room.players.values()).filter((p) => p.connected).length;
    if (connectedCount === 0) {
      this.clearRoomTimers(room);
      this.rooms.delete(room.roomId);
      return { ok: true };
    }

    this.reassignHostIfNeeded(room);
    this.broadcastRoomState(room);

    if (room.status === 'playing') {
      this.checkMatchEnd(room);
    }

    return { ok: true };
  }

  handleDisconnect(socket) {
    const session = this.socketToSession.get(socket.id);
    if (!session) return;

    this.socketToSession.delete(socket.id);
    const room = this.rooms.get(session.roomId);
    if (!room) return;

    const player = room.players.get(session.playerId);
    if (!player) return;

    player.connected = false;
    this.io.to(room.roomId).emit('player-left', {
      playerId: player.id,
      nickname: player.nickname,
      permanent: false,
    });

    this.reassignHostIfNeeded(room);
    this.broadcastRoomState(room);

    if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
    player.disconnectTimer = setTimeout(() => {
      player.disconnectTimer = null;
      if (player.connected) return;

      if (room.status === 'lobby' || room.status === 'ended') {
        room.players.delete(player.id);
      } else if (room.status === 'playing' && player.alive) {
        player.alive = false;
        this.io.to(room.roomId).emit('player-eliminated', {
          targetId: player.id,
          targetNickname: player.nickname,
          killerId: null,
          killerNickname: null,
          reason: 'disconnected',
        });
      }

      const remainingConnected = Array.from(room.players.values()).filter(
        (p) => p.connected
      ).length;

      if (remainingConnected === 0) {
        this.clearRoomTimers(room);
        this.rooms.delete(room.roomId);
        return;
      }

      this.reassignHostIfNeeded(room);
      this.broadcastRoomState(room);

      if (room.status === 'playing') {
        this.checkMatchEnd(room);
      }
    }, SERVER_LIMITS.disconnectGraceMs);
  }
}
