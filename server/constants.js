export const DEFAULT_CONFIG = {
  maxPlayers: 8,
  matchDurationSec: 300, // 5 minutes (0 = unlimited)
  damagePerShot: 25, // Base body-shot reference (zone damage: bottom 15, middle 25, head 50)
  startingHp: 100,
  ammoCapacity: 25, // 25 bullets per magazine
  reloadDurationMs: 2000,
  autoReload: true,
  friendlyFire: false,
  gameMode: 'FREE_FOR_ALL',
};

export const HIT_ZONE_DAMAGE = {
  bottom: 15,
  middle: 25,
  head: 50,
};

export const RANGE_TIERS = [
  { maxMeters: 2.5, multiplier: 1.0, label: 'CLOSE' },
  { maxMeters: 5.5, multiplier: 0.8, label: 'MID' },
  { maxMeters: Infinity, multiplier: 0.6, label: 'FAR' },
];

export const SERVER_LIMITS = {
  minPlayersToStart: 2,
  maxPlayersCap: Number(process.env.MAX_PLAYERS_PER_ROOM) || 16,
  minPlayersCap: 2,
  minHp: 20,
  maxHp: 500,
  minDamage: 5,
  maxDamage: 100,
  minAmmo: 5,
  maxAmmo: 100,
  minMatchDurationSec: 0,
  maxMatchDurationSec: 1800,
  minFireIntervalMs: 150,
  disconnectGraceMs: Number(process.env.DISCONNECT_GRACE_MS) || 4000,
};

// Pool of high-contrast ArUco MIP 36h12 marker IDs (0..249 supported)
export const MARKER_POOL = Array.from({ length: 32 }, (_, idx) => idx + 1);
