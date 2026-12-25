// Snapnatic – background script: a service worker in Chrome, an event page in Firefox.
// Orchestrates a full-page capture: injects the content script, scrolls the page
// frame by frame, grabs each frame with chrome.tabs.captureVisibleTab, hands the
// frames to the stitcher and finally downloads the result.

import { getSettings } from './lib/settings.js';
import { buildContext, buildDownloadPath } from './lib/filename.js';
import { directionFor, isolateLtr } from './lib/locale.js';
import { stitch } from './lib/stitcher.js';

const NS = 'snapnatic';
const CAPTURE_MIN_INTERVAL_MS = 550;   // captureVisibleTab is limited to 2 calls per second
const SETTLE_MS = 180;                 // give the page time to paint after scrolling
const MAX_FRAMES = 120;
const MAX_TOTAL_HEIGHT_CSS_PX = 40000; // safety cap for endless / infinite-scroll pages
const MAX_PART_HEIGHT_PX = 32000;      // canvas hard limit is 32767 device px per side
const BADGE_BG = '#ff7a1a';
const BADGE_FG = '#16130f';
const OFFSCREEN_URL = 'offscreen/offscreen.html';

// Chrome's service worker has no DOM and stitches in an offscreen document. Firefox has
// no such API, but its background page has a DOM of its own and stitches right here.
const USE_OFFSCREEN = Boolean(chrome.offscreen);

const runningTabs = new Set();
const pendingDownloads = new Map();    // downloadId -> blob URL
let offscreenCreating = null;

const t = (key, ...subs) => chrome.i18n.getMessage(key, subs) || key;
const UI_LANG = t('langTag');           // locale whose messages are actually shown
const UI_DIR = directionFor(UI_LANG);
const ltr = (text) => isolateLtr(text, UI_DIR);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') {
    chrome.runtime.openOptionsPage();
  }
});

chrome.action.onClicked.addListener((tab) => {
  void captureTab(tab);
});

chrome.downloads.onChanged.addListener((delta) => {
  const url = pendingDownloads.get(delta.id);
  if (!url || !delta.state) return;
  const current = delta.state.current;
  if (current === 'complete' || current === 'interrupted') {
    pendingDownloads.delete(delta.id);
    void releaseBlob(url);
  }
});

// -----------------------------------------------------------------------------
// Capture flow
// -----------------------------------------------------------------------------

async function captureTab(tab) {
  if (!tab || typeof tab.id !== 'number') return;
  const tabId = tab.id;

  if (runningTabs.has(tabId)) {
    await showToast(tabId, t('errBusy'), 'error');
    return;
  }
  runningTabs.add(tabId);

  let prepared = false;
  let jobId = null;

  try {
    await setBadge(tabId, '…');
    const settings = await getSettings();
    await ensureContentScript(tabId);

    const info = await sendToTab(tabId, { type: 'prepare' });
    prepared = true;

    jobId = `${tabId}-${Date.now()}`;
    await sendToStitcher({
      type: 'begin',
      jobId,
      format: settings.format,
      quality: settings.jpegQuality,
      maxPartHeight: MAX_PART_HEIGHT_PX,
      expectedHeight: info.totalHeight,
    });

    let nextTop = 0;
    let previousTop = -1;
    let lastCaptureAt = 0;
    let frames = 0;

    while (frames < MAX_FRAMES) {
      const pos = await sendToTab(tabId, { type: 'scroll', y: nextTop, hideFixed: frames > 0 });

      const wait = Math.max(SETTLE_MS, CAPTURE_MIN_INTERVAL_MS - (Date.now() - lastCaptureAt));
      await sleep(wait);
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      lastCaptureAt = Date.now();

      await sendToStitcher({
        type: 'frame',
        jobId,
        dataUrl,
        top: pos.scrollTop,
        region: pos.region,
        viewport: pos.viewport,
      });
      frames += 1;

      const bottom = pos.scrollTop + pos.region.h;
      const total = Math.min(pos.totalHeight, MAX_TOTAL_HEIGHT_CSS_PX);
      await setBadge(tabId, `${Math.min(99, Math.max(1, Math.round((bottom / total) * 100)))}%`);

      if (bottom >= total - 1) break;                       // reached the end
      if (frames > 1 && pos.scrollTop <= previousTop) break; // page refuses to scroll further
      previousTop = pos.scrollTop;
      nextTop = pos.scrollTop + pos.region.h;
    }

    await sendToTab(tabId, { type: 'restore' });
    prepared = false;

    const { parts } = await sendToStitcher({ type: 'finish', jobId });
    jobId = null;
    if (!parts || parts.length === 0) throw new Error('No image data');

    const context = buildContext({ url: info.url, title: info.title });
    const folder = settings.saveMode === 'folder' ? settings.folder : '';
    const saveAs = settings.saveMode === 'ask';
    const savedPaths = [];

    for (let i = 0; i < parts.length; i += 1) {
      const path = buildDownloadPath({
        pattern: settings.filenamePattern,
        folder,
        format: settings.format,
        context,
        part: i + 1,
        partCount: parts.length,
      });
      const downloadId = await startDownload(parts[i].url, path, saveAs);
      if (downloadId === null) {
        // User cancelled the save dialog – stop quietly.
        for (let j = i; j < parts.length; j += 1) await releaseBlob(parts[j].url);
        await setBadge(tabId, '');
        return;
      }
      savedPaths.push(path);
    }

    await setBadge(tabId, '✓');
    const shownName = ltr(savedPaths[0].split('/').pop());
    await showToast(
      tabId,
      savedPaths.length > 1 ? t('toastSavedParts', String(savedPaths.length), shownName) : t('toastSaved', shownName),
      'success',
    );
    setTimeout(() => { void setBadge(tabId, ''); }, 2500);
  } catch (err) {
    console.error('[Snapnatic] capture failed', err);
    if (prepared) {
      await sendToTab(tabId, { type: 'restore' }).catch(() => {});
    }
    if (jobId) {
      await sendToStitcher({ type: 'abort', jobId }).catch(() => {});
    }
    const message = describeError(err);
    await setBadge(tabId, '!');
    await chrome.action.setTitle({ tabId, title: message }).catch(() => {});
    await showToast(tabId, message, 'error');
    setTimeout(() => {
      void setBadge(tabId, '');
      void chrome.action.setTitle({ tabId, title: t('actionTitle') }).catch(() => {});
    }, 6000);
  } finally {
    runningTabs.delete(tabId);
    if (pendingDownloads.size === 0) {
      void closeOffscreen();
    }
  }
}

function describeError(err) {
  const raw = err && err.message ? err.message : String(err);
  if (/cannot access|cannot be scripted|extensions gallery|chrome:\/\/|edge:\/\/|activeTab|permission|missing host/i.test(raw)) {
    return t('errRestricted');
  }
  return t('errGeneric', ltr(raw));
}

// -----------------------------------------------------------------------------
// Tab helpers
// -----------------------------------------------------------------------------

async function ensureContentScript(tabId) {
  const pong = await chrome.tabs.sendMessage(tabId, { ns: NS, type: 'ping' }).catch(() => null);
  if (pong && pong.ok) return;
  const [result] = await chrome.scripting.executeScript({ target: { tabId }, files: ['content/content.js'] });
  // On its own about: pages Firefox reports no error, it just does not run the script.
  if (!result) throw new Error('Cannot access this page');
}

async function sendToTab(tabId, message) {
  const response = await chrome.tabs.sendMessage(tabId, { ns: NS, ...message });
  if (!response || response.ok === false) {
    throw new Error((response && response.error) || 'No response from page');
  }
  return response;
}

async function showToast(tabId, text, kind) {
  await sendToTab(tabId, { type: 'toast', text, kind, lang: UI_LANG, dir: UI_DIR }).catch(() => {});
}

async function setBadge(tabId, text) {
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE_BG });
    if (chrome.action.setBadgeTextColor) {
      await chrome.action.setBadgeTextColor({ tabId, color: BADGE_FG });
    }
    await chrome.action.setBadgeText({ tabId, text });
  } catch {
    // Tab may be gone – nothing to do.
  }
}

// -----------------------------------------------------------------------------
// Stitcher (canvas and blob URLs), inside the offscreen document where there is one
// -----------------------------------------------------------------------------

async function ensureOffscreen() {
  if (offscreenCreating) return offscreenCreating;
  offscreenCreating = (async () => {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (contexts.length === 0) {
      await chrome.offscreen.createDocument({
        url: OFFSCREEN_URL,
        reasons: ['BLOBS'],
        justification: 'Stitch the captured frames into one image and hand it to the downloads API as a blob URL.',
      });
    }
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const pong = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'ping' }).catch(() => null);
      if (pong && pong.ok) return;
      await sleep(50);
    }
    throw new Error('Offscreen document did not answer');
  })().finally(() => {
    offscreenCreating = null;
  });
  return offscreenCreating;
}

async function sendToStitcher(message) {
  if (!USE_OFFSCREEN) return stitch(message);
  await ensureOffscreen();
  const response = await chrome.runtime.sendMessage({ target: 'offscreen', ...message });
  if (!response || response.ok === false) {
    throw new Error((response && response.error) || 'Offscreen document failed');
  }
  return response;
}

async function closeOffscreen() {
  if (!USE_OFFSCREEN) return;
  try {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (contexts.length > 0) await chrome.offscreen.closeDocument();
  } catch {
    // Already closed.
  }
}

async function releaseBlob(url) {
  if (!USE_OFFSCREEN) {
    await stitch({ type: 'revoke', urls: [url] });
    return;
  }
  try {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (contexts.length === 0) return;
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'revoke', urls: [url] });
  } catch {
    // Offscreen document is gone, the URL died with it.
  }
  if (pendingDownloads.size === 0) {
    await closeOffscreen();
  }
}

// -----------------------------------------------------------------------------
// Downloads
// -----------------------------------------------------------------------------

/** Starts a download. Resolves with the download id, or null if the user cancelled the dialog. */
async function startDownload(url, filename, saveAs) {
  let downloadId;
  try {
    downloadId = await chrome.downloads.download({
      url,
      filename,
      saveAs,
      conflictAction: 'uniquify',
    });
  } catch (err) {
    if (/cancel/i.test(err && err.message ? err.message : String(err))) return null;
    throw err;
  }
  if (typeof downloadId !== 'number') return null;
  pendingDownloads.set(downloadId, url);

  // Downloads that already finished before the listener saw them.
  const [item] = await chrome.downloads.search({ id: downloadId }).catch(() => []);
  if (item && (item.state === 'complete' || item.state === 'interrupted')) {
    pendingDownloads.delete(downloadId);
    await releaseBlob(url);
  }
  return downloadId;
}
