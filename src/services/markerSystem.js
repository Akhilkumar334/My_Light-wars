// Modular Visual Marker Generation & Detection System
// Uses js-aruco2 (ARUCO_MIP_36h12 dictionary) over Canvas 2D ImageData.
// Designed so another CV tracker (e.g., WebWorker / TensorFlow / AprilTag) can swap in cleanly.

const DICTIONARY_NAME = 'ARUCO_MIP_36h12';
const MAX_DETECTION_WIDTH = 360; // Balanced for fast CPU detection on low-end Android phones

let cachedDetector = null;
let cachedDictionary = null;
let offscreenCanvas = null;
let offscreenCtx = null;

function getAR() {
  if (typeof window === 'undefined' || !window.AR) {
    return null;
  }
  return window.AR;
}

export function isMarkerDetectorReady() {
  return Boolean(getAR()?.Detector && getAR()?.Dictionary);
}

function getDetector() {
  const AR = getAR();
  if (!AR) return null;
  if (!cachedDetector) {
    cachedDetector = new AR.Detector({
      dictionaryName: DICTIONARY_NAME,
      maxHammingDistance: 7,
    });
  }
  return cachedDetector;
}

function getDictionary() {
  const AR = getAR();
  if (!AR) return null;
  if (!cachedDictionary) {
    cachedDictionary = new AR.Dictionary(DICTIONARY_NAME);
  }
  return cachedDictionary;
}

/**
 * Generates an SVG string for a player's unique visual marker ID.
 * Includes a crisp white quiet-zone border required for reliable ArUco corner detection.
 */
export function generateMarkerSVG(markerId) {
  const dict = getDictionary();
  const safeId = Math.max(0, Math.min(249, Number(markerId) || 1));
  if (!dict) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fff"/><text x="50" y="55" font-size="24" text-anchor="middle" fill="#000">#${safeId}</text></svg>`;
  }

  const rawSvg = dict.generateSVG(safeId);
  // Wrap or pad the generated SVG with a generous white quiet zone for camera detection
  const innerMatch = rawSvg.match(/<svg[^>]*viewBox="0 0 (\d+) (\d+)"[^>]*>([\s\S]*)<\/svg>/i);
  if (!innerMatch) return rawSvg;

  const w = Number(innerMatch[1]);
  const h = Number(innerMatch[2]);
  const inner = innerMatch[3];
  const pad = 1.5;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}" shape-rendering="crispEdges">
    <rect x="${-pad}" y="${-pad}" width="${w + pad * 2}" height="${h + pad * 2}" fill="#ffffff" />
    ${inner}
  </svg>`;
}

/**
 * Maps coordinates from video frame space (procW x procH) to screen viewport space (viewW x viewH)
 * accounting for CSS `object-fit: cover` scaling and centering.
 */
export function mapFramePointToViewport(px, py, procW, procH, videoW, videoH, viewW, viewH) {
  if (!procW || !procH || !videoW || !videoH || !viewW || !viewH) {
    return { x: px, y: py };
  }

  // First map processed canvas coords back to native video coords
  const vx = (px / procW) * videoW;
  const vy = (py / procH) * videoH;

  // object-fit: cover uses the larger scale ratio so video covers viewport
  const scale = Math.max(viewW / videoW, viewH / videoH);
  const renderedW = videoW * scale;
  const renderedH = videoH * scale;
  const offsetX = (viewW - renderedW) / 2;
  const offsetY = (viewH - renderedH) / 2;

  return {
    x: vx * scale + offsetX,
    y: vy * scale + offsetY,
  };
}

/**
 * Detects visible ArUco markers in the live <video> element and maps them to opponents.
 * Returns an array of detected target descriptors in screen coordinates.
 */
export function detectOpponentsInVideo(videoEl, viewWidth, viewHeight, opponentsByMarkerId) {
  const detector = getDetector();
  if (
    !detector ||
    !videoEl ||
    videoEl.readyState < 2 ||
    !videoEl.videoWidth ||
    !videoEl.videoHeight ||
    !viewWidth ||
    !viewHeight
  ) {
    return [];
  }

  const videoW = videoEl.videoWidth;
  const videoH = videoEl.videoHeight;
  const aspect = videoH / videoW;
  const procW = Math.min(MAX_DETECTION_WIDTH, videoW);
  const procH = Math.max(1, Math.round(procW * aspect));

  if (!offscreenCanvas) {
    offscreenCanvas = document.createElement('canvas');
    offscreenCtx = offscreenCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (offscreenCanvas.width !== procW || offscreenCanvas.height !== procH) {
    offscreenCanvas.width = procW;
    offscreenCanvas.height = procH;
  }

  offscreenCtx.drawImage(videoEl, 0, 0, procW, procH);
  const imageData = offscreenCtx.getImageData(0, 0, procW, procH);

  let rawMarkers = [];
  try {
    rawMarkers = detector.detect(imageData) || [];
  } catch {
    return [];
  }

  const detected = [];
  const seenMarkerIds = new Set();

  for (const marker of rawMarkers) {
    const player = opponentsByMarkerId.get(marker.id);
    if (!player || !player.alive || !player.connected) continue;
    if (seenMarkerIds.has(marker.id)) continue;
    seenMarkerIds.add(marker.id);

    const screenCorners = marker.corners.map((c) =>
      mapFramePointToViewport(c.x, c.y, procW, procH, videoW, videoH, viewWidth, viewHeight)
    );

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const c of screenCorners) {
      if (c.x < minX) minX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.x > maxX) maxX = c.x;
      if (c.y > maxY) maxY = c.y;
    }

    const width = Math.max(24, maxX - minX);
    const height = Math.max(24, maxY - minY);
    const cx = minX + width / 2;
    const cy = minY + height / 2;

    detected.push({
      markerId: marker.id,
      playerId: player.id,
      nickname: player.nickname,
      hp: player.hp,
      maxHp: player.maxHp,
      corners: screenCorners,
      bounds: { x: minX, y: minY, width, height },
      center: { x: cx, y: cy },
      detectedAt: Date.now(),
    });
  }

  return detected;
}

/**
 * Checks whether an aim point (crosshair) hits/locks onto a detected opponent box.
 * Uses a slight padding margin for mobile ergonomics without fabricating invisible targets.
 */
export function findTargetAtPoint(detectedTargets, aimX, aimY) {
  let best = null;
  let bestDist = Infinity;

  for (const target of detectedTargets) {
    const { x, y, width, height } = target.bounds;
    const padX = Math.max(22, width * 0.35);
    const padY = Math.max(22, height * 0.35);

    if (
      aimX >= x - padX &&
      aimX <= x + width + padX &&
      aimY >= y - padY &&
      aimY <= y + height + padY
    ) {
      const dx = aimX - target.center.x;
      const dy = aimY - target.center.y;
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        best = target;
      }
    }
  }

  return best;
}
