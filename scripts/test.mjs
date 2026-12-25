// Unit tests for the pure helpers. Run with: node --test scripts/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  slugify, sanitizeFilename, sanitizeFolder, buildContext, renderPattern,
  buildDownloadPath, decodeHostname, DEFAULT_PATTERN,
} from '../lib/filename.js';
import { normalizeSettings, DEFAULTS } from '../lib/settings.js';
import { directionFor, isolateLtr } from '../lib/locale.js';
import { captureScale } from '../lib/stitcher.js';
import { firefoxManifest } from './build-firefox.mjs';
import { AMO_LANGUAGES, chromeItems, firefoxItems } from './store-descriptions.mjs';

const fixedDate = new Date(2026, 8, 2, 14, 5, 9);

test('slugify produces lowercase ASCII with dashes', () => {
  assert.equal(slugify('Hello World!'), 'hello-world');
  assert.equal(slugify('  --Trim me--  '), 'trim-me');
  assert.equal(slugify('Grüße aus Köln & Straße'), 'gruesse-aus-koeln-strasse');
  assert.equal(slugify('Ærø Ølandia łódź'), 'aeroe-oelandia-lodz');
  assert.equal(slugify('Crème brûlée'), 'creme-brulee');
  assert.equal(slugify('日本語'), '');
  assert.equal(slugify('a'.repeat(200)).length, 80);
});

test('sanitizeFilename strips characters that are illegal on any OS', () => {
  assert.equal(sanitizeFilename('a<b>c:d"e/f\\g|h?i*j'), 'a-b-c-d-e-f-g-h-i-j');
  assert.equal(sanitizeFilename('..hidden'), 'hidden');
  assert.equal(sanitizeFilename('trailing. . '), 'trailing');
  assert.equal(sanitizeFilename('con'), '_con');
  assert.equal(sanitizeFilename('LPT1'), '_LPT1');
  assert.equal(sanitizeFilename('control\u0000\u001fchars'), 'controlchars');
  assert.equal(sanitizeFilename('x'.repeat(500)).length, 180);
});

test('sanitizeFolder rejects traversal and absolute paths', () => {
  assert.equal(sanitizeFolder('../../etc'), 'etc');
  assert.equal(sanitizeFolder('/absolute/path'), 'absolute/path');
  assert.equal(sanitizeFolder('C:\\Users\\me\\Snaps'), 'C-/Users/me/Snaps');
  assert.equal(sanitizeFolder('a//b/./c'), 'a/b/c');
  assert.equal(sanitizeFolder('   '), '');
  assert.equal(sanitizeFolder('Snap shots/2026'), 'Snap shots/2026');
});

test('decodeHostname turns punycode back into unicode', () => {
  assert.equal(decodeHostname('xn--mller-kva.de'), 'müller.de');
  assert.equal(decodeHostname('www.xn--beispiel-strae-dgb.de'), 'www.beispiel-straße.de');
  assert.equal(decodeHostname('example.com'), 'example.com');
});

test('buildContext derives slug, host, path, title and timestamps', () => {
  const ctx = buildContext({
    url: 'https://www.Beispiel-Straße.de/Über/uns?x=1#top',
    title: 'Grüße: <Test> / "Öl" & Co.',
    date: fixedDate,
  });
  assert.deepEqual(ctx, {
    slug: 'beispiel-strasse-de-ueber-uns',
    host: 'beispiel-strasse-de',
    path: 'ueber-uns',
    title: 'gruesse-test-oel-co',
    date: '2026-09-02',
    time: '14-05-09',
    timestamp: '2026-09-02_14-05-09',
  });
});

test('buildContext falls back gracefully for odd inputs', () => {
  const root = buildContext({ url: 'https://example.com/', title: '', date: fixedDate });
  assert.equal(root.slug, 'example-com');
  assert.equal(root.path, 'index');
  assert.equal(root.title, 'example-com');

  const blank = buildContext({ url: 'about:blank', title: '日本語', date: fixedDate });
  assert.equal(blank.host, 'about');
  assert.equal(blank.slug, 'about-blank');
  assert.equal(blank.title, 'about');

  const file = buildContext({ url: 'file:///Users/me/Report%20Q3.html', title: 'Report', date: fixedDate });
  assert.equal(file.slug, 'file-users-me-report-q3-html');

  const nothing = buildContext({ url: '', title: '', date: fixedDate });
  assert.equal(nothing.slug, 'page');
});

test('renderPattern fills placeholders and never returns an empty or unsafe name', () => {
  const ctx = buildContext({ url: 'https://example.com/docs/intro', title: 'Intro', date: fixedDate });
  assert.equal(renderPattern(DEFAULT_PATTERN, ctx), 'example-com-docs-intro_2026-09-02_14-05-09');
  assert.equal(renderPattern('{TITLE} {date}', ctx), 'intro 2026-09-02');
  assert.equal(renderPattern('{unknown}', ctx), 'snapnatic_2026-09-02_14-05-09');
  assert.equal(renderPattern('', ctx), 'example-com-docs-intro_2026-09-02_14-05-09');
  assert.equal(renderPattern('shot/{host}', ctx), 'shot-example-com');
});

test('buildDownloadPath adds folder, extension and part suffix', () => {
  const ctx = buildContext({ url: 'https://example.com/a', title: 'A', date: fixedDate });
  assert.equal(
    buildDownloadPath({ pattern: '{host}', folder: '', format: 'png', context: ctx }),
    'example-com.png',
  );
  assert.equal(
    buildDownloadPath({ pattern: '{host}', folder: 'Snapnatic/work', format: 'jpeg', context: ctx }),
    'Snapnatic/work/example-com.jpg',
  );
  assert.equal(
    buildDownloadPath({ pattern: '{host}', folder: '../x', format: 'png', context: ctx, part: 2, partCount: 3 }),
    'x/example-com-part2.png',
  );
});

test('normalizeSettings repairs invalid values', () => {
  assert.deepEqual(normalizeSettings(undefined), { ...DEFAULTS });
  const fixed = normalizeSettings({ saveMode: 'nope', format: 'gif', jpegQuality: 3, filenamePattern: '   ', folder: 42 });
  assert.equal(fixed.saveMode, 'default');
  assert.equal(fixed.format, 'png');
  assert.equal(fixed.jpegQuality, 50);
  assert.equal(fixed.filenamePattern, DEFAULTS.filenamePattern);
  assert.equal(fixed.folder, DEFAULTS.folder);
  assert.equal(normalizeSettings({ jpegQuality: 250 }).jpegQuality, 100);
  assert.equal(normalizeSettings({ saveMode: 'ask', format: 'jpeg' }).format, 'jpeg');
});

test('captureScale is exact at fractional scales and never trusts a wrong devicePixelRatio', () => {
  assert.equal(captureScale(1280, { w: 1280, dpr: 1 }), 1);
  assert.equal(captureScale(2560, { w: 1280, dpr: 2 }), 2);
  assert.equal(captureScale(1281, { w: 853, dpr: 1.5 }), 1.5);   // 853.33 CSS px, reported as 853
  assert.equal(captureScale(1280, { w: 1280, dpr: 2 }), 1);      // emulated, not what was captured
  assert.equal(captureScale(1280, { w: 640 }), 2);
});

// -----------------------------------------------------------------------------
// Locales
// -----------------------------------------------------------------------------

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCALES_DIR = path.join(ROOT, '_locales');
const DEFAULT_LOCALE = 'en';

// Locale codes the Chrome Web Store accepts. Chrome ignores any other folder.
// https://developer.chrome.com/docs/extensions/reference/api/i18n#locales
const STORE_LOCALES = new Set([
  'ar', 'am', 'bg', 'bn', 'ca', 'cs', 'da', 'de', 'el', 'en', 'en_AU', 'en_GB', 'en_US', 'es', 'es_419',
  'et', 'fa', 'fi', 'fil', 'fr', 'gu', 'he', 'hi', 'hr', 'hu', 'id', 'it', 'ja', 'kn', 'ko', 'lt', 'lv',
  'ml', 'mr', 'ms', 'nl', 'no', 'pl', 'pt_BR', 'pt_PT', 'ro', 'ru', 'sk', 'sl', 'sr', 'sv', 'sw', 'ta',
  'te', 'th', 'tr', 'uk', 'vi', 'zh_CN', 'zh_TW',
]);
const AMO_LOCALES = Object.keys(AMO_LANGUAGES);
const MAX_NAME_LENGTH = 45;         // manifest "name": 75 in the Chrome Web Store, 45 on addons.mozilla.org
const MAX_DESCRIPTION_LENGTH = 132; // manifest "description"

const locales = fs.readdirSync(LOCALES_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const readMessages = (locale) => JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, locale, 'messages.json'), 'utf8'));
const english = readMessages(DEFAULT_LOCALE);
const tokens = (message) => (message.match(/\$[A-Za-z0-9_@]+\$/g) || []).sort();
const length = (text) => Array.from(text).length;

test('directionFor knows the right-to-left languages', () => {
  assert.equal(directionFor('ar'), 'rtl');
  assert.equal(directionFor('fa'), 'rtl');
  assert.equal(directionFor('he-IL'), 'rtl');
  assert.equal(directionFor('en'), 'ltr');
  assert.equal(directionFor('pt-BR'), 'ltr');
  assert.equal(directionFor('zh_TW'), 'ltr');
  assert.equal(directionFor(undefined), 'ltr');
});

test('isolateLtr only wraps text for right-to-left locales', () => {
  assert.equal(isolateLtr('a.png', 'ltr'), 'a.png');
  assert.equal(isolateLtr('a.png', 'rtl'), '\u2066a.png\u2069');
});

test('every locale is one the Chrome Web Store accepts', () => {
  assert.ok(locales.includes(DEFAULT_LOCALE));
  for (const locale of locales) {
    assert.ok(STORE_LOCALES.has(locale), `unsupported locale folder: ${locale}`);
  }
});

test('every locale has exactly the English messages and placeholders', () => {
  const keys = Object.keys(english);
  for (const locale of locales) {
    const messages = readMessages(locale);
    assert.deepEqual(Object.keys(messages), keys, `${locale}: keys differ from ${DEFAULT_LOCALE}`);
    for (const key of keys) {
      const { message, placeholders } = messages[key];
      assert.ok(typeof message === 'string' && message.trim() !== '', `${locale}.${key}: empty message`);
      assert.deepEqual(placeholders, english[key].placeholders, `${locale}.${key}: placeholders differ`);
      assert.deepEqual(tokens(message), tokens(english[key].message), `${locale}.${key}: $TOKENS$ differ`);
      // A lone "$" would be read by Chrome as the start of a placeholder.
      assert.ok(!message.replace(/\$[A-Za-z0-9_@]+\$/g, '').includes('$'), `${locale}.${key}: stray "$"`);
    }
  }
});

test('every locale names itself and keeps brand strings untouched', () => {
  for (const locale of locales) {
    const messages = readMessages(locale);
    assert.equal(messages.langTag.message, locale.replace('_', '-'), `${locale}: langTag`);
    assert.ok(messages.extName.message.startsWith('Snapnatic'), `${locale}: extName must start with the brand`);
    for (const key of ['locFolderPlaceholder', 'fmtPngTitle', 'fmtJpgTitle']) {
      assert.equal(messages[key].message, english[key].message, `${locale}.${key}: must not be translated`);
    }
  }
});

test('store name and description fit the limits of both stores in every locale', () => {
  for (const locale of locales) {
    const messages = readMessages(locale);
    const name = length(messages.extName.message);
    const description = length(messages.extDescription.message);
    assert.ok(name <= MAX_NAME_LENGTH, `${locale}: name has ${name} characters (max ${MAX_NAME_LENGTH})`);
    assert.ok(description <= MAX_DESCRIPTION_LENGTH, `${locale}: description has ${description} characters (max ${MAX_DESCRIPTION_LENGTH})`);
  }
});

test('the hint about "Ask every time" quotes that option by its exact label', () => {
  for (const locale of locales) {
    const messages = readMessages(locale);
    assert.ok(
      messages.locHint.message.includes(messages.locAskTitle.message),
      `${locale}: locHint must contain the locAskTitle label verbatim`,
    );
  }
});

test('no message names a browser, since all of them are shown in both', () => {
  for (const locale of locales) {
    for (const [key, { message }] of Object.entries(readMessages(locale))) {
      assert.doesNotMatch(message, /chrome|firefox/i, `${locale}.${key}`);
    }
  }
});

test('the Firefox manifest differs from the Chrome one only where it has to', () => {
  const chrome = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const firefox = firefoxManifest(chrome);
  const changed = [...new Set([...Object.keys(chrome), ...Object.keys(firefox)])]
    .filter((key) => JSON.stringify(chrome[key]) !== JSON.stringify(firefox[key]));
  assert.deepEqual(changed.sort(), ['action', 'background', 'browser_specific_settings', 'minimum_chrome_version', 'permissions']);
  assert.deepEqual(firefox.background, { scripts: ['background.js'], type: 'module' });
  assert.deepEqual(firefox.permissions, ['activeTab', 'scripting', 'storage', 'downloads']);
  assert.deepEqual(firefox.browser_specific_settings.gecko.data_collection_permissions, { required: ['none'] });
});

test('the Firefox listing has a description in every locale addons.mozilla.org supports', () => {
  const files = fs.readdirSync(path.join(ROOT, 'store', 'firefox', 'descriptions')).sort();
  assert.deepEqual(files, AMO_LOCALES.map((locale) => `${locale}.txt`).sort());
  for (const [store, own, other] of [['firefox', /Firefox/, /Chrome/], ['chrome', /Chrome/, /Firefox/]]) {
    const dir = path.join(ROOT, 'store', store, 'descriptions');
    for (const file of fs.readdirSync(dir)) {
      const text = fs.readFileSync(path.join(dir, file), 'utf8');
      assert.match(text, own, `store/${store}/descriptions/${file}`);
      assert.doesNotMatch(text, other, `store/${store}/descriptions/${file}`);
    }
  }
});

test('the copy-and-paste pages hold every text the stores ask for', () => {
  assert.deepEqual(chromeItems().map((item) => item.code).sort(), locales);
  const items = firefoxItems();
  assert.equal(new Set(items.map((item) => item.language)).size, AMO_LOCALES.length + 2);   // es_419 serves three
  for (const { language, fields } of items) {
    const manual = ['es-AR', 'es-CL', 'es-MX'].includes(language) ? ['name', 'summary'] : [];
    assert.deepEqual(fields.map((field) => field.id), [...manual, 'description', 'caption-1', 'caption-2'], language);
    for (const { id, text } of fields) assert.ok(text && !/chrome/i.test(text), `${language}.${id}`);
  }
});

test('every locale has its Chrome Web Store description and screenshot copy', () => {
  const copy = JSON.parse(fs.readFileSync(path.join(ROOT, 'store', 'chrome', 'screenshots.json'), 'utf8'));
  assert.deepEqual(Object.keys(copy).sort(), locales);
  for (const locale of locales) {
    assert.ok(fs.existsSync(path.join(ROOT, 'store', 'chrome', 'descriptions', `${locale}.txt`)), `${locale}: store description missing`);
    const { headline, sub, or } = copy[locale];
    assert.ok(Array.isArray(headline) && headline.length === 2 && sub && or, `${locale}: incomplete screenshot copy`);
  }
});

test('no text holds invisible characters beyond the ones its script needs', () => {
  // Nothing hidden in the texts: no no-break or other special space, no zero-width space,
  // no byte order mark. The Web Store turns no-break spaces into plain ones anyway, so a
  // description with them would no longer match its listing. Zero-width (non-)joiners
  // stay: they are part of the spelling in Persian and Indic scripts. So do direction
  // marks, which keep Latin snippets in place in right-to-left text.
  const allowed = new Set([' ', '\n', '‌', '‍', '‎', '‏']);
  const unexpected = (text) => [...new Set(text.match(/[\p{Z}\p{Cc}\p{Cf}]/gu) || [])]
    .filter((char) => !allowed.has(char))
    .map((char) => `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
  const read = (...file) => fs.readFileSync(path.join(ROOT, ...file), 'utf8');
  for (const locale of locales) {
    assert.deepEqual(unexpected(read('store', 'chrome', 'descriptions', `${locale}.txt`)), [], `${locale}: Chrome description`);
    if (AMO_LOCALES.includes(locale)) {
      assert.deepEqual(unexpected(read('store', 'firefox', 'descriptions', `${locale}.txt`)), [], `${locale}: Firefox description`);
    }
    for (const [key, { message }] of Object.entries(readMessages(locale))) {
      assert.deepEqual(unexpected(message), [], `${locale}.${key}`);
    }
  }
  for (const file of ['screenshots.json', 'promo.json']) {
    assert.deepEqual(unexpected(read('store', 'chrome', file)), [], `store/chrome/${file}`);
  }
});

test('every message key used by the extension exists, and every message is used', () => {
  const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
  const used = new Set();
  for (const [, key] of read('manifest.json').matchAll(/__MSG_(\w+)__/g)) used.add(key);
  for (const [, key] of read('options/options.html').matchAll(/data-i18n(?:-placeholder)?="(\w+)"/g)) used.add(key);
  for (const file of ['background.js', 'options/options.js']) {
    for (const [, key] of read(file).matchAll(/\bt\('(\w+)'/g)) used.add(key);
  }
  assert.deepEqual([...used].sort(), Object.keys(english).sort());
});
