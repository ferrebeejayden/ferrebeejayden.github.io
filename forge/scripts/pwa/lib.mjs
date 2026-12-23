/**
 * Pure helpers for the PWA build (scripts/build-pwa.mjs, scripts/assemble-pages.mjs).
 * No I/O here so tests/pwaBuild.test.ts can cover them.
 */
import { createHash } from 'node:crypto';

export const THEME = { background: '#0B0C0E', theme: '#0B0C0E', accent: '#8AA9E3' };

/**
 * Installed (standalone) web apps on recent iOS report a layout viewport shorter than the screen
 * by the top safe area when the status bar is translucent, which left an empty band under the
 * tab bar. Sizing the root to the large viewport (capped, so it is a no-op wherever 100% is
 * already the full screen) fills the screen; the bottom safe area is still applied by the app.
 * Browser tabs keep the default 100% sizing.
 */
export const STANDALONE_VIEWPORT_CSS = '@media (display-mode: standalone){html,body,#root{height:min(100lvh,calc(100% + env(safe-area-inset-top)))}}';

/** '/forge/' | 'forge' | '/forge' → '/forge' ; '' | '/' → '' */
export function normalizeBase(input) {
  const s = String(input ?? '').trim();
  if (!s || s === '/') return '';
  const b = '/' + s.replace(/^\/+|\/+$/g, '');
  if (!/^\/[A-Za-z0-9._~\-/]+$/.test(b)) throw new Error(`Invalid base path: ${input}`);
  return b;
}

/** Base with trailing slash, used for scope and start_url ('/forge/' or '/'). */
export const scopeOf = (base) => (base ? base + '/' : '/');

export function webManifest(base, { buildId } = {}) {
  const scope = scopeOf(base);
  const icon = (src, size, purpose) => ({ src: `${scope}${src}`, sizes: `${size}x${size}`, type: 'image/png', purpose });
  return {
    id: scope,
    name: 'Forge — Training, Nutrition & Recovery',
    short_name: 'Forge',
    description: 'Log workouts, food, body metrics and recovery. Works offline; your data stays on your device unless you turn on sync.',
    lang: 'en',
    dir: 'ltr',
    start_url: scope,
    scope,
    display: 'standalone',
    orientation: 'portrait',
    background_color: THEME.background,
    theme_color: THEME.theme,
    categories: ['health', 'fitness', 'lifestyle', 'sports'],
    prefer_related_applications: false,
    icons: [
      icon('icons/icon-192.png', 192, 'any'),
      icon('icons/icon-512.png', 512, 'any'),
      icon('icons/maskable-192.png', 192, 'maskable'),
      icon('icons/maskable-512.png', 512, 'maskable'),
      { src: `${scope}icons/icon.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
    shortcuts: [
      { name: 'Training', short_name: 'Train', url: `${scope}training`, icons: [icon('icons/icon-192.png', 192, 'any')] },
      { name: 'Nutrition', short_name: 'Food', url: `${scope}nutrition`, icons: [icon('icons/icon-192.png', 192, 'any')] },
    ],
    ...(buildId ? { version: buildId } : {}),
  };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Query parameter the 404 page uses to hand a deep link to the app shell. */
export const ROUTE_PARAM = '__route';

/**
 * Inline script for index.html: restores a deep link handed over by 404.html before the app
 * bundle reads the URL, and captures `beforeinstallprompt` before React has mounted.
 */
export function shellBootScript(base) {
  return `(function(){try{var B=${JSON.stringify(base)};var m=/[?&]${ROUTE_PARAM}=([^&]*)/.exec(location.search);if(m){var t=decodeURIComponent(m[1]);if(t.charAt(0)==='/'&&t.charAt(1)!=='/'&&t.indexOf('\\\\')<0){history.replaceState(history.state,'',B+t);}else{history.replaceState(history.state,'',B+'/');}}}catch(e){}window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__forgeInstallPrompt=e;});})();`;
}

/** Inline script for the site-wide 404.html: send /forge/* deep links to the app, leave the rest. */
export function redirect404Script(base) {
  return `(function(){var B=${JSON.stringify(base)};var p=location.pathname;if(p===B||p.indexOf(B+'/')===0){var r=p.slice(B.length)||'/';location.replace(B+'/?${ROUTE_PARAM}='+encodeURIComponent(r+location.search+location.hash));}})();`;
}

/** Decodes what redirect404Script encodes (mirror of shellBootScript, for tests). */
export function deepLinkTarget(base, href) {
  const u = new URL(href);
  if (!(u.pathname === base || u.pathname.startsWith(base + '/'))) return null;
  const r = u.pathname.slice(base.length) || '/';
  const redirected = new URL(`${base}/?${ROUTE_PARAM}=${encodeURIComponent(r + u.search + u.hash)}`, u.origin);
  const m = new RegExp(`[?&]${ROUTE_PARAM}=([^&]*)`).exec(redirected.search);
  const t = decodeURIComponent(m[1]);
  return { redirect: redirected.pathname + redirected.search, restored: t.startsWith('/') && !t.startsWith('//') ? base + t : base + '/' };
}

/** A standalone 404 page in the portfolio's style; only /forge/* paths are redirected. */
export function notFoundPage(base) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found</title>
<script>${redirect404Script(base)}</script>
<style>
  html,body{margin:0;height:100%;background:#0d0f12;color:#e8eaf0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif}
  main{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center}
  h1{font-size:20px;font-weight:500;margin:0} p{margin:0;color:#7a8394} a{color:#4a90d9}
</style>
</head>
<body><main><h1>404 — page not found</h1><p>That page doesn’t exist.</p><p><a href="/">Go to the home page</a></p></main></body>
</html>
`;
}

/** Adds the deep-link redirect to an existing (portfolio-owned) 404.html. */
export function withRedirect404(html, base) {
  if (html.includes(`${ROUTE_PARAM}=`)) return html;
  const tag = `<script>${redirect404Script(base)}</script>`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}\n${tag}`) : tag + html;
}

/**
 * Content-Security-Policy for the app shell, as a <meta> tag (GitHub Pages can't send headers).
 * - Scripts: only the app's own files plus the inline boot script, allowed by its hash.
 *   'wasm-unsafe-eval' lets the SQLite (sql.js) and barcode decoders compile WebAssembly.
 * - Network: the app itself, Open Food Facts and USDA (barcode and food search) and, when the
 *   build is configured with one, the owner's Supabase project (sync, friends, assistant).
 * - Styles allow inline: react-native-web writes its styles into the page at runtime.
 * frame-ancestors can't be set from a meta tag; that limit is documented.
 */
export function contentSecurityPolicy(base, { supabaseUrl } = {}) {
  const boot = createHash('sha256').update(shellBootScript(base)).digest('base64');
  const connect = ["'self'", 'https://world.openfoodfacts.org', 'https://api.nal.usda.gov'];
  if (supabaseUrl) {
    try {
      const u = new URL(supabaseUrl);
      if (u.protocol === 'https:') connect.push(u.origin, `wss://${u.host}`);
      // Test builds against the local stack (supabase/local/stack.mjs) only.
      else if (u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname)) connect.push(u.origin, `ws://${u.host}`);
    } catch {
      // Not a URL: leave Supabase out; the app then reports sync as not configured.
    }
  }
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' 'sha256-${boot}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connect.join(' ')}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "media-src 'self' blob:",
    // Video players the person loads with an explicit tap (YouTube's privacy-enhanced host and Vimeo).
    "frame-src https://www.youtube-nocookie.com https://player.vimeo.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
}

/** <head> additions for the app shell. */
export function headTags(base, splash, { buildId, supabaseUrl } = {}) {
  const s = scopeOf(base);
  const lines = [
    `<meta http-equiv="Content-Security-Policy" content="${esc(contentSecurityPolicy(base, { supabaseUrl }))}">`,
    `<meta name="description" content="${esc(webManifest(base).description)}">`,
    `<meta name="theme-color" content="${THEME.theme}">`,
    `<meta name="color-scheme" content="dark">`,
    `<link rel="manifest" href="${s}manifest.webmanifest">`,
    `<link rel="icon" type="image/svg+xml" href="${s}icons/icon.svg">`,
    `<link rel="icon" type="image/png" sizes="32x32" href="${s}icons/favicon-32.png">`,
    `<link rel="icon" type="image/png" sizes="16x16" href="${s}icons/favicon-16.png">`,
    `<link rel="apple-touch-icon" sizes="180x180" href="${s}icons/apple-touch-icon.png">`,
    `<meta name="apple-mobile-web-app-capable" content="yes">`,
    `<meta name="mobile-web-app-capable" content="yes">`,
    `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`,
    `<meta name="apple-mobile-web-app-title" content="Forge">`,
    `<meta name="application-name" content="Forge">`,
    `<meta name="format-detection" content="telephone=no">`,
    ...splash.map((x) => `<link rel="apple-touch-startup-image" media="${esc(x.media)}" href="${s}${x.href}">`),
    buildId ? `<meta name="forge-build" content="${esc(buildId)}">` : null,
    `<style id="forge-shell">html,body{background:${THEME.background};color-scheme:dark}#root{background:${THEME.background}}${STANDALONE_VIEWPORT_CSS}</style>`,
    `<script>${shellBootScript(base)}</script>`,
  ];
  return lines.filter(Boolean).join('\n    ');
}

export function injectHead(html, tags) {
  let out = html.replace(/<meta name="viewport"[^>]*>/i, '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">');
  if (!/viewport-fit=cover/.test(out)) out = out.replace('</head>', '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n</head>');
  // The template's <link rel="icon" href="…/favicon.ico"> stays as a fallback for old browsers.
  return out.replace('</head>', `    ${tags}\n  </head>`);
}

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/**
 * Files the service worker precaches: the whole exported app except the worker itself,
 * build metadata, source maps, iOS launch images (Safari reads those at install time; they
 * aren't needed offline and are ~1.7 MB) and the exercise illustrations under demos/ (~1.6 MB,
 * cached one by one as they are shown; the drawings cover them offline).
 */
export function shouldPrecache(rel) {
  if (rel === 'sw.js' || rel === 'metadata.json' || rel === 'version.json' || rel === 'assetmap.json') return false;
  if (rel.endsWith('.map') || rel.endsWith('.DS_Store')) return false;
  if (rel.startsWith('splash/')) return false;
  // Exercise illustrations: cached by the service worker when first shown (sw.template.js, MEDIA).
  if (rel.startsWith('demos/')) return false;
  return true;
}

/** Builds the precache manifest [[relativeUrl, sha256Prefix, bytes]] sorted by path. */
export function precacheEntries(files) {
  return files
    .filter((f) => shouldPrecache(f.rel))
    .map((f) => [f.rel === 'index.html' ? '' : encodePath(f.rel), sha256(f.data).slice(0, 32), f.data.length])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

/** Percent-encodes what the WHATWG URL parser would (spaces etc.) but keeps [ ] ( ) as browsers send them. */
export function encodePath(rel) {
  return rel
    .split('/')
    .map((seg) => encodeURIComponent(seg).replace(/%5B/g, '[').replace(/%5D/g, ']').replace(/%40/g, '@').replace(/%2B/g, '+').replace(/%2C/g, ','))
    .join('/');
}

export function buildIdFrom({ sha, date = new Date() } = {}) {
  const stamp = date.toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '.');
  return sha ? `${stamp}-${String(sha).slice(0, 7)}` : stamp;
}
