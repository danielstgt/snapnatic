// Snapnatic – file name helpers.
// Pure functions, no browser APIs. Shared by the service worker, the options
// page and the test script.

export const DEFAULT_PATTERN = '{slug}_{timestamp}';

export const PLACEHOLDERS = ['slug', 'host', 'path', 'title', 'date', 'time', 'timestamp'];

const MAX_SLUG_LENGTH = 80;
const MAX_FILENAME_LENGTH = 180;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

const TRANSLITERATIONS = {
  '\u00e4': 'ae', '\u00f6': 'oe', '\u00fc': 'ue', '\u00df': 'ss',
  '\u00e6': 'ae', '\u00f8': 'oe', '\u00e5': 'aa', '\u0153': 'oe',
  '\u0111': 'd', '\u0142': 'l', '\u00fe': 'th', '\u00f0': 'd', '\u0131': 'i',
};

/** Turns arbitrary text into a safe, lowercase, ASCII-only slug. */
export function slugify(input, maxLength = MAX_SLUG_LENGTH) {
  let s = String(input ?? '').toLowerCase();
  s = s.replace(/[\u00e4\u00f6\u00fc\u00df\u00e6\u00f8\u00e5\u0153\u0111\u0142\u00fe\u00f0\u0131]/g, (ch) => TRANSLITERATIONS[ch] ?? ch);
  s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (s.length > maxLength) {
    s = s.slice(0, maxLength).replace(/-+$/g, '');
  }
  return s;
}

/** Removes everything that is not allowed in a file name on Windows, macOS or Linux. */
export function sanitizeFilename(name, maxLength = MAX_FILENAME_LENGTH) {
  let s = String(name ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/g, '');
  if (WINDOWS_RESERVED.test(s)) {
    s = `_${s}`;
  }
  if (s.length > maxLength) {
    s = s.slice(0, maxLength).replace(/[. -]+$/g, '');
  }
  return s;
}

/** Sanitizes a relative folder path ("a/b/c"). Rejects traversal and absolute paths. */
export function sanitizeFolder(folder) {
  return String(folder ?? '')
    .split(/[\\/]+/)
    .map((segment) => sanitizeFilename(segment, 80))
    .filter((segment) => segment && segment !== '.' && segment !== '..')
    .join('/');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Decodes one punycode label (RFC 3492). Returns the input on failure. */
function decodePunycodeLabel(label) {
  const BASE = 36, TMIN = 1, TMAX = 26, SKEW = 38, DAMP = 700, INITIAL_BIAS = 72, INITIAL_N = 128;
  const adapt = (delta, numPoints, first) => {
    delta = first ? Math.floor(delta / DAMP) : delta >> 1;
    delta += Math.floor(delta / numPoints);
    let k = 0;
    while (delta > ((BASE - TMIN) * TMAX) >> 1) {
      delta = Math.floor(delta / (BASE - TMIN));
      k += BASE;
    }
    return k + Math.floor(((BASE - TMIN + 1) * delta) / (delta + SKEW));
  };
  const digit = (cp) => (cp >= 48 && cp <= 57) ? cp - 22 : (cp >= 97 && cp <= 122) ? cp - 97 : NaN;
  try {
    const input = label.slice(4);
    const basicEnd = input.lastIndexOf('-');
    const output = basicEnd > 0 ? Array.from(input.slice(0, basicEnd), (c) => c.codePointAt(0)) : [];
    let n = INITIAL_N, bias = INITIAL_BIAS, i = 0;
    for (let index = basicEnd > 0 ? basicEnd + 1 : 0; index < input.length;) {
      const oldi = i;
      let w = 1;
      for (let k = BASE; ; k += BASE) {
        if (index >= input.length) return label;
        const d = digit(input.charCodeAt(index++));
        if (!Number.isFinite(d)) return label;
        i += d * w;
        const t = k <= bias ? TMIN : k >= bias + TMAX ? TMAX : k - bias;
        if (d < t) break;
        w *= BASE - t;
      }
      bias = adapt(i - oldi, output.length + 1, oldi === 0);
      n += Math.floor(i / (output.length + 1));
      i %= output.length + 1;
      output.splice(i++, 0, n);
    }
    return String.fromCodePoint(...output);
  } catch {
    return label;
  }
}

/** Turns "xn--mller-kva.de" back into "müller.de" so the slug reads naturally. */
export function decodeHostname(hostname) {
  return String(hostname ?? '')
    .split('.')
    .map((label) => (label.startsWith('xn--') ? decodePunycodeLabel(label) : label))
    .join('.');
}

/** Builds the placeholder values for a page. */
export function buildContext({ url = '', title = '', date = new Date() } = {}) {
  let host = '';
  let path = '';
  try {
    const parsed = new URL(url);
    host = decodeHostname(parsed.hostname).replace(/^www\./, '');
    if (!host) {
      // about:blank, file:///…, data: – use the scheme as "host" so the slug stays meaningful.
      host = parsed.protocol.replace(/:$/, '');
    }
    try {
      path = decodeURIComponent(parsed.pathname);
    } catch {
      path = parsed.pathname;
    }
  } catch {
    // Not a URL (about:blank, plain strings, …) – slugify the raw value instead.
    host = String(url);
  }

  const hostSlug = slugify(host) || 'page';
  const pathSlug = slugify(path);
  const titleSlug = slugify(title);

  const dateStr = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  const timeStr = `${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(date.getSeconds())}`;

  return {
    slug: pathSlug ? `${hostSlug}-${pathSlug}` : hostSlug,
    host: hostSlug,
    path: pathSlug || 'index',
    title: titleSlug || hostSlug,
    date: dateStr,
    time: timeStr,
    timestamp: `${dateStr}_${timeStr}`,
  };
}

/** Fills a pattern like "{slug}_{timestamp}" with context values and makes it file-safe. */
export function renderPattern(pattern, context) {
  const source = String(pattern ?? '').trim() || DEFAULT_PATTERN;
  const filled = source.replace(/\{([a-z]+)\}/gi, (match, key) => {
    const k = key.toLowerCase();
    return Object.prototype.hasOwnProperty.call(context, k) ? context[k] : '';
  });
  return sanitizeFilename(filled) || sanitizeFilename(`snapnatic_${context.timestamp}`);
}

export function extensionFor(format) {
  return format === 'jpeg' ? 'jpg' : 'png';
}

/**
 * Builds the relative path the downloads API expects: "[folder/]name[-partN].ext".
 * `part` and `partCount` are only used when a very tall page is split into several images.
 */
export function buildDownloadPath({ pattern, folder, format, context, part = 1, partCount = 1 }) {
  let name = renderPattern(pattern, context);
  if (partCount > 1) {
    name = `${name}-part${part}`;
  }
  const file = `${name}.${extensionFor(format)}`;
  const dir = sanitizeFolder(folder);
  return dir ? `${dir}/${file}` : file;
}
