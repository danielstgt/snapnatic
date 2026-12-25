#!/usr/bin/env node
// Snapnatic – Firefox build.
// Copies the extension to dist/firefox/ and writes the Firefox manifest next to it.
// The code is the same as in Chrome, file by file; only the manifest differs, and it
// is derived from manifest.json here so the two can never drift apart.
//
//   node scripts/build-firefox.mjs
//
// Then load dist/firefox/manifest.json at about:debugging#/runtime/this-firefox.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'dist', 'firefox');

// Identifies the add-on on addons.mozilla.org for good. Changing it creates a new add-on.
const GECKO_ID = '@snapnatic';

// 140 is the first version that knows data_collection_permissions, which Mozilla
// requires of every new add-on.
const MIN_FIREFOX_VERSION = '140.0';

// Everything but offscreen/, which only Chrome needs.
const FILES = [
  'background.js', 'LICENSE', '_locales', 'content', 'lib', 'options',
  'icons/snapnatic.svg', 'icons/icon-16.png', 'icons/icon-32.png', 'icons/icon-48.png', 'icons/icon-128.png',
];

/** Turns the Chrome manifest into the Firefox one. */
export function firefoxManifest(chromeManifest) {
  const { minimum_chrome_version: _, ...manifest } = structuredClone(chromeManifest);
  const { service_worker: script, type } = manifest.background;
  return {
    ...manifest,
    // An event page instead of a service worker, which Firefox does not support here.
    background: { scripts: [script], type },
    // Firefox puts new buttons into the extensions menu unless told otherwise.
    action: { ...manifest.action, default_area: 'navbar' },
    permissions: manifest.permissions.filter((permission) => permission !== 'offscreen'),
    browser_specific_settings: {
      gecko: {
        id: GECKO_ID,
        strict_min_version: MIN_FIREFOX_VERSION,
        data_collection_permissions: { required: ['none'] },
      },
    },
  };
}

/** Writes the complete Firefox extension to `dir`, replacing what is there. */
export function buildFirefox(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  for (const entry of FILES) {
    fs.cpSync(path.join(ROOT, entry), path.join(dir, entry), {
      recursive: true,
      filter: (source) => path.basename(source) !== '.DS_Store',
    });
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(firefoxManifest(manifest), null, 2)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildFirefox(OUT_DIR);
  console.log(`Built ${path.relative(ROOT, OUT_DIR)}/`);
}
