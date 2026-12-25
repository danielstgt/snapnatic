// Snapnatic – settings with defaults and validation.

import { DEFAULT_PATTERN } from './filename.js';

export const SAVE_MODES = ['default', 'folder', 'ask'];
export const FORMATS = ['png', 'jpeg'];

export const DEFAULTS = Object.freeze({
  saveMode: 'default',        // 'default' | 'folder' | 'ask'
  folder: 'Snapnatic',        // subfolder inside the browser's download directory (saveMode === 'folder')
  format: 'png',              // 'png' | 'jpeg'
  jpegQuality: 92,            // 50 … 100
  filenamePattern: DEFAULT_PATTERN,
});

export function normalizeSettings(raw) {
  const s = { ...DEFAULTS, ...(raw || {}) };
  if (!SAVE_MODES.includes(s.saveMode)) s.saveMode = DEFAULTS.saveMode;
  if (!FORMATS.includes(s.format)) s.format = DEFAULTS.format;
  s.folder = typeof s.folder === 'string' ? s.folder.slice(0, 200) : DEFAULTS.folder;
  s.filenamePattern = typeof s.filenamePattern === 'string' && s.filenamePattern.trim()
    ? s.filenamePattern.slice(0, 200)
    : DEFAULTS.filenamePattern;
  const q = Number(s.jpegQuality);
  s.jpegQuality = Number.isFinite(q) ? Math.min(100, Math.max(50, Math.round(q))) : DEFAULTS.jpegQuality;
  return s;
}

export async function getSettings() {
  const stored = await chrome.storage.sync.get(null);
  return normalizeSettings(stored);
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = normalizeSettings({ ...current, ...patch });
  await chrome.storage.sync.set(next);
  return next;
}

export async function resetSettings() {
  await chrome.storage.sync.clear();
  await chrome.storage.sync.set({ ...DEFAULTS });
  return { ...DEFAULTS };
}
