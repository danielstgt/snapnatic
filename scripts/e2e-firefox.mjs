#!/usr/bin/env node
// Snapnatic – end-to-end test in Firefox.
// Builds the Firefox extension, loads it into headless Firefox with a throwaway
// profile and presses the real toolbar button. Unlike in Chrome no test hook and no
// extra permission is needed: what runs here is exactly what gets packaged. Speaks
// WebDriver BiDi over a plain WebSocket; uses only Node.js built-ins and a local Firefox.
//
//   node scripts/e2e-firefox.mjs            run the suite
//   E2E_DPR=2 node scripts/e2e-firefox.mjs  same, at Retina scale (1.5 or 1.1 work, too)
//   FIREFOX=/path/to/firefox node scripts/e2e-firefox.mjs

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  sleep, log, waitFor, findDownloadedFile, assert, closeTo, decodePng, jpegSize,
  checkWindowCapture, checkRestored, startServer, PAGE_STATE, TOTAL_HEIGHT, TALL_PAGE_HEIGHT,
} from './e2e.mjs';
import { buildFirefox } from './build-firefox.mjs';

const DPR = Number(process.env.E2E_DPR || 1);
const MAX_PART_HEIGHT = 32000;   // MAX_PART_HEIGHT_PX in background.js

// Firefox may unload an idle background page after 30 seconds. A long capture takes
// more than that, so the suite makes Firefox far less patient than any capture is.
const IDLE_TIMEOUT_MS = 3000;

function findFirefox() {
  const candidates = [
    process.env.FIREFOX,
    '/Applications/Firefox.app/Contents/MacOS/firefox',
    '/Applications/Firefox Developer Edition.app/Contents/MacOS/firefox',
    '/Applications/Firefox Nightly.app/Contents/MacOS/firefox',
    '/usr/bin/firefox', '/usr/local/bin/firefox', '/snap/bin/firefox',
    'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
  ];
  const found = candidates.find((candidate) => candidate && fs.existsSync(candidate));
  if (!found) throw new Error('No Firefox found. Set FIREFOX=/path/to/firefox');
  return found;
}

function launchFirefox(firefoxBin, { profileDir, downloadDir, port }) {
  const prefs = {
    'browser.download.folderList': 2,
    'browser.download.dir': downloadDir,
    'browser.download.useDownloadDir': true,
    'browser.shell.checkDefaultBrowser': false,
    'datareporting.policy.dataSubmissionEnabled': false,
    'extensions.background.idle.timeout': IDLE_TIMEOUT_MS,
    'layout.css.devPixelsPerPx': String(DPR),
  };
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(
    path.join(profileDir, 'user.js'),
    Object.entries(prefs).map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});\n`).join(''),
  );
  return spawn(firefoxBin, [
    '--headless', '--no-remote', '--profile', profileDir, `--remote-debugging-port=${port}`, 'about:blank',
  ], {
    stdio: 'ignore',
    env: {
      ...process.env,
      MOZ_HEADLESS_WIDTH: '1280',
      MOZ_HEADLESS_HEIGHT: '900',
      MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1',   // needed to reach the toolbar button
    },
  });
}

// -----------------------------------------------------------------------------
// WebDriver BiDi client
// -----------------------------------------------------------------------------

class Bidi {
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
        if (msg.type === 'error') reject(new Error(`${msg.error}: ${msg.message}`));
        else resolve(msg.result);
      } else if (msg.type === 'event') {
        for (const listener of this.listeners) listener(msg);
      }
    });
  }

  static async connect(url) {
    const ws = await waitFor(() => new Promise((resolve) => {
      const socket = new WebSocket(url);
      socket.addEventListener('open', () => resolve(socket), { once: true });
      socket.addEventListener('error', () => resolve(null), { once: true });
    }), { label: 'WebDriver BiDi endpoint' });
    const bidi = new Bidi(ws);
    const { capabilities } = await bidi.send('session.new', { capabilities: {} });
    log(`Firefox ${capabilities.browserVersion}`);
    return bidi;
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(listener) {
    this.listeners.push(listener);
  }

  /** Evaluates an expression and returns its value, which has to survive JSON. */
  async evaluate(context, expression) {
    const response = await this.send('script.evaluate', {
      expression: `(async () => JSON.stringify(await (${expression})))()`,
      target: { context },
      awaitPromise: true,
    });
    if (response.type === 'exception') throw new Error(`Evaluation failed: ${response.exceptionDetails.text}`);
    return response.result.type === 'string' ? JSON.parse(response.result.value) : undefined;
  }

  close() {
    this.ws.close();
  }
}

// -----------------------------------------------------------------------------
// The tests
// -----------------------------------------------------------------------------

async function main() {
  const firefoxBin = findFirefox();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapnatic-e2e-firefox-'));
  const extensionDir = path.join(tmp, 'ext');
  const downloadDir = path.join(tmp, 'downloads');
  fs.mkdirSync(downloadDir, { recursive: true });
  buildFirefox(extensionDir);

  const server = await startServer();
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const port = 20000 + Math.floor(Math.random() * 20000);

  log('Firefox:', firefoxBin);
  log('Temp dir:', tmp);
  const firefox = launchFirefox(firefoxBin, { profileDir: path.join(tmp, 'profile'), downloadDir, port });
  let bidi = null;
  let failures = 0;

  try {
    bidi = await Bidi.connect(`ws://127.0.0.1:${port}/session`);
    await bidi.send('session.subscribe', { events: ['log.entryAdded'] });
    bidi.on(({ method, params }) => {
      if (method === 'log.entryAdded' && (params.level === 'error' || process.env.E2E_VERBOSE)) log(`  [${params.level}]`, params.text);
    });
    await bidi.send('webExtension.install', { extensionData: { type: 'path', path: extensionDir } });

    // The browser window itself, for the toolbar button …
    const { contexts: [browserWindow] } = await bidi.send('browsingContext.getTree', { 'moz:scope': 'chrome', maxDepth: 0 });
    const inBrowser = (expression) => bidi.evaluate(browserWindow.context, expression);
    const BUTTON = `document.querySelector('#nav-bar .webextension-browser-action[id*="snapnatic"]')`;
    const button = () => inBrowser(`({ badge: ${BUTTON}.getAttribute('badge') || '', title: ${BUTTON}.getAttribute('label') })`);

    // … and the options page, which the extension opens on install, for its settings.
    const tabs = async () => (await bidi.send('browsingContext.getTree', { maxDepth: 0 })).contexts;
    const options = await waitFor(
      async () => (await tabs()).find((tab) => tab.url.startsWith('moz-extension://') && tab.url.endsWith('/options/options.html')),
      { label: 'options page' },
    );
    await waitFor(() => inBrowser(`!!${BUTTON}`), { label: 'toolbar button' });
    if (process.env.E2E_SCREENSHOT) {
      await sleep(400);
      const { data } = await bidi.send('browsingContext.captureScreenshot', { context: options.context, origin: 'document' });
      fs.writeFileSync(process.env.E2E_SCREENSHOT, Buffer.from(data, 'base64'));
      log('Options page screenshot:', process.env.E2E_SCREENSHOT);
    }

    const openPage = async (url) => {
      const { context } = await bidi.send('browsingContext.create', { type: 'tab' });
      await bidi.send('browsingContext.navigate', { context, url, wait: 'complete' });
      await sleep(300);
      return { context, close: () => bidi.send('browsingContext.close', { context }) };
    };

    /** Saves the settings, presses the toolbar button and waits for the outcome. */
    const capture = async (settings) => {
      await bidi.evaluate(options.context, `chrome.storage.sync.clear().then(() => chrome.storage.sync.set(${JSON.stringify(settings)}))`);
      await inBrowser(`${BUTTON}.click()`);
      return waitFor(async () => {
        const state = await button();
        return state.badge === '✓' || state.badge === '!' ? state : null;
      }, { timeout: 120000, label: 'end of the capture' });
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

    await runTest('window-scrolling page is stitched pixel-perfectly (PNG)', async () => {
      const page = await openPage(`${baseUrl}/window`);
      const viewport = await bidi.evaluate(page.context, '({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio })');
      const result = await capture({ format: 'png', saveMode: 'default', filenamePattern: '{slug}_{timestamp}' });
      assert(result.badge === '✓', `capture succeeded (${result.title})`);
      const file = await findDownloadedFile(downloadDir, '.png');
      log('  file:', path.relative(downloadDir, file));
      assert(/^127-0-0-1-window_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.png$/.test(path.basename(file)), `file name matches pattern: ${path.basename(file)}`);
      const png = decodePng(fs.readFileSync(file));
      const scale = viewport.dpr;   // Firefox rounds some scales: 1.1 becomes 1.0909…
      log(`  image: ${png.width}x${png.height}, viewport ${viewport.w}x${viewport.h}, scale ${scale}`);
      assert(Math.abs(scale - DPR) < 0.05, `page is shown at scale ${DPR} (got ${scale})`);
      assert(Math.abs(png.width - viewport.w * scale) <= 1, `captured at device resolution: ${png.width}px for ${viewport.w} CSS px`);
      checkWindowCapture(png, { scale, vh: viewport.h });
      checkRestored(await bidi.evaluate(page.context, PAGE_STATE));
      fs.rmSync(file);
      await page.close();
    });

    await runTest('scroll-container page, JPG into subfolder with custom pattern', async () => {
      const page = await openPage(`${baseUrl}/container`);
      const result = await capture({ format: 'jpeg', jpegQuality: 90, saveMode: 'folder', folder: 'Snaps/e2e', filenamePattern: '{host}-{title}' });
      assert(result.badge === '✓', `capture succeeded (${result.title})`);
      const file = path.relative(downloadDir, await findDownloadedFile(downloadDir, '.jpg'));
      const expected = path.join('Snaps', 'e2e', '127-0-0-1-snapnatic-e2e-scroll-container.jpg');
      assert(file === expected, `path is ${expected} (got ${file})`);
      const { width, height } = jpegSize(fs.readFileSync(path.join(downloadDir, file)));
      log(`  image: ${width}x${height}`);
      const scale = await bidi.evaluate(page.context, 'devicePixelRatio');
      assert(Math.abs(height - TOTAL_HEIGHT * scale) <= (Number.isInteger(scale) ? 0 : 1.5), `height ${height} equals container scroll height ${TOTAL_HEIGHT * scale}`);
      fs.rmSync(path.join(downloadDir, file));
      await page.close();
    });

    await runTest('very tall page outlasts the idle timeout and is saved in parts', async () => {
      const page = await openPage(`${baseUrl}/tall`);
      const started = Date.now();
      const result = await capture({ format: 'png', saveMode: 'default', filenamePattern: 'tall' });
      const seconds = (Date.now() - started) / 1000;
      assert(result.badge === '✓', `capture succeeded (${result.title})`);
      assert(seconds * 1000 > 3 * IDLE_TIMEOUT_MS, `the capture took much longer than the idle timeout (${seconds}s)`);
      const total = Math.round(TALL_PAGE_HEIGHT * await bidi.evaluate(page.context, 'devicePixelRatio'));
      const heights = [];
      for (let top = 0; top < total; top += MAX_PART_HEIGHT) heights.push(Math.min(MAX_PART_HEIGHT, total - top));
      log(`  ${seconds.toFixed(1)}s, expecting parts of ${heights.join(' + ')} px`);
      for (const [index, height] of heights.entries()) {
        const file = await findDownloadedFile(downloadDir, `tall-part${index + 1}.png`);
        const png = decodePng(fs.readFileSync(file));
        assert(png.height === height, `part ${index + 1} is ${png.height}px high, expected ${height}px`);
        // The page is one long gradient from red to blue, so every row tells where it belongs.
        for (const y of [0, Math.floor(height / 2), height - 1]) {
          const progress = (index * MAX_PART_HEIGHT + y) / total;
          const expected = [255 * (1 - progress), 0, 255 * progress];
          const actual = png.pixel(Math.floor(png.width / 2), y);
          assert(closeTo(actual, expected, 3), `part ${index + 1}, row ${y} is ${expected.map(Math.round)} (got ${actual})`);
        }
        fs.rmSync(file);
      }
      await page.close();
    });

    await runTest('"Ask every time" waits for a slow user and accepts a cancelled dialog', async () => {
      const page = await openPage(`${baseUrl}/window`);
      const target = path.join(tmp, 'elsewhere.png');
      // Stands in for the system's save dialog, which nobody could operate here.
      await inBrowser(`(() => {
        const registrar = Components.manager.QueryInterface(Ci.nsIComponentRegistrar);
        const id = Components.ID('{5a1c7a6e-3c55-4b0e-9d5c-6f1d7c1b7a11}');
        globalThis.saveDialog = { opened: 0 };
        const createInstance = (iid) => ({
          QueryInterface: ChromeUtils.generateQI(['nsIFilePicker']),
          init() {}, appendFilter() {}, appendFilters() {},
          open(callback) { saveDialog.opened += 1; saveDialog.answer = (path) => {
            if (path) { this.file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile); this.file.initWithPath(path); }
            callback.done(path ? Ci.nsIFilePicker.returnOK : Ci.nsIFilePicker.returnCancel);
          }; },
        }).QueryInterface(iid);
        registrar.registerFactory(id, 'Save dialog for the test', '@mozilla.org/filepicker;1', { createInstance, QueryInterface: ChromeUtils.generateQI(['nsIFactory']) });
        return true;
      })()`);
      const settings = { format: 'png', saveMode: 'ask', filenamePattern: 'asked' };
      const opened = (times) => waitFor(() => inBrowser(`saveDialog.opened === ${times}`), { label: 'save dialog' });

      const saved = capture(settings);
      saved.catch(() => {});
      await opened(1);
      await sleep(3 * IDLE_TIMEOUT_MS);
      await inBrowser(`saveDialog.answer(${JSON.stringify(target)})`);
      const result = await saved;
      assert(result.badge === '✓', `capture succeeded (${result.title})`);
      const file = await waitFor(() => fs.existsSync(target) && !fs.existsSync(`${target}.part`) && fs.statSync(target).size > 0 && target, { label: 'saved file' });
      assert(decodePng(fs.readFileSync(file)).height > 0, 'the chosen file is a complete PNG');

      await waitFor(async () => (await button()).badge === '', { label: 'badge to clear' });
      await inBrowser(`${BUTTON}.click()`);
      await opened(2);
      await inBrowser(`saveDialog.answer(null)`);
      const { badge } = await waitFor(async () => {
        const state = await button();
        return state.badge.endsWith('%') ? null : state;
      }, { label: 'cancelled capture' });
      assert(badge === '', `no message after cancelling (badge "${badge}")`);
      await page.close();
    });

    await runTest('restricted page (about:) fails with a message', async () => {
      const page = await openPage('about:license');
      const { title: idleTitle } = await button();
      const result = await capture({});
      log(`  badge: ${JSON.stringify(result.badge)}, title: ${JSON.stringify(result.title)}`);
      assert(result.badge === '!', 'badge shows "!"');
      const expected = await bidi.evaluate(options.context, `chrome.i18n.getMessage('errRestricted')`);
      assert(result.title !== idleTitle && result.title === expected, `title is "${expected}"`);
      await page.close();
    });

    await runTest('the settings page leads to Firefox\'s own shortcut settings', async () => {
      const shortcut = await bidi.evaluate(options.context, `document.getElementById('shortcut').textContent`);
      assert(/S$/.test(shortcut), `the page shows the shortcut (${shortcut})`);
      await bidi.evaluate(options.context, `document.getElementById('change-shortcut').click()`);
      await waitFor(async () => inBrowser(`gBrowser.selectedBrowser.currentURI.spec.startsWith('about:addons')`), { timeout: 10000, label: 'about:addons' });
    });
  } finally {
    if (bidi) bidi.close();
    firefox.kill('SIGKILL');
    server.close();
    if (!process.env.KEEP_TMP) {
      // Firefox may still be writing to its profile for a moment.
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  }

  if (failures > 0) {
    log(`${failures} test(s) failed`);
    process.exit(1);
  }
  log('All tests passed');
}

main().catch((err) => {
  console.error('[e2e] fatal:', err);
  process.exit(1);
});
