// Unit tests for the pure helpers. Run with: node --test scripts/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  slugify, sanitizeFilename, sanitizeFolder, buildContext, renderPattern,
  buildDownloadPath, decodeHostname, DEFAULT_PATTERN,
} from '../lib/filename.js';
import { normalizeSettings, DEFAULTS } from '../lib/settings.js';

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
