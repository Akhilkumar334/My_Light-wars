import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  buildHitZones,
  detectHumanClustersInImageData,
  estimateRangeInfo,
  findTargetAtPoint,
} from '../src/services/markerSystem.js';

function loadArucoGlobals() {
  const cvCode = fs.readFileSync(path.resolve('public/vendor/cv.js'), 'utf8');
  const arucoCode = fs.readFileSync(path.resolve('public/vendor/aruco.js'), 'utf8');
  const sandbox = {};
  sandbox.this = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(cvCode, sandbox);
  vm.runInContext(arucoCode, sandbox);
  return sandbox;
}

test('ARUCO_MIP_36h12 generates and detects unique player markers from RGBA frames', () => {
  const { AR } = loadArucoGlobals();
  const dict = new AR.Dictionary('ARUCO_MIP_36h12');
  const detector = new AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12', maxHammingDistance: 7 });

  for (const markerId of [1, 2, 7, 15]) {
    const svg = dict.generateSVG(markerId);
    const sizeMatch = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
    assert.ok(sizeMatch, 'SVG should have viewBox');
    const gridN = Number(sizeMatch[1]);

    const imgSize = 200;
    const cellPx = 16;
    const origin = (imgSize - gridN * cellPx) / 2;
    const data = new Uint8ClampedArray(imgSize * imgSize * 4);
    data.fill(255);

    const rectRegex = /<rect[^>]*x="(\d+)"[^>]*y="(\d+)"[^>]*width="(\d+)"[^>]*height="(\d+)"[^>]*fill="([^"]+)"/g;
    let m;
    while ((m = rectRegex.exec(svg)) !== null) {
      const val = m[5] === 'black' ? 0 : 255;
      const rx = Number(m[1]);
      const ry = Number(m[2]);
      const rw = Number(m[3]);
      const rh = Number(m[4]);

      const pxStart = Math.round(origin + rx * cellPx);
      const pyStart = Math.round(origin + ry * cellPx);
      const pxEnd = Math.round(origin + (rx + rw) * cellPx);
      const pyEnd = Math.round(origin + (ry + rh) * cellPx);

      for (let py = pyStart; py < pyEnd; py++) {
        for (let px = pxStart; px < pxEnd; px++) {
          const idx = (py * imgSize + px) * 4;
          data[idx] = val;
          data[idx + 1] = val;
          data[idx + 2] = val;
          data[idx + 3] = 255;
        }
      }
    }

    const detected = detector.detect({ width: imgSize, height: imgSize, data });
    assert.ok(detected.length >= 1, `Expected marker #${markerId} to be detected`);
    assert.equal(detected[0].id, markerId, `Detected ID should match #${markerId}`);
  }
});

test('Hit zone projection and range scaling compute Head (50), Body (25), and Bottom (15)', () => {
  const bounds = { x: 370, y: 150, width: 80, height: 80 };
  const center = { x: 410, y: 190 };
  const zones = buildHitZones(bounds, center);
  const closeRange = estimateRangeInfo(80, 390); // ~2.2m CLOSE (1.0x)
  assert.equal(closeRange.rangeTier, 'CLOSE');
  assert.equal(closeRange.multiplier, 1.0);

  const target = {
    playerId: 'p2',
    markerId: 2,
    nickname: 'Bravo',
    zones,
    ...closeRange,
  };

  // Aim in head zone
  const headHit = findTargetAtPoint([target], center.x, zones.head.y + 10);
  assert.equal(headHit.hitZone, 'head');
  assert.equal(headHit.estimatedDamage, 50);

  // Aim in middle/body zone
  const midHit = findTargetAtPoint([target], center.x, zones.middle.y + 20);
  assert.equal(midHit.hitZone, 'middle');
  assert.equal(midHit.estimatedDamage, 25);

  // Aim in bottom zone
  const botHit = findTargetAtPoint([target], center.x, zones.bottom.y + 25);
  assert.equal(botHit.hitZone, 'bottom');
  assert.equal(botHit.estimatedDamage, 15);
});

test('Human & device vision detector ignores blank walls and detects human face/skin or bright device', () => {
  const w = 160;
  const h = 90;

  // 1. Blank neutral gray wall -> 0 clusters
  const wallData = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < wallData.length; i += 4) {
    wallData[i] = 110;
    wallData[i + 1] = 115;
    wallData[i + 2] = 120;
    wallData[i + 3] = 255;
  }
  assert.equal(detectHumanClustersInImageData({ width: w, height: h, data: wallData }).length, 0);

  // 2. Human face/skin patch (RGB ~ 210, 155, 130 -> YCbCr skin) in center
  const humanData = new Uint8ClampedArray(wallData);
  for (let y = 20; y < 50; y++) {
    for (let x = 65; x < 95; x++) {
      const idx = (y * w + x) * 4;
      humanData[idx] = 210;
      humanData[idx + 1] = 155;
      humanData[idx + 2] = 130;
    }
  }
  const humanClusters = detectHumanClustersInImageData({ width: w, height: h, data: humanData });
  assert.ok(humanClusters.length >= 1, 'Should detect human skin/face cluster');
  assert.equal(humanClusters[0].kind, 'human');
});
