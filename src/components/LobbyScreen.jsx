import React, { useState } from 'react';
import { useGame } from '../context/GameContext.jsx';
import MarkerCardModal from './MarkerCardModal.jsx';

export default function LobbyScreen() {
  const {
    settings,
    room,
    currentPlayer,
    isHost,
    connectionStatus,
    setScreen,
    createRoom,
    joinRoom,
    updateRoomConfig,
    startGame,
    leaveRoom,
  } = useGame();

  const [mode, setMode] = useState('create'); // 'create' | 'join'
  const [nickname, setNickname] = useState(settings.nickname || '');
  const [roomCode, setRoomCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [markerPreviewPlayer, setMarkerPreviewPlayer] = useState(null);

  // Host initial creation config
  const [draftConfig, setDraftConfig] = useState({
    maxPlayers: 8,
    matchDurationSec: 300,
    damagePerShot: 25,
    startingHp: 100,
    ammoCapacity: 25,
  });

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const res = await createRoom({
      nickname: nickname.trim() || 'Commander',
      config: draftConfig,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Could not create room.');
    }
  };

  const handleJoin = async (e) => {
    e.preventDefault();
    setError('');
    if (!roomCode.trim()) {
      setError('Enter a room code.');
      return;
    }
    setBusy(true);
    const res = await joinRoom({
      roomId: roomCode.trim().toUpperCase(),
      nickname: nickname.trim() || 'Ranger',
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Could not join room.');
    }
  };

  const handleConfigChange = async (field, value) => {
    if (!room || !isHost) return;
    const nextConfig = { ...room.config, [field]: Number(value) };
    const res = await updateRoomConfig(nextConfig);
    if (!res.ok) {
      setError(res.error || 'Failed to update match config.');
    } else {
      setError('');
    }
  };

  const handleStartMatch = async () => {
    setError('');
    setBusy(true);
    const res = await startGame();
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Cannot start match yet.');
    }
  };

  const handleCopyCode = async () => {
    if (!room?.roomId) return;
    try {
      await navigator.clipboard.writeText(room.roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  // ==================== INSIDE ROOM LOBBY ====================
  if (room) {
    const connectedCount = room.players.filter((p) => p.connected).length;
    const canStart = isHost && connectedCount >= 2;

    return (
      <div className="screen-shell">
        <div className="screen-inner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={leaveRoom}>
              ← Leave Room
            </button>
            <div className="status-pill">
              <span className={`status-dot ${connectionStatus}`} />
              <span>
                {room.players.length}/{room.config.maxPlayers} Players
              </span>
            </div>
          </div>

          <div className="glass-card glow" style={{ textAlign: 'center' }}>
            <div className="field-label" style={{ marginBottom: 4 }}>
              Room Code
            </div>
            <div className="room-code-display">{room.roomId}</div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 10 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyCode}>
                {copied ? 'Copied!' : 'Copy Code'}
              </button>
              {currentPlayer && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setMarkerPreviewPlayer(currentPlayer)}
                >
                  My Marker #{currentPlayer.markerId}
                </button>
              )}
            </div>
          </div>

          {error && (
            <div
              style={{
                background: 'rgba(255,46,84,0.16)',
                border: '1px solid rgba(255,46,84,0.5)',
                color: '#fda4af',
                padding: '10px 14px',
                borderRadius: 12,
                fontSize: '0.88rem',
              }}
            >
              {error}
            </div>
          )}

          {/* Connected Players */}
          <div className="glass-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: '0.95rem', letterSpacing: '0.06em' }}>
                CONNECTED PLAYERS
              </h3>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Free For All</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {room.players.map((p) => (
                <div
                  key={p.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 12px',
                    borderRadius: 12,
                    background: p.id === currentPlayer?.id ? 'rgba(0,240,255,0.1)' : 'rgba(15,23,42,0.75)',
                    border:
                      p.id === currentPlayer?.id
                        ? '1px solid rgba(0,240,255,0.45)'
                        : '1px solid rgba(148,163,184,0.15)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className={`status-dot ${p.connected ? 'connected' : 'disconnected'}`} />
                    <span style={{ fontWeight: 700 }}>{p.nickname}</span>
                    {p.id === room.hostId && (
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: 999,
                          background: 'rgba(168,85,247,0.28)',
                          color: '#e9d5ff',
                        }}
                      >
                        HOST
                      </span>
                    )}
                    {p.id === currentPlayer?.id && (
                      <span style={{ fontSize: '0.75rem', color: 'var(--neon-cyan)' }}>(You)</span>
                    )}
                  </div>

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.76rem' }}
                    onClick={() => setMarkerPreviewPlayer(p)}
                  >
                    ID #{p.markerId}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Match Configuration */}
          <div className="glass-card">
            <h3 style={{ margin: '0 0 12px', fontSize: '0.95rem', letterSpacing: '0.06em' }}>
              MATCH SETTINGS {isHost ? '' : '(HOST CONTROLLED)'}
            </h3>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label className="field-label">Max Players</label>
                <select
                  className="input-field"
                  disabled={!isHost}
                  value={room.config.maxPlayers}
                  onChange={(e) => handleConfigChange('maxPlayers', e.target.value)}
                >
                  {[2, 4, 6, 8, 10, 12, 16].map((n) => (
                    <option key={n} value={n} disabled={n < room.players.length}>
                      {n} Players
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="field-label">Match Duration</label>
                <select
                  className="input-field"
                  disabled={!isHost}
                  value={room.config.matchDurationSec}
                  onChange={(e) => handleConfigChange('matchDurationSec', e.target.value)}
                >
                  <option value={180}>3 Minutes</option>
                  <option value={300}>5 Minutes</option>
                  <option value={600}>10 Minutes</option>
                  <option value={0}>Unlimited</option>
                </select>
              </div>

              <div>
                <label className="field-label">Starting HP</label>
                <select
                  className="input-field"
                  disabled={!isHost}
                  value={room.config.startingHp}
                  onChange={(e) => handleConfigChange('startingHp', e.target.value)}
                >
                  {[60, 100, 150, 200].map((hp) => (
                    <option key={hp} value={hp}>
                      {hp} HP
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="field-label">Magazine Size</label>
                <select
                  className="input-field"
                  disabled={!isHost}
                  value={room.config.ammoCapacity}
                  onChange={(e) => handleConfigChange('ammoCapacity', e.target.value)}
                >
                  {[15, 20, 25, 30, 50].map((ammo) => (
                    <option key={ammo} value={ammo}>
                      {ammo} Bullets / Mag (Auto-Reload)
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ gridColumn: '1 / -1' }}>
                <div className="field-label">Hit Zone & Range Damage</div>
                <div
                  className="input-field"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '0.82rem',
                    color: 'var(--neon-cyan)',
                  }}
                >
                  <span>Low: 15 • Body: 25 • Headshot: 50</span>
                  <span style={{ color: 'var(--text-muted)' }}>Range Scaled</span>
                </div>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setScreen('camera')}>
              Test / Pre-Authorize Camera
            </button>

            {isHost ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!canStart || busy}
                onClick={handleStartMatch}
              >
                {busy
                  ? 'Launching Match...'
                  : canStart
                  ? 'Start Match'
                  : 'Waiting for 2+ Players...'}
              </button>
            ) : (
              <div
                className="glass-card"
                style={{ textAlign: 'center', color: 'var(--neon-cyan)', fontWeight: 700 }}
              >
                Waiting for host to start the match...
              </div>
            )}
          </div>
        </div>

        {markerPreviewPlayer && (
          <MarkerCardModal
            markerId={markerPreviewPlayer.markerId}
            nickname={markerPreviewPlayer.nickname}
            onClose={() => setMarkerPreviewPlayer(null)}
          />
        )}
      </div>
    );
  }

  // ==================== CREATE OR JOIN LOBBY ENTRY ====================
  return (
    <div className="screen-shell">
      <div className="screen-inner">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setScreen('home')}>
            ← Home
          </button>
          <div className="status-pill">
            <span className={`status-dot ${connectionStatus}`} />
            <span>{connectionStatus === 'connected' ? 'Online' : 'Connecting'}</span>
          </div>
        </div>

        <h2 style={{ margin: '4px 0 0', textAlign: 'center', letterSpacing: '0.08em' }}>
          MULTIPLAYER LOBBY
        </h2>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button
            type="button"
            className={`btn ${mode === 'create' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => {
              setMode('create');
              setError('');
            }}
          >
            Create Room
          </button>
          <button
            type="button"
            className={`btn ${mode === 'join' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => {
              setMode('join');
              setError('');
            }}
          >
            Join Room
          </button>
        </div>

        {error && (
          <div
            style={{
              background: 'rgba(255,46,84,0.16)',
              border: '1px solid rgba(255,46,84,0.5)',
              color: '#fda4af',
              padding: '10px 14px',
              borderRadius: 12,
              fontSize: '0.88rem',
            }}
          >
            {error}
          </div>
        )}

        {mode === 'create' ? (
          <form className="glass-card glow" onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label className="field-label" htmlFor="host-nickname">
                Your Nickname
              </label>
              <input
                id="host-nickname"
                type="text"
                maxLength={18}
                className="input-field"
                placeholder="Enter your callsign"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label className="field-label">Max Players</label>
                <select
                  className="input-field"
                  value={draftConfig.maxPlayers}
                  onChange={(e) =>
                    setDraftConfig((c) => ({ ...c, maxPlayers: Number(e.target.value) }))
                  }
                >
                  {[2, 4, 6, 8, 10, 12, 16].map((n) => (
                    <option key={n} value={n}>
                      {n} Players
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="field-label">Match Duration</label>
                <select
                  className="input-field"
                  value={draftConfig.matchDurationSec}
                  onChange={(e) =>
                    setDraftConfig((c) => ({ ...c, matchDurationSec: Number(e.target.value) }))
                  }
                >
                  <option value={180}>3 Minutes</option>
                  <option value={300}>5 Minutes</option>
                  <option value={600}>10 Minutes</option>
                  <option value={0}>Unlimited</option>
                </select>
              </div>

              <div>
                <label className="field-label">Starting HP</label>
                <select
                  className="input-field"
                  value={draftConfig.startingHp}
                  onChange={(e) =>
                    setDraftConfig((c) => ({ ...c, startingHp: Number(e.target.value) }))
                  }
                >
                  {[60, 100, 150, 200].map((hp) => (
                    <option key={hp} value={hp}>
                      {hp} HP
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="field-label">Magazine Size</label>
                <select
                  className="input-field"
                  value={draftConfig.ammoCapacity}
                  onChange={(e) =>
                    setDraftConfig((c) => ({ ...c, ammoCapacity: Number(e.target.value) }))
                  }
                >
                  {[15, 20, 25, 30, 50].map((ammo) => (
                    <option key={ammo} value={ammo}>
                      {ammo} Bullets (Auto-Reload)
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ gridColumn: '1 / -1' }}>
                <div className="field-label">Hit Zone & Range Damage</div>
                <div
                  className="input-field"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '0.82rem',
                    color: 'var(--neon-cyan)',
                  }}
                >
                  <span>Low: 15 • Body: 25 • Headshot: 50</span>
                  <span style={{ color: 'var(--text-muted)' }}>Range Scaled</span>
                </div>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || connectionStatus !== 'connected'}
            >
              {busy ? 'Creating Room...' : 'Create Room'}
            </button>
          </form>
        ) : (
          <form className="glass-card glow" onSubmit={handleJoin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label className="field-label" htmlFor="join-code">
                Room Code
              </label>
              <input
                id="join-code"
                type="text"
                maxLength={8}
                className="input-field"
                style={{
                  textTransform: 'uppercase',
                  letterSpacing: '0.2em',
                  fontWeight: 800,
                  textAlign: 'center',
                }}
                placeholder="ABC123"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                required
              />
            </div>

            <div>
              <label className="field-label" htmlFor="join-nickname">
                Your Nickname
              </label>
              <input
                id="join-nickname"
                type="text"
                maxLength={18}
                className="input-field"
                placeholder="Enter your callsign"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || connectionStatus !== 'connected'}
            >
              {busy ? 'Joining...' : 'Join Room'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
