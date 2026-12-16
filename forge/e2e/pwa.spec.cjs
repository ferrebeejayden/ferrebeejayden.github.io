#!/usr/bin/env node
/**
 * End-to-end check of the installable, offline web app, in real Chromium (Playwright), served
 * the way GitHub Pages serves it (no SPA fallback, site-wide 404.html, /forge/ sub-path).
 *
 *   node e2e/pwa.spec.cjs                       # builds two versions if needed, runs everything
 *   node e2e/pwa.spec.cjs --devices desktop     # iphone,pixel,desktop (default: all three)
 *   node e2e/pwa.spec.cjs --site1 DIR --site2 DIR --seed DIR --out DIR --port 8201
 *
 * site1/site2 are Pages artifacts (scripts/assemble-pages.mjs) of two builds with different
 * build ids (the build id is shown on Profile → Install & offline, i.e. a visible change).
 * Seeds come from `FORGE_E2E_SEED_OUT=DIR npx vitest run tests/e2eSeed.gen.test.ts`.
 *
 * Phone profiles are Chromium with iPhone 13 / Pixel 7 viewport, touch and user agent. That
 * is NOT Safari: iOS behaviour (Add to Home Screen, storage separation, WebKit quirks) needs a
 * physical device. See docs/09-DEPLOYMENT.md.
 *
 * Per device: manifest + installability via CDP, service worker active, full offline reload,
 * offline workout (start, add exercise, log a set) and food log (bundled database), immediate
 * reload after a write, renderer crash after a write, data across a full browser restart,
 * update flow (prompt, no automatic reload, warning while a workout is running, data kept).
 * Once: deep links through 404.html, portfolio 404s untouched, two tabs (single writer),
 * large-database save cost (1,500 workouts, 30k food entries) at 1x and 4x CPU throttling.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

let playwright;
try {
  playwright = require('playwright');
} catch {
  console.error('This script needs Playwright (require("playwright")) with Chromium installed.');
  process.exit(2);
}
const { chromium, devices } = playwright;
const { createPagesServer } = require('./pagesServer.cjs');

const FORGE = path.resolve(__dirname, '..');
const REPO = path.resolve(FORGE, '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const OUT = path.resolve(opt('out', process.env.FORGE_E2E_OUT || path.join(os.tmpdir(), 'forge-pwa-e2e')));
const PORT = Number(opt('port', 8201));
const SHOTS = path.join(OUT, 'shots');
const WANT = opt('devices', 'iphone,pixel,desktop').split(',');
const SKIP_LARGE = args.includes('--no-large');
fs.mkdirSync(SHOTS, { recursive: true });

// ───────────────────────────── fixtures ─────────────────────────────

function run(cmd, argv, cwd = FORGE, env = process.env) {
  console.log(`$ ${cmd} ${argv.join(' ')}`);
  const r = spawnSync(cmd, argv, { cwd, env, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} failed (${r.status})`);
}

function stamp(offsetMin) {
  return new Date(Date.now() + offsetMin * 60_000).toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '.');
}

function ensureSite(n, given) {
  if (given) return path.resolve(given);
  const site = path.join(OUT, `site${n}`);
  if (fs.existsSync(path.join(site, 'forge', 'sw.js'))) return site;
  const dist = path.join(OUT, `dist${n}`);
  run('node', ['scripts/build-pwa.mjs', '--out', dist, '--build-id', `${stamp(n)}-e2e${n}`]);
  run('node', ['scripts/assemble-pages.mjs', '--repo', REPO, '--app', dist, '--out', site, '--base', '/forge']);
  return site;
}

function ensureSeeds(given) {
  const dir = path.resolve(given || path.join(OUT, 'seed'));
  if (!fs.existsSync(path.join(dir, 'large.sqlite'))) run('npx', ['vitest', 'run', 'tests/e2eSeed.gen.test.ts'], FORGE, { ...process.env, FORGE_E2E_SEED_OUT: dir });
  return dir;
}

const SITE1 = ensureSite(1, opt('site1'));
const SITE2 = ensureSite(2, opt('site2'));
const SEED = ensureSeeds(opt('seed'));
const BUILD1 = JSON.parse(fs.readFileSync(path.join(SITE1, 'forge', 'version.json'), 'utf8')).build;
const BUILD2 = JSON.parse(fs.readFileSync(path.join(SITE2, 'forge', 'version.json'), 'utf8')).build;
if (BUILD1 === BUILD2 || [BUILD1, BUILD2].sort()[0] !== BUILD1) throw new Error(`site2 must be a newer build than site1 (${BUILD1} / ${BUILD2})`);

const server = createPagesServer({
  root: SITE1,
  port: PORT,
  files: { '/__e2e/small.sqlite': path.join(SEED, 'small.sqlite'), '/__e2e/large.sqlite': path.join(SEED, 'large.sqlite') },
});
const URL0 = server.url;
let serverUp = false;
async function up(root = SITE1) {
  server.setRoot(root);
  if (!serverUp) await server.start();
  serverUp = true;
}
async function down() {
  if (serverUp) await server.stop();
  serverUp = false;
}

// ───────────────────────────── reporting ─────────────────────────────

const results = [];
const measurements = {};
async function check(device, name, fn) {
  const t = Date.now();
  let timer;
  try {
    const limit = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('step timed out after 180 s')), 180_000)));
    const detail = await Promise.race([fn(), limit]);
    clearTimeout(timer);
    results.push({ device, name, ok: true, ms: Date.now() - t, detail: detail ?? '' });
    console.log(`  ✓ ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
    return true;
  } catch (e) {
    clearTimeout(timer);
    results.push({ device, name, ok: false, ms: Date.now() - t, detail: String(e && e.message ? e.message : e).split('\n')[0] });
    console.log(
      `  ✗ ${name}: ${String(e && e.stack ? e.stack : e)
        .split('\n')
        .slice(0, 3)
        .join(' | ')}`,
    );
    return false;
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const shot = (page, device, name) => page.screenshot({ path: path.join(SHOTS, `${device}-${name}.png`) }).catch(() => {});

// ───────────────────────────── page helpers ─────────────────────────────

const DEVICE_OPTS = {
  iphone: { label: 'iPhone 13 (Chromium emulation)', d: devices['iPhone 13'] },
  pixel: { label: 'Pixel 7 (Chromium emulation)', d: devices['Pixel 7'] },
  desktop: { label: 'Desktop Chrome', d: devices['Desktop Chrome'] },
};
function contextOptions(key) {
  const { defaultBrowserType, ...d } = DEVICE_OPTS[key].d; // eslint-disable-line no-unused-vars
  return { ...d, serviceWorkers: 'allow' };
}

function watch(page, sink) {
  page.on('pageerror', (e) => sink.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') sink.push(`console: ${m.text().slice(0, 160)}`);
  });
}

/** Writes a database where the previous web build kept it (single IndexedDB key). */
async function seedLegacy(page, name) {
  await page.goto(URL0 + '/');
  return page.evaluate(async (src) => {
    const buf = new Uint8Array(await (await fetch(src)).arrayBuffer());
    await new Promise((resolve, reject) => {
      const r = indexedDB.open('forge', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => {
        const tx = r.result.transaction('files', 'readwrite');
        tx.objectStore('files').put(buf, 'forge.db');
        tx.oncomplete = () => {
          r.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      r.onerror = () => reject(r.error);
    });
    return buf.length;
  }, `/__e2e/${name}`);
}

const appReady = (page, timeout = 45_000) => page.waitForFunction(() => typeof window.__forgePersist === 'function', null, { timeout });
const persistState = (page) => page.evaluate(() => window.__forgePersist && window.__forgePersist());
const pageNow = (page) => page.evaluate(() => Date.now());
async function waitSaved(page, since, timeout = 15_000) {
  await page.waitForFunction(
    (t) => {
      const p = window.__forgePersist && window.__forgePersist();
      return !!p && p.status === 'saved' && (p.lastSavedAt || 0) >= t;
    },
    since,
    { timeout },
  );
  return persistState(page);
}
async function home(page) {
  await page.goto(URL0 + '/forge/');
  await appReady(page);
  await page
    .getByRole('button', { name: /^Water / })
    .first()
    .waitFor({ timeout: 30_000 });
}
const swVersion = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const c = navigator.serviceWorker && navigator.serviceWorker.controller;
        if (!c) return resolve(null);
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => resolve(e.data);
        c.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
        setTimeout(() => resolve(null), 3000);
      }),
  );
const metaBuild = (page) => page.evaluate(() => document.querySelector('meta[name="forge-build"]')?.getAttribute('content') ?? null);
const idbKeys = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open('forge', 1);
        r.onsuccess = () => {
          const q = r.result.transaction('files', 'readonly').objectStore('files').getAllKeys();
          q.onsuccess = () => {
            r.result.close();
            resolve(q.result.map(String));
          };
        };
        r.onerror = () => resolve([]);
      }),
  );
const waterLabel = async (page) =>
  (await page
    .getByRole('button', { name: /^Water / })
    .first()
    .getAttribute('aria-label')) || '';

async function startWorkoutAndLogSet(page) {
  await page.getByText('Freestyle workout', { exact: true }).first().click();
  await page.waitForURL(/\/forge\/workout/);
  await page.getByText('Add exercises', { exact: true }).first().click();
  await page.getByLabel('Search exercises').fill('bench press');
  await page.getByText('Bench Press (Barbell)', { exact: true }).first().click();
  await page.getByText('Add 1', { exact: true }).click();
  await page
    .getByLabel(/^Set 1 weight in /)
    .first()
    .fill('135');
  await page.getByLabel('Set 1 reps', { exact: true }).first().fill('8');
  const since = await pageNow(page);
  await page.getByRole('checkbox', { name: 'Complete Set 1', exact: true }).first().click();
  await page.getByText('1/3 sets').filter({ visible: true }).first().waitFor();
  return waitSaved(page, since);
}

async function workoutStillThere(page) {
  await page.goto(URL0 + '/forge/workout');
  await appReady(page);
  await page.getByText('1/3 sets').filter({ visible: true }).first().waitFor({ timeout: 20_000 });
  const w = await page
    .getByLabel(/^Set 1 weight in /)
    .first()
    .inputValue();
  const r = await page.getByLabel('Set 1 reps', { exact: true }).first().inputValue();
  assert(w === '135' && r === '8', `set values after reload: ${w} × ${r}`);
  return `Bench Press (Barbell) 135 lb × 8, 1/3 sets`;
}

async function logBanana(page) {
  await page.getByLabel('Search foods').fill('banana');
  const btn = page.getByRole('button', { name: /^Log .* of Bananas, raw$/ }).first();
  await btn.waitFor({ timeout: 15_000 });
  const since = await pageNow(page);
  await btn.click();
  return waitSaved(page, since);
}

async function bananaStillThere(page) {
  await page.goto(URL0 + '/forge/nutrition');
  await appReady(page);
  await page.getByText('Bananas, raw').first().waitFor({ timeout: 20_000 });
  return 'Bananas, raw in today’s log';
}

async function cdpInstallability(ctx, page) {
  const cdp = await ctx.newCDPSession(page);
  const m = await cdp.send('Page.getAppManifest');
  const inst = await cdp.send('Page.getInstallabilityErrors');
  await cdp.detach();
  const data = m.data ? JSON.parse(m.data) : null;
  return { url: m.url, manifestErrors: m.errors, installabilityErrors: inst.installabilityErrors, name: data && data.name, scope: data && data.scope, start_url: data && data.start_url, display: data && data.display };
}

// ───────────────────────────── per-device flow ─────────────────────────────

async function deviceFlow(key) {
  const label = DEVICE_OPTS[key].label;
  console.log(`\n▸ ${label}`);
  const udd = path.join(OUT, 'profiles', key);
  fs.rmSync(udd, { recursive: true, force: true });
  const errors = [];
  const launch = async () => {
    const ctx = await chromium.launchPersistentContext(udd, { headless: true, ...contextOptions(key) });
    const page = ctx.pages()[0] || (await ctx.newPage());
    watch(page, errors);
    return { ctx, page };
  };

  await up(SITE1);
  let { ctx, page } = await launch();

  await check(key, 'portfolio root still served at / (unchanged index.html)', async () => {
    const res = await page.goto(URL0 + '/');
    const html = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
    assert(res.status() === 200, `status ${res.status()}`);
    assert((await res.text()) === html, 'root index.html differs from the repository copy');
    return 'HTTP 200, byte-identical';
  });

  await check(key, 'first visit: existing (old-format) data opens', async () => {
    const bytes = await seedLegacy(page, 'small.sqlite');
    await home(page);
    await shot(page, key, '01-home-online');
    const keys = await idbKeys(page);
    assert(keys.includes('db:meta') && !keys.includes('forge.db'), `IndexedDB keys: ${keys.join(',')}`);
    assert(keys.includes('backup:legacy'), 'no safety copy of the old-format database');
    return `${(bytes / 1024 / 1024).toFixed(1)} MB legacy DB converted to ${keys.filter((k) => k.startsWith('db:chunk:')).length} chunks + backup:legacy`;
  });

  await check(key, 'service worker installed, active and controlling /forge/', async () => {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });
    const v = await swVersion(page);
    const caches = await page.evaluate(() => caches.keys());
    assert(v && v.build === BUILD1, `sw build ${v && v.build}`);
    return `build ${v.build}, ${v.files} files precached, caches: ${caches.join(', ')}`;
  });

  await check(key, 'manifest parsed, no installability errors (CDP)', async () => {
    const r = await cdpInstallability(ctx, page);
    assert(r.manifestErrors.length === 0, `manifest errors: ${JSON.stringify(r.manifestErrors)}`);
    assert(r.installabilityErrors.length === 0, `installability errors: ${JSON.stringify(r.installabilityErrors)}`);
    const abs = (u) => new URL(u, r.url).href;
    assert(abs(r.scope) === `${URL0}/forge/` && abs(r.start_url) === `${URL0}/forge/`, `scope ${r.scope} start ${r.start_url}`);
    return `${r.name}; display ${r.display}; scope ${r.scope}; installabilityErrors []`;
  });

  await check(key, 'service worker does not control the rest of the portfolio', async () => {
    const p = await ctx.newPage();
    await p.goto(URL0 + '/');
    const controlled = await p.evaluate(() => !!navigator.serviceWorker.controller);
    await p.close();
    assert(!controlled, '/ is controlled by the Forge service worker');
    return '/ not controlled';
  });

  await check(key, 'Install & offline screen', async () => {
    await page.goto(URL0 + '/forge/settings/app');
    await appReady(page);
    await page.getByText(BUILD1).first().waitFor();
    await page.getByText('Works offline').first().waitFor();
    await shot(page, key, '02-install-screen');
    const text = await page.locator('body').innerText();
    const guide = /Add Forge to your Home Screen/.test(text)
      ? 'iOS Share → Add to Home Screen steps'
      : /Install app/.test(text)
        ? '“Install app” button (beforeinstallprompt captured)'
        : /Install Forge/.test(text)
          ? 'manual install steps'
          : 'no install guide';
    return guide;
  });

  // ── offline ──
  await down();
  await ctx.setOffline(true);

  await check(key, 'offline: full reload of the app', async () => {
    await page.reload();
    await appReady(page);
    await home(page);
    await shot(page, key, '03-home-offline');
    return 'Home rendered with the server stopped and the network offline';
  });

  await check(key, 'offline: the rest of the site is not served by the app', async () => {
    // A page outside /forge/ that was never visited (so not in the HTTP cache either): if the
    // service worker intercepted it, it would answer with the app shell.
    const p = await ctx.newPage();
    let failed = false;
    const res = await p.goto(`${URL0}/not-forge-${Date.now()}.html`).catch(() => (failed = true));
    await p.close();
    assert(failed, `out-of-scope navigation answered offline (${res && res.status && res.status()}, fromServiceWorker=${res && res.fromServiceWorker && res.fromServiceWorker()})`);
    return 'navigation outside /forge/ is not intercepted (fails offline)';
  });

  await check(key, 'offline: start a workout and log a set', async () => {
    // Freestyle workout lives on Training (1.3.0 moved it off Home).
    // Loaded offline through the service worker; phones use the tab bar, desktop the sidebar.
    await page.goto(URL0 + '/forge/training');
    await appReady(page);
    const s = await startWorkoutAndLogSet(page);
    await shot(page, key, '04-workout-offline');
    return `saved in ${s.last.commitMs} ms (${s.last.chunksWritten} chunk(s), ${Math.round(s.last.bytesWritten / 1024)} KB written of a ${(s.last.dbBytes / 1024 / 1024).toFixed(1)} MB DB)`;
  });

  await check(key, 'offline: log a bundled food', async () => {
    await page.getByLabel('Minimise workout').click();
    // Minimise goes back in history; a navigation started before that finishes is aborted by it.
    await page.waitForURL((u) => !/\/forge\/workout/.test(u.pathname));
    await page.goto(URL0 + '/forge/nutrition');
    await appReady(page);
    await page.getByText('Search food', { exact: true }).filter({ visible: true }).first().click();
    await page.waitForURL(/\/forge\/nutrition\/search/);
    await logBanana(page);
    await shot(page, key, '05-food-offline');
    return bananaStillThere(page);
  });

  await check(key, 'offline: workout and food survive a reload', async () => {
    await page.reload();
    await appReady(page);
    const a = await bananaStillThere(page);
    const b = await workoutStillThere(page);
    await shot(page, key, '06-workout-after-reload');
    return `${b}; ${a}`;
  });

  await check(key, 'reload immediately after a write (no wait) keeps it', async () => {
    await home(page);
    const before = await waterLabel(page);
    await page
      .getByRole('button', { name: /^Add .* of water$/ })
      .first()
      .click();
    await page.reload(); // beforeunload/pagehide → immediate save (+ journal)
    await home(page);
    const after = await waterLabel(page);
    const boot = await page.evaluate(() => window.__forgeBoot);
    assert(after !== before, `water before "${before}", after reload "${after}" (boot ${JSON.stringify(boot)})`);
    return `${before} → ${after}${boot && boot.journal ? ' (recovered from the save journal)' : ' (saved to IndexedDB before unload)'}`;
  });

  await check(key, 'tab closed right after a write (no beforeunload) keeps it', async () => {
    await home(page);
    const before = await waterLabel(page);
    await page
      .getByRole('button', { name: /^Add .* of water$/ })
      .first()
      .click();
    await page.close({ runBeforeUnload: false }); // only pagehide / visibilitychange run
    page = await ctx.newPage();
    watch(page, errors);
    await home(page);
    const after = await waterLabel(page);
    const boot = await page.evaluate(() => window.__forgeBoot);
    assert(after !== before, `water before "${before}", after closing "${after}" (boot ${JSON.stringify(boot)})`);
    return `${before} → ${after}${boot && boot.journal ? ' (recovered from the save journal)' : ''}`;
  });

  await check(key, 'renderer crash 1.5 s after a write keeps it', async () => {
    const before = await waterLabel(page);
    await page
      .getByRole('button', { name: /^Add .* of water$/ })
      .first()
      .click();
    await page.waitForTimeout(1500);
    const cdp = await ctx.newCDPSession(page);
    const crashed = page.waitForEvent('crash', { timeout: 15_000 });
    cdp.send('Page.crash').catch(() => {}); // never answers: the renderer is gone
    await crashed;
    page = await ctx.newPage();
    watch(page, errors);
    await home(page);
    const after = await waterLabel(page);
    assert(after !== before, `water before "${before}", after crash "${after}"`);
    return `${before} → ${after}`;
  });

  await check(key, 'full browser restart (offline): app, workout and food still there', async () => {
    await ctx.close();
    ({ ctx, page } = await launch());
    await ctx.setOffline(true);
    await home(page);
    const a = await workoutStillThere(page);
    const b = await bananaStillThere(page);
    await shot(page, key, '07-after-restart-offline');
    return `${a}; ${b}`;
  });

  // ── update ──
  await ctx.setOffline(false);
  await up(SITE1);
  await home(page);
  const before = { requests: server.stats.requests, bytes: server.stats.bytes };
  server.setRoot(SITE2); // "deploy" the new version

  await check(key, 'update downloads in the background, prompt shown, no automatic reload', async () => {
    await page.goto(URL0 + '/forge/settings/app');
    await appReady(page);
    await page.evaluate(() => (window.__e2eMarker = 'still-here'));
    const btn = page.getByText('Check for update', { exact: true });
    if (await btn.isVisible().catch(() => false)) await btn.click().catch(() => {});
    await page.getByText('A new version is ready.').first().waitFor({ timeout: 90_000 });
    await page.waitForTimeout(3000);
    const marker = await page.evaluate(() => window.__e2eMarker);
    assert(marker === 'still-here', 'the page reloaded by itself');
    assert((await metaBuild(page)) === BUILD1, 'page is no longer running the old build');
    await shot(page, key, '08-update-ready-settings');
    const fetched = server.stats.requests - before.requests;
    return `ready without reload; ${fetched} requests / ${Math.round((server.stats.bytes - before.bytes) / 1024)} KB downloaded for the update (unchanged files reused from the old cache)`;
  });

  await check(key, 'reopening the app keeps the old version and shows “Update ready”', async () => {
    await home(page);
    assert((await metaBuild(page)) === BUILD1, 'reload switched versions without being asked');
    await page.getByLabel('Update ready').first().waitFor({ timeout: 20_000 });
    await shot(page, key, '09-update-pill-home');
    return 'pill visible on Home above the workout bar';
  });

  await check(key, 'Restart warns about the running workout, then updates; data kept', async () => {
    await page.getByLabel('Update ready').getByText('Restart', { exact: true }).click();
    await page.getByText('Workout in progress', { exact: true }).waitFor();
    await page.getByText('Restart now', { exact: true }).waitFor();
    await page.waitForTimeout(400); // fade-in
    await shot(page, key, '10-update-workout-warning');
    const nav = page.waitForEvent('framenavigated', { timeout: 30_000 });
    await page.getByText('Restart now', { exact: true }).click();
    await nav;
    await appReady(page);
    await page.waitForFunction((b) => document.querySelector('meta[name="forge-build"]')?.getAttribute('content') === b, BUILD2, { timeout: 30_000 });
    const v = await swVersion(page);
    assert(v && v.build === BUILD2, `controller build ${v && v.build}`);
    const a = await workoutStillThere(page);
    const b = await bananaStillThere(page);
    await page.goto(URL0 + '/forge/settings/app');
    await appReady(page);
    await page.getByText(BUILD2).first().waitFor();
    await shot(page, key, '11-updated-settings');
    const caches = await page.evaluate(() => caches.keys());
    assert(
      caches.some((c) => c.endsWith(BUILD2)),
      `caches ${caches}`,
    );
    return `now ${BUILD2}; ${a}; ${b}; caches: ${caches.join(', ')}`;
  });

  if (key === 'desktop') await twoTabs(ctx, page, errors);

  await ctx.close();
  measurements[`${key}-errors`] = errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource|net::ERR/.test(e)).slice(0, 20);
  server.setRoot(SITE1);
}

// ───────────────────────────── once ─────────────────────────────

async function twoTabs(ctx, page, errors) {
  await check('desktop', 'second tab waits; “Use Forge here” hands over safely', async () => {
    await home(page);
    const p2 = await ctx.newPage();
    watch(p2, errors);
    await p2.goto(URL0 + '/forge/');
    await p2.getByText('Forge is open in another tab').first().waitFor({ timeout: 20_000 });
    await shot(p2, 'desktop', '12-second-tab-waiting');
    await p2.getByText('Use Forge here', { exact: true }).click();
    await appReady(p2);
    await p2
      .getByRole('button', { name: /^Water / })
      .first()
      .waitFor({ timeout: 20_000 });
    await page.getByText('Forge is open somewhere else').first().waitFor({ timeout: 20_000 });
    await shot(page, 'desktop', '13-first-tab-paused');
    const before = await waterLabel(p2);
    const since = await pageNow(p2);
    await p2
      .getByRole('button', { name: /^Add .* of water$/ })
      .first()
      .click();
    await waitSaved(p2, since);
    const after = await waterLabel(p2);
    await p2.close();
    const p3 = await ctx.newPage();
    await home(p3);
    const later = await waterLabel(p3);
    await p3.close();
    assert(later === after && after !== before, `water ${before} → ${after}, reopened: ${later}`);
    return `other tab paused; write in the new tab kept (${after})`;
  });
}

async function deepLinks(browser) {
  console.log('\n▸ Deep links and 404s (fresh browser profile, Pixel 7 emulation)');
  await up(SITE1);
  const ctx = await browser.newContext(contextOptions('pixel'));
  const page = await ctx.newPage();
  await seedLegacy(page, 'small.sqlite');
  // Every navigation goes to the server (as on a first visit), never to a service worker.
  const noSw = await browser.newContext({ ...contextOptions('pixel'), serviceWorkers: 'block' });
  await seedLegacy(await noSw.newPage(), 'small.sqlite');

  await check('pixel', 'deep link /forge/nutrition/search → 404.html → app at that route', async () => {
    const hops = [];
    page.on('response', (r) => {
      if (r.request().isNavigationRequest()) hops.push(`${r.status()} ${new URL(r.url()).pathname}${new URL(r.url()).search}`);
    });
    await page.goto(URL0 + '/forge/nutrition/search?date=2026-12-01').catch(() => {});
    await page.waitForURL((u) => u.pathname === '/forge/nutrition/search' && !u.search.includes('__route'), { timeout: 30_000 });
    await appReady(page);
    await page.getByLabel('Search foods').waitFor({ timeout: 20_000 });
    await shot(page, 'pixel', '20-deep-link');
    assert(hops[0] && hops[0].startsWith('404 /forge/nutrition/search'), `hops ${hops.join(' → ')}`);
    assert(new URL(page.url()).search === '?date=2026-12-01', `query lost: ${page.url()}`);
    return `${hops.join(' → ')} → ${new URL(page.url()).pathname}${new URL(page.url()).search}`;
  });

  await check('pixel', 'deep link to a detail route with an id (no service worker)', async () => {
    const id = await exerciseId('Bench Press (Barbell)');
    const p = await noSw.newPage();
    await p.goto(URL0 + `/forge/exercises/${id}`).catch(() => {});
    await p.waitForURL((u) => u.pathname === `/forge/exercises/${id}`, { timeout: 30_000 });
    await appReady(p);
    await p.getByText('Bench Press (Barbell)').first().waitFor({ timeout: 20_000 });
    await shot(p, 'pixel', '22-deep-link-exercise');
    await p.close();
    return `/forge/exercises/${id}`;
  });

  await check('pixel', '/forge (no slash) redirects to /forge/', async () => {
    const res = await page.goto(URL0 + '/forge');
    assert(new URL(page.url()).pathname === '/forge/', page.url());
    return `${res.status()} at ${new URL(page.url()).pathname}`;
  });

  await check('pixel', 'other portfolio 404s are left alone', async () => {
    const out = [];
    for (const p of ['/no-such-page', '/forgery/x', '/projects/forge/x']) {
      const res = await page.goto(URL0 + p);
      await page.waitForTimeout(500);
      assert(res.status() === 404, `${p}: ${res.status()}`);
      assert(new URL(page.url()).pathname === p, `${p} redirected to ${page.url()}`);
      assert(/page not found/i.test(await page.locator('body').innerText()), `${p}: no 404 text`);
      out.push(p);
    }
    await shot(page, 'pixel', '21-portfolio-404');
    return `${out.join(', ')} → plain 404 page`;
  });
  await ctx.close();
  await noSw.close();
}

async function exerciseId(name) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(fs.readFileSync(path.join(SEED, 'small.sqlite')));
  const r = db.exec('SELECT id FROM exercises WHERE name = ? LIMIT 1', [name]);
  db.close();
  return r[0].values[0][0];
}

async function largeDb() {
  console.log('\n▸ Large database (1,500 workouts, 30k food entries), desktop Chromium');
  await up(SITE1);
  const udd = path.join(OUT, 'profiles', 'large');
  fs.rmSync(udd, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(udd, { headless: true, ...contextOptions('desktop') });
  const page = ctx.pages()[0] || (await ctx.newPage());
  const info = JSON.parse(fs.readFileSync(path.join(SEED, 'large.json'), 'utf8'));
  const res = { counts: info.counts, dbBytes: info.bytes };

  await check('desktop', 'large DB: first open converts the old format', async () => {
    await seedLegacy(page, 'large.sqlite');
    const t = Date.now();
    await home(page);
    res.firstOpenMs = Date.now() - t;
    return `${(info.bytes / 1024 / 1024).toFixed(1)} MB, Home visible in ${res.firstOpenMs} ms`;
  });

  await check('desktop', 'large DB: reopen (chunked store)', async () => {
    const t = Date.now();
    await home(page);
    res.reopenMs = Date.now() - t;
    return `Home visible in ${res.reopenMs} ms`;
  });

  const cdp = await ctx.newCDPSession(page);
  for (const rate of [1, 4]) {
    await check('desktop', `large DB: save cost per write at ${rate}x CPU`, async () => {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      const samples = [];
      for (let i = 0; i < 7; i++) {
        const since = await pageNow(page);
        await page
          .getByRole('button', { name: /^Add .* of water$/ })
          .first()
          .click();
        const s = await waitSaved(page, since);
        samples.push(s.last);
        await page.waitForTimeout(250);
      }
      const med = (k) => {
        const xs = samples.map((s) => s[k]).sort((a, b) => a - b);
        return xs[Math.floor(xs.length / 2)];
      };
      const r = {
        exportMs: med('exportMs'),
        diffMs: med('diffMs'),
        commitMs: med('commitMs'),
        chunksWritten: med('chunksWritten'),
        bytesWritten: med('bytesWritten'),
        dbBytes: samples[0].dbBytes,
        samples: samples.length,
      };
      res[`cpu${rate}x`] = r;
      return r;
    });
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  measurements.largeDb = res;
  await ctx.close();
}

// ───────────────────────────── main ─────────────────────────────

(async () => {
  console.log(`Forge PWA e2e — builds ${BUILD1} → ${BUILD2}, server ${URL0}, output ${OUT}`);
  const started = Date.now();
  try {
    for (const key of ['iphone', 'pixel', 'desktop']) if (WANT.includes(key)) await deviceFlow(key);
    const browser = await chromium.launch({ headless: true });
    await deepLinks(browser);
    await browser.close();
    if (!SKIP_LARGE) await largeDb();
  } catch (e) {
    results.push({ device: '-', name: 'run aborted', ok: false, detail: String(e && e.stack ? e.stack : e) });
    console.error(e);
  } finally {
    await down();
  }
  const failed = results.filter((r) => !r.ok);
  const report = { builds: [BUILD1, BUILD2], chromium: chromium.name(), ms: Date.now() - started, passed: results.length - failed.length, failed: failed.length, results, measurements };
  fs.writeFileSync(path.join(OUT, 'pwa-e2e-report.json'), JSON.stringify(report, null, 2));
  console.log(`\n${report.passed} passed, ${report.failed} failed in ${Math.round(report.ms / 1000)} s. Report: ${path.join(OUT, 'pwa-e2e-report.json')}; screenshots: ${SHOTS}`);
  process.exit(failed.length ? 1 : 0);
})();
