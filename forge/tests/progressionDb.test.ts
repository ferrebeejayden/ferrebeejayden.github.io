/**
 * Progression on a real database (sql.js) through the real write paths: saving, editing and
 * deleting workouts, records recomputed on every change, load maths consistent with records
 * (bodyweight, assistance, machines), settings, the first-run "seen" levels, achievements kept
 * once earned, backups, the cache, and a multi-year dataset for speed.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { emit } from '@/db/bus';
import { logMeasurement } from '@/db/repos/body';
import { listAchievements, markAchievementsSeen, pinnedAchievements, setPinned, syncAchievements, unseenAchievements, upcomingAchievements } from '@/db/repos/achievements';
import { deleteAllData, exportBackup, restoreBackup } from '@/db/repos/backup';
import { seedExercises } from '@/db/repos/exercises';
import { saveEquipment, saveGym } from '@/db/repos/gyms';
import { loadProgressionData, progressionSettings } from '@/db/repos/progression';
import { deleteSession, recomputePrs, replaceSession, sessionToDraft } from '@/db/repos/sessions';
import { updatePreferences, updateProfile } from '@/db/repos/settings';
import { computeProgression } from '@/core/progression/engine';
import { DEFAULT_PROGRESSION_PREFS } from '@/core/progression/prefs';
import { ensureSeen, levelUps, markSeen, readSeen } from '@/features/progression/seen';
import { getProgression, getWorkoutXp, resetProgressionCache, syncProgression } from '@/features/progression/state';

import { buildBigDataset } from './helpers/bigDataset';
import { freshDb } from './helpers/db';
import { logSession, type TestSet } from './helpers/training';

const TODAY = '2026-12-08';
const SQUAT = 'back-squat-barbell';
const BENCH = 'bench-press-barbell';
const ASSISTED = EXERCISES.find((e) => e.loadType === 'assisted' && e.metric === 'weight_reps')!;
const MACHINE = EXERCISES.find((e) => e.loadType === 'stack' && e.metric === 'weight_reps')!;

const state = (today = TODAY) => computeProgression(loadProgressionData(today));
const sets = (n: number, w: number, r = 5): TestSet[] => Array.from({ length: n }, () => ({ w, r }));
const squat = (date: string, w: number, n = 3) => logSession({ date, exercises: [{ id: SQUAT, sets: sets(n, w) }] });

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  updatePreferences({ unit_weight: 'kg', bar_weight_kg: 20, week_start: 0 });
  resetProgressionCache();
});

describe('loading through the real write paths', () => {
  it('saved workouts, their records and improvements reach the engine', () => {
    squat('2026-11-02', 100);
    squat('2026-11-04', 102.5);
    const s = state();
    expect(s.counts).toMatchObject({ workouts: 2, trainingDays: 2, workingSets: 6 });
    // No records on the first-ever session; the heavier second one sets records, which supersede beating last time.
    expect(s.counts.records).toBe(1);
    expect(s.bySource).toMatchObject({ record: 10, improvement: 0 });
    expect(s.mastery[0]).toMatchObject({ exerciseId: SQUAT, days: 2, workingSets: 6, recordDays: 1 });
    expect(s.milestones.map((m) => m.id)).toEqual(['workouts_1']);
  });

  it('beat last time without a record: better than last time but below the best', () => {
    squat('2026-11-02', 120);
    squat('2026-11-04', 100);
    squat('2026-11-06', 105);
    const s = computeProgression(loadProgressionData(TODAY), { events: true });
    expect(s.events!.filter((e) => e.source === 'improvement').map((e) => e.day)).toEqual(['2026-11-06']);
  });

  it('warm-ups and unfinished sets are not working sets', () => {
    logSession({
      date: '2026-11-02',
      exercises: [
        {
          id: SQUAT,
          sets: [
            { w: 60, r: 5, type: 'warmup' },
            { w: 100, r: 5 },
            { w: 100, r: 5 },
          ],
        },
      ],
    });
    expect(state().counts.workingSets).toBe(2);
  });

  it('assisted work counts bodyweight minus assistance, as records do', () => {
    logMeasurement({ kind: 'weight', value: 80, at: Date.parse('2026-11-01T08:00:00Z') });
    logSession({ date: '2026-11-02', exercises: [{ id: ASSISTED.id, sets: sets(3, 30, 8) }] });
    logSession({ date: '2026-11-04', exercises: [{ id: ASSISTED.id, sets: sets(3, 25, 6) }] });
    const data = loadProgressionData(TODAY);
    const [a, b] = data.sessions.map((x) => x.exercises[0].score!);
    // Less assistance is more load: 55 kg × 6 beats 50 kg × 8 on estimated 1RM, so it is a record, not just an improvement.
    expect(b).toBeGreaterThan(a);
    expect(computeProgression(data).bySource).toMatchObject({ record: 10, improvement: 0 });
  });

  it('a different machine is compared only with itself', () => {
    const gym = saveGym({ name: 'Main' });
    const m1 = saveEquipment({ gym_id: gym, name: 'Press A' });
    const m2 = saveEquipment({ gym_id: gym, name: 'Press B' });
    logSession({ date: '2026-11-02', gymId: gym, exercises: [{ id: MACHINE.id, equipmentId: m1, sets: sets(3, 50) }] });
    logSession({ date: '2026-11-04', gymId: gym, exercises: [{ id: MACHINE.id, equipmentId: m2, sets: sets(3, 60) }] });
    const data = loadProgressionData(TODAY);
    const buckets = data.sessions.map((x) => x.exercises[0].bucket);
    expect(new Set(buckets).size).toBe(2);
    // Heavier, but on another machine: a first session there, so neither a record nor an improvement.
    expect(computeProgression(data).bySource).toMatchObject({ record: 0, improvement: 0 });
    logSession({ date: '2026-11-06', gymId: gym, exercises: [{ id: MACHINE.id, equipmentId: m1, sets: sets(3, 52.5) }] });
    expect(state().bySource).toMatchObject({ record: 10, improvement: 0 });
  });

  it('planned: sessions from a plan count for the plan XP', () => {
    logSession({ date: '2026-11-02', programId: 'p1', exercises: [{ id: SQUAT, sets: sets(3, 100) }] });
    expect(state().bySource.plan).toBe(15);
  });
});

describe('edits and deletes', () => {
  it('editing a workout gives the same as if it had been logged that way', () => {
    squat('2026-11-02', 100);
    const res = squat('2026-11-04', 100, 3);
    const draft = sessionToDraft(res.sessionId, 'edit')!;
    draft.exercises[0].sets.push({ ...draft.exercises[0].sets[0], id: 'extra-1' }, { ...draft.exercises[0].sets[0], id: 'extra-2' });
    replaceSession(draft, draft.startedAt + 3600_000);
    const edited = state();
    expect(edited.counts.workingSets).toBe(8);

    const viaEdit = { bySource: edited.bySource, counts: edited.counts };
    return freshDb().then(() => {
      seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
      updatePreferences({ unit_weight: 'kg', bar_weight_kg: 20, week_start: 0 });
      squat('2026-11-02', 100);
      squat('2026-11-04', 100, 5);
      const direct = state();
      expect({ bySource: direct.bySource, counts: direct.counts }).toEqual(viaEdit);
    });
  });

  it('logging then deleting leaves progression as it was, records included', () => {
    squat('2026-11-02', 100);
    squat('2026-11-04', 105);
    const before = state();
    const res = squat('2026-11-06', 120, 8);
    expect(state().overall.xp).toBeGreaterThan(before.overall.xp);
    deleteSession(res.sessionId);
    const after = state();
    expect(after.overall).toEqual(before.overall);
    expect(after.bySource).toEqual(before.bySource);
    expect(after.mastery).toEqual(before.mastery);
  });

  it('what one workout added, from the cache', () => {
    squat('2026-11-02', 100);
    const res = squat('2026-11-04', 105);
    const w = getWorkoutXp(res.sessionId, TODAY)!;
    expect(w.xp).toBe(
      getProgression(TODAY)!.overall.xp -
        computeProgression({
          ...loadProgressionData(TODAY),
          sessions: loadProgressionData(TODAY).sessions.filter((s) => s.id !== res.sessionId),
          records: loadProgressionData(TODAY).records.filter((r) => r.sessionId !== res.sessionId),
        }).overall.xp,
    );
    expect(w.bySource).toMatchObject({ training_day: 40, working_sets: 9, record: 10 });
  });
});

describe('settings', () => {
  it('weekly target from training days, rest days converted to ISO weekdays, breaks from Settings', () => {
    expect(progressionSettings()).toMatchObject({ weeklyTarget: null, restWeekdays: [], breaks: [] });
    updateProfile({ training_days: [0, 2, 4] });
    expect(progressionSettings()).toMatchObject({ weeklyTarget: 3, restWeekdays: [1, 3, 5, 6] });
    // Setup's rest days use 0 = Sunday: Sunday and Wednesday are ISO 6 and 2.
    updateProfile({ training_prefs: { restDays: [0, 3] } });
    expect(progressionSettings().restWeekdays).toEqual([2, 6]);
    updatePreferences({ progression: { ...DEFAULT_PROGRESSION_PREFS, breaks: [{ id: 'b', from: '2026-11-01', to: null, reason: 'injury' }] } });
    expect(progressionSettings().breaks).toEqual([{ from: '2026-11-01', to: null }]);
    const data = loadProgressionData(TODAY);
    expect(data).toMatchObject({ weeklyTarget: 3, restWeekdays: [2, 6], breaks: [{ from: '2026-11-01', to: null }] });
  });
});

describe('first run and level-ups', () => {
  it('history is credited once and silently; level-ups start with the next workout', () => {
    for (let i = 0; i < 12; i++) squat(`2026-10-${String(1 + i * 2).padStart(2, '0')}`, 100 + i);
    const s = state();
    expect(s.overall.level).toBeGreaterThan(1);
    expect(levelUps(s)).toEqual([]); // nothing stored yet: nothing to show
    expect(ensureSeen(s)).toBe(true);
    expect(readSeen()!.overall).toBe(s.overall.level);
    expect(levelUps(s)).toEqual([]);
    expect(ensureSeen(s)).toBe(false);
    // Computing again (a restart) credits nothing twice.
    expect(state()).toEqual(s);

    // Enough new training for the next overall level.
    let after = state();
    for (let d = 3; after.overall.level === s.overall.level; d++) {
      logSession({
        date: `2026-11-${String(d).padStart(2, '0')}`,
        exercises: [
          { id: SQUAT, sets: sets(10, 150) },
          { id: BENCH, sets: sets(10, 100) },
        ],
      });
      after = state();
    }
    const ups = levelUps(after);
    expect(ups[0]).toEqual({ kind: 'overall', level: after.overall.level, from: s.overall.level });
    markSeen(after);
    expect(levelUps(after)).toEqual([]);
    // A lower state later (a workout deleted) never lowers what was seen.
    markSeen(s);
    expect(readSeen()!.overall).toBe(after.overall.level);
  });

  it('the first catch-up stores history achievements as seen; later ones are new', () => {
    squat('2026-11-02', 100);
    squat('2026-11-04', 105);
    expect(syncProgression(TODAY)).toEqual(expect.arrayContaining(['workouts_1', 'first_record']));
    expect(readSeen()).not.toBeNull();
    expect(unseenAchievements()).toEqual([]);
    for (let i = 0; i < 8; i++) squat(`2026-11-${String(10 + i).padStart(2, '0')}`, 100 + i * 2.5);
    expect(syncProgression(TODAY)).toContain('workouts_10');
    expect(unseenAchievements().map((a) => a.id)).toContain('workouts_10');
    expect(listAchievements().find((a) => a.id === 'workouts_10')!.earnedOn).toBe('2026-11-17');
  });
});

describe('achievements', () => {
  it('are kept after the workout behind them is deleted, and are dated by the data', () => {
    const first = squat('2026-11-02', 100);
    const res = squat('2026-11-04', 105);
    expect(syncAchievements(state()).sort()).toEqual(['first_record', 'workouts_1']);
    expect(
      listAchievements()
        .map((a) => [a.id, a.earnedOn])
        .sort(),
    ).toEqual([
      ['first_record', '2026-11-04'],
      ['workouts_1', '2026-11-02'],
    ]);
    deleteSession(res.sessionId);
    deleteSession(first.sessionId);
    expect(state().counts.workouts).toBe(0);
    expect(syncAchievements(state())).toEqual([]);
    expect(
      listAchievements()
        .map((a) => a.id)
        .sort(),
    ).toEqual(['first_record', 'workouts_1']);
    // Earning one again doesn't duplicate or re-date it.
    squat('2026-11-20', 100);
    expect(syncAchievements(state())).toEqual([]);
    expect(listAchievements().find((a) => a.id === 'workouts_1')!.earnedOn).toBe('2026-11-02');
  });

  it('up to three pinned, in the order pinned; seen marks', () => {
    for (let i = 0; i < 10; i++) squat(`2026-11-${String(1 + i * 2).padStart(2, '0')}`, 100 + i * 2.5);
    const ids = syncAchievements(state());
    expect(ids.length).toBeGreaterThanOrEqual(4);
    expect(setPinned('not-earned', true)).toBe(false);
    expect(setPinned(ids[2], true)).toBe(true);
    expect(setPinned(ids[0], true)).toBe(true);
    expect(setPinned(ids[1], true)).toBe(true);
    expect(setPinned(ids[3], true)).toBe(false);
    expect(pinnedAchievements().map((a) => a.id)).toEqual([ids[2], ids[0], ids[1]]);
    expect(setPinned(ids[0], false)).toBe(true);
    expect(setPinned(ids[3], true)).toBe(true);
    expect(pinnedAchievements().map((a) => a.id)).toEqual([ids[2], ids[1], ids[3]]);

    expect(unseenAchievements()).toHaveLength(ids.length);
    markAchievementsSeen([ids[0], ids[1]]);
    expect(
      unseenAchievements()
        .map((a) => a.id)
        .sort(),
    ).toEqual(ids.slice(2).sort());
  });

  it('upcoming leaves out stored ones, even when the data no longer meets them', () => {
    squat('2026-11-02', 100);
    const res = squat('2026-11-04', 105);
    syncAchievements(state());
    deleteSession(res.sessionId);
    const next = upcomingAchievements(state(), 50).map((n) => n.achievement.id);
    expect(next).not.toContain('workouts_1');
    expect(next).not.toContain('first_record');
    expect(next).toContain('workouts_10');
  });

  it('backups keep achievements and give the same progression', () => {
    updateProfile({ training_days: [0, 2, 4] });
    for (let i = 0; i < 10; i++) squat(`2026-11-${String(1 + i * 2).padStart(2, '0')}`, 100 + i * 2.5);
    syncAchievements(state());
    setPinned('workouts_10', true);
    const before = state();
    const stored = listAchievements().map(({ id, earnedOn, pinnedAt }) => ({ id, earnedOn, pinned: pinnedAt != null }));
    ensureSeen(before);
    const backup = JSON.parse(JSON.stringify(exportBackup()));

    deleteAllData();
    expect(listAchievements()).toEqual([]);
    expect(state().overall.xp).toBe(0);
    expect(readSeen()).toBeNull();

    restoreBackup(backup);
    resetProgressionCache();
    expect(listAchievements().map(({ id, earnedOn, pinnedAt }) => ({ id, earnedOn, pinned: pinnedAt != null }))).toEqual(stored);
    const after = state();
    expect(after.overall).toEqual(before.overall);
    expect(after.bySource).toEqual(before.bySource);
    expect(after.streak).toEqual(before.streak);
    // The restored history's levels are stored again silently.
    expect(readSeen()).toBeNull();
    syncProgression(TODAY);
    expect(levelUps(after)).toEqual([]);
  });
});

describe('cache', () => {
  it('recomputes only when a table progression reads changes, or a setting it uses', () => {
    squat('2026-11-02', 100);
    const a = getProgression(TODAY)!;
    expect(getProgression(TODAY)).toBe(a);
    emit('food_logs');
    emit('hydration_logs');
    expect(getProgression(TODAY)).toBe(a);
    updatePreferences({ theme: 'dark' } as never);
    expect(getProgression(TODAY)).toBe(a);
    updatePreferences({ step_goal: 9000 });
    const b = getProgression(TODAY)!;
    expect(b).not.toBe(a);
    expect(b).toEqual(a); // nothing logged for steps yet
    squat('2026-11-04', 105);
    expect(getProgression(TODAY)!.counts.workouts).toBe(2);
    expect(getProgression('2026-11-03')!.counts.workouts).toBe(1);
  });
});

describe('speed', () => {
  it('loads and computes about four years of training quickly', () => {
    buildBigDataset(TODAY);
    recomputePrs();
    computeProgression(loadProgressionData(TODAY)); // warm up
    const runs: { load: number; compute: number }[] = [];
    let s;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      const data = loadProgressionData(TODAY);
      const t1 = performance.now();
      s = computeProgression(data);
      runs.push({ load: t1 - t0, compute: performance.now() - t1 });
    }
    const best = runs.reduce((a, b) => (a.load + a.compute <= b.load + b.compute ? a : b));
    console.log(`progression on ${s!.counts.workouts} workouts / ${s!.counts.workingSets} sets: load ${best.load.toFixed(1)} ms, compute ${best.compute.toFixed(1)} ms`);
    expect(s!.counts.workouts).toBeGreaterThan(700);
    // Aim: under 150 ms on a laptop. The bound here is loose so slow CI machines don't flake.
    expect(best.load + best.compute).toBeLessThan(1500);
  }, 60_000);
});
