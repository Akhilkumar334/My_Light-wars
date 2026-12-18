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
  const lockedMatchRef = useRef(null);
  const aimPointRef = useRef({ x: 0, y: 0, initialized: false });
  const beamsRef = useRef([]);
  const particlesRef = useRef([]);
  const hitmarkerUntilRef = useRef(0);
  const lastDetectTsRef = useRef(0);
  const opponentsByMarkerRef = useRef(new Map());

  // Hold-to-fire refs so interval always sees fresh authoritative player state
  const holdingFireRef = useRef(false);
  const fireIntervalRef = useRef(null);
  const currentPlayerRef = useRef(currentPlayer);
  const roomStatusRef = useRef(room?.status);
  const localCooldownUntilRef = useRef(0);

  currentPlayerRef.current = currentPlayer;
  roomStatusRef.current = room?.status;

  const [recoiling, setRecoiling] = useState(false);
  const [flashActive, setFlashActive] = useState(false);
  const [damageFlashKey, setDamageFlashKey] = useState(0);
  const [hitToast, setHitToast] = useState(null);
  const [damageToast, setDamageToast] = useState(null);
  const [showMyMarker, setShowMyMarker] = useState(false);
  const [remainingSec, setRemainingSec] = useState(null);
  const [statusNotice, setStatusNotice] = useState('');
  const [detectedCount, setDetectedCount] = useState(0);
  const [isPortrait, setIsPortrait] = useState(
    () => typeof window !== 'undefined' && window.innerHeight > window.innerWidth
  );
  const [rotateHintDismissed, setRotateHintDismissed] = useState(false);
  const [reloadProgress, setReloadProgress] = useState(0);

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

  // Attempt landscape orientation lock & track viewport orientation
  useEffect(() => {
    const tryLockLandscape = async () => {
      try {
        if (window.screen?.orientation?.lock) {
          await window.screen.orientation.lock('landscape');
        }
      } catch {
        // Browsers ignore lock unless fullscreen or installed PWA
      }
    };
    tryLockLandscape();

    const updateOrientation = () => {
      const portrait = window.innerHeight > window.innerWidth;
      setIsPortrait(portrait);
      // Reset crosshair to center on orientation change
      const canvas = canvasRef.current;
      if (canvas) {
        aimPointRef.current = {
          x: (canvas.clientWidth || window.innerWidth) / 2,
          y: (canvas.clientHeight || window.innerHeight) * 0.46,
          initialized: true,
        };
      }
    };

    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
      try {
        window.screen?.orientation?.unlock?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const enterLandscapeFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      if (window.screen?.orientation?.lock) {
        await window.screen.orientation.lock('landscape');
      }
    } catch {
      // Ignore if unsupported by browser
    }
  }, []);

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

  // Reload progress bar animation
  useEffect(() => {
    if (!currentPlayer?.reloading || !currentPlayer?.reloadEndTime) {
      setReloadProgress(0);
      return;
    }
    const totalMs = room?.config?.reloadDurationMs || 2000;
    const endTime = currentPlayer.reloadEndTime;
    const tick = () => {
      const left = Math.max(0, endTime - Date.now());
      const pct = Math.min(100, Math.max(0, ((totalMs - left) / totalMs) * 100));
      setReloadProgress(pct);
    };
    tick();
    const id = setInterval(tick, 60);
    return () => clearInterval(id);
  }, [currentPlayer?.reloading, currentPlayer?.reloadEndTime, room?.config?.reloadDurationMs]);

  // Damage vignette & banner on the device being hit
  useEffect(() => {
    if (!lastDamageEvent) return;
    setDamageFlashKey((k) => k + 1);
    const zoneTag =
      lastDamageEvent.hitZone === 'head'
        ? 'HEADSHOT'
        : lastDamageEvent.hitZone === 'bottom'
        ? 'LOW HIT'
        : 'BODY HIT';
    const rangeTxt = lastDamageEvent.rangeMeters ? ` • ${lastDamageEvent.rangeMeters}m` : '';
    setDamageToast({
      id: lastDamageEvent.at,
      text: `${zoneTag} -${lastDamageEvent.damage} HP (${lastDamageEvent.attackerNickname || 'Enemy'}${rangeTxt})`,
    });
    const timer = setTimeout(() => setDamageToast(null), 950);
    return () => clearTimeout(timer);
  }, [lastDamageEvent]);

  // Hit confirmation X-reticle & banner for shooter
  useEffect(() => {
    if (!lastHitEvent) return;
    hitmarkerUntilRef.current = performance.now() + 240;
    const zoneLabel =
      lastHitEvent.hitZone === 'head'
        ? 'HEADSHOT!'
        : lastHitEvent.hitZone === 'bottom'
        ? 'LOW HIT'
        : 'BODY HIT';
    setHitToast({
      id: lastHitEvent.at,
      text: lastHitEvent.eliminated
        ? `ELIMINATED ${lastHitEvent.targetNickname}!`
        : `${zoneLabel} -${lastHitEvent.damage} (${lastHitEvent.rangeMeters ?? '?'}m)`,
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
        aimPointRef.current = { x: w / 2, y: h * 0.46, initialized: true };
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

      // Run ArUco visual marker detection at ~12 FPS (~85ms)
      if (now - lastDetectTsRef.current >= 85 && video && video.readyState >= 2) {
        lastDetectTsRef.current = now;
        const fresh = detectOpponentsInVideo(video, viewW, viewH, opponentsByMarkerRef.current);
        const ts = Date.now();
        for (const t of fresh) {
          lastSeenMapRef.current.set(t.playerId, t);
        }
        const active = [];
        for (const [pid, item] of lastSeenMapRef.current.entries()) {
          const livePlayer = opponentsByMarkerRef.current.get(item.markerId);
          if (!livePlayer || ts - item.detectedAt > 340) {
            lastSeenMapRef.current.delete(pid);
          } else {
            active.push({ ...item, hp: livePlayer.hp, maxHp: livePlayer.maxHp });
          }
        }
        detectedRef.current = active;
        setDetectedCount((prev) => (prev === active.length ? prev : active.length));
      }

      const aimX = aimPointRef.current.x || viewW / 2;
      const aimY = aimPointRef.current.y || viewH * 0.46;
      const lockedMatch = findTargetAtPoint(detectedRef.current, aimX, aimY);
      lockedMatchRef.current = lockedMatch;

      // 1. Draw detected opponent hit zones (Head 50, Body 25, Low 15), range, & HP
      for (const target of detectedRef.current) {
        const isTargetLocked = lockedMatch?.target.playerId === target.playerId;

        const zoneStyles = [
          ['head', target.zones.head, '#facc15', 'HEAD 50'],
          ['middle', target.zones.middle, '#00f0ff', 'BODY 25'],
          ['bottom', target.zones.bottom, '#38bdf8', 'LOW 15'],
        ];

        for (const [zoneKey, box, baseColor, zoneText] of zoneStyles) {
          const isZoneLocked = isTargetLocked && lockedMatch.hitZone === zoneKey;
          const color = isZoneLocked ? '#ff2e54' : baseColor;

          ctx.save();
          ctx.strokeStyle = color;
          ctx.globalAlpha = isZoneLocked ? 0.95 : 0.48;
          ctx.lineWidth = isZoneLocked ? 2.5 : 1.25;
          if (isZoneLocked) {
            ctx.fillStyle = 'rgba(255, 46, 84, 0.16)';
            ctx.fillRect(box.x, box.y, box.width, box.height);
          }
          ctx.strokeRect(box.x, box.y, box.width, box.height);

          ctx.font = '700 9px Inter, sans-serif';
          ctx.fillStyle = color;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(zoneText, box.x + 4, box.y + 3);
          ctx.restore();
        }

        // Opponent tag + Range + HP bar above head zone
        const label = `${target.nickname} • ${target.rangeMeters}m (${target.rangeTier}) • ${target.hp} HP`;
        ctx.save();
        ctx.font = '700 11px Inter, sans-serif';
        const textW = ctx.measureText(label).width + 16;
        const pillX = Math.max(8, Math.min(viewW - textW - 8, target.center.x - textW / 2));
        const pillY = Math.max(46, target.zones.head.y - 28);

        ctx.fillStyle = 'rgba(4, 7, 18, 0.85)';
        ctx.fillRect(pillX, pillY, textW, 22);
        ctx.strokeStyle = isTargetLocked ? '#ff2e54' : '#00f0ff';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(pillX, pillY, textW, 22);

        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pillX + textW / 2, pillY + 9);

        const hpRatio = Math.max(0, Math.min(1, target.hp / (target.maxHp || 100)));
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(pillX + 4, pillY + 17, textW - 8, 3);
        ctx.fillStyle = hpRatio > 0.5 ? '#22c55e' : hpRatio > 0.25 ? '#f59e0b' : '#ff2e54';
        ctx.fillRect(pillX + 4, pillY + 17, (textW - 8) * hpRatio, 3);
        ctx.restore();
      }

      // 2. Draw active laser beams
      beamsRef.current = beamsRef.current.filter((b) => now - b.createdAt < 140);
      for (const beam of beamsRef.current) {
        const alpha = 1 - (now - beam.createdAt) / 140;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.lineCap = 'round';

        ctx.strokeStyle = beam.hit ? '#ff2e54' : '#00f0ff';
        ctx.lineWidth = 7;
        ctx.shadowColor = beam.hit ? '#ff2e54' : '#00f0ff';
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        ctx.lineTo(beam.x2, beam.y2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        ctx.lineTo(beam.x2, beam.y2);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Draw spark particles
      particlesRef.current = particlesRef.current.filter((p) => now - p.createdAt < 240);
      for (const p of particlesRef.current) {
        const progress = (now - p.createdAt) / 240;
        const px = p.x + p.vx * progress * 42;
        const py = p.y + p.vy * progress * 42;
        ctx.save();
        ctx.globalAlpha = 1 - progress;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, 2.4 * (1 - progress * 0.5), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 4. Draw aiming crosshair
      const reticleColor = lockedMatch ? '#ff2e54' : '#00f0ff';
      const radius = lockedMatch ? 19 : 16;

      ctx.save();
      ctx.strokeStyle = reticleColor;
      ctx.lineWidth = 2;
      ctx.shadowColor = reticleColor;
      ctx.shadowBlur = 10;

      ctx.beginPath();
      ctx.arc(aimX, aimY, radius, 0, Math.PI * 2);
      ctx.stroke();

      const gap = 7;
      const tick = 9;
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

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(aimX, aimY, 2.5, 0, Math.PI * 2);
      ctx.fill();

      if (lockedMatch) {
        ctx.font = '800 11px Inter, sans-serif';
        ctx.fillStyle = lockedMatch.hitZone === 'head' ? '#facc15' : '#ff4d6d';
        ctx.textAlign = 'center';
        ctx.fillText(
          `${lockedMatch.target.nickname.toUpperCase()} • ${lockedMatch.hitZone.toUpperCase()} (${lockedMatch.estimatedDamage} DMG • ${lockedMatch.rangeMeters}m)`,
          aimX,
          aimY + radius + 20
        );
      }

      if (now < hitmarkerUntilRef.current) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        const s = 13;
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

  const handleCanvasPointer = useCallback((e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Directly aim wherever player taps/drags (allowing deliberate head, body, or low shots)
    aimPointRef.current = { x, y, initialized: true };
  }, []);

  const recenterCrosshair = useCallback(() => {
    const canvas = canvasRef.current;
    const w = canvas?.clientWidth || window.innerWidth;
    const h = canvas?.clientHeight || window.innerHeight;
    aimPointRef.current = { x: w / 2, y: h * 0.46, initialized: true };
  }, []);

  const fireOnce = useCallback(async () => {
    const player = currentPlayerRef.current;
    if (!player || !player.alive || roomStatusRef.current !== 'playing') return;

    const nowMs = Date.now();
    if (nowMs < localCooldownUntilRef.current) return;

    if (player.reloading) {
      setStatusNotice('Auto-reloading...');
      return;
    }

    if (player.ammo <= 0) {
      soundEngine.playEmptyClick();
      setStatusNotice('Magazine empty — auto-reloading...');
      return;
    }

    localCooldownUntilRef.current = nowMs + 165;
    setStatusNotice('');
    soundEngine.playLaser();

    setRecoiling(true);
    setFlashActive(true);
    setTimeout(() => setRecoiling(false), 90);
    setTimeout(() => setFlashActive(false), 115);

    const canvas = canvasRef.current;
    const viewW = canvas?.clientWidth || window.innerWidth;
    const viewH = canvas?.clientHeight || window.innerHeight;
    const aimX = aimPointRef.current.x || viewW / 2;
    const aimY = aimPointRef.current.y || viewH * 0.46;

    const match = lockedMatchRef.current;
    const nowPerf = performance.now();

    beamsRef.current.push({
      x1: viewW / 2,
      y1: viewH - 64,
      x2: aimX,
      y2: aimY,
      hit: Boolean(match),
      createdAt: nowPerf,
    });

    for (let i = 0; i < 8; i++) {
      const angle = (Math.PI * 2 * i) / 8 + Math.random() * 0.4;
      const speed = 0.5 + Math.random() * 0.9;
      particlesRef.current.push({
        x: aimX,
        y: aimY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: match ? '#ff4d6d' : '#00f0ff',
        createdAt: nowPerf,
      });
    }

    const shotId = `${playerId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const res = await shoot({
      targetPlayerId: match?.target.playerId || null,
      markerId: match?.target.markerId ?? null,
      hitZone: match?.hitZone || null,
      rangeMeters: match?.rangeMeters ?? null,
      shotId,
    });

    if (!res.ok && res.error) {
      setStatusNotice(res.error);
    } else if (res.autoReloading) {
      setStatusNotice('Magazine empty — Auto-Reloading!');
    }
  }, [playerId, shoot]);

  const stopHoldFire = useCallback(() => {
    holdingFireRef.current = false;
    if (fireIntervalRef.current) {
      clearInterval(fireIntervalRef.current);
      fireIntervalRef.current = null;
    }
  }, []);

  const startHoldFire = useCallback(
    (e) => {
      e.preventDefault();
      if (holdingFireRef.current) return;
      holdingFireRef.current = true;
      fireOnce();
      fireIntervalRef.current = setInterval(() => {
        if (!holdingFireRef.current) return;
        const p = currentPlayerRef.current;
        if (!p || !p.alive || roomStatusRef.current !== 'playing') {
          stopHoldFire();
          return;
        }
        if (!p.reloading && p.ammo > 0) {
          fireOnce();
        }
      }, 170);
    },
    [fireOnce, stopHoldFire]
  );

  useEffect(() => {
    window.addEventListener('blur', stopHoldFire);
    window.addEventListener('pointerup', stopHoldFire);
    window.addEventListener('pointercancel', stopHoldFire);
    return () => {
      stopHoldFire();
      window.removeEventListener('blur', stopHoldFire);
      window.removeEventListener('pointerup', stopHoldFire);
      window.removeEventListener('pointercancel', stopHoldFire);
    };
  }, [stopHoldFire]);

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
  const maxAmmo = currentPlayer?.maxAmmo ?? 25;
  const magNum = currentPlayer?.magazineNumber ?? 1;
  const isAlive = Boolean(currentPlayer?.alive);
  const isReloading = Boolean(currentPlayer?.reloading);
  const magPct = isReloading ? reloadProgress : Math.max(0, Math.min(100, (ammo / maxAmmo) * 100));

  return (
    <div className="arena-root">
      {/* Live local rear camera feed */}
      <video ref={videoRef} className="arena-video" playsInline muted autoPlay />

      {/* AR Markers, Hit Zones, Crosshair, Beams & Sparks Canvas */}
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

      {/* Portrait Rotate Prompt (Non-blocking) */}
      {isPortrait && !rotateHintDismissed && (
        <div className="rotate-banner hud-interactive">
          <span>↻ Rotate horizontally for landscape play</span>
          <button
            type="button"
            style={{ background: 'transparent', color: '#fff', fontWeight: 800, padding: '0 4px' }}
            onClick={() => {
              enterLandscapeFullscreen();
              setRotateHintDismissed(true);
            }}
          >
            OK
          </button>
        </div>
      )}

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

      {/* Horizontal HUD Overlay */}
      <div className="arena-hud">
        <div className="hud-top-bar">
          {/* Top-Left: Player Info, HP Bar & Enemy Radar */}
          <div className="hud-top-left">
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

              <div
                className="hud-pill"
                style={{
                  borderColor: detectedCount > 0 ? 'var(--danger)' : 'rgba(0,240,255,0.25)',
                  color: detectedCount > 0 ? '#ff7a93' : 'var(--text-muted)',
                }}
              >
                {detectedCount > 0 ? `RADAR: ${detectedCount} IN VIEW` : 'RADAR: SCANNING'}
              </div>
            </div>

            <div className="hp-bar-container">
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', fontWeight: 800 }}>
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

          {/* Top-Right: Compact Controls */}
          <div className="hud-top-right hud-interactive">
            <div className="hud-top-row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="hud-pill"
                onClick={enterLandscapeFullscreen}
                title="Landscape Fullscreen"
              >
                ⛶ Fullscreen
              </button>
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
        </div>

        {/* Bottom Area: Magazine Left, Weapon Center, Hold-Fire & Reload Right */}
        <div className="hud-bottom-area">
          <div className="hud-ammo-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 700 }}>
              <span>{isReloading ? 'AUTO-RELOADING...' : `MAG #${magNum}`}</span>
              <span>AUTO</span>
            </div>
            <div className={`ammo-count ${ammo === 0 ? 'empty' : ''}`}>
              {ammo}
              <span style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}> / {maxAmmo}</span>
            </div>
            <div className="mag-bar-track">
              <div
                className={`mag-bar-fill ${isReloading ? 'reloading' : ''}`}
                style={{ width: `${magPct}%` }}
              />
            </div>
            {statusNotice && (
              <div style={{ fontSize: '0.7rem', color: '#fde68a', marginTop: 3 }}>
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
              onPointerDown={startHoldFire}
              onPointerUp={stopHoldFire}
              onPointerLeave={stopHoldFire}
              onPointerCancel={stopHoldFire}
              onContextMenu={(e) => e.preventDefault()}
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
