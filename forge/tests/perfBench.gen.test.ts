/// <reference types="vite/client" />
/**
 * Opt-in Node benchmark of the database work behind the main screens, not a regular test:
 *
 *   node e2e/perf.cjs data --work /tmp/perf                      # writes perf-large.json (3 years)
 *   FORGE_PERF_BACKUP=/tmp/perf/perf-large.json FORGE_PERF_OUT=/tmp/perf/db-cur.json \
 *     npx vitest run tests/perfBench.gen.test.ts
 *
 * Runs in Node with sql.js (the same SQLite build the web app uses, minus the browser). The
 * backup is restored through the app's own restore code, then every operation is timed
 * (2 warm-up calls, then up to FORGE_PERF_RUNS samples, default 15; median, min, max, p90).
 *
 * The same file also runs unchanged in an older checkout (e.g. the pre-optimisation commit
 * 7c70043): modules are discovered with import.meta.glob and each operation uses what that
 * version's screen calls (`impl` in the output says which), so before/after numbers come from
 * identical data. Operations a version doesn't have are reported as `n/a`.
 */
import { writeFileSync, readFileSync } from 'node:fs';

import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Mod = Record<string, any>;
const MODS = import.meta.glob(
  [
    '../src/db/*.ts',
    '../src/db/repos/*.ts',
    '../src/db/repos/health/*.ts',
    '../src/db/repos/nutrition/*.ts',
    '../src/core/dates.ts',
    '../src/core/nutrition/adaptive.ts',
    '../src/core/training/stats.ts',
    '../src/core/coach/engine.ts',
    '../src/features/coach/data.ts',
    '../src/features/coach/useCoach.ts',
    '../src/features/analytics/progressData.ts',
    '../src/features/analytics/filters.ts',
    '../src/features/nutrition/checkin.ts',
    '../src/features/nutrition/plan.ts',
    '../src/features/training/strength.ts',
    '../src/features/training/today.ts',
    '../src/features/training/weekProgress.ts',
    '../src/data/exercises/index.ts',
    '!../src/db/open*.ts',
    '!../src/db/bootstrap.ts',
  ],
  { eager: true },
) as Record<string, Mod>;
const mod = (p: string): Mod | undefined => MODS[`../src/${p}.ts`];
const req = (p: string): Mod => {
  const m = mod(p);
  if (!m) throw new Error(`missing module ${p}`);
  return m;
};
const fn = (p: string, name: string): ((...a: any[]) => any) | undefined => mod(p)?.[name];

const BACKUP = process.env.FORGE_PERF_BACKUP;
const OUT = process.env.FORGE_PERF_OUT;
const RUNS = Number(process.env.FORGE_PERF_RUNS || 15);

interface Stat {
  impl: string;
  samples: number;
  median: number;
  min: number;
  max: number;
  p90: number;
}

function stats(xs: number[], impl: string): Stat {
  const s = [...xs].sort((a, b) => a - b);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { impl, samples: s.length, median: r(s[Math.floor(s.length / 2)]), min: r(s[0]), max: r(s[s.length - 1]), p90: r(s[Math.min(s.length - 1, Math.floor(s.length * 0.9))]) };
}

/**
 * Called (untimed) before every sample. The benchmark sets it to announce a change to every
 * table, so in-memory caches keyed on table versions (exercise index, coach, weigh-ins) start
 * cold each time and old and new code do the same work. `timeWarm` skips it.
 */
let invalidate: () => void = () => {};

/** Times fn: 2 warm-up calls, then up to RUNS samples within a ~4 s budget (at least 3). */
function time(impl: string, f: () => unknown, runs = RUNS, cold = true): Stat {
  f();
  f();
  const xs: number[] = [];
  const t0 = performance.now();
  for (let i = 0; i < runs; i++) {
    if (cold) invalidate();
    const t = performance.now();
    f();
    xs.push(performance.now() - t);
    if (i >= 2 && performance.now() - t0 > 4000) break;
  }
  return stats(xs, impl);
}

/** Times fn when nothing changed since the previous call (what a re-render or a second screen pays). */
const timeWarm = (impl: string, f: () => unknown) => time(impl, f, RUNS, false);

describe.runIf(BACKUP && OUT)('database benchmark (opt-in)', () => {
  it('times the queries behind the main screens on years of history', async () => {
    const SQL = await initSqlJs();
    const { createSqlJsDb } = req('db/sqljs');
    const { setDb, db } = req('db/driver');
    const { migrate } = req('db/migrations');
    const { ensureSingletons } = req('db/repos/settings');
    const { seedExercises } = req('db/repos/exercises');
    const { EXERCISES, EXERCISE_LIBRARY_VERSION } = req('data/exercises/index');
    const { parseBackup, restoreBackup } = req('db/repos/backup');
    const D = req('core/dates');

    const out: Record<string, unknown> = { node: process.version, runs: RUNS, ops: {} as Record<string, Stat | 'n/a'> };
    const ops = out.ops as Record<string, Stat | 'n/a'>;

    // ── Open, migrate, seed the library, restore the backup (what a new install + restore does) ──
    let t = performance.now();
    const database = createSqlJsDb(SQL);
    setDb(database);
    migrate(database);
    database.tx(() => {
      ensureSingletons();
      seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    });
    out.openMigrateSeedMs = Math.round(performance.now() - t);
    const text = readFileSync(BACKUP!, 'utf8');
    t = performance.now();
    const parsed = parseBackup(text);
    if ('error' in parsed) throw new Error(parsed.error);
    database.tx(() => restoreBackup(parsed));
    out.restoreMs = Math.round(performance.now() - t);
    const count = (table: string) => db().get(`SELECT COUNT(*) AS n FROM ${table}`).n as number;
    out.rows = Object.fromEntries(
      ['workout_sessions', 'exercise_logs', 'sets', 'personal_records', 'food_entries', 'body_measurements', 'sleep_records', 'hydration_logs', 'activity_days', 'exercises'].map((k) => [k, count(k)]),
    );
    t = performance.now();
    const bytes: Uint8Array = database.raw.export();
    out.exportMs = Math.round(performance.now() - t);
    out.dbBytes = bytes.length;
    setDb(createSqlJsDb(SQL, bytes)); // fresh handle, as after a reload
    const d = db();
    const bus = req('db/bus');
    const tables = (d.all(`SELECT name FROM sqlite_master WHERE type = 'table'`) as { name: string }[]).map((r) => r.name);
    invalidate = () => bus.emit(tables);

    const T: string = D.today();
    const lastSession = d.get(`SELECT id FROM workout_sessions WHERE deleted_at IS NULL ORDER BY started_at DESC LIMIT 1`).id as string;
    const firstDay = d.get(`SELECT MIN(date) AS d FROM workout_sessions WHERE deleted_at IS NULL`).d as string;
    const from1y = D.addDays(T, -364);
    const nowMs = Date.now();
    const BENCH = 'bench-press-barbell';
    const put = (name: string, s: Stat | 'n/a') => {
      ops[name] = s;
    };

    // ── History ──
    const listHistory = fn('db/repos/history', 'listHistory');
    const countHistory = fn('db/repos/history', 'countHistory');
    const listSessions = req('db/repos/sessions').listSessions;
    if (listHistory && countHistory) {
      put(
        'history.firstPage',
        time('listHistory(40) + countHistory', () => {
          listHistory({}, 40, 0);
          countHistory({});
        }),
      );
      put(
        'history.pageAt520',
        time('listHistory(40, offset 520)', () => listHistory({}, 40, 520)),
      );
      put(
        'history.scrollToEnd',
        time(
          'listHistory pages of 40 until the end',
          () => {
            for (let off = 0; ; off += 40) if (listHistory({}, 40, off).length < 40) break;
          },
          5,
        ),
      );
      put(
        'history.search',
        time("listHistory({query:'Deadlift'}) + count", () => {
          listHistory({ query: 'Deadlift' }, 40, 0);
          countHistory({ query: 'Deadlift' });
        }),
      );
    } else {
      put(
        'history.firstPage',
        time('listSessions({limit:50})', () => listSessions({ limit: 50 })),
      );
      put(
        'history.pageAt520',
        time('listSessions({limit:550}) (re-reads all loaded rows)', () => listSessions({ limit: 550 })),
      );
      put(
        'history.scrollToEnd',
        time(
          'listSessions with limit 50, 100, … until the end',
          () => {
            for (let lim = 50; ; lim += 50) if (listSessions({ limit: lim }).length < lim) break;
          },
          5,
        ),
      );
      put(
        'history.search',
        time("listSessions({query:'Deadlift', limit:50})", () => listSessions({ query: 'Deadlift', limit: 50 })),
      );
    }
    put(
      'session.detail',
      time('getSession(latest)', () => req('db/repos/sessions').getSession(lastSession)),
    );

    // ── Analytics (Progress) ──
    const A = mod('db/repos/analytics');
    const S = req('db/repos/sessions');
    if (A) {
      put(
        'analytics.rangeTotals.1y',
        time('analytics.rangeTotals', () => A.rangeTotals({ from: from1y, to: T })),
      );
      put(
        'analytics.weeklySeries.16w',
        time('analytics.weeklySeries', () => A.weeklySeries({ from: D.addDays(T, -16 * 7 + 1), to: T })),
      );
      put(
        'analytics.weeklySeries.all',
        time('analytics.weeklySeries', () => A.weeklySeries({ from: firstDay, to: T })),
      );
      put(
        'analytics.muscleVolume.1y',
        time('analytics.muscleVolume', () => A.muscleVolume({ from: from1y, to: T })),
      );
      put(
        'analytics.muscleLastTrained',
        time('analytics.muscleLastTrained', () => A.muscleLastTrained({ to: T })),
      );
      put(
        'analytics.exerciseSeries.1y',
        time('analytics.exerciseSeries(bench)', () => A.exerciseSeries(BENCH, { from: from1y, to: T })),
      );
      put(
        'analytics.exerciseSeries.all',
        time('analytics.exerciseSeries(bench)', () => A.exerciseSeries(BENCH, { from: firstDay, to: T })),
      );
    } else {
      const fromMs = D.startOfDayMs(from1y);
      put(
        'analytics.rangeTotals.1y',
        time('totalsForRange + sessionTotals', () => {
          S.totalsForRange(fromMs, nowMs);
          S.sessionTotals(from1y, T);
        }),
      );
      put(
        'analytics.weeklySeries.16w',
        time('weeklyTotals(16)', () => S.weeklyTotals(T, 16)),
      );
      put('analytics.weeklySeries.all', 'n/a');
      put(
        'analytics.muscleVolume.1y',
        time('setsPerMuscle', () => S.setsPerMuscle(fromMs, nowMs)),
      );
      put(
        'analytics.muscleLastTrained',
        time('sessions.muscleLastTrained', () => S.muscleLastTrained()),
      );
      put(
        'analytics.exerciseSeries.1y',
        time('exerciseProgress(bench, fromMs)', () => S.exerciseProgress(BENCH, { fromMs })),
      );
      put(
        'analytics.exerciseSeries.all',
        time('exerciseProgress(bench)', () => S.exerciseProgress(BENCH)),
      );
    }
    const loadProgress = fn('features/analytics/progressData', 'loadProgress');
    const DEFAULT_FILTERS = mod('features/analytics/filters')?.DEFAULT_FILTERS;
    if (loadProgress && DEFAULT_FILTERS) {
      put(
        'progress.screen.12w',
        time('loadProgress(12W)', () => loadProgress({ ...DEFAULT_FILTERS, period: '84' }, T, 0)),
      );
      put(
        'progress.screen.1y',
        time('loadProgress(1Y)', () => loadProgress({ ...DEFAULT_FILTERS, period: '365' }, T, 0)),
      );
      put(
        'progress.screen.all',
        time('loadProgress(All)', () => loadProgress({ ...DEFAULT_FILTERS, period: 'all' }, T, 0)),
      );
    } else {
      // The 7c70043 Progress screen's data block (app/progress/index.tsx), periods 12W and 1Y (it has no "All").
      const { detectPlateau } = req('core/training/stats');
      const block = (period: number) => () => {
        const fromKey = D.addDays(T, -period + 1);
        const fromMs = D.startOfDayMs(fromKey);
        const prevFromMs = D.startOfDayMs(D.addDays(fromKey, -period));
        const now = Date.now();
        S.totalsForRange(fromMs, now);
        S.totalsForRange(prevFromMs, fromMs - 1);
        S.sessionTotals(fromKey, T);
        S.sessionTotals(D.dayKey(prevFromMs), D.addDays(fromKey, -1));
        S.weeklyTotals(T, Math.min(16, Math.ceil(period / 7)), 0);
        S.setsPerMuscle(now - 7 * 86400000, now);
        S.muscleLastTrained();
        const frequent = S.frequentExercises(fromMs, 8).filter((e: any) => e.metric === 'weight_reps');
        frequent.map((e: any) => detectPlateau(S.exerciseProgress(e.exercise_id, { fromMs: now - 120 * 86400000 }).map((p: any) => ({ at: p.at, value: p.bestE1rm }))));
        if (frequent[0]) S.exerciseProgress(frequent[0].exercise_id, { fromMs });
      };
      put('progress.screen.12w', time('inline Progress block (12W)', block(84)));
      put('progress.screen.1y', time('inline Progress block (1Y)', block(365)));
      put('progress.screen.all', 'n/a');
    }

    // ── Exercise detail ──
    put(
      'exercise.detail',
      time('exerciseProgress + exerciseHistory(30) + bestRecords + previousPerformance', () => {
        S.exerciseProgress(BENCH);
        S.exerciseHistory(BENCH, 30);
        S.bestRecords(BENCH);
        S.previousPerformance(BENCH);
      }),
    );

    // ── Body weight ──
    const { trendWeight } = req('core/nutrition/adaptive');
    const B = req('db/repos/body');
    put(
      'weight.trend.all',
      time('weighIns(all) + trendWeight', () => trendWeight(B.weighIns(undefined, T), 0.1, T)),
    );
    put(
      'weight.screen',
      B.dailyWeighIns
        ? time('dailyWeighIns(all) + listMeasurements(365)', () => (B.dailyWeighIns(undefined, T), B.listMeasurements('weight', { limit: 365 })))
        : time('weighIns(all) + listMeasurements(365)', () => (B.weighIns(undefined, T), B.listMeasurements('weight', { limit: 365 }))),
    );

    // ── Nutrition ──
    const N = req('db/repos/nutrition');
    put(
      'nutrition.day',
      time('entriesFor + dayTotals + mealTotals', () => {
        N.entriesFor(T);
        N.dayTotals(T);
        N.mealTotals(T);
      }),
    );
    put(
      'nutrition.week',
      time('dailyTotals(7 days)', () => N.dailyTotals(D.addDays(T, -6), T)),
    );
    put(
      'nutrition.month',
      time('dailyTotals(30 days)', () => N.dailyTotals(D.addDays(T, -29), T)),
    );
    const previewCheckin = fn('features/nutrition/checkin', 'previewCheckin');
    put('nutrition.adaptiveTdee', previewCheckin ? time('previewCheckin (adaptive TDEE)', () => previewCheckin()) : 'n/a');

    // ── Home (default dashboard widgets; each version's own calls) ──
    const H = req('db/repos/health');
    const P = req('db/repos/programs');
    const Tm = req('db/repos/templates');
    const { weeklyStreaks } = req('core/training/stats');
    const plan = req('features/nutrition/plan');
    const gather = fn('features/coach/data', 'gatherCoachData');
    const runCoach = fn('core/coach/engine', 'runCoach');
    // What each version's Home calls: the shared coach result and weight trend where they exist.
    const coachResult = fn('features/coach/useCoach', 'coachResult');
    const coach = coachResult ? () => coachResult(T) : gather && runCoach ? () => runCoach(gather(T)) : null;
    const homeWeights = B.weightTrendThrough
      ? () => (B.weighIns(undefined, T), B.weightTrendThrough(T))
      : mod('db/repos/analytics')
        ? () => trendWeight(B.weighIns(undefined, T), 0.1, T)
        : () => trendWeight(B.weighIns(D.addDays(T, -60), T), 0.1, T);
    const home = () => {
      H.todayReadiness(T);
      P.planFor(T);
      P.activeProgram();
      Tm.listTemplates();
      S.listSessions({ limit: 1 });
      N.dayTotals(T);
      plan.currentTargetSet(T);
      plan.targetsForDay(T);
      H.todaySummary(T);
      req('db/repos/health/recovery').readinessFor(T);
      homeWeights();
      const from = D.startOfWeek(T, 0);
      P.calendarRange(from, D.addDays(from, 6));
      weeklyStreaks(S.allWorkoutDates(), T, 0);
      P.listScheduled(D.addDays(T, 1), D.addDays(T, 7));
      req('db/repos/health/habits').habitsForDay(T);
      S.listPrs({ limit: 20 });
      S.totalsForRange(D.startOfDayMs(from), Date.now());
      N.dailyTotals(from, T);
      for (let k = from; k <= T; k = D.addDays(k, 1)) H.todaySummary(k);
      S.sessionTotals(from, T);
      coach?.();
    };
    put('home.allWidgets', time(gather ? 'default widgets incl. coach' : 'default widgets', home));
    // Nothing changed since the last render (e.g. coming back to Home): caches, where they exist, apply.
    put('home.allWidgets.unchanged', timeWarm(gather ? 'default widgets incl. coach, no change since last render' : 'default widgets, no change since last render', home));
    put('home.weightWidget', time(B.weightTrendThrough ? 'weighIns(all) + weightTrendThrough' : mod('db/repos/analytics') ? 'weighIns(all) + trendWeight' : 'weighIns(60 days) + trendWeight', homeWeights));
    put('home.coach', coach ? time(coachResult ? 'coachResult (gatherCoachData + runCoach)' : 'gatherCoachData + runCoach', coach) : 'n/a');
    // Opening Progress right after Home: the coach summary there reuses Home's result where cached.
    put('progress.coachSummary', coach ? timeWarm(coachResult ? 'coachResult, already computed by Home' : 'gatherCoachData + runCoach again', coach) : 'n/a');
    put(
      'training.tab',
      time('calendarRange(6 weeks) + allWorkoutDates + sessionTotals + templates', () => {
        P.calendarRange(D.addDays(T, -21), D.addDays(T, 20));
        P.activeProgram();
        P.listPrograms?.();
        Tm.listTemplates();
        weeklyStreaks(S.allWorkoutDates(), T, 0);
        S.sessionTotals();
      }),
    );
    // The 1.5 Training dashboard's own reads (today, the week's progress, strength progress for
    // the automatic lifts, the three recent workouts with their working sets).
    const TT = mod('db/repos/trainingTab');
    const lifts = mod('features/training/strength');
    const td = mod('features/training/today');
    const wp = mod('features/training/weekProgress');
    put(
      'training.dashboard',
      TT && lifts && td && wp
        ? time('todayTraining + weekProgress + strengthData(automatic) + summarizeLifts + recent 3', () => {
            td.todayTraining(T, false);
            const from = D.startOfWeek(T, 0);
            wp.weekProgress(P.calendarRange(from, D.addDays(from, 6)));
            lifts.summarizeLifts(TT.strengthData(T), 'kg', T);
            const recent = S.listSessions({ limit: 3 });
            req('db/repos/analytics').sessionStats(recent.map((r: { id: string }) => r.id));
          })
        : 'n/a',
    );
    put('training.strength', TT && lifts ? time('strengthData(automatic) + summarizeLifts', () => lifts.summarizeLifts(TT.strengthData(T), 'kg', T)) : 'n/a');

    // ── Exercise search (per keystroke, as the browser does it) ──
    const E = req('db/repos/exercises');
    // Cold build (every sample starts with invalidated caches, as after logging a workout).
    put(
      'search.buildIndex',
      time('exerciseIndex() after a write invalidated it', () => E.exerciseIndex()),
    );
    const index = E.exerciseIndex();
    const typing: Record<string, string[]> = {
      bench: ['b', 'be', 'ben', 'benc', 'bench'],
      'db row': ['d', 'db', 'db ', 'db r', 'db ro', 'db row'],
      'squaat (typo)': ['s', 'sq', 'squ', 'squa', 'squaa', 'squaat'],
      'benhc press (typo)': ['benhc', 'benhc ', 'benhc p', 'benhc pr', 'benhc press'],
      'lat pulldown': ['l', 'la', 'lat', 'lat ', 'lat p', 'lat pu', 'lat pul', 'lat pull', 'lat pulld', 'lat pulldown'],
    };
    const searchOut: Record<string, { perKeystroke: Stat; top3: string[] }> = {};
    for (const [label, keys] of Object.entries(typing)) {
      const perKey: number[] = [];
      for (let rep = 0; rep < 7; rep++) {
        for (const k of keys) {
          const s = performance.now();
          E.searchExercises({ query: k }, index);
          perKey.push(performance.now() - s);
        }
      }
      const top3 = E.searchExercises({ query: keys[keys.length - 1] }, index)
        .slice(0, 3)
        .map((x: any) => x.name);
      searchOut[label] = { perKeystroke: stats(perKey.slice(keys.length), 'searchExercises'), top3 };
    }
    out.search = searchOut;

    // ── PR recompute (after an import or an edit) ──
    put(
      'prs.recomputeAll',
      time('recomputePrs() (all exercises)', () => S.recomputePrs(), 5),
    );

    // ── Saving a workout (PR detection against the whole history) — last, it adds rows ──
    put(
      'workout.save',
      time(
        'sessionToDraft(repeat) + saveWorkout',
        () => {
          const draft = S.sessionToDraft(lastSession, 'repeat');
          const started = Date.now() - 3600_000;
          draft.startedAt = started;
          for (const ex of draft.exercises)
            for (const s of ex.sets) {
              s.completed = true;
              s.completedAt = started + 60_000;
              if (s.reps == null) s.reps = 8;
              if (s.weightKg == null) s.weightKg = 60;
            }
          S.saveWorkout(draft, { endedAt: Date.now() });
        },
        8,
      ),
    );

    writeFileSync(OUT!, JSON.stringify(out, null, 2));
    expect(Object.keys(ops).length).toBeGreaterThan(10);
  }, 600_000);
});
