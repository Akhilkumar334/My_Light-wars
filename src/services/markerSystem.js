// Modular Visual Marker Generation & Detection System
// Uses js-aruco2 (ARUCO_MIP_36h12 dictionary) over Canvas 2D ImageData.
// Estimates opponent range and projects Head (50), Middle (25), and Bottom (15) hit zones.

const DICTIONARY_NAME = 'ARUCO_MIP_36h12';
const MAX_DETECTION_WIDTH = 440; // Sharp enough for horizontal range detection while fast on Android

const ZONE_BASE_DAMAGE = {
  head: 50,
  middle: 25,
  bottom: 15,
};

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

  const vx = (px / procW) * videoW;
  const vy = (py / procH) * videoH;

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

export function estimateRangeInfo(markerHeightPx, viewHeightPx) {
  const safeViewH = Math.max(240, viewHeightPx || 400);
  const ratio = Math.max(0.02, markerHeightPx / safeViewH);
  const rawMeters = 0.45 / ratio;
  const rangeMeters = Math.min(20, Math.max(0.5, Math.round(rawMeters * 10) / 10));

  if (rangeMeters <= 2.5) {
    return { rangeMeters, multiplier: 1.0, rangeTier: 'CLOSE' };
  }
  if (rangeMeters <= 5.5) {
    return { rangeMeters, multiplier: 0.8, rangeTier: 'MID' };
  }
  return { rangeMeters, multiplier: 0.6, rangeTier: 'FAR' };
}

export function buildHitZones(bounds, center) {
  const { y, width, height } = bounds;
  const cx = center.x;

  const headW = Math.max(40, width * 0.92);
  const bodyW = Math.max(54, width * 1.38);

  const headTop = y - height * 1.15;
  const headHeight = Math.max(28, height * 1.0);

  const midTop = headTop + headHeight;
  const midHeight = Math.max(32, height * 1.2);

  const botTop = midTop + midHeight;
  const botHeight = Math.max(34, height * 1.3);

  return {
    head: {
      x: cx - headW / 2,
      y: headTop,
      width: headW,
      height: headHeight,
      label: 'HEAD',
      baseDamage: ZONE_BASE_DAMAGE.head,
    },
    middle: {
      x: cx - bodyW / 2,
      y: midTop,
      width: bodyW,
      height: midHeight,
      label: 'BODY',
      baseDamage: ZONE_BASE_DAMAGE.middle,
    },
    bottom: {
      x: cx - bodyW / 2,
      y: botTop,
      width: bodyW,
      height: botHeight,
      label: 'LOW',
      baseDamage: ZONE_BASE_DAMAGE.bottom,
    },
  };
}

/**
 * Detects visible ArUco markers in the live <video> element and maps them to opponents.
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
    const bounds = { x: minX, y: minY, width, height };
    const center = { x: cx, y: cy };
    const rangeInfo = estimateRangeInfo(height, viewHeight);
    const zones = buildHitZones(bounds, center);

    detected.push({
      markerId: marker.id,
      playerId: player.id,
      nickname: player.nickname,
      hp: player.hp,
      maxHp: player.maxHp,
      corners: screenCorners,
      bounds,
      center,
      zones,
      ...rangeInfo,
      detectedAt: Date.now(),
    });
  }

  return detected;
}

/**
 * Checks whether an aim point (crosshair) lands in a detected opponent's Head, Middle, or Bottom zone.
 * Returns { target, hitZone, rangeMeters, rangeTier, multiplier, estimatedDamage } or null.
 */
export function findTargetAtPoint(detectedTargets, aimX, aimY) {
  let bestMatch = null;
  let bestDist = Infinity;

  for (const target of detectedTargets) {
    const zoneEntries = [
      ['head', target.zones.head],
      ['middle', target.zones.middle],
      ['bottom', target.zones.bottom],
    ];

    for (const [zoneName, box] of zoneEntries) {
      const padX = 12;
      const padY = 6;
      if (
        aimX >= box.x - padX &&
        aimX <= box.x + box.width + padX &&
        aimY >= box.y - padY &&
        aimY <= box.y + box.height + padY
      ) {
        const boxCenterX = box.x + box.width / 2;
        const boxCenterY = box.y + box.height / 2;
        const dist = Math.hypot(aimX - boxCenterX, aimY - boxCenterY);
        if (dist < bestDist) {
          bestDist = dist;
          bestMatch = {
            target,
            hitZone: zoneName,
            rangeMeters: target.rangeMeters,
            rangeTier: target.rangeTier,
            multiplier: target.multiplier,
            estimatedDamage: Math.max(1, Math.round(box.baseDamage * target.multiplier)),
          };
        }
      }
    }
  }

  return bestMatch;
}
