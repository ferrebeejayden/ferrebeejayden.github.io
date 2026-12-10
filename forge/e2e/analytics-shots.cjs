/**
 * Phase 11 analytics, coach and game-features switch in the PWA. Chromium emulation of an
 * iPhone 13 (390×844) at device pixel ratio 2, dark and light (prefers-color-scheme, with the
 * demo's "System" theme): not Safari and not a real phone. Saves PNGs to
 * docs/screenshots/phase11/analytics-*.png.
 *
 *   node scripts/build-pwa.mjs --base /forge --out dist && node e2e/analytics-shots.cjs [dist]
 *
 * The page clock is set to Tuesday 8 December 2026, 10:00 in London. The demo history
 * (e2e/seed.cjs: 12 programme weeks plus older workouts) is restored through Settings → Data,
 * with a few changes so every new card has something to show:
 *  - the last bench sessions fall short of the rep range twice (repeated struggle);
 *  - an extra workout planned on each of the last 5 Saturdays was never done (missed weekday,
 *    misses in the adherence chart);
 *  - the dumbbell shoulder press was logged as total weight until 6 weeks ago (load-type change);
 *  - three recent Upper B sessions were at a second gym (machine weights across gyms).
 * Shots: Progress (workout length, consistency, strength chart, under-trained), the muscle map with
 * the 12-week range, the exercise Charts tab, the coach's new cards, Settings → Progression with
 * game features off and the workout summary with game features off. Every page is checked for
 * console errors and horizontal overflow.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { serve, newContext, newPage, seed, go } = require('./lib.cjs');
const { EX } = require('./seed.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIST = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'dist');
const OUT = process.env.OUT_ANALYTICS || path.join(ROOT, 'docs/screenshots/phase11');
const PORT = Number(process.env.PORT || 4651);
const NOW = Date.parse('2026-12-08T10:00:00Z');
const DAY = 86400000;
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const settle = (page, ms = 450) => page.waitForTimeout(ms);
const realErrors = (errors) => errors.filter((e) => !/favicon|Failed to load resource/.test(e));

function extend(backup) {
  const T = backup.tables;
  const row = (r) => ({ created_at: NOW, updated_at: NOW, deleted_at: null, ...r });
  const sessions = new Map(T.workout_sessions.map((s) => [s.id, s]));
  const logsOf = (exId) => T.exercise_logs.filter((l) => l.exercise_id === exId).sort((a, b) => sessions.get(b.session_id).started_at - sessions.get(a.session_id).started_at);

  // Repeated struggle: the latest and the third-latest bench sessions fall short of 6 reps.
  const bench = logsOf(EX.bench.id);
  for (const l of [bench[0], bench[2]]) for (const s of T.sets) if (s.exercise_log_id === l.id && s.set_type !== 'warmup') s.reps = 4;

  // The demo's steady climb overshoots over 100 sessions (a 250 kg dumbbell press): keep the two
  // lifts the Charts tab shows in a believable range. Their records aren't shown here.
  const gentler = (ex) => {
    const ids = new Set(logsOf(ex.id).map((l) => l.id));
    for (const s of T.sets) if (ids.has(s.exercise_log_id) && s.weight_kg != null) s.weight_kg = Math.round((ex.start + (s.weight_kg - ex.start) * 0.15) / ex.inc) * ex.inc;
  };
  gentler(EX.ohp);
  gentler(EX.pulldown);

  // Load-type change: shoulder press logged as total weight (both dumbbells) until 6 weeks ago.
  const cut = NOW - 42 * DAY;
  for (const l of logsOf(EX.ohp.id)) {
    if (sessions.get(l.session_id).started_at >= cut) continue;
    l.load_type = 'total';
    for (const s of T.sets) if (s.exercise_log_id === l.id && s.weight_kg != null) s.weight_kg *= 2;
  }

  // A second gym for three recent Upper B sessions (machine weights differ between gyms).
  const gym2 = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
  T.gyms.push(row({ id: gym2, name: 'Hotel Gym', is_default: 0 }));
  for (const l of logsOf(EX.pulldown.id).slice(1, 4)) {
    sessions.get(l.session_id).gym_id = gym2;
    for (const x of T.exercise_logs) if (x.session_id === l.session_id) x.gym_id = gym2;
  }

  // An extra Saturday workout planned in each of the last 5 weeks, never done.
  const today = dayKey(NOW);
  const tpl = backup.meta.templateIds.upperA;
  for (let w = 1; w <= 5; w++) {
    // NOW is a Tuesday: the Saturday before it is 3 days back.
    const date = dayKey(NOW - (3 + 7 * (w - 1)) * DAY);
    if (date >= today) continue;
    T.scheduled_workouts.push(row({ id: `5a7e0000-0000-4000-8000-00000000000${w}`, date, kind: 'workout', template_id: tpl, program_id: backup.meta.programId, status: 'planned', session_id: null, is_deload: 0, title: 'Upper A (extra)' }));
  }
}

/** Scrolls so the first visible element whose text is exactly `text` sits near the top. */
async function scrollToText(page, text, offset = 110) {
  const loc = (text instanceof RegExp ? page.getByText(text) : page.getByText(text, { exact: true })).first();
  await loc.waitFor({ timeout: 10000 });
  await page.evaluate(
    ({ el, offset }) => {
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      if (!p) return;
      p.scrollTop = Math.max(0, el.getBoundingClientRect().top - p.getBoundingClientRect().top + p.scrollTop - offset);
    },
    { el: await loc.elementHandle(), offset },
  );
  await settle(page, 300);
}

const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function shot(page, name, scheme) {
  await settle(page, 400);
  const file = path.join(OUT, `analytics-${name}-${scheme}.png`);
  await page.screenshot({ path: file, type: 'png' });
  check(`${scheme}: ${name}: no horizontal overflow`, (await overflowX(page)) <= 1);
}

async function run(browser, server, scheme) {
  const ctx = await newContext(browser, 'iphone13', { dpr: 2, colorScheme: scheme });
  await ctx.clock.install({ time: NOW });
  const { page, errors } = await newPage(ctx, 'iphone13');
  const meta = await seed(page, server, { now: NOW, weeks: 12, sessions: 100, extend });

  // Progress: workout length, consistency, strength chart, under-trained.
  await go(page, server, 'progress');
  await scrollToText(page, 'Workout length');
  check(`${scheme}: workout length card`, (await page.getByText('Timed workouts', { exact: true }).count()) > 0);
  await shot(page, 'progress-length', scheme);
  await scrollToText(page, 'Consistency');
  check(`${scheme}: consistency card`, (await page.getByText('Plan done', { exact: true }).count()) > 0 && (await page.getByText('Weeks trained', { exact: true }).count()) > 0);
  await shot(page, 'progress-consistency', scheme);
  await scrollToText(page, 'Strength progression');
  await page.getByText(/^Seated Shoulder Press/).first().click();
  await settle(page, 500);
  check(`${scheme}: load-type change flagged on Progress`, (await page.getByText(/Showing weight per dumbbell only/).count()) > 0);
  await shot(page, 'progress-strength', scheme);
  await scrollToText(page, 'Muscle heat map');
  check(`${scheme}: under-trained list on Progress`, (await page.getByText(/^Under-trained, last 4 weeks/).count()) > 0);
  await scrollToText(page, 'Under-trained, last 4 weeks', 200);
  await shot(page, 'progress-undertrained', scheme);

  // Muscle map: 12 weeks, direct sets.
  await go(page, server, 'progress/muscles');
  await page.getByText('12W', { exact: true }).first().click();
  await settle(page, 500);
  await shot(page, 'muscles-12w', scheme);
  await page.getByText('Direct', { exact: true }).first().click();
  await scrollToText(page, 'Under-trained');
  check(`${scheme}: muscle map marks under-trained muscles`, (await page.getByText('Under-trained', { exact: true }).count()) > 1);
  await shot(page, 'muscles-undertrained', scheme);

  // Exercise Charts tab: date range, est. wording, load-type change; machine across gyms.
  await go(page, server, `exercises/${EX.ohp.id}?tab=charts`);
  check(`${scheme}: Charts tab says Best est. 1RM`, (await page.getByText('Best est. 1RM', { exact: true }).count()) > 0);
  check(`${scheme}: Charts tab flags the load-type change`, (await page.getByText(/Logged as total weight until/).count()) > 0);
  // The tab bar near the top, the chart and its notes below it.
  await scrollToText(page, 'Charts', 40);
  await shot(page, 'exercise-charts', scheme);
  await go(page, server, `exercises/${EX.pulldown.id}?tab=charts`);
  check(`${scheme}: Charts tab warns about gyms`, (await page.getByText(/machine weights differ between gyms/).count()) > 0);
  await page.getByText('12W', { exact: true }).first().click();
  await scrollToText(page, 'Charts', 40);
  await shot(page, 'exercise-charts-machine', scheme);

  // Coach: repeated struggle and the missed weekday.
  await go(page, server, 'progress/coach');
  const struggle = page.getByText(/under your rep range 2 of the last 3 times/).first();
  check(`${scheme}: struggle card`, (await struggle.count()) > 0);
  check(`${scheme}: missed-weekday card`, (await page.getByText('Your Saturday workout is often missed', { exact: true }).count()) > 0);
  await scrollToText(page, 'Your Saturday workout is often missed', 160);
  await shot(page, 'coach-schedule', scheme);
  await scrollToText(page, /: under your rep range 2 of the last 3 times/, 160);
  await shot(page, 'coach-struggle', scheme);

  // Game features off: the settings screen, then the summary without levels or XP.
  await go(page, server, 'settings/progression');
  const sw = page.getByRole('switch', { name: 'Game features', exact: true });
  if ((await sw.getAttribute('aria-checked')) !== 'false') await sw.click();
  await settle(page, 600);
  check(`${scheme}: game features switched off`, (await sw.getAttribute('aria-checked')) === 'false');
  await shot(page, 'settings-games-off', scheme);
  await go(page, server, `workout/summary?id=${meta.lastSessionId}`);
  await settle(page, 800);
  check(`${scheme}: summary has no XP with game features off`, (await page.getByText(/\bXP\b/).count()) === 0);
  await scrollToText(page, 'Compared with last time');
  await shot(page, 'summary-games-off', scheme);

  const errs = realErrors(errors);
  check(`${scheme}: no console errors`, errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`No build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve(DIST, { port: PORT, base: '/forge' });
  const browser = await chromium.launch();
  try {
    for (const scheme of ['dark', 'light']) await run(browser, server, scheme);
  } finally {
    await browser.close();
    await server.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exitCode = failed.length ? 1 : 0;
})();
