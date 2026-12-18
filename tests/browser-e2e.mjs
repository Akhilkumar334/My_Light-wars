import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const APP_URL = process.env.APP_URL || 'http://localhost:3001';
const CDP_PORT = 9235;
const PROFILE_DIR = '/tmp/lightwars-chrome-e2e';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    this.ws.close();
  }
}

async function createMobilePage(cdp, url) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  });
  const { sessionId } = await cdp.send('Target.attachToTarget', {
    targetId,
    flatten: true,
  });

  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    {
      width: 844,
      height: 390,
      deviceScaleFactor: 2,
      mobile: true,
    },
    sessionId
  );

  // Grant camera permission cleanly for localhost
  await cdp.send('Browser.grantPermissions', {
    origin: url,
    permissions: ['videoCapture'],
    browserContextId,
  });

  await cdp.send('Page.navigate', { url }, sessionId);

  const evalJs = async (expression) => {
    const res = await cdp.send(
      'Runtime.evaluate',
      {
        expression,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId
    );
    if (res.exceptionDetails) {
      throw new Error(
        `Page JS error: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`
      );
    }
    return res.result?.value;
  };

  const waitForText = async (needle, timeoutMs = 8000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const text = await evalJs('document.body?.innerText || ""');
      if (text.includes(needle)) return text;
      await wait(120);
    }
    const finalText = await evalJs('document.body?.innerText || ""');
    throw new Error(`Timed out waiting for "${needle}". Current page text:\n${finalText}`);
  };

  const clickButtonByText = async (label) => {
    const clicked = await evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const btn = btns.find(b => b.innerText.trim().includes(${JSON.stringify(label)}) && !b.disabled);
      if (!btn) return false;
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      btn.click();
      return true;
    })()`);
    assert.equal(clicked, true, `Expected clickable button containing "${label}"`);
  };

  const clickSubmit = async () => {
    const clicked = await evalJs(`(() => {
      const btn = document.querySelector('button[type="submit"]');
      if (!btn || btn.disabled) return false;
      btn.click();
      return true;
    })()`);
    assert.equal(clicked, true, 'Expected clickable submit button');
  };

  return { sessionId, browserContextId, evalJs, waitForText, clickButtonByText, clickSubmit };
}

async function run() {
  fs.rmSync(PROFILE_DIR, { recursive: true, force: true });

  const chrome = spawn(
    CHROME_BIN,
    [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${PROFILE_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--disable-gpu',
    ],
    { stdio: 'ignore' }
  );

  let cdp;
  try {
    // Wait for CDP endpoint
    let wsUrl = null;
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
        const info = await res.json();
        if (info.webSocketDebuggerUrl) {
          wsUrl = info.webSocketDebuggerUrl;
          break;
        }
      } catch {
        await wait(150);
      }
    }
    assert.ok(wsUrl, 'Failed to connect to headless Chrome CDP');

    cdp = new CDPClient(wsUrl);
    await cdp.connect();

    // Launch two independent mobile browser sessions
    const p1 = await createMobilePage(cdp, APP_URL);
    const p2 = await createMobilePage(cdp, APP_URL);

    // 1. Verify Home Screen & no horizontal overflow on mobile 390x844
    await p1.waitForText('LIGHT WARS');
    await p1.waitForText('Server Online');
    const overflow1 = await p1.evalJs(
      'document.documentElement.scrollWidth <= window.innerWidth'
    );
    assert.equal(overflow1, true, 'Home screen should have no horizontal overflow at 390px');

    // Open & close How to Play and Settings
    await p1.clickButtonByText('How to Play');
    await p1.waitForText('Equip Your Visual Marker');
    await p1.clickButtonByText('Got It');

    await p1.clickButtonByText('Settings');
    await p1.waitForText('Sound Effects');
    await p1.clickButtonByText('Done');

    // 2. Player 1 creates room
    await p1.clickButtonByText('Play Multiplayer');
    await p1.waitForText('MULTIPLAYER LOBBY');
    await p1.evalJs(`(() => {
      const input = document.getElementById('host-nickname');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'AlphaMobile');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await p1.clickSubmit();
    await p1.waitForText('CONNECTED PLAYERS');

    const roomCode = await p1.evalJs(
      'document.querySelector(".room-code-display")?.innerText?.trim()'
    );
    assert.match(roomCode, /^[A-Z0-9]{6}$/, 'Should display 6-character room code');

    // Open & verify Marker Modal SVG
    await p1.clickButtonByText('My Marker #');
    await p1.waitForText('Player Visual Marker');
    const hasSvg = await p1.evalJs('Boolean(document.querySelector(".modal-panel svg rect"))');
    assert.equal(hasSvg, true, 'Marker modal should render ArUco SVG');
    await p1.clickButtonByText('Close');

    // 3. Player 2 joins the same room
    await p2.waitForText('Server Online');
    await p2.clickButtonByText('Play Multiplayer');
    await p2.clickButtonByText('Join Room');
    await p2.evalJs(`(() => {
      const codeInput = document.getElementById('join-code');
      const nickInput = document.getElementById('join-nickname');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(codeInput, ${JSON.stringify(roomCode)});
      codeInput.dispatchEvent(new Event('input', { bubbles: true }));
      setter.call(nickInput, 'BravoMobile');
      nickInput.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await p2.clickSubmit();
    await p2.waitForText('AlphaMobile');
    await p2.waitForText('BravoMobile');
    await p2.waitForText('2/8 Players');

    // Verify Player 1 sees Player 2 in lobby
    await p1.waitForText('BravoMobile');
    await p1.waitForText('2/8 Players');

    // 4. Host starts the match -> Both transition to Camera Access
    await p1.clickButtonByText('Start Match');
    await p1.waitForText('CAMERA ACCESS');
    await p2.waitForText('CAMERA ACCESS');

    // Wait for fake camera stream to become ready and Enter Arena
    await p1.waitForText('Enter Arena');
    await p2.waitForText('Enter Arena');
    await p1.clickButtonByText('Enter Arena');
    await p2.clickButtonByText('Enter Arena');

    // 5. Verify Gameplay Screen HUD & Camera in Horizontal Landscape (25-round mag)
    await p1.waitForText('SHIELD / HP');
    await p1.waitForText('25 / 25');
    await p1.waitForText('MAG #1');
    await p2.waitForText('SHIELD / HP');
    await p2.waitForText('25 / 25');

    let p1VideoReady = false;
    for (let i = 0; i < 25; i++) {
      p1VideoReady = await p1.evalJs(`(() => {
        const v = document.querySelector('video.arena-video');
        return Boolean(v && v.srcObject && v.videoWidth > 0);
      })()`);
      if (p1VideoReady) break;
      await wait(120);
    }
    assert.equal(p1VideoReady, true, 'Gameplay live video background should be active');

    // 6. Hold FIRE button continuously for ~620ms -> shoots multiple rounds automatically
    await p1.evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'FIRE');
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    })()`);
    await wait(620);
    await p1.evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'FIRE');
      btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    })()`);
    await wait(150);

    const ammoAfterHold = await p1.evalJs(
      'Number(document.querySelector(".ammo-count")?.innerText?.split("/")[0]?.trim())'
    );
    assert.ok(ammoAfterHold <= 23, `Holding FIRE should fire multiple rounds (got ${ammoAfterHold}/25)`);

    // Reload -> wait -> restored to 25 / 25 (MAG #2)
    await p1.clickButtonByText('RELOAD');
    await p1.waitForText('AUTO-RELOADING');
    await p1.waitForText('25 / 25', 5000);
    await p1.waitForText('MAG #2');

    // 7. Player 2 exits match -> Player 1 wins!
    await p2.clickButtonByText('Exit');
    await p2.waitForText('LIGHT WARS');

    await p1.waitForText('VICTORY!');
    await p1.waitForText('Last surviving player standing');

    // Verify window.AR is loaded in browser and generates valid markers
    const arucoReady = await p1.evalJs(
      'Boolean(window.AR && window.AR.Detector && window.AR.Dictionary)'
    );
    assert.equal(arucoReady, true, 'window.AR should be loaded in browser');

    // Verify zero uncaught page errors
    const runtimeErrors = cdp.events.filter(
      (e) => e.method === 'Runtime.exceptionThrown'
    );
    assert.equal(runtimeErrors.length, 0, `Unexpected runtime errors: ${JSON.stringify(runtimeErrors)}`);

    console.log('✅ Two-session mobile browser E2E passed! Room:', roomCode);
  } finally {
    if (cdp) cdp.close();
    chrome.kill('SIGTERM');
    await wait(400);
    try {
      fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
    } catch {
      // ignore cleanup race
    }
  }
}

run().catch((err) => {
  console.error('❌ Browser E2E failed:', err);
  process.exit(1);
});
