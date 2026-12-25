// Snapnatic – offscreen document (Chrome only).
// Gives the stitcher the DOM that Chrome's service worker does not have.

import { stitch } from '../lib/stitcher.js';

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen') return false;
  stitch(msg).then(
    (result) => sendResponse({ ok: true, ...result }),
    (err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }),
  );
  return true;
});
