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
            <strong style={{ color: 'var(--neon-cyan)' }}>1. Hold Your Phone Horizontally</strong>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)' }}>
              Light Wars plays in horizontal landscape mode for wide enemy detection and two-thumb
              combat controls.
            </p>
          </div>

          <div className="glass-card" style={{ padding: 12 }}>
            <strong style={{ color: 'var(--neon-purple)' }}>2. Equip Your Visual Marker</strong>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)' }}>
              Each player gets a unique ArUco marker ID. Print or wear it on your chest (or display
              it on a device) so opponent cameras detect you and estimate distance.
            </p>
          </div>

          <div className="glass-card" style={{ padding: 12 }}>
            <strong style={{ color: 'var(--neon-blue)' }}>3. Aim Zones & Range Damage</strong>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)' }}>
              Damage depends on where your shot lands and target distance:
              <br />• <strong>Headshot:</strong> 50 DMG • <strong>Body:</strong> 25 DMG •{' '}
              <strong>Bottom:</strong> 15 DMG (100% close, 80% mid, 60% far).
            </p>
          </div>

          <div className="glass-card" style={{ padding: 12 }}>
            <strong style={{ color: 'var(--healthy)' }}>4. Hold FIRE & 25-Bullet Magazines</strong>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)' }}>
              Hold <strong>FIRE</strong> to shoot continuously! Each magazine holds 25 bullets and
              automatically reloads when empty.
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
