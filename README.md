# LIGHT WARS — Mobile-First Multiplayer AR Laser Tag

A real-time, mobile-first multiplayer augmented-reality laser tag game built with React, Vite, HTML5 Canvas 2D, MediaDevices Camera API, `js-aruco2`, Express, and Socket.IO. Designed for ordinary Android and iOS smartphones without requiring ARCore or ARKit.

## Features

- **Mobile-First Portrait UI**: Safe-area support, touch-optimized `FIRE` & `RELOAD` controls, landscape fallback, and zero-pinch/scroll gameplay arena.
- **Local Camera Feed**: Uses `navigator.mediaDevices.getUserMedia` defaulting to the rear camera (`facingMode: 'environment'`) with multi-camera switching. Camera video stays strictly local on the player's device.
- **Visual Marker Detection (`ARUCO_MIP_36h12`)**:
  - Every player is assigned a unique ArUco marker ID in the room.
  - Players can view, download (SVG), or print their marker directly from the lobby or gameplay HUD.
  - Real-time Canvas 2D marker detection highlights visible opponent markers with HP bars and lock-on brackets. Players can aim the crosshair or tap a detected marker box to lock onto an opponent.
- **Authoritative Multiplayer Backend**:
  - Server-side validation of room codes, match configuration, ammunition, reload timing, fire-rate limits, duplicate shot rejection, hit damage, eliminations, disconnects/reconnections, and win conditions.
- **Synthesized Sci-Fi Audio & Haptics**:
  - Web Audio API sound effects (laser shot, reload, hit confirm, damage, elimination, victory) with zero copyrighted audio assets, plus optional mobile vibration.

## Project Structure

- `server/index.js` — Express + Socket.IO server (optional HTTPS via `SSL_KEY_PATH` / `SSL_CERT_PATH`, serves `dist/` in production)
- `server/gameManager.js` — Authoritative room, combat, timer, and disconnect/reconnect state machine
- `server/constants.js` — Default match rules and server limits
- `src/services/markerSystem.js` — Modular `js-aruco2` marker generator & Canvas video frame detector
- `src/services/camera.js` — MediaDevices camera permission, quality presets, and device switching
- `src/services/sound.js` — Web Audio API sci-fi synthesizer
- `src/context/GameContext.jsx` — Screen router, Socket.IO synchronization, and stream lifecycle
- `src/components/` — Home, Lobby, Camera Permission, Gameplay HUD, Laser Weapon, Marker Modal, and Game Over screens

## Running Locally

```bash
npm install
npm run dev
```

- Frontend dev server: `http://localhost:5173`
- Backend Socket.IO server: `http://localhost:3001`

### Production Build & Start

```bash
npm run build
npm start
```

## Playing on Smartphones (HTTPS Requirement)

Browsers require a **secure context (HTTPS)** to grant `getUserMedia` camera access on any host other than `localhost`. To play across phones on Wi-Fi or over the internet:

1. **Cloud Deployment (Recommended)**: Deploy to a platform with automatic HTTPS (e.g. Render, Railway, Fly.io) using `npm run build` and `npm start`.
2. **Local LAN / Reverse Proxy**: Terminate TLS with Caddy, Nginx, Cloudflare Tunnel, or provide `SSL_KEY_PATH` and `SSL_CERT_PATH` environment variables when running `server/index.js`.

## Running Tests

```bash
# Authoritative Socket.IO + ArUco marker tests
npm test

# Two-session headless Chrome mobile (390x844) E2E test (requires production server on port 3001)
node tests/browser-e2e.mjs
```
