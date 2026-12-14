#!/usr/bin/env node
/**
 * Phase 11 journeys, end to end: the built PWA driven through its UI in Chromium (Playwright),
 * checking what the screen shows. One journey = one fresh browser context with its own seed and
 * clock, so a failure never carries into the next journey.
 *
 *   node scripts/build-pwa.mjs --base /forge --out <dist>
 *   node e2e/training-journeys.cjs <dist> [--out DIR] [--only 1,2,17] [--devices iphone13,desktop]
 *        [--port 8340] [--dsf 1] [--curate DIR]
 *
 *   --only     journey numbers (the user's Phase 11 numbering, 1–30).
 *   --devices  keys of VIEWPORTS in e2e/lib.cjs (default iphone13,desktop).
 *   --dsf      device scale factor for screenshots (default 1).
 *   --curate   also save each journey's key screenshot as JPEG q80 to DIR/<device>-NN-name.jpg.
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
 * Journeys 4–10 and 12 need the guided plan builder (/plans/build) and the new Training
 * dashboard, which are being rewritten; they are recorded as "pending" with a TODO. Journey 21
 * (update from 1.4) runs in e2e/upgrade.cjs against a real 1.4.0 profile; it is recorded as a
 * pointer here, not repeated.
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
const VALUED = new Set(['--out', '--only', '--devices', '--port', '--dsf', '--curate']);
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

const NAMES = {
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
const BUILDER_TODO =
  'TODO: needs the guided plan builder (/plans/build) and the new Training dashboard, which are being rewritten in other streams. Add this journey once they are merged: build the plan through the builder, check the generated days, exercises and volume on screen, save, and check it on the plan screen and calendar.';
const PENDING = {
  4: `${BUILDER_TODO} Inputs: beginner, 3 days a week, full body, commercial gym. Expect three full-body days on non-consecutive weekdays.`,
  5: `${BUILDER_TODO} Inputs: intermediate, 5 days a week. Expect a 5-day split with rest days placed by the builder.`,
  6: `${BUILDER_TODO} Inputs: advanced, 6 days, push/pull/legs. Expect PPL twice a week with A/B days.`,
  7: `${BUILDER_TODO} Check that Push A and Push B use different exercise variations (not the same list twice).`,
  8: `${BUILDER_TODO} Inputs: priority muscles shoulders and arms. Expect more weekly sets for delts, biceps and triceps than without the priority.`,
  9: `${BUILDER_TODO} Build every day by hand in the builder (custom split, own exercises), save and start it.`,
  10: `${BUILDER_TODO} Inputs: home, dumbbells only. Expect no barbell, cable or machine exercises anywhere in the plan.`,
  12: `${BUILDER_TODO} Edit sets, reps, RIR and rest of one exercise in the builder and check the plan's workout shows the new targets in a started workout.`,
};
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
  fs.writeFileSync(path.join(OUT, 'training-journeys.json'), JSON.stringify(report, null, 2));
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
const tourDialog = (page, n, title) => page.getByRole('dialog', { name: n ? `Step ${n} of 7, ${title}` : /^Step \d of 7, / });
const bodyText = (page) => page.evaluate(() => document.body.innerText);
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
  // The RIR column shows when the exercise has an effort target (or it was turned on).
  if (rir != null && (await c.getByLabel(`${label} reps in reserve`, { exact: true }).count())) await c.getByLabel(`${label} reps in reserve`, { exact: true }).fill(String(rir));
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
/** "Start training plan" on the plan screen, then the start option named `choice`. */
async function startPlan(page, choice, sheetTitle = 'Start training plan') {
  await vis(btn(page, 'Start training plan')).click();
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
    const more = page.getByRole('button', { name: 'Show the whole month', exact: true });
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
/** A saved workout: [{ id, sets, repMin, repMax, rir, rest }]. */
function addTemplate(b, name, exercises) {
  const tid = put(b, 'workout_templates', { id: uuid(), folder_id: null, name, notes: null, warmup_notes: null, position: 0 });
  exercises.forEach((e, i) => {
    const te = put(b, 'template_exercises', { id: uuid(), template_id: tid, exercise_id: e.id, position: i, superset_group: null, rep_min: e.repMin, rep_max: e.repMax, target_rir: e.rir, rest_sec: e.rest ?? 120, progression: 'double', alternatives_json: '[]' });
    for (let k = 0; k < e.sets; k++) put(b, 'template_sets', { id: uuid(), template_exercise_id: te, position: k, set_type: 'normal', target_reps: e.repMax });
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
  await vis(page.getByRole('tab', { name: 'Male', exact: true })).click();
  await page.getByLabel('Age', { exact: true }).fill('30');
  await page.getByLabel('Height', { exact: true }).fill('178');
  await page.getByLabel('Current weight', { exact: true }).fill('80');
  await btn(page, 'Continue').click();
  await vis(page.getByRole('checkbox', { name: /^Muscle building/ })).click();
  await btn(page, 'Continue').click();
  await text(page, 'Your daily activity');
  await vis(btn(page, '3 sessions a week')).click();
  await vis(btn(page, '60 minutes')).click();
  await vis(page.getByRole('radio', { name: /^Moderate/ })).click();
  await vis(page.getByRole('button', { name: /^Desk:/ })).click();
  await page.getByLabel('Average daily steps').fill('8000');
  await page.waitForTimeout(300);
  const kcal = Number((await text(page, /^[\d,]+ kcal$/)).replace(/[^\d]/g, ''));
  j.ok(kcal > 1800 && kcal < 4000, 'Daily activity shows a starting daily target', `${kcal} kcal`);
  await j.shot(page, 'daily-activity');
  await btn(page, 'Continue').click();
  await text(page, 'Pick a look');
  await btn(page, 'Get started').click();
  // The app tour opens on Home after a first setup.
  await tourDialog(page, 1, 'Home').waitFor({ timeout: 20_000 });
  j.ok(true, 'Home opens with the app tour at step 1 of 7');
  await btn(page, 'Skip the tour').click();
  await tourDialog(page).waitFor({ state: 'hidden' });
  const hello = await text(page, /^Good morning, Sam$/);
  j.ok(hello === 'Good morning, Sam', 'Home greets by name at 08:30', hello);
  const weight = await vis(page.getByRole('button', { name: /^Body weight / })).getAttribute('aria-label');
  j.ok(/^Body weight 80 kg/.test(weight), 'Home body-weight widget shows the weight from setup', weight.split('.')[0]);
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
    ['Make Home yours', '/'],
    ['Training', '/training'],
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
    await page.waitForFunction((p) => location.pathname.replace(/^\/forge/, '').replace(/\/$/, '') === p.replace(/\/$/, ''), path_, { timeout: 10_000 });
    // The cut-out ring around the highlighted part (an SVG rect with a stroke) once the step settles.
    const ring = page.locator('svg rect[stroke]');
    const hasRing = await shows(ring.first(), 3000);
    const box = hasRing ? await ring.first().boundingBox() : null;
    if (box && box.width > 10 && box.height > 10) ringed.push(title);
    if (i === 0) await j.shot(page, 'step-1');
    if (i === 2) {
      await btn(page, 'Back').click();
      await tourDialog(page, 2, 'Make Home yours').waitFor();
      j.ok(true, 'Back from step 3 returns to step 2');
      await page.getByRole('button', { name: 'Next: step 3 of 7', exact: true }).click();
      await tourDialog(page, 3, 'Training').waitFor();
      await j.shot(page, 'step-3', { key: true });
    }
    if (i < STEPS.length - 1) await page.getByRole('button', { name: `Next: step ${i + 2} of 7`, exact: true }).click();
  }
  j.ok(true, 'Seven steps in order, each on its own tab', STEPS.map(([t, p]) => `${t} ${p}`).join(' → '));
  j.ok(ringed.length >= 6, 'Each step highlights a part of the screen', `${ringed.length} of 7 with a ring: ${ringed.join(', ')}`);
  const skip = await btn(page, 'Skip the tour').count();
  j.ok(skip === 0, 'The last step has no Skip, only "Create my training plan", Back and "Maybe later"');
  await j.shot(page, 'step-7');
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
  await page.getByRole('button', { name: 'Next: step 2 of 7', exact: true }).click();
  await tourDialog(page, 2, 'Make Home yours').waitFor();
  await btn(page, 'Skip the tour').click();
  await tourDialog(page).waitFor({ state: 'hidden' });
  j.ok(true, 'Skip at step 2 closes the tour');
  await reload(page);
  j.ok(!(await shows(tourDialog(page), 4000)), 'After a reload the skipped tour stays closed');
  await open(page, 'profile');
  await vis(page.getByRole('button', { name: /^Show the app tour/ })).click();
  await tourDialog(page, 1, 'Home').waitFor({ timeout: 15_000 });
  j.ok(route(page) === '/', 'Profile › "Show the app tour" starts again at step 1 on Home', route(page));
  if (j.wide) {
    // Keyboard on the web: → goes on, ← goes back, Esc closes.
    await page.keyboard.press('ArrowRight');
    await tourDialog(page, 2, 'Make Home yours').waitFor();
    await page.keyboard.press('ArrowRight');
    await tourDialog(page, 3, 'Training').waitFor();
    await page.keyboard.press('ArrowLeft');
    await tourDialog(page, 2, 'Make Home yours').waitFor();
    j.ok(true, 'Keyboard: → and ← move between steps');
    for (let n = 3; n <= 7; n++) {
      await page.keyboard.press('ArrowRight');
      await tourDialog(page, n, ['', '', '', 'Training', 'Nutrition', 'Health', 'Profile', 'Create your first plan'][n]).waitFor();
    }
  } else {
    const titles = ['Home', 'Make Home yours', 'Training', 'Nutrition', 'Health', 'Profile', 'Create your first plan'];
    for (let n = 2; n <= 7; n++) {
      await page.getByRole('button', { name: `Next: step ${n} of 7`, exact: true }).click();
      await tourDialog(page, n, titles[n - 1]).waitFor();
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
    await animationsDone(page);
    await page.keyboard.press('Escape');
    await tourDialog(page).waitFor({ state: 'hidden' });
    j.ok(true, 'Esc closes a replayed tour');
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
  sh = await openDay(page, TUE, TUE);
  const tueCards = await dayCards(sh);
  j.ok(/Lower A \| Planned · Training plan/.test(tueCards) && (await sh.getByRole('button', { name: 'Start', exact: true }).count()) === 1, 'Tuesday’s sheet offers Lower A with Start', tueCards.slice(0, 120));
};

/** 14. A missed workout from two weeks' history: the card, the 14-day window across midnight, skip + undo, do it today; it persists. */
RUN[14] = async (j) => {
  const SUN = '2026-12-13';
  const MON = '2026-12-14';
  const { ctx, page } = await j.open({ time: at(SUN, '23:00') });
  const meta = await seed(page, server, {
    now: at(SUN, '23:00'),
    extend: (b) => {
      // A one-off workout planned exactly 14 days before Sunday (still in the window), never done.
      const tpl = b.tables.workout_templates.find((t) => t.name === 'Lower B');
      b.tables.scheduled_workouts.push({ id: 'j14-oneoff', date: '2026-11-29', kind: 'workout', template_id: tpl.id, program_id: null, program_day_id: null, program_week: null, is_deload: 0, status: 'planned', session_id: null, created_at: T0 - 30 * DAY, updated_at: T0 - 30 * DAY, deleted_at: null });
    },
  });
  j.ok(meta.missedDate === '2026-12-03', 'Seed: Upper B on Thu, Dec 3 was planned and not done; a one-off Lower B on Sun, Nov 29', meta.missedDate);
  await open(page, 'training');
  await text(page, 'Missed workout');
  const line = await text(page, /^Planned Thu, Dec 3 · /);
  j.ok(line === 'Planned Thu, Dec 3 · Upper / Lower — 4 day · 1 more missed', 'Sunday 23:00: the card shows Upper B (Thu, Dec 3) and one more missed', line);
  await j.shot(page, 'missed-card');
  // Past midnight the Nov 29 workout falls out of the 14-day window (the app's day rolls over on its own).
  await ctx.clock.fastForward('01:30:00');
  await page.waitForFunction(() => /Planned Thu, Dec 3 · Upper \/ Lower — 4 day\n/.test(document.body.innerText + '\n') && !/1 more missed/.test(document.body.innerText), null, { timeout: 15_000 });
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
  const dec3Before = await dayLabel(page, '2026-12-03');
  j.ok(dec3Before === 'Thursday, Dec 3, Missed', 'Calendar: Thu, Dec 3 shows as missed', dec3Before);
  await vis(page.getByRole('button', { name: /^Do it today: Upper B moves to today$/ })).click();
  await toast(page, 'Upper B moved to today');
  await vis(page.getByText('Missed workout', { exact: true })).waitFor({ state: 'hidden' });
  const today = await dayLabel(page, MON);
  j.ok(/^Monday, Dec 14, .*2 workouts, today$/.test(today), 'Do it today: today now holds two workouts', today);
  const dec3After = await dayLabel(page, '2026-12-03');
  j.ok(dec3After === 'Thursday, Dec 3', 'Thu, Dec 3 no longer shows a missed workout', dec3After);
  let sh = await openDay(page, MON, MON);
  let cards = await dayCards(sh);
  j.ok(/Upper B \| Planned · Training plan · Moved from Thu, Dec 3/.test(cards) && /Upper A \| Planned · Training plan/.test(cards), 'Day sheet: Upper A and Upper B (moved from Thu, Dec 3), both planned', cards.slice(0, 200));
  await j.shot(page, 'moved-today', { key: true });
  await closeSheet(sh);
  await reload(page);
  await dayLabel(page, MON);
  j.ok(!(await shows(vis(page.getByText('Missed workout', { exact: true })), 2500)), 'After a reload: no missed-workout card');
  sh = await openDay(page, MON, MON);
  cards = await dayCards(sh);
  j.ok(/Moved from Thu, Dec 3/.test(cards), 'After a reload: the move is kept', cards.slice(0, 200));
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
  await vis(btn(page, 'Start training plan')).click();
  const st = sheetOf(page, 'Start training plan');
  await st.waitFor();
  const note = (await st.innerText()).includes('Starting pauses Upper / Lower — 4 day; its completed workouts stay.');
  j.ok(note, 'Start sheet says it pauses "Upper / Lower — 4 day" and keeps its completed workouts');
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
  await open(page, 'exercises/bench-press-barbell?tab=charts');
  if (!(await shows(vis(page.getByText('Best est. 1RM', { exact: true })), 4000))) await vis(page.getByRole('tab', { name: 'Charts', exact: true })).click();
  await text(page, 'Best est. 1RM');
  const body = await bodyText(page);
  const sessions = /Sessions\s*\n\s*(\d+)/.exec(body)?.[1];
  const bestShown = /Best est\. 1RM\s*\n\s*([\d.]+) kg/.exec(body)?.[1];
  j.ok(sessions === '4', 'Sessions tile counts the four workouts', sessions);
  j.ok(bestShown === r1(best), `Best est. 1RM = max Epley(load, reps + RIR) over working sets = ${r1(best)} kg`, bestShown);
  j.ok(/estimate, this range/.test(body) && /an estimate, not a tested max/.test(body), 'Estimates are labelled: "estimate", "not a tested max"');
  const chart = vis(page.getByRole('img', { name: /^Chart: \d+ points/ }));
  const chartLabel = await chart.getAttribute('aria-label');
  j.ok(chartLabel === `Chart: 4 points, latest ${r1(want[3].e1rm)}`, 'Chart: four points, the latest is the last session’s estimate', chartLabel);
  // Each point's tooltip (press on the chart at the point).
  const tooltips = async () => {
    const d = await chart.locator('path[fill="none"][stroke-width="2"]').first().getAttribute('d');
    const xs = [...d.matchAll(/[ML]([\d.]+),([\d.]+)/g)].map((m) => Number(m[1]));
    // Mouse and touch events go to window coordinates: bring the chart on screen first.
    await chart.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(150);
    const box = await chart.boundingBox();
    const out = [];
    for (const x of xs) {
      const release = await pressAt(j, page, box.x + x, box.y + box.height / 2);
      const tip = vis(page.getByText(/ · (Mon|Tue|Wed|Thu|Fri|Sat|Sun), /));
      await tip.waitFor({ timeout: 5000 });
      out.push((await tip.innerText()).trim());
      await release();
      await tip.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    }
    return out;
  };
  const e1 = await tooltips();
  const e1Want = want.map((x) => `est. ${r1(x.e1rm)} kg · ${shortDay(x.date)}`);
  j.ok(JSON.stringify(e1) === JSON.stringify(e1Want), 'Est. 1RM points match the logged sets and say "est."', e1.join(' | '));
  await j.shot(page, 'charts', { key: true });
  await vis(page.getByRole('tab', { name: 'Top set', exact: true })).click();
  const top = await tooltips();
  const topWant = want.map((x) => `${x.top} · ${shortDay(x.date)}`);
  j.ok(JSON.stringify(top) === JSON.stringify(topWant), 'Top set points: the heaviest working set (warm-ups left out)', top.join(' | '));
  await vis(page.getByRole('tab', { name: 'Volume', exact: true })).click();
  const vol = await tooltips();
  const volWant = want.map((x) => `${r1(x.volume)} kg · ${shortDay(x.date)}`);
  j.ok(JSON.stringify(vol) === JSON.stringify(volWant), 'Volume points: working sets only (load × reps)', vol.join(' | '));
  j.ok(await shows(vis(page.getByRole('tab', { name: 'Est. 1RM', exact: true })), 1000), 'The 1RM chart tab is named "Est. 1RM"');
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
  console.log(`\n${s.pass} passed, ${s.fail} failed, ${s.pending} pending, ${s.external} external — ${path.join(OUT, 'training-journeys.json')}`);
  process.exitCode = s.fail ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
