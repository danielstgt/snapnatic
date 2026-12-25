// Snapnatic – options page logic. Plain DOM, no framework.

import { getSettings, saveSettings, resetSettings, DEFAULTS } from '../lib/settings.js';
import { buildContext, renderPattern, extensionFor, sanitizeFolder, PLACEHOLDERS } from '../lib/filename.js';
import { directionFor } from '../lib/locale.js';

const t = (key, ...subs) => chrome.i18n.getMessage(key, subs) || key;
const $ = (selector) => document.querySelector(selector);

const SAMPLE_PAGE = {
  url: 'https://www.example.com/blog/hello-world',
  title: 'Hello World – Example Blog',
};

const els = {
  version: $('#version'),
  saveModes: Array.from(document.querySelectorAll('input[name="saveMode"]')),
  folder: $('#folder'),
  formats: Array.from(document.querySelectorAll('input[name="format"]')),
  qualityRow: $('#quality-row'),
  quality: $('#jpegQuality'),
  qualityValue: $('#quality-value'),
  pattern: $('#pattern'),
  resetPattern: $('#reset-pattern'),
  chips: $('#chips'),
  preview: $('#preview'),
  shortcut: $('#shortcut'),
  changeShortcut: $('#change-shortcut'),
  resetAll: $('#reset-all'),
  toast: $('#toast'),
};

let settings = { ...DEFAULTS };
let toastTimer = null;
let saveTimer = null;

// -----------------------------------------------------------------------------
// i18n
// -----------------------------------------------------------------------------

function applyI18n() {
  // langTag names the locale whose messages are actually shown. The browser's UI
  // language would be wrong whenever the extension falls back to English.
  const lang = t('langTag');
  document.documentElement.lang = lang;
  document.documentElement.dir = directionFor(lang);
  for (const el of document.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  }
}

// -----------------------------------------------------------------------------
// Rendering
// -----------------------------------------------------------------------------

function render() {
  for (const input of els.saveModes) input.checked = input.value === settings.saveMode;
  els.folder.value = settings.folder;
  els.folder.disabled = settings.saveMode !== 'folder';

  for (const input of els.formats) input.checked = input.value === settings.format;
  els.qualityRow.hidden = settings.format !== 'jpeg';
  els.quality.value = String(settings.jpegQuality);
  els.qualityValue.value = String(settings.jpegQuality);

  if (document.activeElement !== els.pattern) {
    els.pattern.value = settings.filenamePattern;
  }
  renderPreview();
}

function renderPreview() {
  const context = buildContext({ ...SAMPLE_PAGE, date: new Date() });
  const name = `${renderPattern(els.pattern.value, context)}.${extensionFor(settings.format)}`;
  const folder = settings.saveMode === 'folder' ? sanitizeFolder(els.folder.value) : '';
  const prefix = settings.saveMode === 'ask' ? '' : 'Downloads/';
  els.preview.textContent = `${prefix}${folder ? `${folder}/` : ''}${name}`;
}

function renderChips() {
  const labels = {
    slug: t('phSlug'), host: t('phHost'), path: t('phPath'), title: t('phTitle'),
    date: t('phDate'), time: t('phTime'), timestamp: t('phTimestamp'),
  };
  els.chips.replaceChildren(...PLACEHOLDERS.map((key) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.dataset.placeholder = `{${key}}`;
    const code = document.createElement('code');
    code.dir = 'ltr';
    code.textContent = `{${key}}`;
    const label = document.createElement('span');
    label.textContent = labels[key];
    chip.append(code, label);
    return chip;
  }));
}

async function renderShortcut() {
  try {
    const commands = await chrome.commands.getAll();
    const action = commands.find((c) => c.name === '_execute_action');
    els.shortcut.textContent = action && action.shortcut ? action.shortcut : t('scNone');
  } catch {
    els.shortcut.textContent = t('scNone');
  }
}

function showToast(text) {
  els.toast.textContent = text;
  els.toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 1600);
}

// -----------------------------------------------------------------------------
// Saving
// -----------------------------------------------------------------------------

async function persist(patch, { debounce = 0 } = {}) {
  settings = { ...settings, ...patch };
  render();
  clearTimeout(saveTimer);
  const write = async () => {
    settings = await saveSettings(settings);
    render();
    showToast(t('saved'));
  };
  if (debounce > 0) {
    saveTimer = setTimeout(() => { void write(); }, debounce);
  } else {
    await write();
  }
}

function insertPlaceholder(text) {
  const input = els.pattern;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.value = input.value.slice(0, start) + text + input.value.slice(end);
  const caret = start + text.length;
  input.focus();
  input.setSelectionRange(caret, caret);
  void persist({ filenamePattern: input.value }, { debounce: 250 });
}

// -----------------------------------------------------------------------------
// Events
// -----------------------------------------------------------------------------

function bindEvents() {
  for (const input of els.saveModes) {
    input.addEventListener('change', () => {
      if (!input.checked) return;
      void persist({ saveMode: input.value });
      if (input.value === 'folder') els.folder.focus();
    });
  }

  els.folder.addEventListener('input', () => {
    void persist({ folder: els.folder.value }, { debounce: 350 });
  });

  for (const input of els.formats) {
    input.addEventListener('change', () => {
      if (input.checked) void persist({ format: input.value });
    });
  }

  els.quality.addEventListener('input', () => {
    els.qualityValue.value = els.quality.value;
    void persist({ jpegQuality: Number(els.quality.value) }, { debounce: 250 });
  });

  els.pattern.addEventListener('input', () => {
    renderPreview();
    void persist({ filenamePattern: els.pattern.value }, { debounce: 350 });
  });

  els.resetPattern.addEventListener('click', () => {
    els.pattern.value = DEFAULTS.filenamePattern;
    void persist({ filenamePattern: DEFAULTS.filenamePattern });
  });

  els.chips.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (chip) insertPlaceholder(chip.dataset.placeholder);
  });

  els.changeShortcut.addEventListener('click', () => {
    // Firefox has an API for this page, Chrome has a URL.
    if (chrome.commands.openShortcutSettings) void chrome.commands.openShortcutSettings();
    else void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });

  els.resetAll.addEventListener('click', async () => {
    if (!window.confirm(t('confirmReset'))) return;
    settings = await resetSettings();
    els.pattern.value = settings.filenamePattern;
    render();
    showToast(t('saved'));
  });

  // Refresh the preview once a minute so the timestamp stays current.
  setInterval(renderPreview, 60 * 1000);
}

// -----------------------------------------------------------------------------
// Boot
// -----------------------------------------------------------------------------

async function init() {
  applyI18n();
  els.version.textContent = `v${chrome.runtime.getManifest().version}`;
  renderChips();
  settings = await getSettings();
  els.pattern.value = settings.filenamePattern;
  render();
  bindEvents();
  await renderShortcut();
}

void init();
