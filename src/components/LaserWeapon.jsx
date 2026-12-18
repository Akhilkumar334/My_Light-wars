import React from 'react';

export default function LaserWeapon({ recoiling, reloading, flashActive }) {
  return (
    <div className="weapon-slot" aria-hidden="true">
      <div
        className={`weapon-body ${recoiling ? 'recoiling' : ''} ${
          reloading ? 'reloading' : ''
        }`}
      >
        <svg viewBox="0 0 260 210" width="100%" height="auto" fill="none">
          <defs>
            <linearGradient id="gunBody" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1e293b" />
              <stop offset="50%" stopColor="#0f172a" />
              <stop offset="100%" stopColor="#020617" />
            </linearGradient>
            <linearGradient id="gunRail" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#a855f7" />
            </linearGradient>
            <radialGradient id="muzzleGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="35%" stopColor="#00f0ff" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#00f0ff" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Muzzle Flash */}
          {flashActive && (
            <g className="muzzle-flash">
              <circle cx="130" cy="34" r="34" fill="url(#muzzleGlow)" />
              <polygon
                points="130,2 138,26 164,34 138,42 130,66 122,42 96,34 122,26"
                fill="#e0f2fe"
                opacity="0.95"
              />
            </g>
          )}

          {/* Barrel Emitter Tip */}
          <rect x="116" y="34" width="28" height="26" rx="4" fill="#0f172a" stroke="#00f0ff" strokeWidth="2" />
          <rect x="122" y="38" width="16" height="8" rx="2" fill={flashActive ? '#ffffff' : '#00f0ff'} />

          {/* Main Upper Chassis */}
          <path
            d="M106 58 L154 58 L172 130 L176 208 L84 208 L88 130 Z"
            fill="url(#gunBody)"
            stroke="#334155"
            strokeWidth="2.5"
          />

          {/* Side Cooling Vents & Neon Energy Rails */}
          <path d="M97 88 L108 88 L103 142 L91 142 Z" fill="url(#gunRail)" opacity="0.88" />
          <path d="M163 88 L152 88 L157 142 L169 142 Z" fill="url(#gunRail)" opacity="0.88" />

          {/* Top Energy Core */}
          <rect
            x="118"
            y="72"
            width="24"
            height="68"
            rx="6"
            fill="#090f24"
            stroke="#38bdf8"
            strokeWidth="1.8"
          />
          <rect
            x="124"
            y="79"
            width="12"
            height="54"
            rx="3"
            fill={reloading ? '#f59e0b' : '#00f0ff'}
            opacity="0.9"
          />

          {/* Rear Sight / Grip Housing */}
          <path
            d="M92 152 L168 152 L182 210 L78 210 Z"
            fill="#090d1e"
            stroke="#475569"
            strokeWidth="2"
          />
          <circle cx="130" cy="176" r="10" fill="#1e293b" stroke="#a855f7" strokeWidth="2.2" />
          <circle cx="130" cy="176" r="4" fill={reloading ? '#f59e0b' : '#a855f7'} />
        </svg>
      </div>
    </div>
  );
}
