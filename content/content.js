// Snapnatic – content script.
// Injected on demand (activeTab) when the toolbar icon is clicked. It prepares the
// page for a full-page capture (hides scrollbars, neutralises fixed/sticky
// elements), scrolls step by step on request and restores everything afterwards.
// No page data leaves the browser: this script only talks to the extension.

(() => {
  'use strict';

  if (window.__snapnaticInstalled) return;
  window.__snapnaticInstalled = true;

  const NS = 'snapnatic';
  const MAX_ELEMENT_WALK = 30000;
  const PRESCROLL_MAX_STEPS = 40;
  const PRESCROLL_STEP_MS = 40;
  const STYLE_ID = 'snapnatic-capture-style';
  const TOAST_ID = 'snapnatic-toast';

  const state = {
    active: false,
    container: null,          // Element that scrolls, or null when the window scrolls
    styleEl: null,
    modified: new Map(),      // Element -> original inline style attribute (string | null)
    fixedEls: [],
    fixedHidden: false,
    savedScroll: { x: 0, y: 0, elTop: 0, elLeft: 0 },
  };

  const raf = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const nextPaint = async () => { await raf(); await raf(); };

  // ---------------------------------------------------------------------------
  // Measuring
  // ---------------------------------------------------------------------------

  function documentHeight() {
    const html = document.documentElement;
    const body = document.body;
    return Math.max(html ? html.scrollHeight : 0, body ? body.scrollHeight : 0);
  }

  function viewport() {
    return { w: window.innerWidth, h: window.innerHeight };
  }

  function totalHeight() {
    return state.container ? state.container.scrollHeight : documentHeight();
  }

  function currentTop() {
    return state.container ? state.container.scrollTop : window.scrollY;
  }

  /** The area of the viewport (CSS px) that shows the scrolling content. */
  function region() {
    const vp = viewport();
    if (!state.container) {
      return { x: 0, y: 0, w: vp.w, h: vp.h };
    }
    const r = state.container.getBoundingClientRect();
    const x = Math.max(0, Math.ceil(r.left));
    const y = Math.max(0, Math.ceil(r.top));
    const right = Math.min(vp.w, Math.floor(r.right));
    const bottom = Math.min(vp.h, Math.floor(r.bottom));
    return { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) };
  }

  /**
   * Most pages scroll the window. Some apps scroll a single big element instead
   * (html/body have overflow hidden). Find that element if there is one.
   */
  function findScrollContainer() {
    const vp = viewport();
    if (documentHeight() > vp.h + 1) return null;

    let best = null;
    let bestArea = 0;
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT);
    let count = 0;
    for (let el = walker.nextNode(); el && count < MAX_ELEMENT_WALK; el = walker.nextNode(), count++) {
      if (el.clientHeight === 0 || el.scrollHeight <= el.clientHeight + 1) continue;
      const overflowY = getComputedStyle(el).overflowY;
      if (overflowY !== 'auto' && overflowY !== 'scroll' && overflowY !== 'overlay') continue;
      const r = el.getBoundingClientRect();
      const w = Math.min(r.right, vp.w) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, vp.h) - Math.max(r.top, 0);
      if (w <= 0 || h <= 0) continue;
      const area = w * h;
      if (area > bestArea) {
        best = el;
        bestArea = area;
      }
    }
    return best && bestArea >= 0.35 * vp.w * vp.h ? best : null;
  }

  // ---------------------------------------------------------------------------
  // Page preparation
  // ---------------------------------------------------------------------------

  function rememberStyle(el) {
    if (!state.modified.has(el)) {
      state.modified.set(el, el.getAttribute('style'));
    }
  }

  function setImportant(el, prop, value) {
    rememberStyle(el);
    el.style.setProperty(prop, value, 'important');
  }

  function injectStyle() {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      'html, body, * { scroll-behavior: auto !important; scrollbar-width: none !important; }',
      '::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }',
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
    state.styleEl = style;
  }

  /** Finds fixed / sticky elements and fixed backgrounds and makes them behave for stitching. */
  function neutraliseSpecialElements() {
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT);
    let count = 0;
    for (let el = walker.nextNode(); el && count < MAX_ELEMENT_WALK; el = walker.nextNode(), count++) {
      if (el.id === TOAST_ID) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none') continue;

      if (cs.position === 'fixed') {
        // Never hide the element that contains the scrolling content itself.
        if (state.container && (el === state.container || el.contains(state.container))) continue;
        if (cs.visibility !== 'hidden') state.fixedEls.push(el);
      } else if (cs.position === 'sticky') {
        // Sticky elements would repeat in every frame; pin them to their natural position.
        setImportant(el, 'position', 'relative');
        setImportant(el, 'top', 'auto');
        setImportant(el, 'bottom', 'auto');
      }

      if (cs.backgroundAttachment && cs.backgroundAttachment.includes('fixed')) {
        setImportant(el, 'background-attachment', 'scroll');
      }
    }
  }

  function hideFixedElements() {
    if (state.fixedHidden) return;
    state.fixedHidden = true;
    for (const el of state.fixedEls) {
      setImportant(el, 'visibility', 'hidden');
    }
  }

  function scrollToTop(y) {
    if (state.container) {
      state.container.scrollTo({ top: y, left: state.container.scrollLeft, behavior: 'instant' });
    } else {
      window.scrollTo({ top: y, left: window.scrollX, behavior: 'instant' });
    }
  }

  /** Scrolls through the page once so lazy-loaded images and sections get a chance to load. */
  async function prescroll() {
    const vp = region().h;
    let steps = 0;
    for (let y = vp; y < totalHeight() && steps < PRESCROLL_MAX_STEPS; y += vp, steps++) {
      scrollToTop(y);
      await raf();
      await sleep(PRESCROLL_STEP_MS);
    }
  }

  async function prepare() {
    if (state.active) throw new Error('busy');
    state.active = true;
    state.savedScroll = { x: window.scrollX, y: window.scrollY, elTop: 0, elLeft: 0 };
    state.container = findScrollContainer();
    if (state.container) {
      state.savedScroll.elTop = state.container.scrollTop;
      state.savedScroll.elLeft = state.container.scrollLeft;
    }

    injectStyle();
    neutraliseSpecialElements();
    await nextPaint();
    await prescroll();
    scrollToTop(0);
    await nextPaint();
    await sleep(150);

    return {
      url: location.href,
      title: document.title,
      totalHeight: totalHeight(),
      viewport: viewport(),
      region: region(),
      dpr: window.devicePixelRatio || 1,
      containerScroll: Boolean(state.container),
    };
  }

  async function scroll({ y, hideFixed }) {
    if (!state.active) throw new Error('not prepared');
    if (hideFixed) hideFixedElements();
    scrollToTop(Math.max(0, y));
    await nextPaint();
    return {
      scrollTop: currentTop(),
      totalHeight: totalHeight(),
      viewport: viewport(),
      region: region(),
    };
  }

  function restore() {
    if (state.styleEl) {
      state.styleEl.remove();
      state.styleEl = null;
    }
    for (const [el, original] of Array.from(state.modified.entries()).reverse()) {
      if (original === null) el.removeAttribute('style');
      else el.setAttribute('style', original);
    }
    state.modified.clear();
    state.fixedEls = [];
    state.fixedHidden = false;

    if (state.container) {
      state.container.scrollTo({ top: state.savedScroll.elTop, left: state.savedScroll.elLeft, behavior: 'instant' });
    }
    window.scrollTo({ top: state.savedScroll.y, left: state.savedScroll.x, behavior: 'instant' });
    state.container = null;
    state.active = false;
    return {};
  }

  // ---------------------------------------------------------------------------
  // Tiny in-page toast (never shown while capturing)
  // ---------------------------------------------------------------------------

  function toast({ text, kind = 'info', lang = '', dir = '' }) {
    const old = document.getElementById(TOAST_ID);
    if (old) old.remove();

    const colors = {
      info: { bg: '#fff6e5', fg: '#16130f' },
      success: { bg: '#ffd43b', fg: '#16130f' },
      error: { bg: '#ff5c5c', fg: '#16130f' },
    }[kind] || { bg: '#fff6e5', fg: '#16130f' };

    const el = document.createElement('div');
    el.id = TOAST_ID;
    el.setAttribute('role', 'status');
    // The toast speaks the extension's language, not the page's.
    if (lang) el.lang = lang;
    if (dir) el.dir = dir;
    el.textContent = text;
    Object.assign(el.style, {
      position: 'fixed',
      left: '50%',
      bottom: '28px',
      transform: 'translateX(-50%) translateY(12px)',
      zIndex: '2147483647',
      maxWidth: 'min(92vw, 640px)',
      padding: '14px 20px',
      border: '3px solid #16130f',
      borderRadius: '18px',
      boxShadow: '5px 5px 0 #16130f',
      background: colors.bg,
      color: colors.fg,
      font: '600 15px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      letterSpacing: '0',
      textAlign: 'center',
      wordBreak: 'break-word',
      opacity: '0',
      transition: 'opacity 160ms ease, transform 160ms ease',
      pointerEvents: 'none',
    });
    (document.body || document.documentElement).appendChild(el);
    requestAnimationFrame(() => {
      el.style.opacity = '1';
      el.style.transform = 'translateX(-50%) translateY(0)';
    });
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(-50%) translateY(12px)';
      setTimeout(() => el.remove(), 220);
    }, kind === 'error' ? 6000 : 3200);
    return {};
  }

  // ---------------------------------------------------------------------------
  // Messaging
  // ---------------------------------------------------------------------------

  async function handle(msg) {
    switch (msg.type) {
      case 'ping': return { installed: true };
      case 'prepare': return prepare();
      case 'scroll': return scroll(msg);
      case 'restore': return restore();
      case 'toast': return toast(msg);
      default: throw new Error(`Unknown message: ${msg.type}`);
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.ns !== NS) return false;
    handle(msg).then(
      (result) => sendResponse({ ok: true, ...result }),
      (err) => {
        try { restore(); } catch { /* ignore */ }
        sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
      },
    );
    return true;
  });
})();
