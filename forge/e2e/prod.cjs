#!/usr/bin/env node
/**
 * Production check: tests the DEPLOYED site, not a local build.
 *
 *   node e2e/prod.cjs [--url https://ferrebeejayden.github.io/forge/] [--out DIR]
 *        [--devices iphone,pixel] [--keep DIR]          # first run: keep the profiles in DIR
 *   node e2e/prod.cjs --after-update DIR [--out DIR]     # after the next deploy: reopen them
 *   node e2e/prod.cjs --after-update DIR --resume        # the update prompt and Restart already passed
 *                                                        # in a run that stopped later: check the rest
 *
 * Static checks (HTTP): every precached file is served with the SHA-256 and size the service
 * worker expects; manifest, icons, CSP and meta tags; deep links and the 404 hand-off; the
 * portfolio root unchanged; no development-only URLs or placeholder settings in the shipped JS.
 *
 * Per device (Chromium phone emulation: iPhone 13, Pixel 7; NOT Safari and NOT a physical
 * phone): first load, service worker, Chromium installability, onboarding, viewport overflow on
 * every tab, workout logging with the rest timer, bundled food search, an Open Food Facts barcode
 * lookup, water, data kept across a full browser restart, offline use, finishing the workout,
 * and a full backup restored into a fresh profile.
 *
 * --keep DIR saves the browser profiles (and what they contain) so that, after the next deploy,
 * --after-update DIR can reopen them: the "Update ready" prompt must appear, Restart must switch
 * to the new build, and every workout, food and water entry must still be there.
 *
 * Writes <out>/prod-report.json and screenshots. The browser runs through HTTPS_PROXY if set.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium, devices, request } = require('playwright');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const AFTER = opt('after-update');
const RESUME = args.includes('--resume');
const OUT = path.resolve(opt('out', path.join(os.tmpdir(), 'forge-prod')));
const KEEP = opt('keep') ? path.resolve(opt('keep')) : AFTER ? path.resolve(AFTER) : null;
const STATE_FILE = KEEP && path.join(KEEP, 'state.json');
const saved = AFTER ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : null;
const APP = new URL(opt('url', saved ? saved.url : 'https://ferrebeejayden.github.io/forge/'));
if (!APP.pathname.endsWith('/')) APP.pathname += '/';
const ORIGIN = APP.origin;
const BASE = APP.pathname.replace(/\/$/, ''); // "/forge"
const U = (p = '') => ORIGIN + BASE + '/' + p.replace(/^\//, '');
const WANT = opt('devices', saved ? Object.keys(saved.devices).join(',') : 'iphone,pixel').split(',');
const PROXY = process.env.HTTPS_PROXY || process.env.https_proxy;
const DEVICES = {
  iphone: { label: 'iPhone 13 (Chromium emulation, not Safari)', opts: devices['iPhone 13'] },
  pixel: { label: 'Pixel 7 (Chromium emulation)', opts: devices['Pixel 7'] },
};
const BARCODE = '3017620422003'; // a well-known product in Open Food Facts
const PERSONA = { name: 'Prod Check', age: 30, ft: 5, inch: 10, weightLb: 180 };

fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
if (KEEP) fs.mkdirSync(KEEP, { recursive: true });

/** Release version the site serves (version.json), when it says. */
let SITE_VERSION = null;
const report = { url: APP.href, mode: AFTER ? 'after-update' : 'first-run', startedAt: new Date().toISOString(), proxy: !!PROXY, environment: 'Chromium phone emulation on Linux, through the session proxy. Not Safari/WebKit and not a physical phone.', checks: [], measurements: {} };
let failed = 0;

async function check(group, name, fn) {
  const t0 = Date.now();
  try {
    const detail = (await fn()) ?? '';
    report.checks.push({ group, name, ok: true, detail, ms: Date.now() - t0 });
    console.log(`  ✓ ${name}${detail ? ' — ' + detail : ''}`);
    return true;
  } catch (e) {
    failed++;
    const msg = String((e && e.message) || e)
      .split('\n')
      .slice(0, 4)
      .join(' | ');
    report.checks.push({ group, name, ok: false, detail: msg, ms: Date.now() - t0 });
    console.log(`  ✗ ${name} — ${msg}`);
    return false;
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// ───────────────────────────── page helpers (same conventions as journeys.cjs) ─────────────────────────────

const appReady = (page, timeout = 60_000) => page.waitForFunction(() => typeof window.__forgePersist === 'function', null, { timeout });
async function waitSaved(page, timeout = 20_000) {
  await page.waitForTimeout(250);
  await page.waitForFunction(
    () => {
      const p = window.__forgePersist && window.__forgePersist();
      return !!p && (p.status === 'saved' || p.status === 'idle');
    },
    null,
    { timeout },
  );
}
const btn = (page, name) => page.getByRole('button', { name, exact: true });
// The Welcome screen's first button: "Get started", or "Continue without an account" when the
// site is built with a backend and offers Create an account / Sign in as well.
const startBtn = (page) => page.getByRole('button', { name: /^(Get started|Continue without an account)$/ });
const vis = (loc) => loc.filter({ visible: true }).and(loc.page().locator(':not([inert] *)')).first();
async function text(page, re, timeout = 20_000) {
  const loc = vis(page.getByText(re));
  await loc.waitFor({ timeout });
  return (await loc.innerText()).trim();
}
async function tab(page, name) {
  await vis(page.getByRole('tab', { name, exact: true })).click();
  await page.waitForTimeout(400);
}
async function home(page) {
  await page.goto(U());
  await appReady(page);
  // "Edit Home" closes every Home since 1.3. 1.6 Homes follow the main goal, so water may not be on it.
  await vis(page.getByRole('button', { name: 'Edit Home', exact: true })).waitFor({ timeout: 30_000 });
}
/** The Health tab, with the water tile and its quick-add button. */
async function health(page) {
  await page.goto(U('health'));
  await appReady(page);
  await vis(page.getByRole('button', { name: /^Water / })).waitFor({ timeout: 30_000 });
}
const label = async (loc) => (await vis(loc).getAttribute('aria-label')) || '';
const waterLabel = (page) => label(page.getByRole('button', { name: /^Water / }));
/**
 * Amount and goal in a Home water label ("16 oz / 100 oz"). 1.3 reworded the label
 * ("Water 16 oz, Manual · Goal 100 oz" → "Water today 16 oz, goal 100 oz"), so the check
 * across an update compares what was logged, not the wording.
 */
const waterAmounts = (l) => ((l || '').match(/[\d.,]+\s*(?:fl oz|oz|ml|mL|L)\b/g) || []).join(' / ');
const metaBuild = (page) => page.evaluate(() => document.querySelector('meta[name="forge-build"]')?.getAttribute('content') ?? null);
const swVersion = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const c = navigator.serviceWorker && navigator.serviceWorker.controller;
        if (!c) return resolve(null);
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => resolve(e.data);
        c.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
        setTimeout(() => resolve(null), 4000);
      }),
  );
async function restLeft(page) {
  const loc = page.getByRole('button', { name: /^Rest .*?\d+:\d\d\. .*(Pause|Resume|Restart) timer$/ });
  if (!(await loc.count())) return null;
  const m = /(\d+):(\d\d)\./.exec((await loc.first().getAttribute('aria-label')) || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
const noOverflow = (page) => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
let shotN = 0;
const shot = (page, dev, name) => page.screenshot({ path: path.join(OUT, 'shots', `${dev}-${String(++shotN).padStart(2, '0')}-${name}.png`) }).catch(() => {});

function watch(page, sink) {
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (/^Failed to load resource/.test(m.text())) return; // reported by URL below
    sink.push(m.text());
  });
  page.on('pageerror', (e) => sink.push('pageerror: ' + String(e)));
  page.on('response', (r) => {
    if (r.status() < 400) return;
    // GitHub Pages answers a deep link with 404.html, which forwards to the app: expected.
    if (r.status() === 404 && r.request().isNavigationRequest() && new URL(r.url()).pathname.startsWith(BASE + '/')) return;
    sink.push(`${r.status()} ${r.url()}`);
  });
  page.on('requestfailed', (r) => {
    const f = r.failure()?.errorText || '';
    if (/ERR_ABORTED|ERR_INTERNET_DISCONNECTED/.test(f)) return; // navigations replaced / deliberate offline
    sink.push(`failed ${r.url()} ${f}`);
  });
}

async function launch(dir, key) {
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: true,
    ...DEVICES[key].opts,
    acceptDownloads: true,
    proxy: PROXY ? { server: PROXY, bypass: 'localhost,127.0.0.1' } : undefined,
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  return { ctx, page };
}

// ───────────────────────────── static checks ─────────────────────────────

/** Strings that would mean a development or placeholder setting shipped. */
const DEV = /localhost|127\.0\.0\.1|0\.0\.0\.0|example-project|\bexample\.(?:com|org)\b|YOUR_[A-Z_]{3,}|placeholder-|changeme|ngrok|exp:\/\/|:8081\b|:19000\b|http:\/\/(?!www\.w3\.org)[a-z0-9.-]+/gi;
/** Library internals that contain those strings but are not settings (context must match). */
const BENIGN = [
  /http:\/\/json-schema\.org/, // zod JSON-schema identifiers
  /new URL\([^)]*`http:\/\/hostname\//, // expo-router URL parsing
  /hostname:'localhost',path/, // expo-router linking fallback
  /"localhost"===\w&&\(\w=""\)/, // WHATWG URL parser
  /"\*\.supabase\.in"\),\w\.push\("localhost","127\.0\.0\.1"/, // supabase-js trace-propagation allowlist
  /='http:\/\/localhost:9999',\w='supabase\.auth\./, // supabase auth-js default (overridden when configured)
  /isValidDomain=function\(\w\)\{return'localhost'===\w\|\|/, // a domain validator accepting localhost
  /Open data project based on http:\/\/everkinetic\.com created by Greg Priday/, // the exercise images' README, quoted in Credits
];

async function staticChecks() {
  console.log(`\n▸ Static checks: ${APP.href}`);
  const api = await request.newContext({ proxy: PROXY ? { server: PROXY, bypass: 'localhost,127.0.0.1' } : undefined, ignoreHTTPSErrors: false });
  const get = async (url, o) => {
    const r = await api.get(url, { maxRedirects: 0, ...o });
    return { status: r.status(), headers: r.headers(), body: await r.body() };
  };
  let html = '';
  let build = null;
  let precache = [];

  await check('static', 'app shell: HTTPS, 200, build stamp, CSP and phone meta tags', async () => {
    const r = await get(U());
    // A local rehearsal (e2e/pagesServer.cjs) is plain http on localhost, which browsers treat as secure.
    assert(APP.protocol === 'https:' || APP.hostname === 'localhost', 'not served over HTTPS');
    assert(r.status === 200, `status ${r.status}`);
    html = r.body.toString('utf8');
    build = /<meta name="forge-build" content="([^"]+)"/.exec(html)?.[1];
    assert(build, 'no forge-build meta');
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1];
    assert(csp, 'no CSP meta');
    assert(!/'unsafe-eval'/.test(csp), 'CSP allows unsafe-eval');
    assert(/viewport-fit=cover/.test(html), 'viewport lacks viewport-fit=cover');
    assert(/rel="apple-touch-icon"/.test(html), 'no apple-touch-icon');
    assert(/rel="manifest"/.test(html), 'no manifest link');
    const connect = /connect-src ([^;]+)/.exec(csp)[1].trim();
    report.measurements.build = build;
    report.measurements.connectSrc = connect;
    report.measurements.backend = /supabase\.co/.test(connect) ? connect.split(' ').find((s) => /supabase\.co$/.test(s)) : 'not configured (local-only mode)';
    assert(!/example|localhost/.test(connect), `connect-src has a placeholder: ${connect}`);
    return `build ${build}; cache-control ${r.headers['cache-control']}; connect-src ${connect}`;
  });

  await check('static', 'manifest: standalone, scope and start_url under the app, PNG icons match their declared sizes, SVG icon valid', async () => {
    const href = /<link rel="manifest" href="([^"]+)"/.exec(html)[1];
    const r = await get(new URL(href, U()).href);
    assert(r.status === 200, `manifest status ${r.status}`);
    const m = JSON.parse(r.body.toString('utf8'));
    assert(m.display === 'standalone', `display ${m.display}`);
    assert(m.scope === BASE + '/' && m.start_url.startsWith(BASE + '/'), `scope ${m.scope}, start_url ${m.start_url}`);
    const sizes = [];
    for (const icon of m.icons) {
      const ir = await get(new URL(icon.src, new URL(href, U())).href);
      assert(ir.status === 200, `${icon.src}: ${ir.status}`);
      const b = ir.body;
      if (icon.type === 'image/svg+xml') {
        assert(/<svg[\s>]/.test(b.toString('utf8')), `${icon.src} is not an SVG`);
        sizes.push('svg');
        continue;
      }
      assert(b.slice(1, 4).toString() === 'PNG', `${icon.src} is not a PNG`);
      const w = b.readUInt32BE(16);
      const h = b.readUInt32BE(20);
      assert(icon.sizes === `${w}x${h}`, `${icon.src} declared ${icon.sizes}, actual ${w}x${h}`);
      sizes.push(`${w}${icon.purpose && icon.purpose !== 'any' ? ' ' + icon.purpose : ''}`);
    }
    assert(sizes.some((s) => s.startsWith('512')) && sizes.some((s) => s.startsWith('192')), `icons ${sizes}`);
    const touch = /<link rel="apple-touch-icon"[^>]*href="([^"]+)"/.exec(html)[1];
    const tr = await get(new URL(touch, U()).href);
    assert(tr.status === 200, `apple-touch-icon ${tr.status}`);
    return `"${m.short_name}", ${m.display}, scope ${m.scope}, icons ${sizes.join(', ')}, apple-touch-icon 200`;
  });

  await check('static', 'service worker: same build as the page; every precached file served with the expected SHA-256 and size', async () => {
    const r = await get(U('sw.js'));
    assert(r.status === 200, `sw.js ${r.status}`);
    const sw = r.body.toString('utf8');
    const swBuild = /const BUILD = "([^"]+)"/.exec(sw)[1];
    assert(swBuild === build, `sw.js build ${swBuild} ≠ page ${build}`);
    precache = JSON.parse(/const PRECACHE = (\[.*?\]);/s.exec(sw)[1]);
    const bad = [];
    let bytes = 0;
    const queue = [...precache];
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          const [p, h, n] = f;
          const fr = await get(U(p));
          bytes += fr.body.length;
          const sum = crypto.createHash('sha256').update(fr.body).digest('hex').slice(0, 32);
          if (fr.status !== 200 || sum !== h || fr.body.length !== n) bad.push(`${p || 'index.html'} (${fr.status}, ${fr.body.length}/${n} B)`);
          f.push(fr.body);
        }
      }),
    );
    assert(!bad.length, `broken or stale: ${bad.join(', ')}`);
    report.measurements.precache = { files: precache.length, bytes };
    return `${precache.length} files, ${(bytes / 1024 / 1024).toFixed(2)} MB, all match`;
  });

  await check('static', 'no development-only URLs, placeholder keys or source maps in the shipped files', async () => {
    const found = [];
    for (const [p, , , body] of precache) {
      if (!body || !(/\.(js|html|json|webmanifest|css)$/.test(p) || p === '')) continue;
      const t = body.toString('utf8');
      for (const m of t.matchAll(DEV)) {
        const ctx = t.slice(Math.max(0, m.index - 70), m.index + 60);
        if (BENIGN.some((re) => re.test(ctx))) continue;
        found.push(`${p || 'index.html'}: …${ctx.replace(/\s+/g, ' ')}…`);
      }
      if (/\/\/# sourceMappingURL=/.test(t)) found.push(`${p}: source map reference`);
    }
    assert(!found.length, found.slice(0, 5).join(' || '));
    return `${precache.filter(([p]) => /\.(js|html|json|webmanifest|css)$/.test(p) || p === '').length} text files scanned`;
  });

  await check('static', 'deep links: /forge redirects, unknown app paths get the 404 hand-off, other paths a plain 404', async () => {
    const noSlash = await get(ORIGIN + BASE);
    assert([301, 302].includes(noSlash.status) && (noSlash.headers.location || '').endsWith(BASE + '/'), `${BASE} → ${noSlash.status} ${noSlash.headers.location}`);
    const deep = await get(U('nutrition/search?date=2026-12-01'));
    const deepBody = deep.body.toString('utf8');
    assert(deep.status === 404 && deepBody.includes(`var B="${BASE}"`) && deepBody.includes('__route='), `deep link ${deep.status}, hand-off script ${deepBody.includes('__route=') ? 'present' : 'missing'}`);
    const other = await get(ORIGIN + '/no-such-page-' + Date.now());
    assert(other.status === 404, `other 404 ${other.status}`);
    return `${BASE} → ${noSlash.status} ${noSlash.headers.location}; deep link → 404.html with hand-off; other paths → plain 404`;
  });

  await check('static', 'no app source, docs or config published', async () => {
    const paths = ['package.json', 'app.json', '.env.example', 'src/app/_layout.tsx', 'docs/08-QA-REPORT.md', 'supabase/config.toml'];
    const leaked = [];
    for (const p of paths) if ((await get(U(p))).status === 200) leaked.push(p);
    for (const p of ['/.github/workflows/deploy-forge-pages.yml', '/forge/README.md']) if ((await get(ORIGIN + p)).status === 200) leaked.push(p);
    assert(!leaked.length, `served: ${leaked.join(', ')}`);
    return `${paths.length + 2} source/config paths → 404`;
  });

  const rootRepo = path.resolve(__dirname, '../../index.html');
  if (fs.existsSync(rootRepo) && BASE) {
    await check('static', 'portfolio root unchanged (byte-identical to the repository index.html)', async () => {
      const r = await get(ORIGIN + '/');
      assert(r.status === 200, `status ${r.status}`);
      assert(r.body.equals(fs.readFileSync(rootRepo)), 'root index.html differs from the repository copy');
      return `HTTP 200, ${r.body.length} bytes, identical`;
    });
  }
  await check('static', 'version.json names the same build (and the release version)', async () => {
    const r = await get(U('version.json'));
    assert(r.status === 200, `status ${r.status}`);
    const v = JSON.parse(r.body.toString('utf8'));
    assert(v.build === build, `version.json build ${v.build} ≠ page ${build}`);
    if (v.version) assert(/^\d+\.\d+\.\d+$/.test(v.version), `version "${v.version}"`);
    SITE_VERSION = v.version ?? null;
    report.version = SITE_VERSION;
    return `${v.version ? `version ${v.version}, ` : 'no version field (built before 1.1.0), '}build ${v.build}, commit ${String(v.commit).slice(0, 7)}`;
  });
  await api.dispose();
  return build;
}

// ───────────────────────────── first run, per device ─────────────────────────────

async function onboard(page) {
  await vis(startBtn(page)).click();
  await page.getByLabel('Name (optional)').fill(PERSONA.name);
  await btn(page, 'Continue').click();
  await vis(page.getByRole('tab', { name: 'Male', exact: true })).click();
  await page.getByLabel('Age', { exact: true }).fill(String(PERSONA.age));
  await page.getByLabel('Height, feet').fill(String(PERSONA.ft));
  await page.getByLabel('Height, inches').fill(String(PERSONA.inch));
  await page.getByLabel('Current weight').fill(String(PERSONA.weightLb));
  await btn(page, 'Continue').click();
  // The deployed site may run the earlier setup (goal radios, activity list, "Start training")
  // or the current one (goal tiles, work day, an appearance step, "Get started").
  const tile = page.getByRole('checkbox', { name: /^Muscle building/ });
  const current = await vis(tile)
    .waitFor({ timeout: 5000 })
    .then(
      () => true,
      () => false,
    );
  if (current) await vis(tile).click();
  else await vis(page.getByRole('radio', { name: /^Muscle building/ })).click();
  await btn(page, 'Continue').click();
  // The short setup (daily activity, then the look; the app tour opens on Home afterwards).
  const short = await vis(page.getByText('Your daily activity', { exact: true }))
    .waitFor({ timeout: 5000 })
    .then(
      () => true,
      () => false,
    );
  if (short) {
    await vis(btn(page, '3 sessions a week')).click();
    await vis(btn(page, '60 minutes')).click();
    // Effort is asked for cardio sessions only (usesEffort); with the default session type it isn't.
    {
      const effort = vis(page.getByRole('radio', { name: /^Moderate/ }));
      if (await effort.waitFor({ timeout: 1500 }).then(() => true, () => false)) await effort.click();
    }
    await vis(page.getByRole('button', { name: /^Desk:/ })).click();
    await page.getByLabel('Average daily steps').fill('7000');
    await btn(page, 'Continue').click();
    await text(page, 'Pick a look');
    await btn(page, 'Get started').click();
    await page.waitForURL((u) => !/onboarding/.test(u.pathname), { timeout: 30_000 });
    const skip = btn(page, 'Skip the tour');
    await vis(skip).waitFor({ timeout: 15_000 });
    await skip.click();
    await skip.waitFor({ state: 'hidden', timeout: 5_000 });
    return;
  }
  await vis(page.getByRole('tab', { name: 'Intermediate', exact: true })).click();
  if (current) {
    const gym = btn(page, 'Commercial gym');
    if ((await gym.getAttribute('aria-pressed')) !== 'true') await gym.click();
  } else {
    const gymBox = page.getByRole('checkbox', { name: /^Commercial gym/ });
    if ((await gymBox.getAttribute('aria-checked')) !== 'true') await gymBox.click();
  }
  await btn(page, 'Continue').click();
  if (current) await vis(page.getByRole('button', { name: /^Desk:/ })).click();
  else await vis(page.getByRole('radio', { name: /^Lightly active/ })).click();
  await btn(page, 'Continue').click(); // current: right now; earlier: lifestyle
  await btn(page, 'Continue').click(); // current: food & sleep; earlier: food
  await btn(page, 'Continue').click(); // current: appearance; earlier: sleep
  await text(page, 'Your starting plan');
  await btn(page, current ? 'Get started' : 'Start training').click();
  await page.waitForURL((u) => !/onboarding/.test(u.pathname), { timeout: 30_000 });
}

async function deviceFirstRun(key, build) {
  const dev = DEVICES[key];
  console.log(`\n▸ ${dev.label}`);
  const udd = KEEP ? path.join(KEEP, key) : path.join(OUT, 'profiles', key);
  fs.rmSync(udd, { recursive: true, force: true });
  const errors = [];
  let { ctx, page } = await launch(udd, key);
  watch(page, errors);
  const st = {};
  const g = key;

  await check(g, 'first load: Welcome screen, no errors', async () => {
    const t0 = Date.now();
    const res = await page.goto(U());
    assert(res.status() === 200, `status ${res.status()}`);
    await appReady(page);
    await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
    await vis(startBtn(page)).waitFor({ timeout: 30_000 });
    const ms = Date.now() - t0;
    const fcp = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null);
    (report.measurements.firstLoad ??= {})[key] = { welcomeVisibleMs: ms, fcpMs: fcp && Math.round(fcp) };
    await shot(page, key, 'welcome');
    // With a backend, the Welcome offers all three first-launch choices.
    const accounts = (await startBtn(page).first().innerText()).trim() !== 'Get started';
    if (accounts) for (const b of ['Create an account', 'Sign in']) assert(await btn(page, b).isVisible(), `"${b}" missing next to "Continue without an account"`);
    assert(!errors.length, errors.join(' | '));
    return `Welcome visible ${ms} ms after navigation (FCP ${Math.round(fcp)} ms), cold cache over the network; ${accounts ? 'Create an account, Sign in and Continue without an account offered' : 'no account options (no backend configured)'}`;
  });

  await check(g, 'service worker: active, controls the app, whole app precached', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await appReady(page);
    const v = await swVersion(page);
    assert(v && v.build === build, `controller version ${JSON.stringify(v)}`);
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).scope);
    assert(new URL(scope).pathname === BASE + '/', `scope ${scope}`);
    const n = await page.evaluate(async (b) => {
      const c = await caches.open('forge-precache-' + b);
      return (await c.keys()).length;
    }, build);
    assert(n === report.measurements.precache.files, `${n} cached of ${report.measurements.precache.files}`);
    return `build ${v.build}, scope ${scope}, ${n} files in forge-precache-${build}`;
  });

  await check(g, 'installable (Chromium criteria): manifest parsed, no installability errors', async () => {
    const cdp = await ctx.newCDPSession(page);
    const m = await cdp.send('Page.getAppManifest');
    const inst = await cdp.send('Page.getInstallabilityErrors');
    await cdp.detach();
    assert(!m.errors.length, `manifest errors ${JSON.stringify(m.errors)}`);
    assert(!inst.installabilityErrors.length, JSON.stringify(inst.installabilityErrors));
    return key === 'iphone' ? 'no errors (iPhone itself uses Share → Add to Home Screen, checked on the device)' : 'no errors: Chrome can offer Install app';
  });

  await check(g, 'onboarding completes and Home shows the plan', async () => {
    await onboard(page);
    await vis(page.getByRole('button', { name: 'Edit Home', exact: true })).waitFor({ timeout: 30_000 });
    await waitSaved(page);
    await shot(page, key, 'home');
    // A new install has nothing to catch up on and nothing to back up yet.
    assert(!(await page.getByLabel(/^What's new in Forge/).count()), '"What\'s new" shown to a brand-new install');
    assert(!(await page.getByLabel('Backup reminder').count()), 'backup reminder shown to a brand-new install');
    // The calorie target is on Nutrition.
    await page.goto(U('nutrition'));
    await appReady(page);
    const nut = await label(page.getByLabel(/^0 of [\d,]+ kcal eaten/));
    await page.goto(U());
    await appReady(page);
    return `Home ready; Nutrition: ${nut}; no "What's new" or backup reminder for a new install`;
  });

  if (SITE_VERSION)
    await check(g, 'Profile shows the version and build', async () => {
      await tab(page, 'Profile');
      const line = `Forge ${SITE_VERSION} · build ${build}`;
      await vis(page.getByText(line, { exact: true })).waitFor({ timeout: 15_000 });
      await tab(page, 'Home');
      return line;
    });

  await check(g, 'mobile viewport: no sideways scrolling on any tab', async () => {
    const out = [];
    for (const t of ['Home', 'Training', 'Nutrition', 'Health', 'Profile']) {
      await tab(page, t);
      await page.waitForTimeout(500);
      const o = await noOverflow(page);
      assert(o.sw <= o.iw + 1, `${t}: content ${o.sw}px wide in a ${o.iw}px viewport`);
      await shot(page, key, `tab-${t.toLowerCase()}`);
      out.push(t);
    }
    const vp = page.viewportSize();
    return `${vp.width}×${vp.height}: ${out.join(', ')} fit`;
  });

  await check(g, 'deep link opens the right screen inside the installed app', async () => {
    const day = new Date().toISOString().slice(0, 10);
    await page.goto(U(`nutrition/search?date=${day}`));
    await appReady(page);
    await vis(page.getByLabel('Search foods')).waitFor({ timeout: 30_000 });
    const u = new URL(page.url());
    assert(u.pathname === BASE + '/nutrition/search' && !u.search.includes('__route'), `landed on ${u.pathname}${u.search}`);
    await page.goto(U('progress'));
    await appReady(page);
    await page.waitForURL((x) => x.pathname === BASE + '/progress', { timeout: 30_000 });
    await vis(page.getByText(/Progress/)).waitFor({ timeout: 30_000 });
    return `${BASE}/nutrition/search?date=${day} → food search; ${BASE}/progress → Progress`;
  });

  await check(g, 'workout: start, add an exercise, log a set; rest timer counts down', async () => {
    // Freestyle workout is on Training since 1.3.0 (it was on Home before).
    await page.goto(U('training'));
    await appReady(page);
    await vis(page.getByText(/^(Empty|Freestyle) workout$/)).click();
    await page.waitForURL(/\/workout/);
    await vis(page.getByText('Add exercises', { exact: true })).click();
    await page.getByLabel('Search exercises').fill('bench press');
    await vis(page.getByText('Bench Press (Barbell)', { exact: true })).click();
    await btn(page, 'Add 1').click();
    await vis(page.getByLabel(/^Set 1 weight in /)).fill('135');
    await vis(page.getByLabel('Set 1 reps', { exact: true })).fill('8');
    await vis(page.getByRole('checkbox', { name: 'Complete Set 1', exact: true })).click();
    await text(page, /\b1\/3 sets/);
    const a = await restLeft(page);
    await page.waitForTimeout(3000);
    const b = await restLeft(page);
    assert(a != null && b != null && b < a, `rest timer ${a} → ${b}`);
    await vis(page.getByLabel(/^Set 2 weight in /)).fill('135');
    await vis(page.getByLabel('Set 2 reps', { exact: true })).fill('7');
    await waitSaved(page);
    await shot(page, key, 'workout');
    return `Bench Press 135 lb × 8 ticked; rest ${a}s → ${b}s three seconds later; set 2 typed (135 × 7), not ticked`;
  });

  await check(g, 'food: bundled database search and logging', async () => {
    await page.getByLabel('Minimise workout').click();
    // Minimise goes back in history; let it land before navigating, or the two navigations race.
    await page.waitForURL((u) => !u.pathname.startsWith(BASE + '/workout'), { timeout: 30_000 });
    await page.goto(U('nutrition'));
    await appReady(page);
    await vis(page.getByText(/^(Search food|Log food)$/)).click();
    await page.waitForURL(/\/nutrition\/search/);
    await page.getByLabel('Search foods').fill('banana');
    const log = vis(page.getByRole('button', { name: /^Log .* of Bananas, raw$/ }));
    await log.waitFor({ timeout: 20_000 });
    const n = await page.getByRole('button', { name: /^Log .* of / }).count();
    await log.click();
    await waitSaved(page);
    await page.goto(U('nutrition'));
    await appReady(page);
    await text(page, 'Bananas, raw');
    await shot(page, key, 'food-log');
    return `"banana": ${n} results; Bananas, raw logged`;
  });

  await check(g, 'food: barcode lookup on Open Food Facts (typed barcode)', async () => {
    await page.goto(U('nutrition/scan'));
    await appReady(page);
    await vis(page.getByLabel('Barcode number')).fill(BARCODE);
    await vis(btn(page, 'Look up')).click();
    await text(page, /Found on Open Food Facts/, 30_000);
    await shot(page, key, 'barcode');
    return `${BARCODE} found (only the barcode number is sent)`;
  });

  await check(g, 'water: add a glass on the Health tab', async () => {
    await health(page);
    const before = await waterLabel(page);
    await vis(page.getByRole('button', { name: /^Add .* of water$/ })).click();
    await page.waitForFunction((b) => {
      const el = [...document.querySelectorAll('[aria-label^="Water "]')].find((e) => e.offsetParent);
      return el && el.getAttribute('aria-label') !== b;
    }, before);
    await waitSaved(page);
    st.water = await waterLabel(page);
    return `${before} → ${st.water}`;
  });

  await check(g, 'data kept after closing and relaunching the browser', async () => {
    await ctx.close();
    ({ ctx, page } = await launch(udd, key));
    watch(page, errors);
    await health(page);
    const w = await waterLabel(page);
    assert(w === st.water, `water ${w}, expected ${st.water}`);
    await page.goto(U('workout'));
    await appReady(page);
    await text(page, /\b1\/3 sets/, 30_000);
    const w2 = await vis(page.getByLabel(/^Set 2 weight in /)).inputValue();
    const r2 = await vis(page.getByLabel('Set 2 reps', { exact: true })).inputValue();
    assert(w2 === '135' && r2 === '7', `set 2 came back as ${w2} × ${r2}`);
    await page.goto(U('nutrition'));
    await appReady(page);
    await text(page, 'Bananas, raw');
    return `workout in progress (1/3 sets, set 2 still 135 × 7), banana and ${w} all there`;
  });

  await check(g, 'offline: app opens, every tab works, a change made offline is kept', async () => {
    await ctx.setOffline(true);
    await page.goto(U()).catch(() => {});
    await appReady(page);
    await vis(page.getByRole('button', { name: 'Edit Home', exact: true })).waitFor({ timeout: 30_000 });
    for (const t of ['Training', 'Nutrition', 'Profile', 'Home', 'Health']) await tab(page, t);
    await vis(page.getByRole('button', { name: /^Water / })).waitFor({ timeout: 30_000 });
    const before = await waterLabel(page);
    await vis(page.getByRole('button', { name: /^Add .* of water$/ })).click();
    await page.waitForTimeout(800);
    await waitSaved(page);
    st.water = await waterLabel(page);
    assert(st.water !== before, 'water did not change offline');
    await page.reload().catch(() => {});
    await appReady(page);
    await vis(page.getByRole('button', { name: /^Water / })).waitFor({ timeout: 30_000 });
    const after = await waterLabel(page);
    await shot(page, key, 'offline-health');
    await ctx.setOffline(false);
    assert(after === st.water, `after offline reload ${after}, expected ${st.water}`);
    return `network off: all 5 tabs open; water ${before} → ${after}, kept after an offline reload`;
  });

  await check(g, 'finish the workout; it appears in history', async () => {
    await page.goto(U('workout'));
    await appReady(page);
    await vis(btn(page, 'Finish')).click();
    await vis(btn(page, 'Log 1 and finish')).click();
    await page.waitForURL(/\/workout\/summary/, { timeout: 30_000 });
    await text(page, 'Workout complete');
    await shot(page, key, 'summary');
    // 1.1 says "Done"; 1.2 says "Finish and save".
    await vis(page.getByRole('button', { name: /^(Done|Finish and save)$/ })).click();
    await page.waitForURL((u) => !/\/workout/.test(u.pathname), { timeout: 30_000 });
    await waitSaved(page);
    const resume = await page.getByRole('button', { name: /^Resume/ }).count();
    assert(resume === 0, 'a workout is still in progress');
    return '2 sets logged; summary shown; nothing left in progress';
  });

  let backupFile = null;
  await check(g, 'backup: Full backup (JSON) downloads with the workout, food and water', async () => {
    await home(page);
    await tab(page, 'Profile');
    await vis(page.getByRole('button', { name: /^Export & import/ })).click();
    const dl = page.waitForEvent('download');
    await vis(page.getByRole('button', { name: /^Full backup \(JSON\)/ })).click();
    const d = await dl;
    backupFile = path.join(OUT, `${key}-${d.suggestedFilename()}`);
    await d.saveAs(backupFile);
    const b = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
    const live = (t) => (b.tables[t] || []).filter((r) => r.deleted_at == null);
    const w = live('workout_sessions').length;
    const f = live('food_entries').length;
    const sets = live('sets').length;
    assert(w === 1 && f >= 1 && sets >= 2, `${w} workouts, ${sets} sets, ${f} food entries`);
    st.backup = { workouts: w, sets, food: f };
    return `${d.suggestedFilename()} (${Math.round(fs.statSync(backupFile).size / 1024)} KB): ${w} workout, ${sets} sets, ${f} food entries`;
  });

  await check(g, 'restore: a fresh browser profile restores the backup from the Welcome screen', async () => {
    const dir = path.join(OUT, 'profiles', key + '-restored');
    fs.rmSync(dir, { recursive: true, force: true });
    const r = await launch(dir, key);
    const p2 = r.page;
    const e2 = [];
    watch(p2, e2);
    try {
      await p2.goto(U());
      await appReady(p2);
      await p2.waitForURL(/\/onboarding/, { timeout: 30_000 });
      const chooser = p2.waitForEvent('filechooser');
      await vis(p2.getByRole('button', { name: /Restore from a backup/ })).click();
      await (await chooser).setFiles(backupFile);
      await text(p2, 'Restore backup?');
      await vis(btn(p2, 'Restore')).click();
      await p2.waitForURL((u) => !/onboarding/.test(u.pathname), { timeout: 30_000 });
      await vis(p2.getByRole('button', { name: 'Edit Home', exact: true })).waitFor({ timeout: 30_000 });
      await health(p2);
      const w = await waterLabel(p2);
      assert(w === st.water, `water ${w}, expected ${st.water}`);
      await p2.goto(U('nutrition'));
      await appReady(p2);
      await text(p2, 'Bananas, raw');
      await shot(p2, key, 'restored-home');
      await waitSaved(p2);
      assert(!e2.length, e2.join(' | '));
      return `Health: ${w}; banana in today's food log`;
    } finally {
      await r.ctx.close();
    }
  });

  await check(g, 'no console errors or failed requests during the run', async () => {
    assert(!errors.length, errors.slice(0, 5).join(' | '));
    return 'none';
  });

  await waitSaved(page).catch(() => {});
  await ctx.close();
  return { profile: udd, build, water: st.water, backup: st.backup };
}

// ───────────────────────────── after the next deploy ─────────────────────────────

async function deviceAfterUpdate(key, before, newBuild) {
  const dev = DEVICES[key];
  console.log(`\n▸ ${dev.label}: reopening the profile from build ${before.build}`);
  const errors = [];
  let { ctx, page } = await launch(before.profile, key);
  watch(page, errors);
  const g = key + '-update';

  if (RESUME)
    await check(g, 'reopened on the new build (the update prompt and Restart passed in an earlier run)', async () => {
      await home(page);
      const now = await metaBuild(page);
      assert(now === newBuild, `opened ${now}, expected ${newBuild}`);
      return `on ${now}`;
    });
  else {
  await check(g, 'reopening keeps the installed version and offers "Update ready"', async () => {
    await home(page);
    const was = await metaBuild(page);
    // Until Restart the page stays on the build installed in this profile. That is the build kept
    // with it, or a later one if an earlier --after-update run already updated the profile.
    assert(was && was !== newBuild, `opened ${was}: switched to ${newBuild} before Restart`);
    await vis(page.getByLabel('Update ready')).waitFor({ timeout: 60_000 });
    await shot(page, key, 'update-ready');
    return `still ${was}${was === before.build ? '' : ` (kept on ${before.build}, updated by an earlier run)`}; pill shown for ${newBuild}`;
  });

  await check(g, 'Restart switches to the new build', async () => {
    const nav = page.waitForEvent('framenavigated', { timeout: 30_000 });
    await vis(page.getByLabel('Update ready').getByText('Restart', { exact: true })).click();
    const warn = page.getByText('Restart now', { exact: true });
    if (await warn.isVisible().catch(() => false)) await warn.click();
    await nav;
    await appReady(page);
    await page.waitForFunction((b) => document.querySelector('meta[name="forge-build"]')?.getAttribute('content') === b, newBuild, { timeout: 30_000 });
    const v = await swVersion(page);
    assert(v && v.build === newBuild, `service worker ${JSON.stringify(v)}`);
    const old = await page.evaluate(async (b) => (await caches.keys()).includes('forge-precache-' + b), before.build);
    return `page and service worker on ${newBuild}; old cache ${old ? 'still present' : 'removed'}`;
  });
  }

  await check(g, 'every workout, food and water entry is still there', async () => {
    // The backup first: it holds every entry, whatever day it was logged on.
    await home(page);
    await tab(page, 'Profile');
    await vis(page.getByRole('button', { name: /^Export & import/ })).click();
    const dl = page.waitForEvent('download');
    await vis(page.getByRole('button', { name: /^Full backup \(JSON\)/ })).click();
    const d = await dl;
    const f = path.join(OUT, `${key}-after-update-${d.suggestedFilename()}`);
    await d.saveAs(f);
    const b = JSON.parse(fs.readFileSync(f, 'utf8'));
    const live = (t) => (b.tables[t] || []).filter((r) => r.deleted_at == null);
    const now = { workouts: live('workout_sessions').length, sets: live('sets').length, food: live('food_entries').length };
    assert(JSON.stringify(now) === JSON.stringify(before.backup), `before ${JSON.stringify(before.backup)}, after ${JSON.stringify(now)}`);
    // Read on the Health tab: an untouched 1.5 Home moves to the 1.6 layout, which keeps water on Health.
    await health(page);
    const w = await waterLabel(page);
    const [amount, goal] = waterAmounts(before.water).split(' / ');
    let where;
    if (waterAmounts(w) === waterAmounts(before.water)) {
      // Checked on the day the profile was saved: today's tile and food log show the entries.
      await page.goto(U('nutrition'));
      await appReady(page);
      await text(page, 'Bananas, raw');
      where = `${w}; banana in today's food log`;
    } else {
      // Checked on a later day: today's tile starts empty, so find the entries on the day they were logged.
      const today = await page.evaluate(() => {
        const t = new Date();
        return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
      });
      assert(waterAmounts(w).split(' / ').pop() === goal, `water goal ${w}, expected ${before.water}`);
      const ml = {};
      for (const r of live('hydration_logs')) ml[r.date] = (ml[r.date] || 0) + r.amount_ml;
      const oz = Number(amount.replace(/[^\d.]/g, ''));
      assert(/\boz$/.test(amount), `expected an amount in oz, got ${amount}`);
      const day = Object.keys(ml).find((x) => x < today && Math.round(ml[x] / 29.5735295625) === oz);
      assert(day, `no earlier day with ${amount} of water: ${JSON.stringify(ml)} (today ${today}, tile ${w})`);
      assert(live('food_entries').some((r) => r.date === day && /^Bananas, raw/.test(r.name)), `no banana on ${day}`);
      where = `${amount} of water and the banana kept on ${day}, when they were logged; today's tile reads "${w}"`;
    }
    await shot(page, key, 'after-update');
    return `${where}; ${now.workouts} workout, ${now.sets} sets, ${now.food} food entries, same as before the update`;
  });

  if (SITE_VERSION && RESUME)
    await check(g, '"What\'s new" stays dismissed (it was shown and dismissed in the earlier run), Profile shows the new version', async () => {
      await home(page);
      await vis(page.getByRole('button', { name: 'Edit Home', exact: true })).waitFor({ timeout: 30_000 });
      assert(!(await page.getByLabel(`What's new in Forge ${SITE_VERSION}`).count()), '"What\'s new" came back after dismissing it');
      await tab(page, 'Profile');
      const line = `Forge ${SITE_VERSION} · build ${newBuild}`;
      await vis(page.getByText(line, { exact: true })).waitFor({ timeout: 15_000 });
      return `not shown again; Profile: ${line}`;
    });
  else if (SITE_VERSION)
    await check(g, 'after the update: Home says what is new once, Profile shows the new version', async () => {
      await home(page);
      const card = page.getByLabel(`What's new in Forge ${SITE_VERSION}`);
      await vis(card).waitFor({ timeout: 15_000 });
      await shot(page, key, 'whats-new');
      await vis(page.getByLabel("Dismiss what's new")).click();
      await card.waitFor({ state: 'detached', timeout: 10_000 });
      await waitSaved(page);
      await page.reload();
      await appReady(page);
      await vis(page.getByRole('button', { name: 'Edit Home', exact: true })).waitFor({ timeout: 30_000 });
      assert(!(await card.count()), '"What\'s new" came back after dismissing it');
      await tab(page, 'Profile');
      const line = `Forge ${SITE_VERSION} · build ${newBuild}`;
      await vis(page.getByText(line, { exact: true })).waitFor({ timeout: 15_000 });
      return `"What's new in Forge ${SITE_VERSION}" shown, dismissed, stays dismissed; Profile: ${line}`;
    });

  await check(g, 'no console errors or failed requests', async () => {
    assert(!errors.length, errors.slice(0, 5).join(' | '));
    return 'none';
  });
  await waitSaved(page).catch(() => {});
  await ctx.close();
}

// ───────────────────────────── main ─────────────────────────────

(async () => {
  const t0 = Date.now();
  const build = await staticChecks();
  if (AFTER) {
    report.previousBuild = Object.values(saved.devices)[0]?.build;
    assert(build !== report.previousBuild, `the site still serves ${build}; deploy a new build first`);
    for (const key of WANT) await deviceAfterUpdate(key, saved.devices[key], build);
  } else {
    const state = { url: APP.href, devices: {} };
    for (const key of WANT) state.devices[key] = await deviceFirstRun(key, build);
    if (KEEP) fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  }
  report.finishedAt = new Date().toISOString();
  report.passed = report.checks.filter((c) => c.ok).length;
  report.total = report.checks.length;
  fs.writeFileSync(path.join(OUT, 'prod-report.json'), JSON.stringify(report, null, 2));
  console.log(`\n${report.passed}/${report.total} passed in ${Math.round((Date.now() - t0) / 1000)} s. Report: ${path.join(OUT, 'prod-report.json')}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
