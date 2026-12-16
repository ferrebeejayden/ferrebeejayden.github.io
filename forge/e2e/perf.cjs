#!/usr/bin/env node
/**
 * Forge performance measurements: bundle sizes, startup, screen transitions, charts, large
 * history, exercise search, memory and offline storage, for one or more web builds side by side.
 *
 *   node e2e/perf.cjs data    --work <dir>                     # perf-large.json (3 years) + perf-small.json
 *   node e2e/perf.cjs bundle  --build before=<dist>@/ --build after=<dist>@/forge [--out file.json]
 *   node e2e/perf.cjs browser --build before=<dist>@/ --build after=<dist>@/forge --work <dir> \
 *        [--runs 5] [--cpu 4] [--only startup,ui] [--scenarios warm-large,…] [--port 8460] [--out file.json]
 *   node e2e/perf.cjs report  --in browser.json --in bundle.json [--bench before=db-before.json …]
 *   node e2e/perf.cjs report  --in docs/qa/perf-results.json        # tables for the committed results
 *
 * `report` prints Markdown tables ("median [min–max]", Δ = last column vs first) from the JSON
 * that `bundle`/`browser` write with --out and from tests/perfBench.gen.test.ts output.
 *
 * `--build name=<dist folder>@<base path>`: an exported web build (expo export or
 * scripts/build-pwa.mjs) and the path it is served under ("/" or "/forge"). Each build gets its
 * own local server that behaves like GitHub Pages where it matters for timing: gzip,
 * Cache-Control: max-age=600 and ETag revalidation (plus an index.html fallback for app routes).
 *
 * Data: one Forge backup (e2e/seed.cjs, 156 weeks: ~620 workouts / 9k sets, ~3.9k food
 * entries, daily weigh-ins, sleep, steps, water) restored through each build's own
 * Profile → Export & import screen into a browser profile, so every build reads the same rows.
 *
 * Browser: Chromium (Playwright) with Pixel 7 phone emulation (412×915, DPR 2.625, touch,
 * Android Chrome user agent) and CDP CPU throttling (default 4×, roughly a mid-range phone).
 * Runs are interleaved (A, B, A, B…) and every run starts a fresh browser from a copy of the
 * prepared profile. Medians, min and max are reported. These are emulation numbers on a shared
 * machine, not measurements on a physical phone.
 *
 * Startup scenarios (`startup`):
 *   cold   — HTTP cache empty, no service worker yet (first visit / after clearing the cache),
 *            local network (no network throttling: isolates parse/compile/execute);
 *   cold4g — the same with network emulation (150 ms RTT, 1.6 Mbps down: "slow 4G");
 *   warm   — repeat visit: HTTP cache primed and, for PWA builds, the service worker installed.
 * Each with the small (1 week) and the large (3 years) dataset. Recorded per run: FCP, time
 * until Home has rendered, time until a tap on the Training tab issued right then has rendered
 * Training, long tasks (count, total, blocking time beyond 50 ms) and JS bytes fetched.
 *
 * UI scenarios (`ui`, large dataset, warm profile): tab switches, History (open, scroll to the
 * end, open a workout), exercise search per keystroke, opening an exercise, Progress at 12W/1Y
 * (and All where the build has it), the weight chart, JS heap after load and after the tour,
 * and storage (navigator.storage.estimate, IndexedDB and Cache Storage byte counts).
 */
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const { makeBackup, EX } = require('./seed.cjs');
const { VIEWPORTS } = require('./lib.cjs');

// ───────────────────────── CLI ─────────────────────────

const argv = process.argv.slice(2);
const command = argv[0];
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i > 0 ? argv[i + 1] : def;
};
const opts = (name) => argv.flatMap((a, i) => (a === `--${name}` ? [argv[i + 1]] : []));
const builds = opts('build').map((spec, i) => {
  const m = /^([^=]+)=(.+?)(?:@(\/[^@]*))?$/.exec(spec);
  if (!m) throw new Error(`bad --build ${spec} (expected name=<dist>@<base>)`);
  const base = (m[3] || '/').replace(/\/+$/, '') + '/';
  return { name: m[1], dist: path.resolve(m[2]), base, port: Number(opt('port', 8460)) + i };
});
const WORK = path.resolve(opt('work', path.join(os.tmpdir(), 'forge-perf')));
const RUNS = Number(opt('runs', 5));
const CPU = Number(opt('cpu', 4));
const ONLY = new Set((opt('only', 'startup,ui') || '').split(','));
const VP = VIEWPORTS[opt('device', 'pixel7')];
const log = (...a) => console.error(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

// ───────────────────────── stats ─────────────────────────

function summary(xs) {
  const v = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const q = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  const r = (x) => Math.round(x * 10) / 10;
  return { n: v.length, median: r(v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2), min: r(v[0]), max: r(v[v.length - 1]), p25: r(q(0.25)), p75: r(q(0.75)) };
}

/** [{a: 1, b: {c: 2}}, …] → {a: summary, b: {c: summary}} */
function summarize(runs) {
  const first = runs.find((r) => r && typeof r === 'object');
  if (!first) return null;
  const out = {};
  for (const k of Object.keys(first)) {
    const vals = runs.map((r) => (r ? r[k] : undefined));
    if (vals.every((v) => v == null || typeof v === 'number')) out[k] = summary(vals);
    else if (vals.some((v) => v && typeof v === 'object' && !Array.isArray(v))) out[k] = summarize(vals);
  }
  return out;
}

// ───────────────────────── server ─────────────────────────

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.ttf', '.txt', '.wasm', '.ico']);

/** GitHub-Pages-like static server: gzip, max-age=600, ETag/304; app routes fall back to index.html. */
function serveBuild(b) {
  const root = b.dist;
  const cache = new Map();
  const stats = { requests: 0, bytes: 0 };
  const server = http.createServer((req, res) => {
    stats.requests++;
    let url = decodeURIComponent((req.url || '/').split('?')[0]);
    if (b.base !== '/') {
      if (url === b.base.slice(0, -1)) {
        res.writeHead(301, { Location: b.base }).end();
        return;
      }
      if (!url.startsWith(b.base)) {
        res.writeHead(404).end('outside base');
        return;
      }
      url = '/' + url.slice(b.base.length);
    }
    let file = path.join(root, url);
    if (!file.startsWith(root)) return res.writeHead(403).end();
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      const asDir = path.join(file, 'index.html');
      file = fs.existsSync(asDir) ? asDir : path.extname(url) ? '' : path.join(root, 'index.html');
    }
    if (!file || !fs.existsSync(file)) return res.writeHead(404).end('not found');
    let entry = cache.get(file);
    if (!entry) {
      const body = fs.readFileSync(file);
      const ext = path.extname(file);
      entry = { body, gz: COMPRESSIBLE.has(ext) ? zlib.gzipSync(body, { level: 9 }) : null, type: MIME[ext] || 'application/octet-stream', etag: `"${crypto.createHash('sha1').update(body).digest('hex').slice(0, 16)}"` };
      cache.set(file, entry);
    }
    const headers = { 'Content-Type': entry.type, 'Cache-Control': 'max-age=600', ETag: entry.etag, Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === entry.etag) return res.writeHead(304, headers).end();
    const gz = entry.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const body = gz ? entry.gz : entry.body;
    if (gz) headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = body.length;
    stats.bytes += body.length;
    res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : body);
  });
  return new Promise((resolve) =>
    server.listen(b.port, '127.0.0.1', () =>
      resolve({ origin: `http://127.0.0.1:${b.port}`, url: `http://127.0.0.1:${b.port}${b.base}`, stats, close: () => new Promise((r) => (server.closeAllConnections?.(), server.close(() => r()))) }),
    ),
  );
}

// ───────────────────────── data ─────────────────────────

/** seed.cjs drifts weight down linearly (fine for weeks, not years): replace with a cut/bulk cycle around 82 kg. */
function realisticWeights(b) {
  for (const m of b.tables.body_measurements || []) {
    if (m.kind !== 'weight') continue;
    const day = Math.round(Date.parse(`${m.date}T12:00:00Z`) / 86400000);
    const noise = (((day * 2654435761) >>> 0) % 1000) / 1000 - 0.5;
    m.value = Math.round((82 + 4 * Math.sin(day / 120) + noise * 0.8) * 10) / 10;
  }
  return b;
}

/**
 * seed.cjs adds a weight increment most sessions (fine for weeks, not for 3 years of 520 kg
 * pulldowns): compress each lift's gain so the heaviest working weight ends ~50% above the start.
 */
function realisticLoads(b) {
  const byId = new Map(Object.values(EX).map((e) => [e.id, e]));
  const max = new Map();
  for (const x of b.tables.sets || []) max.set(x.exercise_id, Math.max(max.get(x.exercise_id) ?? 0, x.weight_kg ?? 0));
  const fix = (id, w) => {
    const e = byId.get(id);
    if (!e || w == null || !(max.get(id) > e.start)) return w;
    const k = (0.5 * e.start) / (max.get(id) - e.start);
    const v = w <= e.start ? w : e.start + (w - e.start) * k;
    return Math.round(v / e.inc) * e.inc;
  };
  for (const x of b.tables.sets || []) x.weight_kg = fix(x.exercise_id, x.weight_kg);
  for (const p of b.tables.personal_records || []) if (p.kind === 'weight') p.value = p.weight_kg = fix(p.exercise_id, p.weight_kg);
  return b;
}

function writeData() {
  fs.mkdirSync(WORK, { recursive: true });
  const large = realisticLoads(realisticWeights(makeBackup({ weeks: 156, seed: 7 })));
  const small = makeBackup({ weeks: 1, seed: 7 });
  fs.writeFileSync(path.join(WORK, 'perf-large.json'), JSON.stringify(large));
  fs.writeFileSync(path.join(WORK, 'perf-small.json'), JSON.stringify(small));
  const rows = (b) => Object.fromEntries(Object.entries(b.tables).map(([k, v]) => [k, v.length]));
  const info = { generatedAt: new Date().toISOString(), large: { weeks: 156, rows: rows(large), bytes: fs.statSync(path.join(WORK, 'perf-large.json')).size }, small: { weeks: 1, rows: rows(small) } };
  fs.writeFileSync(path.join(WORK, 'data.json'), JSON.stringify(info, null, 2));
  return info;
}

// ───────────────────────── bundle ─────────────────────────

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}

function bundleStats(b) {
  const files = walk(b.dist);
  const gz = (f) => zlib.gzipSync(fs.readFileSync(f), { level: 9 }).length;
  const html = fs.readFileSync(path.join(b.dist, 'index.html'), 'utf8');
  const initialNames = [...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map((m) => path.basename(m[1]));
  const js = files.filter((f) => f.endsWith('.js') && f.includes(`${path.sep}_expo${path.sep}`));
  const initial = js.filter((f) => initialNames.includes(path.basename(f)));
  const lazy = js.filter((f) => !initialNames.includes(path.basename(f)));
  const sum = (fs_, fn) => fs_.reduce((a, f) => a + fn(f), 0);
  const size = (f) => fs.statSync(f).size;
  const list = (xs) => xs.map((f) => ({ file: path.relative(b.dist, f), raw: size(f), gzip: gz(f) })).sort((a, c) => c.raw - a.raw);
  return {
    totalFiles: files.length,
    totalBytes: sum(files, size),
    jsChunks: js.length,
    initialScripts: list(initial),
    initialJs: { raw: sum(initial, size), gzip: sum(initial, gz) },
    lazyChunks: lazy.length,
    lazyJs: { raw: sum(lazy, size), gzip: sum(lazy, gz) },
    largestLazy: list(lazy).slice(0, 8),
    allJs: { raw: sum(js, size), gzip: sum(js, gz) },
    serviceWorker: fs.existsSync(path.join(b.dist, 'sw.js')),
  };
}

// ───────────────────────── browser helpers ─────────────────────────

/** In-page instrumentation, installed before any app script runs. */
const INSTRUMENT = () => {
  const P = (window.__perf = { lt: [], pd: [], pu: [], kd: [], mut: 0, mutN: 0 });
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) P.lt.push([e.startTime, e.duration]);
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  addEventListener('pointerdown', () => P.pd.push(performance.now()), true);
  addEventListener('pointerup', () => P.pu.push(performance.now()), true);
  addEventListener('keydown', () => P.kd.push(performance.now()), true);
  // Input delay per key: keydown → the next frame (what a person typing feels).
  P.kf = [];
  addEventListener(
    'keydown',
    () => {
      const t = performance.now();
      requestAnimationFrame(() => P.kf.push(performance.now() - t));
    },
    true,
  );
  const watch = () =>
    new MutationObserver(() => {
      P.mut = performance.now();
      P.mutN++;
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  if (document.documentElement) watch();
  else addEventListener('DOMContentLoaded', watch);
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    // Rendered (may be below the fold) and not hidden; markers are unique to their screen.
    if (r.width < 1 || r.height < 1 || r.right <= 0 || r.left >= innerWidth) return false;
    for (let p = el; p; p = p.parentElement) {
      const st = getComputedStyle(p);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
      if (p.getAttribute && p.getAttribute('aria-hidden') === 'true') return false;
    }
    return true;
  };
  /** A marker: {sel} (CSS selector, any visible match) or {text} (visible element whose own text is exactly / starts with it). */
  P.found = (m) => {
    if (m.sel) return [...document.querySelectorAll(m.sel)].some(visible);
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const v = n.nodeValue.trim();
      if ((m.prefix ? v.startsWith(m.text) : v === m.text) && visible(n.parentElement)) return true;
    }
    return false;
  };
  /** Resolves with performance.now() at the first animation frame where the marker is visible (-1 on timeout). */
  P.until = (m, timeout = 60000) =>
    new Promise((resolve) => {
      const t0 = performance.now();
      const tick = () => {
        let ok = false;
        try {
          ok = P.found(m);
        } catch {}
        if (ok) return resolve(performance.now());
        if (performance.now() - t0 > timeout) return resolve(-1);
        requestAnimationFrame(tick);
      };
      tick();
    });
};

const MARK = {
  // "Edit Home" closes every Home from 1.3 on (1.6's "Quick log" button is new), so it marks a fully rendered Home in both builds.
  home: { text: 'Edit Home' },
  training: { sel: '[aria-label="Workout history"]' },
  nutritionTab: { sel: '[aria-label="Nutrition insights"]' },
  // "Health connections" up to 1.5.1, "Health connections and imports" from 1.6.
  healthTab: { sel: '[aria-label^="Health connections"]' },
  profileTab: { sel: '[aria-label="Edit profile picture"]' },
  history: { sel: 'input[placeholder="Search workouts or exercises"]' },
  historyDetail: { text: 'Repeat this workout' },
  exercises: { sel: '[aria-label="Search exercises"]' },
  exerciseDetail: { text: 'Coaching cues' },
  progress: { text: '12W' },
  weight: { sel: '[aria-label="Log weight"]' },
};

async function launch(profileDir, { sw = true } = {}) {
  const { chromium } = require('playwright');
  const ctx = await chromium.launchPersistentContext(profileDir, {
    viewport: { width: VP.width, height: VP.height },
    deviceScaleFactor: VP.dpr,
    isMobile: VP.mobile,
    hasTouch: VP.mobile,
    userAgent: VP.ua,
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    colorScheme: 'dark',
    serviceWorkers: sw ? 'allow' : 'block',
  });
  await ctx.addInitScript(INSTRUMENT);
  const page = ctx.pages()[0] || (await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 200)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp, errors };
}

async function throttle(cdp, { cpu = CPU, net = null } = {}) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await cdp.send('Network.enable');
  if (net) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: net.latency, downloadThroughput: net.down, uploadThroughput: net.up });
}

const SLOW_4G = { latency: 150, down: (1.6 * 1024 * 1024) / 8, up: (750 * 1024) / 8 };

/**
 * JS heap after a forced GC (CDP Performance.getMetrics), plus ArrayBuffer backing stores from
 * Runtime.getHeapUsage — that is where sql.js keeps the whole SQLite file (WebAssembly memory),
 * which the JS heap figure alone does not include.
 */
async function heap(cdp) {
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
  await cdp.send('Performance.enable').catch(() => {});
  const { metrics } = await cdp.send('Performance.getMetrics');
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
  const u = await cdp.send('Runtime.getHeapUsage').catch(() => ({}));
  const mb = (v) => (v == null ? null : Math.round((v / 1048576) * 10) / 10);
  return { jsHeapUsedMB: mb(m.JSHeapUsedSize), jsHeapTotalMB: mb(m.JSHeapTotalSize), backingStoreMB: mb(u.backingStorageSize), domNodes: m.Nodes, listeners: m.JSEventListeners };
}

/** Restores a backup through the build's own Export & import screen (like a user would). */
async function restoreBackup(page, url, file) {
  await page.goto(`${url}settings/data`, { waitUntil: 'load' });
  await page.getByText('Restore a Forge backup', { exact: true }).waitFor({ timeout: 60000 });
  const chooser = page.waitForEvent('filechooser', { timeout: 30000 });
  await page.getByText('Restore a Forge backup', { exact: true }).click();
  await (await chooser).setFiles(file);
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Restore', exact: true }).click({ timeout: 30000 });
  // "Restored 28,419 items" (1.6 groups the digits).
  await page
    .getByText(/Restored [\d,]+ items?/)
    .first()
    .waitFor({ timeout: 300000 });
  const ms = Date.now() - t0;
  await page.waitForTimeout(2500); // let the debounced IndexedDB save finish
  return ms;
}

function cp(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
}

/** Seeded profile per build × dataset (no service worker, HTTP cache dropped), and a warm copy. */
async function prepareProfiles(b, server, dataset) {
  // IndexedDB is per origin, so a profile only fits the port it was seeded on.
  const dir = path.join(WORK, 'profiles', `${b.name}-${b.port}`);
  const seeded = path.join(dir, `${dataset}-seeded`);
  const warm = path.join(dir, `${dataset}-warm`);
  if (!fs.existsSync(path.join(seeded, '.ok'))) {
    log(`seeding ${b.name}/${dataset}`);
    fs.rmSync(seeded, { recursive: true, force: true });
    const s = await launch(seeded, { sw: false });
    const ms = await restoreBackup(s.page, server.url, path.join(WORK, `perf-${dataset}.json`));
    await s.page.goto(server.url, { waitUntil: 'load' });
    await s.page
      .getByText(MARK.home.text, { exact: true })
      .first()
      .waitFor({ timeout: 120000 })
      .catch(async (e) => {
        await s.page.screenshot({ path: path.join(WORK, `seed-fail-${b.name}-${dataset}.png`) }).catch(() => {});
        throw e;
      });
    await s.page.waitForTimeout(2000);
    await s.ctx.close();
    for (const c of ['Cache', 'Code Cache', 'GPUCache', 'Service Worker']) fs.rmSync(path.join(seeded, 'Default', c), { recursive: true, force: true });
    fs.writeFileSync(path.join(seeded, '.ok'), JSON.stringify({ restoreMs: ms }));
  }
  if (!fs.existsSync(path.join(warm, '.ok'))) {
    log(`warming ${b.name}/${dataset}`);
    cp(seeded, warm);
    fs.rmSync(path.join(warm, '.ok'), { force: true });
    const s = await launch(warm, { sw: true });
    for (let i = 0; i < 3; i++) {
      await s.page.goto(server.url, { waitUntil: 'load' });
      await s.page.getByText(MARK.home.text, { exact: true }).first().waitFor({ timeout: 120000 });
      // PWA builds: wait for the service worker to finish installing (precache) and take control.
      await s.page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) return;
        const regs = await navigator.serviceWorker.getRegistrations();
        if (!regs.length) return;
        await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 30000))]);
      });
      await s.page.waitForTimeout(3000);
    }
    await s.ctx.close();
    fs.writeFileSync(path.join(warm, '.ok'), '1');
  }
  return { seeded, warm, restoreMs: JSON.parse(fs.readFileSync(path.join(seeded, '.ok'), 'utf8')).restoreMs };
}

// ───────────────────────── startup ─────────────────────────

async function startupRun(b, server, profile, scenario) {
  const dir = path.join(WORK, 'run', `${b.name}-${scenario}`);
  cp(profile, dir);
  const s = await launch(dir, { sw: true });
  try {
    await throttle(s.cdp, { net: scenario.startsWith('cold4g') ? SLOW_4G : null });
    if (scenario.startsWith('cold')) await s.cdp.send('Network.clearBrowserCache');
    await s.page.goto(server.url, { waitUntil: 'commit', timeout: 120000 });
    const home = await s.page.evaluate((m) => window.__perf.until(m, 120000), MARK.home);
    if (home < 0) throw new Error('Home never rendered');
    // Tap Training as soon as Home is there; time until Training has rendered.
    await s.page.getByRole('tab', { name: 'Training' }).click({ timeout: 60000 });
    const training = await s.page.evaluate((m) => window.__perf.until(m, 60000), MARK.training);
    const r = await s.page.evaluate(
      ({ home, training }) => {
        const P = window.__perf;
        const nav = performance.getEntriesByType('navigation')[0];
        const fcp = performance.getEntriesByName('first-contentful-paint')[0];
        const pd = P.pu.find((t) => t >= home) ?? null;
        const before = (t) => P.lt.filter(([s]) => s < t);
        const tbt = (xs) => xs.reduce((a, [, d]) => a + Math.max(0, d - 50), 0);
        const ltHome = before(home);
        const js = performance.getEntriesByType('resource').filter((e) => /\.js(\?|$)/.test(e.name) && e.startTime < home);
        return {
          ttfb: nav ? nav.responseStart : null,
          domContentLoaded: nav ? nav.domContentLoadedEventEnd : null,
          fcp: fcp ? fcp.startTime : null,
          homeVisible: home,
          tapAt: pd,
          trainingVisible: training,
          tapToTraining: pd != null && training > 0 ? training - pd : null,
          longTasksToHome: ltHome.length,
          longTaskMsToHome: Math.round(ltHome.reduce((a, [, d]) => a + d, 0)),
          tbtToHome: Math.round(tbt(ltHome)),
          maxLongTaskToHome: Math.round(Math.max(0, ...ltHome.map(([, d]) => d))),
          jsRequestsToHome: js.length,
          jsTransferKBToHome: Math.round(js.reduce((a, e) => a + (e.transferSize || 0), 0) / 1024),
          jsDecodedKBToHome: Math.round(js.reduce((a, e) => a + (e.decodedBodySize || 0), 0) / 1024),
          swControlled: !!navigator.serviceWorker?.controller,
        };
      },
      { home, training },
    );
    Object.assign(r, await heap(s.cdp));
    r.errors = s.errors.length;
    return r;
  } finally {
    await s.ctx.close();
  }
}

// ───────────────────────── UI tour ─────────────────────────

/**
 * Types `text` at about 8 keys a second, like a person, and measures input delay per key
 * (keydown → next frame), long tasks while typing and until the results settle, and how long
 * after the last key the screen stopped changing.
 */
async function typeLikeAPerson(page, box, text) {
  await box.click();
  await page.evaluate(() => {
    const P = window.__perf;
    P.kf.length = 0;
    P.mark0 = performance.now();
  });
  await page.keyboard.type(text, { delay: 120 });
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const P = window.__perf;
        const typed = performance.now();
        const check = () => {
          const now = performance.now();
          if (now - Math.max(P.mut, typed) >= 500 || now - typed > 15000) {
            const lt = P.lt.filter(([st, d]) => st + d >= P.mark0);
            const kf = [...P.kf].sort((a, b) => a - b);
            return resolve({
              keyToFrameMedianMs: Math.round(kf[Math.floor(kf.length / 2)] ?? 0),
              keyToFrameMaxMs: Math.round(kf[kf.length - 1] ?? 0),
              settledAfterLastKeyMs: Math.round(Math.max(P.mut, typed) - typed),
              longTasks: lt.length,
              longTaskMs: Math.round(lt.reduce((a, [, d]) => a + d, 0)),
            });
          }
          setTimeout(check, 50);
        };
        check();
      }),
  );
}

/** Clicks, then waits for the marker; returns times relative to the pointerdown, plus settle and long tasks. */
async function interact(page, action, marker, { settleQuiet = 400, timeout = 60000 } = {}) {
  await page.evaluate(() => {
    const P = window.__perf;
    P.mark0 = performance.now();
    P.pd.length = 0;
    P.pu.length = 0;
    P.kd.length = 0;
  });
  await action();
  const seen = marker ? await page.evaluate(({ m, timeout }) => window.__perf.until(m, timeout), { m: marker, timeout }) : null;
  if (marker && seen < 0) throw new Error(`marker not found: ${JSON.stringify(marker)}`);
  // Settled: no DOM mutation for `settleQuiet` ms.
  const settled = await page.evaluate(
    (quiet) =>
      new Promise((resolve) => {
        const P = window.__perf;
        const t0 = performance.now();
        const check = () => {
          const now = performance.now();
          if (now - Math.max(P.mut, P.mark0) >= quiet || now - t0 > 20000) return resolve(Math.max(P.mut, P.mark0));
          setTimeout(check, 50);
        };
        check();
      }),
    settleQuiet,
  );
  return page.evaluate(
    ({ seen, settled }) => {
      const P = window.__perf;
      // Taps are timed from the finger lifting (pointerup: when a press fires), keys from keydown.
      const t0 = P.pu[0] ?? P.kd[0] ?? P.mark0;
      const lt = P.lt.filter(([s, d]) => s + d >= t0 && s <= settled);
      return {
        toContent: seen == null ? null : Math.round(seen - t0),
        toSettled: Math.round(settled - t0),
        longTasks: lt.length,
        longTaskMs: Math.round(lt.reduce((a, [, d]) => a + d, 0)),
        maxLongTask: Math.round(Math.max(0, ...lt.map(([, d]) => d))),
      };
    },
    { seen, settled },
  );
}

const tab = (page, name) => () => page.getByRole('tab', { name }).click();
const button = (page, name) => () => page.getByRole('button', { name, exact: true }).first().click();
const back = (page) => () => page.goBack();

async function storage(page) {
  return page.evaluate(async () => {
    const est = navigator.storage?.estimate ? await navigator.storage.estimate() : {};
    const size = (v) => {
      if (v == null) return 0;
      if (v instanceof ArrayBuffer) return v.byteLength;
      if (ArrayBuffer.isView(v)) return v.byteLength;
      if (v instanceof Blob) return v.size;
      if (typeof v === 'string') return v.length * 2;
      if (typeof v === 'object') return Object.values(v).reduce((a, x) => a + size(x), 0);
      return 8;
    };
    const idb = {};
    for (const info of (await indexedDB.databases?.()) || []) {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open(info.name);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      for (const store of db.objectStoreNames) {
        const values = await new Promise((res) => {
          const r = db.transaction(store, 'readonly').objectStore(store).getAll();
          r.onsuccess = () => res(r.result);
          r.onerror = () => res([]);
        });
        idb[`${info.name}/${store}`] = { records: values.length, bytes: values.reduce((a, v) => a + size(v), 0) };
      }
      db.close();
    }
    let cacheBytes = 0;
    let cacheEntries = 0;
    for (const name of (await caches?.keys?.()) || []) {
      const c = await caches.open(name);
      for (const req of await c.keys()) {
        const res = await c.match(req);
        cacheBytes += (await res.blob()).size;
        cacheEntries++;
      }
    }
    let ls = 0;
    for (let i = 0; i < localStorage.length; i++) ls += (localStorage.key(i).length + (localStorage.getItem(localStorage.key(i)) || '').length) * 2;
    return {
      estimateUsageMB: est.usage != null ? Math.round((est.usage / 1048576) * 100) / 100 : null,
      usageDetails: est.usageDetails ? Object.fromEntries(Object.entries(est.usageDetails).map(([k, v]) => [k, Math.round((v / 1048576) * 100) / 100])) : null,
      indexedDbMB: Math.round((Object.values(idb).reduce((a, x) => a + x.bytes, 0) / 1048576) * 100) / 100,
      indexedDb: idb,
      cacheStorageMB: Math.round((cacheBytes / 1048576) * 100) / 100,
      cacheEntries,
      localStorageKB: Math.round(ls / 1024),
    };
  });
}

async function uiRun(b, server, profile) {
  const dir = path.join(WORK, 'run', `${b.name}-ui`);
  cp(profile, dir);
  const s = await launch(dir, { sw: true });
  const { page, cdp } = s;
  const r = {};
  try {
    await throttle(cdp);
    await page.goto(server.url, { waitUntil: 'commit' });
    await page.evaluate((m) => window.__perf.until(m, 120000), MARK.home);
    await page.waitForTimeout(1500);
    r.memoryAfterLoad = await heap(cdp);

    // Tab switches (first visit mounts the screen; second visit is a switch to a mounted tab).
    r.tabs = {};
    for (const round of ['first', 'again'])
      for (const [name, m] of [
        ['Training', MARK.training],
        ['Nutrition', MARK.nutritionTab],
        ['Health', MARK.healthTab],
        ['Profile', MARK.profileTab],
        ['Home', MARK.home],
      ])
        r.tabs[`${name}.${round}`] = await interact(page, tab(page, name), m);

    // History: open, scroll to the end, open the newest workout.
    await page.getByRole('tab', { name: 'Training' }).click();
    await page.evaluate((m) => window.__perf.until(m), MARK.training);
    r.historyOpen = await interact(page, button(page, 'Workout history'), MARK.history);
    r.historyScroll = await page.evaluate(async () => {
      const P = window.__perf;
      // Found once before timing starts and reused (looked up again only if React replaces it):
      // scanning every div with getComputedStyle at each step cost ~1 s of the measured time.
      const find = () =>
        [...document.querySelectorAll('div')]
          .filter((d) => {
            const st = getComputedStyle(d);
            return (st.overflowY === 'auto' || st.overflowY === 'scroll') && d.scrollHeight > d.clientHeight + 10 && d.getBoundingClientRect().width > 0;
          })
          .sort((a, c) => c.scrollHeight - a.scrollHeight)[0];
      let found = find();
      const scroller = () => (found && found.isConnected ? found : (found = find()));
      const t0 = performance.now();
      let last = 0;
      let stable = 0;
      let frames = 0;
      let worst = 0;
      let prev = performance.now();
      let raf = true;
      const count = () => {
        const n = performance.now();
        worst = Math.max(worst, n - prev);
        prev = n;
        frames++;
        if (raf) requestAnimationFrame(count);
      };
      requestAnimationFrame(count);
      for (let i = 0; i < 600 && stable < 10; i++) {
        const s = scroller();
        if (!s) break;
        s.scrollTop = s.scrollHeight;
        await new Promise((r) => setTimeout(r, 100));
        if (s.scrollHeight === last) stable++;
        else stable = 0;
        last = s.scrollHeight;
      }
      raf = false;
      const end = performance.now() - 10 * 100; // minus the final "no growth" wait
      const lt = P.lt.filter(([s]) => s >= t0);
      const cards = [...document.querySelectorAll('[role="button"]')].filter((e) => / sets/.test(e.textContent || '')).length;
      return {
        toEndMs: Math.round(end - t0),
        frames,
        worstFrameMs: Math.round(worst),
        longTasks: lt.length,
        longTaskMs: Math.round(lt.reduce((a, [, d]) => a + d, 0)),
        maxLongTask: Math.round(Math.max(0, ...lt.map(([, d]) => d))),
        cardsRendered: cards,
        domNodes: document.querySelectorAll('*').length,
      };
    });
    await page.evaluate(() => {
      const s = [...document.querySelectorAll('div')].find((d) => {
        const st = getComputedStyle(d);
        return (st.overflowY === 'auto' || st.overflowY === 'scroll') && d.scrollHeight > d.clientHeight + 10;
      });
      if (s) s.scrollTop = 0;
    });
    await page.waitForTimeout(500);
    r.historyDetail = await interact(page, () => page.locator('[role="button"]').filter({ hasText: / sets/, visible: true }).first().click(), MARK.historyDetail);
    await page.goBack();
    await page.locator(MARK.history.sel).first().waitFor();
    // History search: "deadlift" typed at about 8 keys a second, like a person. Input delay per
    // key (keydown → next frame), long tasks while typing and until the results settle.
    {
      const box = page.locator(MARK.history.sel).first();
      const res = await typeLikeAPerson(page, box, 'deadlift');
      r.historySearch = res;
      await box.fill('');
      await page.waitForTimeout(800);
    }
    await page.goBack();
    await page.evaluate((m) => window.__perf.until(m), MARK.training);

    // Exercise library: open, type per keystroke, open an exercise.
    r.exercisesOpen = await interact(page, button(page, 'Exercise library'), MARK.exercises);
    const field = page.locator(MARK.exercises.sel).first();
    r.search = {};
    for (const q of ['bench', 'db row', 'squaat']) {
      await field.fill('');
      await page.waitForTimeout(400);
      const keys = [];
      for (const ch of q) keys.push(await interact(page, () => page.keyboard.type(ch), null, { settleQuiet: 250 }));
      r.search[q] = { perKeystroke: summary(keys.map((k) => k.toSettled)), longTaskMs: keys.reduce((a, k) => a + k.longTaskMs, 0) };
    }
    // Typing a whole query without waiting for results in between, as people do.
    await field.fill('');
    await page.waitForTimeout(400);
    r.exerciseTyping = await typeLikeAPerson(page, field, 'bench press');
    await field.fill('bench');
    await page.waitForTimeout(800);
    r.exerciseDetail = await interact(
      page,
      () =>
        page
          // Visible only: hidden tab screens stay mounted (1.5's Training dashboard lists the lift too).
          .getByText(/^(Barbell Bench Press|Bench Press \(Barbell\))$/)
          .filter({ visible: true })
          .first()
          .click(),
      MARK.exerciseDetail,
    );
    await page.goBack();
    await page.locator(MARK.exercises.sel).first().waitFor();
    await page.goBack();
    await page.evaluate((m) => window.__perf.until(m), MARK.training);

    // Progress: open (default period), then 1Y and All (when the build has it).
    // "Training analytics" on the Training dashboard (1.5); "Progress" in earlier builds.
    r.progressOpen = await interact(page, button(page, /^(Training analytics|Progress)$/), MARK.progress);
    r.progressSvgPaths = await page.evaluate(() => document.querySelectorAll('svg path, svg rect, svg circle, svg line').length);
    for (const p of ['1Y', 'All']) {
      const has = await page
        .getByRole('button', { name: p, exact: true })
        .count()
        .catch(() => 0);
      const asTab = has ? 0 : await page.getByRole('tab', { name: p, exact: true }).count();
      const asRadio = has || asTab ? 0 : await page.getByRole('radio', { name: p, exact: true }).count();
      if (!has && !asTab && !asRadio) {
        r[`progress${p}`] = null;
        continue;
      }
      const role = has ? 'button' : asTab ? 'tab' : 'radio';
      r[`progress${p}`] = await interact(page, () => page.getByRole(role, { name: p, exact: true }).first().click(), null, { settleQuiet: 500 });
    }
    await page.goBack();
    await page.evaluate((m) => window.__perf.until(m), MARK.training);

    // Weight chart (all weigh-ins): Health tab → weight card (up to 1.2) or the Today "Weight" row
    // (1.3 and later) → Weight screen.
    await page.getByRole('tab', { name: 'Health' }).click();
    await page.evaluate((m) => window.__perf.until(m), MARK.healthTab);
    const weightEntry = (await page.locator('[aria-label^="Weight trend"]').count()) ? '[aria-label^="Weight trend"]' : '[aria-label^="Weight"]';
    r.weightOpen = await interact(page, () => page.locator(weightEntry).first().click(), MARK.weight, { settleQuiet: 500 });
    r.weightSvgPaths = await page.evaluate(() => document.querySelectorAll('svg path, svg rect, svg circle, svg line').length);
    await page.goBack();
    await page.getByRole('tab', { name: 'Home' }).click();
    await page.evaluate((m) => window.__perf.until(m), MARK.home);
    r.memoryAfterTour = await heap(cdp);
    r.storage = await storage(page);
    r.errors = s.errors.length;
    return r;
  } catch (e) {
    r.failed = String(e.message || e).slice(0, 300);
    await page.screenshot({ path: path.join(WORK, `fail-${b.name}.png`) }).catch(() => {});
    return r;
  } finally {
    await s.ctx.close();
  }
}

// ───────────────────────── report ─────────────────────────

/** "median [min–max]" for a summary, or "–" when the build has no value. */
const cell = (s, digits = 0) => (s && typeof s.median === 'number' ? `${s.median.toFixed(digits)} [${s.min.toFixed(digits)}–${s.max.toFixed(digits)}]` : '–');
const delta = (a, b) => (a && b && typeof a.median === 'number' && a.median !== 0 ? `${b.median >= a.median ? '+' : ''}${Math.round(((b.median - a.median) / a.median) * 100)}%` : '');

/** {a: {median…}, b: {c: {median…}}} → [['a', summary], ['b.c', summary]] */
function leaves(obj, prefix = '') {
  if (!obj || typeof obj !== 'object') return [];
  if (typeof obj.median === 'number') return [[prefix, obj]];
  return Object.entries(obj).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

function table(names, rows) {
  const head = `| | ${names.join(' | ')} |${names.length > 1 ? ' Δ |' : ''}`;
  const sep = `|---|${names.map(() => '---').join('|')}|${names.length > 1 ? '---|' : ''}`;
  return [head, sep, ...rows.map(([label, cells, d]) => `| ${label} | ${cells.join(' | ')} |${names.length > 1 ? ` ${d ?? ''} |` : ''}`)].join('\n');
}

/**
 * Markdown tables from result files: `report --in browser.json --in bundle.json
 * [--bench before=db-before.json --bench after=db-after.json]`, or `report --in
 * docs/qa/perf-results.json` for the committed results. Cells are "median [min–max]"; Δ compares
 * the last column with the first.
 */
function report() {
  const merged = {};
  const bench = opts('bench').map((spec) => {
    const [name, file] = spec.split('=');
    return [name, JSON.parse(fs.readFileSync(file, 'utf8'))];
  });
  for (const f of opts('in')) {
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    // A combined file (docs/qa/perf-results.json) holds the bundle, browser and database results.
    for (const part of [j, j.bundle, j.browser].filter(Boolean)) for (const [name, b] of Object.entries(part.builds || {})) merged[name] = { ...(merged[name] || {}), ...b };
    for (const [name, db] of Object.entries(j.database || {})) bench.push([name, db]);
  }
  const names = Object.keys(merged);
  const out = [];
  const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
  if (names.some((n) => merged[n].bundle)) {
    const b = names.map((n) => merged[n].bundle || {});
    const row = (label, f, num) => [label, b.map((x) => (x.initialJs ? f(x) : '–')), num ? delta({ median: num(b[0]) }, { median: num(b[b.length - 1]) }) : ''];
    out.push(
      '### Bundle',
      table(names, [
        row(
          'Initial JS, raw',
          (x) => kb(x.initialJs.raw),
          (x) => x.initialJs?.raw,
        ),
        row(
          'Initial JS, gzip',
          (x) => kb(x.initialJs.gzip),
          (x) => x.initialJs?.gzip,
        ),
        row('Initial scripts', (x) => String(x.initialScripts.length)),
        row('Largest initial script, raw', (x) => `${x.initialScripts[0].file.split('/').pop()} ${kb(x.initialScripts[0].raw)}`),
        row(
          'All JS, raw',
          (x) => kb(x.allJs.raw),
          (x) => x.allJs?.raw,
        ),
        row(
          'All JS, gzip',
          (x) => kb(x.allJs.gzip),
          (x) => x.allJs?.gzip,
        ),
        row('JS chunks (lazy)', (x) => `${x.jsChunks} (${x.lazyChunks})`),
        row('Lazy JS, raw', (x) => kb(x.lazyJs.raw)),
        row('Files / total bytes', (x) => `${x.totalFiles} / ${(x.totalBytes / 1048576).toFixed(1)} MB`),
      ]),
    );
  }
  const section = (title, get, digits = 0) => {
    const per = names.map((n) => Object.fromEntries(leaves(get(merged[n]))));
    const keys = [...new Set(per.flatMap((p) => Object.keys(p)))];
    if (!keys.length) return;
    out.push(
      `### ${title}`,
      table(
        names,
        keys.map((k) => [k, per.map((p) => cell(p[k], digits)), delta(per[0][k], per[per.length - 1][k])]),
      ),
    );
  };
  const scenarios = [...new Set(names.flatMap((n) => Object.keys(merged[n].startup || {})))];
  for (const sc of scenarios) section(`Startup: ${sc}`, (b) => b.startup?.[sc]?.summary);
  section('UI (large dataset, warm)', (b) => b.ui?.summary, 1);
  if (bench.length) {
    const ops = [...new Set(bench.flatMap(([, j]) => Object.keys(j.ops)))];
    const c = (s) => (s && s !== 'n/a' ? cell(s, 2) : 'n/a');
    out.push(
      '### Database (Node + sql.js, ms)',
      table(
        bench.map(([n]) => n),
        ops.map((op) => [op, bench.map(([, j]) => c(j.ops[op])), delta(bench[0][1].ops[op], bench[bench.length - 1][1].ops[op])]),
      ),
    );
  }
  return out.join('\n\n');
}

// ───────────────────────── main ─────────────────────────

async function main() {
  if (command === 'data') return console.log(JSON.stringify(writeData(), null, 2));
  if (command === 'report') return console.log(report());
  if (!builds.length) throw new Error('give at least one --build name=<dist>@<base>');
  const out = {
    machine: { cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, memGB: Math.round(os.totalmem() / 1e9), node: process.version, load: os.loadavg() },
    date: new Date().toISOString(),
    settings: { runs: RUNS, cpuThrottle: CPU, device: VP.label },
    builds: {},
  };
  for (const b of builds) out.builds[b.name] = { dist: b.dist, base: b.base };
  if (command === 'bundle') {
    for (const b of builds) out.builds[b.name].bundle = bundleStats(b);
  } else if (command === 'browser') {
    if (!fs.existsSync(path.join(WORK, 'perf-large.json'))) writeData();
    const servers = {};
    for (const b of builds) servers[b.name] = await serveBuild(b);
    try {
      const profiles = {};
      for (const b of builds) {
        profiles[b.name] = { small: await prepareProfiles(b, servers[b.name], 'small'), large: await prepareProfiles(b, servers[b.name], 'large') };
        out.builds[b.name].restoreLargeMs = profiles[b.name].large.restoreMs;
      }
      if (ONLY.has('startup')) {
        const scenarios = (opt('scenarios', 'cold-small,cold-large,warm-small,warm-large,cold4g-large') || '').split(',');
        for (const sc of scenarios) {
          const [kind, dataset] = sc.split('-');
          const runs = Object.fromEntries(builds.map((b) => [b.name, []]));
          for (let i = 0; i < RUNS; i++)
            for (const b of i % 2 ? [...builds].reverse() : builds) {
              const p = profiles[b.name][dataset][kind === 'warm' ? 'warm' : 'seeded'];
              try {
                const r = await startupRun(b, servers[b.name], p, sc);
                runs[b.name].push(r);
                log(sc, b.name, `run ${i + 1}: home ${Math.round(r.homeVisible)} ms, tap→training ${Math.round(r.tapToTraining)} ms, FCP ${Math.round(r.fcp)}`);
              } catch (e) {
                log(sc, b.name, `run ${i + 1} failed: ${e.message}`);
                runs[b.name].push(null);
              }
            }
          for (const b of builds) {
            out.builds[b.name].startup = out.builds[b.name].startup || {};
            out.builds[b.name].startup[sc] = { summary: summarize(runs[b.name]), runs: runs[b.name] };
          }
        }
      }
      if (ONLY.has('ui')) {
        const runs = Object.fromEntries(builds.map((b) => [b.name, []]));
        for (let i = 0; i < RUNS; i++)
          for (const b of i % 2 ? [...builds].reverse() : builds) {
            const r = await uiRun(b, servers[b.name], profiles[b.name].large.warm);
            runs[b.name].push(r);
            log('ui', b.name, `run ${i + 1}`, r.failed ? `FAILED ${r.failed}` : `history scroll ${r.historyScroll?.toEndMs} ms, progress ${r.progressOpen?.toContent} ms`);
          }
        for (const b of builds) out.builds[b.name].ui = { summary: summarize(runs[b.name].filter((x) => !x.failed)), runs: runs[b.name] };
      }
    } finally {
      for (const s of Object.values(servers)) await s.close();
    }
  } else throw new Error(`unknown command ${command}`);
  const file = opt('out');
  if (file) {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(out, null, 2));
  }
  console.log(JSON.stringify(out, null, 2).slice(0, 4000));
}

if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });

module.exports = { serveBuild, bundleStats, summary, summarize, INSTRUMENT, MARK, launch, throttle, prepareProfiles, cp, builds, WORK };
