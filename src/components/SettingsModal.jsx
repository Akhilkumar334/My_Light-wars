import React from 'react';
import { useGame } from '../context/GameContext.jsx';
import { soundEngine } from '../services/sound.js';

export default function SettingsModal({ onClose }) {
  const { settings, updateSettings } = useGame();

  const toggleSound = () => {
    const next = !settings.soundEnabled;
    updateSettings({ soundEnabled: next });
    if (next) {
      soundEngine.setEnabled(true);
      soundEngine.unlock();
      soundEngine.playHitConfirm();
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h2 style={{ margin: 0, fontSize: '1.25rem', color: 'var(--neon-cyan)' }}>
            Settings
          </h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Done
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label className="field-label" htmlFor="settings-nickname">
              Default Callsign / Nickname
            </label>
            <input
              id="settings-nickname"
              type="text"
              maxLength={18}
              className="input-field"
              placeholder="e.g. NovaStriker"
              value={settings.nickname}
              onChange={(e) => updateSettings({ nickname: e.target.value })}
            />
          </div>

          <div
            className="glass-card"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 12 }}
          >
            <div>
              <div style={{ fontWeight: 700 }}>Sound Effects</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Synthesized laser, hit & damage audio
              </div>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${settings.soundEnabled ? 'btn-primary' : 'btn-ghost'}`}
              onClick={toggleSound}
            >
              {settings.soundEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          <div
            className="glass-card"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 12 }}
          >
            <div>
              <div style={{ fontWeight: 700 }}>Haptic Vibration</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Vibrate when taking damage (mobile)
              </div>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${settings.vibrationEnabled ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => updateSettings({ vibrationEnabled: !settings.vibrationEnabled })}
            >
              {settings.vibrationEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          <div>
            <label className="field-label" htmlFor="settings-cam-quality">
              Camera Performance Preset
            </label>
            <select
              id="settings-cam-quality"
              className="input-field"
              value={settings.cameraQuality}
              onChange={(e) => updateSettings({ cameraQuality: e.target.value })}
            >
              <option value="eco">Eco (480p) — Best for older Android</option>
              <option value="balanced">Balanced (720p) — Recommended</option>
              <option value="high">High (1080p) — Sharpest markers</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
