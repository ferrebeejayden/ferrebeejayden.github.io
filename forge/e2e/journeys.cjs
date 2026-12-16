#!/usr/bin/env node
/**
 * Forge user journeys, end to end: one continuous story per device, driven through the UI
 * (taps and typing, never the database), asserting on what the screen shows.
 *
 *   node e2e/journeys.cjs --out DIR [--keep-build DIR]
 *        [--devices iphone,pixel] [--port 8321] [--dsf 1|2] [--curate DIR]
 *        [--checkpoints] [--from N] [--to N]
 *
 *   --keep-build DIR  build the social-stub PWA into DIR (or reuse it if it is there) and keep it.
 *                     Without it the build goes to DIR/.build under --out and is deleted at the end.
 *   --dsf             device scale factor for screenshots (1 to look at, 2 for docs).
 *   --curate DIR      also save each journey's key screenshot as JPEG (q80) to DIR/<device>-NN-name.jpg.
 *   --checkpoints     copy the browser profiles after every journey; --from N resumes from them.
 *
 * Output: DIR/journeys.json (per device and journey: pass/fail, what was asserted, screenshot)
 * and DIR/<device>/NN-name.png.
 *
 * DEVICES ARE CHROMIUM MOBILE EMULATION, NOT PHYSICAL PHONES. "iphone" is Chromium with the
 * iPhone 13 viewport, touch, user agent and safe-area insets; it is not Safari/WebKit. "pixel"
 * is Chromium with the Pixel 7 profile, which is close to Chrome on Android but is not a phone
 * either. Add to Home Screen on iOS, OS-level process kills and real storage eviction need a
 * physical device (see the manual steps written into journeys.json).
 *
 * Story (America/New_York, the clock is moved with Playwright's clock API):
 *   Mon Nov 16 2026 — onboarding, gym + machine, Push template, first workout with every way of
 *                     losing the page (reload, tab closed, browser process killed, browser closed,
 *                     offline reload), finish.
 *   Thu Nov 19      — repeat Push: previous sets, machine + setup, progression; evening food,
 *                     water, steps, sleep, weight. Fri–Thu: copy meals, weigh in daily.
 *   Fri Nov 27      — weekly check-in; export, restore into a fresh browser profile; share the
 *                     template with a friend (second browser, shared in-memory social world);
 *                     installability and offline cold start.
 *
 * The social backend is the in-memory world from src/features/social/memoryApi.ts, compiled
 * here and shared by both browsers through page.exposeBinding (build made with
 * EXPO_PUBLIC_SOCIAL_STUB=1, which reads globalThis.__FORGE_SOCIAL_API__). The real Supabase
 * path is not exercised here; its row-level security runs against PostgreSQL in `npm run test:db`.
 *
 * Checks that e2e/pwa.spec.cjs already makes (update flow, two tabs, renderer crash, large
 * databases, deep links through 404.html) are referenced, not repeated.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execSync } = require('child_process');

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
const OUT = path.resolve(opt('out', path.join(os.tmpdir(), 'forge-journeys')));
const KEEP_BUILD = opt('keep-build');
const BUILD_DIR = path.resolve(KEEP_BUILD || path.join(OUT, '.build'));
const PORT = Number(opt('port', 8321));
const DSF = Number(opt('dsf', 1));
const CURATE = opt('curate') ? path.resolve(opt('curate')) : null;
const WANT = opt('devices', 'iphone,pixel').split(',');
const FROM = Number(opt('from', 1));
const TO = Number(opt('to', 14));
const CHECKPOINTS = args.includes('--checkpoints') || FROM > 1;
fs.mkdirSync(OUT, { recursive: true });
if (CURATE) fs.mkdirSync(CURATE, { recursive: true });

// ───────────────────────────── build + server ─────────────────────────────

function run(cmd, argv, env = process.env) {
  console.log(`$ ${cmd} ${argv.join(' ')}`);
  const r = spawnSync(cmd, argv, { cwd: FORGE, env, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} failed (${r.status})`);
}

/** A Pages artifact of a web build made with EXPO_PUBLIC_SOCIAL_STUB=1 (see the header). */
function ensureSite() {
  const site = path.join(BUILD_DIR, 'site');
  const marker = path.join(BUILD_DIR, 'social-stub.txt');
  if (fs.existsSync(path.join(site, 'forge', 'sw.js')) && fs.existsSync(marker)) return site;
  fs.mkdirSync(BUILD_DIR, { recursive: true });
  const env = { ...process.env, EXPO_PUBLIC_SOCIAL_STUB: '1' };
  const dist = path.join(BUILD_DIR, 'dist');
  run('node', ['scripts/build-pwa.mjs', '--base', '/forge', '--out', dist], env);
  run('node', ['scripts/assemble-pages.mjs', '--repo', REPO, '--app', dist, '--out', site, '--base', '/forge'], env);
  fs.writeFileSync(marker, 'Built with EXPO_PUBLIC_SOCIAL_STUB=1 by e2e/journeys.cjs\n');
  return site;
}

const SITE = ensureSite();
const BUILD = JSON.parse(fs.readFileSync(path.join(SITE, 'forge', 'version.json'), 'utf8')).build;
const server = createPagesServer({ root: SITE, port: PORT });
const U = `${server.url}/forge/`;
let serverUp = false;
async function up() {
  if (!serverUp) await server.start();
  serverUp = true;
}
async function down() {
  if (serverUp) await server.stop();
  serverUp = false;
}

// ───────────────────────────── story data ─────────────────────────────

/** Story time: day 0 is Monday Nov 16 2026, America/New_York (EST, UTC−5). */
const at = (day, hm) => Date.parse(`2026-11-${String(16 + day).padStart(2, '0')}T${hm}:00-05:00`);
const USER = { name: 'Jordan', age: 32, ft: 5, inch: 11, weightLb: 185, targetLb: 192, steps: 8000, bed: '23:00', wake: '06:30' };
const GYM = 'Iron Works';
const MACHINE = 'Matrix Chest Press';
const EX = { bench: 'Bench Press (Barbell)', cp: 'Chest Press (Machine)', sp: 'Seated Shoulder Press (Dumbbell)', pd: 'Rope Pushdown (Cable)' };
const PICK = [
  ['bench press', EX.bench],
  ['chest press machine', EX.cp],
  ['seated shoulder press dumbbell', EX.sp],
  ['rope pushdown', EX.pd],
];
/** Working sets of the first workout (lb × reps). Warm-ups come from "Add warm-up sets". */
const W1 = {
  bench: [
    [135, 8],
    [135, 8],
    [135, 7],
  ],
  cp: [
    [130, 12],
    [130, 12],
    [130, 12],
  ],
  sp: [
    [50, 10],
    [50, 9],
    [50, 8],
  ],
  pd: [
    [60, 15],
    [60, 14],
    [60, 12],
  ],
};
const WARMUPS = [
  [45, 10],
  [70, 10],
  [95, 5],
];
/** Volume counts working sets only; dumbbell weights are per dumbbell (×2). */
const VOLUME_1 = W1.bench.concat(W1.cp, W1.pd).reduce((s, [w, r]) => s + w * r, 0) + W1.sp.reduce((s, [w, r]) => s + 2 * w * r, 0);
/** Food on Thu Nov 19 (USDA per-100 g values in the bundled database) + one quick add. */
const FOODS = [
  ['Breakfast', 'oats regular quick dry', 'Cereals, oats, regular and quick, not fortified, dry', 80, 379],
  ['Breakfast', 'banana raw', 'Bananas, raw', 120, 89],
  ['Breakfast', 'greek yogurt plain nonfat', 'Yogurt, Greek, plain, nonfat', 200, 59],
  ['Lunch', 'chicken breast roasted', 'Chicken, breast, meat only, cooked, roasted', 200, 165],
  ['Lunch', 'rice white long-grain cooked', 'Rice, white, long-grain, cooked', 250, 130],
  ['Lunch', 'broccoli cooked boiled', 'Broccoli, cooked, boiled, drained, without salt', 150, 35],
  ['Dinner', 'salmon atlantic farmed cooked', 'Fish, salmon, Atlantic, farmed, cooked', 200, 206],
  ['Dinner', 'rice white long-grain cooked', 'Rice, white, long-grain, cooked', 200, 130],
  ['Snacks', 'peanut butter smooth without salt', 'Peanut butter, smooth style, without salt', 40, 598],
];
const SHAKE = { name: 'Protein shake', kcal: 300, protein: 50 };
const DAY_KCAL = Math.round(FOODS.reduce((s, f) => s + (f[3] * f[4]) / 100, 0)) + SHAKE.kcal;
const ENTRIES_PER_DAY = FOODS.length + 1;
/** Morning weigh-ins, Thu Nov 19 (day 3) … Thu Nov 26 (day 10). */
const WEIGHTS = { 3: 185.4, 4: 185.2, 5: 185.6, 6: 185.8, 7: 185.6, 8: 186.0, 9: 186.2, 10: 186.0 };

// ───────────────────────────── reporting ─────────────────────────────

const report = {
  generatedAt: new Date().toISOString(),
  build: BUILD,
  environment: 'Chromium mobile emulation (Playwright, headless Chromium) on Linux: viewport, touch, user agent and safe-area insets of the named phones. NOT physical devices and NOT Safari/WebKit.',
  playwright: (() => {
    try {
      return require('playwright/package.json').version;
    } catch {
      return null;
    }
  })(),
  story: 'Mon 2026-11-16 → Fri 2026-11-27, America/New_York, clock moved with Playwright clock API',
  devices: {},
  journeys: [],
  limitations: [
    'All devices are Chromium mobile emulation on Linux (viewport, touch, user agent, safe-area insets). There is no WebKit/Safari engine here, so iOS storage rules, Safari layout quirks and the iOS Home Screen app container are not covered.',
    'J5 "browser killed" sends SIGKILL to the Chromium process group, so no pagehide/unload handler runs. That is the closest equivalent on Linux, not the same as iOS or Android ending a backgrounded browser or Home Screen app.',
    'Installed mode in J14 is emulated: an init script makes matchMedia("(display-mode: standalone)") match (and sets navigator.standalone on the iPhone profile), because headless Chromium ignores display-mode emulation. The browser install prompt itself cannot be shown headless; installability is shown by the manifest, an active service worker and Chromium reporting no installability errors.',
    'The story clock (Playwright clock API) runs in the pages; the service worker keeps real time. The service worker only caches files, so dates in the app are not affected.',
    'Friends uses the in-memory social world shared by two browsers (stub build). The Supabase path is not exercised end to end; its row-level security is tested against PostgreSQL 16 by `npm run test:db`. Templates have no share path without the Friends backend; the backend-free share path is the plain-text workout summary (J6).',
    "Harness timing, not seen by people: typing into a sheet within about 0.4 s of picking a machine lets the closing picker's focus trap pull focus to its backdrop, so the keystrokes are lost. The suite waits for the picker to close (J4).",
    'Workout detail does not name the gym the workout was done at (sessions store it). J12 compares the restored workout by its sets, machine setup and volume, and the gym on the Gyms screen.',
    'Without a training plan nothing is planned on the calendar, so finished workouts show as unplanned "Workout" days (setup no longer asks for training days; the plan builder schedules them).',
  ],
  manual: [
    {
      device: 'iPhone, Safari (iOS 16.4 or later), physical device',
      steps: [
        'Open https://<owner>.github.io/forge/ in Safari (not inside another app). Wait for Home or the Welcome screen.',
        'Profile → Install & offline: the card says "Running in your browser" and shows "Add Forge to your Home Screen" with the Share steps.',
        'Tap Share (in the ··· menu next to the address bar on iOS 26) → Add to Home Screen → keep "Open as Web App" on → Add. Check the icon and the name "Forge".',
        'Open Forge from the Home Screen icon: no Safari bars, the header clears the notch and the tab bar clears the home indicator. Profile → Install & offline says "Installed app" and "Works offline".',
        'The Home Screen app starts empty (iOS stores it apart from Safari). If you used Safari first: Profile → Export & import → Full backup there, then Welcome → "Restore from a backup" in the Home Screen app. Check workouts, foods, weights and settings.',
        'Start a workout, tick two sets, type a weight and reps into the next set without ticking it, let the rest timer run. Within a second, swipe up to the app switcher and swipe Forge away. Reopen: the workout, ticked sets, typed values and the rest timer (counting from when it started) come back.',
        'Repeat with the phone locked for 5 minutes mid rest, and once after restarting the phone.',
        'Turn on Airplane Mode, swipe Forge away, open it from the icon: Home opens with all data, history works, and a set logged offline is there after reopening.',
        'Export a full backup: it saves to Files (or the share sheet opens). Restore it from Files with Profile → Export & import → Restore a Forge backup.',
        'Finish a workout and tap Share: the iOS share sheet opens with the text summary.',
      ],
    },
    {
      device: 'Android phone, Chrome (current), physical device',
      steps: [
        'Open https://<owner>.github.io/forge/ in Chrome. Wait for Home or the Welcome screen.',
        'Install: accept Chrome\'s install banner, or Profile → Install & offline → "Install app", or ⋮ → "Add to Home screen" → Install. Check the launcher icon and name.',
        'Open Forge from the launcher: its own window with no address bar, splash screen with the icon. Profile → Install & offline says "Installed app" and "Works offline". Data entered in the Chrome tab is there (same storage).',
        'Start a workout, tick two sets, type into the next set without ticking, let the rest timer run. Within a second, open Recents and swipe Forge away. Reopen: workout, ticked sets, typed values and the rest timer come back.',
        'Repeat with Settings → Apps → Chrome → Force stop mid-workout, and with Developer options → "Don\'t keep activities" on while switching apps.',
        'Turn on Airplane mode, swipe Forge away, open it from the launcher: Home opens with all data and history.',
        'Export a full backup (it lands in Downloads), uninstall Forge or clear its site data, reinstall, and use Welcome → "Restore from a backup" to bring everything back.',
        'Finish a workout and tap Share: the Android share sheet opens with the text summary.',
      ],
    },
  ],
};
const NAMES = {
  1: 'New user completes onboarding',
  2: 'User creates a gym and custom machine',
  3: 'User creates a Push workout',
  4: 'User logs warm-up and working sets',
  5: 'User closes and reopens the application mid-workout',
  6: 'User finishes the workout',
  7: 'User repeats the workout several days later',
  8: 'Previous performance and machine settings appear correctly',
  9: 'User receives a progression recommendation',
  10: 'User logs meals, water, steps, sleep, and weight',
  11: 'User completes a weekly nutrition check-in',
  12: 'User exports and restores their data',
  13: 'User shares a workout template with a friend',
  14: 'User installs the PWA on a supported mobile browser',
};

function writeReport() {
  fs.writeFileSync(path.join(OUT, 'journeys.json'), JSON.stringify(report, null, 2));
}

class Journey {
  constructor(S, n) {
    this.S = S;
    this.n = n;
    this.asserted = [];
    this.shots = [];
    this.key = null;
    this.notes = [];
  }
  /** Records an assertion that passed; throws (failing the journey) when it did not. */
  ok(cond, what, detail) {
    if (!cond) throw new Error(`${what}${detail !== undefined ? ` (got ${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`);
    this.asserted.push(detail !== undefined ? `${what}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : what);
  }
  note(s) {
    this.notes.push(s);
  }
  async shot(page, name, { key = false } = {}) {
    const rel = path.join(this.S.dev.key, `${String(this.n).padStart(2, '0')}-${name}.png`);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, rel) }).catch(() => {});
    this.shots.push(rel);
    if (key) {
      this.key = rel;
      if (CURATE) await page.screenshot({ path: path.join(CURATE, `${this.S.dev.key}-${String(this.n).padStart(2, '0')}-${name}.jpg`), type: 'jpeg', quality: 80 }).catch(() => {});
    }
  }
}

async function journey(S, n, fn) {
  const j = new Journey(S, n);
  const t = Date.now();
  console.log(`\n[${S.dev.key}] J${n} ${NAMES[n]}`);
  let ok = true;
  let error = null;
  try {
    await fn(j);
  } catch (e) {
    ok = false;
    error = String(e && e.message ? e.message : e).split('\n')[0];
    console.log(
      `  ✗ ${String(e && e.stack ? e.stack : e)
        .split('\n')
        .slice(0, 14)
        .join(' | ')}`,
    );
    if (S.page && !S.page.isClosed()) {
      const rel = path.join(S.dev.key, `${String(n).padStart(2, '0')}-FAILED.png`);
      await S.page.screenshot({ path: path.join(OUT, rel) }).catch(() => {});
      j.shots.push(rel);
      const text = await S.page.evaluate(() => `${location.pathname}${location.search}\n\n${document.body.innerText}`).catch(() => '');
      fs.writeFileSync(path.join(OUT, S.dev.key, `${String(n).padStart(2, '0')}-FAILED.txt`), text);
    }
    // Second browsers (restored device, friend's phone).
    let k = 0;
    for (const c of S.extra)
      for (const p of c.pages()) {
        k++;
        const base = path.join(OUT, S.dev.key, `${String(n).padStart(2, '0')}-FAILED-other-${k}`);
        await p.screenshot({ path: `${base}.png` }).catch(() => {});
        const t = await p.evaluate(() => `${location.pathname}${location.search}\n\n${document.body.innerText}`).catch(() => '');
        fs.writeFileSync(`${base}.txt`, t);
      }
    // A journey that failed while "offline" must not take the network down for the next ones.
    await up().catch(() => {});
    if (S.ctx) await S.ctx.setOffline(false).catch(() => {});
  }
  for (const a of j.asserted) console.log(`  ✓ ${a}`);
  if (ok) console.log(`  PASS (${Math.round((Date.now() - t) / 1000)} s)`);
  report.journeys.push({
    id: n,
    name: NAMES[n],
    device: S.dev.key,
    deviceLabel: S.dev.label,
    result: ok ? 'pass' : 'fail',
    seconds: Math.round((Date.now() - t) / 1000),
    asserted: j.asserted,
    error,
    notes: j.notes,
    screenshot: j.key ?? j.shots[j.shots.length - 1] ?? null,
    screenshots: j.shots,
  });
  writeReport();
  return ok;
}

// ───────────────────────────── browser helpers ─────────────────────────────

const DEVICES = {
  iphone: { key: 'iphone', label: 'iPhone 13 — Chromium mobile emulation (not Safari, not a physical device)', d: devices['iPhone 13'], safe: { top: 47, bottom: 34 }, scheme: 'dark' },
  pixel: { key: 'pixel', label: 'Pixel 7 — Chromium mobile emulation (not a physical device)', d: devices['Pixel 7'], safe: { top: 0, bottom: 0 }, scheme: 'light' },
};

/** Story clock in Node: story time now (the page clock runs at real speed from where it was set). */
function storyNow(S) {
  return S.anchor.story + (Date.now() - S.anchor.real);
}
function setAnchor(S, t) {
  S.anchor = { story: t, real: Date.now() };
}

async function applySafeArea(S, ctx, page) {
  const { top, bottom } = S.dev.safe;
  if (!top && !bottom) return;
  try {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom, left: 0, right: 0 } });
  } catch {
    /* older Chromium: insets stay 0 */
  }
}

/** Launches (or relaunches) a persistent browser profile with the story clock and the social bridge. */
async function launch(S, profile, t, { offline = false, user = 'u-jordan', installed = false } = {}) {
  const udd = path.join(S.profiles, profile);
  const { defaultBrowserType, ...d } = S.dev.d; // eslint-disable-line no-unused-vars
  const ctx = await chromium.launchPersistentContext(udd, {
    headless: true,
    ...d,
    deviceScaleFactor: DSF,
    serviceWorkers: 'allow',
    locale: 'en-US',
    timezoneId: 'America/New_York',
    colorScheme: S.dev.scheme,
    acceptDownloads: true,
    offline,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  ctx.setDefaultTimeout(30_000);
  await ctx.clock.install({ time: t });
  setAnchor(S, t);
  await bridgeSocial(S, ctx, user);
  // Opened from the Home Screen icon: headless Chromium has no installed-app window, and CDP's
  // display-mode media emulation has no effect there, so the signals the app reads are emulated:
  // matchMedia('(display-mode: standalone)') everywhere, plus navigator.standalone on iOS.
  if (installed)
    await ctx.addInitScript((ios) => {
      const mm = window.matchMedia.bind(window);
      window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? mm('all') : /display-mode/.test(q) ? mm('not all') : mm(q));
      if (ios) Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true });
    }, S.dev.key === 'iphone');
  ctx.on('page', (p) => {
    void applySafeArea(S, ctx, p);
    watch(S, p);
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  await applySafeArea(S, ctx, page);
  watch(S, page);
  return { ctx, page, udd };
}

function watch(S, page) {
  page.on('pageerror', (e) => S.errors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('console', (m) => {
    if (m.type() === 'error') S.errors.push(`console: ${m.text().slice(0, 200)}`);
  });
}

const appReady = (page, timeout = 45_000) => page.waitForFunction(() => typeof window.__forgePersist === 'function', null, { timeout });
const pageNow = (page) => page.evaluate(() => Date.now());
/** Waits until the debounced IndexedDB save has caught up with everything done so far. */
async function waitSaved(page, timeout = 20_000) {
  await page.waitForTimeout(200);
  await page.waitForFunction(
    () => {
      const p = window.__forgePersist && window.__forgePersist();
      return !!p && (p.status === 'saved' || p.status === 'idle');
    },
    null,
    { timeout },
  );
}
async function closeCtx(S) {
  if (!S.ctx) return;
  if (S.page && !S.page.isClosed()) await waitSaved(S.page).catch(() => {});
  await S.ctx.close().catch(() => {});
  S.ctx = null;
  S.page = null;
}
/** Opens Jordan's profile at story time `t` if it is not open, else moves its clock to `t`. */
async function jordanAt(S, t) {
  if (S.ctx) {
    if (t != null && t > storyNow(S)) {
      await S.ctx.clock.setSystemTime(t);
      setAnchor(S, t);
    }
    return S.page;
  }
  const r = await launch(S, 'jordan', t ?? storyNow(S));
  S.ctx = r.ctx;
  S.page = r.page;
  return S.page;
}

const btn = (page, name) => page.getByRole('button', { name, exact: true });
/** Visible and on the active screen: inactive tab screens stay rendered but are marked inert. */
const vis = (loc) => loc.filter({ visible: true }).and(loc.page().locator(':not([inert] *)')).first();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const card = (page, name) =>
  page
    .locator('div')
    .filter({ has: btn(page, `${name}. How to do it and details`) })
    .filter({ has: btn(page, `Add a set to ${name}`) })
    .last();
async function tab(page, name) {
  await vis(page.getByRole('tab', { name, exact: true })).click();
  await page.waitForTimeout(300);
}
async function text(page, re, timeout = 20_000) {
  const loc = vis(page.getByText(re));
  await loc.waitFor({ timeout });
  return (await loc.innerText()).trim();
}
/** Polls until `loc` matches `n` elements on the active screen (or the timeout); returns the last count. */
async function countOf(loc, n, timeout = 20_000) {
  const scoped = loc.filter({ visible: true }).and(loc.page().locator(':not([inert] *)'));
  const end = Date.now() + timeout;
  let c = await scoped.count();
  while (c !== n && Date.now() < end) {
    await loc.page().waitForTimeout(250);
    c = await scoped.count();
  }
  return c;
}
async function home(page) {
  await page.goto(U);
  await appReady(page);
  // 1.6: Home's widgets follow the main goal (a muscle-building Home has no water widget), so
  // "Edit Home", which every Home has, marks it ready.
  await vis(page.getByRole('button', { name: 'Edit Home', exact: true })).waitFor({ timeout: 30_000 });
}
/**
 * Today's calories on the Nutrition tab ("0 of 2,840 kcal eaten, 2,840 left" → { eaten, target }).
 * 1.3 Home shows steps, sleep, water and weight by default; nutrition is an optional widget, so
 * targets are read where every user sees them.
 */
async function calories(page) {
  await tab(page, 'Nutrition');
  const l = await vis(page.getByLabel(/^[\d,]+ of [\d,]+ kcal eaten/)).getAttribute('aria-label');
  const m = /^([\d,]+) of ([\d,]+) kcal/.exec(l);
  const n = (x) => Number(x.replace(/,/g, ''));
  return { eaten: n(m[1]), target: n(m[2]), label: l };
}
async function toast(page, re, timeout = 15_000) {
  return text(page, re, timeout);
}
/** "Rest 01:23. After Bench Press. Pause timer" → seconds left (null when no timer is showing). */
async function restLeft(page) {
  const loc = page.getByRole('button', { name: /^Rest .*?\d+:\d\d\. .*(Pause|Resume|Restart) timer$/ });
  if (!(await loc.count())) return null;
  const label = await loc.first().getAttribute('aria-label');
  const m = /(\d+):(\d\d)\./.exec(label || '');
  return m ? { left: Number(m[1]) * 60 + Number(m[2]), label, at: await pageNow(page) } : null;
}

// ───────────────────────────── social world (Node side) ─────────────────────────────

/** Compiles the in-memory social backend with a Date that follows the story clock. */
function loadSocial(nowFn) {
  const ts = require(path.join(FORGE, 'node_modules', 'typescript'));
  const Real = Date;
  class StoryDate extends Real {
    constructor(...a) {
      if (a.length) super(...a);
      else super(nowFn());
    }
    static now() {
      return nowFn();
    }
  }
  // Resolves './x' next to the importing file and '@/x' under src/, transpiling TypeScript on
  // the way; anything else (node modules) is required as usual. Type-only imports vanish.
  const cache = {};
  const SRC = path.join(FORGE, 'src');
  const resolve = (spec, fromDir) => {
    const base = spec.startsWith('@/') ? path.join(SRC, spec.slice(2)) : path.resolve(fromDir, spec);
    return [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find((f) => fs.existsSync(f)) || null;
  };
  const loadFile = (file) => {
    if (cache[file]) return cache[file].exports;
    const m = { exports: {} };
    cache[file] = m;
    const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    const req = (r) => {
      if (!r.startsWith('.') && !r.startsWith('@/')) return require(r);
      const f = resolve(r, path.dirname(file));
      if (!f) throw new Error(`journeys: cannot resolve ${r} from ${path.relative(FORGE, file)}`);
      return loadFile(f);
    };
    new Function('exports', 'require', 'module', 'Date', js)(m.exports, req, m, StoryDate);
    return m.exports;
  };
  return loadFile(path.join(SRC, 'features', 'social', 'memoryApi.ts'));
}

async function bridgeSocial(S, ctx, user) {
  await ctx.exposeBinding('__forgeSocialCall', async (_src, method, a) => {
    const api = S.world.as(user);
    if (typeof api[method] !== 'function') throw new Error(`social api has no ${method}`);
    const r = await api[method](...(a || []));
    return r === undefined ? null : JSON.parse(JSON.stringify(r));
  });
  await ctx.addInitScript(() => {
    globalThis.__FORGE_SOCIAL_API__ = new Proxy({}, { get: (_t, k) => (typeof k !== 'string' || k === 'then' ? undefined : (...a) => window.__forgeSocialCall(k, a)) });
  });
}

// ───────────────────────────── shared flows ─────────────────────────────

async function onboard(page, j, p) {
  await page.goto(U);
  await appReady(page);
  await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
  await btn(page, 'Get started').click();
  await page.getByLabel('Name (optional)').fill(p.name);
  await btn(page, 'Continue').click();
  await vis(page.getByRole('tab', { name: p.sex, exact: true })).click();
  await page.getByLabel('Age', { exact: true }).fill(String(p.age));
  await page.getByLabel('Height, feet').fill(String(p.ft));
  await page.getByLabel('Height, inches').fill(String(p.inch));
  await page.getByLabel('Current weight').fill(String(p.weightLb));
  await btn(page, 'Continue').click();
  // Goals: the first goal picked is the main goal.
  await vis(page.getByRole('checkbox', { name: /^Muscle building/ })).click();
  if (p.targetLb) {
    await vis(btn(page, 'Target weight')).click();
    await page.getByLabel('Target weight (optional)').fill(String(p.targetLb));
  }
  await btn(page, 'Continue').click();
  // Daily activity: what the calorie target reads. Training now (sessions, length, effort), a
  // desk day, and steps (or "Not sure" and a level). Training days and equipment are not asked.
  await text(page, 'Your daily activity');
  const n = p.sessions ?? 0;
  await vis(n === 0 ? btn(page, 'I don’t train yet') : btn(page, `${n} ${n === 1 ? 'session' : 'sessions'} a week`)).click();
  if (n > 0) {
    await vis(btn(page, `${p.minutes ?? 60} minutes`)).click();
    // Effort is asked for cardio sessions only (usesEffort); with the default session type it isn't.
    {
      const effort = vis(page.getByRole('radio', { name: /^Moderate/ }));
      if (await effort.waitFor({ timeout: 1500 }).then(() => true, () => false)) await effort.click();
    }
  }
  await vis(page.getByRole('button', { name: /^Desk:/ })).click();
  if (p.steps) await page.getByLabel('Average daily steps').fill(String(p.steps));
  else {
    await vis(btn(page, 'Not sure about my steps')).click();
    // 1.6 names daily-life levels by what the day looks like ("Some walking", 5,000–7,500 steps).
    await vis(page.getByRole('radio', { name: /^Some walking/ })).click();
  }
  const kcalText = await text(page, /^[\d,]+ kcal$/);
  const planKcal = kcalText ? Number(kcalText.replace(/[^\d]/g, '')) : null;
  if (j) {
    j.ok(planKcal != null && planKcal > 1500 && planKcal < 4500, 'daily activity step shows the starting daily target', `${planKcal} kcal`);
    await j.shot(page, 'daily-activity', { key: true });
  }
  await btn(page, 'Continue').click();
  // Appearance (optional, the last step): keep the default look. The caller taps "Get started".
  await text(page, 'Pick a look');
  return planKcal;
}

/** The app tour opens on Home after a first setup: close it with Skip (Esc does the same on the web). */
async function skipTour(page) {
  const skip = btn(page, 'Skip the tour');
  await vis(skip).waitFor({ timeout: 15_000 });
  await skip.click();
  await skip.waitFor({ state: 'hidden', timeout: 5_000 });
}

/** Training → My workouts (saved workouts moved off the Training tab in 1.5). */
async function myWorkouts(page) {
  await tab(page, 'Training');
  await vis(btn(page, 'My workouts')).click();
  await page.waitForURL(/\/templates$/);
}

async function startTemplate(page, name) {
  await myWorkouts(page);
  await vis(btn(page, `Start ${name}`)).click();
  await page.waitForURL(/\/workout/);
  await card(page, EX.bench).waitFor();
}

async function setValues(c, label, w, r) {
  await c.getByLabel(`${label} weight in lb`).fill(String(w));
  await c.getByLabel(`${label} reps`, { exact: true }).fill(String(r));
}
async function tick(c, label) {
  await c.getByRole('checkbox', { name: `Complete ${label}`, exact: true }).click();
  await c.getByRole('checkbox', { name: `${label} done. Tap to undo`, exact: true }).waitFor();
}
async function logSet(page, exName, label, w, r) {
  const c = card(page, exName);
  await setValues(c, label, w, r);
  await tick(c, label);
}

/** Every way the page can go away mid-workout (J5): what must come back afterwards. */
async function verifyWorkout(page, j, what, exp) {
  await text(page, new RegExp(`\\b${exp.done}/${exp.total} sets`), 30_000);
  j.ok(true, `${what}: workout restored, header shows ${exp.done}/${exp.total} sets`);
  for (const [ex, label] of exp.ticked) {
    const c = card(page, ex);
    const n = await c.getByRole('checkbox', { name: `${label} done. Tap to undo`, exact: true }).count();
    j.ok(n === 1, `${what}: ${ex} ${label} still ticked`);
  }
  const [ex, label, w, r] = exp.typed;
  const c = card(page, ex);
  const gotW = await c.getByLabel(`${label} weight in lb`).inputValue();
  const gotR = await c.getByLabel(`${label} reps`, { exact: true }).inputValue();
  const unticked = await c.getByRole('checkbox', { name: `Complete ${label}`, exact: true }).count();
  j.ok(gotW === String(w) && gotR === String(r) && unticked === 1, `${what}: values typed into unticked ${ex} ${label} came back`, `${gotW} lb × ${gotR}, unticked`);
  const rest = await restLeft(page);
  const expected = exp.rest.left - Math.round((rest ? rest.at - exp.rest.at : 0) / 1000);
  j.ok(rest && Math.abs(rest.left - expected) <= 3, `${what}: rest timer kept running from its end time`, rest ? `${rest.left} s left, expected ≈${expected} s` : 'no timer');
}

/** The browser process (not just the page) dies: SIGKILL, so no unload handlers run. */
function killBrowser(udd) {
  const rows = execSync('ps -eo pid,ppid,pgid,args --width 8000')
    .toString()
    .split('\n')
    .map((l) => l.trim().split(/\s+/))
    .filter((f) => f[1] === String(process.pid) && /chrom/i.test(f.slice(3).join(' ')) && !f.join(' ').includes('--type='));
  const mine = rows.filter((f) => f.join(' ').includes(udd));
  const targets = mine.length ? mine : rows;
  for (const [pid, , pgid] of targets) {
    try {
      process.kill(-Number(pgid), 'SIGKILL');
    } catch {
      try {
        process.kill(Number(pid), 'SIGKILL');
      } catch {
        /* already gone */
      }
    }
  }
  return targets.length;
}

/** Nutrition → "Add food to <meal>" → search, pick, grams → back on the search screen for the next one. */
async function logMeal(page, meal, foods, quick = null) {
  await tab(page, 'Nutrition');
  await vis(btn(page, `Add food to ${meal}`)).click();
  for (const [, query, name, grams] of foods) {
    await page.getByLabel('Search foods').fill(query);
    await page
      .getByRole('button', { name: new RegExp(`^${esc(name)}\\. `) })
      .first()
      .click();
    await btn(page, 'Unit g').click();
    await page.locator('[aria-label="Unit g"][aria-pressed="true"]').waitFor();
    // The amount field shows the converted quantity one render after the unit chip (NumberField syncs
    // its text in an effect). Typing before that lands mid-update and appends ("32" + "40" = "3240"),
    // so wait until the field agrees with the nutrient panel's "For N g" caption, and check what was
    // entered. (Phase 12 W4: the "N g = N g" line is no longer shown for grams, audit NU-20.)
    await page.waitForFunction(() => {
      const i = document.querySelector('input[aria-label="Amount"]');
      const m = /(?:^|\n)For ([\d.]+) g(?:\n|$)/.exec(document.body.innerText);
      return !!i && !!m && i.value === m[1];
    });
    const amount = page.getByLabel('Amount', { exact: true });
    for (let attempt = 0; attempt < 3 && (await amount.inputValue()) !== String(grams); attempt++) await amount.fill(String(grams));
    await vis(page.getByText(`For ${grams} g`, { exact: true })).waitFor();
    await btn(page, `Add to ${meal}`).click();
    await vis(page.getByLabel('Search foods')).waitFor();
  }
  if (quick) {
    // 1.6: the "Quick add" chip shows while the search box is empty (results take its place).
    if (await page.getByLabel('Search foods').count()) await page.getByLabel('Search foods').fill('');
    await vis(btn(page, 'Quick add')).click();
    await page.getByLabel('Description (optional)').fill(quick.name);
    await page.getByLabel('Calories', { exact: true }).fill(String(quick.kcal));
    await page.getByLabel('Protein', { exact: true }).fill(String(quick.protein));
    await btn(page, `Add to ${meal}`).click();
    await page.waitForURL((u) => !/quick-add/.test(u.pathname));
  }
  if (await page.getByLabel('Search foods').count()) await vis(btn(page, 'Close')).click();
  await vis(page.getByRole('tab', { name: 'Nutrition', exact: true })).waitFor();
}

async function logWeight(page, lb) {
  await tab(page, 'Home');
  await vis(page.getByRole('button', { name: /^Body weight \d/ })).click();
  await page.waitForURL(/\/body\/weight/);
  // Home's weight widget has its own "Log weight" button, visible until the Weight screen has
  // finished sliding in: retry so the locator settles on the Weight screen's header button.
  for (let i = 0; ; i++) {
    try {
      await vis(btn(page, 'Log weight')).click({ timeout: 4000 });
      break;
    } catch (e) {
      if (i >= 3) throw e;
    }
  }
  await vis(page.getByRole('textbox', { name: 'Weight', exact: true })).fill(String(lb));
  await vis(btn(page, 'Save')).click();
  await text(page, new RegExp(`\\b${esc(lbText(lb))}\\b`));
}

/** The visible Nutrition screen's "Eaten … kcal" (waits for it to render). */
async function nutritionEaten(page) {
  const h = await page.waitForFunction(
    () => {
      const m = /Eaten\s*\n\s*([\d,]+)\s*\n\s*kcal/.exec(document.body.innerText);
      return m ? m[1] : null;
    },
    null,
    { timeout: 20_000 },
  );
  return Number(String(await h.jsonValue()).replace(/,/g, ''));
}

/** How the app prints a weight: 186 → "186", 185.4 → "185.4". */
const lbText = (lb) => String(Number(lb.toFixed(1)));

// ───────────────────────────── the journeys ─────────────────────────────

const J = {};

J[1] = async (S, j) => {
  const page = await jordanAt(S, at(0, '07:30'));
  await page.goto(U);
  await appReady(page);
  await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
  j.ok(true, 'a fresh browser profile opens on onboarding');
  await j.shot(page, 'welcome');
  const plan = await onboard(page, j, { ...USER, sex: 'Male', sessions: 3 });
  await btn(page, 'Get started').click();
  await page.waitForURL((u) => !/onboarding/.test(u.pathname), { timeout: 30_000 });
  // Setup goes straight to Home, where the app tour opens; Jordan skips it.
  await vis(btn(page, 'Skip the tour')).waitFor({ timeout: 15_000 });
  await j.shot(page, 'tour');
  await skipTour(page);
  j.ok(true, 'after setup, Home opens with the app tour; Skip closes it');
  await text(page, `Good morning, ${USER.name}`);
  j.ok(true, 'Home greets the user by name, in the morning of the story day', `Good morning, ${USER.name}`);
  const weight = await vis(page.getByRole('button', { name: /^Body weight \d/ })).getAttribute('aria-label');
  j.ok(/^Body weight 185 lb/.test(weight), 'starting weight is on Home, in pounds', weight);
  const cal = await calories(page);
  j.ok(cal.eaten === 0 && cal.target === plan, 'calorie target on Nutrition equals the plan shown at the end of onboarding', `${cal.target} kcal (plan ${plan})`);
  await tab(page, 'Home');
  S.plan = plan;
  await tab(page, 'Training');
  await vis(btn(page, 'Gyms & equipment')).click();
  await text(page, /^My Gym/);
  j.ok(true, 'setup created a default gym ("My Gym")');
  await waitSaved(page);
};

J[2] = async (S, j) => {
  const page = await jordanAt(S, at(0, '07:36'));
  if (!/\/gyms$/.test(new URL(page.url()).pathname)) {
    await home(page);
    await tab(page, 'Training');
    await vis(btn(page, 'Gyms & equipment')).click();
  }
  await vis(btn(page, 'Add')).click();
  await vis(page.getByLabel('Name', { exact: true })).fill(GYM);
  await btn(page, 'Add gym').last().click();
  await vis(page.getByRole('button', { name: new RegExp(`^${GYM}`) })).click();
  await text(page, GYM);
  await vis(btn(page, 'Make active gym')).click();
  await page.getByRole('button', { name: 'Make active gym', exact: true }).waitFor({ state: 'detached' });
  j.ok(true, `"${GYM}" added and made the active gym`);
  await vis(btn(page, 'Add · Equipment')).click();
  await page.getByLabel('Name', { exact: true }).last().fill(MACHINE);
  await btn(page, 'Selectorized machine').click();
  await page.getByLabel('Brand').fill('Matrix');
  await page.getByLabel('Weight steps (lb)').fill('10');
  await page.getByLabel('Starting resistance (lb)').fill('10');
  await btn(page, 'Save').click();
  const sub = await text(page, /Selectorized machine · Matrix · \+10 lb steps/);
  j.ok(true, 'custom machine listed with its kind, brand and 10 lb steps', `${MACHINE} — ${sub}`);
  await j.shot(page, 'gym-machine', { key: true });
  await page.goBack();
  const row = await vis(page.getByRole('button', { name: new RegExp(`^${GYM}`) })).innerText();
  j.ok(/Active gym/.test(row) && /1 equipment/.test(row), 'gym list shows it as the active gym with 1 machine', row.replace(/\s+/g, ' '));
  await waitSaved(page);
};

J[3] = async (S, j) => {
  const page = await jordanAt(S, at(0, '07:40'));
  await home(page);
  await tab(page, 'Training');
  await vis(btn(page, 'Build a workout')).click();
  await page.getByLabel('Name', { exact: true }).fill('Push');
  await btn(page, 'Add exercises').click();
  for (const [q, name] of PICK) {
    await page.getByLabel('Search exercises').fill(q);
    await page
      .getByRole('checkbox', { name: new RegExp(`^${esc(name)},`) })
      .first()
      .click();
  }
  await btn(page, 'Add 4').click();
  for (const [, name] of PICK) await vis(page.getByText(name, { exact: true })).waitFor();
  j.ok(true, 'workout builder lists the 4 picked exercises', PICK.map((p) => p[1]).join(', '));
  await j.shot(page, 'template', { key: true });
  await btn(page, 'Save').click();
  await toast(page, /Workout created/);
  j.ok(true, 'saving shows "Workout created"');
  await home(page);
  await myWorkouts(page);
  await vis(btn(page, 'Start Push')).waitFor();
  j.ok(true, 'Training › My workouts shows "Start Push"');
  await waitSaved(page);
};

J[4] = async (S, j) => {
  const page = await jordanAt(S, at(0, '07:45'));
  await home(page);
  await startTemplate(page, 'Push');
  const head = await text(page, /\d+\/\d+ sets/);
  // The header caption is timer and progress only; the gym is named on the details button.
  const where = await page.getByRole('button', { name: /^Workout details, gym and notes/ }).getAttribute('aria-label');
  j.ok(/0\/12 sets/.test(head) && where.endsWith(`Gym: ${GYM}`), 'workout starts at the active gym with 12 planned sets', `${head}; ${where}`);
  const bench = card(page, EX.bench);
  await setValues(bench, 'Set 1', ...W1.bench[0]);
  await btn(bench, 'Add warm-up sets').click();
  await bench.getByLabel('Warm-up 3 weight in lb').waitFor();
  for (let i = 0; i < 3; i++) await tick(bench, `Warm-up ${i + 1}`);
  const warm = [];
  for (let i = 0; i < 3; i++) warm.push([Number(await bench.getByLabel(`Warm-up ${i + 1} weight in lb`).inputValue()), Number(await bench.getByLabel(`Warm-up ${i + 1} reps`, { exact: true }).inputValue())]);
  j.ok(JSON.stringify(warm) === JSON.stringify(WARMUPS), 'three warm-up sets ramp up to the 135 lb working weight and log their suggested values', warm.map((w) => w.join('×')).join(', '));
  await tick(bench, 'Set 1');
  await logSet(page, EX.bench, 'Set 2', ...W1.bench[1]);
  await logSet(page, EX.bench, 'Set 3', ...W1.bench[2]);
  j.ok(true, 'bench working sets logged', W1.bench.map((s) => s.join('×')).join(', '));
  const cp = card(page, EX.cp);
  await cp.getByRole('button', { name: 'Choose machine', exact: true }).click();
  await vis(page.getByRole('button', { name: new RegExp(`^${MACHINE}`) })).click();
  await cp.getByRole('button', { name: `Machine ${MACHINE}. Change machine`, exact: true }).waitFor();
  // Let the machine picker finish closing: while its slide-out runs, its focus trap can pull focus
  // out of the next sheet (see limitations), which no person tapping a phone is quick enough to hit.
  await page
    .getByRole('button', { name: new RegExp(`^${MACHINE}`) })
    .first()
    .waitFor({ state: 'detached' });
  j.ok(true, `machine chosen for the chest press: ${MACHINE}`);
  await cp.getByRole('button', { name: 'Add machine setup, like seat or pad positions', exact: true }).click();
  await vis(page.getByLabel('Seat height', { exact: true })).fill('4');
  await vis(page.getByLabel('Backrest position', { exact: true })).fill('3');
  await vis(btn(page, 'Done')).click();
  const setup = await cp.getByRole('button', { name: /^Setup: / }).getAttribute('aria-label');
  j.ok(/4/.test(setup) && /3/.test(setup), 'machine setup shown on the exercise', setup);
  await logSet(page, EX.cp, 'Set 1', ...W1.cp[0]);
  const h2 = await text(page, /\d+\/\d+ sets/);
  j.ok(/7\/15 sets/.test(h2), 'header counts warm-ups and working sets', h2);
  await cp.scrollIntoViewIfNeeded();
  await j.shot(page, 'sets-logged', { key: true });
};

J[5] = async (S, j) => {
  let page = await jordanAt(S, null);
  const total = 15;
  const ticked = [
    [EX.bench, 'Warm-up 1'],
    [EX.bench, 'Set 3'],
    [EX.cp, 'Set 1'],
  ];

  // A — normal reload.
  await setValues(card(page, EX.cp), 'Set 2', ...W1.cp[1]);
  let rest = await restLeft(page);
  j.ok(rest, 'rest timer running after the last ticked set', rest && rest.label);
  await page.reload();
  await appReady(page);
  await verifyWorkout(page, j, 'A reload', { done: 7, total, ticked, typed: [EX.cp, 'Set 2', ...W1.cp[1]], rest });
  await j.shot(page, 'a-after-reload');

  // B — tab closed, app opened again from its start URL.
  await tick(card(page, EX.cp), 'Set 2');
  ticked.push([EX.cp, 'Set 2']);
  await setValues(card(page, EX.cp), 'Set 3', ...W1.cp[2]);
  rest = await restLeft(page);
  await page.close();
  page = await S.ctx.newPage();
  S.page = page;
  await home(page);
  await vis(page.getByRole('button', { name: /^Resume/ })).click();
  await page.waitForURL(/\/workout/);
  await verifyWorkout(page, j, 'B tab closed and reopened', { done: 8, total, ticked, typed: [EX.cp, 'Set 3', ...W1.cp[2]], rest });

  // C — whole browser process killed (SIGKILL) right after typing.
  await tick(card(page, EX.cp), 'Set 3');
  ticked.push([EX.cp, 'Set 3']);
  rest = await restLeft(page);
  const sp = card(page, EX.sp);
  await sp.getByLabel('Set 1 weight in lb').fill(String(W1.sp[0][0]));
  await sp.getByLabel('Set 1 reps', { exact: true }).fill(String(W1.sp[0][1]));
  const typedAt = Date.now();
  const killed = killBrowser(S.udd || path.join(S.profiles, 'jordan'));
  const killMs = Date.now() - typedAt;
  j.ok(killed >= 1 && killMs < 1000, 'browser process killed with SIGKILL less than 1 s after the last keystroke', `${killMs} ms, ${killed} process group(s)`);
  await S.ctx.close().catch(() => {});
  S.ctx = null;
  let t = storyNow(S);
  await jordanAt(S, t);
  page = S.page;
  await home(page);
  await vis(page.getByRole('button', { name: /^Resume/ })).click();
  await page.waitForURL(/\/workout/);
  await verifyWorkout(page, j, 'C browser killed', { done: 9, total, ticked, typed: [EX.sp, 'Set 1', ...W1.sp[0]], rest });
  await j.shot(page, 'c-after-kill', { key: true });

  // D — browser closed by the test (context.close) right after setting sets.
  await tick(card(page, EX.sp), 'Set 1');
  ticked.push([EX.sp, 'Set 1']);
  await setValues(card(page, EX.sp), 'Set 2', ...W1.sp[1]);
  rest = await restLeft(page);
  await S.ctx.close();
  S.ctx = null;
  t = storyNow(S);
  await jordanAt(S, t);
  page = S.page;
  await page.goto(`${U}workout`);
  await appReady(page);
  await verifyWorkout(page, j, 'D browser closed', { done: 10, total, ticked, typed: [EX.sp, 'Set 2', ...W1.sp[1]], rest });

  // E — offline (network off, server down), then reload.
  await tick(card(page, EX.sp), 'Set 2');
  ticked.push([EX.sp, 'Set 2']);
  await setValues(card(page, EX.sp), 'Set 3', ...W1.sp[2]);
  rest = await restLeft(page);
  await down();
  await S.ctx.setOffline(true);
  await page.reload();
  await appReady(page);
  await verifyWorkout(page, j, 'E offline reload', { done: 11, total, ticked, typed: [EX.sp, 'Set 3', ...W1.sp[2]], rest });
  await S.ctx.setOffline(false);
  await up();
  j.note(
    "Scenario C kills the browser's whole process group with SIGKILL, so no pagehide/unload handler runs; the profile is then relaunched. That is the closest Chromium-on-Linux equivalent of iOS/Android killing the browser, not the same thing.",
  );
};

J[6] = async (S, j) => {
  const page = await jordanAt(S, null);
  if (!/\/workout/.test(page.url())) {
    await page.goto(`${U}workout`);
    await appReady(page);
  }
  await tick(card(page, EX.sp), 'Set 3');
  await logSet(page, EX.pd, 'Set 1', ...W1.pd[0]);
  await logSet(page, EX.pd, 'Set 2', ...W1.pd[1]);
  await setValues(card(page, EX.pd), 'Set 3', ...W1.pd[2]); // typed, not ticked
  // About 40 minutes of training later.
  await jordanAt(S, storyNow(S) + 38 * 60_000);
  await btn(page, 'Finish').click();
  await text(page, 'Finish workout?');
  const logAndFinish = vis(page.getByRole('button', { name: /^Log 1 and finish$/ }));
  await logAndFinish.waitFor();
  j.ok(true, 'finishing with one typed-but-unticked set offers "Log 1 and finish"');
  await logAndFinish.click();
  await page.waitForURL(/\/workout\/summary/, { timeout: 30_000 });
  await text(page, 'Workout complete');
  const body = await page.evaluate(() => document.body.innerText);
  const vol = /Volume\s*\n\s*([\d,]+)/.exec(body);
  const sets = /(?:^|\n)Sets\s*\n\s*(\d+)\s*\n\s*working/.exec(body);
  // The stat tile shows whole minutes ("38" over "min"); older builds showed "38:12".
  const dur = /Duration\s*\n\s*(\d+)(?::\d\d)?\s*\n?\s*(min)?/.exec(body);
  j.ok(vol && Number(vol[1].replace(/,/g, '')) === VOLUME_1, 'summary volume = Σ weight × reps of working sets (dumbbells counted ×2)', vol && `${vol[1]} lb, expected ${VOLUME_1.toLocaleString('en-US')}`);
  j.ok(sets && Number(sets[1]) === 12, 'summary counts 12 working sets (warm-ups excluded)', sets && sets[1]);
  j.ok(dur && Number(dur[1]) >= 30 && Number(dur[1]) < 60, 'duration matches the ~40 minutes that passed on the story clock', dur && `${dur[1]} min`);
  await j.shot(page, 'summary', { key: true });
  await btn(page, 'Share').click();
  await vis(btn(page, 'Share as text')).click();
  await toast(page, /Copied|clipboard/i).catch(() => {});
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  j.ok(
    /^Push\n/.test(clip) && /Nov(ember)? 16/.test(clip) && clip.includes(VOLUME_1.toLocaleString('en-US')) && clip.includes(EX.bench),
    'Share as text copies a plain-text summary (no account needed)',
    clip.split('\n').slice(0, 3).join(' / '),
  );
  j.ok(!clip.includes(GYM), 'private details (gym) are left out of the shared summary by default', GYM);
  await vis(btn(page, 'Close')).click();
  await btn(page, 'Finish and save').click();
  await page.waitForURL(/\/training/);
  await vis(btn(page, 'Workout history')).click();
  const row = await text(page, /^Push$/);
  j.ok(row === 'Push', 'Workout history lists the finished Push workout');
  await home(page);
  const resume = await page.getByRole('button', { name: /^Resume/ }).count();
  j.ok(resume === 0, 'no in-progress workout is left behind');
  await waitSaved(page);
};

J[7] = async (S, j) => {
  await closeCtx(S); // the phone is put away; three days pass
  const page = await jordanAt(S, at(3, '07:30'));
  await home(page);
  await text(page, `Good morning, ${USER.name}`);
  await tab(page, 'Training');
  const mon = await vis(page.getByRole('button', { name: /^Monday, Nov 16/ })).getAttribute('aria-label');
  const thu = await vis(page.getByRole('button', { name: /^Thursday, Nov 19/ })).getAttribute('aria-label');
  j.ok(/, (Completed|Workout)$/.test(mon), 'calendar: Monday Nov 16 shows the workout and is no longer "today"', mon);
  j.ok(/today$/.test(thu), 'calendar: Thursday Nov 19 is today', thu);
  const repeat = await vis(page.getByRole('button', { name: /^Repeat last workout, Push, / })).getAttribute('aria-label');
  j.ok(/3 days ago$/.test(repeat), 'last workout is "3 days ago"', repeat);
  await vis(page.getByRole('button', { name: /^Thursday, Nov 19/ })).scrollIntoViewIfNeeded();
  await j.shot(page, 'calendar', { key: true });
  await startTemplate(page, 'Push');
  const bench = card(page, EX.bench);
  const note = await text(page, /^Last: 3 days ago/);
  j.ok(true, 'exercise cards say when it was last done', note);
  const head = await text(page, /\d+\/\d+ sets/);
  j.ok(/0\/12 sets/.test(head), 'new workout starts empty for today', head);
  await bench.scrollIntoViewIfNeeded();
};

async function onWorkout(S) {
  const page = await jordanAt(S, null);
  if (!/\/workout$/.test(new URL(page.url()).pathname)) {
    await page.goto(`${U}workout`);
    await appReady(page);
  }
  await card(page, EX.bench).waitFor();
  return page;
}

J[8] = async (S, j) => {
  const page = await onWorkout(S);
  const bench = card(page, EX.bench);
  await bench
    .getByRole('button', { name: /^Last time / })
    .first()
    .waitFor();
  const prev = [];
  for (const b of await bench.getByRole('button', { name: /^Last time / }).all()) prev.push((await b.getAttribute('aria-label')).replace(/^Last time /, '').replace(/\. Tap to copy$/, ''));
  j.ok(prev.slice(-3).join(' | ') === '135 × 8 | 135 × 8 | 135 × 7', 'bench "Previous" column shows last Monday\'s working sets', prev.join(' | '));
  const cp = card(page, EX.cp);
  const machine = await cp.getByRole('button', { name: /^Machine / }).getAttribute('aria-label');
  j.ok(machine === `Machine ${MACHINE}. Change machine`, 'chest press pre-selects the machine used last time at this gym', machine);
  const setup = await cp.getByRole('button', { name: /^Setup: / }).getAttribute('aria-label');
  j.ok(/4/.test(setup) && /3/.test(setup), 'machine setup (seat 4, backrest 3) is pre-filled', setup);
  const cpPrev = [];
  for (const b of await cp.getByRole('button', { name: /^Last time / }).all()) cpPrev.push((await b.getAttribute('aria-label')).replace(/^Last time /, '').replace(/\. Tap to copy$/, ''));
  j.ok(cpPrev.length === 3 && cpPrev.every((p) => p === '130 × 12'), 'chest press previous sets: 3 × 130 lb × 12', cpPrev.join(' | '));
  await cp.scrollIntoViewIfNeeded();
  await j.shot(page, 'previous-and-setup', { key: true });
};

J[9] = async (S, j) => {
  const page = await onWorkout(S);
  // 1.5: suggestions are opt-in. The card shows "Try 140 lb × …" with its reason, and the
  // previous numbers stay in the sets until Use is tapped.
  const sug = async (ex) => {
    const el = card(page, ex).locator('[aria-label^="Suggestion: "]').first();
    if (!(await el.count())) return null;
    return (await el.getAttribute('aria-label')).replace(/^Suggestion: /, '');
  };
  const cp = await sug(EX.cp);
  j.ok(cp && /^Try 140 lb/.test(cp), 'chest press: every set hit the top of 8–12 reps, so it suggests one machine step up (130 → 140 lb, +7.7%), with a reason', cp);
  const bench = await sug(EX.bench);
  j.ok(!bench || /135 lb/.test(bench), 'bench: 8, 8, 7 reps (range 5–8) — no weight increase yet', bench || 'no suggestion (repeat 135 lb)');
  const weight1 = card(page, EX.cp).getByLabel('Set 1 weight in lb');
  const before = await weight1.getAttribute('placeholder');
  j.ok(before !== '140' && !(await weight1.inputValue()), 'nothing changes until the suggestion is used: set 1 still shows last time', before);
  await vis(page.getByRole('button', { name: /^Use suggestion for Chest Press \(Machine\)/ })).click();
  const after = (await weight1.inputValue()) || (await weight1.getAttribute('placeholder'));
  j.ok(after === '140', 'after Use, chest press set 1 is targeted at the suggested 140 lb', after);
  await card(page, EX.cp).scrollIntoViewIfNeeded();
  await j.shot(page, 'progression', { key: true });
  // Train it: chest press at the new weight, the rest as last time.
  for (const [ex, sets] of [
    [EX.bench, W1.bench],
    [
      EX.cp,
      [
        [140, 10],
        [140, 9],
        [140, 8],
      ],
    ],
    [EX.sp, W1.sp],
    [EX.pd, W1.pd],
  ])
    for (let i = 0; i < sets.length; i++) await logSet(page, ex, `Set ${i + 1}`, ...sets[i]);
  await jordanAt(S, storyNow(S) + 42 * 60_000);
  await btn(page, 'Finish').click();
  await vis(btn(page, 'Finish workout')).click();
  await page.waitForURL(/\/workout\/summary/, { timeout: 30_000 });
  await text(page, 'Workout complete');
  j.ok(true, 'second Push workout finished with the chest press at 140 lb');
  await btn(page, 'Finish and save').click();
  await page.waitForURL(/\/training/);
  await waitSaved(page);
};

J[10] = async (S, j) => {
  const page = await jordanAt(S, at(3, '19:30'));
  await home(page);
  for (const meal of ['Breakfast', 'Lunch', 'Dinner', 'Snacks'])
    await logMeal(
      page,
      meal,
      FOODS.filter((f) => f[0] === meal),
      meal === 'Snacks' ? SHAKE : null,
    );
  await home(page);
  await tab(page, 'Nutrition');
  // 1.6 date bar: "Today" with the short date beside it.
  await text(page, /^(Today )?Thu, Nov 19$/);
  const eaten = await nutritionEaten(page);
  j.ok(eaten === DAY_KCAL, `day total = Σ(grams × kcal/100 g) of ${FOODS.length} foods + ${SHAKE.kcal} kcal quick add`, `${eaten} kcal, expected ${DAY_KCAL}`);
  const sw = vis(page.getByRole('switch', { name: /Day fully logged/ }));
  if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  j.ok(true, 'day marked as fully logged');
  await j.shot(page, 'food-day', { key: true });
  // Water, from the Health tab's water tile (every user has it; Home shows water only for some goals).
  await tab(page, 'Health');
  for (let i = 0; i < 4; i++) await vis(btn(page, 'Add glass, 8 oz of water')).click();
  await page.waitForTimeout(300);
  const water = await vis(page.getByRole('button', { name: /^Water / })).getAttribute('aria-label');
  j.ok(/^Water 32 oz/.test(water), 'water: 4 × 8 oz', water);
  // Steps, on the Health tab (1.6 Home shows steps and sleep only when they are added to it).
  await tab(page, 'Health');
  await vis(page.getByRole('button', { name: /^Steps .*Tap to add/ })).click();
  // "Tap to add" opens the steps screen with the entry already open, named for the day.
  await vis(page.getByLabel('Steps · Nov 19', { exact: true })).fill('9450');
  await vis(btn(page, 'Save')).click();
  await page.waitForTimeout(500);
  await home(page);
  await tab(page, 'Health');
  const steps = await vis(page.getByRole('button', { name: /^Steps / })).getAttribute('aria-label');
  j.ok(/9,450/.test(steps), 'steps for today', steps);
  // Sleep (last night)
  await vis(page.getByRole('button', { name: /^Sleep / })).click();
  await page.waitForURL(/\/health\/sleep/);
  // "Log last night" opens the log sheet straight away.
  await vis(page.getByLabel('Bedtime', { exact: true })).fill('10:45 PM');
  await vis(page.getByLabel('Wake time', { exact: true })).fill('6:30 AM');
  await vis(page.getByRole('radio', { name: /How well did you sleep\? 4 of 5/ })).click();
  await vis(btn(page, 'Save')).click();
  await page.waitForTimeout(500);
  await home(page);
  await tab(page, 'Health');
  const sleep = await vis(page.getByRole('button', { name: /^Sleep / })).getAttribute('aria-label');
  j.ok(/7h 45m|7 h 45|7:45/.test(sleep), 'sleep 10:45 PM → 6:30 AM = 7 h 45 min', sleep);
  // Weight
  await logWeight(page, WEIGHTS[3]);
  await home(page);
  const weight = await vis(page.getByRole('button', { name: /^Body weight \d/ })).getAttribute('aria-label');
  j.ok(weight.includes(`${lbText(WEIGHTS[3])} lb`), 'weigh-in shown on Home', weight);
  const cal = await calories(page);
  j.ok(cal.eaten === DAY_KCAL, 'Nutrition total matches the food log', cal.label);
  await waitSaved(page);
};

J[11] = async (S, j) => {
  let page = S.page;
  // Friday → Thursday: copy yesterday's meals, mark the day complete, weigh in.
  for (let d = 4; d <= 10; d++) {
    await jordanAt(S, at(d, '20:00'));
    page = S.page;
    await home(page);
    await tab(page, 'Nutrition');
    await vis(btn(page, 'Copy yesterday')).click();
    await toast(page, new RegExp(`Copied ${ENTRIES_PER_DAY} items from yesterday`));
    const sw = vis(page.getByRole('switch', { name: /Day fully logged/ }));
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
    await logWeight(page, WEIGHTS[d]);
  }
  j.ok(true, 'Nov 20–26: meals copied from the previous day, days marked complete, daily weigh-ins', Object.values(WEIGHTS).join(', ') + ' lb');
  await waitSaved(page);
  await closeCtx(S);
  page = await jordanAt(S, at(11, '08:00'));
  await home(page);
  await tab(page, 'Nutrition');
  // 1.6: the diary's "Weekly check-in due" card opens it.
  await vis(page.getByRole('button', { name: /^Weekly check-in/ })).click();
  await text(page, /^Average intake$/);
  const body = await page.evaluate(() => document.body.innerText);
  // The dates are an overline, which the browser reports in capitals.
  const range = /(?:\w{3}, )?(\w{3} \d+) – (?:\w{3}, )?(\w{3} \d+)/i.exec(body);
  const day = (x) => x.replace(/^(\w)(\w+)/, (_, a, b) => a.toUpperCase() + b.toLowerCase());
  // 1.6 reads the 28 days to yesterday; days not marked complete are left out, not counted as zero.
  j.ok(range && day(range[1]) === 'Oct 30' && day(range[2]) === 'Nov 26', 'check-in reads the 28 days through yesterday', range && range[0]);
  // One week after setup is too little to judge expenditure: 1.6 leaves out the first 10 days
  // after a target change (water and glycogen), needs 14 complete days and 8 weigh-ins, and
  // says so instead of guessing. The calculation itself is covered by tests/adaptiveKalman and
  // tests/nutrition.calc; this journey checks that the screen is honest and changes nothing.
  const days = /(\d+) of 28 days complete/.exec(body);
  j.ok(days && days[1] === '8', 'the 8 fully logged days are counted, out of the 28-day window', days && days[0]);
  const wait = /Not enough data to update your estimate yet\. Still needed: (.*?)\. The estimate needs/.exec(body);
  j.ok(wait && /first 10 days of your new target/.test(wait[1]) && /complete days? of logging/.test(wait[1]) && /weigh-in/.test(wait[1]), 'it says what is still needed: days past the 10-day settling period, complete days and weigh-ins', wait && wait[1]);
  const plan = S.plan.toLocaleString('en-US');
  await text(page, new RegExp(`^${plan} kcal$`));
  await text(page, 'Keep your current target');
  j.ok(true, `recommendation: keep the current ${plan} kcal`);
  await vis(btn(page, 'How this was worked out')).click();
  const lines = await page.getByText(/^• /).allInnerTexts();
  j.note(`Check-in explanation: ${lines.join(' ')}`);
  j.ok(lines.some((l) => /^• Starting point: the formula estimate/.test(l)) && lines.some((l) => /first 10 days after your target changed are left out/.test(l)), 'the explanation starts from the formula estimate and names the left-out days', `${lines.length} lines`);
  j.ok(!lines.some((l) => /\bkg\b/.test(l)), 'no kilograms in a pounds user\'s explanation');
  await j.shot(page, 'checkin', { key: true });
  await vis(page.getByRole('button', { name: 'Confirm and keep your target', exact: true })).click();
  await toast(page, /Check-in done\. Your target stays the same/);
  j.ok(true, 'Confirm → "Check-in done. Your target stays the same"');
  await vis(page.getByText(/^Kept$/)).waitFor();
  j.ok(true, 'check-in history shows the week as Kept');
  const to = S.plan;
  await home(page);
  const cal = await calories(page);
  j.ok(cal.target === to, 'Nutrition keeps the same calorie target', cal.label);
  S.newTarget = to;
  await waitSaved(page);
};

J[12] = async (S, j) => {
  let page = await jordanAt(S, at(11, '08:30'));
  await home(page);
  await tab(page, 'Profile');
  await vis(page.getByRole('button', { name: /^Export & import/ })).click();
  const dl = page.waitForEvent('download');
  await vis(page.getByRole('button', { name: /^Full backup \(JSON\)/ })).click();
  const download = await dl;
  const file = path.join(OUT, S.dev.key, download.suggestedFilename());
  await download.saveAs(file);
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  const live = (t) => (backup.tables[t] || []).filter((r) => r.deleted_at == null);
  const nW = live('workout_sessions').length;
  const nF = live('food_entries').length;
  const nB = live('body_measurements').filter((r) => r.kind === 'weight').length;
  j.ok(
    download.suggestedFilename() === 'forge-backup-2026-11-27.json' && nW === 2 && nF === 8 * ENTRIES_PER_DAY && nB === 9,
    'Full backup downloads a JSON file with everything',
    `${download.suggestedFilename()}: ${nW} workouts, ${nF} food entries, ${nB} weigh-ins`,
  );
  S.backupFile = file;
  await waitSaved(page);

  // A new phone / fresh browser profile.
  const fresh = await launch(S, 'restored', at(11, '09:00'));
  S.extra.push(fresh.ctx);
  const p2 = fresh.page;
  await p2.goto(U);
  await appReady(p2);
  await p2.waitForURL(/\/onboarding/, { timeout: 30_000 });
  const restoreBtn = vis(p2.getByRole('button', { name: /Restore from a backup/ }));
  const offered = await restoreBtn.waitFor({ timeout: 30_000 }).then(
    () => true,
    () => false,
  );
  j.ok(offered, 'first-run screen offers "Restore from a backup" (no need to set up a profile that the backup would then not replace)');
  const chooser = p2.waitForEvent('filechooser');
  await restoreBtn.click();
  await (await chooser).setFiles(file);
  await text(p2, 'Restore backup?');
  const sum = await text(p2, /\d+ workouts · \d+ food entries · \d+ weigh-ins/);
  j.ok(sum.startsWith(`2 workouts · ${8 * ENTRIES_PER_DAY} food entries · 9 weigh-ins`), 'restore sheet summarises the backup before anything changes', sum);
  const conflicts = await p2.getByText(/newer than the backup/).count();
  j.ok(conflicts === 0, 'nothing on the fresh device is newer than the backup, so nothing will be skipped');
  await j.shot(p2, 'restore-sheet');
  await vis(btn(p2, 'Restore')).click();
  await text(p2, `Good morning, ${USER.name}`, 30_000);
  j.ok(true, 'after restoring, the app opens on Home with the restored profile (onboarding skipped)');
  // Compare what the user sees.
  const weight = await vis(p2.getByRole('button', { name: /^Body weight \d/ })).getAttribute('aria-label');
  j.ok(weight.includes(`${lbText(WEIGHTS[10])} lb`), 'weights: latest weigh-in, in pounds (unit preference restored)', weight);
  const cal2 = await calories(p2);
  j.ok(cal2.target === S.newTarget, 'settings: the check-in calorie target came back', cal2.label);
  await tab(p2, 'Nutrition');
  await vis(btn(p2, 'Previous day')).click();
  // 1.6's day bar: "Yesterday" over "Thu, Nov 26".
  await text(p2, 'Thu, Nov 26');
  await text(p2, 'Yesterday');
  const eaten = await nutritionEaten(p2);
  j.ok(eaten === DAY_KCAL, "foods: yesterday's food log restored", `${eaten} kcal`);
  await tab(p2, 'Training');
  await vis(btn(p2, 'Workout history')).click();
  const pushes = await countOf(p2.getByText(/^Push$/), 2);
  j.ok(pushes === 2, 'workouts: both Push workouts are in the history', `${pushes}`);
  await p2
    .getByText(/^Push$/)
    .filter({ visible: true })
    .and(p2.locator(':not([inert] *)'))
    .last()
    .click();
  await p2.waitForURL(/\/history\/[^/]+$/);
  // Wait for the detail screen to render (the history list also names the exercises).
  const expected = [/135 lb × 8 reps/, /130 lb × 12 reps/, /Seat height: 4 · Backrest position: 3/, new RegExp(`Volume\\s+${VOLUME_1.toLocaleString('en-US')}\\b`)];
  const shown = await p2
    .waitForFunction(
      (res) => res.every((r) => new RegExp(r).test(document.body.innerText)),
      expected.map((r) => r.source),
      { timeout: 20_000 },
    )
    .then(
      () => true,
      () => false,
    );
  j.ok(shown, "sets: Monday's workout shows its bench and chest-press sets, the machine setup used and the same volume");
  await j.shot(p2, 'restored-workout');
  await home(p2);
  await tab(p2, 'Training');
  await vis(btn(p2, 'Gyms & equipment')).click();
  const gym = await vis(p2.getByRole('button', { name: new RegExp(`^${GYM}`) })).innerText();
  j.ok(/Active gym/.test(gym), 'gyms: Iron Works restored as the active gym', gym.replace(/\s+/g, ' '));
  await vis(p2.getByRole('button', { name: new RegExp(`^${GYM}`) })).click();
  await text(p2, MACHINE);
  await text(p2, /Seat height: 4/);
  j.ok(true, 'machine and its saved setup restored');

  // Newer changes on this device must survive restoring the (older) backup again, and the restore must ask first.
  await home(p2);
  await logWeight(p2, 186.4); // a new item
  await home(p2);
  await myWorkouts(p2);
  await vis(p2.getByRole('button', { name: new RegExp(`^Push\\b.*${esc(EX.bench)}`) })).click();
  await p2.waitForURL(/\/templates\//);
  await p2.getByLabel('Name', { exact: true }).fill('Push A'); // an item that is also in the backup, now newer here
  await btn(p2, 'Save changes').click();
  await toast(p2, /Changes saved/);
  await home(p2);
  await tab(p2, 'Profile');
  await vis(p2.getByRole('button', { name: /^Export & import/ })).click();
  const chooser2 = p2.waitForEvent('filechooser');
  await vis(p2.getByRole('button', { name: /^Restore a Forge backup/ })).click();
  await (await chooser2).setFiles(file);
  await text(p2, 'Restore backup?');
  const note = await text(p2, /newer than the backup and will be kept/);
  j.ok(/templates/.test(note), 'restoring the older backup again asks first and names what on this device is newer and will be kept', note);
  await j.shot(p2, 'restore-newer-kept', { key: true });
  await vis(btn(p2, 'Restore')).click();
  const t = await toast(p2, /Restored [\d,]+ items/);
  j.ok(/already up to date/.test(t), 'second restore skips what is already there', t);
  await home(p2);
  const w2 = await vis(p2.getByRole('button', { name: /^Body weight \d/ })).getAttribute('aria-label');
  j.ok(w2.includes('186.4 lb'), 'the weigh-in made after the backup is kept', w2);
  await myWorkouts(p2);
  const renamed = await vis(p2.getByRole('button', { name: 'Start Push A', exact: true }))
    .waitFor({ timeout: 20_000 })
    .then(
      () => 1,
      () => 0,
    );
  const old = await p2.getByRole('button', { name: 'Start Push', exact: true }).count();
  j.ok(renamed === 1 && old === 0, 'the template renamed after the backup keeps its newer name (not overwritten by the backup)');
  await waitSaved(p2);
  await fresh.ctx.close();
  S.extra = S.extra.filter((c) => c !== fresh.ctx);
};

J[13] = async (S, j) => {
  let page = await jordanAt(S, at(11, '10:00'));
  await home(page);
  await tab(page, 'Profile');
  await vis(page.getByRole('button', { name: /^Friends/ })).click();
  await page.getByLabel('Handle', { exact: true }).fill('jordan_lifts');
  await page.getByLabel('Display name', { exact: true }).fill(USER.name);
  await vis(btn(page, 'Create profile')).click();
  await vis(btn(page, 'Invite a friend')).click();
  await vis(btn(page, 'Create invite link')).click();
  const codeLabel = await vis(page.getByLabel(/^Invite code [A-Z0-9 ]+$/)).getAttribute('aria-label');
  const code = codeLabel.replace(/^Invite code /, '').replace(/ /g, '');
  j.ok(code.length >= 8, 'Jordan creates a Friends profile and an invite code', code);

  // Sam: a second phone with its own browser profile, same social world.
  const sam = await launch(S, 'sam', at(11, '10:05'), { user: 'u-sam' });
  S.extra.push(sam.ctx);
  const sp = sam.page;
  await onboard(sp, null, { name: 'Sam', sex: 'Male', age: 29, ft: 5, inch: 9, weightLb: 170, sessions: 3 });
  await btn(sp, 'Get started').click();
  await skipTour(sp);
  await text(sp, /Good morning, Sam/);
  await tab(sp, 'Profile');
  await vis(sp.getByRole('button', { name: /^Friends/ })).click();
  await sp.getByLabel('Handle', { exact: true }).fill('sam_squats');
  await sp.getByLabel('Display name', { exact: true }).fill('Sam');
  await vis(btn(sp, 'Create profile')).click();
  await vis(sp.getByRole('tab', { name: 'Friends', exact: true })).click();
  await vis(sp.getByLabel('Invite code', { exact: true })).fill(code);
  await vis(btn(sp, 'Open')).click();
  await text(sp, '@jordan_lifts');
  await vis(btn(sp, 'Accept')).click();
  await toast(sp, /You and Jordan are now friends/);
  j.ok(true, 'Sam opens the invite code and accepts: "You and Jordan are now friends"');

  // Jordan shares the Push workout with Sam.
  await home(page);
  await myWorkouts(page);
  await vis(page.getByRole('button', { name: new RegExp(`^Push\\b.*${esc(EX.bench)}`) })).click();
  await page.waitForURL(/\/templates\//);
  await vis(btn(page, 'Workout options')).click();
  await vis(page.getByRole('button', { name: /^Share\b/ })).click();
  await page.waitForURL(/\/share\?/);
  await vis(page.getByRole('button', { name: /^Send to friends in Forge/ })).click();
  await vis(btn(page, 'Sam')).click();
  await vis(btn(page, 'Share with 1')).click();
  await toast(page, /^Shared$/);
  j.ok(true, 'Jordan: Workout options → Share → Send to friends in Forge → Sam → "Shared"');

  // Sam imports it.
  await home(sp);
  await tab(sp, 'Profile');
  await vis(sp.getByRole('button', { name: /^Friends/ })).click();
  const row = vis(sp.getByText(/^Workout from Jordan/));
  j.ok(true, 'Sam\'s Friends feed lists it under "Shared with you"', `Push — ${await row.innerText()}`);
  await row.click();
  await text(sp, 'Jordan shared');
  for (const [, name] of PICK) await text(sp, name);
  const shared = await sp.evaluate(() => document.body.innerText);
  j.ok(/3 × 5–8/.test(shared) && /3 × 8–12/.test(shared), 'Sam sees "Jordan shared" with all four exercises, sets and rep ranges');
  await j.shot(sp, 'shared-template', { key: true });
  await vis(btn(sp, 'Import as my copy')).click();
  await toast(sp, /^Imported/);
  await sp.waitForURL(/\/templates\//);
  for (const [, name] of PICK) await vis(sp.getByText(name, { exact: true })).waitFor();
  j.ok(true, 'Sam imports their own copy of the template');
  await home(sp);
  await myWorkouts(sp);
  await vis(btn(sp, 'Start Push')).waitFor();
  await home(sp);
  await tab(sp, 'Training');
  const hist = await sp.getByRole('button', { name: /^Repeat last workout/ }).count();
  j.ok(hist === 0, "Sam can start Push; none of Jordan's workouts came with it");
  await waitSaved(sp);
  await sam.ctx.close();
  S.extra = S.extra.filter((c) => c !== sam.ctx);
  j.note(
    'Social backend: the in-memory world from src/features/social/memoryApi.ts, shared by both browsers through page.exposeBinding (stub build). The Supabase path is not exercised end to end here; its row-level security is covered by `npm run test:db` against PostgreSQL 16.',
  );
  j.note('Backend-free sharing: workout summaries share as plain text (J6). Templates have no backend-free path (no share-as-text/link), so sharing a template needs the Friends backend.');
};

J[14] = async (S, j) => {
  let page = await jordanAt(S, at(11, '11:00'));
  await home(page);
  const cdp = await S.ctx.newCDPSession(page);
  const man = await cdp.send('Page.getAppManifest');
  const manifest = JSON.parse(man.data || '{}');
  j.ok(
    manifest.display === 'standalone' && /\/forge\/?/.test(manifest.start_url || '') && (manifest.icons || []).some((i) => /512/.test(i.sizes)),
    'web app manifest: standalone, start_url under /forge/, 512 px icon',
    `${manifest.name}, ${manifest.display}, ${manifest.start_url}`,
  );
  const inst = await cdp.send('Page.getInstallabilityErrors');
  j.ok(inst.installabilityErrors.length === 0, 'Chromium reports no installability errors', JSON.stringify(inst.installabilityErrors));
  const sw = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    return { controlled: !!navigator.serviceWorker.controller, scope: r && new URL(r.scope).pathname };
  });
  j.ok(sw.controlled && sw.scope === '/forge/', 'service worker controls the page, scope /forge/', JSON.stringify(sw));
  await tab(page, 'Profile');
  await vis(page.getByRole('button', { name: /^Install & offline/ })).click();
  await text(page, 'Running in your browser');
  const guide = await page.evaluate(() => document.body.innerText);
  if (S.dev.key === 'iphone') j.ok(/Add to Home Screen/.test(guide), 'iPhone user agent: in-app guide explains Share → Add to Home Screen');
  else j.ok(/Install app|Add to Home screen/.test(guide), 'Android user agent: in-app guide offers Install app / Add to Home screen');
  await j.shot(page, 'install-guide');
  // Installed and opened from the Home Screen icon, with the phone offline: browser closed,
  // network off, server down, then a cold start from the installed scope.
  await closeCtx(S);
  await down();
  const off = await launch(S, 'jordan', at(11, '12:00'), { offline: true, installed: true });
  S.ctx = off.ctx;
  S.page = off.page;
  page = off.page;
  await home(page);
  await text(page, `Good afternoon, ${USER.name}`);
  const w = await vis(page.getByRole('button', { name: /^Body weight \d/ })).getAttribute('aria-label');
  j.ok(w.includes(`${lbText(WEIGHTS[10])} lb`), 'offline cold start from the installed scope: Home with all data', w);
  await tab(page, 'Training');
  await vis(btn(page, 'Workout history')).click();
  const n = await countOf(page.getByText(/^Push$/), 2);
  j.ok(n === 2, 'offline: workout history available', `${n} workouts`);
  await home(page);
  await tab(page, 'Profile');
  await vis(page.getByRole('button', { name: /^Install & offline/ })).click();
  await text(page, 'Installed app');
  j.ok(true, 'opened as an installed app (standalone display mode emulated), the screen says "Installed app"');
  await j.shot(page, 'installed-offline', { key: true });
  await up();
  j.note(
    'Also covered by e2e/pwa.spec.cjs (not repeated): update download + "Restart to update" with a workout running, two tabs (single writer), renderer crash after a write, deep links through 404.html, large-database save cost.',
  );
};

// ───────────────────────────── main ─────────────────────────────

function cp(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  if (fs.existsSync(src)) fs.cpSync(src, dst, { recursive: true });
}

async function runDevice(key) {
  const dev = DEVICES[key];
  if (!dev) throw new Error(`unknown device ${key}`);
  report.devices[key] = dev.label;
  const S = { dev, profiles: path.join(OUT, 'profiles', key), errors: [], extra: [], anchor: { story: at(0, '07:30'), real: Date.now() }, plan: null, newTarget: null };
  S.udd = path.join(S.profiles, 'jordan');
  const ckpt = (n) => path.join(OUT, 'checkpoints', key, `after-${n}`);
  fs.mkdirSync(path.join(OUT, key), { recursive: true });
  const memory = loadSocial(() => storyNow(S));
  S.world = memory.createMemorySocialWorld();
  S.world.addUser('u-jordan', null);
  S.world.addUser('u-sam', null);
  if (FROM > 1) {
    const c = ckpt(FROM - 1);
    if (!fs.existsSync(path.join(c, 'state.json'))) throw new Error(`no checkpoint ${c}; run with --checkpoints first`);
    cp(path.join(c, 'profiles'), S.profiles);
    Object.assign(S, JSON.parse(fs.readFileSync(path.join(c, 'state.json'), 'utf8')));
    S.anchor = { story: S.storyAt, real: Date.now() };
  } else fs.rmSync(S.profiles, { recursive: true, force: true });
  fs.mkdirSync(S.profiles, { recursive: true });
  for (let n = FROM; n <= TO; n++) {
    await journey(S, n, (j) => J[n](S, j));
    if (CHECKPOINTS) {
      const t = storyNow(S);
      const open = !!S.ctx;
      await closeCtx(S);
      cp(S.profiles, path.join(ckpt(n), 'profiles'));
      fs.writeFileSync(path.join(ckpt(n), 'state.json'), JSON.stringify({ storyAt: t, plan: S.plan, newTarget: S.newTarget, backupFile: S.backupFile }));
      if (open && n < TO && ![7, 11].includes(n + 1)) {
        await jordanAt(S, t);
        if (n + 1 >= 5 && n + 1 <= 9) {
          await S.page.goto(`${U}workout`);
          await appReady(S.page);
        }
      }
    }
  }
  await closeCtx(S);
  for (const c of S.extra) await c.close().catch(() => {});
  const errs = [...new Set(S.errors)].filter((e) => !/favicon|ERR_INTERNET_DISCONNECTED|net::ERR_|Failed to load resource/.test(e));
  report.consoleErrors = report.consoleErrors || {};
  report.consoleErrors[key] = errs.slice(0, 30);
}

(async () => {
  await up();
  console.log(`Serving ${SITE} (build ${BUILD}) at ${U}`);
  try {
    for (const key of WANT) await runDevice(key);
  } finally {
    await down().catch(() => {});
    writeReport();
    if (!KEEP_BUILD) fs.rmSync(BUILD_DIR, { recursive: true, force: true });
  }
  const failed = report.journeys.filter((x) => x.result !== 'pass');
  console.log(`\n${report.journeys.length - failed.length}/${report.journeys.length} journeys passed. Report: ${path.join(OUT, 'journeys.json')}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
