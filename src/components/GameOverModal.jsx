import React from 'react';
import { useGame } from '../context/GameContext.jsx';

export default function GameOverModal() {
  const { gameOverData, playerId, isHost, returnToLobby, leaveRoom } = useGame();

  if (!gameOverData) return null;

  const isWinner = gameOverData.winnerId === playerId;
  const winnerName = gameOverData.winner?.nickname || 'No Survivor';
  const standings = gameOverData.standings || [];

  return (
    <div className="modal-backdrop">
      <div className="modal-panel" style={{ borderColor: isWinner ? 'var(--neon-cyan)' : 'var(--neon-purple)' }}>
        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <div
            style={{
              fontSize: '0.78rem',
              letterSpacing: '0.2em',
              textTransform: 'uppercase',
              color: isWinner ? 'var(--neon-cyan)' : 'var(--text-muted)',
              fontWeight: 700,
            }}
          >
            Match Complete
          </div>
          <h2
            style={{
              margin: '6px 0 4px',
              fontSize: '1.8rem',
              fontWeight: 900,
              color: isWinner ? 'var(--neon-cyan)' : '#ffffff',
            }}
          >
            {isWinner ? 'VICTORY!' : `${winnerName} WINS`}
          </h2>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            {gameOverData.endReason === 'time-expired'
              ? 'Match timer expired'
              : 'Last surviving player standing'}
          </p>
        </div>

        <div className="glass-card" style={{ padding: 12, marginBottom: 16 }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr auto auto auto',
              gap: 8,
              fontSize: '0.72rem',
              color: 'var(--text-muted)',
              fontWeight: 700,
              textTransform: 'uppercase',
              paddingBottom: 8,
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            <span>Player</span>
            <span>Kills</span>
            <span>DMG</span>
            <span>HP</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
            {standings.map((p, idx) => (
              <div
                key={p.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr auto auto auto',
                  gap: 10,
                  alignItems: 'center',
                  fontSize: '0.88rem',
                  padding: '6px 8px',
                  borderRadius: 10,
                  background: p.id === playerId ? 'rgba(0,240,255,0.12)' : 'transparent',
                }}
              >
                <span style={{ fontWeight: 700 }}>
                  #{idx + 1} {p.nickname} {p.id === playerId ? '(You)' : ''}
                </span>
                <span style={{ fontWeight: 800, color: 'var(--neon-cyan)', minWidth: 32, textAlign: 'right' }}>
                  {p.kills}
                </span>
                <span style={{ color: 'var(--text-muted)', minWidth: 38, textAlign: 'right' }}>
                  {p.damageDealt}
                </span>
                <span
                  style={{
                    color: p.alive ? 'var(--healthy)' : 'var(--danger)',
                    fontWeight: 700,
                    minWidth: 38,
                    textAlign: 'right',
                  }}
                >
                  {p.alive ? `${p.hp}` : 'KO'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {isHost ? (
            <button type="button" className="btn btn-primary" onClick={returnToLobby}>
              Return to Lobby (Rematch)
            </button>
          ) : (
            <div style={{ textAlign: 'center', fontSize: '0.84rem', color: 'var(--text-muted)', padding: '6px 0' }}>
              Waiting for host to return to lobby...
            </div>
          )}
          <button type="button" className="btn btn-danger" onClick={leaveRoom}>
            Leave Room
          </button>
        </div>
      </div>
    </div>
  );
}
