#!/usr/bin/env node
// Snapnatic – screenshots for both stores, and the promo tiles for Chrome's.
// Loads the extension into headless Chrome, captures a demo page with Snapnatic
// for real, and composes the store graphics from the result:
//
// - Chrome Web Store: two 1280×800 screenshots per language, and the two promo tiles
//   (440×280 and 1400×560), which it shows in one version for every language.
// - addons.mozilla.org: the same two screenshots, in English only, because it takes one
//   set for all languages, but at 2400×1500. They show no particular browser.
//
// Uses only Node.js built-ins and a local Chrome; ImageMagick (optional) strips the
// alpha channel the Web Store dislikes.
//
//   node scripts/store-screenshots.mjs            everything
//   node scripts/store-screenshots.mjs de ja ar   Chrome Web Store, only these locales
//   node scripts/store-screenshots.mjs promo      only the promo tiles
//   node scripts/store-screenshots.mjs firefox    only the set for addons.mozilla.org
//
// Writes screenshot-1-hero.png and screenshot-2-settings.png to dist/store/chrome/<locale>/
// and dist/store/firefox/, and small-440x280.png and marquee-1400x560.png to
// dist/store/chrome/promo/.
// The hero's copy lives in store/chrome/screenshots.json, the tiles' in store/chrome/promo.json;
// the hero's three "0 …" pills and the whole settings page come from the
// extension's own messages.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep, log, findChrome, waitFor, Cdp, prepareExtension, launchChrome, fetchJson, findDownloadedFile } from './e2e.mjs';
import { directionFor } from '../lib/locale.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'dist', 'store');
const CHROME_DIR = path.join(OUT_DIR, 'chrome');
const FIREFOX_DIR = path.join(OUT_DIR, 'firefox');
const LOCALES_DIR = path.join(ROOT, '_locales');
const HERO_COPY = JSON.parse(fs.readFileSync(path.join(ROOT, 'store', 'chrome', 'screenshots.json'), 'utf8'));
const PROMO_COPY = JSON.parse(fs.readFileSync(path.join(ROOT, 'store', 'chrome', 'promo.json'), 'utf8'));
const WIDTH = 1280;
const HEIGHT = 800;
const SCREENSHOT = { width: WIDTH, height: HEIGHT };

// The Chrome Web Store insists on 1280×800. addons.mozilla.org shows screenshots at that
// size, too, but stores up to 2400×1800 and scales anything larger down. So 2400×1500 is
// the sharpest it can get: https://github.com/mozilla/addons-server, ADDON_PREVIEW_SIZES.
const FIREFOX_SCALE = 2400 / WIDTH;
const FIREFOX_LOCALE = 'en';
const COPY_BOTTOM_LIMIT = HEIGHT - 48;   // the hero's text column must end above this line
const MIN_COPY_TOP = 56;                 // …and may move up to the top edge of the captured page
const MIN_HEADLINE_PX = 30;
const MIN_SUB_PX = 17;

// Scripts with stacked marks or connected letters: more line height, no tracking.
const TALL_SCRIPTS = new Set(['am', 'ar', 'bn', 'fa', 'gu', 'hi', 'kn', 'ml', 'mr', 'ta', 'te', 'th']);

const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function allLocales() {
  return fs.readdirSync(LOCALES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

// -----------------------------------------------------------------------------
// Demo page: a fictional magazine article, tall enough for several frames
// -----------------------------------------------------------------------------

const DEMO_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>A slow week on the Baltic coast – Fieldnotes</title>
<style>
  :root { --ink: #1d1a17; --muted: #6c655c; --paper: #fbf8f2; --accent: #2f6f5e; --sand: #e9dcc5; --sea: #6ea6b8; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Georgia, "Iowan Old Style", "Times New Roman", serif; color: var(--ink); background: var(--paper); font-size: 20px; line-height: 1.6; }
  .nav { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; justify-content: space-between; padding: 18px 64px; background: rgba(251,248,242,0.92); backdrop-filter: blur(8px); border-bottom: 1px solid #e2d9c9; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  .brand { font-weight: 800; font-size: 22px; letter-spacing: -0.02em; }
  .nav ul { display: flex; gap: 32px; list-style: none; margin: 0; padding: 0; font-size: 15px; color: var(--muted); }
  .nav .cta { padding: 10px 18px; border-radius: 999px; background: var(--accent); color: #fff; font-size: 14px; font-weight: 600; }
  .wrap { max-width: 760px; margin: 0 auto; padding: 0 32px; }
  .kicker { margin: 72px 0 12px; font-family: system-ui, sans-serif; font-size: 13px; letter-spacing: 0.18em; text-transform: uppercase; color: var(--accent); font-weight: 700; }
  h1 { font-size: 66px; line-height: 1.02; letter-spacing: -0.02em; margin: 0 0 24px; font-weight: 500; }
  .standfirst { font-size: 26px; line-height: 1.4; color: var(--muted); margin: 0 0 28px; }
  .meta { display: flex; gap: 18px; align-items: center; font-family: system-ui, sans-serif; font-size: 14px; color: var(--muted); margin-bottom: 48px; }
  .avatar { width: 40px; height: 40px; border-radius: 50%; background: linear-gradient(135deg, #d9a066, #7a4b2a); }
  .photo { position: relative; height: 520px; border-radius: 20px; overflow: hidden; background: linear-gradient(180deg, #cfe3ea 0%, #9cc4d1 42%, #6ea6b8 43%, #4f8fa3 70%, #e9dcc5 70.5%, #d8c7a8 100%); }
  .photo::before { content: ""; position: absolute; left: 12%; top: 14%; width: 120px; height: 120px; border-radius: 50%; background: #fff3d6; box-shadow: 0 0 60px 20px rgba(255,243,214,0.6); }
  .photo::after { content: ""; position: absolute; right: 8%; bottom: 22%; width: 260px; height: 80px; border-radius: 40px 40px 8px 8px; background: #2b3a3f; opacity: 0.85; }
  .wide { max-width: 1152px; margin: 0 auto; padding: 0 32px; }
  .caption { font-family: system-ui, sans-serif; font-size: 13px; color: var(--muted); margin: 12px 0 56px; }
  p { margin: 0 0 28px; }
  p.lead::first-letter { float: left; font-size: 84px; line-height: 0.8; padding: 8px 10px 0 0; color: var(--accent); }
  h2 { font-size: 34px; margin: 56px 0 20px; font-weight: 500; letter-spacing: -0.01em; }
  blockquote { margin: 48px 0; padding: 8px 0 8px 28px; border-left: 4px solid var(--accent); font-size: 30px; line-height: 1.35; font-style: italic; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin: 56px auto; }
  .grid div { height: 240px; border-radius: 16px; }
  .g1 { background: linear-gradient(160deg, #f1e4c9, #c9a978); }
  .g2 { background: linear-gradient(160deg, #a9cfd9, #3f7a8c); }
  .g3 { background: linear-gradient(160deg, #d6e3d0, #4f7d62); }
  .card { margin: 72px auto; padding: 44px 48px; border-radius: 20px; background: var(--sand); font-family: system-ui, sans-serif; }
  .card h3 { margin: 0 0 8px; font-size: 26px; letter-spacing: -0.01em; }
  .card p { margin: 0 0 20px; color: var(--muted); font-size: 17px; }
  .card form { display: flex; gap: 12px; }
  .card input { flex: 1; padding: 14px 18px; border: 1px solid #c9b995; border-radius: 12px; font-size: 16px; background: #fff; }
  .card button { padding: 14px 24px; border: 0; border-radius: 12px; background: var(--ink); color: #fff; font-size: 16px; font-weight: 600; }
  footer { margin-top: 96px; padding: 48px 64px 64px; background: var(--ink); color: #cfc7bb; font-family: system-ui, sans-serif; font-size: 14px; display: flex; justify-content: space-between; }
  footer b { color: #fff; font-size: 18px; display: block; margin-bottom: 8px; }
  footer ul { list-style: none; margin: 0; padding: 0; display: flex; gap: 40px; }
</style></head>
<body>
<nav class="nav"><span class="brand">Fieldnotes</span><ul><li>Journal</li><li>Places</li><li>Recipes</li><li>About</li></ul><span class="cta">Subscribe</span></nav>
<div class="wrap">
  <p class="kicker">Journal · Issue 14</p>
  <h1>A slow week on the Baltic coast</h1>
  <p class="standfirst">Seven days of walking, wind and very little else. Notes on what happens when the schedule finally runs out.</p>
  <div class="meta"><span class="avatar"></span><span><b>Mara Lindqvist</b> · 11 min read · September 2026</span></div>
</div>
<div class="wide"><div class="photo"></div><p class="caption">Low tide at Ahrenshoop, just after six in the morning.</p></div>
<div class="wrap">
  <p class="lead">The first thing you notice is the sound. Not the sea, which is quieter than you expect, but the reeds. They run for miles along the lagoon side of the peninsula and they never stop moving, a dry, papery hiss that follows you all the way from the ferry to the village.</p>
  <p>We had booked a small house at the end of a sand track with no particular plan beyond walking. The house came with two bicycles, a shelf of damp paperbacks and a kitchen window that looked straight into the dunes. On the first evening we cooked pasta, watched the light go and were asleep by nine.</p>
  <p>It takes about two days for a week like this to work. The first day you check your phone at the usual intervals. The second you check it less, mostly out of habit. By the third morning the habit has gone and what replaces it is a kind of attention that is hard to describe without sounding precious: the tide tables pinned to the door, the weather on the horizon, the exact moment the bakery opens.</p>
  <blockquote>“Nothing happens here, and it happens all day long.”</blockquote>
  <h2>Walking the outer beach</h2>
  <p>The outer beach faces open water and gets the full weight of the wind. It is wide, hard-packed and almost empty in September. We walked it every morning, heading north with the sun on our right and turning back when the cliffs began, a round trip of about twelve kilometres that never once felt long.</p>
  <p>Along the way there are things to collect: sea glass, a few pieces of amber if you are lucky, the small flat stones that skip best. There are also things to watch: cormorants drying their wings on the groynes, a seal that appeared on the fourth day and stayed, the fishing boats that go out at dawn and come back before we had finished breakfast.</p>
</div>
<div class="wide"><div class="grid"><div class="g1"></div><div class="g2"></div><div class="g3"></div></div></div>
<div class="wrap">
  <h2>What we ate</h2>
  <p>Smoked fish, mostly, from the hut by the harbour that sells whatever came in that morning. Rye bread from the bakery. Apples from a stall with an honesty box. On the last night the neighbours brought over a bucket of plums and we made a tart that was better than it had any right to be.</p>
  <p>None of this was planned. That, in the end, was the point. A week with nothing in it turns out to be full of things, they are just smaller and slower than the ones we usually make room for.</p>
  <div class="card"><h3>Get the next issue</h3><p>One letter a month. Places, recipes and long walks. No noise.</p><form><input placeholder="you@example.com"><button type="button">Subscribe</button></form></div>
</div>
<footer><div><b>Fieldnotes</b>Slow travel, written down.</div><ul><li>Journal</li><li>Places</li><li>Recipes</li><li>Imprint</li><li>Privacy</li></ul></footer>
</body></html>`;

// -----------------------------------------------------------------------------
// Compositions, in the same neo-brutalist style as the options page
// -----------------------------------------------------------------------------

// Palette and the three recurring pieces: the captured page, its file tag and
// the browser mock. Every composition places and sizes them itself.
const baseCss = ({ width, height }) => `
  :root { --bg: #f7eedb; --paper: #fffaf0; --white: #fffdf8; --ink: #16130f; --muted: #6b6255; --orange: #ff7a1a; --yellow: #ffd43b; --mint: #9be7c4; --pink: #ffb3c7; --sky: #a8d8ff;
    --border: 3px solid var(--ink); --shadow: 8px 8px 0 var(--ink); --shadow-sm: 4px 4px 0 var(--ink);
    --font: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
  * { box-sizing: border-box; }
  html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; }
  body { position: relative; font-family: var(--font); color: var(--ink); -webkit-font-smoothing: antialiased; }

  .full { position: absolute; border: var(--border); border-radius: 16px; box-shadow: var(--shadow); background: #fff; display: block; }
  .tag { position: absolute; padding: 8px 14px; background: var(--yellow); border: var(--border); border-radius: 999px; box-shadow: var(--shadow-sm); font-family: var(--mono); font-size: 13px; font-weight: 700; transform: rotate(-2deg); white-space: nowrap; }

  .browser { position: absolute; border: var(--border); border-radius: 18px; background: var(--white); box-shadow: var(--shadow); overflow: hidden; }
  .bar { display: flex; align-items: center; gap: 10px; height: 46px; padding: 0 14px; border-bottom: var(--border); background: var(--paper); }
  .dots { display: flex; gap: 6px; }
  .dots i { width: 11px; height: 11px; border-radius: 50%; border: 2px solid var(--ink); background: var(--white); }
  .dots i:nth-child(1) { background: #ff5c5c; } .dots i:nth-child(2) { background: var(--yellow); } .dots i:nth-child(3) { background: var(--mint); }
  .url { flex: 1; height: 26px; margin-left: 4px; padding: 0 12px; display: flex; align-items: center; font-size: 12px; font-weight: 600; color: var(--muted); background: var(--white); border: 2px solid var(--ink); border-radius: 999px; }
  .action { position: relative; width: 30px; height: 30px; }
  .action img { width: 26px; height: 26px; border-radius: 7px; border: 2px solid var(--ink); background: var(--orange); }
  .badge { position: absolute; right: -8px; bottom: -6px; padding: 1px 5px; font-size: 10px; font-weight: 900; color: var(--ink); background: var(--orange); border: 2px solid var(--ink); border-radius: 999px; }
  .viewport { display: block; width: 100%; height: auto; }`;

const captureHtml = ({ fullWidth, fullHeight }) => `<img class="full" src="/assets/full.png" alt="">
  <span class="tag"><bdi dir="ltr">fieldnotes-journal-baltic.png · ${fullWidth} × ${fullHeight}</bdi></span>

  <div class="browser">
    <div class="bar" dir="ltr">
      <span class="dots"><i></i><i></i><i></i></span>
      <span class="url">fieldnotes.example/journal/baltic-coast</span>
      <span class="action"><img src="/assets/icon.svg" alt=""><span class="badge">62%</span></span>
    </div>
    <img class="viewport" src="/assets/viewport.png" alt="">
  </div>`;

function heroHtml({ fullWidth, fullHeight, locale }) {
  const copy = HERO_COPY[locale];
  if (!copy) throw new Error(`store/chrome/screenshots.json has no entry for "${locale}"`);
  const messages = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, locale, 'messages.json'), 'utf8'));
  const lang = locale.replace('_', '-');
  const tall = TALL_SCRIPTS.has(lang.split('-')[0]);
  const sub = escapeHtml(copy.sub).replace(/\b(PNG|JPG)\b/g, '<b>$1</b>');
  const stat = (key) => `<li class="stat"><em>0</em> ${escapeHtml(messages[key].message)}</li>`;
  return `<!doctype html>
<html lang="${lang}" dir="${directionFor(lang)}"${tall ? ' class="tall"' : ''}><head><meta charset="utf-8"><title>Snapnatic – store screenshot</title>
<style>${baseCss(SCREENSHOT)}
  body { background: radial-gradient(circle at 10% 0%, rgba(255,122,26,0.18), transparent 40%), radial-gradient(circle at 100% 15%, rgba(255,212,59,0.26), transparent 38%), var(--bg); }

  .copy { position: absolute; inset-inline-start: 60px; top: 116px; width: 480px; }
  .brand { display: flex; align-items: center; gap: 16px; margin-bottom: 44px; }
  .brand img { width: 64px; height: 64px; border-radius: 17px; border: var(--border); box-shadow: var(--shadow-sm); background: var(--orange); }
  .brand span { font-size: 30px; font-weight: 900; letter-spacing: -0.03em; }
  h1 { margin: 0 0 22px; font-size: 64px; line-height: 1.0; font-weight: 900; letter-spacing: -0.04em; white-space: nowrap; }
  h1 mark { background: none; color: inherit; position: relative; }
  h1 mark::before { content: ""; position: absolute; left: -0.09em; right: -0.09em; bottom: 0.14em; height: 0.44em; background: var(--yellow); border-radius: 6px; z-index: -1; transform: rotate(-1.2deg); }
  .tall h1 { line-height: 1.3; letter-spacing: normal; }
  .sub { margin: 0 0 30px; font-size: 21px; line-height: 1.45; color: var(--muted); font-weight: 500; text-wrap: balance; }
  .sub b { color: var(--ink); font-weight: 700; }
  .stats { display: flex; flex-wrap: wrap; gap: 12px; margin: 0 0 34px; padding: 0; list-style: none; }
  .stat { display: flex; align-items: baseline; gap: 7px; white-space: nowrap; padding: 9px 14px 9px 12px; background: var(--white); border: var(--border); border-radius: 999px; box-shadow: var(--shadow-sm); font-size: 14px; font-weight: 700; }
  .stat em { font-style: normal; font-size: 20px; font-weight: 900; color: var(--orange); }
  .how { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 0; font-size: 16px; font-weight: 600; color: var(--muted); }
  .keys { display: inline-flex; align-items: center; gap: 10px; }
  kbd { display: inline-block; min-width: 34px; padding: 6px 10px; text-align: center; font-family: var(--font); font-size: 14px; font-weight: 800; color: var(--ink); background: var(--white); border: var(--border); border-radius: 9px; box-shadow: 3px 3px 0 var(--ink); }
  .how .plus { font-weight: 900; }
  .how .or { margin-inline-start: 6px; }

  .full { inset-inline-end: 60px; top: 56px; height: ${HEIGHT - 112}px; }
  .tag { inset-inline-end: 44px; top: ${HEIGHT - 84}px; }
  .browser { inset-inline-start: 574px; top: 236px; width: 440px; }
</style></head>
<body>
  <div class="copy">
    <div class="brand"><img src="/assets/icon.svg" alt=""><span>Snapnatic</span></div>
    <h1>${escapeHtml(copy.headline[0])}<br><mark>${escapeHtml(copy.headline[1])}</mark></h1>
    <p class="sub">${sub}</p>
    <ul class="stats">
      ${stat('statRequests')}
      ${stat('statDeps')}
      ${stat('statTrackers')}
    </ul>
    <p class="how"><span class="keys" dir="ltr"><kbd>Alt</kbd><span class="plus">+</span><kbd>Shift</kbd><span class="plus">+</span><kbd>S</kbd></span><span class="or">${escapeHtml(copy.or)}</span></p>
  </div>

  ${captureHtml({ fullWidth, fullHeight })}
</body></html>`;
}

// Runs inside the hero page. Translations differ a lot in length: the headline
// shrinks until its longer line fits the text column, and a column that grows
// too tall first moves up, then gets a smaller paragraph.
const FIT_COPY = `(() => {
  const copy = document.querySelector('.copy');
  const h1 = copy.querySelector('h1');
  const sub = copy.querySelector('.sub');
  const bottom = () => copy.getBoundingClientRect().bottom;
  let headline = parseFloat(getComputedStyle(h1).fontSize);
  while (h1.scrollWidth > h1.clientWidth && headline > ${MIN_HEADLINE_PX}) {
    headline -= 1;
    h1.style.fontSize = headline + 'px';
  }
  let top = copy.offsetTop;
  if (bottom() > ${COPY_BOTTOM_LIMIT}) {
    top = Math.max(${MIN_COPY_TOP}, top - Math.ceil(bottom() - ${COPY_BOTTOM_LIMIT}));
    copy.style.top = top + 'px';
  }
  let paragraph = parseFloat(getComputedStyle(sub).fontSize);
  while (bottom() > ${COPY_BOTTOM_LIMIT} && paragraph > ${MIN_SUB_PX}) {
    paragraph -= 1;
    sub.style.fontSize = paragraph + 'px';
  }
  return { headline, paragraph, top, bottom: Math.round(bottom()), headlineFits: h1.scrollWidth <= h1.clientWidth };
})()`;

// -----------------------------------------------------------------------------
// Promo tiles. The Web Store shows one version in every language, so they are
// in English and say little. They sit on the store's light gray, hence the
// orange instead of the paper background.
// -----------------------------------------------------------------------------

const SMALL_TILE = { width: 440, height: 280 };
const MARQUEE_TILE = { width: 1400, height: 560 };
const PROMO_BACKGROUND = 'radial-gradient(circle at 100% 0%, rgba(255,212,59,0.75), transparent 50%), var(--orange)';

// The icon without its orange tile: on an orange background the page and the
// shutter stand on their own.
function markSvg(icon) {
  const mark = icon
    .replace(/\s*<rect class="bg"[^>]*\/>/, '')
    .replace('viewBox="0 0 512 512" width="512" height="512"', 'viewBox="116 76 342 402" width="342" height="402"');
  if (mark.includes('class="bg"') || !mark.includes('viewBox="116 76 342 402"')) throw new Error('icons/snapnatic.svg has changed; markSvg() no longer finds its background and viewBox');
  return mark;
}

function smallTileHtml() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Snapnatic – small promo tile</title>
<style>${baseCss(SMALL_TILE)}
  body { background: ${PROMO_BACKGROUND}; }
  .copy { position: absolute; inset: 0 auto 0 30px; display: flex; flex-direction: column; justify-content: center; }
  .name { font-size: 46px; line-height: 1; font-weight: 900; letter-spacing: -0.04em; }
  .line { margin-top: 12px; font-size: 19px; font-weight: 700; white-space: nowrap; }
  .mark { position: absolute; right: 30px; top: 56px; height: 168px; width: auto; transform: rotate(5deg); }
</style></head>
<body>
  <div class="copy"><span class="name">Snapnatic</span><span class="line">${escapeHtml(PROMO_COPY.small.line)}</span></div>
  <img class="mark" src="/assets/mark.svg" alt="">
</body></html>`;
}

function marqueeTileHtml(capture) {
  const { headline, sub } = PROMO_COPY.marquee;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Snapnatic – marquee promo tile</title>
<style>${baseCss(MARQUEE_TILE)}
  body { background: ${PROMO_BACKGROUND}; }
  .copy { position: absolute; inset: 0 auto 0 72px; width: 560px; padding: 40px 0; display: flex; flex-direction: column; justify-content: center; }
  .brand { display: flex; align-items: center; gap: 16px; margin-bottom: 36px; }
  .brand img { width: 60px; height: 60px; border-radius: 16px; border: var(--border); box-shadow: var(--shadow-sm); background: var(--orange); }
  .brand span { font-size: 30px; font-weight: 900; letter-spacing: -0.03em; }
  h1 { margin: 0 0 24px; font-size: 72px; line-height: 1.0; font-weight: 900; letter-spacing: -0.04em; white-space: nowrap; }
  h1 mark { background: none; color: inherit; position: relative; }
  h1 mark::before { content: ""; position: absolute; left: -0.09em; right: -0.09em; bottom: 0.14em; height: 0.44em; background: var(--white); border-radius: 6px; z-index: -1; transform: rotate(-1.2deg); }
  .sub { margin: 0; font-size: 23px; line-height: 1.4; font-weight: 600; text-wrap: balance; }

  .full { right: 72px; top: 40px; height: 480px; }
  .tag { right: 52px; top: 486px; }
  .browser { left: 648px; top: 96px; width: 540px; }
</style></head>
<body>
  <div class="copy">
    <div class="brand"><img src="/assets/icon.svg" alt=""><span>Snapnatic</span></div>
    <h1>${escapeHtml(headline[0])}<br><mark>${escapeHtml(headline[1])}</mark></h1>
    <p class="sub">${escapeHtml(sub)}</p>
  </div>

  ${captureHtml(capture)}
</body></html>`;
}

// `fits` runs inside the tile and tells whether the text from store/chrome/promo.json has room.
const PROMO_TILES = [
  { name: 'small', size: SMALL_TILE, html: smallTileHtml,
    fits: `document.querySelector('.copy').getBoundingClientRect().right + 12 <= document.querySelector('.mark').getBoundingClientRect().left` },
  { name: 'marquee', size: MARQUEE_TILE, html: marqueeTileHtml,
    fits: `(() => { const copy = document.querySelector('.copy'); const h1 = copy.querySelector('h1'); return h1.scrollWidth <= h1.clientWidth && copy.scrollHeight <= copy.clientHeight; })()` },
];

// -----------------------------------------------------------------------------
// Local server for the demo page, the composition and its assets
// -----------------------------------------------------------------------------

const assets = new Map();
const pages = new Map([['/demo', DEMO_HTML]]);

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (pages.has(url)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(pages.get(url));
      } else if (assets.has(url)) {
        const { type, body } = assets.get(url);
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
        res.end(body);
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// -----------------------------------------------------------------------------
// Output
// -----------------------------------------------------------------------------

function hasMagick() {
  try { execFileSync('magick', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; }
}

function pngSize(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function savePng(file, base64, magick, expected) {
  const buffer = Buffer.from(base64, 'base64');
  const { width, height } = pngSize(buffer);
  if (width !== expected.width || height !== expected.height) throw new Error(`${path.basename(file)} is ${width}×${height}, expected ${expected.width}×${expected.height}`);
  if (magick) {
    const tmp = `${file}.rgba.png`;
    fs.writeFileSync(tmp, buffer);
    execFileSync('magick', [tmp, '-alpha', 'off', `PNG24:${file}`]);
    fs.rmSync(tmp);
  } else {
    fs.writeFileSync(file, buffer);
  }
  log(`wrote ${path.relative(ROOT, file)} (${width}×${height}${magick ? ', no alpha' : ''})`);
}

// -----------------------------------------------------------------------------

async function main() {
  const requested = process.argv.slice(2);
  const locales = requested.length > 0 ? requested.filter((name) => name !== 'promo' && name !== 'firefox') : allLocales();
  const promo = requested.length === 0 || requested.includes('promo');
  const firefox = requested.length === 0 || requested.includes('firefox');
  for (const locale of locales) {
    if (!fs.existsSync(path.join(LOCALES_DIR, locale, 'messages.json'))) throw new Error(`Unknown locale "${locale}"`);
    if (!HERO_COPY[locale]) throw new Error(`store/chrome/screenshots.json has no entry for "${locale}"`);
  }

  const chromeBin = findChrome();
  const magick = hasMagick();
  if (!magick) console.warn('[store] ImageMagick not found; PNGs keep their alpha channel.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapnatic-store-'));
  const extensionDir = path.join(tmp, 'ext');
  prepareExtension(extensionDir);
  const icon = fs.readFileSync(path.join(ROOT, 'icons/snapnatic.svg'), 'utf8');
  assets.set('/assets/icon.svg', { type: 'image/svg+xml', body: icon });
  assets.set('/assets/mark.svg', { type: 'image/svg+xml', body: markSvg(icon) });

  const server = await startServer();
  const context = { chromeBin, magick, tmp, extensionDir, baseUrl: `http://127.0.0.1:${server.address().port}` };
  log('Chrome:', chromeBin);

  try {
    // Chrome's UI language is fixed per process, so every locale gets its own browser.
    for (const locale of locales) {
      await renderScreenshots(locale, context, { outDir: path.join(CHROME_DIR, locale) });
    }
    if (promo) await renderPromo(context);
    if (firefox) await renderScreenshots(FIREFOX_LOCALE, context, { outDir: FIREFOX_DIR, scale: FIREFOX_SCALE });
  } finally {
    server.close();
    if (!process.env.KEEP_TMP) fs.rmSync(tmp, { recursive: true, force: true });
  }
  const done = [locales.length > 0 && `${locales.length} locale(s) for Chrome`, promo && 'the promo tiles', firefox && 'the Firefox set'].filter(Boolean);
  log(`done: ${done.join(', ')} in ${path.relative(ROOT, OUT_DIR)}/`);
}

// Runs `run` against a headless Chrome that has the extension loaded and speaks `locale`.
async function withChrome(name, locale, { chromeBin, tmp, extensionDir }, run) {
  const profileDir = path.join(tmp, `profile-${name}`);
  const downloadDir = path.join(tmp, `downloads-${name}`);
  fs.mkdirSync(downloadDir, { recursive: true });
  const port = 20000 + Math.floor(Math.random() * 20000);
  const chrome = launchChrome(chromeBin, { extensionDir, profileDir, downloadDir, port, locale });
  let cdp = null;

  try {
    const version = await waitFor(() => fetchJson(`http://127.0.0.1:${port}/json/version`).catch(() => null), { label: 'DevTools endpoint' });
    cdp = await Cdp.connect(version.webSocketDebuggerUrl);
    const swTarget = await waitFor(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      return targetInfos.find((t) => t.type === 'service_worker' && t.url.includes('background.js')) || null;
    }, { label: 'extension service worker' });

    await run({
      cdp,
      downloadDir,
      optionsUrl: `chrome-extension://${new URL(swTarget.url).host}/options/options.html`,
      shot: (session) => cdp.send('Page.captureScreenshot', { format: 'png' }, session).then((r) => r.data),
      open: async (url) => {
        const { targetId } = await cdp.send('Target.createTarget', { url });
        const session = await cdp.attach(targetId);
        await waitFor(() => cdp.evaluate(session, `location.href === ${JSON.stringify(url)} && document.readyState === "complete"`), { label: url });
        return { targetId, session };
      },
      fit: (session, { width, height }, scale = 1) => cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false }, session),
      settled: (session) => cdp.evaluate(session, 'Promise.all([...document.images].map((i) => i.decode())).then(() => document.fonts.ready).then(() => true)'),
    });
  } finally {
    if (cdp) cdp.close();
    chrome.kill('SIGKILL');
  }
}

// Demo page: viewport shot for the browser mock, then a real Snapnatic capture,
// started from an extension page. The demo page reads the same in every
// language, so one capture serves all compositions.
async function captureDemo({ cdp, downloadDir, open, settled, shot }, extensionSession, baseUrl) {
  if (!assets.has('/assets/full.png')) {
    const demoUrl = `${baseUrl}/demo`;
    const demo = await open(demoUrl);
    await settled(demo.session);
    await sleep(400);
    const viewport = await cdp.evaluate(demo.session, '({ w: innerWidth, h: innerHeight, page: document.documentElement.scrollHeight })');
    log(`demo page: viewport ${viewport.w}×${viewport.h}, height ${viewport.page}`);
    assets.set('/assets/viewport.png', { type: 'image/png', body: Buffer.from(await shot(demo.session), 'base64') });

    const result = await cdp.evaluate(extensionSession, `chrome.runtime.sendMessage(${JSON.stringify({ e2e: true, url: demoUrl, settings: { format: 'png', saveMode: 'default', filenamePattern: '{slug}' } })})`);
    if (!result || !result.ok || result.badge === '!') throw new Error(`capture failed: ${result && (result.error || result.title)}`);
    const file = await findDownloadedFile(downloadDir, '.png');
    const full = fs.readFileSync(file);
    const size = pngSize(full);
    log(`snapnatic capture: ${size.width}×${size.height} (${path.basename(file)})`);
    assets.set('/assets/full.png', { type: 'image/png', body: full });
    await cdp.send('Target.closeTarget', { targetId: demo.targetId });
  }
  const { width, height } = pngSize(assets.get('/assets/full.png').body);
  return { fullWidth: width, fullHeight: height };
}

// The two screenshots in one language. `scale` adds resolution, not content.
async function renderScreenshots(locale, context, { outDir, scale = 1 }) {
  const lang = locale.replace('_', '-');
  const size = { width: Math.round(WIDTH * scale), height: Math.round(HEIGHT * scale) };
  fs.mkdirSync(outDir, { recursive: true });

  await withChrome(locale, locale, context, async (browser) => {
    const { cdp, open, fit, settled, shot } = browser;

    // 2 · Settings page, as is except for the version badge: without it the screenshot
    // stays valid across releases and need not be uploaded again for each one.
    // The page also proves that Chrome really runs in this language.
    const options = await open(browser.optionsUrl);
    await fit(options.session, SCREENSHOT, scale);
    await settled(options.session);
    const shown = await cdp.evaluate(options.session, 'document.documentElement.lang');
    if (shown !== lang) throw new Error(`Chrome shows the extension in "${shown}", not "${lang}". Its UI language could not be switched.`);
    await cdp.evaluate(options.session, 'document.getElementById("version").hidden = true');
    await sleep(400);
    savePng(path.join(outDir, 'screenshot-2-settings.png'), await shot(options.session), context.magick, size);

    // 1 · Hero, around the captured demo page.
    const capture = await captureDemo(browser, options.session, context.baseUrl);
    pages.set('/hero', heroHtml({ ...capture, locale }));
    const hero = await open(`${context.baseUrl}/hero`);
    await fit(hero.session, SCREENSHOT, scale);
    await settled(hero.session);
    const layout = await cdp.evaluate(hero.session, FIT_COPY);
    if (!layout.headlineFits) throw new Error(`${locale}: the headline does not fit even at ${layout.headline}px`);
    if (layout.bottom > COPY_BOTTOM_LIMIT) throw new Error(`${locale}: the hero text ends at ${layout.bottom}px, below ${COPY_BOTTOM_LIMIT}px`);
    await sleep(300);
    savePng(path.join(outDir, 'screenshot-1-hero.png'), await shot(hero.session), context.magick, size);
    log(`${locale}: headline ${layout.headline}px, paragraph ${layout.paragraph}px, text ${layout.top}–${layout.bottom}px`);
  });
}

async function renderPromo(context) {
  const outDir = path.join(CHROME_DIR, 'promo');
  fs.mkdirSync(outDir, { recursive: true });

  await withChrome('promo', 'en', context, async (browser) => {
    const { cdp, open, fit, settled, shot } = browser;
    const options = await open(browser.optionsUrl);
    const capture = await captureDemo(browser, options.session, context.baseUrl);
    for (const { name, size, html, fits } of PROMO_TILES) {
      pages.set(`/promo-${name}`, html(capture));
      const tile = await open(`${context.baseUrl}/promo-${name}`);
      await fit(tile.session, size);
      await settled(tile.session);
      if (!await cdp.evaluate(tile.session, fits)) throw new Error(`${name} promo tile: the text from store/chrome/promo.json does not fit`);
      await sleep(300);
      savePng(path.join(outDir, `${name}-${size.width}x${size.height}.png`), await shot(tile.session), context.magick, size);
    }
  });
}

main().catch((err) => {
  console.error('[store] fatal:', err);
  process.exit(1);
});
