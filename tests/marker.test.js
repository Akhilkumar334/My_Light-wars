import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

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
    // Extract rects from SVG (8x8 grid with black cells)
    const sizeMatch = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
    assert.ok(sizeMatch, 'SVG should have viewBox');
    const gridN = Number(sizeMatch[1]); // 8

    // Rasterize onto a 200x200 RGBA canvas with generous white border
    const imgSize = 200;
    const cellPx = 16;
    const origin = (imgSize - gridN * cellPx) / 2;
    const data = new Uint8ClampedArray(imgSize * imgSize * 4);
    data.fill(255); // white background

    // Draw black border + black cells from <rect ... fill="black"/>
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
