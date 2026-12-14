#!/usr/bin/env node
/**
 * Screenshots of the Training dashboard (Phase 11) in each day state: a planned day, two
 * sessions on a day, a rest day, an active recovery day, a missed workout, a rescheduled day, no
 * plan, and strength progress with game features on (ranks) and off. Every scenario is the demo
 * backup on a fixed "today" (Thursday 17 December 2026, so the week strip has past and future
 * days) with the calendar rows changed before the restore. Chromium emulation only.
 *
 *   node scripts/build-pwa.mjs --base /forge --out dist
 *   NODE_PATH=$(npm root -g) node e2e/dashboard-shots.cjs dist docs/screenshots/phase11
 *
 * Options
 *   --viewports iphone13,tablet,desktop   keys of VIEWPORTS in lib.cjs
 *   --themes dark,light
 *   --only planned,rest                   scenario names
 *   --look system                         the System look (hud) instead of the seed's Graphite
 *   --port 8235
 *
 * Files: dashboard-<scenario>[-<viewport>][-system][-light].png (first screen) and …-full.png
 * (whole page); dashboard-lengths.json has each page's length.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const { VIEWPORTS, serve, newContext, newPage, go, seed, contentHeight } = require('./lib.cjs');

/** Thursday 17 December 2026, 10:00 in London (the contexts' time zone). */
const NOW = Date.UTC(2026, 11, 17, 10);
const TODAY = '2026-12-17';
const day = (n) => {
  const d = new Date(Date.UTC(2026, 11, 17 + n));
  return d.toISOString().slice(0, 10);
};
const MON = day(-3);
const TUE = day(-2);
const FRI = day(1);
const SAT = day(2);
const SUN = day(3);

/** What System turns on when chosen in the app (SYSTEM_STYLE in src/ui/tokens.ts), as status-shots.cjs seeds it. */
const SYSTEM_LOOK = {
  theme: 'hud',
  accent: 'theme',
  appearance_json: JSON.stringify({ systemDark: 'graphite', systemLight: 'light', panels: 'glass', glow: 'subtle', typography: 'display', effects: 'on' }),
};

let counter = 0;
const rid = () => `dash${String(++counter).padStart(4, '0')}-0000-4000-8000-${String(counter).padStart(12, '0')}`;

/** Adds "Light recovery session" (two easy exercises) and returns its id. */
function recoveryTemplate(b) {
  const t = b.tables;
  const id = rid();
  t.workout_templates.push({ ...t.workout_templates[0], id, name: 'Light recovery session', notes: 'Easy pace, nothing near failure.', warmup_notes: null, position: 9 });
  const pick = t.template_exercises.filter((e) => ['face-pull-cable', 'lateral-raise-dumbbell'].includes(e.exercise_id)).slice(0, 2);
  pick.forEach((e, i) => {
    const teId = rid();
    t.template_exercises.push({ ...e, id: teId, template_id: id, position: i, superset_group: null, target_rir: 4 });
    for (let j = 0; j < 2; j++) t.template_sets.push({ ...t.template_sets[0], id: rid(), template_exercise_id: teId, position: j, set_type: 'normal', target_reps: 15, rep_min: null, rep_max: null, target_rir: null });
  });
  return id;
}

const sched = (b) => b.tables.scheduled_workouts;
const rowOn = (b, date) => sched(b).find((r) => r.date === date && r.kind === 'workout');
const tplId = (b, name) => b.tables.workout_templates.find((t) => t.name === name).id;

/**
 * Cardio on Saturday and a recovery session on Sunday, in every scenario with a plan. Workouts
 * the demo history left unlogged before this week are marked skipped, so only the "missed"
 * scenario shows a missed workout.
 */
function weekend(b) {
  for (const r of sched(b)) if (r.date < MON && r.kind === 'workout' && r.status === 'planned') r.status = 'skipped';
  const sat = sched(b).find((r) => r.date === SAT);
  Object.assign(sat, { kind: 'cardio', title: 'Easy run', template_id: null });
  const sun = sched(b).find((r) => r.date === SUN);
  Object.assign(sun, { kind: 'active_recovery', title: 'Active recovery', template_id: recoveryTemplate(b) });
}

/** Removes the workout logged on a day (and its sets and records), leaving the plan row planned. */
function unlog(b, date) {
  const t = b.tables;
  const ids = new Set(t.workout_sessions.filter((s) => s.date === date).map((s) => s.id));
  const logs = new Set(t.exercise_logs.filter((l) => ids.has(l.session_id)).map((l) => l.id));
  t.workout_sessions = t.workout_sessions.filter((s) => !ids.has(s.id));
  t.exercise_logs = t.exercise_logs.filter((l) => !ids.has(l.session_id));
  t.sets = t.sets.filter((s) => !logs.has(s.exercise_log_id) && !ids.has(s.session_id));
  t.personal_records = t.personal_records.filter((p) => !ids.has(p.session_id));
  for (const r of sched(b)) if (r.date === date && r.kind === 'workout') Object.assign(r, { status: 'planned', session_id: null });
}

const SCENARIOS = [
  { name: 'planned', extend: weekend },
  {
    name: 'two-sessions',
    extend: (b) => {
      weekend(b);
      const r = rowOn(b, TODAY);
      sched(b).push({ ...r, id: rid(), template_id: tplId(b, 'Lower A'), program_id: null, program_day_id: null, program_week: null });
    },
  },
  {
    name: 'rest',
    extend: (b) => {
      weekend(b);
      Object.assign(rowOn(b, TODAY), { kind: 'rest', template_id: null });
    },
  },
  {
    name: 'recovery',
    extend: (b) => {
      weekend(b);
      Object.assign(rowOn(b, TODAY), { kind: 'active_recovery', title: 'Active recovery', template_id: recoveryTemplate(b) });
    },
  },
  {
    name: 'missed',
    extend: (b) => {
      weekend(b);
      unlog(b, TUE);
    },
  },
  {
    name: 'rescheduled',
    extend: (b) => {
      weekend(b);
      // Friday's Lower B moved to Saturday by hand.
      Object.assign(rowOn(b, FRI), { date: SAT, original_date: FRI });
    },
  },
  {
    name: 'no-plan',
    extend: (b) => {
      const t = b.tables;
      for (const k of ['programs', 'program_days', 'program_blocks', 'scheduled_workouts']) t[k] = [];
    },
  },
  { name: 'strength-games-off', extend: weekend, preferences: { progression_json: JSON.stringify({ gameFeatures: false }) }, scrollTo: 'Strength progress' },
  { name: 'strength-games-on', extend: weekend, scrollTo: 'Strength progress' },
];

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      o[k] = v;
    } else o._.push(a);
  }
  return o;
}

async function main() {
  const a = args(process.argv.slice(2));
  const [dist, outdir] = a._;
  if (!dist || !outdir) {
    console.error('usage: node e2e/dashboard-shots.cjs <dist> <outdir> [--viewports iphone13] [--themes dark,light] [--only planned] [--port 8235]');
    process.exit(2);
  }
  const vps = String(a.viewports || 'iphone13').split(',');
  const themes = String(a.themes || 'dark,light').split(',');
  const only = a.only ? new Set(String(a.only).split(',')) : null;
  const list = SCENARIOS.filter((s) => !only || only.has(s.name));
  fs.mkdirSync(outdir, { recursive: true });
  const server = await serve(dist, { port: Number(a.port || 8235), base: '/forge/' });
  const browser = await chromium.launch();
  const lengths = [];
  try {
    for (const vp of vps) {
      for (const sc of list) {
        counter = 0;
        const ctx = await newContext(browser, vp, { colorScheme: themes[0] === 'light' ? 'light' : 'dark', dpr: vp === 'iphone13' ? 2 : undefined });
        await ctx.clock.setFixedTime(NOW);
        const { page, errors } = await newPage(ctx, vp);
        const look = a.look === 'system' ? SYSTEM_LOOK : {};
        await seed(page, server, { now: NOW, preferences: { ...look, ...sc.preferences }, extend: sc.extend });
        errors.length = 0;
        for (const theme of themes) {
          await page.emulateMedia({ colorScheme: theme === 'light' ? 'light' : 'dark' });
          await go(page, server, 'training');
          // Ranks wait for the first paint, then progression; give them a moment.
          await page.waitForTimeout(1500);
          if (sc.scrollTo) {
            await page.getByText(sc.scrollTo, { exact: true }).first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
            await page.waitForTimeout(300);
          }
          const suffix = `${vp === 'iphone13' ? '' : `-${vp}`}${a.look === 'system' ? '-system' : ''}${theme === 'dark' ? '' : `-${theme}`}`;
          const file = (extra = '') => path.join(outdir, `dashboard-${sc.name}${suffix}${extra}.png`);
          await page.screenshot({ path: file() });
          const h = await contentHeight(page);
          lengths.push({ viewport: vp, theme, look: a.look || 'graphite', scenario: sc.name, height: h, screens: Number((h / VIEWPORTS[vp].height).toFixed(2)) });
          if (!sc.scrollTo && h > VIEWPORTS[vp].height + 20 && h < 12000) {
            await page.setViewportSize({ width: VIEWPORTS[vp].width, height: h });
            await page.waitForTimeout(400);
            await page.screenshot({ path: file('-full') });
            await page.setViewportSize({ width: VIEWPORTS[vp].width, height: VIEWPORTS[vp].height });
            await page.waitForTimeout(200);
          }
        }
        if (errors.length) console.warn(`[${vp} ${sc.name}] console errors:\n  ${[...new Set(errors)].slice(0, 10).join('\n  ')}`);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  console.table(lengths);
  // Runs add to the file: an entry is replaced only by a new run of the same shot.
  const file = path.join(outdir, 'dashboard-lengths.json');
  const key = (l) => [l.viewport, l.look, l.theme, l.scenario].join('|');
  let all = [];
  try {
    all = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  const fresh = new Set(lengths.map(key));
  all = [...all.filter((l) => !fresh.has(key(l))), ...lengths];
  fs.writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
