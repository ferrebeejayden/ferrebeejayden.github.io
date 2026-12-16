/**
 * Shared helpers for the browser scripts in this folder (plain Node + Playwright, no build):
 * a static server for an exported web build, device profiles, demo-data seeding through the
 * app's own backup restore, and in-page measurements (overflow, touch targets, contrast).
 *
 * Playwright drives Chromium here. iPhone profiles are Chromium with an iPhone user agent and
 * screen size, not real Safari, so anything Safari-specific still needs a physical device.
 */
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const { makeBackup } = require('./seed.cjs');

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

/**
 * Viewports are full-screen sizes (an installed PWA has no browser chrome). `safe` is the
 * safe-area inset an installed PWA sees with viewport-fit=cover (status bar / notch / home
 * indicator), emulated through the Chrome DevTools protocol.
 */
const VIEWPORTS = {
  se: { label: 'iPhone SE', width: 375, height: 667, dpr: 2, mobile: true, ua: IPHONE_UA, safe: { top: 20, bottom: 0 } },
  iphone13: { label: 'iPhone 13/14', width: 390, height: 844, dpr: 3, mobile: true, ua: IPHONE_UA, safe: { top: 47, bottom: 34 } },
  promax: { label: 'iPhone Pro Max', width: 430, height: 932, dpr: 3, mobile: true, ua: IPHONE_UA, safe: { top: 59, bottom: 34 } },
  pixel7: { label: 'Pixel 7', width: 412, height: 915, dpr: 2.625, mobile: true, ua: ANDROID_UA, safe: { top: 0, bottom: 0 } },
  small: { label: 'Small Android', width: 360, height: 800, dpr: 3, mobile: true, ua: ANDROID_UA, safe: { top: 0, bottom: 0 } },
  desktop: { label: 'Desktop', width: 1280, height: 800, dpr: 1, mobile: false, ua: undefined, safe: { top: 0, bottom: 0 } },
  // Browser emulation of tablet sizes (not a physical iPad): portrait uses the rail, landscape the sidebar.
  tablet: { label: 'Tablet portrait (emulated)', width: 820, height: 1180, dpr: 2, mobile: true, ua: IPAD_UA, safe: { top: 24, bottom: 20 } },
  tabletLandscape: { label: 'Tablet landscape (emulated)', width: 1180, height: 820, dpr: 2, mobile: true, ua: IPAD_UA, safe: { top: 24, bottom: 20 } },
  wide: { label: 'Wide desktop', width: 1600, height: 960, dpr: 1, mobile: false, ua: undefined, safe: { top: 0, bottom: 0 } },
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain',
};

/**
 * Serves `dist` on `port`. Paths without a file extension fall back to index.html (SPA). When
 * `base` is not "/", requests must start with it (as on GitHub Pages under /forge/).
 * `viewportFitCover` adds viewport-fit=cover to index.html when the build doesn't have it yet.
 */
function serve(dist, { port, base = '/', viewportFitCover = true } = {}) {
  const root = path.resolve(dist);
  const prefix = base.endsWith('/') ? base : `${base}/`;
  const server = http.createServer((req, res) => {
    let url = decodeURIComponent((req.url || '/').split('?')[0]);
    if (prefix !== '/') {
      if (!url.startsWith(prefix) && url !== prefix.slice(0, -1)) {
        res.writeHead(404).end('outside base');
        return;
      }
      url = `/${url.slice(prefix.length)}`;
    }
    let file = path.join(root, url);
    if (!file.startsWith(root)) {
      res.writeHead(403).end();
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      const asDir = path.join(file, 'index.html');
      file = fs.existsSync(asDir) ? asDir : path.extname(url) ? '' : path.join(root, 'index.html');
    }
    if (!file || !fs.existsSync(file)) {
      res.writeHead(404).end('not found');
      return;
    }
    let body = fs.readFileSync(file);
    const ext = path.extname(file);
    if (ext === '.html' && viewportFitCover) {
      const html = body.toString('utf8');
      if (!/viewport-fit=cover/.test(html)) body = Buffer.from(html.replace(/(<meta name="viewport" content="[^"]*)"/, '$1, viewport-fit=cover"'));
    }
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${port}`, base: prefix, close: () => new Promise((r) => server.close(() => r())) }));
  });
}

async function newContext(browser, vpKey, { colorScheme = 'dark', reducedMotion = 'no-preference', dpr } = {}) {
  const vp = VIEWPORTS[vpKey];
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: dpr ?? vp.dpr,
    isMobile: vp.mobile,
    hasTouch: vp.mobile,
    userAgent: vp.ua,
    colorScheme,
    reducedMotion,
    locale: 'en-GB',
    timezoneId: 'Europe/London',
  });
  return ctx;
}

/** Opens a page with console/page-error capture and the device's safe-area insets applied. */
async function newPage(ctx, vpKey) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message || e).slice(0, 300)}`));
  const safe = VIEWPORTS[vpKey].safe;
  if (safe.top || safe.bottom) {
    try {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: safe.top, bottom: safe.bottom, left: 0, right: 0 } });
    } catch {
      /* older Chromium: insets stay 0 */
    }
  }
  return { page, errors };
}

/** Waits until the app has rendered something (the root has text) and settles briefly. */
async function waitForApp(page, ms = 400) {
  await page.waitForFunction(() => (document.getElementById('root')?.innerText || '').trim().length > 10, null, { timeout: 30000 });
  await page.waitForTimeout(ms);
}

async function go(page, server, route) {
  const url = `${server.origin}${server.base}${route.replace(/^\//, '')}`;
  await page.goto(url, { waitUntil: 'load' });
  await waitForApp(page);
}

/**
 * Seeds demo data through Profile → Export & import → Restore a Forge backup, exactly as a
 * user restoring a backup would. Returns the backup's `meta` (ids of seeded rows).
 *
 * The app tour: a restored profile has finished setup and nothing saved for the tour (it is kept
 * per device, not in backups), so the tour never starts by itself and the next start marks it
 * done, as for anyone who used Forge before the tour. `opts.tour: 'pending'` leaves it pending
 * instead, as after a first setup: it opens on the next visit to Home.
 */
async function seed(page, server, opts = {}) {
  // opts.empty: a fresh profile (onboarded, nothing logged) for empty states.
  // opts.extend(backup): adds or changes rows before the restore (screenshot scripts).
  const backup = makeBackup(opts);
  if (opts.extend) opts.extend(backup);
  await go(page, server, 'settings/data');
  const chooser = page.waitForEvent('filechooser', { timeout: 15000 });
  await page.getByText('Restore a Forge backup', { exact: true }).click();
  const fc = await chooser;
  await fc.setFiles({ name: 'forge-demo-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole('button', { name: 'Restore', exact: true }).click({ timeout: 15000 });
  await page.getByText(/Restored [\d,]+ items/).waitFor({ timeout: 30000 });
  // Let the debounced IndexedDB flush run before the next full page load.
  await page.waitForTimeout(1800);
  if (opts.tour === 'pending') {
    // Profile › Help & about › "Show the app tour" saves it as pending at the first step.
    await go(page, server, 'profile');
    await page.getByRole('button', { name: /^Show the app tour/ }).first().click();
    await page.getByRole('dialog', { name: /Home/ }).waitFor({ timeout: 15000 });
    await page.waitForTimeout(1800);
  } else {
    // Start once so the tour is marked done before the caller's first page load.
    await go(page, server, '');
  }
  return backup.meta;
}

/** Closes the app tour if it is open (or opens within `ms`), with its Skip button. */
async function skipTour(page, ms = 4000) {
  const skip = page.getByRole('button', { name: 'Skip the tour', exact: true });
  const shown = await skip.waitFor({ state: 'visible', timeout: ms }).then(
    () => true,
    () => false,
  );
  if (shown) {
    await skip.click();
    await skip.waitFor({ state: 'hidden', timeout: 5000 });
  }
  return shown;
}

/**
 * In-page audit. Returns horizontal overflow, interactive elements smaller than 44×44 CSS px,
 * text below WCAG AA contrast, visible text clipped with an ellipsis, controls inside the
 * safe-area bands (`safeTop` / `safeBottom` px), inputs that zoom on iOS or lack a numeric
 * keyboard, and toasts covering controls. `contrastOnly` skips everything but contrast and
 * truncation (for screens further down a scroll view).
 */
function measureInPage(opts) {
  const { safeTop = 0, safeBottom = 0, contrastOnly = false } = opts || {};
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const out = {
    innerWidth: vw,
    scrollWidth: document.documentElement.scrollWidth,
    docOverflow: document.documentElement.scrollWidth > vw,
    offscreen: [],
    small: [],
    contrast: [],
    truncated: [],
    ariaState: [],
    unsafe: [],
    inputs: [],
    toastOverlap: [],
  };
  const label = (el) => (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 60);
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.display === 'none') return false;
    if (el.closest('[aria-hidden="true"]')) return false;
    return true;
  };
  const inHScroll = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const st = getComputedStyle(p);
      if ((st.overflowX === 'auto' || st.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 1) return true;
    }
    return false;
  };
  // Elements poking out of the right edge (clipped or causing sideways scroll).
  for (const el of contrastOnly ? [] : document.querySelectorAll('#root *, body > div *')) {
    if (el.children.length > 0 && !el.innerText) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > vh * 6) continue;
    if (r.right > vw + 1 || r.left < -1) {
      if (inHScroll(el) || !visible(el)) continue;
      const st = getComputedStyle(el);
      if (st.position === 'fixed' && r.left >= vw) continue;
      out.offscreen.push({ text: label(el), right: Math.round(r.right), left: Math.round(r.left) });
    }
  }
  out.offscreen = out.offscreen.slice(0, 20);
  const sel = '[role=button],[role=tab],[role=link],[role=checkbox],[role=radio],[role=switch],[role=menuitem],a[href],button,input:not([type=hidden]),textarea,select';
  const seen = new Set();
  const inScrolled = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const st = getComputedStyle(p);
      if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && p.scrollHeight > p.clientHeight + 1) return p;
    }
    return null;
  };
  const toast = [...document.querySelectorAll('[role="alert"][aria-live="polite"]')].find(visible);
  const toastRect = toast ? toast.getBoundingClientRect() : null;
  for (const el of contrastOnly ? [] : document.querySelectorAll(sel)) {
    if (!visible(el)) continue;
    const rr = el.getBoundingClientRect();
    // Safe areas: nothing tappable under the status bar / notch (unless scrolled there), and no
    // fixed control (outside a scroll view) in the home-indicator band.
    if (rr.bottom > 0 && rr.top < vh && rr.width >= 8 && rr.height >= 8) {
      const sc = inScrolled(el);
      if (safeTop && rr.top < safeTop - 1 && !(sc && sc.scrollTop > 0)) out.unsafe.push({ text: label(el), edge: 'top', top: Math.round(rr.top), bottom: Math.round(rr.bottom) });
      if (safeBottom && rr.bottom > vh - safeBottom + 1 && !sc) out.unsafe.push({ text: label(el), edge: 'bottom', top: Math.round(rr.top), bottom: Math.round(rr.bottom) });
    }
    // A toast on top of a control hides it (and steals the tap) for several seconds.
    if (toastRect && !toast.contains(el)) {
      const ix = Math.min(rr.right, toastRect.right) - Math.max(rr.left, toastRect.left);
      const iy = Math.min(rr.bottom, toastRect.bottom) - Math.max(rr.top, toastRect.top);
      if (ix > 8 && iy > 8) out.toastOverlap.push(`"${label(el)}" under toast "${toast.innerText.replace(/\s+/g, ' ').slice(0, 40)}"`);
    }
    // Keyboards: iOS zooms into inputs under 16 px; numbers need a numeric keypad.
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      const fs = parseFloat(getComputedStyle(el).fontSize);
      const name = label(el);
      if (fs < 16 - 0.01) out.inputs.push(`"${name}" font ${fs}px (iOS zooms the page on focus)`);
      const numeric =
        /\b(weight|reps?|kg|lb|calories|kcal|protein|carbs|fat|fiber|sugar|sodium|grams?|amount|dose|serving size|size|ml|oz|steps|minutes|duration|distance|price|cost|budget|servings|body fat|height|waist|cm)\b/i.test(
          name,
        );
      const mode = el.getAttribute('inputmode');
      // Machine settings ("Seat height", "Cable height") are free text on purpose: "pin 7", "B", "2nd hole".
      if (numeric && el.type !== 'number' && !(mode === 'decimal' || mode === 'numeric') && !/name|note|search|description|brand|seat height|cable height/i.test(name))
        out.inputs.push(`"${name}" looks numeric but has inputmode=${mode || 'none'}`);
    }
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
    let target = el;
    // RN-web Switch: the native checkbox is an invisible overlay; measure the switch itself.
    if (el.tagName === 'INPUT' && el.type === 'checkbox' && el.parentElement) target = el.parentElement;
    const r = target.getBoundingClientRect();
    const key = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (r.width < 44 - 0.5 || r.height < 44 - 0.5) out.small.push({ text: label(el), role: el.getAttribute('role') || el.tagName.toLowerCase(), w: Math.round(r.width), h: Math.round(r.height) });
  }
  // Contrast of visible text against the composited background.
  const parse = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c);
    if (!m) return null;
    const p = m[1]
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const lum = ([r, g, b]) => {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const blend = (top, bottom) => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1);
  const bgOf = (el) => {
    const layers = [];
    for (let p = el; p; p = p.parentElement) {
      const c = parse(getComputedStyle(p).backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 1) break;
      }
    }
    let bg = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) bg = blend(layers[i], bg);
    return bg;
  };
  const opacityOf = (el) => {
    let o = 1;
    for (let p = el; p; p = p.parentElement) o *= Number(getComputedStyle(p).opacity || 1);
    return o;
  };
  const combos = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.nodeValue.trim();
    if (!text || text.length < 1) continue;
    const el = n.parentElement;
    if (!el || !visible(el) || el.closest('svg') || el.closest('[role=progressbar]')) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh) continue; // what is on screen now
    if (opacityOf(el) < 0.99) continue; // disabled states are exempt (WCAG 1.4.3)
    if (el.closest('input,textarea') && el.closest('input,textarea').value === '') continue;
    const st = getComputedStyle(el);
    const fg = parse(st.color);
    if (!fg) continue;
    const bg = bgOf(el);
    const fgc = fg[3] < 1 ? blend(fg, bg) : fg;
    const L1 = lum(fgc);
    const L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(st.fontSize);
    const bold = Number(st.fontWeight) >= 600;
    const large = size >= 24 || (bold && size >= 18.66);
    // Icon fonts are graphics: WCAG 1.4.11 asks 3:1 for meaningful non-text UI.
    const icon = /ionicons|material|fontawesome/i.test(st.fontFamily);
    const need = large || icon ? 3 : 4.5;
    if (ratio + 0.005 < need) {
      const k = `${st.color}|${bg.join(',')}|${size}`;
      if (!combos.has(k))
        combos.set(k, {
          text: icon ? `[icon] ${label(el.parentElement || el)}` : text.slice(0, 40),
          ratio: Math.round(ratio * 100) / 100,
          need,
          fg: st.color,
          bg: `rgb(${bg.slice(0, 3).map(Math.round).join(',')})`,
          size,
        });
    }
  }
  out.contrast = [...combos.values()];
  for (const el of document.querySelectorAll('#root div[dir="auto"], #root span, [aria-modal="true"] div[dir="auto"], [aria-modal="true"] span')) {
    const st = getComputedStyle(el);
    // One line: ellipsis + nowrap. Several lines (numberOfLines > 1): -webkit-line-clamp.
    const clamp = st.webkitLineClamp && st.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 1;
    if (((st.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) || clamp) && visible(el)) {
      const r = el.getBoundingClientRect();
      if (r.bottom >= 0 && r.top <= vh) out.truncated.push(el.innerText.replace(/\s+/g, ' ').slice(0, 60));
    }
  }
  out.truncated = [...new Set(out.truncated)].slice(0, 15);
  // Selectable controls must expose their state, or screen readers can't tell what is on.
  const STATE = { tab: 'aria-selected', switch: 'aria-checked', radio: 'aria-checked', checkbox: 'aria-checked' };
  for (const el of contrastOnly
    ? []
    : document.querySelectorAll(
        '#root [role="tab"], #root [role="switch"], #root [role="radio"], #root [role="checkbox"], [role="dialog"] [role="tab"], [role="dialog"] [role="switch"], [role="dialog"] [role="radio"], [role="dialog"] [role="checkbox"]',
      )) {
    const role = el.getAttribute('role');
    if (!el.hasAttribute(STATE[role]) && visible(el)) out.ariaState.push(`${role} "${label(el)}" has no ${STATE[role]}`);
  }
  out.ariaState = [...new Set(out.ariaState)];
  out.inputs = [...new Set(out.inputs)];
  out.toastOverlap = [...new Set(out.toastOverlap)];
  const u = new Map(out.unsafe.map((x) => [`${x.text}|${x.edge}`, x]));
  out.unsafe = [...u.values()].slice(0, 20);
  return out;
}

async function measure(page, opts) {
  return page.evaluate(measureInPage, opts || {});
}

/** Height of the tallest scroll container (for a full-length screenshot). */
async function contentHeight(page) {
  return page.evaluate(() => {
    let h = window.innerHeight;
    for (const el of document.querySelectorAll('#root *')) {
      const st = getComputedStyle(el);
      if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight > el.clientHeight) h = Math.max(h, el.scrollHeight - el.clientHeight + window.innerHeight);
    }
    return Math.min(h, 7000);
  });
}

module.exports = { VIEWPORTS, serve, newContext, newPage, waitForApp, go, seed, skipTour, measure, measureInPage, contentHeight, makeBackup };
