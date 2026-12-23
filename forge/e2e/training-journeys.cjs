#!/usr/bin/env node
/**
 * Phase 11 journeys, end to end: the built PWA driven through its UI in Chromium (Playwright),
 * checking what the screen shows. One journey = one fresh browser context with its own seed and
 * clock, so a failure never carries into the next journey.
 *
 *   node scripts/build-pwa.mjs --base /forge --out <dist>
 *   node e2e/training-journeys.cjs <dist> [--out DIR] [--only 1,2,17] [--devices iphone13,desktop]
 *        [--port 8340] [--dsf 1] [--curate DIR] [--suite usability]
 *
 *   --only     journey numbers (the user's Phase 11 numbering, 1–30).
 *   --devices  keys of VIEWPORTS in e2e/lib.cjs (default iphone13,desktop).
 *   --dsf      device scale factor for screenshots (default 1).
 *   --curate   also save each journey's key screenshot as JPEG q80 to DIR/<device>-NN-name.jpg.
 *   --suite    "usability" runs the Phase 11.1 usability journeys (101–115, e2e/usability-journeys.cjs)
 *              instead of the Phase 11 journeys; the report is then DIR/usability-journeys.json.
 *
 * Output: DIR/training-journeys.json (per journey and device: result, what was asserted, notes,
 * timings, screenshots) and DIR/<device>/NN-name.png. A failing journey also leaves
 * DIR/<device>/NN-FAILED.png and NN-FAILED.txt (the route and the page text).
 *
 * DEVICES ARE CHROMIUM EMULATION, NOT PHYSICAL DEVICES. "iphone13" is headless Chromium with the
 * iPhone 13 viewport, touch, an iPhone user agent and safe-area insets; it is not Safari/WebKit.
 * "desktop" is headless Chromium at 1280×800.
 *
 * Clock: Monday 14 Dec 2026, 09:30, Europe/London (en-GB), set with Playwright's clock API before
 * the page loads; journeys that need another day move it with clock.fastForward.
 *
 * Journeys 4–10 and 12 drive the guided plan builder (/plans/build). Journeys 13–15, 23 and 24
 * read the Training dashboard: the week strip's day cells ("Monday, Dec 14, Planned, today"),
 * the day sheet, the Today card and the links; 26 and 30 read its Strength progress. Journey 21 (update from 1.4) runs in
 * e2e/upgrade.cjs against a real 1.4.0 profile; it is recorded as a pointer here, not repeated.
 */
'use strict';

// The seed (e2e/seed.cjs) works in Node's local time: match the browser's time zone.
process.env.TZ = 'Europe/London';

const fs = require('fs');
const os = require('os');
const path = require('path');

let playwright;
try {
  playwright = require('playwright');
} catch {
  console.error('This script needs Playwright (require("playwright")) with Chromium installed.');
  process.exit(2);
}
const { chromium } = playwright;
const { VIEWPORTS, serve, newContext, go, seed, makeBackup } = require('./lib.cjs');
const SEED = require('./seed.cjs');

// ───────────────────────────── arguments ─────────────────────────────

const argv = process.argv.slice(2);
const VALUED = new Set(['--out', '--only', '--devices', '--port', '--dsf', '--curate', '--suite']);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : def;
};
const DIST = argv.find((a, i) => !a.startsWith('--') && !VALUED.has(argv[i - 1]));
if (!DIST || !fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('usage: node e2e/training-journeys.cjs <dist> [--out DIR] [--only 1,2,17] [--devices iphone13,desktop] [--port 8340] [--dsf 1] [--curate DIR]');
  process.exit(2);
}
const OUT = path.resolve(opt('out', path.join(os.tmpdir(), 'forge-training-journeys')));
const PORT = Number(opt('port', 8340));
const DSF = Number(opt('dsf', 1));
const CURATE = opt('curate') ? path.resolve(opt('curate')) : null;
const SUITE = opt('suite', 'phase11');
const REPORT_FILE = SUITE === 'usability' ? 'usability-journeys.json' : 'training-journeys.json';
const DEVICES = opt('devices', 'iphone13,desktop')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
for (const d of DEVICES)
  if (!VIEWPORTS[d]) {
    console.error(`Unknown device "${d}". Use keys of VIEWPORTS in e2e/lib.cjs: ${Object.keys(VIEWPORTS).join(', ')}`);
    process.exit(2);
  }
const ONLY = opt('only')
  ? new Set(
      opt('only')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter(Boolean),
    )
  : null;
fs.mkdirSync(OUT, { recursive: true });
if (CURATE) fs.mkdirSync(CURATE, { recursive: true });

// ───────────────────────────── time ─────────────────────────────

/** Europe/London is on GMT in December, so the wall clock equals UTC. */
const at = (day, hm = '09:30') => Date.parse(`${day}T${hm}:00Z`);
const T0 = at('2026-12-14', '09:30'); // Monday
const DAY = 86_400_000;
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (key, n) => dayKey(Date.parse(`${key}T12:00:00Z`) + n * DAY);
/** How the app prints a day ("Mon, Dec 14"), en-GB locale with the app's own month-first format. */
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDay = (key) => {
  const d = new Date(`${key}T12:00:00Z`);
  return `${WD[d.getUTCDay()]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
};
const longDay = (key) => {
  const d = new Date(`${key}T12:00:00Z`);
  return `${WD_LONG[d.getUTCDay()]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

// ───────────────────────────── journeys list ─────────────────────────────

const PHASE11 = {
  1: 'Basic onboarding',
  2: 'Tutorial',
  3: 'Skip, then replay the tutorial',
  4: 'Beginner 3-day full body',
  5: 'Intermediate 5-day',
  6: 'Advanced 6-day push/pull/legs',
  7: 'Different Push A and Push B variations',
  8: 'Prioritise shoulders and arms',
  9: 'Fully custom routine',
  10: 'Dumbbell-only home routine',
  11: 'Substitutions based on equipment',
  12: 'Edit sets, reps, RIR and rest',
  13: 'Activate and follow a weekly plan',
  14: 'Reschedule a missed workout',
  15: 'Rolling rotation',
  16: 'Complete a workout with progression',
  17: 'Demonstrations and alternatives',
  18: 'Temporary substitution during a workout',
  19: 'Close and reopen an active workout',
  20: 'Fully offline',
  21: 'Update from the previous version',
  22: 'History, themes and Home kept',
  23: 'Export and restore',
  24: 'Switch plans',
  25: 'Change equipment',
  26: 'Accurate strength analytics',
  27: 'Long history',
  28: 'Unit change without corrupting data',
  29: 'Appearance changes',
  30: 'Gamification disabled',
};
/** The suite's journeys (the usability suite fills this from e2e/usability-journeys.cjs). */
const NAMES = SUITE === 'usability' ? {} : PHASE11;
/** Journeys that cannot run yet: { id: 'TODO …' }. None at the moment. */
const PENDING = {};
const EXTERNAL = {
  21: {
    pointer: 'e2e/upgrade.cjs',
    how: [
      'node e2e/upgrade.cjs --create DIR            # with a 1.4.0 build: fills a real 1.4.0 profile',
      'node e2e/upgrade.cjs --verify DIR            # opens that profile with the current build and checks every row survived',
      'node e2e/upgrade.cjs --verify COPY --local DIST',
    ],
    note: 'Run by the integrator against a real 1.4.0 profile; not repeated here.',
  },
};

// ───────────────────────────── report ─────────────────────────────

const BUILD = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(DIST, 'version.json'), 'utf8'));
  } catch {
    return null;
  }
})();
const ENVIRONMENT =
  'Chromium emulation (Playwright, headless Chromium on Linux): viewport, touch, user agent and safe-area insets of the named device. NOT physical devices and NOT Safari/WebKit.';
const report = {
  generatedAt: new Date().toISOString(),
  build: BUILD,
  environment: ENVIRONMENT,
  playwright: (() => {
    try {
      return require('playwright/package.json').version;
    } catch {
      return null;
    }
  })(),
  clock: 'Mon 2026-12-14 09:30 Europe/London (Playwright clock API), en-GB locale; journeys move it forward where they need another day',
  devices: Object.fromEntries(DEVICES.map((d) => [d, `${VIEWPORTS[d].label} ${VIEWPORTS[d].width}×${VIEWPORTS[d].height} — Chromium emulation, not a physical device`])),
  journeys: [],
  summary: null,
};
function writeReport() {
  const by = (r) => report.journeys.filter((x) => x.result === r).length;
  report.summary = { pass: by('pass'), fail: by('fail'), pending: by('pending'), external: by('external') };
  fs.writeFileSync(path.join(OUT, REPORT_FILE), JSON.stringify(report, null, 2));
}

// ───────────────────────────── runner ─────────────────────────────

let browser;
let server;

class Journey {
  constructor(id, dev) {
    this.id = id;
    this.dev = dev;
    this.asserted = [];
    this.notes = [];
    this.shots = [];
    this.key = null;
    this.timings = null;
    this.contexts = [];
    this.page = null;
    this.errors = [];
  }
  get nn() {
    return String(this.id).padStart(2, '0');
  }
  get wide() {
    return !VIEWPORTS[this.dev].mobile;
  }
  /** Records an assertion that held; throws (failing the journey) when it did not. */
  ok(cond, what, detail) {
    const d = detail === undefined ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
    if (!cond) throw new Error(`${what}${d ? ` (got${d.slice(1)})` : ''}`);
    this.asserted.push(`${what}${d}`);
  }
  note(s) {
    this.notes.push(s);
  }
  async shot(page, name, { key = false } = {}) {
    const rel = path.join(this.dev, `${this.nn}-${name}.png`);
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT, rel) }).catch(() => {});
    this.shots.push(rel);
    if (key) {
      this.key = rel;
      if (CURATE) await page.screenshot({ path: path.join(CURATE, `${this.dev}-${this.nn}-${name}.jpg`), type: 'jpeg', quality: 80 }).catch(() => {});
    }
  }
  /** A fresh browser context with the journey clock installed before the first page. */
  async open({ time = T0, scheme = 'dark' } = {}) {
    const ctx = await newContext(browser, this.dev, { colorScheme: scheme, dpr: DSF });
    ctx.setDefaultTimeout(20_000);
    await ctx.clock.install({ time });
    this.contexts.push(ctx);
    const page = await this.page_(ctx);
    return { ctx, page };
  }
  /** A persistent profile (survives closing the browser), for closing, killing and offline starts. */
  async openPersistent(dir, { time = T0, offline = false, scheme = 'dark' } = {}) {
    const vp = VIEWPORTS[this.dev];
    const ctx = await chromium.launchPersistentContext(dir, {
      headless: true,
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: DSF,
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
      userAgent: vp.ua,
      colorScheme: scheme,
      locale: 'en-GB',
      timezoneId: 'Europe/London',
      serviceWorkers: 'allow',
      acceptDownloads: true,
      offline,
    });
    ctx.setDefaultTimeout(20_000);
    await ctx.clock.install({ time });
    this.contexts.push(ctx);
    const page = await this.page_(ctx, ctx.pages()[0]);
    return { ctx, page };
  }
  async page_(ctx, existing) {
    const page = existing || (await ctx.newPage());
    page.on('pageerror', (e) => this.errors.push(`pageerror: ${String(e.message || e).slice(0, 200)}`));
    const safe = VIEWPORTS[this.dev].safe;
    if (safe.top || safe.bottom) {
      try {
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: safe.top, bottom: safe.bottom, left: 0, right: 0 } });
      } catch {
        /* older Chromium: insets stay 0 */
      }
    }
    this.page = page;
    return page;
  }
  async close() {
    for (const c of this.contexts) await c.close().catch(() => {});
    this.contexts = [];
  }
}

async function runOne(id, dev) {
  const base = { id, name: NAMES[id], device: dev, deviceLabel: report.devices[dev] };
  if (PENDING[id]) {
    report.journeys.push({ ...base, result: 'pending', seconds: 0, asserted: [], todo: PENDING[id] });
    console.log(`[${dev}] J${id} ${NAMES[id]}: pending`);
    return;
  }
  if (EXTERNAL[id]) {
    report.journeys.push({ ...base, result: 'external', seconds: 0, asserted: [], ...EXTERNAL[id] });
    console.log(`[${dev}] J${id} ${NAMES[id]}: external (${EXTERNAL[id].pointer})`);
    return;
  }
  const j = new Journey(id, dev);
  const t = Date.now();
  console.log(`\n[${dev}] J${id} ${NAMES[id]}`);
  let error = null;
  try {
    await RUN[id](j);
  } catch (e) {
    error = String(e && e.message ? e.message : e).split('\n')[0];
    console.log(
      `  ✗ ${String(e && e.stack ? e.stack : e)
        .split('\n')
        .slice(0, 12)
        .join(' | ')}`,
    );
    for (const [k, ctx] of j.contexts.entries())
      for (const [m, p] of ctx.pages().entries()) {
        if (p.isClosed()) continue;
        const stem = path.join(OUT, dev, `${j.nn}-FAILED${k || m ? `-${k}-${m}` : ''}`);
        await p.screenshot({ path: `${stem}.png` }).catch(() => {});
        const txt = await p.evaluate(() => `${location.pathname}${location.search}\n\n${document.body.innerText}`).catch(() => '');
        fs.writeFileSync(`${stem}.txt`, txt);
        j.shots.push(path.relative(OUT, `${stem}.png`));
      }
  }
  await j.close();
  const seconds = Math.round((Date.now() - t) / 100) / 10;
  for (const a of j.asserted) console.log(`  ✓ ${a}`);
  for (const n of j.notes) console.log(`  · ${n}`);
  console.log(`  ${error ? 'FAIL' : 'PASS'} (${seconds} s)`);
  report.journeys.push({
    ...base,
    result: error ? 'fail' : 'pass',
    seconds,
    asserted: j.asserted,
    error,
    notes: j.notes,
    ...(j.timings ? { timings: j.timings } : {}),
    pageErrors: [...new Set(j.errors)].slice(0, 10),
    screenshot: j.key ?? j.shots[j.shots.length - 1] ?? null,
    screenshots: j.shots,
  });
  writeReport();
}

// ───────────────────────────── page helpers ─────────────────────────────

const btn = (page, name) => page.getByRole('button', { name, exact: true });
/** Visible and on the active screen: inactive tab screens stay rendered but are marked inert. */
const vis = (loc) => loc.filter({ visible: true }).and(loc.page().locator(':not([inert] *)')).first();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const appReady = (page, timeout = 45_000) => page.waitForFunction(() => typeof window.__forgePersist === 'function', null, { timeout });
/** Waits until the debounced IndexedDB save has caught up with everything done so far. */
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
/** Full page load of a route (relative to /forge/), then waits for the app. */
async function open(page, route = '') {
  await go(page, server, route);
  await appReady(page);
}
async function reload(page) {
  await waitSaved(page);
  await page.reload({ waitUntil: 'load' });
  await appReady(page);
  await page.waitForFunction(() => (document.getElementById('root')?.innerText || '').trim().length > 10, null, { timeout: 30_000 });
}
const route = (page) => decodeURIComponent(new URL(page.url()).pathname.replace(/^\/forge/, '') || '/');
async function text(page, re, timeout = 20_000) {
  const loc = vis(page.getByText(re));
  await loc.waitFor({ timeout });
  return (await loc.innerText()).trim();
}
const toast = (page, re, timeout = 15_000) => text(page, re, timeout);
/** True when `loc` becomes visible within `ms`. */
const shows = (loc, ms = 3000) =>
  loc.waitFor({ state: 'visible', timeout: ms }).then(
    () => true,
    () => false,
  );
/** Polls until `loc` matches `n` elements on the active screen (or the timeout); returns the last count. */
async function countOf(loc, n, timeout = 15_000) {
  const scoped = loc.filter({ visible: true }).and(loc.page().locator(':not([inert] *)'));
  const end = Date.now() + timeout;
  let c = await scoped.count();
  while (c !== n && Date.now() < end) {
    await loc.page().waitForTimeout(200);
    c = await scoped.count();
  }
  return c;
}
/** Bottom tab (phones) or side navigation link (wide windows). */
async function nav(j, page, name) {
  const loc = j.wide ? page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name, exact: true }) : page.getByRole('tab', { name, exact: true });
  await vis(loc).click();
  await page.waitForTimeout(300);
}
/**
 * Waits for running CSS animations to end. react-native-web adds a Modal to its stack of active
 * modals (the one Esc closes) only when its fade-in animation ends, about 250 ms after it shows.
 */
const animationsDone = (page) => page.waitForFunction(() => !document.getAnimations().some((a) => a.playState === 'running'), null, { timeout: 5000 }).catch(() => {});
/** The app tour's step titles (1.5.1: the status window and Strength progress steps were added). */
const TOUR_TITLES = ['Home', 'Your status window', 'Make Home yours', 'Training', 'Strength progress', 'Nutrition', 'Health', 'Profile', 'Create your first plan'];
const TOUR_N = TOUR_TITLES.length;
const tourDialog = (page, n, title) => page.getByRole('dialog', { name: n ? `Step ${n} of ${TOUR_N}, ${title}` : new RegExp(`^Step \\d of ${TOUR_N}, `) });
/**
 * A tour step's bubble is laid out at opacity 0 (centred) while it measures the part it points at,
 * then moves next to it and fades in. Its title, and so the dialog's name, change at once, so wait
 * until the bubble shows and has stopped moving before pressing anything, as a person would.
 */
const tourShown = (page) =>
  page
    .waitForFunction(
      () => {
        const d = [...document.querySelectorAll('[role="dialog"][aria-labelledby^="tour-title-"]')].pop();
        const r = d && getComputedStyle(d).opacity === '1' ? d.getBoundingClientRect() : null;
        const k = r ? `${d.getAttribute('aria-labelledby')} ${r.x},${r.y},${r.width},${r.height}` : '';
        const same = !!k && window.__tourBox === k;
        window.__tourBox = k;
        return same;
      },
      null,
      { polling: 120, timeout: 5000 },
    )
    .catch(() => {});
const bodyText = (page) => page.evaluate(() => document.body.innerText);
/** The tour's cut-out ring (a box) is around the element `loc` points at. */
async function ringAround(ring, loc) {
  const b = ring ? await loc.boundingBox().catch(() => null) : null;
  return !!b && b.x >= ring.x - 1 && b.y >= ring.y - 1 && b.x + b.width <= ring.x + ring.width + 1 && b.y + b.height <= ring.y + ring.height + 1;
}
/** Presses and holds at a point (a finger on touch devices, the mouse otherwise); returns the release. */
async function pressAt(j, page, x, y) {
  if (!j.wide) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    return async () => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach().catch(() => {});
    };
  }
  await page.mouse.move(x, y);
  await page.mouse.down();
  return () => page.mouse.up();
}

// Workout screen.
const card = (page, name) =>
  page
    .locator('div')
    .filter({ has: btn(page, `${name}. How to do it and details`) })
    .filter({ has: btn(page, `Add a set to ${name}`) })
    .last();
async function setValues(c, label, kg, reps, rir) {
  if (kg != null) await c.getByLabel(`${label} weight in kg`, { exact: true }).fill(String(kg));
  if (reps != null) await c.getByLabel(`${label} reps`, { exact: true }).fill(String(reps));
  if (rir == null) return;
  // 1.6: the RIR column is off by default (effort is one tap on the rest timer). Typing RIR on
  // every row is what a lifter who wants it does: switch on "RIR column on every set" once.
  const field = c.getByLabel(`${label} reps in reserve`, { exact: true });
  if (!(await field.count())) await effortColumn(c);
  await field.fill(String(rir));
}
/** Switches on the logger's RIR column from an exercise card's menu (a setting kept for every exercise). */
async function effortColumn(c) {
  const page = c.page();
  // The card's "<exercise> options" menu (not a set's "Set type, effort and options").
  await c.getByRole('button', { name: /^(?!.*, effort and options$).+ options$/ }).first().click();
  const sw = page.getByRole('switch', { name: 'RIR column on every set', exact: true });
  await sw.waitFor();
  if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  // Close it with the sheet's own Close button. Escape only works once the sheet's 250 ms opening
  // animation has finished (react-native-web makes a modal active then), which a fast script can beat.
  await page.locator('[aria-modal="true"]').filter({ has: sw }).getByRole('button', { name: 'Close', exact: true }).click();
  await sw.waitFor({ state: 'detached', timeout: 5_000 });
}
async function setInputs(c, label) {
  await vis(c.getByRole('checkbox', { name: new RegExp(`^(Complete ${esc(label)}|${esc(label)} done\\. Tap to undo)$`) })).waitFor();
  await vis(c.getByLabel(`${label} reps`, { exact: true })).waitFor();
  const v = async (l) => ((await c.getByLabel(l, { exact: true }).count()) ? c.getByLabel(l, { exact: true }).inputValue() : null);
  return { kg: await v(`${label} weight in kg`), reps: await v(`${label} reps`), rir: await v(`${label} reps in reserve`), done: (await c.getByRole('checkbox', { name: `${label} done. Tap to undo`, exact: true }).count()) === 1 };
}
async function tick(c, label) {
  await c.getByRole('checkbox', { name: `Complete ${label}`, exact: true }).click();
  await c.getByRole('checkbox', { name: `${label} done. Tap to undo`, exact: true }).waitFor();
}


/** The open sheet (a Modal) whose header is `title`. */
const sheetOf = (page, title) =>
  page
    .locator('[aria-modal="true"]')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    .last();

/** Exercise names on the workout screen, in order. */
async function exerciseNames(page) {
  await vis(page.getByRole('button', { name: /^Add a set to / })).waitFor({ timeout: 20_000 });
  const labels = await page.getByRole('button', { name: /^Add a set to / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  return labels.map((l) => l.replace(/^Add a set to /, ''));
}
/** Types and ticks working sets on one exercise ([[kg, reps, rir?], …] → Set 1, Set 2, …). */
async function logSets(page, name, sets) {
  const c = card(page, name);
  for (let i = 0; i < sets.length; i++) {
    const [kg, reps, rir] = sets[i];
    await setValues(c, `Set ${i + 1}`, kg, reps, rir);
    await tick(c, `Set ${i + 1}`);
  }
}
async function finishWorkout(page) {
  await vis(btn(page, 'Finish')).click();
  await vis(page.getByRole('button', { name: /^(Finish workout|Finish without them)$/ })).click();
  await page.waitForURL(/\/workout\/summary/, { timeout: 20_000 });
  await text(page, 'Workout complete');
}
async function saveSummary(page) {
  await vis(btn(page, 'Finish and save')).click();
  await page.waitForURL((u) => !/\/workout/.test(u.pathname), { timeout: 20_000 });
}

/** Saves a premade plan (/plans/<id> › "Save to my plans"); returns the new plan's id. */
async function savePremade(page, planId, name) {
  await open(page, `plans/${planId}`);
  await text(page, name);
  await vis(btn(page, 'Save to my plans')).click();
  await toast(page, 'Saved to your training plans');
  await page.waitForURL(/\/programs\/[^/]+$/, { timeout: 15_000 });
  return route(page).split('/').pop();
}
/** "Activate training plan" on a draft's plan screen, then the start option named `choice`. */
async function startPlan(page, choice, sheetTitle = 'Activate training plan') {
  await vis(btn(page, 'Activate training plan')).click();
  const sh = sheetOf(page, sheetTitle);
  await sh.waitFor();
  const row = sh.getByRole('button', { name: choice, exact: true });
  const first = (await row.innerText()).split('\n').find((l) => /^First workout:/.test(l)) ?? null;
  await row.click();
  await toast(page, 'Training plan scheduled on your calendar');
  return first;
}

/** A day on the Training calendar ("Monday, Dec 14, Planned, today"); expands the month on phones when needed. */
async function dayLabel(page, key) {
  const cell = vis(page.getByRole('button', { name: new RegExp(`^${esc(longDay(key))}(,|$)`) }));
  if (!(await shows(cell, 4000))) {
    // Phones show one week; the month opens from "Month" (or, in the calendar card, "Show the whole month").
    const more = page.getByRole('button', { name: /^(Show the whole month|Show the month calendar)$/ });
    if (await more.count()) await vis(more).click();
    await cell.waitFor({ timeout: 10_000 });
  }
  return cell.getAttribute('aria-label');
}
async function openDay(page, key, todayKey) {
  await dayLabel(page, key);
  await vis(page.getByRole('button', { name: new RegExp(`^${esc(longDay(key))}(,|$)`) })).click();
  const rel = key === todayKey ? 'Today' : key === addDays(todayKey, 1) ? 'Tomorrow' : key === addDays(todayKey, -1) ? 'Yesterday' : null;
  const title = rel ? `${rel} · ${shortDay(key)}` : new RegExp(`· ${esc(shortDay(key))}$`);
  const sh = page
    .locator('[aria-modal="true"]')
    .filter({ has: page.getByRole('heading', { name: title }) })
    .last();
  await sh.waitFor();
  return sh;
}
/** The text of a scheduled card in the day sheet (name + "Planned · Training plan · …"). */
async function dayCards(sh) {
  return (await sh.innerText()).replace(/\n+/g, ' | ');
}
async function closeSheet(sh) {
  await sh.getByRole('button', { name: 'Close', exact: true }).click();
  await sh.waitFor({ state: 'hidden' });
}
/**
 * The Training tab's Today card, as one line of text ("TODAY · MONDAY, DEC 14 | … | Upper A | …").
 * It is the innermost block holding both the "Today · …" overline and the card's main action or state.
 */
async function todayCard(page) {
  const card = page
    .locator('div')
    .filter({ has: page.getByText(/^Today · /i) })
    .filter({ has: page.getByText(/^(Start workout|Rest day|Workout complete|No workout planned|Start with a training plan|Nothing planned today|Resume workout)$/) })
    .filter({ visible: true })
    .and(page.locator(':not([inert] *)'))
    .last();
  await card.waitFor({ timeout: 20_000 });
  return (await card.innerText()).replace(/\s*\n+\s*/g, ' | ');
}
/** Strength progress rows on the Training tab ("Bench Press (Barbell). Latest 72.5 kg × 6, …. est. 1RM 87 kg"). */
async function strengthRows(page) {
  const loc = page.getByRole('button', { name: /\. (Latest .+|No sessions in the last 6 months)/ });
  await vis(loc).waitFor({ timeout: 20_000 });
  return loc.evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label')));
}
/** Rank badges inside the Strength progress rows. */
const strengthRanks = (page) =>
  page.getByRole('button', { name: /\. (Latest .+|No sessions in the last 6 months)/ }).evaluateAll((els) =>
    els.filter((e) => !e.closest('[inert]')).flatMap((e) => [...e.querySelectorAll('[aria-label^="Rank "]')].map((r) => r.getAttribute('aria-label'))),
  );


// ───────────────────────────── seed additions ─────────────────────────────
// Rows added to a lib.seed() backup (opts.extend) in the backup's own format (see e2e/seed.cjs).

let seq = 0;
const uuid = () => `0000e2e0-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}`;
function put(b, table, r, ts = T0 - 40 * DAY) {
  (b.tables[table] = b.tables[table] || []).push({ created_at: ts, updated_at: ts, deleted_at: null, ...r });
  return r.id;
}
function addGym(b, name, { unavailable = null, active = false } = {}) {
  const id = put(b, 'gyms', { id: uuid(), name, notes: null, is_default: 0, unavailable_json: unavailable ? JSON.stringify(unavailable) : null });
  if (active) b.tables.preferences[0].active_gym_id = id;
  return id;
}
/**
 * A saved workout: [{ id, sets, repMin, repMax, rir, rest, targetReps }]. Each set plans the top
 * of the range unless `targetReps` says otherwise (null: no planned reps, as in a workout saved
 * from a training plan, which keeps only the range).
 */
function addTemplate(b, name, exercises) {
  const tid = put(b, 'workout_templates', { id: uuid(), folder_id: null, name, notes: null, warmup_notes: null, position: 0 });
  exercises.forEach((e, i) => {
    const te = put(b, 'template_exercises', { id: uuid(), template_id: tid, exercise_id: e.id, position: i, superset_group: null, rep_min: e.repMin, rep_max: e.repMax, target_rir: e.rir, rest_sec: e.rest ?? 120, progression: 'double', alternatives_json: '[]' });
    for (let k = 0; k < e.sets; k++) put(b, 'template_sets', { id: uuid(), template_exercise_id: te, position: k, set_type: 'normal', target_reps: e.targetReps === undefined ? e.repMax : e.targetReps });
  });
  return tid;
}
/** A finished workout: exercises [{ id, name, load, repMin, repMax, rir, sets: [[kg, reps, rir, type]] }]. */
function addSession(b, { date, hm = '18:00', name, templateId = null, gymId = null, exercises }) {
  const started = at(date, hm);
  const sid = uuid();
  let t = started + 5 * 60_000;
  const later = [];
  exercises.forEach((e, i) => {
    const lid = uuid();
    later.push(['exercise_logs', { id: lid, session_id: sid, exercise_id: e.id, exercise_name: e.name, position: i, superset_group: null, load_type: e.load ?? 'total', metric: 'weight_reps', gym_id: gymId, settings_json: '{}', rest_sec: 120, rep_min: e.repMin ?? null, rep_max: e.repMax ?? null, target_rir: e.rir ?? null, performed_at: t }]);
    e.sets.forEach(([kg, reps, rir, type = 'normal'], k) => {
      t += 150_000;
      later.push(['sets', { id: uuid(), exercise_log_id: lid, session_id: sid, exercise_id: e.id, position: k, set_type: type, weight_kg: kg, reps, rir: rir ?? null, side: 'both', completed: 1, completed_at: t, rest_sec: 120, target_reps: null, performed_at: t }]);
    });
  });
  const ended = t + 5 * 60_000;
  put(b, 'workout_sessions', { id: sid, name, template_id: templateId, scheduled_id: null, program_id: null, gym_id: gymId, started_at: started, ended_at: ended, duration_sec: Math.round((ended - started) / 1000), date, bodyweight_kg: null, source: 'app', rating: null, notes: null }, ended);
  for (const [table, r] of later) put(b, table, r, ended);
  return sid;
}
/** Epley with reps in reserve, as the app documents it (core/training/e1rm.ts). */
const epley = (kg, reps, rir) => {
  const r = reps + Math.min(5, Math.max(0, rir ?? 0));
  return r > 15 ? 0 : r <= 1 ? kg : kg * (1 + r / 30);
};
const PROFILES = path.join(OUT, '.profiles');
function freshProfile(j) {
  fs.mkdirSync(PROFILES, { recursive: true });
  const dir = path.join(PROFILES, `${j.dev}-${j.nn}`);
  fs.rmSync(dir, { recursive: true, force: true });
  return dir;
}

/** Exercise names listed on a saved workout's screen (/templates/<id>), in order. */
async function templateExercises(page, id) {
  await open(page, `templates/${id}`);
  const rows = page.getByRole('button', { name: /^\d+\. .+\. \d+ working sets?\./ });
  await vis(rows).waitFor({ timeout: 20_000 });
  const labels = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  return labels.map((l) => /^\d+\. (.+?)\. \d+ working sets?\./.exec(l)[1]);
}
async function startSaved(page, id) {
  await open(page, `templates/${id}`);
  await vis(btn(page, 'Start workout')).click();
  await page.waitForURL(/\/workout$/, { timeout: 20_000 });
  return exerciseNames(page);
}
async function discardWorkout(page) {
  await vis(btn(page, 'Discard workout')).click();
  await vis(btn(page, 'Discard')).click();
  await page.waitForURL((u) => !/\/workout/.test(u.pathname), { timeout: 20_000 });
}
/** Suggested alternatives in the exercise picker: [{ name, equipment, reason, label }]. */
async function pickerSuggestions(page) {
  const group = page.getByLabel('Suggested alternatives', { exact: true });
  await vis(group).waitFor({ timeout: 20_000 });
  const labels = await vis(group)
    .getByRole('checkbox')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  return labels.map((label) => {
    const [name, equipment, ...rest] = label.split(', ');
    return { name, equipment, reason: rest.join(', '), label };
  });
}
async function historyCount(page) {
  await open(page, 'history');
  return Number((await text(page, /^\d+ workouts?$/)).replace(/\D/g, ''));
}

// ───────────────────────────── plan builder (/plans/build) ─────────────────────────────

/** "Step 3 of 9 · Goal and experience" (the overline is uppercase on screen). */
const builderStep = async (page) => (await text(page, /^Step \d+ of \d+ · /i)).replace(/\s+/g, ' ');
async function builderNext(page, name = 'Next') {
  const before = await builderStep(page);
  // The footer's "Back" (a step back), not the header's back arrow (leave the builder), which is also "Back".
  const b = btn(page, name).filter({ visible: true }).and(page.locator(':not([inert] *)'));
  await (name === 'Back' ? b.last() : b.first()).click();
  await page.waitForFunction((b) => {
    const el = [...document.querySelectorAll('#root *')].find((e) => e.children.length === 0 && /^Step \d+ of \d+ · /i.test(e.textContent || '') && !e.closest('[inert]'));
    return el && el.textContent.replace(/\s+/g, ' ') !== b;
  }, before, { timeout: 15_000 });
  await animationsDone(page);
}
async function builderBack(page, times = 1) {
  for (let i = 0; i < times; i++) await builderNext(page, 'Back');
}
/** Opens the builder and picks a way in ("Recommended for me", "Build from scratch", "Start from a premade plan"). */
async function builderStart(page, way) {
  await open(page, 'plans/build');
  await vis(page.getByRole('radio', { name: new RegExp(`^${esc(way)}\\.`) })).click();
  await builderNext(page);
}
/** Week, goal, equipment steps. Leaves the builder on the focus step. */
async function builderAnswers(j, page, { days, mode = 'Fixed weekdays', minutes = null, goal = 'Build muscle', level, place = 'Full gym' }) {
  j.ok(/· Your week$/i.test(await builderStep(page)), 'Builder step 2 asks about the week', await builderStep(page));
  await vis(btn(page, `${days} day${days === 1 ? '' : 's'} a week`)).click();
  await vis(page.getByRole('tab', { name: mode, exact: true })).click();
  if (minutes) await vis(page.getByLabel('Session length', { exact: true }).getByRole('button', { name: minutes, exact: true })).click();
  const when = mode === 'Fixed weekdays' && days < 7 ? await text(page, /^Training on /) : null;
  await builderNext(page);
  await vis(page.getByRole('radio', { name: new RegExp(`^${esc(goal)}\\b`) })).click();
  await vis(page.getByRole('tab', { name: level, exact: true })).click();
  await builderNext(page);
  await vis(page.getByRole('radio', { name: new RegExp(`^${esc(place)}\\b`) })).click();
  await builderNext(page);
  return when;
}
/** Split cards: [{ name, suggested, label }]. */
async function splitCards(page) {
  await vis(page.getByRole('radio', { name: /sets a week/ })).waitFor();
  const labels = await page.getByRole('radio', { name: /sets a week/ }).evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => [e.getAttribute('aria-label'), e.getAttribute('aria-checked')]));
  return labels.map(([label, checked]) => ({ name: label.split(/[,.] /)[0], suggested: /, suggested for you\./.test(label), checked: checked === 'true', label }));
}
/** Day slots on "Your workouts": [{ name, sub, chosen, label }]. */
async function slotRows(page) {
  const loc = page.getByRole('button', { name: /\. (Change|Choose) a? ?version$/ });
  await vis(loc).waitFor();
  const labels = await loc.evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label')));
  return labels.map((label) => {
    const m = /^(.+?): (.*)\. (Change version|Choose a version)$/.exec(label);
    return { name: m[1], sub: m[2], chosen: m[3] === 'Change version', label };
  });
}
/** Picks a version in a slot's sheet: the first option `pick` accepts; returns its label. */
async function chooseVersion(page, slot, pick) {
  await vis(page.getByRole('button', { name: new RegExp(`^${esc(slot)}: .*\\. (Change|Choose a) version$`) })).click();
  const sh = sheetOf(page, `${slot}: versions`);
  await sh.waitFor();
  await animationsDone(page);
  const more = sh.getByRole('button', { name: /^Show all \d+ versions$/ });
  if (await more.count()) await more.click();
  const options = await sh.getByRole('radio').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const label = options.find(pick);
  if (!label) throw new Error(`No version of ${slot} matched; options: ${options.join(' | ')}`);
  await sh.getByRole('radio', { name: label, exact: true }).click();
  const use = sh.getByRole('button', { name: /^(Use .+|Keep this version)$/ });
  await use.click();
  await sh.waitFor({ state: 'hidden' });
  return label;
}
/** Review step: sessions in order with their exercise rows ("Bench Press (Barbell), 3 × 6–10 reps · 2 RIR · 2 warm-ups"). */
async function reviewSessions(page) {
  await vis(btn(page, 'Save as draft')).waitFor();
  const labels = await page.getByRole('button', { name: /^Rename |\. Edit$/ }).evaluateAll((els) => els.filter((e) => !e.closest('[inert]') && e.getBoundingClientRect().width > 0).map((e) => e.getAttribute('aria-label')));
  const out = [];
  for (const l of labels) {
    if (/^Rename /.test(l)) out.push({ name: l.slice(7), exercises: [] });
    else if (out.length) out[out.length - 1].exercises.push(l.replace(/\. Edit$/, ''));
  }
  return out;
}
const exName = (row) => row.split(', ')[0];
/** "Mon: Upper A" cells of a schedule strip (the builder's review and the plan screen). */
async function stripCells(page) {
  const labels = await page.locator('[aria-label]').evaluateAll((els) =>
    els.filter((e) => !e.closest('[inert]') && e.getBoundingClientRect().width > 0).map((e) => e.getAttribute('aria-label')),
  );
  return labels
    .map((l) => /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun|Day \d+): ([^.]+?)(, today)?(\. .*)?$/.exec(l))
    .filter(Boolean)
    .map((m) => ({ day: m[1], title: m[2] }));
}
/**
 * "Side delts: 5 sets a week, priority, direct work, plus about 1.5 from exercises where it helps. Typical range 10 to 20"
 * rows → { 'Side delts': { sets, priority, secondary } }: `sets` is the direct number (1.5.0 rows had no `secondary`).
 */
async function weeklySets(page) {
  const labels = await page.locator('[aria-label*=" sets a week"]').evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label')));
  return Object.fromEntries(
    labels
      .map((l) => [/^([^:]+): ([\d.]+) sets a week(, priority)?/.exec(l), /, plus about ([\d.]+) from /.exec(l)])
      .filter(([m]) => m)
      .map(([m, sec]) => [m[1], { sets: Number(m[2]), priority: !!m[3], secondary: sec ? Number(sec[1]) : 0 }]),
  );
}
/** The breakdown's major areas, always listed (1.6). Smaller ones (traps, forearms, abs) only show when trained directly or chosen. */
const MAJOR_AREAS = ['Chest', 'Lats', 'Upper back', 'Front delts', 'Side delts', 'Rear delts', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves'];
/**
 * Weekly coverage by the 1.6 contribution model (docs/training-volume.md): a direct set counts in
 * full, a set where the muscle only helps counts half (the label's "plus about" number is already
 * halved). `short`: major areas whose estimated total is under the floor (4 sets a week for
 * beginners, 6 otherwise, x0.7 on low volume, rounded); a missing row counts as 0. `noDirect`: the
 * `direct` areas with no direct sets. `major` and `minor` describe the rows for the report.
 */
function coverage(sets, { level = 'Intermediate', lowVolume = false, direct = [] } = {}) {
  const floor = Math.round((level === 'Beginner' ? 4 : 6) * (lowVolume ? 0.7 : 1));
  const total = (m) => (sets[m] ? sets[m].sets + sets[m].secondary : 0);
  const show = (m) => (sets[m] ? `${m} ${sets[m].sets}${sets[m].secondary ? `+${sets[m].secondary}` : ''}` : `${m} missing`);
  return {
    floor,
    short: MAJOR_AREAS.filter((m) => total(m) < floor),
    noDirect: direct.filter((m) => !(sets[m] && sets[m].sets > 0)),
    major: MAJOR_AREAS.map(show).join(', '),
    minor: Object.keys(sets).filter((m) => !MAJOR_AREAS.includes(m)).map(show).join(', ') || 'none listed',
  };
}
const fact = (page, name) => vis(page.locator(`[aria-label^="${name}: "]`)).getAttribute('aria-label');
/** "Save as draft" on the review step; returns the new plan's id (the app opens its plan screen). */
async function saveBuiltPlan(page) {
  await vis(btn(page, 'Save as draft')).click();
  await toast(page, /^Saved as a draft\./);
  await page.waitForURL(/\/programs\/[^/]+$/, { timeout: 20_000 });
  await text(page, /^Not started yet\./);
  await vis(page.locator('[aria-label^="Mon: "], [aria-label^="Day 1: "]')).waitFor();
  return route(page).split('/').pop();
}
/**
 * On a plan screen: opens a workout's preview, then its saved workout; returns the exercise rows.
 * Saved workouts get a number when the name is taken ("Upper A (2)" next to the demo's "Upper A").
 */
async function savedWorkout(page, planId, title) {
  await open(page, `programs/${planId}`);
  const row = vis(page.getByRole('button', { name: new RegExp(`^${esc(title)}( \\(\\d+\\))?$`) }));
  const shown = await row.getAttribute('aria-label');
  await row.click();
  const sh = sheetOf(page, shown);
  await sh.waitFor();
  await sh.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.waitForURL(/\/templates\/[^/]+$/);
  const rows = page.getByRole('button', { name: /^\d+\. .+\. \d+ working sets?\./ });
  await vis(rows).waitFor({ timeout: 20_000 });
  return rows.evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label')));
}
/** Equipment in a library name: "Bench Press (Barbell)" → "Barbell"; none for bodyweight moves ("Pull-Up"). */
const equipOf = (name) => (/\(([^)]+)\)\s*$/.exec(name) || [])[1] || null;

// ───────────────────────────── journeys ─────────────────────────────

const RUN = {};

/** 1. A new person sets up Forge: units, body, goal, activity; Home, targets and Training reflect it. */
RUN[1] = async (j) => {
  const { page } = await j.open({ time: at('2026-12-14', '08:30') });
  await open(page, '');
  await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
  await btn(page, 'Get started').click();
  await page.getByLabel('Name (optional)').fill('Sam');
  const kg = await vis(page.getByRole('tab', { name: 'Kilograms (kg)', exact: true })).getAttribute('aria-selected');
  j.ok(kg === 'true', 'About you: kilograms are preselected for an en-GB browser');
  await btn(page, 'Continue').click();
  // 1.6 (HH-6): Body and Daily activity can wait ("Set up nutrition later"); this person answers both.
  const later = await shows(vis(btn(page, 'Set up nutrition later')), 4000);
  const skipBody = await shows(vis(btn(page, 'Skip Body: set up nutrition later')), 2000);
  j.ok(later && skipBody, 'Body: "Set up nutrition later" is offered (and the step’s Skip says so)');
  await vis(page.getByRole('tab', { name: 'Male', exact: true })).click();
  await page.getByLabel('Age', { exact: true }).fill('30');
  await page.getByLabel('Height', { exact: true }).fill('178');
  await page.getByLabel('Current weight', { exact: true }).fill('80');
  await btn(page, 'Continue').click();
  await vis(page.getByRole('checkbox', { name: /^Muscle building/ })).click();
  await btn(page, 'Continue').click();
  await text(page, 'Your daily activity');
  j.ok(await shows(vis(btn(page, 'Set up nutrition later')), 4000), 'Daily activity: "Set up nutrition later" is offered too');
  await vis(btn(page, '3 sessions a week')).click();
  await vis(btn(page, '60 minutes')).click();
  // Effort is asked for cardio sessions only (usesEffort): with the default session type it isn't.
  const effort = page.getByRole('radio', { name: /^Moderate/ });
  if (await shows(vis(effort), 1500)) await vis(effort).click();
  const desk = vis(page.getByRole('button', { name: /^Desk:/ }));
  await desk.click();
  j.ok((await desk.getAttribute('aria-pressed')) === 'true', 'Daily activity: the Desk work day is chosen');
  const steps = page.getByLabel('Average daily steps');
  await steps.fill('8000');
  await page.waitForTimeout(300);
  j.ok((await steps.inputValue()).replace(/[^\d]/g, '') === '8000', 'Daily activity: average daily steps take 8,000');
  const kcal = Number((await text(page, /^[\d,]+ kcal$/)).replace(/[^\d]/g, ''));
  j.ok(kcal > 1800 && kcal < 4000, 'Daily activity shows a starting daily target', `${kcal} kcal`);
  await j.shot(page, 'daily-activity');
  await btn(page, 'Continue').click();
  await text(page, 'Pick a look');
  await btn(page, 'Get started').click();
  // The app tour opens on Home after a first setup.
  await tourDialog(page, 1, 'Home').waitFor({ timeout: 20_000 });
  await tourShown(page);
  j.ok(true, `Home opens with the app tour at step 1 of ${TOUR_N}`);
  await btn(page, 'Skip the tour').click();
  await tourDialog(page).waitFor({ state: 'hidden' });
  const hello = await text(page, /^Good morning, Sam$/);
  j.ok(hello === 'Good morning, Sam', 'Home greets by name at 08:30', hello);
  const weight = await vis(page.getByRole('button', { name: /^Body weight / })).getAttribute('aria-label');
  j.ok(/^Body weight 80 kg/.test(weight), 'Home body-weight widget shows the weight from setup', weight.split('.')[0]);
  // 1.6 (HH-5, HH-9): Home starts with the Build muscle layout and a real Level 1 status
  // (1.8: the status card is off by default; the header's level line shows the same start).
  const level1 = await shows(vis(page.getByText('Level 1 · 0 / 50 XP', { exact: true })), 4000);
  const workoutCard = await shows(vis(page.getByText('No workout planned', { exact: true })), 4000);
  j.ok(level1 && workoutCard, 'Home: the Build muscle layout (today’s workout first) and the status at Level 1 · 0 / 50 XP');
  await j.shot(page, 'home', { key: true });
  await nav(j, page, 'Nutrition');
  const ring = await vis(page.getByLabel(/^[\d,]+ of [\d,]+ kcal eaten/)).getAttribute('aria-label');
  const target = Number(/of ([\d,]+) kcal/.exec(ring)[1].replace(/,/g, ''));
  j.ok(target === kcal, 'Nutrition target equals the target shown in setup', `${target} kcal`);
  await open(page, 'programs');
  await text(page, 'No training plans yet');
  j.ok(true, 'Training plans: none yet (setup no longer makes one)');
  await open(page, '');
  await text(page, /^Good morning, Sam$/);
  const tourAgain = await shows(tourDialog(page), 3000);
  j.ok(route(page) === '/' && !tourAgain, 'After a reload: Home, no setup and no tour', route(page));
};

/** 2. The tour walks every tab, highlights each part, goes back, and ends in the plan builder. */
RUN[2] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { empty: true, now: T0, tour: 'pending' });
  await open(page, '');
  const STEPS = [
    ['Home', '/'],
    ['Your status window', '/'],
    ['Make Home yours', '/'],
    ['Training', '/training'],
    ['Strength progress', '/training'],
    ['Nutrition', '/nutrition'],
    ['Health', '/health'],
    ['Profile', '/profile'],
    ['Create your first plan', '/training'],
  ];
  const ringed = [];
  for (let i = 0; i < STEPS.length; i++) {
    const [title, path_] = STEPS[i];
    const d = tourDialog(page, i + 1, title);
    await d.waitFor({ timeout: 20_000 });
    await tourShown(page);
    await page.waitForFunction((p) => location.pathname.replace(/^\/forge/, '').replace(/\/$/, '') === p.replace(/\/$/, ''), path_, { timeout: 10_000 });
    // The cut-out ring around the highlighted part (an SVG rect with a stroke) once the step settles,
    // inside the tour's modal (the desktop sidebar logo is a stroked SVG rect too).
    const ring = page.locator('[aria-modal="true"] svg rect[stroke]');
    const hasRing = await shows(ring.first(), 3000);
    const box = hasRing ? await ring.first().boundingBox() : null;
    if (box && box.width > 10 && box.height > 10) ringed.push(title);
    if (i === 0) await j.shot(page, 'step-1');
    if (i === 1) {
      // The status window step highlights the status window and explains how progression works.
      const body = await d.innerText();
      // With nothing logged the panel isn't a button (its "What earns XP" links are), so match its Level 1 line (1.6, HH-9).
      const around = await ringAround(box, page.locator('[aria-label*="start your level"]').or(page.getByText('Level 1 · 0 / 50 XP', { exact: true })).first());
      j.ok(around && /worked out only from what you log/.test(body) && /never give XP/.test(body) && /Game features/.test(body), 'Step 2 rings the status window: only real logs count, games give no XP, Game features turns it off', body.split('\n').slice(0, 3).join(' | '));
      await j.shot(page, 'step-2-status', { key: true });
    }
    if (i === 3) {
      await btn(page, 'Back').click();
      await tourDialog(page, 3, 'Make Home yours').waitFor();
      await tourShown(page);
      j.ok(true, 'Back from step 4 returns to step 3');
      await page.getByRole('button', { name: `Next: step 4 of ${TOUR_N}`, exact: true }).click();
      await tourDialog(page, 4, 'Training').waitFor();
      await tourShown(page);
      await j.shot(page, 'step-4', { key: true });
    }
    if (i === 4) {
      const body = await d.innerText();
      const around = await ringAround(box, page.getByText('Your lifts will show here', { exact: true }).first());
      j.ok(around && /est\. 1RM/.test(body) && /Choose lifts/.test(body), 'Step 5 rings Strength progress: est. 1RM, records and Choose lifts', body.split('\n').slice(0, 3).join(' | '));
      await j.shot(page, 'step-5-strength', { key: true });
    }
    if (i < STEPS.length - 1) await page.getByRole('button', { name: `Next: step ${i + 2} of ${TOUR_N}`, exact: true }).click();
  }
  j.ok(true, `${STEPS.length} steps in order, each on its own tab`, STEPS.map(([t, p]) => `${t} ${p}`).join(' → '));
  j.ok(ringed.length >= STEPS.length - 1, 'Each step highlights a part of the screen', `${ringed.length} of ${STEPS.length} with a ring: ${ringed.join(', ')}`);
  const skip = await btn(page, 'Skip the tour').count();
  j.ok(skip === 0, 'The last step has no Skip, only "Create my training plan", Back and "Maybe later"');
  await j.shot(page, `step-${TOUR_N}`);
  await btn(page, 'Create my training plan').click();
  await page.waitForURL(/\/plans\/build/, { timeout: 15_000 });
  j.ok(true, '"Create my training plan" opens the plan builder', route(page));
  await open(page, '');
  const again = await shows(tourDialog(page), 4000);
  j.ok(!again, 'After finishing, the tour does not open again on the next start');
};

/** 3. Skip the tour, check it stays closed, replay it from Profile, finish it with "Maybe later". */
RUN[3] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { empty: true, now: T0, tour: 'pending' });
  await open(page, '');
  await tourDialog(page, 1, 'Home').waitFor({ timeout: 20_000 });
  await tourShown(page);
  await page.getByRole('button', { name: `Next: step 2 of ${TOUR_N}`, exact: true }).click();
  await tourDialog(page, 2, 'Your status window').waitFor();
  await tourShown(page);
  await btn(page, 'Skip the tour').click();
  await tourDialog(page).waitFor({ state: 'hidden' });
  j.ok(true, 'Skip at step 2 closes the tour');
  await reload(page);
  j.ok(!(await shows(tourDialog(page), 4000)), 'After a reload the skipped tour stays closed');
  await open(page, 'profile');
  await vis(page.getByRole('button', { name: /^Show the app tour/ })).click();
  await tourDialog(page, 1, 'Home').waitFor({ timeout: 15_000 });
  await tourShown(page);
  // The step's card can paint a frame before the tour has switched to its tab.
  await page.waitForURL((u) => /^\/forge\/?$/.test(u.pathname), { timeout: 5000 }).catch(() => {});
  j.ok(route(page) === '/', 'Profile › "Show the app tour" starts again at step 1 on Home', route(page));
  if (j.wide) {
    // Keyboard on the web: → goes on, ← goes back, Esc closes.
    await page.keyboard.press('ArrowRight');
    await tourDialog(page, 2, TOUR_TITLES[1]).waitFor();
    await tourShown(page);
    await page.keyboard.press('ArrowRight');
    await tourDialog(page, 3, TOUR_TITLES[2]).waitFor();
    await tourShown(page);
    await page.keyboard.press('ArrowLeft');
    await tourDialog(page, 2, TOUR_TITLES[1]).waitFor();
    await tourShown(page);
    j.ok(true, 'Keyboard: → and ← move between steps');
    for (let n = 3; n <= TOUR_N; n++) {
      await page.keyboard.press('ArrowRight');
      await tourDialog(page, n, TOUR_TITLES[n - 1]).waitFor();
      await tourShown(page);
    }
  } else {
    for (let n = 2; n <= TOUR_N; n++) {
      await page.getByRole('button', { name: `Next: step ${n} of ${TOUR_N}`, exact: true }).click();
      await tourDialog(page, n, TOUR_TITLES[n - 1]).waitFor();
      await tourShown(page);
    }
  }
  await j.shot(page, 'replay-last-step', { key: true });
  await btn(page, 'Maybe later').click();
  await tourDialog(page).waitFor({ state: 'hidden' });
  j.ok(route(page) === '/training', '"Maybe later" closes the tour and stays on Training', route(page));
  await reload(page);
  j.ok(!(await shows(tourDialog(page), 4000)), 'After a reload the finished tour stays closed');
  if (j.wide) {
    await open(page, 'profile');
    await vis(page.getByRole('button', { name: /^Show the app tour/ })).click();
    await tourDialog(page, 1, 'Home').waitFor({ timeout: 15_000 });
    await tourShown(page);
    await animationsDone(page);
    // react-native-web listens for Esc on a Modal only once its fade-in has ended; a press in the
    // first few hundred milliseconds does nothing, so press again (at most 4 times) and say how many.
    let presses = 0;
    let closed = false;
    while (!closed && presses < 4) {
      await page.keyboard.press('Escape');
      presses++;
      closed = await tourDialog(page)
        .waitFor({ state: 'hidden', timeout: 1500 })
        .then(() => true, () => false);
    }
    j.ok(closed, 'Esc closes a replayed tour', `${presses} press${presses === 1 ? '' : 'es'}`);
    if (presses > 1) j.note(`Esc needed ${presses} presses: the first came before react-native-web's Modal finished its fade-in and started listening for Esc.`);
  }
};


/** 13. Save a premade weekly plan, start it this week, follow today's workout from the calendar, then the next day's. */
RUN[13] = async (j) => {
  const { ctx, page } = await j.open();
  await seed(page, server, { empty: true, now: T0 });
  const MON = '2026-12-14';
  await savePremade(page, 'upper-lower-4', 'Upper / Lower · 4 days');
  await text(page, /^Not started yet\./);
  j.ok(true, 'Premade "Upper / Lower · 4 days" saved as a draft plan', route(page));
  const first = await startPlan(page, `This week · ${shortDay(MON)}`);
  j.ok(first === 'First workout: Upper A · Today', 'Start sheet: "This week" starts with Upper A today', first);
  const overline = await text(page, /^Week \d+ of \d+$/i);
  j.ok(/^Week 1 of 7$/i.test(overline), 'Plan screen: active, week 1 of 7', overline);
  const todayRow = await text(page, /^Mon · Today$/);
  j.ok(!!todayRow, 'Plan screen: Upper A is marked "Mon · Today" under Workouts');
  await j.shot(page, 'plan-active');

  await open(page, 'training');
  let today = await todayCard(page);
  j.ok(/\| Upper A \|/.test(today) && today.includes('0 of 4 this week') && /Week\s1\sof\s7/.test(today), 'Training › Today card: Upper A, "0 of 4 this week", week 1 of the plan, Start workout', today.slice(0, 200));
  const week = [];
  for (let i = 0; i < 7; i++) week.push(await dayLabel(page, addDays(MON, i)));
  const expect = ['Monday, Dec 14, Planned, today', 'Tuesday, Dec 15, Planned', 'Wednesday, Dec 16, Rest day', 'Thursday, Dec 17, Planned', 'Friday, Dec 18, Planned', 'Saturday, Dec 19, Rest day', 'Sunday, Dec 20, Rest day'];
  j.ok(JSON.stringify(week) === JSON.stringify(expect), 'Calendar this week: Mon, Tue, Thu, Fri planned; Wed and weekend rest', week.join(' / '));
  let sh = await openDay(page, MON, MON);
  const caption = await dayCards(sh);
  j.ok(/Upper A \| Planned · Training plan/.test(caption), 'Today’s day sheet: Upper A, planned, from the training plan', caption.slice(0, 120));
  await sh.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForURL(/\/workout$/);
  const [ex] = await exerciseNames(page);
  j.ok(/^Bench Press \(Barbell\)$/.test(ex), 'The workout opens with the plan’s first exercise', ex);
  await logSets(page, ex, [
    [60, 8],
    [60, 7],
  ]);
  await finishWorkout(page);
  await saveSummary(page);
  await open(page, 'training');
  const done = await dayLabel(page, MON);
  j.ok(done === 'Monday, Dec 14, Completed, today', 'After finishing, today shows as completed', done);
  today = await todayCard(page);
  j.ok(/Workout complete/.test(today) && today.includes('1 of 4 this week') && /Next: Lower A · Tomorrow/.test(today), 'Today card: "Workout complete", 1 of 4 this week, next Lower A tomorrow', today.slice(0, 200));
  sh = await openDay(page, MON, MON);
  const after = await dayCards(sh);
  j.ok(/Upper A \| Completed · Training plan/.test(after), 'Day sheet: the planned Upper A is marked completed (linked to the workout)', after.slice(0, 160));
  await j.shot(page, 'today-completed', { key: true });
  await closeSheet(sh);

  // The next day: Lower A is today's workout, Monday stays completed.
  await ctx.clock.fastForward('24:00:00');
  await open(page, 'training');
  const TUE = addDays(MON, 1);
  const tue = await dayLabel(page, TUE);
  const mon = await dayLabel(page, MON);
  j.ok(tue === 'Tuesday, Dec 15, Planned, today' && mon === 'Monday, Dec 14, Completed', 'Next day: Tuesday planned today, Monday completed', `${tue} / ${mon}`);
  today = await todayCard(page);
  j.ok(/\| Lower A \|/.test(today) && today.includes('1 of 4 this week'), 'Today card on Tuesday: Lower A, 1 of 4 this week', today.slice(0, 160));
  await vis(btn(page, 'My training plan')).click();
  await page.waitForURL(/\/programs\/[^/]+$/);
  j.ok(true, 'Training › "My training plan" opens the active plan', route(page));
  await open(page, 'training');
  sh = await openDay(page, TUE, TUE);
  const tueCards = await dayCards(sh);
  j.ok(/Lower A \| Planned · Training plan/.test(tueCards) && (await sh.getByRole('button', { name: 'Start', exact: true }).count()) === 1, 'Tuesday’s sheet offers Lower A with Start', tueCards.slice(0, 120));
};

/** 14. A missed workout (this week's Upper B, done the week before): the card, the 14-day window across midnight, skip + undo, do it today; it persists. */
RUN[14] = async (j) => {
  const SUN = '2026-12-13';
  const MON = '2026-12-14';
  const { ctx, page } = await j.open({ time: at(SUN, '23:00') });
  const meta = await seed(page, server, {
    now: at(SUN, '23:00'),
    missedThisWeek: true,
    extend: (b) => {
      // A one-off workout planned exactly 14 days before Sunday (still in the window), never done.
      const tpl = b.tables.workout_templates.find((t) => t.name === 'Lower B');
      b.tables.scheduled_workouts.push({ id: 'j14-oneoff', date: '2026-11-29', kind: 'workout', template_id: tpl.id, program_id: null, program_day_id: null, program_week: null, is_deload: 0, status: 'planned', session_id: null, created_at: T0 - 30 * DAY, updated_at: T0 - 30 * DAY, deleted_at: null });
    },
  });
  j.ok(meta.missedDate === '2026-12-10', 'Seed: Upper B on Thu, Dec 10 was planned and not done (last week’s Upper B was done); a one-off Lower B on Sun, Nov 29', meta.missedDate);
  await open(page, 'training');
  await text(page, 'Missed workout');
  const line = await text(page, /^Planned 3 days ago · /);
  j.ok(line === 'Planned 3 days ago · Upper / Lower — 4 day · 1 more missed', 'Sunday 23:00: the card shows Upper B (Thu, Dec 10, 3 days ago) and one more missed', line);
  await j.shot(page, 'missed-card');
  // Past midnight the Nov 29 workout falls out of the 14-day window (the app's day rolls over on its own).
  await ctx.clock.fastForward('01:30:00');
  await page.waitForFunction(() => /Planned 4 days ago · Upper \/ Lower — 4 day\n/.test(document.body.innerText + '\n') && !/1 more missed/.test(document.body.innerText), null, { timeout: 15_000 });
  j.ok(true, 'At 00:30 Monday the card updates without a reload: only Upper B is missed (Nov 29 is now 15 days back)');
  const choices = await page.getByRole('button', { name: /^(Do it today|Skip it, continue with the next|Shift my plan): / }).evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => e.getAttribute('aria-label')));
  j.ok(choices.length === 3 && /^Shift my plan: Upper B today, every later workout \d+ days later$/.test(choices[2]), 'Choices: do it today, skip and continue, shift the plan', choices.join(' / '));
  await vis(page.getByRole('button', { name: /^Skip it, continue with the next: / })).click();
  await toast(page, 'Upper B skipped');
  await vis(page.getByText('Missed workout', { exact: true })).waitFor({ state: 'hidden' });
  j.ok(true, 'Skip: toast "Upper B skipped" and the card goes');
  await vis(page.getByRole('button', { name: 'Undo', exact: true })).click();
  await text(page, 'Missed workout');
  j.ok(true, 'Undo brings the missed workout back');
  const missedBefore = await dayLabel(page, '2026-12-10');
  j.ok(missedBefore === 'Thursday, Dec 10, Missed', 'Calendar: Thu, Dec 10 shows as missed', missedBefore);
  await vis(page.getByRole('button', { name: /^Do it today: Upper B moves to today$/ })).click();
  await toast(page, 'Upper B moved to today');
  await vis(page.getByText('Missed workout', { exact: true })).waitFor({ state: 'hidden' });
  const today = await dayLabel(page, MON);
  j.ok(/^Monday, Dec 14, .*2 workouts, today$/.test(today), 'Do it today: today now holds two workouts', today);
  const missedAfter = await dayLabel(page, '2026-12-10');
  j.ok(missedAfter === 'Thursday, Dec 10', 'Thu, Dec 10 no longer shows a missed workout', missedAfter);
  let sh = await openDay(page, MON, MON);
  let cards = await dayCards(sh);
  j.ok(/Upper B \| Planned · Training plan · Moved from Thu, Dec 10/.test(cards) && /Upper A \| Planned · Training plan/.test(cards), 'Day sheet: Upper A and Upper B (moved from Thu, Dec 10), both planned', cards.slice(0, 200));
  await j.shot(page, 'moved-today', { key: true });
  await closeSheet(sh);
  await reload(page);
  await dayLabel(page, MON);
  j.ok(!(await shows(vis(page.getByText('Missed workout', { exact: true })), 2500)), 'After a reload: no missed-workout card');
  sh = await openDay(page, MON, MON);
  cards = await dayCards(sh);
  j.ok(/Moved from Thu, Dec 10/.test(cards), 'After a reload: the move is kept', cards.slice(0, 200));

  // The other way: "Shift my plan" (a fresh browser, same data). The whole plan moves, so the
  // calendar shows today as planned, not rescheduled, and the day sheet says it was shifted.
  await j.close();
  const fresh = await j.open({ time: at(MON, '09:30') });
  const meta2 = await seed(fresh.page, server, { now: at(SUN, '23:00'), missedThisWeek: true });
  const from = shortDay(meta2.missedDate);
  await open(fresh.page, 'training');
  await text(fresh.page, 'Missed workout');
  const shift = vis(fresh.page.getByRole('button', { name: /^Shift my plan: Upper B today, every later workout \d+ days? later$/ }));
  const days = /(\d+ days?) later$/.exec(await shift.getAttribute('aria-label'))[1];
  await shift.click();
  await toast(fresh.page, `Training plan moved ${days} later`);
  await vis(fresh.page.getByText('Missed workout', { exact: true })).waitFor({ state: 'hidden' });
  const shifted = await dayLabel(fresh.page, MON);
  j.ok(/^Monday, Dec 14, Planned(, \d+ workouts)?, today$/.test(shifted), `Shift my plan (${days}): today is planned, not marked rescheduled`, shifted);
  sh = await openDay(fresh.page, MON, MON);
  cards = await dayCards(sh);
  j.ok(cards.includes(`Upper B | Planned · Training plan · Shifted with your plan from ${from}`) && !/Moved from/.test(cards), `Day sheet: Upper B "Shifted with your plan from ${from}"`, cards.slice(0, 200));
  await j.shot(fresh.page, 'shifted');
};

/** 15. A rotation that waits: a missed day moves the plan, the next workout follows the last one done (calendar and plan screen paths). */
RUN[15] = async (j) => {
  const { ctx, page } = await j.open();
  const MON = '2026-12-14';
  await seed(page, server, { empty: true, now: T0 });
  const pid = await savePremade(page, 'beginner-hypertrophy', 'Beginner hypertrophy');
  await vis(btn(page, 'Edit training plan')).click();
  await page.waitForURL(/\/programs\/edit/);
  await vis(page.getByRole('tab', { name: 'Wait for me', exact: true })).click();
  await vis(btn(page, 'Save training plan')).click();
  await toast(page, 'Training plan updated');
  await text(page, /the plan waits for you/);
  j.ok(true, 'Plan editor: "If I miss a workout" set to "Wait for me"; the plan screen says the plan waits');
  const first = await startPlan(page, `Today · ${shortDay(MON)}`);
  j.ok(first === 'First workout: Foundation A · Today', 'Start sheet: day 1 today, Foundation A first', first);
  const ov = await text(page, /^Cycle \d+ of \d+$/i);
  j.ok(/^Cycle 1 of \d+$/i.test(ov), 'Plan screen: in cycle 1 of the rotation', ov);

  // Monday passes without training: on Tuesday the plan has waited.
  await ctx.clock.fastForward('24:00:00');
  const TUE = addDays(MON, 1);
  await open(page, 'training');
  const tue = await dayLabel(page, TUE);
  const mon = await dayLabel(page, MON);
  j.ok(tue === 'Tuesday, Dec 15, Planned, today' && !/Missed/.test(mon), 'Tuesday: the plan moved on by a day; Monday is not missed', `${tue} / ${mon}`);
  j.ok(!(await shows(vis(page.getByText('Missed workout', { exact: true })), 1500)), 'No missed-workout card for a plan that waits');
  let sh = await openDay(page, TUE, TUE);
  j.ok(/Foundation A \| Planned · Training plan/.test(await dayCards(sh)), 'Tuesday: Foundation A is today');
  await sh.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForURL(/\/workout$/);
  let [ex] = await exerciseNames(page);
  await logSets(page, ex, [[60, 12]]);
  await finishWorkout(page);
  await saveSummary(page);

  // Wednesday is the rotation's rest day; Foundation B is on Thursday.
  await ctx.clock.fastForward('24:00:00');
  const WED = addDays(MON, 2);
  const THU = addDays(MON, 3);
  await open(page, 'training');
  const wed = await dayLabel(page, WED);
  const thu = await dayLabel(page, THU);
  j.ok(wed === 'Wednesday, Dec 16, Rest day, today' && thu === 'Thursday, Dec 17, Planned', 'Wednesday: rest day; Foundation B planned Thursday', `${wed} / ${thu}`);
  const rest = await todayCard(page);
  j.ok(/\| Rest day \|/.test(rest) && (await shows(vis(btn(page, 'Choose a workout')), 2000)), 'Today card: "Rest day", with "Choose a workout" if you want to train anyway', rest.slice(0, 160));
  await j.shot(page, 'rotation-week', { key: true });

  // Thursday: start Foundation B from the plan screen (Workouts › Foundation B › Start).
  await ctx.clock.fastForward('24:00:00');
  await open(page, `programs/${pid}`);
  await text(page, /^Day 3 · Today$/);
  await vis(btn(page, 'Foundation B')).click();
  const pv = sheetOf(page, 'Foundation B');
  await pv.waitFor();
  await pv.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForURL(/\/workout$/);
  [ex] = await exerciseNames(page);
  await logSets(page, ex, [[20, 12]]);
  await finishWorkout(page);
  await saveSummary(page);
  await open(page, 'training');
  const thuDone = await dayLabel(page, THU);
  j.ok(thuDone === 'Thursday, Dec 17, Completed, today', 'Thursday: Foundation B done from the plan screen shows as completed', thuDone);

  // Friday: the rotation's rest day again, with Foundation A (cycle 2) on Saturday.
  await ctx.clock.fastForward('24:00:00');
  const FRI = addDays(MON, 4);
  const SAT = addDays(MON, 5);
  await open(page, 'training');
  const fri = await dayLabel(page, FRI);
  const sat = await dayLabel(page, SAT);
  const thuAfter = await dayLabel(page, THU);
  j.ok(fri === 'Friday, Dec 18, Rest day, today' && sat === 'Saturday, Dec 19, Planned' && thuAfter === 'Thursday, Dec 17, Completed', 'Friday: rest day, Foundation A on Saturday, Thursday still completed', `${fri} / ${sat} / ${thuAfter}`);
};

/** 24. Switch from one plan to another and back: the other plan pauses, its history stays, the calendar follows. */
RUN[24] = async (j) => {
  const { page } = await j.open();
  const MON = '2026-12-14';
  await seed(page, server, { now: T0 });
  await open(page, 'history');
  const before = await text(page, /^\d+ workouts$/);
  await open(page, 'training');
  let sh = await openDay(page, MON, MON);
  j.ok(/Upper A \| Planned · Training plan/.test(await dayCards(sh)), 'Before: today is Upper A from "Upper / Lower — 4 day"');
  await savePremade(page, 'ppl-3', 'Push Pull Legs · 3 days');
  await vis(btn(page, 'Activate training plan')).click();
  const st = sheetOf(page, 'Activate training plan');
  await st.waitFor();
  // Another plan is active: the sheet asks first (pause or replace), never changing it silently.
  const ask = await st.innerText();
  j.ok(
    ask.includes('Pause Upper / Lower — 4 day') && ask.includes('Replace Upper / Lower — 4 day') && ask.includes('Its completed workouts stay either way.'),
    'Activate sheet asks whether to pause or replace "Upper / Lower — 4 day" and keeps its completed workouts',
  );
  await st.getByRole('button', { name: /^Pause Upper \/ Lower — 4 day\./ }).click();
  const note = (await st.innerText()).includes('Upper / Lower — 4 day will be paused.');
  j.ok(note, 'After "Pause": the sheet says "Upper / Lower — 4 day" will be paused');
  await st.getByRole('button', { name: `This week · ${shortDay(MON)}`, exact: true }).click();
  await toast(page, 'Training plan scheduled on your calendar');
  await open(page, 'programs');
  const ppl = await vis(page.getByRole('button', { name: /^Open Push Pull Legs · 3 days, / })).getAttribute('aria-label');
  const ul = await vis(page.getByRole('button', { name: /^Open Upper \/ Lower — 4 day, / })).getAttribute('aria-label');
  j.ok(/^Open Push Pull Legs · 3 days, Week 1 of 8/.test(ppl) && /^Open Upper \/ Lower — 4 day, Paused · 8 weeks/.test(ul), 'My training plans: PPL active (week 1), Upper / Lower paused', `${ppl.split(',').slice(0, 2).join(',')} / ${ul.split(',').slice(0, 2).join(',')}`);
  await j.shot(page, 'plans-switched', { key: true });
  await open(page, 'training');
  sh = await openDay(page, MON, MON);
  let cards = await dayCards(sh);
  j.ok(/Push A \| Planned · Training plan/.test(cards) && !/Upper A/.test(cards), 'Today: Push A from the new plan; Upper A left the calendar', cards.slice(0, 160));
  await closeSheet(sh);
  const today = await todayCard(page);
  j.ok(/\| Push A \|/.test(today) && /Push Pull Legs · 3 days\s·\sWeek\s1\sof/.test(today), 'Training › Today card: Push A, week 1 of the new plan', today.slice(0, 200));
  const tile = await vis(btn(page, 'My training plan')).innerText();
  j.ok(/Push Pull Legs · 3 days/.test(tile), '"My training plan" tile names the new plan', tile.replace(/\n+/g, ' | '));
  const lastWeek = await dayLabel(page, addDays(MON, -7));
  await open(page, 'history');
  const after = await text(page, /^\d+ workouts$/);
  j.ok(after === before, 'History keeps every workout of the paused plan', `${before} → ${after}`);
 j.ok(/^Monday, Dec 7, Completed/.test(lastWeek), 'Last week’s calendar still shows the paused plan’s completed workout', lastWeek);
  // Back to the first plan where it left off.
  await open(page, 'programs');
  await vis(btn(page, 'More for Upper / Lower — 4 day')).click();
  await vis(btn(page, 'Make active')).click();
  const ma = sheetOf(page, 'Make active');
  await ma.waitFor();
  // 1.5.1: with PPL active, the sheet first asks what happens to it (never silently paused).
  await vis(ma.getByRole('button', { name: /^Pause Push Pull Legs · 3 days/ })).click();
  const resume = await ma.getByRole('button', { name: /^Resume week \d+$/ }).getAttribute('aria-label');
  j.ok(resume === 'Resume week 6', 'Make active offers "Resume week 6"', resume);
  await ma.getByRole('button', { name: resume, exact: true }).click();
  await toast(page, 'Resumed in week 6');
  const ppl2 = await vis(page.getByRole('button', { name: /^Open Push Pull Legs · 3 days, / })).getAttribute('aria-label');
  j.ok(/Paused/.test(ppl2), 'PPL is paused again', ppl2.split(',').slice(0, 2).join(','));
  await open(page, 'training');
  sh = await openDay(page, MON, MON);
  cards = await dayCards(sh);
  j.ok(/Upper A \| Planned · Training plan/.test(cards) && !/Push A/.test(cards), 'Today: Upper A is back; Push A left the calendar', cards.slice(0, 160));
};


/** 16. Two sessions at the top of the rep range: the suggestion adds load, "Use" fills it, the summary and next workout show it. */
RUN[16] = async (j) => {
  const { page } = await j.open();
  let tpl;
  await seed(page, server, {
    empty: true,
    now: T0,
    extend: (b) => {
      tpl = addTemplate(b, 'Bench Day', [{ id: 'bench-press-barbell', sets: 3, repMin: 8, repMax: 10, rir: 2 }]);
      for (const d of ['2026-12-07', '2026-12-10'])
        addSession(b, {
          date: d,
          name: 'Bench Day',
          templateId: tpl,
          exercises: [
            {
              id: 'bench-press-barbell',
              name: 'Bench Press (Barbell)',
              repMin: 8,
              repMax: 10,
              rir: 2,
              sets: [
                [60, 10, 2],
                [60, 10, 2],
                [60, 10, 2],
              ],
            },
          ],
        });
    },
  });
  const [ex] = await startSaved(page, tpl);
  const c = card(page, ex);
  const ph = async (label) => `${await c.getByLabel(`${label} weight in kg`, { exact: true }).getAttribute('placeholder')} × ${await c.getByLabel(`${label} reps`, { exact: true }).getAttribute('placeholder')}`;
  const before = [await ph('Set 1'), await ph('Set 2'), await ph('Set 3')];
  j.ok(before.every((x) => x === '60 × 10'), 'Before "Use", every set defaults to last time: 60 kg × 10', before.join(', '));
  const last = await c.getByRole('button', { name: /^Last time / }).first().getAttribute('aria-label');
  j.ok(/^Last time 60 (kg )?× 10\b/.test(last), 'The previous column shows last time’s set', last);
  const use = c.getByRole('button', { name: /^Use suggestion for / });
  const label = await use.getAttribute('aria-label');
  j.ok(label === `Use suggestion for ${ex}: Try 62.5 kg × 8`, 'After two sessions of 3 × 10 at 60 kg (2 RIR, range 8–10): "Try 62.5 kg × 8"', label);
  await j.shot(page, 'suggestion');
  await use.click();
  await text(page, /^Using: 62\.5 kg × 8$/);
  const after = [await ph('Set 1'), await ph('Set 2'), await ph('Set 3')];
  j.ok(after.every((x) => x === '62.5 × 8'), '"Use" fills the remaining working sets with 62.5 kg × 8', after.join(', '));
  for (const l of ['Set 1', 'Set 2', 'Set 3']) await tick(c, l);
  const logged = [await setInputs(c, 'Set 1'), await setInputs(c, 'Set 3')];
  j.ok(logged.every((x) => x.kg === '62.5' && x.reps === '8' && x.done), 'Ticking logs the suggested numbers', JSON.stringify(logged.map((x) => `${x.kg}×${x.reps}`)));
  await finishWorkout(page);
  const summary = await bodyText(page);
  const vol = /Volume\s*\n\s*([\d,.]+)\s*kg/.exec(summary);
  j.ok(vol && Number(vol[1].replace(/,/g, '')) === 3 * 62.5 * 8, 'Summary volume = 3 × 62.5 × 8 = 1,500 kg', vol ? vol[0].replace(/\s+/g, ' ') : summary.slice(0, 300));
  j.ok(/Compared with last time/.test(summary) && /\+2\.5 kg/.test(summary), 'Summary compares with last time: +2.5 kg', (summary.match(/Today: [^\n]+/) || [''])[0]);
  await j.shot(page, 'summary', { key: true });
  await saveSummary(page);
  // The next time: last time is now 62.5 kg × 8.
  const [ex2] = await startSaved(page, tpl);
  const next = await card(page, ex2).getByRole('button', { name: /^Last time / }).first().getAttribute('aria-label');
  j.ok(/^Last time 62\.5 (kg )?× 8\b/.test(next), 'Next workout: the previous column shows 62.5 kg × 8', next);
  await discardWorkout(page);
};

/** 17. The exercise guide: demonstration with play/pause, the written guide, video search, own link without autoplay, alternatives; the guide from a workout keeps the workout. */
RUN[17] = async (j) => {
  const { page } = await j.open();
  const meta = await seed(page, server, { now: T0 });
  await open(page, 'exercises/bench-press-barbell');
  const demo = vis(page.getByRole('img', { name: /./ }).filter({ hasNot: page.locator('svg rect[stroke]') }));
  // 1.5.1: Bench Press has a checked illustration, shown first with its credit; the animated
  // drawing (with play/pause) is one tap away under "Demonstration style".
  const style = vis(page.getByRole('tab', { name: 'Animated drawing', exact: true }));
  await style.waitFor();
  const credit = (await vis(page.getByTestId('demo-credit')).innerText()).trim();
  j.ok((await page.getByTestId('demo-illustration').count()) > 0 && /^Image: Everkinetic .*CC BY-SA 4\.0/.test(credit), 'Demonstration: the checked illustration is shown first, credited', credit.slice(0, 90));
  await style.click();
  const play = vis(page.getByRole('button', { name: /^(Play|Pause) the demonstration$/ }));
  await play.waitFor();
  const p1 = await play.getAttribute('aria-label');
  await play.click();
  const p2 = await vis(page.getByRole('button', { name: /^(Play|Pause) the demonstration$/ })).getAttribute('aria-label');
  j.ok(p1 !== p2, 'Demonstration: the play/pause button toggles', `${p1} → ${p2}`);
  const imgs = await page.getByRole('img').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).filter(Boolean));
  const described = imgs.find((l) => l.length > 30 && !/^Chart:/.test(l));
  j.ok(!!described, 'Demonstration has a text description for screen readers', (described || '').slice(0, 90));
  const body = await bodyText(page);
  const sections = ['How to do it', 'Coaching cues', 'Common mistakes', 'Also called'].filter((h) => body.includes(h));
  j.ok(sections.length === 4, 'Written guide: how to do it, cues, mistakes, other names', sections.join(', '));
  const yt = await vis(page.getByRole('link', { name: /^Search YouTube for / }).or(page.getByRole('button', { name: /^Search YouTube for / }))).getAttribute('aria-label');
  j.ok(/Results not checked by Forge\. Opens YouTube\.$/.test(yt), 'Video search is a labelled link out (results not checked)', yt);
  j.ok((await page.locator('iframe').count()) === 0, 'No video player loads by itself');
  await j.shot(page, 'guide');
  // Own video link: saved, shown with "Load video", still no iframe until tapped.
  await vis(page.getByRole('button', { name: /^Add a video link for / })).click();
  await page.getByLabel('Video link', { exact: true }).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await vis(sheetOf(page, 'Add a video link').getByRole('button', { name: 'Save', exact: true })).click();
  await toast(page, 'Video link saved');
  await vis(page.getByRole('button', { name: 'Load the YouTube video here', exact: true })).waitFor();
  j.ok((await page.locator('iframe').count()) === 0, 'Own video link: "Load the YouTube video here" shows; nothing plays until tapped');
  // Alternatives: grouped, with reasons; one opens its own guide.
  await text(page, 'Alternatives');
  const alts = await page.getByRole('button', { name: /^.+, [^,]+\. .+/ }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).filter((l) => !/^Search YouTube|^Load the|^Add a video/.test(l)));
  const altBody = await bodyText(page);
  j.ok(/Close matches/i.test(altBody) && alts.length >= 3, 'Alternatives: close matches with a reason each', alts.slice(0, 3).join(' / '));
  const firstAlt = alts[0];
  await vis(page.getByRole('button', { name: firstAlt, exact: true })).click();
  await page.waitForURL((u) => /\/exercises\//.test(u.pathname) && !/bench-press-barbell$/.test(u.pathname));
  const altName = firstAlt.split(', ')[0];
  await text(page, altName);
  j.ok(true, 'Tapping an alternative opens its guide', `${altName} at ${route(page)}`);
  // From a workout: "How to do X" opens the guide; going back keeps the logged set.
  const [bench] = await startSaved(page, meta.templateIds.upperA);
  const c = card(page, bench);
  await setValues(c, 'Set 1', 70, 8);
  await tick(c, 'Set 1');
  await vis(c.getByRole('button', { name: `How to do ${bench}`, exact: true })).click();
  await page.waitForURL(/\/exercises\//);
  await text(page, 'How to do it');
  await j.shot(page, 'guide-from-workout', { key: true });
  await page.goBack();
  await page.waitForURL(/\/workout$/);
  const s1 = await setInputs(card(page, bench), 'Set 1');
  j.ok(s1.done && s1.kg === '70' && s1.reps === '8', 'Back from the guide: the workout and its ticked set are unchanged', `${s1.kg} kg × ${s1.reps}, ticked`);
  await discardWorkout(page);
};

/** 18. Swap only for today (saved workout unchanged), then swap and also change the saved workout. */
RUN[18] = async (j) => {
  const { page } = await j.open();
  const meta = await seed(page, server, { now: T0 });
  const tpl = meta.templateIds.upperA;
  const original = await templateExercises(page, tpl);
  const [bench] = await startSaved(page, tpl);
  j.ok(bench === original[0], 'Upper A starts with its first saved exercise', bench);
  await vis(btn(page, `Swap ${bench} for another exercise`)).click();
  await page.waitForURL(/\/exercises\/pick/);
  const subs = await pickerSuggestions(page);
  const target = subs.find((x) => !original.includes(x.name)) ?? subs[0];
  await vis(page.getByRole('checkbox', { name: target.label, exact: true })).click();
  let sh = sheetOf(page, `Swap to ${target.name}`);
  await sh.waitFor();
  await sh.getByRole('button', { name: `Swap to ${target.name} only today`, exact: true }).click();
  await toast(page, `Swapped to ${target.name} for today`);
  await text(page, `In place of ${bench}`);
  const today = await exerciseNames(page);
  j.ok(today[0] === target.name && !today.includes(bench), '"Only today": the workout now has the substitute in the same place', `${today[0]} (in place of ${bench})`);
  await j.shot(page, 'swapped-today');
  await discardWorkout(page);
  const kept = await templateExercises(page, tpl);
  j.ok(JSON.stringify(kept) === JSON.stringify(original), 'The saved workout Upper A is unchanged', kept.join(', '));
  // Again, this time also in the saved workout.
  await startSaved(page, tpl);
  await vis(btn(page, `Swap ${bench} for another exercise`)).click();
  await page.waitForURL(/\/exercises\/pick/);
  await pickerSuggestions(page);
  await vis(page.getByRole('checkbox', { name: target.label, exact: true })).click();
  sh = sheetOf(page, `Swap to ${target.name}`);
  await sh.waitFor();
  await sh.getByRole('button', { name: `Swap to ${target.name} today and in the saved workout Upper A`, exact: true }).click();
  await toast(page, `Swapped to ${target.name} here and in Upper A`);
  await discardWorkout(page);
  const changed = await templateExercises(page, tpl);
  j.ok(changed[0] === target.name && !changed.includes(bench) && changed.slice(1).join() === original.slice(1).join(), '"Also change Upper A": the saved workout has the substitute in the same place', changed.join(', '));
  await j.shot(page, 'saved-workout-changed', { key: true });
};

/** 19. Ticked and typed sets survive a reload, and closing and reopening the browser. */
RUN[19] = async (j) => {
  const dir = freshProfile(j);
  let { ctx, page } = await j.openPersistent(dir);
  const meta = await seed(page, server, { now: T0 });
  const [bench, row] = await startSaved(page, meta.templateIds.upperA);
  let c = card(page, bench);
  await setValues(c, 'Warm-up 1', 40, 8);
  await tick(c, 'Warm-up 1');
  await setValues(c, 'Set 1', 72.5, 8, 2);
  await tick(c, 'Set 1');
  await setValues(c, 'Set 2', 72.5, 7, 1);
  await tick(c, 'Set 2');
  await setValues(c, 'Set 3', 72.5, 6); // typed, not ticked
  await setValues(card(page, row), 'Set 1', 60, 10);
  await tick(card(page, row), 'Set 1');
  const want = async () => ({
    [`${bench} Warm-up 1`]: await setInputs(card(page, bench), 'Warm-up 1'),
    [`${bench} Set 1`]: await setInputs(card(page, bench), 'Set 1'),
    [`${bench} Set 2`]: await setInputs(card(page, bench), 'Set 2'),
    [`${bench} Set 3`]: await setInputs(card(page, bench), 'Set 3'),
    [`${row} Set 1`]: await setInputs(card(page, row), 'Set 1'),
  });
  const before = await want();
  j.ok(before[`${bench} Set 3`].kg === '72.5' && !before[`${bench} Set 3`].done && before[`${bench} Set 1`].done, 'Before: 4 sets ticked across two exercises, one typed but not ticked');
  await reload(page);
  await page.waitForURL(/\/workout$/);
  await exerciseNames(page);
  const afterReload = await want();
  j.ok(JSON.stringify(afterReload) === JSON.stringify(before), 'After a reload: every ticked set, typed value and RIR is back', Object.entries(afterReload).map(([k, v]) => `${k} ${v.kg}×${v.reps}${v.rir ? ` @${v.rir}` : ''}${v.done ? ' ✓' : ''}`).join('; '));
  await j.shot(page, 'after-reload');
  // Close the whole browser, then open the app again.
  await waitSaved(page);
  await ctx.close();
  ({ ctx, page } = await j.openPersistent(dir, { time: T0 + 15 * 60_000 }));
  await open(page, '');
  await vis(page.getByRole('button', { name: /^Resume Upper A/ })).click();
  await page.waitForURL(/\/workout$/);
  await exerciseNames(page);
  const afterClose = await want();
  j.ok(JSON.stringify(afterClose) === JSON.stringify(before), 'After closing the browser and reopening: Home offers "Resume Upper A" and every set is back', `${Object.values(afterClose).filter((v) => v.done).length} ticked`);
  await j.shot(page, 'after-reopen', { key: true });
  const n0 = await historyCount(page);
  await open(page, 'workout');
  await finishWorkout(page);
  const sum = await bodyText(page);
  await saveSummary(page);
  const n1 = await historyCount(page);
  j.ok(n1 === n0 + 1 && /\b4\b/.test(sum), 'Finishing saves it once to history', `${n0} → ${n1} workouts`);
};

/** 26. Charts match the logged sets: est. 1RM (Epley with RIR), top set, volume; warm-ups left out; estimates say "est.". */
RUN[26] = async (j) => {
  const { page } = await j.open();
  const SESS = [
    ['2026-11-23', [[40, 10, null, 'warmup'], [60, 10, 0], [60, 8, 0]]],
    ['2026-11-30', [[40, 10, null, 'warmup'], [70, 5, 1], [70, 5, 0]]],
    ['2026-12-07', [[40, 10, null, 'warmup'], [75, 4, 1], [75, 4, 0]]],
    ['2026-12-11', [[40, 10, null, 'warmup'], [72.5, 6, 0], [72.5, 5, 0]]],
  ];
  await seed(page, server, {
    empty: true,
    now: T0,
    extend: (b) => {
      for (const [date, sets] of SESS) addSession(b, { date, name: 'Bench', exercises: [{ id: 'bench-press-barbell', name: 'Bench Press (Barbell)', sets }] });
    },
  });
  const work = (sets) => sets.filter((s) => s[3] !== 'warmup');
  const want = SESS.map(([date, sets]) => {
    const w = work(sets);
    const top = w.reduce((a, s) => (s[0] > a[0] || (s[0] === a[0] && s[1] > a[1]) ? s : a));
    return { date, e1rm: Math.max(...w.map((s) => epley(s[0], s[1], s[2]))), top: `${top[0]} kg × ${top[1]}`, volume: w.reduce((n, s) => n + s[0] * s[1], 0) };
  });
  const best = Math.max(...want.map((x) => x.e1rm));
  const r1 = (x) => String(Number(x.toFixed(1)));
  // 1.6 chart (StrengthChart): a headline with the latest value, its change since the first
  // session in range and the best; a chart labelled with its session count; and a card for the
  // session under the finger (the latest by default), stepped with Previous / Next session.
  await open(page, 'exercises/bench-press-barbell?tab=charts');
  const chart = vis(page.getByRole('img', { name: /^Est\. 1RM chart, / }));
  if (!(await shows(chart, 4000))) await vis(page.getByRole('tab', { name: 'Charts', exact: true })).click();
  await chart.waitFor({ timeout: 20_000 });
  const R = (x) => String(Math.round(x));
  const chartLabel = await chart.getAttribute('aria-label');
  j.ok(/: 4 sessions\. Tap a point/.test(chartLabel), 'The chart counts the four workouts', chartLabel);
  const head = async (metric) => vis(page.locator(`[aria-label^="${metric}: latest "]`)).getAttribute('aria-label');
  const first = want[0];
  const last = want[3];
  const e1Head = await head('Est. 1RM');
  j.ok(
    e1Head === `Est. 1RM: latest ${R(last.e1rm)} kg, +${R(last.e1rm - first.e1rm)} kg since ${shortDay(first.date)}`,
    `Headline: latest est. 1RM = Epley(load, reps + RIR) of the last session = ${R(last.e1rm)} kg, change since the first`,
    e1Head,
  );
  const bestAt = want.reduce((b, x) => (x.e1rm > b.e1rm ? x : b));
  const body = await bodyText(page);
  j.ok(body.includes(`best ${R(best)} kg on ${shortDay(bestAt.date)}`), `The best est. 1RM in range is named with its day: ${R(best)} kg on ${shortDay(bestAt.date)}`, (/best [^\n]+/.exec(body) || ['none'])[0]);
  j.ok(/estimate/.test(body) && /an estimate, not a tested max/.test(body), 'Estimates are labelled: "estimate", "not a tested max"');
  // Every session's card, oldest first: step back from the latest.
  const cards = async () => {
    const card = vis(page.getByRole('button', { name: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), [A-Z][a-z]{2} \d+/ }));
    const out = [await card.getAttribute('aria-label')];
    for (let i = 1; i < want.length; i++) {
      const before = out[out.length - 1];
      await vis(page.getByRole('button', { name: 'Previous session', exact: true })).click();
      await page.waitForFunction(
        (prev) => [...document.querySelectorAll('[role="button"],button')].some((e) => /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), /.test(e.getAttribute('aria-label') || '') && e.getAttribute('aria-label') !== prev),
        before,
      );
      out.push(await card.getAttribute('aria-label'));
    }
    return out.reverse();
  };
  const e1Cards = await cards();
  const e1Ok = want.every((x, i) => (e1Cards[i] || '').startsWith(shortDay(x.date)) && e1Cards[i].includes(x.top) && e1Cards[i].includes(`est. 1RM ${R(x.e1rm)} kg`));
  j.ok(e1Ok, `Each session's card: its day, top working set and est. 1RM (${want.map((x) => R(x.e1rm)).join(', ')} kg; warm-ups left out)`, e1Cards.join(' | '));
  await j.shot(page, 'charts', { key: true });
  await vis(page.getByRole('tab', { name: 'Top set', exact: true })).click();
  const topW = (x) => Number(x.top.split(' ')[0]);
  const topHead = await head('Top set');
  j.ok(
    topHead.startsWith(`Top set: latest ${last.top.split(' ')[0]} kg, +${String(Number((topW(last) - topW(first)).toFixed(1)))} kg since ${shortDay(first.date)}`),
    'Top set headline: the heaviest working set of the last session, and its change',
    topHead,
  );
  await vis(page.getByRole('tab', { name: 'Volume', exact: true })).click();
  const volCards = await cards();
  const volOk = want.every((x, i) => (volCards[i] || '').includes(`${Math.round(x.volume).toLocaleString('en-US')} kg volume`));
  j.ok(volOk, `Volume per session: working sets only, load × reps (${want.map((x) => Math.round(x.volume)).join(', ')} kg)`, volCards.join(' | '));
  j.ok(await shows(vis(page.getByRole('tab', { name: 'Est. 1RM', exact: true })), 1000), 'The 1RM chart tab is named "Est. 1RM"');
  // Training › Strength progress: the same latest top set and estimate, labelled "est. 1RM".
  await open(page, 'training');
  const rows = await strengthRows(page);
  const benchRow = rows.find((r) => r.startsWith('Bench Press (Barbell).')) || '';
  const lastTop = want[3].top;
  j.ok(benchRow.includes(`Latest ${lastTop}`) && benchRow.includes(`est. 1RM ${r1(want[3].e1rm)} kg`), `Training › Strength progress: bench latest ${lastTop}, est. 1RM ${r1(want[3].e1rm)} kg`, benchRow);
  j.note('Records tab not checked here: records are detected when a workout is finished, and these sessions are seeded rows.');
};

/** 30. Game features off: no XP, levels or ranks on the summary; history stays. */
RUN[30] = async (j) => {
  const { page } = await j.open();
  const meta = await seed(page, server, { now: T0 });
  const GAME = /\bXP\b|\bLevel \d+|Level up|\bRank\b|Overall level/;
  await open(page, `workout/summary?id=${meta.lastSessionId}`);
  await text(page, 'Workout complete');
  await page.waitForTimeout(800);
  const on = await bodyText(page);
  j.ok(GAME.test(on), 'Game features on (default): the summary shows progression', (on.match(GAME) || [''])[0]);
  await open(page, 'exercises/bench-press-barbell');
  const rankOn = await text(page, /^Rank [A-Z] · Level \d+$/);
  j.ok(!!rankOn, 'Game features on: the exercise screen shows its mastery rank', rankOn);
  await open(page, 'training');
  await strengthRows(page);
  const ranksOn = await strengthRanks(page);
  j.ok(ranksOn.length > 0, 'Game features on: Training › Strength progress shows lift ranks', ranksOn.join(', '));
  const n0 = await historyCount(page);
  await open(page, 'settings/progression');
  const sw = vis(page.getByRole('switch', { name: 'Game features' }));
  j.ok((await sw.getAttribute('aria-checked')) === 'true', 'Settings › Progression: "Game features" is on');
  await sw.click();
  await page.waitForFunction(() => [...document.querySelectorAll('[role="switch"]')].some((e) => /Game features/.test(e.getAttribute('aria-label') || '') && e.getAttribute('aria-checked') === 'false'));
  j.ok(true, 'Turned "Game features" off');
  await open(page, `workout/summary?id=${meta.lastSessionId}`);
  await text(page, 'Workout complete');
  await page.waitForTimeout(800);
  const off = await bodyText(page);
  j.ok(!GAME.test(off), 'Past workout summary: no XP, level or rank', (off.match(GAME) || ['none'])[0]);
  await open(page, 'exercises/bench-press-barbell');
  await text(page, 'How to do it');
  j.ok(!(await shows(vis(page.getByText(/^Rank [A-Z] · Level \d+$/)), 1500)) && !(await page.getByText(/^Mastery$/i).count()), 'Exercise screen: no mastery rank or level');
  await open(page, 'training');
  const rowsOff = await strengthRows(page);
  const ranksOff = await strengthRanks(page);
  j.ok(rowsOff.length > 0 && ranksOff.length === 0 && rowsOff.some((r) => /est\. 1RM/.test(r)), 'Training › Strength progress: lifts and est. 1RM stay, no ranks', `${rowsOff.length} lifts, ${ranksOff.length} ranks`);
  const [bench] = await startSaved(page, meta.templateIds.upperA);
  await setValues(card(page, bench), 'Set 1', 75, 8);
  await tick(card(page, bench), 'Set 1');
  await finishWorkout(page);
  await page.waitForTimeout(1200);
  const fresh = await bodyText(page);
  j.ok(!GAME.test(fresh) && !(await page.getByRole('dialog', { name: /level/i }).count()), 'New workout summary: no XP, level, rank or level-up overlay', (fresh.match(GAME) || ['none'])[0]);
  await j.shot(page, 'summary-no-game', { key: true });
  await saveSummary(page);
  const n1 = await historyCount(page);
  j.ok(n1 === n0 + 1, 'History keeps every workout and adds the new one', `${n0} → ${n1}`);
};

// ───────────────────────────── main ─────────────────────────────

/** Rest days between training days on a 7-day strip: true when no two training days touch (wrapping Sun→Mon). */
const spaced = (cells) => {
  const on = cells.map((c) => c.title !== 'Rest');
  return on.every((x, i) => !(x && on[(i + 1) % on.length]));
};

/** 4. Recommended plan for a beginner, 3 days: full body on three spaced weekdays. */
RUN[4] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { now: T0 });
  await builderStart(page, 'Recommended for me');
  const when = await builderAnswers(j, page, { days: 3, level: 'Beginner' });
  j.ok(/^Training on \w{3}, \w{3}, \w{3}\./.test(when), 'Week step picks three weekdays for 3 days', when);
  await builderNext(page); // focus
  await builderNext(page); // volume and extras
  const splits = await splitCards(page);
  const sug = splits.find((s) => s.suggested);
  j.ok(!!sug && /^Full body/.test(sug.name), 'Split step: full body is suggested for a beginner on 3 days', splits.map((s) => `${s.name}${s.suggested ? ' (suggested)' : ''}`).join(' / '));
  await j.shot(page, 'splits');
  await builderNext(page, 'Choose workouts');
  const slots = await slotRows(page);
  j.ok(slots.length === 3 && slots.every((s) => s.chosen), 'Your workouts: three workouts, each filled', slots.map((s) => `${s.name}: ${s.sub}`).join(' / '));
  await builderNext(page, 'Review plan');
  const cells = await stripCells(page);
  const training = cells.filter((c) => c.title !== 'Rest');
  j.ok(cells.length === 7 && training.length === 3 && spaced(cells), 'Review: three training days with a rest day after each', cells.map((c) => `${c.day} ${c.title}`).join(', '));
  j.ok((await fact(page, 'Workouts a week')) === 'Workouts a week: 3' && (await fact(page, 'Level')) === 'Level: Beginner', 'Review facts: 3 workouts a week, beginner');
  const sessions = await reviewSessions(page);
  const sets = await weeklySets(page);
  // The breakdown lists every focus area since 1.5.1: back is shown as lats and upper back.
  const big = ['Chest', 'Lats', 'Upper back', 'Quads', 'Hamstrings', 'Glutes'];
  j.ok(sessions.length === 3 && sessions.every((s) => s.exercises.length >= 4), 'Three full-body workouts with exercises', sessions.map((s) => `${s.name} (${s.exercises.length})`).join(', '));
  j.ok(big.every((m) => sets[m] && sets[m].sets > 0), 'Every big muscle group is trained in the week', big.map((m) => `${m} ${sets[m] && sets[m].sets}`).join(', '));
  await j.shot(page, 'review', { key: true });
  const id = await saveBuiltPlan(page);
  await text(page, /^Not started yet\./);
  const saved = await stripCells(page);
  j.ok(JSON.stringify(saved.map((c) => c.title)) === JSON.stringify(cells.map((c) => c.title)), 'Saved as a draft plan with the same week', saved.map((c) => `${c.day} ${c.title}`).join(', '));
  const rows = await savedWorkout(page, id, sessions[0].name);
  j.ok(JSON.stringify(rows.map((r) => /^\d+\. (.+?)\. \d+ working/.exec(r)[1])) === JSON.stringify(sessions[0].exercises.map(exName)), `Saved workout ${sessions[0].name} has the reviewed exercises in order`, rows.length);
};

/** 5. Recommended plan for an intermediate, 5 days a week. */
RUN[5] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { now: T0 });
  await builderStart(page, 'Recommended for me');
  const when = await builderAnswers(j, page, { days: 5, level: 'Intermediate' });
  j.ok(/^Training on (\w{3}, ){4}\w{3}\./.test(when), 'Week step picks five weekdays', when);
  await builderNext(page);
  await builderNext(page);
  const splits = await splitCards(page);
  const sug = splits.find((s) => s.suggested);
  j.ok(!!sug && splits.every((s) => /About \d+( to \d+)? minutes a session/.test(s.label)), 'Split step: one 5-day split suggested, each card with time and weekly sets', splits.map((s) => `${s.name}${s.suggested ? ' (suggested)' : ''}`).join(' / '));
  await builderNext(page, 'Choose workouts');
  const slots = await slotRows(page);
  await builderNext(page, 'Review plan');
  const cells = await stripCells(page);
  const training = cells.filter((c) => c.title !== 'Rest');
  j.ok(training.length === 5 && cells.length === 7, 'Review: five training days and two rest days', cells.map((c) => `${c.day} ${c.title}`).join(', '));
  j.ok((await fact(page, 'Workouts a week')) === 'Workouts a week: 5' && (await fact(page, 'Level')) === 'Level: Intermediate', 'Review facts: 5 workouts a week, intermediate');
  const sessions = await reviewSessions(page);
  const names = [...new Set(training.map((c) => c.title))];
  j.ok(names.every((n) => sessions.some((s) => s.name === n)) && slots.length === sessions.length, 'Every training day has its workout in the plan', `${names.join(', ')} · slots ${slots.map((s) => s.name).join(', ')}`);
  const sets = await weeklySets(page);
  // Revised in 1.6 (TR-12). This asked for 4 direct sets for every listed row, so a press counted
  // as nothing for the triceps and rows nothing for the rear delts; it would push isolation work
  // a coach would not add, and it never checked the areas that were not listed. Now: every major
  // area reaches 6 sets a week counting half for each set where it helps, and side delts, biceps
  // and triceps have a direct exercise. The smaller areas are reported, not judged.
  const cov = coverage(sets, { level: 'Intermediate', direct: ['Side delts', 'Biceps', 'Triceps'] });
  j.ok(!cov.short.length && !cov.noDirect.length, `Weekly sets: every major muscle gets at least ${cov.floor} a week (direct + half where it helps), side delts and arms directly`, `${cov.major}${cov.short.length ? ` · short: ${cov.short.join(', ')}` : ''}${cov.noDirect.length ? ` · no direct: ${cov.noDirect.join(', ')}` : ''}`);
  j.note(`Smaller muscles: ${cov.minor}`);
  j.note(`Suggested split: ${sug.name}`);
  await j.shot(page, 'review', { key: true });
  const id = await saveBuiltPlan(page);
  const saved = await stripCells(page);
  j.ok(saved.filter((c) => c.title !== 'Rest').length === 5, 'Plan screen: five workouts a week', `${id}: ${saved.map((c) => `${c.day} ${c.title}`).join(', ')}`);
};

/** 6. Advanced, 6 days, push/pull/legs chosen on the split step: each workout twice a week as A and B days. */
RUN[6] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { now: T0 });
  await builderStart(page, 'Recommended for me');
  await builderAnswers(j, page, { days: 6, level: 'Advanced' });
  await builderNext(page);
  await builderNext(page);
  const splits = await splitCards(page);
  const ppl = splits.find((s) => /^Push \/ Pull \/ Legs( ×2)?$/.test(s.name));
  j.ok(!!ppl, 'Split step offers push/pull/legs for 6 days', splits.map((s) => s.name).join(' / '));
  await vis(page.getByRole('radio', { name: ppl.label, exact: true })).click();
  await builderNext(page, 'Choose workouts');
  const slots = await slotRows(page);
  const kinds = slots.map((s) => s.name.replace(/ [AB]$/, ''));
  j.ok(slots.length === 6 && ['Push', 'Pull', 'Legs'].every((k) => kinds.filter((x) => x === k).length === 2), 'Six workouts: Push, Pull and Legs, each twice', slots.map((s) => s.name).join(', '));
  await builderNext(page, 'Review plan');
  const cells = await stripCells(page);
  j.ok(cells.filter((c) => c.title !== 'Rest').length === 6, 'Review: six training days, one rest day', cells.map((c) => `${c.day} ${c.title}`).join(', '));
  j.ok((await fact(page, 'Level')) === 'Level: Advanced', 'Review facts: advanced');
  const sessions = await reviewSessions(page);
  const pushA = sessions.find((s) => /^Push A$/.test(s.name));
  const pushB = sessions.find((s) => /^Push B$/.test(s.name));
  j.ok(!!pushA && !!pushB, 'A and B days: Push A and Push B are separate workouts', sessions.map((s) => s.name).join(', '));
  await j.shot(page, 'review', { key: true });
  const id = await saveBuiltPlan(page);
  const saved = await stripCells(page);
  j.ok(saved.filter((c) => c.title !== 'Rest').length === 6, 'Plan screen: six workouts a week', saved.map((c) => `${c.day} ${c.title}`).join(', '));
  j.note(`Plan ${id}`);
};

/** 7. Premade PPL › "Choose versions": Push A and Push B get different versions and different exercises. */
RUN[7] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { now: T0 });
  await open(page, 'plans/ppl-6');
  await vis(page.getByRole('button', { name: 'Choose workout versions for this plan in the plan builder' }).or(page.getByRole('link', { name: 'Choose workout versions for this plan in the plan builder' }))).click();
  await page.waitForURL(/\/plans\/build/);
  const step = await builderStep(page);
  j.ok(/· Your workouts$/i.test(step), '"Choose versions" opens the builder on the plan’s workouts', step);
  const slots = await slotRows(page);
  j.ok(slots.some((s) => s.name === 'Push A') && slots.some((s) => s.name === 'Push B'), 'The plan has Push A and Push B', slots.map((s) => `${s.name}: ${s.sub}`).join(' / '));
  const before = { A: slots.find((s) => s.name === 'Push A').sub, B: slots.find((s) => s.name === 'Push B').sub };
  const vA = await chooseVersion(page, 'Push A', (l) => !/, in use/.test(l));
  const nameA = vA.split(/[,.] /)[0];
  const vB = await chooseVersion(page, 'Push B', (l) => !/, in use/.test(l) && l.split(/[,.] /)[0] !== nameA);
  const nameB = vB.split(/[,.] /)[0];
  const after = await slotRows(page);
  const subA = after.find((s) => s.name === 'Push A').sub;
  const subB = after.find((s) => s.name === 'Push B').sub;
  j.ok(subA.startsWith(nameA) && subB.startsWith(nameB) && nameA !== nameB, 'Push A and Push B now use two different versions', `A: ${before.A} → ${subA} | B: ${before.B} → ${subB}`);
  await j.shot(page, 'versions', { key: true });
  await builderNext(page, 'Review plan');
  const sessions = await reviewSessions(page);
  const a = sessions.find((s) => s.name === 'Push A');
  const b = sessions.find((s) => s.name === 'Push B');
  const exA = a.exercises.map(exName);
  const exB = b.exercises.map(exName);
  j.ok(JSON.stringify(exA) !== JSON.stringify(exB), 'Review: Push A and Push B are not the same exercise list', `A: ${exA.join(', ')} | B: ${exB.join(', ')}`);
  const id = await saveBuiltPlan(page);
  const savedA = (await savedWorkout(page, id, 'Push A')).map((r) => /^\d+\. (.+?)\. \d+ working/.exec(r)[1]);
  const savedB = (await savedWorkout(page, id, 'Push B')).map((r) => /^\d+\. (.+?)\. \d+ working/.exec(r)[1]);
  j.ok(JSON.stringify(savedA) === JSON.stringify(exA) && JSON.stringify(savedB) === JSON.stringify(exB), 'Saved workouts Push A and Push B keep their own exercises');
  await open(page, 'plans/ppl-6');
  await text(page, 'Choose versions');
  j.ok(true, 'The library plan is still there to start again from', route(page));
};

/** 8. Shoulders and arms as priority muscles: more weekly sets for them than the same plan without. */
RUN[8] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { now: T0 });
  await builderStart(page, 'Recommended for me');
  await builderAnswers(j, page, { days: 4, level: 'Intermediate' });
  await builderNext(page);
  await builderNext(page);
  await builderNext(page, 'Choose workouts');
  await builderNext(page, 'Review plan');
  const base = await weeklySets(page);
  const AREAS = ['Side delts', 'Biceps', 'Triceps'];
  j.ok(AREAS.every((m) => base[m]), 'Balanced plan: weekly sets shown for side delts, biceps and triceps', AREAS.map((m) => `${m} ${base[m] && base[m].sets}`).join(', '));
  await builderBack(page, 4);
  j.ok(/· Focus muscles$/i.test(await builderStep(page)), 'Back to the focus step', await builderStep(page));
  for (const m of ['Side delts', 'Rear delts', 'Front delts']) await vis(page.getByRole('button', { name: new RegExp(`^${m}: not chosen\\.`) })).click();
  for (const m of ['Biceps', 'Triceps']) {
    await vis(page.getByRole('button', { name: new RegExp(`^${m}: not chosen\\.`) })).click();
    await vis(page.getByRole('button', { name: new RegExp(`^${m}: priority\\.`) })).click();
  }
  const diagram = await vis(page.getByRole('img', { name: /^Body diagram, front and back\./ }).or(page.locator('[aria-label^="Body diagram, front and back."]'))).getAttribute('aria-label');
  j.ok(/Side delts/.test(diagram) && /Biceps/.test(diagram) && /Triceps/.test(diagram), 'The body diagram lists the chosen focus muscles', diagram.replace(/\. The list below.*$/, ''));
  await j.shot(page, 'focus');
  await builderNext(page);
  await builderNext(page);
  await builderNext(page, 'Choose workouts');
  await builderNext(page, 'Review plan');
  const prio = await weeklySets(page);
  j.ok(AREAS.every((m) => prio[m] && prio[m].sets > base[m].sets), 'With the priority: more direct weekly sets for side delts, biceps and triceps', AREAS.map((m) => `${m} ${base[m].sets} → ${prio[m].sets}`).join(', '));
  // Tightened in 1.6 (TR-1): all five chosen areas, not three, must come out ahead on the estimated
  // total (direct + half where they help), and the two with extra emphasis by at least 2 sets.
  const CHOSEN = ['Side delts', 'Rear delts', 'Front delts', 'Biceps', 'Triceps'];
  const total = (v) => v.sets + v.secondary;
  const moved = CHOSEN.map((m) => `${m} ${base[m] ? total(base[m]) : '-'} → ${prio[m] ? total(prio[m]) : '-'}`).join(', ');
  j.ok(CHOSEN.every((m) => base[m] && prio[m] && total(prio[m]) > total(base[m])), 'Every chosen area gets a higher estimated weekly total', moved);
  j.ok(['Biceps', 'Triceps'].every((m) => total(prio[m]) - total(base[m]) >= 2), 'Extra emphasis: biceps and triceps gain at least 2 sets a week');
  j.ok(CHOSEN.every((m) => prio[m].priority), 'The weekly sets list marks all five as priority');
  const others = Object.keys(base).filter((m) => !CHOSEN.includes(m) && prio[m]);
  j.note(`Other muscles: ${others.map((m) => `${m} ${base[m].sets} → ${prio[m].sets}`).join(', ')}`);
  await j.shot(page, 'review', { key: true });
  await saveBuiltPlan(page);
  j.ok(true, 'Saved', route(page));
};

/** 9. From scratch: every day with the user's own exercises, renamed, saved. */
RUN[9] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { now: T0 });
  await builderStart(page, 'Build from scratch');
  await builderAnswers(j, page, { days: 2, level: 'Intermediate' });
  await builderNext(page);
  await builderNext(page);
  await builderNext(page, 'Choose workouts');
  let slots = await slotRows(page);
  j.ok(slots.length === 2 && slots.every((s) => !s.chosen), 'From scratch: two empty workouts to fill', slots.map((s) => s.label).join(' / '));
  j.ok(await vis(btn(page, 'Review plan')).isDisabled(), '"Review plan" waits until every workout has a version');
  for (const s of slots) await chooseVersion(page, s.name, (l) => /^Your own exercises/.test(l));
  slots = await slotRows(page);
  j.ok(slots.every((s) => s.chosen), 'Both workouts set to "Your own exercises"', slots.map((s) => s.sub).join(' / '));
  await builderNext(page, 'Review plan');
  j.ok((await vis(btn(page, 'Activate training plan')).isDisabled()) && (await vis(btn(page, 'Save as draft')).isDisabled()), 'Activate and Save as draft wait until each workout has exercises');
  await text(page, /^Add exercises to .+ to save the plan\.$/);
  const WANT = [
    ['Goblet Squat', 'Push-Up'],
    ['Romanian Deadlift (Dumbbell)', 'Pull-Up'],
  ];
  let sessions = await reviewSessions(page);
  for (const [i, s] of sessions.entries()) {
    const adds = page.getByRole('button', { name: 'Add exercise', exact: true }).filter({ visible: true });
    await adds.nth(i).click();
    await page.waitForURL(/\/exercises\/pick/);
    for (const q of WANT[i]) {
      const search = vis(page.getByLabel('Search exercises', { exact: true }));
      await search.fill(q);
      const row = vis(page.getByRole('checkbox', { name: new RegExp(`^${esc(q)}( \\([^)]+\\))?, `) }));
      await row.click();
      await search.fill('');
    }
    await vis(page.getByRole('button', { name: /^Add 2$/ })).click();
    await page.waitForURL(/\/plans\/build/);
    j.ok(true, `Added ${WANT[i].join(' and ')} to ${s.name}`);
  }
  await vis(btn(page, `Rename ${sessions[0].name}`)).click();
  const rn = sheetOf(page, 'Rename workout');
  await rn.waitFor();
  await rn.getByLabel('Name', { exact: true }).fill('Legs and push');
  await rn.getByRole('button', { name: 'Save name', exact: true }).click();
  await page.getByLabel('Plan name', { exact: true }).fill('My own routine');
  sessions = await reviewSessions(page);
  j.ok(sessions[0].name === 'Legs and push' && sessions.every((s, i) => s.exercises.length === 2 && WANT[i].every((w) => s.exercises.some((e) => exName(e).startsWith(w)))), 'Review: each workout has exactly the exercises added; the first is renamed', sessions.map((s) => `${s.name}: ${s.exercises.map(exName).join(', ')}`).join(' | '));
  await j.shot(page, 'review', { key: true });
  const id = await saveBuiltPlan(page);
  await text(page, 'My own routine');
  const rows = await savedWorkout(page, id, 'Legs and push');
  j.ok(rows.length === 2 && rows.every((r, k) => r.startsWith(`${k + 1}. ${exName(sessions[0].exercises[k])}.`)), 'Saved: "My own routine" with the workout "Legs and push" as built', rows.map((r) => r.split('. ').slice(0, 3).join('. ')).join(' | '));
  await vis(btn(page, 'Start workout')).click();
  await page.waitForURL(/\/workout$/);
  const names = await exerciseNames(page);
  j.ok(JSON.stringify(names) === JSON.stringify(sessions[0].exercises.map(exName)), 'Starting it opens those exercises', names.join(', '));
  await discardWorkout(page);
};

/** 10. Home dumbbells: no barbell, cable or machine exercise anywhere in the plan. */
RUN[10] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { now: T0 });
  await builderStart(page, 'Recommended for me');
  await builderAnswers(j, page, { days: 3, level: 'Intermediate', place: 'Home dumbbells' });
  await builderNext(page);
  await builderNext(page);
  await builderNext(page, 'Choose workouts');
  await builderNext(page, 'Review plan');
  const sessions = await reviewSessions(page);
  const all = sessions.flatMap((s) => s.exercises.map(exName));
  const NOT = /Barbell|Cable|Machine|Smith|Plate-Loaded|Selectorized|Hammer|EZ|Trap Bar|Landmine|Sled|Lever|Assisted/i;
  const bad = all.filter((n) => NOT.test(equipOf(n) || ''));
  const kit = [...new Set(all.map((n) => equipOf(n) || '(bodyweight)'))];
  j.ok(all.length >= 9 && bad.length === 0, 'Every exercise uses dumbbells, a bench or bodyweight', `${all.length} exercises; equipment: ${kit.join(', ')}${bad.length ? `; not allowed: ${bad.join(', ')}` : ''}`);
  j.ok((await fact(page, 'Workouts a week')) === 'Workouts a week: 3', 'Review facts: 3 workouts a week');
  await j.shot(page, 'review', { key: true });
  const id = await saveBuiltPlan(page);
  const rows = await savedWorkout(page, id, sessions[0].name);
  const savedBad = rows.map((r) => /^\d+\. (.+?)\. \d+ working/.exec(r)[1]).filter((n) => NOT.test(equipOf(n) || ''));
  j.ok(savedBad.length === 0 && rows.length === sessions[0].exercises.length, `Saved workout ${sessions[0].name}: the same dumbbell exercises`, rows.length);
};

/** 12. Builder review: change sets, reps, RIR and rest of one exercise; the saved and started workout use them. */
RUN[12] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { now: T0 });
  await builderStart(page, 'Recommended for me');
  await builderAnswers(j, page, { days: 4, level: 'Intermediate' });
  await builderNext(page);
  await builderNext(page);
  await builderNext(page, 'Choose workouts');
  await builderNext(page, 'Review plan');
  const [first] = await reviewSessions(page);
  const row = first.exercises[0];
  const name = exName(row);
  await vis(btn(page, `${row}. Edit`)).click();
  const sh = sheetOf(page, name);
  await sh.waitFor();
  await animationsDone(page);
  const val = async (label) => (await sh.locator(`[aria-label^="${label}: "]`).first().getAttribute('aria-label')).slice(label.length + 2);
  const before = { sets: await val('Working sets'), lo: await val('Reps, low end'), hi: await val('Reps, high end'), rir: await val('Reps in reserve'), rest: await val('Rest between sets') };
  const press = (l) => sh.getByRole('button', { name: l, exact: true }).click();
  await press('Increase Working sets');
  await press('Increase Reps, high end');
  await press('Increase Reps, high end');
  await press('Decrease Reps in reserve');
  await press('Increase Rest between sets');
  await press('Increase Rest between sets');
  const after = { sets: await val('Working sets'), lo: await val('Reps, low end'), hi: await val('Reps, high end'), rir: await val('Reps in reserve'), rest: await val('Rest between sets') };
  j.ok(Number(after.sets) === Number(before.sets) + 1 && Number(after.hi) === Number(before.hi) + 2 && Number(after.rir) === Number(before.rir) - 1 && after.rest !== before.rest, 'Exercise sheet: sets +1, top of the rep range +2, RIR −1, rest +30 s', `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  await j.shot(page, 'edit', { key: true });
  await sh.getByRole('button', { name: 'Close', exact: true }).click();
  await sh.waitFor({ state: 'hidden' });
  const [edited] = await reviewSessions(page);
  const line = edited.exercises[0];
  j.ok(line.startsWith(`${name}, ${after.sets} × ${after.lo}–${after.hi} reps · ${after.rir} RIR`), 'Review row shows the new targets', line);
  const id = await saveBuiltPlan(page);
  const [saved] = await savedWorkout(page, id, first.name);
  const restShown = after.rest.replace(/\s*rest$/i, '');
  j.ok(saved.startsWith(`1. ${name}. ${after.sets} working sets.`) && saved.includes(`${after.lo}–${after.hi} reps`) && saved.includes(`${after.rir} RIR`) && saved.includes(`${restShown} rest`), 'Saved workout: the same sets, reps, RIR and rest', saved);
  await vis(btn(page, 'Start workout')).click();
  await page.waitForURL(/\/workout$/);
  const c = card(page, name);
  const n = Number(after.sets);
  j.ok((await c.getByRole('checkbox', { name: `Complete Set ${n}`, exact: true }).count()) === 1 && (await c.getByRole('checkbox', { name: `Complete Set ${n + 1}`, exact: true }).count()) === 0, `Started workout: ${name} has ${n} working sets`);
  // The card lists each set's target ("6–12 reps", "1 RIR") and says the rest in its target line.
  const cardText = (await c.innerText()).replace(/\s+/g, ' ');
  const target = await c.locator('[aria-label^="Target: "]').first().getAttribute('aria-label');
  const [m, sec] = after.rest.split(':').map(Number);
  const restWords = `${[m ? `${m} minute${m === 1 ? '' : 's'}` : '', sec ? `${sec} seconds` : ''].filter(Boolean).join(' ')} rest`;
  j.ok(cardText.includes(`${after.lo}–${after.hi}`) && new RegExp(`(RIR ${after.rir}|${after.rir} RIR)\\b`).test(cardText), 'Started workout: the card shows the edited rep range and RIR', (cardText.match(new RegExp(`[^.]{0,40}(RIR ${after.rir}|${after.rir} RIR)\\b[^.]{0,20}`)) || [cardText.slice(0, 160)])[0]);
  j.ok(target.includes(restWords), 'Started workout: the rest target is the edited one', target);
  await discardWorkout(page);
};

/** Equipment a home gym has none of (dumbbells, bands, kettlebells and bodyweight stay). */
const HOME_GYM_MISSING = ['barbell', 'ez_bar', 'trap_bar', 'cable', 'smith_machine', 'machine_plate', 'machine_selectorized', 'hammer_strength', 'mts', 'assisted_machine', 'landmine', 'sled', 'cardio_machine'];
const HOME_GYM_MISSING_LABELS = ['Barbell', 'EZ bar', 'Trap bar', 'Cable', 'Smith machine', 'Plate-loaded machine', 'Selectorized machine', 'Hammer Strength', 'MTS', 'Assisted machine', 'Landmine', 'Sled', 'Cardio machine'];
const cityGymOf = (b) => b.tables.gyms.find((g) => g.name === 'City Gym').id;
async function openSwap(page, name) {
  await vis(btn(page, `Swap ${name} for another exercise`)).click();
  await page.waitForURL(/\/exercises\/pick/);
  return pickerSuggestions(page);
}
async function backToWorkout(page) {
  await page.goBack();
  await page.waitForURL(/\/workout$/);
  await exerciseNames(page);
}
/** Alternatives on an exercise's guide: "Bench Press (Smith Machine), Smith machine. Same movement · …". */
async function guideAlternatives(page, id) {
  await open(page, `exercises/${id}`);
  await text(page, 'Alternatives');
  return page.getByRole('button', { name: /^.+, [^,]+\. .+/ }).evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label')).filter((l) => !/^Search YouTube|^Load the|^Add a video/.test(l)));
}
async function setEquipment(page, gymId, label, available) {
  await open(page, `gyms/${gymId}`);
  const now = vis(page.getByRole('button', { name: new RegExp(`^${esc(label)}: (available|not available here)$`) }));
  const state = await now.getAttribute('aria-label');
  if (state.endsWith(available ? ': available' : ': not available here')) return;
  await now.click();
  await vis(btn(page, `${label}: ${available ? 'available' : 'not available here'}`)).waitFor();
}

/** 11. Substitutes follow the workout's gym: everything at City Gym, only home kit at Home gym. */
RUN[11] = async (j) => {
  const { page } = await j.open();
  const meta = await seed(page, server, { now: T0, extend: (b) => addGym(b, 'Home gym', { unavailable: HOME_GYM_MISSING }) });
  const [bench] = await startSaved(page, meta.templateIds.upperA);
  const details = vis(page.getByRole('button', { name: /^Workout details, gym and notes/ }));
  j.ok(/Gym: City Gym$/.test(await details.getAttribute('aria-label')), 'The workout is at City Gym (the active gym)', await details.getAttribute('aria-label'));
  const city = await openSwap(page, bench);
  const cityKit = [...new Set(city.map((s) => s.equipment))];
  j.ok(city.some((s) => HOME_GYM_MISSING_LABELS.includes(s.equipment)), `City Gym: substitutes for ${bench} include barbell, cable or machine options`, cityKit.join(', '));
  j.ok(!(await shows(vis(page.getByText(/^Leaving out equipment not at /)), 800)), 'City Gym: nothing is left out');
  await backToWorkout(page);
  await details.click();
  const sh = sheetOf(page, 'Workout details');
  await sh.waitFor();
  await sh.getByRole('button', { name: 'Home gym', exact: true }).click();
  await closeSheet(sh);
  j.ok(/Gym: Home gym$/.test(await details.getAttribute('aria-label')), 'Workout details: the gym is now Home gym', await details.getAttribute('aria-label'));
  const home = await openSwap(page, bench);
  const homeKit = [...new Set(home.map((s) => s.equipment))];
  const bad = home.filter((s) => HOME_GYM_MISSING_LABELS.includes(s.equipment));
  j.ok(home.length > 0 && bad.length === 0, 'Home gym: every substitute uses equipment that is there', `${homeKit.join(', ')}${bad.length ? `; not there: ${bad.map((s) => s.name).join(', ')}` : ''}`);
  const note = await text(page, /^Leaving out equipment not at Home gym: /);
  j.ok(/Barbell/.test(note) && /Cable/.test(note), 'The picker says what it leaves out at Home gym', note);
  await j.shot(page, 'home-gym-substitutes', { key: true });
  const pick = home[0];
  await vis(page.getByRole('checkbox', { name: pick.label, exact: true })).click();
  const sw = sheetOf(page, `Swap to ${pick.name}`);
  await sw.waitFor();
  await sw.getByRole('button', { name: `Swap to ${pick.name} only today`, exact: true }).click();
  await toast(page, `Swapped to ${pick.name} for today`);
  const names = await exerciseNames(page);
  j.ok(names[0] === pick.name, 'The swap puts the home substitute in place for today', `${names[0]} (in place of ${bench})`);
  await discardWorkout(page);
};

/** 25. "Not available here" at a gym: the picker and the guide's alternatives leave it out; bringing it back restores it. */
RUN[25] = async (j) => {
  const { page } = await j.open();
  let gymId;
  const meta = await seed(page, server, { now: T0, extend: (b) => (gymId = cityGymOf(b)) });
  const smithRow = (labels) => labels.find((l) => /, Smith machine\. /.test(l));
  const before = smithRow(await guideAlternatives(page, 'bench-press-barbell'));
  j.ok(!!before && !/Not available at/.test(before), 'Guide alternatives include a Smith machine option', before);
  let [bench] = await startSaved(page, meta.templateIds.upperA);
  let subs = await openSwap(page, bench);
  j.ok(subs.some((s) => s.equipment === 'Smith machine'), 'Picker at City Gym offers a Smith machine substitute', subs.filter((s) => s.equipment === 'Smith machine').map((s) => s.name).join(', '));
  await backToWorkout(page);
  await discardWorkout(page);
  await setEquipment(page, gymId, 'Smith machine', false);
  await text(page, /^Exercises that need this aren’t suggested at City Gym\./);
  j.ok(true, 'City Gym: Smith machine marked "not available here"');
  await j.shot(page, 'gym-equipment', { key: true });
  const after = smithRow(await guideAlternatives(page, 'bench-press-barbell'));
  j.ok(!after || /Not available at City Gym/.test(after), 'Guide: the Smith machine alternative is flagged "Not available at City Gym" (or left out)', after || 'left out');
  [bench] = await startSaved(page, meta.templateIds.upperA);
  subs = await openSwap(page, bench);
  j.ok(!subs.some((s) => s.equipment === 'Smith machine'), 'Picker: no Smith machine substitutes', [...new Set(subs.map((s) => s.equipment))].join(', '));
  const note = await text(page, /^Leaving out equipment not at City Gym: /);
  j.ok(note === 'Leaving out equipment not at City Gym: Smith machine.', 'Picker says it leaves out the Smith machine', note);
  await vis(btn(page, 'Edit equipment at City Gym')).click();
  await page.waitForURL(/\/gyms\//);
  await vis(btn(page, 'Smith machine: not available here')).click();
  await vis(btn(page, 'Smith machine: available')).waitFor();
  await page.goBack();
  await page.waitForURL(/\/exercises\/pick/);
  await page.waitForFunction(() => !/Leaving out equipment not at/.test(document.body.innerText), null, { timeout: 10_000 });
  subs = await pickerSuggestions(page);
  j.ok(subs.some((s) => s.equipment === 'Smith machine'), '"Edit" › available again: the picker offers the Smith machine again', subs.filter((s) => s.equipment === 'Smith machine').map((s) => s.name).join(', '));
  await backToWorkout(page);
  await discardWorkout(page);
};

/** 22. A look, the Home layout and the history survive a reload. */
RUN[22] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { now: T0 });
  const n0 = await historyCount(page);
  const list0 = (await bodyText(page)).slice(0, 600);
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const bg0 = await bg();
  await open(page, 'settings/appearance');
  const look = vis(page.getByRole('radio', { name: /^Midnight Blue\./ }));
  await look.click();
  await page.waitForFunction((b) => getComputedStyle(document.body).backgroundColor !== b, bg0, { timeout: 10_000 });
  const bg1 = await bg();
  j.ok((await look.getAttribute('aria-checked')) === 'true' && bg1 !== bg0, 'Appearance: Midnight Blue chosen; the background changes', `${bg0} → ${bg1}`);
  await open(page, '');
  const order = async () => {
    await vis(btn(page, 'Edit Home')).click();
    const loc = page.getByRole('button', { name: /\. Widget options$/ });
    await vis(loc).waitFor();
    return loc.evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label').split(', ')[0]));
  };
  const o0 = await order();
  const moved = o0[1];
  await vis(btn(page, `${moved}, ${(await vis(page.getByRole('button', { name: new RegExp(`^${esc(moved)}, \\w+\\. Widget options$`) })).getAttribute('aria-label')).split(', ')[1].replace('. Widget options', '')}. Widget options`)).click();
  const ws = sheetOf(page, moved);
  await ws.waitFor();
  await ws.getByRole('button', { name: 'Move earlier', exact: true }).click();
  await closeSheet(ws);
  await vis(btn(page, 'Done editing Home')).click();
  await vis(btn(page, 'Edit Home')).waitFor();
  const want = [moved, o0[0], ...o0.slice(2)];
  await reload(page);
  const o1 = await order();
  j.ok(JSON.stringify(o1) === JSON.stringify(want), `Home: "${moved}" moved first, still first after a reload`, o1.join(', '));
  await vis(btn(page, 'Cancel editing Home')).click();
  j.ok((await bg()) === bg1, 'After the reload: the Midnight Blue background', await bg());
  await j.shot(page, 'home-after-reload', { key: true });
  await open(page, 'settings/appearance');
  j.ok((await vis(page.getByRole('radio', { name: /^Midnight Blue\./ })).getAttribute('aria-checked')) === 'true', 'After the reload: Appearance still shows Midnight Blue chosen');
  const n1 = await historyCount(page);
  const list1 = (await bodyText(page)).slice(0, 600);
  j.ok(n1 === n0 && list1 === list0, 'History: the same workouts, unchanged', `${n0} → ${n1}`);
};

/** 23. Full backup with a second plan, a moved workout, a hidden exercise and missing equipment; restored into a new browser. */
RUN[23] = async (j) => {
  const { page } = await j.open();
  let gymId;
  await seed(page, server, { now: T0, extend: (b) => (gymId = cityGymOf(b)) });
  const MON = '2026-12-14';
  const WED = addDays(MON, 2);
  const n0 = await historyCount(page);
  const planId = await savePremade(page, 'full-body-2', 'Full Body · 2 days');
  await open(page, 'training');
  let sh = await openDay(page, MON, MON);
  const moveBtn = sh.getByRole('button', { name: /^Move .+ to another day$/ }).first();
  const what = (await moveBtn.getAttribute('aria-label')).replace(/^Move (.+) to another day$/, '$1');
  await moveBtn.click();
  await sh.getByRole('button', { name: new RegExp(`^Move to ${esc(longDay(WED))}`) }).click();
  await shows(vis(page.getByText(/moved to|Moved/)), 3000);
  await page.keyboard.press('Escape').catch(() => {});
  await open(page, 'training');
  const wed0 = await dayLabel(page, WED);
  j.ok(/Rescheduled/.test(wed0), `${what} moved from Monday to Wednesday`, wed0);
  await open(page, 'exercises/leg-extension');
  const exTitle = await text(page, /^Leg Extension/);
  await vis(btn(page, 'Hide exercise')).click();
  await toast(page, /hidden$/);
  await setEquipment(page, gymId, 'Smith machine', false);
  j.ok(true, `Set up: plan "Full Body · 2 days" saved, ${what} moved, ${exTitle} hidden, Smith machine not at City Gym`);
  await open(page, 'settings/data');
  await waitSaved(page);
  const dl = page.waitForEvent('download');
  await vis(btn(page, 'Full backup (JSON)')).click();
  const download = await dl;
  const file = path.join(OUT, j.dev, `${j.nn}-${download.suggestedFilename()}`);
  await download.saveAs(file);
  const b = JSON.parse(fs.readFileSync(file, 'utf8'));
  const live = (t) => (b.tables[t] || []).filter((r) => r.deleted_at == null);
  const inFile = {
    plan: live('programs').some((p) => p.id === planId),
    moved: live('scheduled_workouts').some((s) => s.date === WED && s.original_date === MON),
    hidden: live('exercise_prefs').some((p) => p.hidden === 1 || p.hidden === true),
    smith: JSON.parse(live('gyms').find((g) => g.id === gymId).unavailable_json || '[]').includes('smith_machine'),
    workouts: live('workout_sessions').length,
  };
  j.ok(inFile.plan && inFile.moved && inFile.hidden && inFile.smith && inFile.workouts === n0, 'The backup file holds the plan, the move, the hidden exercise, the equipment and every workout', `${download.suggestedFilename()}: ${JSON.stringify(inFile)}`);
  await j.close();
  // A new browser profile: Welcome › "Restore from a backup".
  const { page: p2 } = await j.open();
  await go(p2, server, '');
  await p2.waitForURL(/\/onboarding/, { timeout: 30_000 });
  const chooser = p2.waitForEvent('filechooser');
  await vis(btn(p2, 'Restore from a backup')).click();
  await (await chooser).setFiles(file);
  const rs = sheetOf(p2, 'Restore backup?');
  await rs.waitFor();
  await rs.getByRole('button', { name: 'Restore', exact: true }).click();
  await toast(p2, /^Restored [\d,]+ items/);
  await p2.waitForURL((u) => !/onboarding/.test(u.pathname), { timeout: 20_000 });
  await open(p2, 'programs');
  const plans = await p2.getByRole('button', { name: /^Open / }).evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label').split(',')[0]));
  j.ok(plans.includes('Open Full Body · 2 days') && plans.some((p) => /^Open Upper \/ Lower/.test(p)), 'Restored: both training plans', plans.join(' / '));
  await open(p2, 'training');
  const wed1 = await dayLabel(p2, WED);
  sh = await openDay(p2, WED, MON);
  const cards = await dayCards(sh);
  j.ok(wed1 === wed0 && cards.includes(`Moved from ${shortDay(MON)}`), `Restored: ${what} is still on Wednesday, "Moved from ${shortDay(MON)}"`, `${wed1} · ${cards.slice(0, 120)}`);
  await closeSheet(sh);
  await open(p2, 'exercises/leg-extension');
  j.ok(await shows(vis(p2.getByRole('button', { name: /^Unhide / })), 5000), `Restored: ${exTitle} is still hidden (the guide offers Unhide)`);
  await open(p2, `gyms/${gymId}`);
  j.ok(await shows(vis(btn(p2, 'Smith machine: not available here')), 5000), 'Restored: Smith machine still not available at City Gym');
  await j.shot(p2, 'restored-gym', { key: true });
  const n1 = await historyCount(p2);
  j.ok(n1 === n0, 'Restored: every workout in history', `${n0} → ${n1}`);
};

/** Weights on a screen, in order: [[value, unit], …] ("10,750 kg", "135 lb"). */
const weightsIn = (s) => [...s.matchAll(/(\d[\d,]*(?:\.\d+)?)\s?(kg|lb)\b/g)].map((m) => [Number(m[1].replace(/,/g, '')), m[2]]);
async function setUnit(page, label) {
  await open(page, 'settings/units');
  await vis(page.getByRole('tab', { name: label, exact: true })).click();
  await page.waitForFunction((l) => [...document.querySelectorAll('[role=tab]')].some((t) => t.getAttribute('aria-label') === l && t.getAttribute('aria-selected') === 'true'), label);
}

/** 28. kg → lb → kg: converted numbers in lb, the originals exactly back in kg; a set typed in lb stays exact. */
RUN[28] = async (j) => {
  const { page } = await j.open();
  const meta = await seed(page, server, { now: T0 });
  const screens = [`history/${meta.lastSessionId}`, 'exercises/bench-press-barbell?tab=records', 'progress/records'];
  const read = async () => {
    const out = {};
    for (const r of screens) {
      await open(page, r);
      await page.waitForFunction(() => /\d\s?(kg|lb)\b/.test(document.body.innerText), null, { timeout: 15_000 });
      await page.waitForTimeout(400);
      out[r] = await bodyText(page);
    }
    return out;
  };
  const kg0 = await read();
  await setUnit(page, 'Pounds (lb)');
  const lb = await read();
  for (const r of screens) {
    const a = weightsIn(kg0[r]).filter(([, u]) => u === 'kg');
    const b = weightsIn(lb[r]);
    const off = a.map(([v], i) => [v, b[i] && b[i][0], b[i] && b[i][1]]).filter(([v, w, u]) => u !== 'lb' || Math.abs(w - v / 0.45359237) > Math.max(0.6, w * 0.006));
    j.ok(a.length > 0 && b.length === a.length && off.length === 0 && !/\d\s?kg\b/.test(lb[r]), `${r}: every weight shown in lb, converted from kg`, `${a.length} weights, e.g. ${a.slice(0, 3).map(([v], i) => `${v} kg → ${b[i][0]} lb`).join(', ')}${off.length ? `; off: ${JSON.stringify(off.slice(0, 3))}` : ''}`);
  }
  // A set typed in lb.
  const [bench] = await startSaved(page, meta.templateIds.upperA);
  const c = card(page, bench);
  await c.getByLabel('Set 1 weight in lb', { exact: true }).fill('135');
  await c.getByLabel('Set 1 reps', { exact: true }).fill('5');
  await tick(c, 'Set 1');
  await finishWorkout(page);
  await saveSummary(page);
  await open(page, 'history');
  const newest = vis(page.getByRole('button', { name: /^Upper A/ }));
  await newest.click();
  await page.waitForURL(/\/history\/[^/]+$/);
  const newId = route(page).split('/').pop();
  const typedLb = await text(page, /^135 lb × 5 reps/);
  j.ok(!!typedLb, 'A set typed as 135 lb shows as 135 lb', typedLb);
  await setUnit(page, 'Kilograms (kg)');
  const kg1 = await read();
  // The new workout adds a set to bench press records; the workout screen and the all-time records list stay word for word.
  for (const r of [screens[0], screens[2]]) j.ok(kg1[r] === kg0[r], `${r}: back in kg, the screen is exactly as before`, `${weightsIn(kg1[r]).length} weights`);
  const a = weightsIn(kg0[screens[1]]).map(([v]) => v);
  const b = weightsIn(kg1[screens[1]]).map(([v]) => v);
  j.ok(a.every((v) => b.includes(v)), `${screens[1]}: back in kg, every earlier number is there again`, `${a.join(', ')} kg`);
  await open(page, `history/${newId}`);
  const asKg = await text(page, /^61\.2\d? kg × 5 reps/);
  j.ok(!!asKg, '135 lb shows as 61.2 kg in kg', asKg);
  await setUnit(page, 'Pounds (lb)');
  await open(page, `history/${newId}`);
  const again = await text(page, /^\d+(\.\d+)? lb × 5 reps/);
  j.ok(/^135 lb × 5 reps/.test(again), 'Back in lb: exactly 135 lb (no rounding drift)', again);
  await j.shot(page, 'lb-again', { key: true });
};

/** 29. Look, light mode, text size: applied at once, kept after a reload, and Reset brings the default back. */
RUN[29] = async (j) => {
  const { page } = await j.open();
  await seed(page, server, { now: T0 });
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const lum = (rgb) => {
    const [r, g, b] = rgb.match(/\d+/g).map(Number);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  };
  await open(page, 'settings/appearance');
  const bg0 = await bg();
  const titleSize = () => page.evaluate(() => {
    const h = [...document.querySelectorAll('[role=heading]')].find((e) => e.textContent.trim() === 'Appearance' && !e.closest('[inert]'));
    return h ? parseFloat(getComputedStyle(h).fontSize) : null;
  });
  const fs0 = await titleSize();
  const match = vis(page.getByRole('switch', { name: 'Match device' }));
  if ((await match.getAttribute('aria-checked')) === 'true') await match.click();
  await vis(page.getByRole('tablist', { name: 'Light, dark or true black' })).waitFor();
  await vis(page.getByRole('tab', { name: 'Light', exact: true })).click();
  await page.waitForFunction((b) => getComputedStyle(document.body).backgroundColor !== b, bg0);
  const bgLight = await bg();
  j.ok(lum(bgLight) > 0.8 && lum(bg0) < 0.2, 'Match device off › Light: the app turns light at once', `${bg0} → ${bgLight}`);
  const paper = vis(page.getByRole('radio', { name: /^Paper\./ }));
  await paper.click();
  await page.waitForFunction((b) => getComputedStyle(document.body).backgroundColor !== b, bgLight);
  const bgPaper = await bg();
  j.ok((await paper.getAttribute('aria-checked')) === 'true' && lum(bgPaper) > 0.8, 'Look "Paper" chosen: a warm light background', bgPaper);
  const bgRow = await vis(page.getByRole('button', { name: /^Background, #/ })).getAttribute('aria-label');
  j.ok(bgRow.toUpperCase().includes(rgbHex(bgPaper)), 'The Background row shows the colour in use', `${bgRow} / ${rgbHex(bgPaper)}`);
  await vis(btn(page, 'Increase Text size')).click();
  await vis(page.locator('[aria-label="Text size: 110%"]')).waitFor();
  await page.waitForTimeout(300);
  const fs1 = await titleSize();
  j.ok(fs1 > fs0, 'Text size 110%: text is larger', `${fs0}px → ${fs1}px`);
  await j.shot(page, 'paper-110', { key: true });
  await reload(page);
  await vis(paper).waitFor();
  j.ok((await bg()) === bgPaper && (await paper.getAttribute('aria-checked')) === 'true' && (await titleSize()) === fs1 && (await vis(page.getByRole('switch', { name: 'Match device' })).getAttribute('aria-checked')) === 'false', 'After a reload: Paper, light, 110% and Match device off are all kept');
  await open(page, 'training');
  j.ok((await bg()) === bgPaper, 'Other screens use the look too (Training)');
  await open(page, 'settings/appearance');
  await vis(btn(page, 'Reset appearance to default')).click();
  await vis(btn(page, 'Reset')).click();
  await vis(page.locator('[aria-label="Text size: 100%"]')).waitFor();
  await page.waitForTimeout(300);
  const bgReset = await bg();
  const graphite = vis(page.getByRole('radio', { name: /^Graphite\./ }));
  j.ok((await graphite.getAttribute('aria-checked')) === 'true' && lum(bgReset) < 0.2 && (await titleSize()) === fs0, 'Reset: Graphite, dark, 100% text', `${bgReset}, ${await titleSize()}px`);
};
const rgbHex = (rgb) => `#${rgb.match(/\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

/** 20. Offline: the installed app starts with no network and no server, a workout is logged and finished, and it is there after an offline reload. */
RUN[20] = async (j) => {
  const dir = freshProfile(j);
  const local = await serve(path.resolve(DIST), { port: PORT + 1, base: '/forge/' });
  let up = true;
  try {
    let { ctx, page } = await j.openPersistent(dir);
    const meta = await seed(page, local, { now: T0 });
    await go(page, local, '');
    await appReady(page);
    const sw = async () => page.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      const keys = await caches.keys();
      let n = 0;
      for (const k of keys) n += (await (await caches.open(k)).keys()).length;
      return { controlled: !!navigator.serviceWorker.controller, scope: new URL(r.scope).pathname, cached: n };
    });
    let s = await sw();
    if (!s.controlled) {
      await reload(page);
      s = await sw();
    }
    j.ok(s.controlled && s.scope === '/forge/' && s.cached > 50, 'Online first: the service worker controls the app and has cached it', JSON.stringify(s));
    // This journey has its own server (it is stopped below), so it navigates with `local`, not open().
    const count = async () => {
      await go(page, local, 'history');
      await appReady(page);
      return Number((await text(page, /^\d+ workouts?$/)).replace(/\D/g, ''));
    };
    const n0 = await count();
    await waitSaved(page);
    await ctx.close();
    await local.close();
    up = false;
    ({ ctx, page } = await j.openPersistent(dir, { offline: true, time: T0 + 30 * 60_000 }));
    const t = Date.now();
    await go(page, local, '');
    await appReady(page);
    await text(page, /^Good (morning|afternoon|evening)/);
    j.ok(true, 'Offline cold start (no network, server stopped): Home opens', `${((Date.now() - t) / 1000).toFixed(1)} s`);
    await j.shot(page, 'offline-home');
    await go(page, local, `templates/${meta.templateIds.upperA}`);
    await appReady(page);
    await vis(btn(page, 'Start workout')).click();
    await page.waitForURL(/\/workout$/);
    const [bench] = await exerciseNames(page);
    await logSets(page, bench, [
      [70, 8, 2],
      [70, 7, 1],
    ]);
    await finishWorkout(page);
    await saveSummary(page);
    const n1 = await count();
    j.ok(n1 === n0 + 1, 'Offline: the workout is finished and in history', `${n0} → ${n1}`);
    await reload(page);
    const n2 = Number((await text(page, /^\d+ workouts?$/)).replace(/\D/g, ''));
    j.ok(n2 === n1, 'Offline reload: still there', `${n2} workouts`);
    await j.shot(page, 'offline-history', { key: true });
  } finally {
    if (up) await local.close().catch(() => {});
  }
};

/** 27. A long history (about 500 workouts over two years): key screens open in reasonable time. */
RUN[27] = async (j) => {
  const { page } = await j.open();
  const t0 = Date.now();
  const meta = await seed(page, server, { now: T0, weeks: 8, sessions: 500 });
  const restoreMs = Date.now() - t0;
  const timings = { restoreSeconds: Math.round(restoreMs / 100) / 10 };
  const LIMIT = 8000;
  const time = async (key, route, ready) => {
    const t = Date.now();
    await open(page, route);
    await ready();
    const ms = Date.now() - t;
    timings[key] = ms;
    return ms;
  };
  await time('home', '', () => text(page, /^Good (morning|afternoon|evening)/));
  await time('training', 'training', () => dayLabel(page, '2026-12-14'));
  let count = 0;
  await time('history', 'history', async () => (count = Number((await text(page, /^\d[\d,]* workouts?$/)).replace(/\D/g, ''))));
  await time('progress', 'progress', () => vis(page.getByRole('img', { name: /^Chart: \d+ points/ })).waitFor());
  await time('records', 'progress/records', () => text(page, /\d\s?kg\b/));
  await time('exerciseCharts', 'exercises/bench-press-barbell?tab=charts', () => vis(page.getByRole('img', { name: /^Est\. 1RM chart, / })).waitFor());
  await time('workoutDetail', `history/${meta.lastSessionId}`, () => text(page, 'Compared with last time'));
  // In-app: start a workout from a saved template (previous sets looked up over the whole history).
  await time('startWorkout', `templates/${meta.templateIds.upperA}`, async () => {
    await vis(btn(page, 'Start workout')).click();
    await page.waitForURL(/\/workout$/);
    await vis(page.getByRole('button', { name: /^Last time / })).waitFor();
  });
  j.timings = timings;
  j.ok(count >= 450, 'History holds the long seed', `${count} workouts`);
  const slow = Object.entries(timings).filter(([k, v]) => k !== 'restoreSeconds' && v > LIMIT);
  j.ok(slow.length === 0, `Every screen is ready within ${LIMIT / 1000} s (full page load, Chromium emulation)`, Object.entries(timings).map(([k, v]) => `${k} ${k === 'restoreSeconds' ? `${v} s` : `${(v / 1000).toFixed(1)} s`}`).join(', '));
  await j.shot(page, 'long-history', { key: true });
  await discardWorkout(page);
};

if (SUITE === 'usability')
  require('./usability-journeys.cjs')(RUN, NAMES, PENDING, {
    get server() {
      return server;
    },
    T0, DAY, at, addDays, shortDay, longDay, seed, SEED, makeBackup, VIEWPORTS,
    btn, vis, esc, appReady, waitSaved, open, reload, route, text, toast, shows, countOf, nav, animationsDone, bodyText,
    card, setValues, setInputs, tick, sheetOf, exerciseNames, logSets, finishWorkout, saveSummary,
    savePremade, startPlan, dayLabel, openDay, dayCards, closeSheet, todayCard, strengthRows, strengthRanks,
    put, uuid, addGym, addTemplate, addSession, epley, freshProfile, templateExercises, startSaved, discardWorkout, historyCount,
    builderStep, builderNext, builderBack, builderStart, builderAnswers, splitCards, slotRows, chooseVersion,
    reviewSessions, exName, stripCells, weeklySets, coverage, fact, saveBuiltPlan, savedWorkout, equipOf,
  });

async function main() {
  server = await serve(path.resolve(DIST), { port: PORT, base: '/forge/' });
  browser = await chromium.launch({ headless: true });
  const ids = Object.keys(NAMES)
    .map(Number)
    .filter((n) => !ONLY || ONLY.has(n));
  console.log(`Forge ${BUILD ? `${BUILD.version} (${BUILD.build})` : ''} — ${ENVIRONMENT}`);
  try {
    for (const dev of DEVICES) {
      fs.mkdirSync(path.join(OUT, dev), { recursive: true });
      for (const id of ids) await runOne(id, dev);
    }
  } finally {
    writeReport();
    fs.rmSync(PROFILES, { recursive: true, force: true });
    await browser.close().catch(() => {});
    await server.close().catch(() => {});
  }
  const s = report.summary;
  console.log(`\n${s.pass} passed, ${s.fail} failed, ${s.pending} pending, ${s.external} external — ${path.join(OUT, REPORT_FILE)}`);
  process.exitCode = s.fail ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
