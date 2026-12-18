import React, { useState } from 'react';
import { useGame } from '../context/GameContext.jsx';
import { soundEngine } from '../services/sound.js';
import HowToPlayModal from './HowToPlayModal.jsx';
import SettingsModal from './SettingsModal.jsx';

export default function HomeScreen() {
  const { connectionStatus, setScreen } = useGame();
  const [showHowTo, setShowHowTo] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const statusLabel =
    connectionStatus === 'connected'
      ? 'Server Online'
      : connectionStatus === 'connecting'
      ? 'Connecting...'
      : 'Disconnected';

  const handlePlay = () => {
    soundEngine.unlock();
    setScreen('lobby');
  };

  return (
    <div className="screen-shell">
      <div className="screen-inner" style={{ justifyContent: 'space-between', paddingTop: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="status-pill">
            <span className={`status-dot ${connectionStatus}`} />
            <span>{statusLabel}</span>
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            AR LASER TAG
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, margin: '18px 0' }}>
          <div
            style={{
              width: 96,
              height: 96,
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(0,240,255,0.22) 0%, rgba(168,85,247,0.12) 60%, transparent 72%)',
              border: '1.5px solid rgba(0, 240, 255, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 0 36px rgba(0, 240, 255, 0.25)',
            }}
          >
            <svg width="54" height="54" viewBox="0 0 64 64" fill="none">
              <circle cx="32" cy="32" r="22" stroke="#00f0ff" strokeWidth="2.5" strokeDasharray="6 4" />
              <circle cx="32" cy="32" r="10" stroke="#a855f7" strokeWidth="2.5" />
              <line x1="32" y1="4" x2="32" y2="16" stroke="#00f0ff" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="32" y1="48" x2="32" y2="60" stroke="#00f0ff" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="4" y1="32" x2="16" y2="32" stroke="#00f0ff" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="48" y1="32" x2="60" y2="32" stroke="#00f0ff" strokeWidth="2.5" strokeLinecap="round" />
              <circle cx="32" cy="32" r="3.5" fill="#ffffff" />
            </svg>
          </div>

          <div>
            <h1 className="brand-logo">LIGHT WARS</h1>
            <p className="brand-subtitle">Mobile Multiplayer AR Arena</p>
          </div>
        </div>

        <div className="glass-card glow" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handlePlay}
            disabled={connectionStatus === 'disconnected'}
          >
            Play Multiplayer
          </button>

          <button type="button" className="btn btn-secondary" onClick={() => setShowHowTo(true)}>
            How to Play
          </button>

          <button type="button" className="btn btn-ghost" onClick={() => setShowSettings(true)}>
            Settings
          </button>
        </div>

        <p style={{ textAlign: 'center', fontSize: '0.75rem', color: 'var(--text-muted)', margin: '8px 0 0' }}>
          Camera feed stays 100% local on your device • Works on standard Android & iOS browsers
        </p>
      </div>

      {showHowTo && <HowToPlayModal onClose={() => setShowHowTo(false)} />}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
}
