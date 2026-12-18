import React, { useMemo } from 'react';
import { generateMarkerSVG } from '../services/markerSystem.js';

export default function MarkerCardModal({ markerId, nickname, onClose }) {
  const svgMarkup = useMemo(() => generateMarkerSVG(markerId), [markerId]);

  const handleDownload = () => {
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lightwars-marker-${markerId}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    const win = window.open('', '_blank', 'width=520,height=640');
    if (!win) return;
    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Light Wars Marker #${markerId}</title>
          <style>
            body {
              margin: 0;
              min-height: 100vh;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              font-family: sans-serif;
              background: #fff;
              color: #000;
            }
            .card {
              border: 4px solid #000;
              padding: 28px;
              text-align: center;
              border-radius: 16px;
            }
            .marker {
              width: 320px;
              height: 320px;
              margin: 16px auto;
            }
            .marker svg {
              width: 100%;
              height: 100%;
            }
            h1 { margin: 0 0 6px; font-size: 26px; letter-spacing: 2px; }
            p { margin: 4px 0; font-size: 16px; font-weight: bold; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>LIGHT WARS</h1>
            <p>${nickname || 'Player'} — TARGET ID #${markerId}</p>
            <div class="marker">${svgMarkup}</div>
            <p>Attach visibly on chest / back or display on screen</p>
          </div>
          <script>window.onload = () => window.print();</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--neon-cyan)' }}>
              Player Visual Marker
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              {nickname || 'Player'} • ArUco ID #{markerId}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div
          style={{
            background: '#ffffff',
            borderRadius: 16,
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 8,
            marginBottom: 14,
          }}
        >
          <div
            style={{ width: 'min(62vw, 240px)', height: 'min(62vw, 240px)' }}
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
          <span style={{ color: '#0f172a', fontWeight: 800, fontSize: '0.9rem', letterSpacing: '0.08em' }}>
            MARKER #{markerId} • {(nickname || 'PLAYER').toUpperCase()}
          </span>
        </div>

        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: '0 0 14px', lineHeight: 1.45 }}>
          Other players point their smartphone rear camera at this marker to detect and lock onto you.
          You can print this marker, wear it, or display it on a second device screen.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={handleDownload}>
            Download SVG
          </button>
          <button type="button" className="btn btn-primary" onClick={handlePrint}>
            Print Marker
          </button>
        </div>
      </div>
    </div>
  );
}
