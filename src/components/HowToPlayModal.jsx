import React from 'react';

export default function HowToPlayModal({ onClose }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: '1.25rem', color: 'var(--neon-cyan)' }}>
            How To Play
          </h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: '0.9rem', lineHeight: 1.5 }}>
          <div className="glass-card" style={{ padding: 12 }}>
            <strong style={{ color: 'var(--neon-cyan)' }}>1. Create or Join a Room</strong>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)' }}>
              One player creates a multiplayer room and shares the 6-character code. Up to 8 players
              (configurable) join with their nicknames.
            </p>
          </div>

          <div className="glass-card" style={{ padding: 12 }}>
            <strong style={{ color: 'var(--neon-purple)' }}>2. Equip Your Visual Marker</strong>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)' }}>
              Each player gets a unique high-contrast ArUco marker ID. Print it, tape it to your
              shirt/chest, or display it on another screen so opponents’ cameras can detect you.
            </p>
          </div>

          <div className="glass-card" style={{ padding: 12 }}>
            <strong style={{ color: 'var(--neon-blue)' }}>3. Aim & Lock Targets</strong>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)' }}>
              Allow rear camera access (camera video stays strictly on your device). Point your
              camera at an opponent’s marker to highlight them, then line up the crosshair or tap
              their detected marker box to lock aim.
            </p>
          </div>

          <div className="glass-card" style={{ padding: 12 }}>
            <strong style={{ color: 'var(--healthy)' }}>4. Fire, Reload & Survive</strong>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)' }}>
              Tap <strong>FIRE</strong> to shoot laser pulses and <strong>RELOAD</strong> when ammo
              runs low. Every shot and hit is verified by the server. Last surviving player wins!
            </p>
          </div>
        </div>

        <button type="button" className="btn btn-primary" style={{ marginTop: 16 }} onClick={onClose}>
          Got It
        </button>
      </div>
    </div>
  );
}
