// Snapnatic – locale helpers.
// Pure functions, no browser APIs. Shared by the service worker, the options
// page and the test script.

const RTL_LANGUAGES = new Set(['ar', 'fa', 'he', 'ur']);

/** Writing direction ("ltr" or "rtl") for a BCP 47 language tag such as "ar" or "pt-BR". */
export function directionFor(langTag) {
  const language = String(langTag ?? '').toLowerCase().split(/[-_]/)[0];
  return RTL_LANGUAGES.has(language) ? 'rtl' : 'ltr';
}

/**
 * Wraps left-to-right text (a file name, a technical message) in Unicode
 * isolates so it stays intact inside a right-to-left sentence. Without them a
 * name that starts with digits, like "2026-09-02_example.png", gets reordered.
 */
export function isolateLtr(text, direction) {
  return direction === 'rtl' ? `⁦${text}⁩` : String(text);
}
