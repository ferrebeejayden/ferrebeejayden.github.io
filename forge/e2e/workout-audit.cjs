#!/usr/bin/env node
/**
 * Active-workout logging audit (Phase 11.1, brief sections 12 and 13), end to end in Chromium.
 *
 *   node scripts/build-pwa.mjs --base /forge --out <dist>
 *   node e2e/workout-audit.cjs <dist> --out DIR --port N [--device iphone13] [--compare OTHER.json] [--shots DIR] [--baseline]
 *
 * Part A: a realistic Push workout on the demo profile (seed(page, server, { now }) plus a saved
 * "Push" workout built from the demo's own exercises, so every lift has months of history): warm-up
 * and working sets, previous performance, accepting a suggestion in place, RIR, the rest timer,
 * weight / reps / RIR adjustments, adding and removing sets, an exercise note, a machine setting,
 * a temporary and a permanent substitution, a reload and a closed tab in the middle (everything,
 * the running rest timer and the notes included, must come back) and finishing. Every action is
 * counted (taps, scrolls a person would need, characters typed) and timed, and the table is printed.
 *
 * Part B: progression scenarios in the browser (more reps at the same weight, more weight at the
 * same reps, the top of the range, a missed range, another gym's machine, a temporary substitution):
 * the suggestion each card shows, and that the substitute's sets never reach the original lift.
 *
 * The same script runs on the 1.5.0 build (the "before") and on the current build (the "after").
 * Run on the 1.5.0 build with --baseline: the checks for problems fixed in 1.5.1 are then recorded
 * as "gap" instead of failing the run. (Both builds can say 1.5.0 in version.json until the version
 * is bumped, so the flag, not the version, says which is which.)
 *
 * Times are from headless Chromium on Linux (emulated iPhone 13 viewport, touch, user agent): the
 * scripted time per action includes Playwright's own work per tap (finding and scrolling to the
 * element), and "longest interaction" is the browser's Event Timing duration (input to next paint)
 * of the slowest tap or key press in the action. NOT a physical device and NOT Safari/WebKit.
 *
 * Output: DIR/workout-audit.json and DIR/*.png. With --compare, a before/after table is printed.
 */
'use strict';

process.env.TZ = 'Europe/London';

const fs = require('fs');
const path = require('path');

let playwright;
try {
  playwright = require('playwright');
} catch {
  console.error('This script needs Playwright (require("playwright")) with Chromium installed.');
  process.exit(2);
}
const { chromium } = playwright;
const { VIEWPORTS, serve, newContext, go, seed } = require('./lib.cjs');

// ───────────────────────────── arguments ─────────────────────────────

const argv = process.argv.slice(2);
const VALUED = new Set(['--out', '--port', '--device', '--compare', '--shots']);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : def;
};
const DIST = argv.find((a, i) => !a.startsWith('--') && !VALUED.has(argv[i - 1]));
if (!DIST || !fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('usage: node e2e/workout-audit.cjs <dist> --out DIR --port N [--device iphone13] [--compare OTHER.json] [--shots DIR] [--baseline]');
  process.exit(2);
}
const OUT = path.resolve(opt('out', 'workout-audit-out'));
const PORT = Number(opt('port', 8460));
const DEVICE = opt('device', 'iphone13');
const SHOTS = opt('shots') ? path.resolve(opt('shots')) : null;
const COMPARE = opt('compare') ? path.resolve(opt('compare')) : null;
if (!VIEWPORTS[DEVICE]) {
  console.error(`Unknown device "${DEVICE}" (keys of VIEWPORTS in e2e/lib.cjs).`);
  process.exit(2);
}
fs.mkdirSync(OUT, { recursive: true });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const BUILD = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(DIST, 'version.json'), 'utf8'));
  } catch {
    return null;
  }
})();
/** The 1.5.0 build: checks for what 1.5.1 fixes are recorded as gaps, not failures. */
const BASELINE = argv.includes('--baseline');

// ───────────────────────────── time ─────────────────────────────

/** Europe/London is on GMT in December: the wall clock equals UTC. Monday 14 Dec 2026, 09:30. */
const at = (day, hm = '09:30') => Date.parse(`${day}T${hm}:00Z`);
const T0 = at('2026-12-14');
const DAY = 86_400_000;

// ───────────────────────────── report ─────────────────────────────

const report = {
  generatedAt: new Date().toISOString(),
  build: BUILD,
  baseline: BASELINE,
  environment: `Chromium emulation (Playwright, headless Chromium on Linux), ${VIEWPORTS[DEVICE].label} ${VIEWPORTS[DEVICE].width}×${VIEWPORTS[DEVICE].height}: NOT a physical device and NOT Safari/WebKit.`,
  device: DEVICE,
  actions: [],
  checks: [],
  scenarios: [],
  summary: null,
};
let failures = 0;
let gaps = 0;
/** A check that must hold. `fixedIn` marks a 1.5.0 problem: on the baseline build a miss is a gap. */
function check(cond, what, detail, { fixedIn = null } = {}) {
  const d = detail === undefined ? '' : typeof detail === 'string' ? detail : JSON.stringify(detail);
  if (cond) {
    report.checks.push({ result: 'pass', what, detail: d });
    console.log(`  ✓ ${what}${d ? `: ${d}` : ''}`);
    return true;
  }
  if (fixedIn && BASELINE) {
    gaps++;
    report.checks.push({ result: 'gap', what, detail: d, fixedIn });
    console.log(`  ◌ GAP (${fixedIn}) ${what}${d ? `: ${d}` : ''}`);
    return false;
  }
  failures++;
  report.checks.push({ result: 'fail', what, detail: d });
  console.log(`  ✗ ${what}${d ? `: ${d}` : ''}`);
  return false;
}
function writeReport() {
  report.summary = { pass: report.checks.filter((c) => c.result === 'pass').length, gap: gaps, fail: failures };
  fs.writeFileSync(path.join(OUT, 'workout-audit.json'), JSON.stringify(report, null, 2));
}

// ───────────────────────────── page helpers ─────────────────────────────

let server;
let browser;
const btn = (page, name) => page.getByRole('button', { name, exact: true });
/** Visible and on the active screen: inactive screens stay rendered but are marked inert. */
const vis = (loc) => loc.filter({ visible: true }).and(loc.page().locator(':not([inert] *)')).first();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const appReady = (page, timeout = 45_000) => page.waitForFunction(() => typeof window.__forgePersist === 'function', null, { timeout });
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
async function open(page, route = '') {
  await go(page, server, route);
  await appReady(page);
}
const bodyText = (page) => page.evaluate(() => document.body.innerText);
/** Waits for running CSS animations (sheets sliding in) to end. */
const animationsDone = (page) => page.waitForFunction(() => !document.getAnimations().some((a) => a.playState === 'running'), null, { timeout: 5000 }).catch(() => {});
const shows = (loc, ms = 3000) =>
  loc.waitFor({ state: 'visible', timeout: ms }).then(
    () => true,
    () => false,
  );
/** The open sheet (a Modal) whose header is `title`. */
const sheetOf = (page, title) =>
  page
    .locator('[aria-modal="true"]')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    .last();
/** An exercise card on the workout screen. */
const card = (page, name) =>
  page
    .locator('div')
    .filter({ has: btn(page, `${name}. How to do it and details`) })
    .filter({ has: btn(page, `Add a set to ${name}`) })
    .last();
async function exerciseNames(page) {
  await vis(page.getByRole('button', { name: /^Add a set to / })).waitFor({ timeout: 20_000 });
  const labels = await page.getByRole('button', { name: /^Add a set to / }).evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label')));
  return labels.map((l) => l.replace(/^Add a set to /, ''));
}
/** A set row's inputs and state (label "Set 1", "Warm-up 2"). */
async function rowState(c, label) {
  const v = async (l) => {
    const loc = c.getByLabel(l, { exact: true });
    if (!(await loc.count())) return null;
    const value = await loc.first().inputValue();
    return value || `(${await loc.first().getAttribute('placeholder')})`;
  };
  return {
    kg: await v(`${label} weight in kg`),
    reps: await v(`${label} reps`),
    rir: await v(`${label} reps in reserve`),
    done: (await c.getByRole('checkbox', { name: `${label} done. Tap to undo`, exact: true }).count()) === 1,
  };
}
async function countRows(c, re) {
  return c.getByRole('checkbox', { name: re }).count();
}
/** The rest timer's main button label: "Rest  2:12. Next: … Pause timer". */
async function timerLabel(page) {
  const loc = page.getByRole('button', { name: /^Rest .*(Pause|Resume|Restart) timer$/ });
  return (await loc.count()) ? loc.first().getAttribute('aria-label') : null;
}
const timerSeconds = (label) => {
  const m = /(\d+):(\d{2})/.exec(label || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

// ───────────────────────────── action recorder ─────────────────────────────

/**
 * One measured user action: the taps a person makes (each press of a control, focusing a field),
 * the scrolls they would need first (the control is off screen or under the dock or keyboard),
 * the characters typed, the scripted time and the slowest interaction the browser measured.
 */
class Recorder {
  constructor(page) {
    this.page = page;
    this.cur = null;
  }
  async begin(key, label) {
    await this.page.evaluate(() => (window.__ev = [])).catch(() => {});
    this.cur = { key, label, taps: 0, scrolls: 0, typed: 0, steps: [], t0: Date.now() };
  }
  /**
   * Where a person would have to scroll before pressing `loc` (outside the viewport, or covered by
   * the dock or the keyboard): 'sheet' inside an open sheet, 'page' on the screen, or null.
   */
  async needsScroll(loc) {
    await animationsDone(this.page);
    return loc.evaluate((el) => {
      const where = el.closest('[aria-modal="true"]') ? 'sheet' : 'page';
      const r = el.getBoundingClientRect();
      const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      if (r.bottom <= 0 || r.top >= vh || r.height < 1) return where;
      const x = Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2));
      const y = Math.min(vh - 1, Math.max(0, r.top + Math.min(r.height / 2, 20)));
      const top = document.elementFromPoint(x, y);
      return top && (el === top || el.contains(top) || top.contains(el)) ? null : where;
    });
  }
  async tap(loc, step) {
    const l = vis(loc);
    await l.waitFor({ timeout: 20_000 });
    const scroll = await this.needsScroll(l);
    if (scroll) {
      this.cur.scrolls++;
      this.cur.steps.push(`scroll (${scroll})`);
    }
    this.cur.taps++;
    this.cur.steps.push(step);
    await l.click();
  }
  /** Types into a field: a tap to focus it first unless it already has the focus. */
  async type(loc, text, step) {
    const l = vis(loc);
    await l.waitFor({ timeout: 20_000 });
    const focused = await l.evaluate((el) => el === document.activeElement);
    if (!focused) await this.tap(l, `focus ${step}`);
    else this.cur.steps.push(`(already focused) ${step}`);
    await this.page.keyboard.type(text, { delay: 15 });
    this.cur.typed += text.length;
    this.cur.steps.push(`type "${text}"`);
  }
  async end(extra = {}) {
    const c = this.cur;
    c.ms = Date.now() - c.t0;
    const ev = await this.page.evaluate(() => window.__ev || []).catch(() => []);
    c.longestInteractionMs = ev.length ? Math.max(...ev.map((e) => e.d)) : null;
    delete c.t0;
    Object.assign(c, extra);
    report.actions.push(c);
    console.log(
      `  ▸ ${c.label}: ${c.taps} tap${c.taps === 1 ? '' : 's'}${c.scrolls ? ` + ${c.scrolls} scroll` : ''}${c.typed ? ` + ${c.typed} chars` : ''}, ${c.ms} ms (longest interaction ${c.longestInteractionMs ?? '<16'} ms) [${c.steps.join(' → ')}]`,
    );
    this.cur = null;
    return c;
  }
}

/** Event Timing (input → next paint) for every tap and key press over 16 ms, collected per action. */
const EVENT_TIMING = () => {
  window.__ev = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (e.interactionId) (window.__ev = window.__ev || []).push({ n: e.name, d: e.duration });
    }).observe({ type: 'event', durationThreshold: 16, buffered: true });
  } catch {
    /* no Event Timing */
  }
};

// ───────────────────────────── seed additions ─────────────────────────────

let seq = 0;
const uuid = () => `0000a0d1-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}`;
function put(b, table, r, ts = T0 - 40 * DAY) {
  (b.tables[table] = b.tables[table] || []).push({ created_at: ts, updated_at: ts, deleted_at: null, ...r });
  return r.id;
}
/** A saved workout: [{ id, sets, warmups, repMin, repMax, rir, rest }]. */
function addTemplate(b, name, exercises) {
  const tid = put(b, 'workout_templates', { id: uuid(), folder_id: null, name, notes: null, warmup_notes: null, position: 0 });
  exercises.forEach((e, i) => {
    const te = put(b, 'template_exercises', {
      id: uuid(),
      template_id: tid,
      exercise_id: e.id,
      position: i,
      superset_group: null,
      rep_min: e.repMin,
      rep_max: e.repMax,
      target_rir: e.rir,
      rest_sec: e.rest ?? 120,
      progression: 'double',
      alternatives_json: '[]',
    });
    let k = 0;
    for (let w = 0; w < (e.warmups ?? 0); w++) put(b, 'template_sets', { id: uuid(), template_exercise_id: te, position: k++, set_type: 'warmup', target_reps: 8 });
    // Working sets carry the rep range only (no fixed target), so they default to last time's numbers.
    for (let s = 0; s < e.sets; s++) put(b, 'template_sets', { id: uuid(), template_exercise_id: te, position: k++, set_type: 'normal', target_reps: e.targetReps ?? null });
  });
  return tid;
}
function addGym(b, name, { active = false } = {}) {
  const id = put(b, 'gyms', { id: uuid(), name, notes: null, is_default: active ? 1 : 0, unavailable_json: null });
  if (active) b.tables.preferences[0].active_gym_id = id;
  return id;
}
/** A finished workout: exercises [{ id, name, load, repMin, repMax, rir, equipmentId, sets: [[kg, reps, rir, type]] }]. */
function addSession(b, { date, hm = '18:00', name, templateId = null, gymId = null, exercises }) {
  const started = at(date, hm);
  const sid = uuid();
  let t = started + 5 * 60_000;
  const later = [];
  exercises.forEach((e, i) => {
    const lid = uuid();
    later.push([
      'exercise_logs',
      {
        id: lid,
        session_id: sid,
        exercise_id: e.id,
        exercise_name: e.name,
        position: i,
        superset_group: null,
        load_type: e.load ?? 'total',
        metric: 'weight_reps',
        gym_id: gymId,
        equipment_id: e.equipmentId ?? null,
        settings_json: '{}',
        rest_sec: 120,
        rep_min: e.repMin ?? null,
        rep_max: e.repMax ?? null,
        target_rir: e.rir ?? null,
        performed_at: t,
      },
    ]);
    e.sets.forEach(([kg, reps, rir, type = 'normal'], k) => {
      t += 150_000;
      later.push([
        'sets',
        {
          id: uuid(),
          exercise_log_id: lid,
          session_id: sid,
          exercise_id: e.id,
          position: k,
          set_type: type,
          weight_kg: kg,
          reps,
          rir: rir ?? null,
          side: 'both',
          completed: 1,
          completed_at: t,
          rest_sec: 120,
          target_reps: null,
          performed_at: t,
        },
      ]);
    });
  });
  const ended = t + 5 * 60_000;
  put(
    b,
    'workout_sessions',
    {
      id: sid,
      name,
      template_id: templateId,
      scheduled_id: null,
      program_id: null,
      gym_id: gymId,
      started_at: started,
      ended_at: ended,
      duration_sec: Math.round((ended - started) / 1000),
      date,
      bodyweight_kg: null,
      source: 'app',
      rating: null,
      notes: null,
    },
    ended,
  );
  for (const [table, r] of later) put(b, table, r, ended);
  return sid;
}

/** The Push saved workout, from lifts the demo profile has months of history for. */
const PUSH = [
  { id: 'bench-press-barbell', sets: 3, repMin: 6, repMax: 8, rir: 2, rest: 150 },
  { id: 'incline-press-dumbbell', sets: 3, repMin: 8, repMax: 10, rir: 2, rest: 120 },
  { id: 'shoulder-press-dumbbell', sets: 3, repMin: 8, repMax: 12, rir: 1, rest: 120 },
  { id: 'lateral-raise-dumbbell', sets: 3, repMin: 12, repMax: 15, rir: 1, rest: 60 },
  { id: 'triceps-pushdown-rope', sets: 3, repMin: 10, repMax: 12, rir: 1, rest: 60 },
];

// ───────────────────────────── context ─────────────────────────────

async function openContext() {
  const vp = VIEWPORTS[DEVICE];
  const ctx = await newContext(browser, DEVICE, { dpr: 1 });
  ctx.setDefaultTimeout(20_000);
  await ctx.clock.install({ time: T0 });
  await ctx.addInitScript(EVENT_TIMING);
  const page = await newPage(ctx);
  return { ctx, page, vp };
}
/** The page in use, for a screenshot when a part stops. */
let lastPage = null;
async function newPage(ctx) {
  const page = await ctx.newPage();
  lastPage = page;
  page.on('pageerror', (e) => report.pageErrors.push(String(e.message || e).slice(0, 200)));
  const safe = VIEWPORTS[DEVICE].safe;
  if (safe.top || safe.bottom) {
    try {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: safe.top, bottom: safe.bottom, left: 0, right: 0 } });
    } catch {
      /* older Chromium */
    }
  }
  return page;
}
report.pageErrors = [];
async function shot(page, name, { curate = false } = {}) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) }).catch(() => {});
  if (curate && SHOTS) await page.screenshot({ path: path.join(SHOTS, `${BASELINE ? 'before' : 'after'}-${name}.jpg`), type: 'jpeg', quality: 80 }).catch(() => {});
}

// ───────────────────────────── Part A: the Push workout ─────────────────────────────

async function partA() {
  console.log(`\nPart A — Push workout (${report.environment})`);
  let { ctx, page } = await openContext();
  let pushId;
  await seed(page, server, { now: T0, extend: (b) => (pushId = addTemplate(b, 'Push', PUSH)) });
  const rec = new Recorder(page);

  await open(page, `templates/${pushId}`);
  await vis(btn(page, 'Start workout')).click();
  await page.waitForURL(/\/workout$/, { timeout: 20_000 });
  const names = await exerciseNames(page);
  const [bench, incline, ohp, lateral, pushdown] = names;
  check(names.length === 5, 'Push starts with its five exercises', names.join(', '));
  await shot(page, 'a01-start', { curate: true });

  // ── Previous performance, shown before anything is logged ──
  let c = card(page, bench);
  const prevBtn = c.getByRole('button', { name: /^Last time / }).first();
  const prevLabel = (await prevBtn.count()) ? await prevBtn.getAttribute('aria-label') : null;
  check(!!prevLabel && /^Last time \d/.test(prevLabel), 'Previous performance: Set 1 shows last time’s set', prevLabel);
  const s1 = await rowState(c, 'Set 1');
  const lastSet1 = /^Last time ([\d.]+)(?: kg)? × (\d+)/.exec(prevLabel || '');
  check(!!lastSet1 && s1.kg === `(${lastSet1[1]})` && s1.reps === `(${lastSet1[2]})`, 'Until a suggestion is accepted, Set 1 defaults to last time (placeholders, nothing typed)', JSON.stringify(s1));
  const dockLine = await page
    .getByRole('button', { name: /^Current: / })
    .first()
    .getAttribute('aria-label')
    .catch(() => null);
  const dockText = await page
    .getByRole('button', { name: /^Current: / })
    .first()
    .innerText()
    .catch(() => '');
  check(/last /.test(dockText), 'The dock’s current-set line shows last time’s numbers', `${dockLine} | ${dockText.replace(/\s+/g, ' ')}`);

  // ── Warm-up sets: one tap adds a ramp to the working weight ──
  await rec.begin('warmups', 'Add warm-up sets');
  await rec.tap(c.getByRole('button', { name: 'Add warm-up sets', exact: true }), 'flame (add warm-ups)');
  await vis(c.getByRole('checkbox', { name: 'Complete Warm-up 1', exact: true })).waitFor();
  const warmCount = await countRows(c, /^Complete Warm-up \d+$/);
  await rec.end({ result: `${warmCount} warm-up sets` });
  check(warmCount >= 2, 'Warm-ups: a ramp of warm-up sets is added before the working sets', `${warmCount} warm-up sets`);
  const w1 = await rowState(c, 'Warm-up 1');

  // ── Log a warm-up from the dock (shown numbers), then skip its rest ──
  await rec.begin('log', 'Log a set (dock ✓, numbers as shown)');
  await rec.tap(btn(page, 'Complete warm-up 1'), 'dock ✓');
  await vis(c.getByRole('checkbox', { name: 'Warm-up 1 done. Tap to undo', exact: true })).waitFor();
  await rec.end();
  const w1done = await rowState(c, 'Warm-up 1');
  check(w1done.done && w1done.kg === w1.kg.replace(/[()]/g, ''), 'Ticking records exactly the numbers shown', `${w1.kg} → ${w1done.kg} kg × ${w1done.reps}`);

  await rec.begin('rest-auto', 'Start rest (automatic after a tick)');
  const timerShown = await shows(vis(btn(page, 'Skip rest')), 3000);
  await rec.end({ result: timerShown ? 'timer running' : 'no timer' });
  check(timerShown, 'The rest timer starts by itself when a set is ticked');

  await rec.begin('rest-skip', 'Skip rest');
  await rec.tap(btn(page, 'Skip rest'), 'Skip');
  await vis(btn(page, 'Skip rest')).waitFor({ state: 'hidden' });
  await rec.end();

  // Remaining warm-ups: dock ✓ and skip.
  for (let i = 2; i <= warmCount; i++) {
    await vis(btn(page, `Complete warm-up ${i}`)).click();
    await vis(c.getByRole('checkbox', { name: `Warm-up ${i} done. Tap to undo`, exact: true })).waitFor();
    if (await shows(vis(btn(page, 'Skip rest')), 1500)) await vis(btn(page, 'Skip rest')).click();
  }

  // ── Accept the suggestion in place (nothing changes before) ──
  const use = c.getByRole('button', { name: new RegExp(`^Use suggestion for ${esc(bench)}: `) });
  const useLabel = (await use.count()) ? await use.first().getAttribute('aria-label') : null;
  check(!!useLabel, 'The bench card offers a progression suggestion with “Use”', useLabel);
  const sug = /: (?:Try|Hold) ([\d.]+) kg × (\d+)$/.exec(useLabel || '');
  await rec.begin('suggestion', 'Accept the suggestion (in place)');
  await rec.tap(use, 'Use');
  await vis(page.getByText(/^Using: /)).waitFor();
  await rec.end({ result: useLabel });
  const afterUse = await rowState(c, 'Set 1');
  check(!!sug && afterUse.kg === `(${sug[1]})` && afterUse.reps === `(${sug[2]})`, '“Use” makes the suggestion the set’s shown numbers (still only placeholders until ticked)', JSON.stringify(afterUse));
  await shot(page, 'a02-suggestion-used');

  // ── Log Set 1 at the suggestion, then RIR from the timer ──
  await rec.begin('log', 'Log a set (dock ✓, numbers as shown)');
  await rec.tap(btn(page, 'Complete set 1'), 'dock ✓');
  await vis(c.getByRole('checkbox', { name: 'Set 1 done. Tap to undo', exact: true })).waitFor();
  await rec.end();
  // Is the next set visible above the dock once the rest timer is showing?
  await page.waitForTimeout(500);
  const set2Visible = await vis(c.getByRole('checkbox', { name: 'Complete Set 2', exact: true }))
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      const dock = [...document.querySelectorAll('[aria-label="Skip rest"]')].pop();
      let top = window.innerHeight;
      for (let p = dock; p; p = p.parentElement) {
        const pr = p.getBoundingClientRect();
        if (pr.width >= window.innerWidth - 2) {
          top = pr.top;
          break;
        }
      }
      return { rowTop: Math.round(r.top), rowBottom: Math.round(r.bottom), dockTop: Math.round(top), visible: r.top >= 0 && r.bottom <= top };
    })
    .catch(() => null);
  check(!!set2Visible && set2Visible.visible, 'After a tick, the next set stays in view above the rest timer and dock', set2Visible, { fixedIn: '1.5.1' });
  await shot(page, 'a03-resting', { curate: true });
  const timerText =
    (await page
      .getByText(/^Next: /)
      .first()
      .innerText()
      .catch(() => '')) || '';
  check(/last /.test(timerText) || /last /.test(await bodyText(page).then((t) => (t.match(/Next: [^\n]+/) || [''])[0])), 'While resting, last time’s numbers for the next set are shown with “Next”', timerText, {
    fixedIn: '1.5.1',
  });

  await rec.begin('rir-chip', 'Enter RIR (one tap in the rest timer)');
  await rec.tap(btn(page, 'Last set: 2 reps in reserve'), 'RIR 2');
  await page.waitForTimeout(150);
  await rec.end();
  const set1Rir = await rowState(c, 'Set 1');
  check(set1Rir.rir === '2', 'RIR from the timer is recorded on the set just logged', set1Rir.rir);

  await rec.begin('rest-add', 'Add 30 s to the rest');
  const before30 = timerSeconds(await timerLabel(page));
  await rec.tap(btn(page, 'Add 30 seconds'), '+30');
  await page.waitForTimeout(150);
  const after30 = timerSeconds(await timerLabel(page));
  await rec.end({ result: `${before30} s → ${after30} s` });
  check(after30 != null && before30 != null && after30 - before30 >= 28, '+30 adds thirty seconds', `${before30} → ${after30}`);

  // ── Adjust weight and reps in the dock, log Set 2 ──
  await vis(btn(page, 'Skip rest')).click();
  const dockVal = async () => (await page.getByRole('button', { name: /^Complete set \d$/ }).count()) && (await rowState(c, 'Set 2'));
  const d0 = await dockVal();
  await rec.begin('weight', 'Adjust weight (one step, dock +)');
  await rec.tap(page.getByRole('button', { name: /^Increase weight, step / }), 'weight +');
  await page.waitForTimeout(100);
  await rec.end();
  await rec.begin('reps', 'Adjust reps (one rep, dock −)');
  await rec.tap(btn(page, 'Decrease reps'), 'reps −');
  await page.waitForTimeout(100);
  await rec.end();
  await vis(btn(page, 'Complete set 2')).click();
  await vis(c.getByRole('checkbox', { name: 'Set 2 done. Tap to undo', exact: true })).waitFor();
  const d1 = await rowState(c, 'Set 2');
  const kg0 = Number(String(d0.kg).replace(/[()]/g, ''));
  const reps0 = Number(String(d0.reps).replace(/[()]/g, ''));
  check(Number(d1.kg) === kg0 + 2.5 && Number(d1.reps) === reps0 - 1, 'Dock +/−: Set 2 logged one step heavier and one rep fewer', `${d0.kg}×${d0.reps} → ${d1.kg}×${d1.reps}`);

  // ── RIR typed in the RIR column ──
  await rec.begin('rir-typed', 'Enter RIR (typed in the RIR column)');
  const rirField = c.getByLabel('Set 2 reps in reserve', { exact: true });
  await rec.type(rirField, '1', 'RIR');
  // 1.5.0: any scroll of the list (even the browser's own) took the focus out of the field being typed in.
  const rirFocused = await vis(rirField)
    .evaluate((el) => el === document.activeElement)
    .catch(() => null);
  await page.keyboard.press('Enter');
  await rec.end();
  const rirNow = (await rowState(c, 'Set 2')).rir;
  check(rirNow === '1', 'Typed RIR is kept on the set', `RIR ${rirNow || 'empty'}; still focused after typing: ${rirFocused}`, { fixedIn: '1.5.1' });
  if (await shows(vis(btn(page, 'Skip rest')), 500)) await vis(btn(page, 'Skip rest')).click();

  // ── Set 3: type the numbers into the row, then tick the row ──
  await rec.begin('typed-set', 'Log a set with typed weight and reps');
  await rec.type(c.getByLabel('Set 3 weight in kg', { exact: true }), '80', 'kg');
  await rec.type(c.getByLabel('Set 3 reps', { exact: true }), '6', 'reps');
  await rec.tap(c.getByRole('checkbox', { name: 'Complete Set 3', exact: true }), 'row ✓');
  await vis(c.getByRole('checkbox', { name: 'Set 3 done. Tap to undo', exact: true })).waitFor();
  await rec.end();

  // ── An exercise note on the bench ──
  const NOTE = 'Pause on the chest';
  await rec.begin('note', 'Write an exercise note');
  const noteBtn = c.getByRole('button', { name: `Add a note to ${bench}`, exact: true });
  let noteField;
  const noteSheet = (await noteBtn.count()) > 0; // 1.5.1: a Note button on the card and its own sheet
  if (noteSheet) {
    await rec.tap(noteBtn, 'Note');
    noteField = page.getByLabel(`Note for ${bench}`, { exact: true });
    await rec.type(noteField, NOTE, 'note');
  } else {
    await rec.tap(btn(page, `${bench} options`), '… (options)');
    noteField = page.getByLabel('Notes for this exercise', { exact: true });
    await rec.type(noteField, NOTE, 'Notes field');
  }
  const noteTyped = await vis(noteField)
    .inputValue()
    .catch(() => null);
  if (noteSheet) await rec.tap(sheetOf(page, 'Exercise note').getByRole('button', { name: 'Done', exact: true }), 'Done');
  else await rec.tap(btn(page, 'Apply'), 'Apply');
  const noteShown = await shows(vis(c.getByText(NOTE)), 5000);
  await rec.end();
  check(noteTyped === NOTE, 'Every letter of the note reaches the note field (focus is not lost while typing)', `"${noteTyped}"`);
  check(noteShown, 'The note shows on the bench card', NOTE);
  if (await shows(vis(btn(page, 'Skip rest')), 500)) await vis(btn(page, 'Skip rest')).click();

  // ── Add a set and remove it; delete one set from its options ──
  c = card(page, incline);
  const n0 = await countRows(c, /^Complete Set \d+$/);
  await rec.begin('add-set', 'Add a set');
  await rec.tap(btn(page, `Add a set to ${incline}`), 'Add set');
  await vis(c.getByRole('checkbox', { name: `Complete Set ${n0 + 1}`, exact: true })).waitFor();
  await rec.end();
  await rec.begin('remove-set', 'Remove a set (the last unticked one)');
  await rec.tap(btn(page, `Remove the last unticked set of ${incline}`), 'remove (−)');
  await c.getByRole('checkbox', { name: `Complete Set ${n0 + 1}`, exact: true }).waitFor({ state: 'detached' });
  await rec.end();
  check((await countRows(c, /^Complete Set \d+$/)) === n0, 'Add then remove a set: back to the planned sets', `${n0} → ${n0 + 1} → ${n0}`);
  await rec.begin('delete-set', 'Delete a particular set (from its set options)');
  await rec.tap(c.getByRole('button', { name: /^Set 2(, current set)?\. Set type, effort and options$/ }), 'set number');
  await rec.tap(sheetOf(page, 'Set options').getByRole('button', { name: 'Delete set', exact: true }), 'Delete set');
  await c.getByRole('checkbox', { name: `Complete Set ${n0}`, exact: true }).waitFor({ state: 'detached' });
  await rec.end();
  await vis(btn(page, `Add a set to ${incline}`)).click();
  check((await countRows(c, /^Complete Set \d+$/)) === n0, 'A particular set deleted and one added back');

  // ── A machine setting on the rope pushdown (cable height) ──
  c = card(page, pushdown);
  await rec.begin('setup', 'Set a machine setting (cable height)');
  await rec.tap(c.getByRole('button', { name: /^(Add machine setup|Setup: )/ }), 'Setup');
  const setup = sheetOf(page, 'Setup');
  await setup.waitFor();
  let cable = setup.getByLabel('Cable height', { exact: true });
  if (!(await cable.count())) {
    await rec.tap(setup.getByRole('button', { name: '+ Cable height', exact: true }), '+ Cable height');
    cable = setup.getByLabel('Cable height', { exact: true });
  }
  await rec.type(cable, '5', 'Cable height');
  const doneSetup = setup.getByRole('button', { name: 'Done', exact: true });
  await rec.tap((await doneSetup.count()) ? doneSetup : setup.getByRole('button', { name: 'Save setup', exact: true }), 'Save / Done');
  await vis(c.getByRole('button', { name: /^Setup: Cable 5\. Edit$/ })).waitFor();
  await rec.end();
  check(true, 'The pushdown card shows its setup: Cable 5');
  // The Setup sheet as it opens on a cable exercise (for the screenshots; not timed).
  await vis(c.getByRole('button', { name: /^Setup: / })).click();
  await sheetOf(page, 'Setup').waitFor();
  await page.waitForTimeout(500);
  await shot(page, 'a03b-setup', { curate: true });
  await sheetOf(page, 'Setup').getByRole('button', { name: 'Close', exact: true }).click();
  await sheetOf(page, 'Setup').waitFor({ state: 'detached' });

  // ── Temporary substitution: incline press, only today ──
  await rec.begin('swap-today', 'Swap an exercise for today');
  await rec.tap(btn(page, `Swap ${incline} for another exercise`), 'swap');
  await page.waitForURL(/\/exercises\/pick/);
  const alts = await pickerSuggestions(page);
  const sub = alts.find((a) => !names.includes(a.name)) ?? alts[0];
  await rec.tap(page.getByRole('checkbox', { name: sub.label, exact: true }), sub.name);
  const sh = sheetOf(page, `Swap to ${sub.name}`);
  if (await shows(sh, 3000)) await rec.tap(sh.getByRole('button', { name: `Swap to ${sub.name} only today`, exact: true }), 'Only today');
  await page.waitForURL(/\/workout$/);
  await vis(page.getByText(`In place of ${incline}`)).waitFor();
  await rec.end({ result: `${incline} → ${sub.name}` });
  const subName = sub.name;
  check((await exerciseNames(page))[1] === subName, 'Only today: the substitute takes the incline press’s place', subName);
  const subCard = card(page, subName);
  const subUse = subCard.getByRole('button', { name: /^Use suggestion for / });
  const subSug = (await subUse.count()) ? await subUse.first().getAttribute('aria-label') : null;
  report.substitute = { name: subName, suggestion: subSug };
  // Log two sets of the substitute (first time on it: no previous numbers, so they are typed).
  for (const k of [1, 2]) {
    await vis(subCard.getByLabel(`Set ${k} weight in kg`, { exact: true })).fill('60');
    await vis(subCard.getByLabel(`Set ${k} reps`, { exact: true })).fill('8');
    await vis(subCard.getByRole('checkbox', { name: `Complete Set ${k}`, exact: true })).click();
    await vis(subCard.getByRole('checkbox', { name: `Set ${k} done. Tap to undo`, exact: true })).waitFor();
    if ((await shows(vis(btn(page, 'Skip rest')), 1000)) && k < 2) await vis(btn(page, 'Skip rest')).click();
  }

  // ── Mid-workout reload: rest timer running, a note being typed (sheet still open) ──
  c = card(page, ohp);
  const OHP_NOTE = 'Seat upright, slow down';
  const noteOhp = c.getByRole('button', { name: `Add a note to ${ohp}`, exact: true });
  if (await noteOhp.count()) {
    await noteOhp.click();
    await page.getByLabel(`Note for ${ohp}`, { exact: true }).pressSequentially(OHP_NOTE, { delay: 10 });
  } else {
    await vis(btn(page, `${ohp} options`)).click();
    await vis(page.getByLabel('Notes for this exercise', { exact: true })).pressSequentially(OHP_NOTE, { delay: 10 });
  }
  const stateBefore = await workoutState(page, names, subName);
  const tBefore = timerSeconds(await timerLabel(page));
  await shot(page, 'a04-before-reload', { curate: true });
  await page.reload({ waitUntil: 'load' });
  await appReady(page);
  await page.waitForURL(/\/workout$/);
  await exerciseNames(page);
  await page.waitForTimeout(600);
  const stateAfter = await workoutState(page, names, subName);
  const tAfter = timerSeconds(await timerLabel(page));
  check(JSON.stringify(stateAfter.sets) === JSON.stringify(stateBefore.sets), 'Reload mid-workout: every ticked set, typed value and RIR is back', `${stateAfter.ticked} ticked`);
  check(stateAfter.swap && stateAfter.order.join() === stateBefore.order.join(), 'Reload: the substitution is still in place', stateAfter.order.join(', '));
  check(stateAfter.benchNote, 'Reload: the bench note is back');
  check(stateAfter.setup, 'Reload: the pushdown setup (Cable 5) is back');
  check(stateAfter.ohpNote, 'Reload: a note still being typed when the page went away is back', OHP_NOTE, { fixedIn: '1.5.1' });
  check(tBefore != null && tAfter != null && tAfter <= tBefore && tBefore - tAfter < 20, 'Reload: the rest timer is still counting down from where it was', `${tBefore} s → ${tAfter} s`);
  await shot(page, 'a05-after-reload', { curate: true });

  // ── A machine setting typed, then the tab closed before saving ──
  c = card(page, pushdown);
  await vis(c.getByRole('button', { name: /^(Add machine setup|Setup: )/ })).click();
  const setup2 = sheetOf(page, 'Setup');
  await setup2.waitFor();
  let handle = setup2.getByLabel('Handle / attachment', { exact: true });
  if (!(await handle.count())) {
    await vis(setup2.getByRole('button', { name: '+ Handle / attachment', exact: true })).click();
    handle = setup2.getByLabel('Handle / attachment', { exact: true });
  }
  await vis(handle).pressSequentially('rope', { delay: 10 });
  await page.waitForTimeout(300);
  await page.close();
  page = await newPage(ctx);
  rec.page = page;
  await open(page, '');
  const resume = vis(page.getByRole('button', { name: /^Resume Push/ }));
  check(await shows(resume, 15_000), 'Closed tab: Home offers “Resume Push”');
  await resume.click();
  await page.waitForURL(/\/workout$/);
  await exerciseNames(page);
  await page.waitForTimeout(600);
  const stateClosed = await workoutState(page, names, subName);
  check(JSON.stringify(stateClosed.sets) === JSON.stringify(stateBefore.sets), 'Closed tab: every set is back', `${stateClosed.ticked} ticked`);
  const handleBack = await vis(card(page, pushdown).getByRole('button', { name: /^Setup: / }))
    .getAttribute('aria-label')
    .catch(() => null);
  check(/rope/i.test(handleBack || ''), 'Closed tab: a machine setting typed but not yet saved is back', handleBack, { fixedIn: '1.5.1' });

  // ── Permanent substitution: lateral raise, also in the saved workout ──
  await rec.begin('swap-saved', 'Swap an exercise permanently (also in the saved workout)');
  await rec.tap(btn(page, `Swap ${lateral} for another exercise`), 'swap');
  await page.waitForURL(/\/exercises\/pick/);
  const alts2 = await pickerSuggestions(page);
  const perm = alts2.find((a) => !names.includes(a.name) && a.name !== subName) ?? alts2[0];
  await rec.tap(page.getByRole('checkbox', { name: perm.label, exact: true }), perm.name);
  const sh2 = sheetOf(page, `Swap to ${perm.name}`);
  await sh2.waitFor();
  await rec.tap(sh2.getByRole('button', { name: `Swap to ${perm.name} today and in the saved workout Push`, exact: true }), 'Also change Push');
  await page.waitForURL(/\/workout$/);
  await vis(page.getByText(`In place of ${lateral}`)).waitFor();
  await rec.end({ result: `${lateral} → ${perm.name}` });

  // ── Log the rest: every unticked set of every card (typed where there is no previous number) ──
  await logRemaining(page);

  // ── Finish ──
  const ticked = (await workoutState(page, names, subName)).ticked;
  await rec.begin('finish', 'Finish the workout (to saved and closed)');
  await rec.tap(btn(page, 'Finish'), 'Finish');
  await rec.tap(page.getByRole('button', { name: /^(Finish workout|Finish without them)$/ }), 'Finish workout');
  await page.waitForURL(/\/workout\/summary/, { timeout: 20_000 });
  await vis(page.getByText('Workout complete')).waitFor();
  const summary = await bodyText(page);
  await shot(page, 'a06-summary');
  await rec.tap(btn(page, 'Finish and save'), 'Finish and save');
  await page.waitForURL((u) => !/\/workout/.test(u.pathname), { timeout: 20_000 });
  await rec.end();
  check(/Workout complete/.test(summary), 'Finish: the summary shows, then the workout is saved', `${ticked} sets ticked`);

  // ── The substitute’s sets stay with the substitute; the saved workout changed only where asked ──
  const hist = await exerciseHistoryText(page, 'incline-press-dumbbell');
  check(!/Mon, Dec 14|Dec 14/.test(hist.split('\n').slice(0, 3).join(' ')), 'The incline press’s history has no entry for today (the substitute’s sets aren’t mixed in)', hist.split('\n').slice(0, 2).join(' | '));
  const tplNames = await templateExercises(page, pushId);
  check(
    tplNames.includes(perm.name) && !tplNames.includes(lateral) && tplNames.includes(incline) && !tplNames.includes(subName),
    'Saved workout Push: the permanent swap is in, the temporary one is not',
    tplNames.join(', '),
  );

  await ctx.close();
}

/** Ticks every set left (typing 10 × 10 where a set has no number to fall back on). */
async function logRemaining(page) {
  for (const n of await exerciseNames(page)) {
    const c = card(page, n);
    for (let guard = 0; guard < 12; guard++) {
      const next = c.getByRole('checkbox', { name: /^Complete (Set|Warm-up) \d+$/ });
      if (!(await next.count())) break;
      const label = (await next.first().getAttribute('aria-label')).replace(/^Complete /, '');
      const st = await rowState(c, label);
      if (st.kg === '(—)' || st.kg === '') await vis(c.getByLabel(`${label} weight in kg`, { exact: true })).fill('10');
      if (st.reps === '(—)' || st.reps === '') await vis(c.getByLabel(`${label} reps`, { exact: true })).fill('10');
      await vis(next).click();
      await vis(c.getByRole('checkbox', { name: `${label} done. Tap to undo`, exact: true })).waitFor();
      if (await shows(vis(btn(page, 'Skip rest')), 500)) await vis(btn(page, 'Skip rest')).click();
    }
  }
}

/** Ticked sets and typed values of every card, plus notes, setup and the swap. */
async function workoutState(page, names, subName) {
  const order = await exerciseNames(page);
  const sets = {};
  let ticked = 0;
  for (const n of order) {
    const c = card(page, n);
    const labels = await c.getByRole('checkbox').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    for (const l of labels) {
      const m = /^(?:Complete )?((?:Set|Warm-up) \d+)(?: done\. Tap to undo)?$/.exec(l);
      if (!m) continue;
      const st = await rowState(c, m[1]);
      sets[`${n} ${m[1]}`] = `${st.kg}×${st.reps}${st.rir ? `@${st.rir}` : ''}${st.done ? '✓' : ''}`;
      if (st.done) ticked++;
    }
  }
  const text = await bodyText(page);
  const setupLabel = await card(page, names[4])
    .getByRole('button', { name: /^Setup: / })
    .first()
    .getAttribute('aria-label')
    .catch(() => null);
  return {
    order,
    sets,
    ticked,
    swap: order.includes(subName),
    benchNote: text.includes('Pause on the chest'),
    ohpNote: text.includes('Seat upright, slow down'),
    setup: /Cable 5/.test(setupLabel || ''),
  };
}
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
async function templateExercises(page, id) {
  await open(page, `templates/${id}`);
  const rows = page.getByRole('button', { name: /^\d+\. .+\. \d+ working sets?\./ });
  await vis(rows).waitFor({ timeout: 20_000 });
  const labels = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  return labels.map((l) => /^\d+\. (.+?)\. \d+ working sets?\./.exec(l)[1]);
}
/** The exercise screen's History tab, as text. */
async function exerciseHistoryText(page, id) {
  await open(page, `exercises/${id}?tab=history`);
  await page.waitForTimeout(600);
  const t = await bodyText(page);
  const i = t.indexOf('Records');
  return i >= 0 ? t.slice(i + 'Records'.length).trim() : t;
}

// ───────────────────────────── Part B: progression scenarios ─────────────────────────────

/**
 * One saved workout whose lifts each have the history of one scenario. The suggestion each card
 * shows is read from the screen ("Use suggestion for X: Try 82.5 kg × 6").
 */
const SCEN = [
  {
    key: 1,
    what: 'More reps at the same weight',
    ex: { id: 'bench-press-barbell', load: 'total', repMin: 6, repMax: 8, rir: 2 },
    history: [
      [80, 6, 2],
      [80, 7, 2],
    ],
    expect: /Try 80 kg × 8$/,
    right: 'Keep 80 kg and add a rep (7 → 8): double progression inside the 6–8 range.',
  },
  {
    key: 2,
    what: 'More weight at the same reps',
    ex: { id: 'incline-press-dumbbell', load: 'per_dumbbell', repMin: 8, repMax: 10, rir: 2 },
    history: [
      [24, 8, 2],
      [26, 8, 2],
    ],
    expect: /Try 26 kg each × 9$/,
    right: 'Stay at the new 26 kg and build reps (8 → 9) before the next jump.',
  },
  {
    key: 3,
    what: 'Top of the rep range',
    ex: { id: 'back-squat-barbell', load: 'total', repMin: 6, repMax: 8, rir: 2 },
    history: [
      [100, 7, 2],
      [100, 8, 2],
    ],
    expect: /Try 102\.5 kg × 6$/,
    right: 'All sets hit 8 at 2 RIR: one increment (2.5 kg) and back to the bottom of the range.',
  },
  {
    key: 4,
    what: 'Missed the rep range',
    ex: { id: 'shoulder-press-barbell', load: 'total', repMin: 8, repMax: 10, rir: 1 },
    history: [
      [50, 8, 1],
      [50, 6, 0],
    ],
    expect: /Try 50 kg × 8$/,
    right: 'Below the range once: keep 50 kg and aim for 8 again (no automatic drop; two misses in a row would hold and offer a smaller jump or a substitute).',
  },
  {
    key: 5,
    what: 'Another gym’s machine',
    ex: { id: 'leg-extension', load: 'stack', repMin: 12, repMax: 15, rir: 1 },
    history: [
      [45, 14, 1],
      [45, 15, 1],
    ],
    expect: /Try 45 kg × 16$/,
    right: 'At City Gym (where the history is): 15 reps on every set, but the next stack step (5 kg) is an 11% jump, so build to 17 reps first. At Riverside Gym the stack is another machine: nothing carried over.',
  },
];

async function partB() {
  console.log('\nPart B — progression scenarios in the browser');
  const { ctx, page } = await openContext();
  let tpl;
  let cityGym;
  let riverside;
  await seed(page, server, {
    empty: true,
    now: T0,
    extend: (b) => {
      cityGym = addGym(b, 'City Gym', { active: true });
      riverside = addGym(b, 'Riverside Gym');
      tpl = addTemplate(
        b,
        'Progression check',
        SCEN.map((s) => ({ id: s.ex.id, sets: 3, repMin: s.ex.repMin, repMax: s.ex.repMax, rir: s.ex.rir, rest: 120 })),
      );
      ['2026-12-07', '2026-12-10'].forEach((date, i) =>
        addSession(b, {
          date,
          name: 'Progression check',
          templateId: tpl,
          gymId: cityGym,
          exercises: SCEN.map((s) => ({ ...s.ex, name: s.ex.id, sets: [0, 1, 2].map(() => s.history[i]) })),
        }),
      );
    },
  });
  await open(page, `templates/${tpl}`);
  await vis(btn(page, 'Start workout')).click();
  await page.waitForURL(/\/workout$/);
  const names = await exerciseNames(page);
  const suggestionOf = async (name) => {
    const c = card(page, name);
    const use = c.getByRole('button', { name: new RegExp(`^Use suggestion for ${esc(name)}: `) });
    if (await use.count()) return (await use.first().getAttribute('aria-label')).replace(/^Use suggestion for .+?: /, '');
    const t = await c.innerText();
    const m = /\n((?:Try|Hold|Deload:|Make it harder)[^\n]*)\n/.exec(t);
    return m ? m[1] : null;
  };
  const reasonOf = async (name) => {
    const t = await card(page, name).innerText();
    const m = /\n(?:Try|Hold|Deload:|Make it harder)[^\n]*\n([^\n]+)\n/.exec(t);
    return m ? m[1] : null;
  };
  for (let i = 0; i < SCEN.length; i++) {
    const s = SCEN[i];
    const got = await suggestionOf(names[i]);
    const reason = await reasonOf(names[i]);
    const ok = !!got && s.expect.test(got);
    report.scenarios.push({ scenario: s.key, what: s.what, exercise: names[i], history: s.history.map(([w, r, rir]) => `3 × ${w} kg × ${r} @${rir}`).join(' then '), suggestion: got, reason, right: s.right, ok });
    check(ok, `Scenario ${s.key} (${s.what}), ${names[i]}: ${got}`, reason);
  }
  await shot(page, 'b01-scenarios', { curate: true });

  // ── 5. Another gym: the leg extension's stack isn't the same machine ──
  await vis(page.getByRole('button', { name: /^Workout details, gym and notes/ })).click();
  const det = sheetOf(page, 'Workout details');
  await det.waitFor();
  await det.getByRole('button', { name: 'Riverside Gym', exact: true }).click();
  await det.getByRole('button', { name: 'Close', exact: true }).click();
  await page.waitForTimeout(600);
  const legExt = names[4];
  const atRiverside = await suggestionOf(legExt);
  const prevNote = await card(page, legExt).innerText();
  report.scenarios.push({
    scenario: '5b',
    what: 'Another gym’s machine (gym switched to Riverside Gym)',
    exercise: legExt,
    history: 'City Gym only',
    suggestion: atRiverside,
    reason: (/Last: [^\n]+/.exec(prevNote) || [null])[0],
    right: 'No suggestion from City Gym’s stack; last time is shown for reference and marked “at another gym”.',
    ok: atRiverside == null,
  });
  check(atRiverside == null, 'Scenario 5 (another gym’s machine): at Riverside Gym the City Gym leg extension numbers give no suggestion', atRiverside ?? 'none', { fixedIn: '1.5.1' });
  check(/at another gym/.test(prevNote), 'Scenario 5: last time is still shown for reference, marked “at another gym”', (/Last: [^\n]+/.exec(prevNote) || [''])[0]);
  await card(page, legExt).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, 'b02-other-gym', { curate: true });

  // Back to City Gym for the substitution.
  await vis(page.getByRole('button', { name: /^Workout details, gym and notes/ })).click();
  await sheetOf(page, 'Workout details').getByRole('button', { name: 'City Gym', exact: true }).click();
  await sheetOf(page, 'Workout details').getByRole('button', { name: 'Close', exact: true }).click();
  await page.waitForTimeout(400);

  // ── 6. Temporary substitution: bench → dumbbell bench for today; logged, finished ──
  const bench = names[0];
  const benchBefore = await suggestionOf(bench);
  await vis(btn(page, `Swap ${bench} for another exercise`)).click();
  await page.waitForURL(/\/exercises\/pick/);
  const search = page
    .getByRole('searchbox')
    .or(page.getByPlaceholder(/Search/))
    .first();
  await vis(search).fill('Bench Press (Dumbbell)');
  await page.waitForTimeout(800);
  await vis(page.getByRole('checkbox', { name: /^Bench Press \(Dumbbell\),/ })).click();
  const sh = sheetOf(page, 'Swap to Bench Press (Dumbbell)');
  if (await shows(sh, 3000)) await sh.getByRole('button', { name: 'Swap to Bench Press (Dumbbell) only today', exact: true }).click();
  await page.waitForURL(/\/workout$/);
  const dbName = 'Bench Press (Dumbbell)';
  const dbSug = await suggestionOf(dbName);
  const db = card(page, dbName);
  for (const k of [1, 2, 3]) {
    await vis(db.getByLabel(`Set ${k} weight in kg`, { exact: true })).fill('34');
    await vis(db.getByLabel(`Set ${k} reps`, { exact: true })).fill('12');
    await vis(db.getByRole('checkbox', { name: `Complete Set ${k}`, exact: true })).click();
    if (await shows(vis(btn(page, 'Skip rest')), 600)) await vis(btn(page, 'Skip rest')).click();
  }
  await vis(btn(page, 'Finish')).click();
  await vis(page.getByRole('button', { name: /^(Finish workout|Finish without them)$/ })).click();
  await page.waitForURL(/\/workout\/summary/);
  await vis(btn(page, 'Finish and save')).click();
  await page.waitForURL((u) => !/\/workout/.test(u.pathname));
  // Next time: the bench is back (only today), and its suggestion hasn't moved.
  await open(page, `templates/${tpl}`);
  await vis(btn(page, 'Start workout')).click();
  await page.waitForURL(/\/workout$/);
  await exerciseNames(page);
  const benchAfter = await suggestionOf(bench);
  report.scenarios.push({
    scenario: 6,
    what: 'Temporary substitution (bench → dumbbell bench, 3 × 34 kg × 12, only today)',
    exercise: bench,
    history: 'bench: 3 × 80 × 6 then 3 × 80 × 7; today dumbbell bench instead',
    suggestion: `substitute: ${dbSug ?? 'no suggestion (no history of its own)'}; bench next time: ${benchAfter}`,
    reason: null,
    right: 'The substitute has no history of its own, so no suggestion; the bench suggestion next time is unchanged by the dumbbell sets.',
    ok: benchAfter === benchBefore && dbSug == null,
  });
  check(dbSug == null, 'Scenario 6: the substitute gets no suggestion from the bench’s numbers', dbSug ?? 'none');
  check(benchAfter === benchBefore, 'Scenario 6: the bench suggestion next time is unchanged by the substitute’s sets', `${benchBefore} → ${benchAfter}`);
  const benchHist = await exerciseHistoryText(page, 'bench-press-barbell');
  check(!/Dec 14/.test(benchHist), 'Scenario 6: the bench history has no entry for the day it was swapped out', benchHist.split('\n').slice(0, 2).join(' | '));
  await ctx.close();
}

// ───────────────────────────── table ─────────────────────────────

const ORDER = [
  'log',
  'typed-set',
  'weight',
  'reps',
  'rir-chip',
  'rir-typed',
  'rest-auto',
  'rest-skip',
  'rest-add',
  'warmups',
  'suggestion',
  'add-set',
  'remove-set',
  'delete-set',
  'note',
  'setup',
  'swap-today',
  'swap-saved',
  'finish',
];
/** Median per action key (the dock tick is measured more than once). */
function byKey(actions) {
  const m = new Map();
  for (const a of actions) {
    if (!m.has(a.key)) m.set(a.key, []);
    m.get(a.key).push(a);
  }
  const out = new Map();
  for (const [k, list] of m) {
    const med = (f) => {
      const v = list
        .map(f)
        .filter((x) => x != null)
        .sort((x, y) => x - y);
      return v.length ? v[Math.floor(v.length / 2)] : null;
    };
    out.set(k, { label: list[0].label, taps: list[0].taps, scrolls: list[0].scrolls, typed: list[0].typed, ms: med((a) => a.ms), inp: med((a) => a.longestInteractionMs), steps: list[0].steps.join(' → ') });
  }
  return out;
}
function printTable(actions, other) {
  const a = byKey(actions);
  const b = other ? byKey(other.actions) : null;
  const effort = (x) => (x ? `${x.taps}${x.scrolls ? ` +${x.scrolls}↕` : ''}${x.typed ? ` +${x.typed}⌨` : ''}` : '—');
  console.log('');
  if (b) {
    // Both builds may say 1.5.0 in version.json until the bump: the --baseline run is 1.5.0.
    const was = other.baseline ? '1.5.0' : 'other';
    const now = BASELINE ? '1.5.0' : '1.5.1';
    console.log(`| Action | Taps ${was} | Taps ${now} | Time ${was} (ms) | Time ${now} (ms) | Longest interaction (ms) |`);
    console.log('|---|---|---|---|---|---|');
    for (const k of ORDER) {
      const x = b.get(k);
      const y = a.get(k);
      if (!x && !y) continue;
      console.log(`| ${(y ?? x).label} | ${effort(x)} | ${effort(y)} | ${x?.ms ?? '—'} | ${y?.ms ?? '—'} | ${x?.inp ?? '<16'} → ${y?.inp ?? '<16'} |`);
    }
  } else {
    console.log('| Action | Taps | Time (ms) | Longest interaction (ms) | Steps |');
    console.log('|---|---|---|---|---|');
    for (const k of ORDER) {
      const y = a.get(k);
      if (y) console.log(`| ${y.label} | ${effort(y)} | ${y.ms} | ${y.inp ?? '<16'} | ${y.steps} |`);
    }
  }
  console.log('\n(↕ = a scroll needed first, ⌨ = characters typed)');
}

// ───────────────────────────── main ─────────────────────────────

(async () => {
  server = await serve(DIST, { port: PORT, base: '/forge/' });
  browser = await chromium.launch();
  console.log(`Build ${BUILD ? `${BUILD.version} (${BUILD.build})` : '(no version.json)'}${BASELINE ? ' — baseline: fixes for 1.5.1 are recorded as gaps' : ''}`);
  const parts = [
    ['A', partA],
    ['B', partB],
  ];
  for (const [name, fn] of parts) {
    try {
      await fn();
    } catch (e) {
      failures++;
      report.checks.push({ result: 'fail', what: `Part ${name} stopped`, detail: String(e && e.message ? e.message : e).split('\n')[0] });
      console.log(
        `  ✗ Part ${name} stopped: ${String(e && e.stack ? e.stack : e)
          .split('\n')
          .slice(0, 8)
          .join(' | ')}`,
      );
      if (lastPage) await lastPage.screenshot({ path: path.join(OUT, `stopped-${name}.png`) }).catch(() => {});
    }
    writeReport();
  }
  await browser.close();
  await server.close();
  const other = COMPARE && fs.existsSync(COMPARE) ? JSON.parse(fs.readFileSync(COMPARE, 'utf8')) : null;
  printTable(report.actions, other);
  writeReport();
  console.log(`\n${report.summary.pass} passed, ${report.summary.gap} gaps (1.5.0 problems fixed in 1.5.1), ${report.summary.fail} failed. Report: ${path.join(OUT, 'workout-audit.json')}`);
  process.exit(failures ? 1 : 0);
})();
