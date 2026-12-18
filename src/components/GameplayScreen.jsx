import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGame } from '../context/GameContext.jsx';
import { soundEngine } from '../services/sound.js';
import { detectOpponentsInVideo, findTargetAtPoint } from '../services/markerSystem.js';
import LaserWeapon from './LaserWeapon.jsx';
import MarkerCardModal from './MarkerCardModal.jsx';
import GameOverModal from './GameOverModal.jsx';

function formatSeconds(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export default function GameplayScreen() {
  const {
    room,
    currentPlayer,
    playerId,
    cameraStream,
    availableCameras,
    switchCamera,
    acquireCamera,
    shoot,
    reload,
    leaveRoom,
    killFeed,
    lastHitEvent,
    lastDamageEvent,
    settings,
    updateSettings,
    gameOverData,
  } = useGame();

  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  // Mutable animation & CV refs (kept outside React state to stay 60fps on mobile)
  const detectedRef = useRef([]);
  const lastSeenMapRef = useRef(new Map());
  const lockedTargetRef = useRef(null);
  const aimPointRef = useRef({ x: 0, y: 0, initialized: false });
  const beamsRef = useRef([]);
  const particlesRef = useRef([]);
  const hitmarkerUntilRef = useRef(0);
  const lastDetectTsRef = useRef(0);
  const opponentsByMarkerRef = useRef(new Map());

  const [recoiling, setRecoiling] = useState(false);
  const [flashActive, setFlashActive] = useState(false);
  const [damageFlashKey, setDamageFlashKey] = useState(0);
  const [hitToast, setHitToast] = useState(null);
  const [damageToast, setDamageToast] = useState(null);
  const [showMyMarker, setShowMyMarker] = useState(false);
  const [remainingSec, setRemainingSec] = useState(null);
  const [statusNotice, setStatusNotice] = useState('');

  // Build quick lookup map for living opponents keyed by markerId
  const opponentsByMarkerId = useMemo(() => {
    const map = new Map();
    if (!room?.players) return map;
    for (const p of room.players) {
      if (p.id !== playerId && p.alive && p.connected) {
        map.set(Number(p.markerId), p);
      }
    }
    return map;
  }, [room?.players, playerId]);

  opponentsByMarkerRef.current = opponentsByMarkerId;

  // Bind live camera stream to background <video>
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!cameraStream) {
      acquireCamera({ targetFacing: 'environment' });
      return;
    }
    video.srcObject = cameraStream;
    video.play().catch(() => {});
  }, [cameraStream, acquireCamera]);

  // Match timer countdown
  useEffect(() => {
    if (!room?.endsAt || room.status !== 'playing') {
      setRemainingSec(null);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.ceil((room.endsAt - Date.now()) / 1000));
      setRemainingSec(diff);
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [room?.endsAt, room?.status]);

  // Damage vignette & banner
  useEffect(() => {
    if (!lastDamageEvent) return;
    setDamageFlashKey((k) => k + 1);
    setDamageToast({
      id: lastDamageEvent.at,
      text: `-${lastDamageEvent.damage} HP`,
    });
    const timer = setTimeout(() => setDamageToast(null), 800);
    return () => clearTimeout(timer);
  }, [lastDamageEvent]);

  // Hit confirmation X-reticle & banner
  useEffect(() => {
    if (!lastHitEvent) return;
    hitmarkerUntilRef.current = performance.now() + 260;
    setHitToast({
      id: lastHitEvent.at,
      text: lastHitEvent.eliminated
        ? `ELIMINATED ${lastHitEvent.targetNickname}!`
        : `HIT -${lastHitEvent.damage}`,
    });
    const timer = setTimeout(() => setHitToast(null), 850);
    return () => clearTimeout(timer);
  }, [lastHitEvent]);

  // Main Canvas 2D AR Overlay + Throttled ArUco Detection Loop
  useEffect(() => {
    let rafId = 0;

    const resizeCanvas = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      if (!aimPointRef.current.initialized) {
        aimPointRef.current = { x: w / 2, y: h * 0.44, initialized: true };
      }
    };

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    const drawFrame = (now) => {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (!canvas) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewW = canvas.clientWidth || window.innerWidth;
      const viewH = canvas.clientHeight || window.innerHeight;
      if (canvas.width !== Math.round(viewW * dpr) || canvas.height !== Math.round(viewH * dpr)) {
        canvas.width = Math.round(viewW * dpr);
        canvas.height = Math.round(viewH * dpr);
      }

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, viewW, viewH);

      // Run ArUco visual marker detection at ~12 FPS (~85ms) for Android performance
      if (now - lastDetectTsRef.current >= 85 && video && video.readyState >= 2) {
        lastDetectTsRef.current = now;
        const fresh = detectOpponentsInVideo(video, viewW, viewH, opponentsByMarkerRef.current);
        const ts = Date.now();
        for (const t of fresh) {
          lastSeenMapRef.current.set(t.playerId, t);
        }
        // Keep brief 320ms persistence to smooth single-frame motion blur
        const active = [];
        for (const [pid, item] of lastSeenMapRef.current.entries()) {
          const livePlayer = opponentsByMarkerRef.current.get(item.markerId);
          if (!livePlayer || ts - item.detectedAt > 320) {
            lastSeenMapRef.current.delete(pid);
          } else {
            active.push({ ...item, hp: livePlayer.hp, maxHp: livePlayer.maxHp });
          }
        }
        detectedRef.current = active;
      }

      const aimX = aimPointRef.current.x || viewW / 2;
      const aimY = aimPointRef.current.y || viewH * 0.44;
      const locked = findTargetAtPoint(detectedRef.current, aimX, aimY);
      lockedTargetRef.current = locked;

      // 1. Draw detected opponent marker indicators
      for (const target of detectedRef.current) {
        const isLocked = locked?.playerId === target.playerId;
        const { x, y, width, height } = target.bounds;
        const color = isLocked ? '#ff2e54' : '#00f0ff';
        const bracket = Math.min(18, Math.max(10, width * 0.25));

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = isLocked ? 3 : 2;
        ctx.shadowColor = color;
        ctx.shadowBlur = isLocked ? 14 : 8;

        // Corner brackets around marker
        ctx.beginPath();
        // Top-left
        ctx.moveTo(x, y + bracket);
        ctx.lineTo(x, y);
        ctx.lineTo(x + bracket, y);
        // Top-right
        ctx.moveTo(x + width - bracket, y);
        ctx.lineTo(x + width, y);
        ctx.lineTo(x + width, y + bracket);
        // Bottom-right
        ctx.moveTo(x + width, y + height - bracket);
        ctx.lineTo(x + width, y + height);
        ctx.lineTo(x + width - bracket, y + height);
        // Bottom-left
        ctx.moveTo(x + bracket, y + height);
        ctx.lineTo(x, y + height);
        ctx.lineTo(x, y + height - bracket);
        ctx.stroke();

        // Opponent tag + HP bar above box
        const label = `${target.nickname} • ${target.hp} HP`;
        ctx.font = '700 12px Inter, sans-serif';
        const textW = ctx.measureText(label).width + 16;
        const pillX = Math.max(8, Math.min(viewW - textW - 8, target.center.x - textW / 2));
        const pillY = Math.max(54, y - 30);

        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(4, 7, 18, 0.82)';
        ctx.fillRect(pillX, pillY, textW, 22);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.strokeRect(pillX, pillY, textW, 22);

        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pillX + textW / 2, pillY + 9);

        // Mini HP bar inside tag
        const hpRatio = Math.max(0, Math.min(1, target.hp / (target.maxHp || 100)));
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(pillX + 4, pillY + 17, textW - 8, 3);
        ctx.fillStyle = hpRatio > 0.5 ? '#22c55e' : hpRatio > 0.25 ? '#f59e0b' : '#ff2e54';
        ctx.fillRect(pillX + 4, pillY + 17, (textW - 8) * hpRatio, 3);
        ctx.restore();
      }

      // 2. Draw active laser beams
      beamsRef.current = beamsRef.current.filter((b) => now - b.createdAt < 150);
      for (const beam of beamsRef.current) {
        const alpha = 1 - (now - beam.createdAt) / 150;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.lineCap = 'round';

        ctx.strokeStyle = beam.hit ? '#ff2e54' : '#00f0ff';
        ctx.lineWidth = 8;
        ctx.shadowColor = beam.hit ? '#ff2e54' : '#00f0ff';
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        ctx.lineTo(beam.x2, beam.y2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        ctx.lineTo(beam.x2, beam.y2);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Draw spark particles
      particlesRef.current = particlesRef.current.filter((p) => now - p.createdAt < 260);
      for (const p of particlesRef.current) {
        const progress = (now - p.createdAt) / 260;
        const px = p.x + p.vx * progress * 45;
        const py = p.y + p.vy * progress * 45;
        ctx.save();
        ctx.globalAlpha = 1 - progress;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, 2.5 * (1 - progress * 0.5), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 4. Draw aiming crosshair
      const reticleColor = locked ? '#ff2e54' : '#00f0ff';
      const radius = locked ? 20 : 17;

      ctx.save();
      ctx.strokeStyle = reticleColor;
      ctx.lineWidth = 2;
      ctx.shadowColor = reticleColor;
      ctx.shadowBlur = 10;

      ctx.beginPath();
      ctx.arc(aimX, aimY, radius, 0, Math.PI * 2);
      ctx.stroke();

      // Crosshair ticks
      const gap = 8;
      const tick = 10;
      ctx.beginPath();
      ctx.moveTo(aimX - radius - tick, aimY);
      ctx.lineTo(aimX - gap, aimY);
      ctx.moveTo(aimX + gap, aimY);
      ctx.lineTo(aimX + radius + tick, aimY);
      ctx.moveTo(aimX, aimY - radius - tick);
      ctx.lineTo(aimX, aimY - gap);
      ctx.moveTo(aimX, aimY + gap);
      ctx.lineTo(aimX, aimY + radius + tick);
      ctx.stroke();

      // Center dot
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(aimX, aimY, 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Locked label beneath crosshair
      if (locked) {
        ctx.font = '800 11px Inter, sans-serif';
        ctx.fillStyle = '#ff4d6d';
        ctx.textAlign = 'center';
        ctx.fillText(`LOCKED: ${locked.nickname.toUpperCase()}`, aimX, aimY + radius + 22);
      }

      // Hitmarker X flash
      if (now < hitmarkerUntilRef.current) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        const s = 14;
        const g = 5;
        ctx.beginPath();
        ctx.moveTo(aimX - s, aimY - s);
        ctx.lineTo(aimX - g, aimY - g);
        ctx.moveTo(aimX + s, aimY - s);
        ctx.lineTo(aimX + g, aimY - g);
        ctx.moveTo(aimX - s, aimY + s);
        ctx.lineTo(aimX - g, aimY + g);
        ctx.moveTo(aimX + s, aimY + s);
        ctx.lineTo(aimX + g, aimY + g);
        ctx.stroke();
      }

      ctx.restore();
      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resizeCanvas);
    };
  }, []);

  // Touch / Pointer aiming on the canvas (tap detected opponent marker to snap-lock aim)
  const handleCanvasPointer = useCallback((e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const tappedTarget = findTargetAtPoint(detectedRef.current, x, y);
    if (tappedTarget) {
      aimPointRef.current = {
        x: tappedTarget.center.x,
        y: tappedTarget.center.y,
        initialized: true,
      };
    } else {
      aimPointRef.current = { x, y, initialized: true };
    }
  }, []);

  const recenterCrosshair = useCallback(() => {
    const canvas = canvasRef.current;
    const w = canvas?.clientWidth || window.innerWidth;
    const h = canvas?.clientHeight || window.innerHeight;
    aimPointRef.current = { x: w / 2, y: h * 0.44, initialized: true };
  }, []);

  const handleFire = useCallback(async () => {
    if (!currentPlayer || !currentPlayer.alive || room?.status !== 'playing') return;

    if (currentPlayer.reloading) {
      setStatusNotice('Reloading...');
      return;
    }

    if (currentPlayer.ammo <= 0) {
      soundEngine.playEmptyClick();
      setStatusNotice('Out of ammo! Tap RELOAD');
      return;
    }

    setStatusNotice('');
    soundEngine.playLaser();

    // Weapon animations
    setRecoiling(true);
    setFlashActive(true);
    setTimeout(() => setRecoiling(false), 95);
    setTimeout(() => setFlashActive(false), 120);

    const canvas = canvasRef.current;
    const viewW = canvas?.clientWidth || window.innerWidth;
    const viewH = canvas?.clientHeight || window.innerHeight;
    const aimX = aimPointRef.current.x || viewW / 2;
    const aimY = aimPointRef.current.y || viewH * 0.44;

    const target = lockedTargetRef.current;
    const now = performance.now();

    beamsRef.current.push({
      x1: viewW / 2,
      y1: viewH - 96,
      x2: aimX,
      y2: aimY,
      hit: Boolean(target),
      createdAt: now,
    });

    for (let i = 0; i < 8; i++) {
      const angle = (Math.PI * 2 * i) / 8 + Math.random() * 0.4;
      const speed = 0.5 + Math.random() * 0.9;
      particlesRef.current.push({
        x: aimX,
        y: aimY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: target ? '#ff4d6d' : '#00f0ff',
        createdAt: now,
      });
    }

    const shotId = `${playerId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const res = await shoot({
      targetPlayerId: target?.playerId || null,
      markerId: target?.markerId ?? null,
      shotId,
    });

    if (!res.ok && res.error) {
      setStatusNotice(res.error);
    }
  }, [currentPlayer, playerId, room?.status, shoot]);

  const handleReload = useCallback(async () => {
    if (!currentPlayer || !currentPlayer.alive || currentPlayer.reloading) return;
    if (currentPlayer.ammo >= currentPlayer.maxAmmo) return;
    setStatusNotice('');
    await reload();
  }, [currentPlayer, reload]);

  const hp = currentPlayer?.hp ?? 0;
  const maxHp = currentPlayer?.maxHp ?? 100;
  const hpPct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
  const hpState = hpPct > 50 ? 'healthy' : hpPct > 25 ? 'low' : 'critical';

  const aliveCount = room?.players?.filter((p) => p.alive && p.connected).length ?? 0;
  const ammo = currentPlayer?.ammo ?? 0;
  const maxAmmo = currentPlayer?.maxAmmo ?? 30;
  const isAlive = Boolean(currentPlayer?.alive);
  const isReloading = Boolean(currentPlayer?.reloading);

  return (
    <div className="arena-root">
      {/* Live local rear camera feed */}
      <video ref={videoRef} className="arena-video" playsInline muted autoPlay />

      {/* AR Markers, Crosshair, Beams & Sparks Canvas */}
      <canvas
        ref={canvasRef}
        className="arena-canvas"
        onPointerDown={handleCanvasPointer}
        onPointerMove={(e) => {
          if (e.buttons > 0 || e.pointerType === 'touch') {
            handleCanvasPointer(e);
          }
        }}
      />

      {/* Red Damage Screen Flash */}
      {damageFlashKey > 0 && <div key={damageFlashKey} className="arena-damage-flash" />}

      {/* Hit / Damage Floating Confirmations */}
      {hitToast && (
        <div key={hitToast.id} className="hit-banner">
          {hitToast.text}
        </div>
      )}
      {damageToast && (
        <div key={damageToast.id} className="damage-banner">
          {damageToast.text}
        </div>
      )}

      {/* Futuristic Laser Blaster at Bottom Center */}
      <LaserWeapon recoiling={recoiling} reloading={isReloading} flashActive={flashActive} />

      {/* HUD Overlay */}
      <div className="arena-hud">
        {/* Top Bar: HP, Player Info, Match Stats */}
        <div className="hud-top-bar">
          <div className="hud-top-row">
            <div className="hud-pill">
              <span style={{ color: 'var(--neon-cyan)' }}>{currentPlayer?.nickname || 'Player'}</span>
              <span style={{ color: 'var(--text-muted)' }}>|</span>
              <span>Kills: {currentPlayer?.kills ?? 0}</span>
            </div>

            <div className="hud-pill">
              <span>Alive: {aliveCount}</span>
              {remainingSec !== null && (
                <>
                  <span style={{ color: 'var(--text-muted)' }}>|</span>
                  <span style={{ color: remainingSec <= 30 ? 'var(--danger)' : 'var(--neon-cyan)' }}>
                    {formatSeconds(remainingSec)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="hp-bar-container">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', fontWeight: 800 }}>
              <span>SHIELD / HP</span>
              <span
                style={{
                  color:
                    hpState === 'healthy'
                      ? 'var(--healthy)'
                      : hpState === 'low'
                      ? 'var(--warning)'
                      : 'var(--danger)',
                }}
              >
                {hp} / {maxHp}
              </span>
            </div>
            <div className="hp-bar-track">
              <div className={`hp-bar-fill ${hpState}`} style={{ width: `${hpPct}%` }} />
            </div>
          </div>

          {/* Compact utility row */}
          <div className="hud-top-row hud-interactive">
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="hud-pill"
                onClick={() => setShowMyMarker(true)}
                title="Show My Visual Marker"
              >
                ID #{currentPlayer?.markerId}
              </button>
              <button
                type="button"
                className="hud-pill"
                onClick={recenterCrosshair}
                title="Center Crosshair"
              >
                Center Aim
              </button>
              {availableCameras.length > 1 && (
                <button type="button" className="hud-pill" onClick={switchCamera}>
                  Flip Cam
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="hud-pill"
                onClick={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
              >
                {settings.soundEnabled ? 'SFX On' : 'Muted'}
              </button>
              <button
                type="button"
                className="hud-pill"
                style={{ borderColor: 'rgba(255,46,84,0.55)', color: '#fda4af' }}
                onClick={leaveRoom}
              >
                Exit
              </button>
            </div>
          </div>

          {killFeed.length > 0 && (
            <div className="kill-feed">
              {killFeed.slice(0, 2).map((item) => (
                <div key={item.id} className={`kill-feed-item ${item.tone}`}>
                  {item.text}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom Area: Ammo Left, Fire & Reload Right */}
        <div className="hud-bottom-area">
          <div className="hud-ammo-panel">
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>
              {isReloading ? 'RELOADING...' : 'ENERGY CELLS'}
            </div>
            <div className={`ammo-count ${ammo === 0 ? 'empty' : ''}`}>
              {ammo}
              <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}> / {maxAmmo}</span>
            </div>
            {statusNotice && (
              <div style={{ fontSize: '0.72rem', color: '#fde68a', marginTop: 3 }}>
                {statusNotice}
              </div>
            )}
          </div>

          <div className="controls-cluster hud-interactive">
            <button
              type="button"
              className={`reload-btn ${isReloading ? 'reloading' : ''}`}
              disabled={!isAlive || isReloading || ammo >= maxAmmo}
              onPointerDown={(e) => {
                e.preventDefault();
                handleReload();
              }}
            >
              <span>{isReloading ? 'WAIT' : 'RELOAD'}</span>
            </button>

            <button
              type="button"
              className={`fire-btn ${recoiling ? 'firing' : ''}`}
              disabled={!isAlive || isReloading}
              onPointerDown={(e) => {
                e.preventDefault();
                handleFire();
              }}
            >
              FIRE
            </button>
          </div>
        </div>
      </div>

      {/* Eliminated Spectator Overlay */}
      {!isAlive && !gameOverData && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 12,
            background: 'rgba(15, 4, 12, 0.72)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            textAlign: 'center',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '2rem', fontWeight: 900, color: 'var(--danger)' }}>
            ELIMINATED
          </h2>
          <p style={{ margin: '8px 0 18px', color: 'var(--text-muted)', maxWidth: 320 }}>
            Your shield was depleted. {aliveCount} player{aliveCount === 1 ? '' : 's'} still
            standing.
          </p>
          <button type="button" className="btn btn-danger btn-sm" onClick={leaveRoom}>
            Leave Match
          </button>
        </div>
      )}

      {showMyMarker && currentPlayer && (
        <MarkerCardModal
          markerId={currentPlayer.markerId}
          nickname={currentPlayer.nickname}
          onClose={() => setShowMyMarker(false)}
        />
      )}

      <GameOverModal />
    </div>
  );
}
