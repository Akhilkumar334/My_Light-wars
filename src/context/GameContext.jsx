import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { socketService } from '../services/socket.js';
import { soundEngine } from '../services/sound.js';
import {
  listVideoCameras,
  requestCameraStream,
  stopCameraStream,
  formatCameraError,
} from '../services/camera.js';

const GameContext = createContext(null);

const SETTINGS_KEY = 'lightwars_settings_v1';
const SESSION_KEY = 'lightwars_session_v1';

const DEFAULT_SETTINGS = {
  nickname: '',
  soundEnabled: true,
  vibrationEnabled: true,
  cameraQuality: 'balanced',
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSession(session) {
  try {
    if (!session) {
      sessionStorage.removeItem(SESSION_KEY);
    } else {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function GameProvider({ children }) {
  const [screen, setScreen] = useState('home'); // 'home' | 'lobby' | 'camera' | 'gameplay'
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [settings, setSettingsState] = useState(loadSettings);
  const [room, setRoom] = useState(null);
  const [playerId, setPlayerId] = useState(null);
  const [gameOverData, setGameOverData] = useState(null);
  const [killFeed, setKillFeed] = useState([]);
  const [lastHitEvent, setLastHitEvent] = useState(null);
  const [lastDamageEvent, setLastDamageEvent] = useState(null);

  // Camera state
  const [cameraStream, setCameraStream] = useState(null);
  const [cameraError, setCameraError] = useState(null);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [facingMode, setFacingMode] = useState('environment');
  const [availableCameras, setAvailableCameras] = useState([]);
  const [activeDeviceId, setActiveDeviceId] = useState(null);

  const cameraStreamRef = useRef(null);
  const playerIdRef = useRef(null);
  const screenRef = useRef(screen);
  const settingsRef = useRef(settings);

  playerIdRef.current = playerId;
  screenRef.current = screen;
  settingsRef.current = settings;

  const updateSettings = useCallback((patch) => {
    setSettingsState((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      soundEngine.setEnabled(next.soundEnabled);
      return next;
    });
  }, []);

  useEffect(() => {
    soundEngine.setEnabled(settings.soundEnabled);
  }, [settings.soundEnabled]);

  const pushKillFeed = useCallback((text, tone = 'info') => {
    const item = { id: `${Date.now()}-${Math.random()}`, text, tone };
    setKillFeed((prev) => [item, ...prev].slice(0, 4));
  }, []);

  const releaseCamera = useCallback(() => {
    if (cameraStreamRef.current) {
      stopCameraStream(cameraStreamRef.current);
      cameraStreamRef.current = null;
      setCameraStream(null);
    }
  }, []);

  const acquireCamera = useCallback(
    async ({ targetFacing = facingMode, targetDeviceId = null } = {}) => {
      setCameraLoading(true);
      setCameraError(null);
      releaseCamera();

      try {
        const stream = await requestCameraStream({
          facingMode: targetFacing,
          deviceId: targetDeviceId,
          quality: settingsRef.current.cameraQuality,
        });

        cameraStreamRef.current = stream;
        setCameraStream(stream);

        const tracks = stream.getVideoTracks();
        const trackSettings = tracks[0]?.getSettings?.() || {};
        if (trackSettings.deviceId) {
          setActiveDeviceId(trackSettings.deviceId);
        }
        if (trackSettings.facingMode) {
          setFacingMode(trackSettings.facingMode);
        }

        const cameras = await listVideoCameras();
        setAvailableCameras(cameras);
        setCameraLoading(false);
        return { ok: true, stream };
      } catch (err) {
        const msg = formatCameraError(err);
        setCameraError(msg);
        setCameraLoading(false);
        return { ok: false, error: msg };
      }
    },
    [facingMode, releaseCamera]
  );

  const switchCamera = useCallback(async () => {
    if (availableCameras.length > 1 && activeDeviceId) {
      const idx = availableCameras.findIndex((c) => c.deviceId === activeDeviceId);
      const nextCam = availableCameras[(idx + 1) % availableCameras.length];
      return await acquireCamera({ targetDeviceId: nextCam.deviceId });
    }
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    return await acquireCamera({ targetFacing: nextFacing });
  }, [acquireCamera, activeDeviceId, availableCameras, facingMode]);

  // Handle OS camera interruption on tab switch
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (screenRef.current !== 'gameplay' && screenRef.current !== 'camera') return;
      const stream = cameraStreamRef.current;
      const track = stream?.getVideoTracks?.()[0];
      if (!stream || !track || track.readyState === 'ended') {
        acquireCamera({ targetFacing: facingMode, targetDeviceId: activeDeviceId });
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [acquireCamera, activeDeviceId, facingMode]);

  // Socket connection & authoritative event subscriptions
  useEffect(() => {
    const socket = socketService.connect();

    const onConnect = async () => {
      setConnectionStatus('connected');
      const saved = loadSession();
      if (saved?.roomId && saved?.playerId && saved?.sessionToken) {
        const res = await socketService.emitAck('join-room', {
          roomId: saved.roomId,
          playerId: saved.playerId,
          sessionToken: saved.sessionToken,
          nickname: settingsRef.current.nickname,
        });
        if (res.ok && res.room) {
          setRoom(res.room);
          setPlayerId(res.playerId);
          if (res.room.status === 'playing') {
            setScreen((curr) => (curr === 'gameplay' ? 'gameplay' : 'camera'));
          } else {
            setScreen((curr) => (curr === 'home' ? 'lobby' : curr));
          }
        } else {
          saveSession(null);
        }
      }
    };

    const onDisconnect = () => {
      setConnectionStatus('disconnected');
    };

    const onConnectError = () => {
      setConnectionStatus('disconnected');
    };

    const onGameStateUpdate = (nextRoom) => {
      setRoom(nextRoom);
      if (nextRoom?.status === 'lobby' && screenRef.current === 'gameplay') {
        setGameOverData(null);
        releaseCamera();
        setScreen('lobby');
      }
    };

    const onStartGame = (nextRoom) => {
      setRoom(nextRoom);
      setGameOverData(null);
      setKillFeed([]);
      // If camera is already active from Screen 3, jump straight to gameplay; otherwise ask permission
      const hasLiveCam = Boolean(
        cameraStreamRef.current?.getVideoTracks?.().some((t) => t.readyState === 'live')
      );
      setScreen(hasLiveCam ? 'gameplay' : 'camera');
    };

    const onPlayerJoined = ({ player, reconnected }) => {
      if (player) {
        pushKillFeed(
          `${player.nickname} ${reconnected ? 'reconnected' : 'joined the arena'}`,
          'info'
        );
      }
    };

    const onPlayerLeft = ({ nickname, permanent }) => {
      if (nickname) {
        pushKillFeed(
          `${nickname} ${permanent ? 'left the match' : 'lost connection'}`,
          'warn'
        );
      }
    };

    const onPlayerHit = (hit) => {
      if (hit.shooterId === playerIdRef.current) {
        soundEngine.playHitConfirm();
        setLastHitEvent({ ...hit, at: Date.now() });
      }
    };

    const onPlayerDamaged = (dmg) => {
      if (dmg.targetId === playerIdRef.current) {
        soundEngine.playDamage();
        if (settingsRef.current.vibrationEnabled && navigator.vibrate) {
          navigator.vibrate([70, 40, 70]);
        }
        setLastDamageEvent({ ...dmg, at: Date.now() });
      }
    };

    const onPlayerEliminated = (elim) => {
      if (elim.targetId === playerIdRef.current) {
        soundEngine.playElimination();
        if (settingsRef.current.vibrationEnabled && navigator.vibrate) {
          navigator.vibrate([160, 60, 220]);
        }
      }
      if (elim.killerNickname) {
        pushKillFeed(`${elim.killerNickname} eliminated ${elim.targetNickname}`, 'elim');
      } else {
        pushKillFeed(`${elim.targetNickname} was eliminated (${elim.reason})`, 'elim');
      }
    };

    const onGameOver = (payload) => {
      setGameOverData(payload);
      if (payload?.winnerId === playerIdRef.current) {
        soundEngine.playVictory();
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on('game-state-update', onGameStateUpdate);
    socket.on('start-game', onStartGame);
    socket.on('player-joined', onPlayerJoined);
    socket.on('player-left', onPlayerLeft);
    socket.on('player-hit', onPlayerHit);
    socket.on('player-damaged', onPlayerDamaged);
    socket.on('player-eliminated', onPlayerEliminated);
    socket.on('game-over', onGameOver);

    if (socket.connected) {
      onConnect();
    }

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('game-state-update', onGameStateUpdate);
      socket.off('start-game', onStartGame);
      socket.off('player-joined', onPlayerJoined);
      socket.off('player-left', onPlayerLeft);
      socket.off('player-hit', onPlayerHit);
      socket.off('player-damaged', onPlayerDamaged);
      socket.off('player-eliminated', onPlayerEliminated);
      socket.off('game-over', onGameOver);
    };
  }, [pushKillFeed, releaseCamera]);

  useEffect(() => {
    return () => {
      releaseCamera();
    };
  }, [releaseCamera]);

  const createRoom = useCallback(
    async ({ nickname, config }) => {
      updateSettings({ nickname });
      const res = await socketService.emitAck('create-room', { nickname, config });
      if (res.ok) {
        setRoom(res.room);
        setPlayerId(res.playerId);
        saveSession({
          roomId: res.room.roomId,
          playerId: res.playerId,
          sessionToken: res.sessionToken,
        });
      }
      return res;
    },
    [updateSettings]
  );

  const joinRoom = useCallback(
    async ({ roomId, nickname }) => {
      updateSettings({ nickname });
      const res = await socketService.emitAck('join-room', { roomId, nickname });
      if (res.ok) {
        setRoom(res.room);
        setPlayerId(res.playerId);
        saveSession({
          roomId: res.room.roomId,
          playerId: res.playerId,
          sessionToken: res.sessionToken,
        });
      }
      return res;
    },
    [updateSettings]
  );

  const updateRoomConfig = useCallback(async (config) => {
    return await socketService.emitAck('update-room-config', config);
  }, []);

  const startGame = useCallback(async () => {
    soundEngine.unlock();
    return await socketService.emitAck('start-game');
  }, []);

  const shoot = useCallback(
    async ({ targetPlayerId = null, markerId = null, hitZone = null, rangeMeters = null, shotId }) => {
      const res = await socketService.emitAck('player-shoot', {
        targetPlayerId,
        markerId,
        hitZone,
        rangeMeters,
        shotId,
      });
      if (res?.autoReloading) {
        soundEngine.playReload();
      }
      return res;
    },
    []
  );

  const reload = useCallback(async () => {
    soundEngine.playReload();
    return await socketService.emitAck('player-reload');
  }, []);

  const returnToLobby = useCallback(async () => {
    const res = await socketService.emitAck('return-to-lobby');
    if (res.ok) {
      setGameOverData(null);
      releaseCamera();
      setScreen('lobby');
    }
    return res;
  }, [releaseCamera]);

  const leaveRoom = useCallback(async () => {
    await socketService.emitAck('leave-room');
    saveSession(null);
    releaseCamera();
    setRoom(null);
    setPlayerId(null);
    setGameOverData(null);
    setKillFeed([]);
    setScreen('home');
  }, [releaseCamera]);

  const currentPlayer = room?.players?.find((p) => p.id === playerId) || null;
  const isHost = Boolean(room && playerId && room.hostId === playerId);

  return (
    <GameContext.Provider
      value={{
        screen,
        setScreen,
        connectionStatus,
        settings,
        updateSettings,
        room,
        playerId,
        currentPlayer,
        isHost,
        gameOverData,
        killFeed,
        lastHitEvent,
        lastDamageEvent,
        cameraStream,
        cameraError,
        cameraLoading,
        facingMode,
        availableCameras,
        acquireCamera,
        switchCamera,
        releaseCamera,
        createRoom,
        joinRoom,
        updateRoomConfig,
        startGame,
        shoot,
        reload,
        returnToLobby,
        leaveRoom,
      }}
    >
      {children}
    </GameContext.Provider>
  );
}

export function useGame() {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used inside GameProvider');
  return ctx;
}
