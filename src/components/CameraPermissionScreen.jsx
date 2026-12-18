import React, { useEffect, useRef } from 'react';
import { useGame } from '../context/GameContext.jsx';

export default function CameraPermissionScreen() {
  const {
    room,
    cameraStream,
    cameraError,
    cameraLoading,
    availableCameras,
    acquireCamera,
    switchCamera,
    setScreen,
    leaveRoom,
  } = useGame();

  const videoRef = useRef(null);

  useEffect(() => {
    if (!cameraStream) {
      acquireCamera({ targetFacing: 'environment' });
    }
  }, []);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !cameraStream) return;
    videoEl.srcObject = cameraStream;
    videoEl.play().catch(() => {});
  }, [cameraStream]);

  const isPlaying = room?.status === 'playing';

  const handleBack = () => {
    if (room) {
      setScreen('lobby');
    } else {
      setScreen('home');
    }
  };

  return (
    <div className="screen-shell">
      <div className="screen-inner" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleBack}>
            ← Back to Lobby
          </button>
          {isPlaying && (
            <button type="button" className="btn btn-danger btn-sm" onClick={leaveRoom}>
              Leave Match
            </button>
          )}
        </div>

        <div className="glass-card glow" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ textAlign: 'center' }}>
            <h2 style={{ margin: 0, color: 'var(--neon-cyan)', letterSpacing: '0.06em' }}>
              CAMERA ACCESS
            </h2>
            <p style={{ margin: '6px 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Rear camera is used locally to scan opponent visual markers. No video is recorded or
              transmitted.
            </p>
          </div>

          <div
            style={{
              position: 'relative',
              width: '100%',
              aspectRatio: '3 / 4',
              maxHeight: '46dvh',
              borderRadius: 16,
              overflow: 'hidden',
              background: '#02040a',
              border: '1px solid var(--border-glow)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {cameraStream ? (
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : cameraLoading ? (
              <div style={{ textAlign: 'center', padding: 20, color: 'var(--neon-cyan)' }}>
                Requesting rear camera permission...
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: 20 }}>
                <div style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 8 }}>
                  Camera Unavailable
                </div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  {cameraError || 'Tap Retry below to grant camera access.'}
                </div>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {cameraStream && availableCameras.length > 1 && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={switchCamera}
                disabled={cameraLoading}
              >
                Switch Camera ({availableCameras.length} detected)
              </button>
            )}

            {!cameraStream && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => acquireCamera({ targetFacing: 'environment' })}
                disabled={cameraLoading}
              >
                {cameraLoading ? 'Opening Camera...' : 'Allow / Retry Camera'}
              </button>
            )}

            {cameraStream && isPlaying && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setScreen('gameplay')}
              >
                Enter Arena →
              </button>
            )}

            {cameraStream && !isPlaying && (
              <button type="button" className="btn btn-primary" onClick={() => setScreen('lobby')}>
                Camera Ready • Return to Lobby
              </button>
            )}
          </div>
        </div>

        <div style={{ height: 8 }} />
      </div>
    </div>
  );
}
