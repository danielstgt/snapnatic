#!/usr/bin/env node
// Snapnatic – copy-and-paste pages for the store listings.
// Both stores want every translation pasted by hand. This writes one page per store
// with all texts, a copy button for each and a mark for what is done. The pages are
// for the maintainer, hence in German; the marks live in the browser's localStorage.
//
//   node scripts/store-descriptions.mjs
//
// Writes dist/store/chrome/descriptions.html and dist/store/firefox/descriptions.html.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'dist', 'store');

// Our locales and the languages they serve on addons.mozilla.org, which supports only
// part of them. Firefox itself uses every locale.
// https://github.com/mozilla/addons-server/blob/master/src/olympia/core/languages.py (PROD_LANGUAGES)
export const AMO_LANGUAGES = {
  de: ['de'], en: ['en-US'], es: ['es-ES'], es_419: ['es-AR', 'es-CL', 'es-MX'], fa: ['fa'], fr: ['fr'],
  it: ['it'], ja: ['ja'], ko: ['ko'], pl: ['pl'], pt_BR: ['pt-BR'], pt_PT: ['pt-PT'], ru: ['ru'], tr: ['tr'],
  uk: ['uk'], vi: ['vi'], zh_CN: ['zh-CN'], zh_TW: ['zh-TW'],
};

const read = (...file) => fs.readFileSync(path.join(ROOT, ...file), 'utf8');
const readMessages = (locale) => JSON.parse(read('_locales', locale, 'messages.json'));
const description = (store, locale) => ({ id: 'description', label: 'Beschreibung', text: read('store', store, 'descriptions', `${locale}.txt`).trim() });

/** One item per language of the Chrome Web Store: { language, fields: [{ id, label, text }] }. */
export function chromeItems() {
  return fs.readdirSync(path.join(ROOT, 'store', 'chrome', 'descriptions'))
    .map((file) => path.basename(file, '.txt'))
    .map((locale) => ({ code: locale, language: locale.replace('_', '-'), fields: [description('chrome', locale)] }));
}

/** The same for addons.mozilla.org. */
export function firefoxItems() {
  const copy = JSON.parse(read('store', 'chrome', 'screenshots.json'));
  return Object.entries(AMO_LANGUAGES).flatMap(([locale, languages]) => {
    const messages = readMessages(locale);
    const { headline } = copy[locale];
    return languages.map((language) => ({
      code: language,
      language,
      fields: [
        // Mozilla reads name and summary from the package, but knows no "es_419".
        ...(locale === 'es_419' ? [
          { id: 'name', label: 'Name', text: messages.extName.message },
          { id: 'summary', label: 'Zusammenfassung', text: messages.extDescription.message },
        ] : []),
        description('firefox', locale),
        // The screenshots are in English for everybody; only their captions are translated.
        { id: 'caption-1', label: 'Bildunterschrift 1 (Hero)', text: headline.join(headline[0].endsWith('。') ? '' : ' ') },
        { id: 'caption-2', label: 'Bildunterschrift 2 (Einstellungen)', text: messages.optTitle.message },
      ],
    }));
  });
}

const PAGES = [
  {
    file: path.join(OUT_DIR, 'chrome', 'descriptions.html'),
    title: 'Snapnatic – Texte für den Chrome Web Store',
    intro: 'Im Developer-Dashboard unter „Store-Eintrag“ die Sprache wählen, hier auf „Kopieren“ klicken und den Text in das Feld „Beschreibung“ einfügen.',
    storageKey: 'snapnatic-store-descriptions-done',
    items: chromeItems,
  },
  {
    file: path.join(OUT_DIR, 'firefox', 'descriptions.html'),
    title: 'Snapnatic – Texte für addons.mozilla.org',
    intro: 'Zuerst das Paket hochladen: Name und Zusammenfassung übernimmt Mozilla daraus selbst, außer für Spanisch in Argentinien, Chile und Mexiko. Danach in der Produktseite des Add-ons die Sprache wählen und die Texte einfügen, die Beschreibung bei den Angaben zum Add-on, die Bildunterschriften bei den Bildern.',
    storageKey: 'snapnatic-store-firefox-done',
    items: firefoxItems,
  },
];

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function pageHtml({ title, intro, storageKey, items }) {
  const data = JSON.stringify({ storageKey, items: items() }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { --bg: #f7eedb; --paper: #fffaf0; --white: #fffdf8; --ink: #16130f; --muted: #6b6255; --orange: #ff7a1a; --yellow: #ffd43b; --mint: #9be7c4; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 32px 20px 64px; background: var(--bg); color: var(--ink); font: 16px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 860px; margin: 0 auto; }
  h1 { margin: 0 0 8px; font-size: 30px; line-height: 1.2; }
  .intro { margin: 0; color: var(--muted); }
  .progress { position: sticky; top: 0; z-index: 2; margin: 16px 0 20px; padding: 10px 14px; background: var(--yellow); border: 3px solid var(--ink); border-radius: 12px; font-weight: 700; }
  .card { margin: 0 0 16px; padding: 14px 16px 16px; background: var(--paper); border: 3px solid var(--ink); border-radius: 16px; box-shadow: 5px 5px 0 var(--ink); }
  .card.done { background: var(--mint); }
  h2 { display: inline; margin: 0 12px 0 0; font-size: 20px; }
  .meta { color: var(--muted); font-size: 14px; }
  .card.done .meta { color: var(--ink); }
  .field { margin-top: 12px; }
  .head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-bottom: 6px; }
  .head label { display: flex; align-items: center; gap: 8px; font-weight: 700; cursor: pointer; }
  .head input { width: 18px; height: 18px; margin: 0; accent-color: var(--ink); }
  .head button { margin-left: auto; }
  button { font: inherit; font-weight: 800; padding: 6px 16px; background: var(--orange); color: var(--ink); border: 3px solid var(--ink); border-radius: 10px; box-shadow: 3px 3px 0 var(--ink); cursor: pointer; }
  button:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 var(--ink); }
  :focus-visible { outline: 3px solid var(--orange); outline-offset: 3px; }
  textarea { display: block; width: 100%; padding: 10px 12px; font: 14px/1.45 system-ui, sans-serif; color: var(--ink); background: var(--white); border: 2px solid var(--ink); border-radius: 10px; resize: vertical; }
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(title)}</h1>
  <p class="intro">${escapeHtml(intro)} Kopierte Texte werden abgehakt, fertige Sprachen grün. Beides bleibt nach dem Neuladen erhalten.</p>
  <div class="progress" id="progress" role="status"></div>
  <div id="list"></div>
</main>
<script>
const { storageKey, items } = ${data};
const done = new Set(JSON.parse(localStorage.getItem(storageKey) || '[]'));
// A language's description is stored under its bare code, as the first version of this page did.
const markOf = (item, field) => (field.id === 'description' ? item.code : item.code + ':' + field.id);
const languageName = (tag, inLanguage) => { try { return new Intl.DisplayNames([inLanguage], { type: 'language' }).of(tag); } catch { return tag; } };
const isDone = (item) => item.fields.every((field) => done.has(markOf(item, field)));
const progress = document.getElementById('progress');
const renderProgress = () => { progress.textContent = items.filter(isDone).length + ' von ' + items.length + ' Sprachen erledigt'; };

async function copy(area) {
  try { await navigator.clipboard.writeText(area.value); }
  catch { area.focus(); area.select(); document.execCommand('copy'); area.setSelectionRange(0, 0); area.blur(); }
}

const element = (tag, props, ...children) => { const el = Object.assign(document.createElement(tag), props); el.append(...children); return el; };

items.sort((a, b) => languageName(a.language, 'de').localeCompare(languageName(b.language, 'de'), 'de'));
for (const item of items) {
  const card = element('section', { className: 'card' },
    element('h2', { textContent: languageName(item.language, 'de') }),
    element('span', { className: 'meta', textContent: languageName(item.language, item.language) + ' · ' + item.code }));
  const mark = (field, value) => {
    if (value) done.add(markOf(item, field)); else done.delete(markOf(item, field));
    localStorage.setItem(storageKey, JSON.stringify([...done]));
    card.classList.toggle('done', isDone(item));
    renderProgress();
  };
  for (const field of item.fields) {
    const box = element('input', { type: 'checkbox', checked: done.has(markOf(item, field)) });
    const area = element('textarea', { readOnly: true, value: field.text, lang: item.language, dir: 'auto', rows: field.id === 'description' ? 7 : 1, spellcheck: false, ariaLabel: field.label });
    const button = element('button', { type: 'button', textContent: 'Kopieren' });
    box.addEventListener('change', () => mark(field, box.checked));
    button.addEventListener('click', async () => {
      await copy(area);
      box.checked = true;
      mark(field, true);
      button.textContent = 'Kopiert ✓';
      setTimeout(() => { button.textContent = 'Kopieren'; }, 1500);
    });
    card.append(element('div', { className: 'field' },
      element('div', { className: 'head' },
        element('label', {}, box, field.label),
        element('span', { className: 'meta', textContent: Array.from(field.text).length + ' Zeichen' }),
        button),
      area));
  }
  card.classList.toggle('done', isDone(item));
  document.getElementById('list').append(card);
}
renderProgress();
</script>
</body>
</html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const page of PAGES) {
    fs.mkdirSync(path.dirname(page.file), { recursive: true });
    fs.writeFileSync(page.file, pageHtml(page));
    console.log(`Wrote ${path.relative(ROOT, page.file)} (${page.items().length} languages)`);
  }
}
