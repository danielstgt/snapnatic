#!/usr/bin/env node
// Snapnatic – end-to-end test in Chrome. scripts/e2e-firefox.mjs is its counterpart.
// Launches headless Chrome with the extension loaded, opens a tall test page served
// from localhost, triggers a capture through the DevTools protocol and verifies the
// stitched PNG pixel by pixel. Uses only Node.js built-ins and a local Chrome.
//
//   node scripts/e2e.mjs            run the suite
//   CHROME=/path/to/chrome node scripts/e2e.mjs

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECTION_HEIGHT = 700;
const STICKY_HEIGHT = 60;
const FIXED_HEIGHT = 50;
const SECTIONS = [
  ['red', [255, 0, 0]], ['green', [0, 255, 0]], ['blue', [0, 0, 255]],
  ['yellow', [255, 255, 0]], ['magenta', [255, 0, 255]], ['cyan', [0, 255, 255]],
];
const MARKERS = [500, 1000, 1500, 2000, 2500, 3000, 3500, 4000];
const TOTAL_HEIGHT = STICKY_HEIGHT + SECTIONS.length * SECTION_HEIGHT; // 4260

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...args) => console.log('[e2e]', ...args);

function findChrome() {
  if (process.env.CHROME && fs.existsSync(process.env.CHROME)) return process.env.CHROME;
  const home = os.homedir();
  const candidates = [];
  // Branded Google Chrome ignores --load-extension since version 137, so prefer
  // "Chrome for Testing" (Puppeteer / Playwright caches) or Chromium.
  const cacheRoots = [
    path.join(home, '.cache/puppeteer/chrome'),
    path.join(home, 'Library/Caches/ms-playwright'),
    path.join(home, '.cache/ms-playwright'),
    path.join(home, 'AppData/Local/ms-playwright'),
  ];
  for (const root of cacheRoots) {
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root).sort().reverse()) {
      if (!/^(chrome|chromium)[-_]?\d/.test(entry) && !/^(mac|linux|win)/.test(entry)) continue;
      for (const inner of ['chrome-mac-arm64', 'chrome-mac-x64', 'chrome-mac', 'chrome-linux64', 'chrome-linux', 'chrome-win64', 'chrome-win']) {
        candidates.push(
          path.join(root, entry, inner, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
          path.join(root, entry, inner, 'Chromium.app/Contents/MacOS/Chromium'),
          path.join(root, entry, inner, 'chrome'),
          path.join(root, entry, inner, 'chrome.exe'),
        );
      }
    }
  }
  candidates.push(
    '/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  );
  const found = candidates.find((c) => fs.existsSync(c));
  if (!found) throw new Error('No Chromium / Chrome for Testing found. Set CHROME=/path/to/chrome');
  if (/Google Chrome\.app|google-chrome/.test(found)) {
    console.warn('[e2e] Warning: branded Google Chrome ignores --load-extension since 137. Use Chrome for Testing or Chromium.');
  }
  return found;
}

async function waitFor(check, { timeout = 30000, interval = 200, label = 'condition' } = {}) {
  const start = Date.now();
  for (;;) {
    const result = await check();
    if (result) return result;
    if (Date.now() - start > timeout) throw new Error(`Timed out waiting for ${label}`);
    await sleep(interval);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

function closeTo(actual, expected, tolerance = 8) {
  return actual.every((v, i) => Math.abs(v - expected[i]) <= tolerance);
}

function sectionColorAt(y) {
  if (y < STICKY_HEIGHT) return [0, 0, 0];
  const index = Math.min(SECTIONS.length - 1, Math.floor((y - STICKY_HEIGHT) / SECTION_HEIGHT));
  return SECTIONS[index][1];
}

// -----------------------------------------------------------------------------
// Minimal PNG decoder (8-bit, non-interlaced) – enough for canvas output
// -----------------------------------------------------------------------------

function decodePng(buffer) {
  assert(buffer.readUInt32BE(0) === 0x89504e47, 'file is a PNG');
  let pos = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (pos < buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const type = buffer.toString('ascii', pos + 4, pos + 8);
    const data = buffer.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + length;
  }
  assert(bitDepth === 8 && interlace === 0, 'PNG is 8-bit and not interlaced');
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  let inPos = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[inPos++];
    const row = y * stride;
    const prev = (y - 1) * stride;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? out[row + x - channels] : 0;
      const b = y > 0 ? out[prev + x] : 0;
      const c = x >= channels && y > 0 ? out[prev + x - channels] : 0;
      const v = raw[inPos++];
      let value;
      switch (filter) {
        case 0: value = v; break;
        case 1: value = v + a; break;
        case 2: value = v + b; break;
        case 3: value = v + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          value = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`Unknown PNG filter ${filter}`);
      }
      out[row + x] = value & 255;
    }
  }
  return {
    width,
    height,
    pixel(x, y) {
      const i = (y * width + x) * channels;
      return channels >= 3 ? [out[i], out[i + 1], out[i + 2]] : [out[i], out[i], out[i]];
    },
  };
}

/** Image dimensions from the SOF marker of a JPEG. */
function jpegSize(bytes) {
  assert(bytes[0] === 0xff && bytes[1] === 0xd8, 'file is a JPEG');
  let pos = 2;
  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) { pos += 1; continue; }
    const marker = bytes[pos + 1];
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { height: bytes.readUInt16BE(pos + 5), width: bytes.readUInt16BE(pos + 7) };
    }
    pos += 2 + bytes.readUInt16BE(pos + 2);
  }
  throw new Error('Assertion failed: found JPEG dimensions');
}

/** Verifies a capture of the /window test page; `vh` is the viewport height in CSS pixels. */
function checkWindowCapture(png, { scale, vh }) {
  // At a scale like 1.1 most CSS pixels start between two device pixels, and the browser
  // paints them on either one. The slack is the same all the way down, so an error that
  // adds up from frame to frame still fails.
  const slack = Number.isInteger(scale) ? 0 : 1;
  assert(Math.abs(png.height - TOTAL_HEIGHT * scale) <= slack, `height ${png.height} equals page height ${TOTAL_HEIGHT * scale}`);
  const x = Math.floor(png.width / 2);
  const at = (cssY) => png.pixel(x, Math.round(cssY * scale));
  // Sections in the right order.
  for (const y of [30, 400, 1100, 1800, 2400, 3200, 3900, TOTAL_HEIGHT - 5]) {
    const expected = sectionColorAt(y);
    assert(closeTo(at(y), expected), `pixel at y=${y} is ${expected} (got ${at(y)})`);
  }
  // 1px markers survive stitching at exactly the right row.
  const gap = 2 + 2 * slack;
  for (const m of MARKERS) {
    if (m >= vh - FIXED_HEIGHT && m < vh) continue;   // behind the fixed banner
    const row = Math.round(m * scale);
    const rows = slack ? [row - 1, row, row + 1] : [row];
    assert(rows.some((y) => closeTo(png.pixel(x, y), [0, 0, 0])), `marker row ${m} is black (got ${rows.map((y) => png.pixel(x, y)).join(' | ')})`);
    assert(!closeTo(at(m - gap), [0, 0, 0]), `row ${m - gap} above marker is not black`);
    assert(!closeTo(at(m + gap), [0, 0, 0]), `row ${m + gap} below marker is not black`);
  }
  // Fixed banner shows in the first frame only.
  assert(closeTo(at(vh - 25), [255, 255, 255]), `fixed banner visible in first frame at y=${vh - 25} (got ${at(vh - 25)})`);
  assert(!closeTo(at(2 * vh - 25), [255, 255, 255]), `fixed banner hidden in second frame at y=${2 * vh - 25} (got ${at(2 * vh - 25)})`);
  // Sticky header does not repeat.
  assert(!closeTo(at(vh + 30), [0, 0, 0]), `sticky header not repeated at y=${vh + 30} (got ${at(vh + 30)})`);
}

// Runs inside the /window test page after a capture, for checkRestored().
const PAGE_STATE = `({
  top: scrollY,
  style: !!document.getElementById('snapnatic-capture-style'),
  fixedVisible: getComputedStyle(document.querySelector('.fixed')).visibility,
  stickyPos: getComputedStyle(document.querySelector('.sticky')).position,
})`;

/** The page is back as it was: scrolled to the top, no leftover style, fixed and sticky elements restored. */
function checkRestored(state) {
  assert(state.top === 0, 'scroll position restored');
  assert(state.style === false, 'temporary style removed');
  assert(state.fixedVisible === 'visible', 'fixed element visible again');
  assert(state.stickyPos === 'sticky', 'sticky element restored');
}

// -----------------------------------------------------------------------------
// Test pages
// -----------------------------------------------------------------------------

function sectionsHtml() {
  return SECTIONS.map(([name]) => `<div class="section" data-name="${name}"></div>`).join('\n');
}

function markersHtml() {
  return MARKERS.map((y) => `<div class="marker" data-y="${y}"></div>`).join('\n');
}

const SECTION_CSS = SECTIONS.map(([name, rgb]) => `.section[data-name="${name}"] { background: rgb(${rgb.join(',')}); }`).join('\n');
const MARKER_CSS = MARKERS.map((y) => `.marker[data-y="${y}"] { top: ${y}px; }`).join('\n');

const PAGE_WINDOW = `<!doctype html>
<html><head><meta charset="utf-8"><title>Snapnatic E2E – Tall Page</title>
<style>
html { scroll-behavior: smooth; }
body { margin: 0; position: relative; }
.sticky { position: sticky; top: 0; height: ${STICKY_HEIGHT}px; background: #000; }
.section { height: ${SECTION_HEIGHT}px; }
.fixed { position: fixed; bottom: 0; left: 0; right: 0; height: ${FIXED_HEIGHT}px; background: #fff; }
.marker { position: absolute; left: 0; right: 0; height: 1px; background: #000; }
${SECTION_CSS}
${MARKER_CSS}
</style></head>
<body>
<div class="sticky"></div>
${sectionsHtml()}
${markersHtml()}
<div class="fixed"></div>
</body></html>`;

// Taller than one canvas can be, so the capture is split into parts.
const TALL_PAGE_HEIGHT = 34000;
const PAGE_TALL = `<!doctype html>
<html><head><meta charset="utf-8"><title>Snapnatic E2E – Very Tall Page</title>
<style>
body { margin: 0; height: ${TALL_PAGE_HEIGHT}px; background: linear-gradient(rgb(255,0,0), rgb(0,0,255)); }
</style></head><body></body></html>`;

const PAGE_CONTAINER = `<!doctype html>
<html><head><meta charset="utf-8"><title>Snapnatic E2E – Scroll Container</title>
<style>
html, body { margin: 0; height: 100%; overflow: hidden; }
#app { height: 100%; overflow: auto; position: relative; }
.sticky { position: sticky; top: 0; height: ${STICKY_HEIGHT}px; background: #000; }
.section { height: ${SECTION_HEIGHT}px; }
.marker { position: absolute; left: 0; right: 0; height: 1px; background: #000; }
${SECTION_CSS}
${MARKER_CSS}
</style></head>
<body>
<div id="app">
<div class="sticky"></div>
${sectionsHtml()}
${markersHtml()}
</div>
</body></html>`;

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const body = req.url.startsWith('/container') ? PAGE_CONTAINER : req.url.startsWith('/tall') ? PAGE_TALL : PAGE_WINDOW;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(body);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// -----------------------------------------------------------------------------
// DevTools protocol client
// -----------------------------------------------------------------------------

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.data || ''})`));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const listener of this.listeners) listener(msg);
      }
    });
  }

  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error('WebSocket error')), { once: true });
    });
    return new Cdp(ws);
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(listener) {
    this.listeners.push(listener);
  }

  async attach(targetId) {
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    return sessionId;
  }

  async evaluate(sessionId, expression) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true,
    }, sessionId);
    if (exceptionDetails) {
      throw new Error(`Evaluation failed: ${exceptionDetails.exception?.description || exceptionDetails.text}`);
    }
    return result.value;
  }

  close() {
    this.ws.close();
  }
}

// -----------------------------------------------------------------------------
// Extension copy with test hooks
// -----------------------------------------------------------------------------

function prepareExtension(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const entry of ['manifest.json', 'background.js', '_locales', 'content', 'lib', 'offscreen', 'options', 'icons']) {
    fs.cpSync(path.join(ROOT, entry), path.join(dir, entry), { recursive: true });
  }
  // Test builds get host permissions so captureVisibleTab works without a real click
  // (there is no user gesture in an automated run), plus a message hook to start captures.
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['<all_urls>'];
  manifest.permissions = [...manifest.permissions, 'tabs'];
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  fs.appendFileSync(path.join(dir, 'background.js'), `

// --- e2e hook (test build only) ---
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.e2e) return false;
  (async () => {
    if (msg.settings) {
      await chrome.storage.sync.clear();
      await chrome.storage.sync.set(msg.settings);
    }
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((t) => t.url === msg.url || (t.url || '').startsWith(msg.url));
    if (!tab) throw new Error('tab not found: ' + msg.url + ' in ' + tabs.map((t) => t.url).join(', '));
    await chrome.tabs.update(tab.id, { active: true });
    await captureTab(tab);
    const badge = await chrome.action.getBadgeText({ tabId: tab.id });
    const title = await chrome.action.getTitle({ tabId: tab.id });
    sendResponse({ ok: true, badge, title });
  })().catch((err) => sendResponse({ ok: false, error: String(err && err.stack || err) }));
  return true;
});
`);
}

// -----------------------------------------------------------------------------
// Chrome
// -----------------------------------------------------------------------------

function launchChrome(chromeBin, { extensionDir, profileDir, downloadDir, port, locale }) {
  fs.mkdirSync(path.join(profileDir, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(profileDir, 'Default', 'Preferences'), JSON.stringify({
    download: { default_directory: downloadDir, prompt_for_download: false, directory_upgrade: true },
    savefile: { default_directory: downloadDir },
  }));
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    `--load-extension=${extensionDir}`,
    `--disable-extensions-except=${extensionDir}`,
    '--window-size=1280,900',
    `--force-device-scale-factor=${process.env.E2E_DPR || 1}`,
  ];
  const env = { ...process.env };
  if (locale && process.platform === 'darwin') {
    // macOS ignores --lang and takes the UI language from the Cocoa argument domain.
    // Chrome reads the value as the start page, so nothing but the local test server may resolve.
    args.push('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '-AppleLanguages', `(${locale.replace('_', '-')})`);
  } else if (locale) {
    env.LANGUAGE = locale;
    args.push(`--lang=${locale.replace('_', '-')}`, 'about:blank');
  } else {
    args.push('about:blank');
  }
  const proc = spawn(chromeBin, args, { stdio: ['ignore', 'ignore', 'ignore'], env });
  return proc;
}

async function fetchJson(url) {
  const res = await fetch(url);
  return res.json();
}

async function findDownloadedFile(downloadDir, extension) {
  return waitFor(() => {
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(extension)) files.push(full);
      }
    };
    walk(downloadDir);
    const done = files.find((f) => fs.statSync(f).size > 0 && !fs.existsSync(`${f}.crdownload`) && !fs.existsSync(`${f}.part`));
    return done || null;
  }, { timeout: 90000, interval: 300, label: `downloaded ${extension} file` });
}

// -----------------------------------------------------------------------------
// The tests
// -----------------------------------------------------------------------------

async function main() {
  const chromeBin = findChrome();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapnatic-e2e-'));
  const extensionDir = path.join(tmp, 'ext');
  const profileDir = path.join(tmp, 'profile');
  const downloadDir = path.join(tmp, 'downloads');
  fs.mkdirSync(downloadDir, { recursive: true });
  prepareExtension(extensionDir);

  const server = await startServer();
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const port = 20000 + Math.floor(Math.random() * 20000);

  log('Chrome:', chromeBin);
  log('Temp dir:', tmp);
  const chrome = launchChrome(chromeBin, { extensionDir, profileDir, downloadDir, port });
  let cdp = null;
  let failures = 0;

  try {
    const version = await waitFor(
      () => fetchJson(`http://127.0.0.1:${port}/json/version`).catch(() => null),
      { timeout: 30000, label: 'DevTools endpoint' },
    );
    cdp = await Cdp.connect(version.webSocketDebuggerUrl);

    // The service worker starts on install; grab the extension id from its target.
    const swTarget = await waitFor(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      return targetInfos.find((t) => t.type === 'service_worker' && t.url.includes('background.js')) || null;
    }, { timeout: 20000, label: 'extension service worker' });
    const extensionId = new URL(swTarget.url).host;
    log('Extension id:', extensionId);
    const swSession = await cdp.attach(swTarget.targetId);
    await cdp.send('Runtime.enable', {}, swSession);
    cdp.on((msg) => {
      if (msg.sessionId !== swSession) return;
      if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || process.env.E2E_VERBOSE)) {
        log(`  [sw ${msg.params.type}]`, msg.params.args.map((a) => a.description || a.value).join(' '));
      } else if (msg.method === 'Runtime.exceptionThrown') {
        log('  [sw exception]', msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      }
    });

    // A page inside the extension gives us a place to send runtime messages from.
    const { targetId: optionsTargetId } = await cdp.send('Target.createTarget', { url: `chrome-extension://${extensionId}/options/options.html` });
    const optionsSession = await cdp.attach(optionsTargetId);
    await waitFor(() => cdp.evaluate(optionsSession, 'document.readyState === "complete"'), { label: 'options page' });
    if (process.env.E2E_SCREENSHOT) {
      await sleep(400);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 2, mobile: false }, optionsSession);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }, optionsSession);
      fs.writeFileSync(process.env.E2E_SCREENSHOT, Buffer.from(data, 'base64'));
      log('Options page screenshot:', process.env.E2E_SCREENSHOT);
    }

    const openPage = async (url) => {
      const { targetId } = await cdp.send('Target.createTarget', { url });
      const session = await cdp.attach(targetId);
      // A fresh target starts as about:blank (already "complete"), so wait for the real URL too.
      await waitFor(() => cdp.evaluate(session, `location.href === ${JSON.stringify(url)} && document.readyState === "complete"`), { label: 'test page' });
      await sleep(300);
      const viewport = await cdp.evaluate(session, '({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, top: scrollY })');
      return { targetId, session, viewport };
    };

    const capture = async (url, settings, { expectFailure = false } = {}) => {
      const result = await cdp.evaluate(optionsSession, `chrome.runtime.sendMessage(${JSON.stringify({ e2e: true, url, settings })})`);
      if (!result || !result.ok) throw new Error(`capture hook failed: ${result && result.error}`);
      if (!expectFailure && result.badge === '!') throw new Error(`capture reported an error: ${result.title}`);
      return result;
    };

    const runTest = async (name, fn) => {
      try {
        await fn();
        log(`PASS  ${name}`);
      } catch (err) {
        failures += 1;
        log(`FAIL  ${name}\n      ${err.message}`);
      }
    };

    // --- Test 1: window-scrolling page, PNG, default settings ---------------
    await runTest('window-scrolling page is stitched pixel-perfectly (PNG)', async () => {
      const url = `${baseUrl}/window`;
      const page = await openPage(url);
      await capture(url, { format: 'png', saveMode: 'default', filenamePattern: '{slug}_{timestamp}' });
      const file = await findDownloadedFile(downloadDir, '.png');
      log('  file:', path.relative(downloadDir, file));
      assert(/^127-0-0-1-window_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.png$/.test(path.basename(file)), `file name matches pattern: ${path.basename(file)}`);

      const png = decodePng(fs.readFileSync(file));
      const { w: vw, h: vh, dpr } = page.viewport;
      const scale = png.width / vw;
      log(`  image: ${png.width}x${png.height}, viewport ${vw}x${vh}, dpr ${dpr}, scale ${scale}`);
      assert(scale === dpr, `captured at device resolution: scale ${scale} equals dpr ${dpr}`);
      checkWindowCapture(png, { scale, vh });
      checkRestored(await cdp.evaluate(page.session, PAGE_STATE));
      fs.rmSync(file);
      await cdp.send('Target.closeTarget', { targetId: page.targetId });
    });

    // --- Test 2: element scroll container + JPG + subfolder + custom pattern -
    await runTest('scroll-container page, JPG into subfolder with custom pattern', async () => {
      const url = `${baseUrl}/container`;
      const page = await openPage(url);
      await capture(url, { format: 'jpeg', jpegQuality: 90, saveMode: 'folder', folder: 'Snaps/e2e', filenamePattern: '{host}-{title}' });
      const file = await findDownloadedFile(downloadDir, '.jpg');
      log('  file:', path.relative(downloadDir, file));
      assert(path.relative(downloadDir, file) === path.join('Snaps', 'e2e', '127-0-0-1-snapnatic-e2e-scroll-container.jpg'), `path is Snaps/e2e/127-0-0-1-snapnatic-e2e-scroll-container.jpg (got ${path.relative(downloadDir, file)})`);
      const dims = jpegSize(fs.readFileSync(file));
      log(`  image: ${dims.width}x${dims.height}`);
      const expectedHeight = TOTAL_HEIGHT * page.viewport.dpr;
      assert(dims.height === expectedHeight, `height ${dims.height} equals container scroll height ${expectedHeight}`);
      fs.rmSync(file);
      await cdp.send('Target.closeTarget', { targetId: page.targetId });
    });

    // --- Test 3: scale is derived from the real capture, not devicePixelRatio -
    // DevTools DPR emulation changes devicePixelRatio but not what captureVisibleTab
    // returns. The stitcher must stay consistent anyway. (Run with E2E_DPR=2 for a
    // real HiDPI pass.)
    await runTest('capture scale comes from the image, not from devicePixelRatio', async () => {
      const url = `${baseUrl}/window?dpr2`;
      const page = await openPage(url);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor: 2, mobile: false }, page.session);
      await sleep(300);
      const viewport = await cdp.evaluate(page.session, '({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio })');
      await capture(url, { format: 'png', saveMode: 'default', filenamePattern: '{slug}' });
      const file = await findDownloadedFile(downloadDir, '.png');
      const png = decodePng(fs.readFileSync(file));
      const scale = png.width / viewport.w;
      log(`  image: ${png.width}x${png.height}, viewport ${viewport.w}x${viewport.h}, emulated dpr ${viewport.dpr}, capture scale ${scale}`);
      assert(Number.isInteger(scale), `integer capture scale (${scale})`);
      assert(png.height === TOTAL_HEIGHT * scale, `height ${png.height} equals ${TOTAL_HEIGHT * scale}`);
      const x = Math.floor(png.width / 2);
      for (const y of [30, 400, 1100, 1800, 2400, 3200, 3900, TOTAL_HEIGHT - 5]) {
        const expected = sectionColorAt(y);
        const actual = png.pixel(x, y * scale);
        assert(closeTo(actual, expected), `pixel at css y=${y} is ${expected} (got ${actual})`);
      }
      for (const m of MARKERS) {
        assert(closeTo(png.pixel(x, m * scale), [0, 0, 0]), `marker row ${m} is black at ${m * scale} (got ${png.pixel(x, m * scale)})`);
        assert(!closeTo(png.pixel(x, m * scale - 3), [0, 0, 0]), `row above marker ${m} is not black`);
        assert(!closeTo(png.pixel(x, m * scale + 3), [0, 0, 0]), `row below marker ${m} is not black`);
      }
      fs.rmSync(file);
      await cdp.send('Target.closeTarget', { targetId: page.targetId });
    });

    // --- Test 4: restricted page fails gracefully --------------------------
    await runTest('restricted page (chrome://) fails without throwing', async () => {
      const url = 'chrome://version/';
      const { targetId } = await cdp.send('Target.createTarget', { url });
      await sleep(500);
      const result = await capture(url, undefined, { expectFailure: true });
      log(`  badge: ${JSON.stringify(result.badge)}, title: ${JSON.stringify(result.title)}`);
      assert(result.badge === '!', 'badge shows "!"');
      assert(result.title && result.title !== 'Snapnatic – capture full page', 'title carries the error message');
      await cdp.send('Target.closeTarget', { targetId });
    });
  } finally {
    if (cdp) cdp.close();
    chrome.kill('SIGKILL');
    server.close();
    if (!process.env.KEEP_TMP) fs.rmSync(tmp, { recursive: true, force: true });
  }

  if (failures > 0) {
    log(`${failures} test(s) failed`);
    process.exit(1);
  }
  log('All tests passed');
}

export {
  sleep, log, findChrome, waitFor, Cdp, prepareExtension, launchChrome, fetchJson, findDownloadedFile,
  assert, closeTo, decodePng, jpegSize, checkWindowCapture, checkRestored, startServer, PAGE_STATE, TOTAL_HEIGHT, TALL_PAGE_HEIGHT,
};

// Run the suite only when executed directly; e2e-firefox.mjs and store-screenshots.mjs import the helpers.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('[e2e] fatal:', err);
    process.exit(1);
  });
}
