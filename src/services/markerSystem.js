// Modular Visual Marker & Human/Device Detection System
// Layer 1: Exact ArUco marker detection (js-aruco2 ARUCO_MIP_36h12)
// Layer 2: Lightweight Canvas 2D human face/body & device silhouette detection
// Estimates range and projects Head (50), Middle (25), and Bottom (15) hit zones.

const DICTIONARY_NAME = 'ARUCO_MIP_36h12';
const MAX_DETECTION_WIDTH = 440;
const HUMAN_GRID_COLS = 16;

const ZONE_BASE_DAMAGE = {
  head: 50,
  middle: 25,
  bottom: 15,
};

let cachedDetector = null;
let cachedDictionary = null;
let offscreenCanvas = null;
let offscreenCtx = null;
let humanCanvas = null;
let humanCtx = null;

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

export function estimateRangeInfo(refHeightPx, viewHeightPx) {
  const safeViewH = Math.max(240, viewHeightPx || 400);
  const ratio = Math.max(0.02, refHeightPx / safeViewH);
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

  const headW = Math.max(44, width * 0.95);
  const bodyW = Math.max(60, width * 1.45);

  const headTop = y - height * 1.15;
  const headHeight = Math.max(32, height * 1.0);

  const midTop = headTop + headHeight;
  const midHeight = Math.max(38, height * 1.25);

  const botTop = midTop + midHeight;
  const botHeight = Math.max(40, height * 1.35);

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
 * Pure-JS lightweight Canvas 2D detector for human skin/face + torso/device clusters.
 * Returns normalized bounding boxes in imageData pixel space so it works in both browser and Node tests.
 */
export function detectHumanClustersInImageData(imageData) {
  const { width: w, height: h, data } = imageData;
  if (!w || !h || !data) return [];

  const cols = HUMAN_GRID_COLS;
  const cellW = Math.max(1, Math.floor(w / cols));
  const rows = Math.max(4, Math.floor(h / cellW));
  const totalCells = cols * rows;

  const skinCounts = new Uint16Array(totalCells);
  const brightCounts = new Uint16Array(totalCells);
  const edgeCounts = new Uint16Array(totalCells);

  for (let y = 0; y < rows * cellW; y++) {
    const gr = Math.floor(y / cellW);
    let prevY = 0;
    for (let x = 0; x < cols * cellW; x++) {
      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

      const gc = Math.floor(x / cellW);
      const cellIdx = gr * cols + gc;

      // YCbCr skin chrominance detection
      if (luma > 45 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 175) {
        skinCounts[cellIdx]++;
      }

      // Bright phone/tablet screen detection
      const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
      const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
      if (luma > 215 && maxC - minC < 48) {
        brightCounts[cellIdx]++;
      }

      if (x > 0 && Math.abs(luma - prevY) > 22) {
        edgeCounts[cellIdx]++;
      }
      prevY = luma;
    }
  }

  const cellArea = cellW * cellW;
  const isSeed = new Uint8Array(totalCells);
  const seedKind = new Uint8Array(totalCells); // 1 = skin/human, 2 = device screen

  for (let i = 0; i < totalCells; i++) {
    const skinRatio = skinCounts[i] / cellArea;
    const brightRatio = brightCounts[i] / cellArea;
    const edgeRatio = edgeCounts[i] / cellArea;

    if (skinRatio >= 0.16) {
      isSeed[i] = 1;
      seedKind[i] = 1;
    } else if (brightRatio >= 0.38 && edgeRatio >= 0.08) {
      isSeed[i] = 1;
      seedKind[i] = 2;
    }
  }

  // Group connected cells via BFS
  const visited = new Uint8Array(totalCells);
  const clusters = [];

  for (let i = 0; i < totalCells; i++) {
    if (!isSeed[i] || visited[i]) continue;
    const queue = [i];
    visited[i] = 1;

    let minC = cols;
    let maxC = -1;
    let minR = rows;
    let maxR = -1;
    let totalSkin = 0;
    let totalBright = 0;
    let cellCount = 0;

    while (queue.length > 0) {
      const curr = queue.pop();
      const r = Math.floor(curr / cols);
      const c = curr % cols;
      cellCount++;
      totalSkin += skinCounts[curr];
      totalBright += brightCounts[curr];

      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;

      const neighbors = [
        r > 0 ? (r - 1) * cols + c : -1,
        r < rows - 1 ? (r + 1) * cols + c : -1,
        c > 0 ? r * cols + (c - 1) : -1,
        c < cols - 1 ? r * cols + (c + 1) : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && isSeed[n] && !visited[n]) {
          visited[n] = 1;
          queue.push(n);
        }
      }
    }

    // Reject tiny single-pixel noise or full-frame washed-out glare (> 75% of screen)
    if (cellCount >= 1 && cellCount <= totalCells * 0.72) {
      const density = totalSkin / (cellCount * cellArea);
      if (cellCount >= 2 || density >= 0.28 || totalBright / (cellCount * cellArea) >= 0.5) {
        clusters.push({
          x: minC * cellW,
          y: minR * cellW,
          width: (maxC - minC + 1) * cellW,
          height: (maxR - minR + 1) * cellW,
          kind: totalSkin >= totalBright ? 'human' : 'device',
          score: cellCount * 10 + totalSkin,
        });
      }
    }
  }

  clusters.sort((a, b) => b.score - a.score);
  return clusters.slice(0, 3);
}

/**
 * Detects visible opponents in the live <video> element:
 * 1) Exact ArUco visual markers mapped to opponents
 * 2) Fallback Human/Device visual detection mapped to the active opponent
 */
export function detectOpponentsInVideo(
  videoEl,
  viewWidth,
  viewHeight,
  opponentsByMarkerId,
  fallbackOpponent = null
) {
  if (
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

  const detected = [];
  const seenPlayerIds = new Set();

  // Layer 1: Exact ArUco marker detection
  const detector = getDetector();
  if (detector) {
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
      rawMarkers = [];
    }

    for (const marker of rawMarkers) {
      const player = opponentsByMarkerId.get(marker.id);
      if (!player || !player.alive || !player.connected) continue;
      if (seenPlayerIds.has(player.id)) continue;
      seenPlayerIds.add(player.id);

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
        source: 'marker',
        markerId: marker.id,
        playerId: player.id,
        nickname: player.nickname,
        hp: player.hp,
        maxHp: player.maxHp,
        bounds,
        center,
        zones,
        ...rangeInfo,
        detectedAt: Date.now(),
      });
    }
  }

  // Layer 2: Human Body / Device Detection if no ArUco markers were found
  if (detected.length === 0 && fallbackOpponent && fallbackOpponent.alive && fallbackOpponent.connected) {
    const hW = 160;
    const hH = Math.max(80, Math.round(hW * aspect));
    if (!humanCanvas) {
      humanCanvas = document.createElement('canvas');
      humanCtx = humanCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (humanCanvas.width !== hW || humanCanvas.height !== hH) {
      humanCanvas.width = hW;
      humanCanvas.height = hH;
    }

    humanCtx.drawImage(videoEl, 0, 0, hW, hH);
    const hData = humanCtx.getImageData(0, 0, hW, hH);
    const clusters = detectHumanClustersInImageData(hData);

    if (clusters.length > 0) {
      const topCluster = clusters[0];
      const tl = mapFramePointToViewport(
        topCluster.x,
        topCluster.y,
        hW,
        hH,
        videoW,
        videoH,
        viewWidth,
        viewHeight
      );
      const br = mapFramePointToViewport(
        topCluster.x + topCluster.width,
        topCluster.y + topCluster.height,
        hW,
        hH,
        videoW,
        videoH,
        viewWidth,
        viewHeight
      );

      const cw = Math.max(48, br.x - tl.x);
      const ch = Math.max(48, br.y - tl.y);
      const cx = tl.x + cw / 2;

      // Anchor chest/torso box below detected face (or on detected device)
      const isHumanHead = topCluster.kind === 'human';
      const torsoBounds = isHumanHead
        ? {
            x: cx - cw * 0.75,
            y: br.y,
            width: cw * 1.5,
            height: Math.max(54, ch * 1.35),
          }
        : {
            x: tl.x,
            y: tl.y,
            width: cw,
            height: ch,
          };

      const torsoCenter = {
        x: cx,
        y: torsoBounds.y + torsoBounds.height / 2,
      };
      const rangeInfo = estimateRangeInfo(Math.max(ch, torsoBounds.height * 0.75), viewHeight);
      const zones = buildHitZones(torsoBounds, torsoCenter);

      detected.push({
        source: topCluster.kind,
        markerId: fallbackOpponent.markerId,
        playerId: fallbackOpponent.id,
        nickname: fallbackOpponent.nickname,
        hp: fallbackOpponent.hp,
        maxHp: fallbackOpponent.maxHp,
        bounds: torsoBounds,
        center: torsoCenter,
        zones,
        ...rangeInfo,
        detectedAt: Date.now(),
      });
    }
  }

  return detected;
}

/**
 * Checks whether an aim point (fixed center crosshair) lands in a detected opponent's
 * Head (50), Middle (25), or Bottom (15) zone.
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
      const padX = 16;
      const padY = 8;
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
