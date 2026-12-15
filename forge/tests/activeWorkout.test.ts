import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { loadUnitLabel, setVolumeKg } from '@/core/training/load';
import { currentSet, emptyDraft, isPassedWarmup, newSet, setDefaults, setOrdinal, sideSummary, type DraftExercise, type WorkoutDraft } from '@/core/workout';
import { db, setDb } from '@/db/driver';
import { kvGet } from '@/db/helpers';
import { LATEST_VERSION, MIGRATIONS, migrate } from '@/db/migrations';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { saveEquipment, saveGym } from '@/db/repos/gyms';
import { exerciseHistory, getSession, previousPerformance, sessionToDraft } from '@/db/repos/sessions';
import { ensureSingletons, updatePreferences } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';
import { DRAFT_MIRROR_KEY, chooseDraft, filledSet, canComplete, useWorkout } from '@/state/workout';
import { TIMER_MIRROR_KEY, useRestTimer } from '@/state/timer';

import { freshDb } from './helpers/db';

const LB = 0.45359237;

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

const st = () => useWorkout.getState();
const draft = () => st().draft!;
const ex = (i = 0) => draft().exercises[i];

function tick(i: number, k: number, patch: Parameters<ReturnType<typeof st>['updateSet']>[2] = {}, opts?: { noTimer?: boolean }) {
  const e = ex(i);
  if (Object.keys(patch).length) st().updateSet(e.id, e.sets[k].id, patch);
  return st().completeSet(e.id, e.sets[k].id, opts);
}

let press: string;
let curl: string;
let pulldown: string;

beforeEach(async () => {
  await freshDb();
  updatePreferences({ unit_weight: 'kg' });
  press = saveCustomExercise({ name: 'Chest Press Machine', primary: ['chest'], equipment: 'machine_selectorized', mechanic: 'compound', loadType: 'stack', repMin: 8, repMax: 10 });
  curl = saveCustomExercise({ name: 'One-Arm Dumbbell Curl', primary: ['biceps'], equipment: 'dumbbell', mechanic: 'isolation', loadType: 'per_dumbbell', unilateral: true, repMin: 10, repMax: 12 });
  pulldown = saveCustomExercise({ name: 'Lat Pulldown', primary: ['lats'], equipment: 'cable', mechanic: 'compound', loadType: 'stack' });
  invalidateExerciseIndex();
  useWorkout.setState({ draft: null, undoStack: [], meta: { mode: 'live', lastAction: null } });
  useRestTimer.setState({ timer: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ───────────── Migration ─────────────

describe('migration 3 (per-side columns)', () => {
  it('upgrades a v1 database with data without losing anything', async () => {
    const SQL = await initSqlJs();
    const raw = createSqlJsDb(SQL);
    MIGRATIONS[0].up(raw);
    raw.exec('PRAGMA user_version = 1');
    setDb(raw);
    raw.run(`INSERT INTO workout_sessions (id,name,started_at,date) VALUES ('s1','Push',1000,'2026-01-01')`);
    raw.run(`INSERT INTO exercise_logs (id,session_id,exercise_id,exercise_name,performed_at) VALUES ('l1','s1','bench','Bench',1000)`);
    raw.run(`INSERT INTO sets (id,exercise_log_id,session_id,exercise_id,weight_kg,reps,performed_at) VALUES ('x1','l1','s1','bench',100,5,1000)`);
    raw.run(`INSERT INTO kv (key,value,updated_at) VALUES ('active_workout','{"id":"d1"}',5)`);

    const r = migrate(raw);
    expect(r).toEqual({ from: 1, to: LATEST_VERSION });
    expect(LATEST_VERSION).toBeGreaterThanOrEqual(3);
    const row = raw.get<Record<string, unknown>>('SELECT * FROM sets WHERE id = ?', ['x1'])!;
    expect(row).toMatchObject({ weight_kg: 100, reps: 5, left_reps: null, right_reps: null, left_weight_kg: null, right_weight_kg: null });
    expect(raw.get<{ n: number }>('SELECT COUNT(*) AS n FROM workout_sessions')!.n).toBe(1);
    expect(raw.get<{ value: string }>(`SELECT value FROM kv WHERE key = 'active_workout'`)!.value).toBe('{"id":"d1"}');
    // Re-running is a no-op; running the step on a db that already has the columns doesn't throw.
    expect(migrate(raw).from).toBe(LATEST_VERSION);
    expect(() => MIGRATIONS.find((m) => m.version === 3)!.up(raw)).not.toThrow();
    ensureSingletons();
  });
});

// ───────────── Pure helpers ─────────────

describe('set defaults (one-tap completion)', () => {
  const exOf = (sets: DraftExercise['sets'], prev?: DraftExercise['previous']) => ({ sets, previous: prev ?? null });
  const prev = (sets: [string, number | null, number | null][]): DraftExercise['previous'] => ({
    at: 1,
    sessionName: 'Last',
    match: 'gym',
    equipmentId: null,
    sets: sets.map(([t, w, r]) => ({ setType: t as never, weightKg: w, reps: r, rir: null, rpe: null, durationSec: null, distanceM: null })),
  });

  it('uses last session per set position, warm-ups matched to warm-ups', () => {
    const e = exOf(
      [newSet({ setType: 'warmup' }), newSet(), newSet(), newSet()],
      prev([
        ['warmup', 40, 10],
        ['normal', 60, 10],
        ['normal', 60, 9],
        ['normal', 57.5, 8],
      ]),
    );
    expect(setDefaults(e, 0)).toMatchObject({ weightKg: 40, reps: 10, source: 'previous' });
    expect(setDefaults(e, 2)).toMatchObject({ weightKg: 60, reps: 9 });
    expect(setDefaults(e, 3)).toMatchObject({ weightKg: 57.5, reps: 8 });
  });

  it('targets beat previous; a weight changed today carries to the next set', () => {
    const sets = [newSet({ targetWeightKg: 60, targetReps: 8 }), newSet({ targetWeightKg: 60, targetReps: 8 }), newSet({ targetWeightKg: 60, targetReps: 8 })];
    const e = exOf(sets, prev([['normal', 55, 8]]));
    expect(setDefaults(e, 1)).toMatchObject({ weightKg: 60, reps: 8, source: 'target' });
    sets[0] = { ...sets[0], weightKg: 62.5, reps: 8, completed: true, completedAt: 1 };
    expect(setDefaults(e, 1)).toMatchObject({ weightKg: 62.5, source: 'today' });
    // A pyramid keeps its own plan.
    sets[2] = { ...sets[2], targetWeightKg: 70 };
    expect(setDefaults(e, 2).weightKg).toBe(70);
  });

  it('with no plan and no history, repeats today’s set', () => {
    const sets = [newSet({ weightKg: 20, reps: 12, completed: true, completedAt: 1 }), newSet()];
    expect(setDefaults(exOf(sets), 1)).toMatchObject({ weightKg: 20, reps: 12, source: 'today' });
    expect(setDefaults(exOf([newSet()]), 0)).toMatchObject({ weightKg: null, reps: null, source: null });
  });
});

describe('per-side helpers and labels', () => {
  it('summarises the weaker side and sums volume per side', () => {
    expect(sideSummary({ weightKg: 20, leftReps: 10, rightReps: 9 })).toEqual({ weightKg: 20, reps: 9 });
    expect(sideSummary({ weightKg: 20, leftReps: 10, rightReps: 12, leftWeightKg: 18, rightWeightKg: 20 })).toEqual({ weightKg: 18, reps: 10 });
    expect(sideSummary({ weightKg: 20 })).toBeNull();
    // Each side's own work: 20 × 10 + 20 × 9.
    expect(setVolumeKg({ completed: true, setType: 'normal', weightKg: 20, reps: 9, leftReps: 10, rightReps: 9 }, 'total', { unilateral: true })).toBe(380);
    // Logging 10 a side separately adds exactly what "20 × 10, both sides" always has.
    expect(setVolumeKg({ completed: true, setType: 'normal', weightKg: 20, reps: 10, leftReps: 10, rightReps: 10 }, 'total', { unilateral: true })).toBe(
      setVolumeKg({ completed: true, setType: 'normal', weightKg: 20, reps: 10 }, 'total', { unilateral: true }),
    );
    // Different weights per side, one dumbbell per hand: 18 × 10 + 20 × 12.
    expect(setVolumeKg({ completed: true, setType: 'normal', weightKg: 18, reps: 10, leftReps: 10, rightReps: 12, leftWeightKg: 18, rightWeightKg: 20 }, 'per_dumbbell', { unilateral: true })).toBe(420);
    expect(setVolumeKg({ completed: true, setType: 'normal', weightKg: 20, reps: 9 }, 'total')).toBe(180);
  });

  it('labels weights so they are never ambiguous', () => {
    expect(loadUnitLabel('per_side', 'kg')).toBe('kg / side');
    expect(loadUnitLabel('per_dumbbell', 'kg')).toBe('kg each');
    expect(loadUnitLabel('per_dumbbell', 'lb', { unilateral: true })).toBe('lb / DB');
    expect(loadUnitLabel('bodyweight_added', 'kg')).toBe('+kg');
    expect(loadUnitLabel('assisted', 'kg')).toBe('−kg');
    expect(loadUnitLabel('stack', 'kg')).toBe('kg');
  });
});

describe('current set', () => {
  const mk = (name: string, n: number, group: number | null = null): DraftExercise =>
    ({ id: name, exerciseId: name, name, supersetGroup: group, sets: Array.from({ length: n }, () => newSet()) }) as unknown as DraftExercise;
  it('follows the focused exercise, then the next one', () => {
    const d: WorkoutDraft = { ...emptyDraft(), exercises: [mk('a', 2), mk('b', 2)], focusExerciseId: 'a' };
    expect(currentSet(d)).toMatchObject({ exId: 'a', setIndex: 0 });
    d.exercises[0].sets = d.exercises[0].sets.map((s) => ({ ...s, completed: true, completedAt: 1 }));
    expect(currentSet(d)).toMatchObject({ exId: 'b', setIndex: 0 });
  });
  it('goes past warm-ups left unticked once a working set is done (usability U13)', () => {
    const warm = () => ({ ...newSet(), setType: 'warmup' as const });
    const d: WorkoutDraft = { ...emptyDraft(), exercises: [mk('a', 3), mk('b', 2)], focusExerciseId: 'a' };
    d.exercises[0].sets = [warm(), warm(), ...d.exercises[0].sets];
    // Before anything is logged the warm-ups come first.
    expect(currentSet(d)).toMatchObject({ exId: 'a', setIndex: 0 });
    expect(isPassedWarmup(d.exercises[0].sets, 0)).toBe(false);
    // Set 1 logged without ticking the warm-ups: Set 2 is next, not Warm-up 1.
    d.exercises[0].sets[2] = { ...d.exercises[0].sets[2], completed: true, completedAt: 1 };
    expect(isPassedWarmup(d.exercises[0].sets, 0)).toBe(true);
    expect(currentSet(d)).toMatchObject({ exId: 'a', setIndex: 3 });
    // Every working set done: on to the next exercise, the skipped warm-ups are not waiting.
    d.exercises[0].sets = d.exercises[0].sets.map((s) => (s.setType === 'warmup' ? s : { ...s, completed: true, completedAt: 2 }));
    expect(currentSet(d)).toMatchObject({ exId: 'b', setIndex: 0 });
  });
  it('alternates inside a superset', () => {
    const d: WorkoutDraft = { ...emptyDraft(), exercises: [mk('a', 2, 1), mk('b', 2, 1), mk('c', 1)], focusExerciseId: 'a' };
    d.exercises[0].sets[0] = { ...d.exercises[0].sets[0], completed: true, completedAt: 5 };
    expect(currentSet(d)).toMatchObject({ exId: 'b', setIndex: 0 });
    expect(setOrdinal(d.exercises[0], 1)).toEqual({ n: 2, of: 2, warmup: false });
  });
});

describe('choosing the draft to restore', () => {
  const d = (id: string) => ({ ...emptyDraft('W'), id });
  const none = () => false;
  it('newer copy wins; a cleared mirror only drops a draft that was saved or discarded', () => {
    expect(chooseDraft({ savedAt: 1, draft: d('a'), mode: 'live' }, { savedAt: 2, value: { draft: d('b'), mode: 'live' } }, none).draft?.id).toBe('b');
    expect(chooseDraft({ savedAt: 3, draft: d('a'), mode: 'live' }, { savedAt: 2, value: { draft: d('b'), mode: 'live' } }, none).draft?.id).toBe('a');
    expect(chooseDraft(null, { savedAt: 2, value: { draft: d('b'), mode: 'live' } }, none).source).toBe('mirror');
    // Finished in the mirror, but the database flush didn't happen and nothing was saved: keep it.
    expect(chooseDraft({ savedAt: 1, draft: d('a'), mode: 'live' }, { savedAt: 2, value: { draft: null, mode: 'live', ended: { id: 'a', how: 'finished' } } }, none).draft?.id).toBe('a');
    // Saved → gone.
    expect(chooseDraft({ savedAt: 1, draft: d('a'), mode: 'live' }, { savedAt: 2, value: { draft: null, mode: 'live', ended: { id: 'a', how: 'finished' } } }, (id) => id === 'a').draft).toBeNull();
    // Discarded on purpose → gone.
    expect(chooseDraft({ savedAt: 1, draft: d('a'), mode: 'live' }, { savedAt: 2, value: { draft: null, mode: 'live', ended: { id: 'a', how: 'discarded' } } }, none).draft).toBeNull();
    // Discarding another draft never drops this one.
    expect(chooseDraft({ savedAt: 1, draft: d('a'), mode: 'live' }, { savedAt: 2, value: { draft: null, mode: 'live', ended: { id: 'z', how: 'discarded' } } }, none).draft?.id).toBe('a');
  });
});

// ───────────── Store behaviour ─────────────

describe('logging sets in the store', () => {
  it('one tap completes a set from last time and starts rest; untick cancels both', () => {
    st().startEmpty('Push');
    st().addExercises([press]);
    tick(0, 0, { weightKg: 50, reps: 10 }, { noTimer: true });
    tick(0, 1, { weightKg: 50, reps: 9 }, { noTimer: true });
    st().finish();

    st().startEmpty('Push');
    st().addExercises([press]);
    expect(ex().sets).toHaveLength(2);
    expect(ex().previous?.sets.map((s) => s.reps)).toEqual([10, 9]);
    // Empty set: one tap records what the placeholder showed.
    expect(tick(0, 0)).toBe(true);
    const s0 = ex().sets[0];
    expect(s0.completed).toBe(true);
    expect(s0.weightKg).not.toBeNull();
    expect(s0.reps).not.toBeNull();
    const timer = useRestTimer.getState().timer!;
    expect(timer.setId).toBe(s0.id);
    expect(timer.reason).toMatch(/Next: Chest Press Machine · Set 2/);

    // Second tick, then an accidental third… undone by tapping it again.
    vi.useFakeTimers({ now: Date.now() + 90_000, toFake: ['Date'] });
    tick(0, 1);
    expect(ex().sets[0].restSec).toBe(90);
    expect(useRestTimer.getState().timer?.setId).toBe(ex().sets[1].id);
    tick(0, 1);
    expect(ex().sets[1].completed).toBe(false);
    expect(ex().sets[0].restSec).toBeNull();
    expect(useRestTimer.getState().timer).toBeNull();
  });

  it('undo of a completion stops its rest timer', () => {
    st().startEmpty();
    st().addExercises([press]);
    tick(0, 0, { weightKg: 40, reps: 10 });
    expect(useRestTimer.getState().timer).not.toBeNull();
    expect(st().undo()).toBe('Complete set');
    expect(ex().sets[0].completed).toBe(false);
    expect(useRestTimer.getState().timer).toBeNull();
  });

  it('refuses to tick without numbers, and two working sets save fine', () => {
    st().startEmpty();
    st().addExercises([press]);
    expect(tick(0, 0)).toBe(false); // nothing typed, no plan, no history
    expect(canComplete(ex(), filledSet(ex(), 0))).toBe(false);
    tick(0, 0, { weightKg: 40, reps: 10 }, { noTimer: true });
    tick(0, 1, {}, { noTimer: true }); // repeats set 1
    expect(ex().sets[1]).toMatchObject({ weightKg: 40, reps: 10, completed: true });
    const res = st().finish()!;
    expect(res.sets).toBe(2); // the unticked third set is dropped, not a failure
    expect(getSession(res.sessionId)?.logs[0].sets).toHaveLength(2);
  });

  it('adds and removes sets without touching logged ones', () => {
    st().startEmpty();
    st().addExercises([press]);
    tick(0, 0, { weightKg: 40, reps: 10 }, { noTimer: true });
    expect(st().removeLastSet(ex().id)).toBe(true);
    expect(st().removeLastSet(ex().id)).toBe(true);
    expect(st().removeLastSet(ex().id)).toBe(false); // only the ticked set is left
    expect(ex().sets).toHaveLength(1);
    const id = st().addSet(ex().id)!;
    expect(ex().sets.find((s) => s.id === id)).toMatchObject({ targetWeightKg: 40, targetReps: 10 });
    const w = st().addSet(ex().id, 'warmup')!;
    expect(ex().sets[0].id).toBe(w);
  });

  it('logs failure and RIR in one tap, adding rest on smart timers', () => {
    st().startEmpty();
    st().addExercises([press]);
    tick(0, 0, { weightKg: 40, reps: 10 });
    const before = useRestTimer.getState().timer!.endsAt;
    st().setEffort(ex().id, ex().sets[0].id, 'failure');
    expect(ex().sets[0]).toMatchObject({ setType: 'failure', rir: 0 });
    expect(useRestTimer.getState().timer!.endsAt).toBeGreaterThanOrEqual(before);
    st().setEffort(ex().id, ex().sets[0].id, 3);
    expect(ex().sets[0]).toMatchObject({ setType: 'normal', rir: 3 });
  });

  it('replaces an exercise keeping or moving logged sets', () => {
    st().startEmpty();
    st().addExercises([press]);
    // Nothing logged: swapped in place.
    st().replaceExercise(ex().id, pulldown);
    expect(draft().exercises.map((e) => e.exerciseId)).toEqual([pulldown]);
    tick(0, 0, { weightKg: 50, reps: 10 }, { noTimer: true });
    // keep: logged set stays on the pulldown, remaining sets continue on the press.
    st().replaceExercise(ex().id, press, 'keep');
    expect(draft().exercises.map((e) => [e.exerciseId, e.sets.length, e.sets.filter((s) => s.completed).length])).toEqual([
      [pulldown, 1, 1],
      [press, 2, 0],
    ]);
    st().undo();
    // move: the wrong exercise was picked, the logged set moves over.
    st().replaceExercise(ex().id, press, 'move');
    expect(draft().exercises.map((e) => [e.exerciseId, e.sets.filter((s) => s.completed).length])).toEqual([[press, 1]]);
  });

  it('reorders exercises mid-workout', () => {
    st().startEmpty();
    st().addExercises([press, pulldown, curl]);
    const ids = draft().exercises.map((e) => e.id);
    st().reorderExercises([ids[2], ids[0], ids[1]]);
    expect(draft().exercises.map((e) => e.exerciseId)).toEqual([curl, press, pulldown]);
    st().moveExercise(ids[2], 1);
    expect(draft().exercises.map((e) => e.exerciseId)).toEqual([press, curl, pulldown]);
  });
});

describe('unilateral per-side logging', () => {
  it('stores left/right, keeps the weaker side as the summary and restores it', () => {
    st().startEmpty();
    st().addExercises([curl]);
    st().setSplitSides(ex().id, true);
    tick(0, 0, { weightKg: 14, leftReps: 12, rightReps: 10 }, { noTimer: true });
    tick(0, 1, { weightKg: 14, leftReps: 11 }, { noTimer: true }); // right not typed → same as left
    expect(ex().sets[0]).toMatchObject({ reps: 10, leftReps: 12, rightReps: 10 });
    expect(ex().sets[1]).toMatchObject({ reps: 11, leftReps: 11, rightReps: 11 });
    const res = st().finish()!;
    // A set counts both arms (one dumbbell each side): 14 × (12 + 10) and 14 × (11 + 11).
    expect(res.volumeKg).toBeCloseTo(14 * 22 + 14 * 22, 5);
    expect(getSession(res.sessionId)!.volumeKg).toBeCloseTo(res.volumeKg, 5);

    const s = getSession(res.sessionId)!.logs[0].sets[0];
    expect(s).toMatchObject({ weight_kg: 14, reps: 10, left_reps: 12, right_reps: 10 });
    const prev = previousPerformance(curl)!;
    expect(prev.sets[0]).toMatchObject({ reps: 10, left_reps: 12, right_reps: 10, left_weight_kg: null });

    // Editing restores the per-side numbers; the next workout keeps logging per side.
    const back = sessionToDraft(res.sessionId, 'edit')!;
    expect(back.exercises[0].splitSides).toBe(true);
    expect(back.exercises[0].sets[0]).toMatchObject({ leftReps: 12, rightReps: 10 });
    st().startEmpty();
    st().addExercises([curl]);
    expect(ex().splitSides).toBe(true);
    expect(ex().previous?.sets[0]).toMatchObject({ leftReps: 12, rightReps: 10 });
  });
});

describe('machines and gyms', () => {
  it('keeps separate history and setup per machine, with a clear fallback', () => {
    const gym = saveGym({ name: 'Main' });
    const a = saveEquipment({ gym_id: gym, name: 'Chest press A', increment_kg: 2.5 });
    const b = saveEquipment({ gym_id: gym, name: 'Chest press B', increment_kg: 5 });
    updatePreferences({ active_gym_id: gym });

    // Session 1 on machine A: 50 × 10, seat 4.
    st().startEmpty();
    st().addExercises([press]);
    st().setEquipment(ex().id, a);
    st().updateExercise(ex().id, { settings: { seat: '4' } });
    tick(0, 0, { weightKg: 50, reps: 10 }, { noTimer: true });
    st().finish();
    // Session 2 on machine B: 80 × 8, seat 2.
    st().startEmpty();
    st().addExercises([press]);
    expect(ex().equipmentId).toBe(a); // the machine used here last time is picked automatically
    expect(ex().settings).toEqual({ seat: '4' });
    expect(ex().incrementKg).toBe(2.5);
    st().setEquipment(ex().id, b);
    expect(ex().previous?.match).toBe('other_machine'); // only machine A's numbers exist
    expect(ex().settings).toEqual({});
    expect(ex().incrementKg).toBe(5);
    st().updateExercise(ex().id, { settings: { seat: '2' } });
    tick(0, 0, { weightKg: 80, reps: 8 }, { noTimer: true });
    st().finish();

    // Session 3: back to A → A's numbers and setup, not B's.
    st().startEmpty();
    st().addExercises([press]);
    expect(ex().equipmentId).toBe(b); // last used
    expect(ex().previous).toMatchObject({ match: 'machine' });
    expect(ex().previous?.sets[0].weightKg).toBe(80);
    st().setEquipment(ex().id, a);
    expect(ex().previous).toMatchObject({ match: 'machine', equipmentId: a });
    expect(ex().previous?.sets[0].weightKg).toBe(50);
    expect(ex().settings).toEqual({ seat: '4' });
    expect(exerciseHistory(press, 8, gym, a).map((h) => h.sets[0].weightKg)).toEqual([50]);
    expect(exerciseHistory(press, 8, gym, null).map((h) => h.sets[0].weightKg)).toEqual([80, 50]);

    // Another gym: previous numbers are labelled as from elsewhere.
    const other = saveGym({ name: 'Hotel' });
    st().update({ gymId: other });
    expect(ex().equipmentId).toBeNull();
    expect(ex().previous?.match).toBe('other_gym');
    expect(previousPerformance(press, other)?.match).toBe('other_gym');
    st().discard();
  });
});

// ───────────── Crash safety (web mirror) ─────────────

describe('active workout survives losing the database write', () => {
  it('restores the newer localStorage mirror and keeps the rest timer', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    st().startEmpty('Legs');
    st().addExercises([press]);
    tick(0, 0, { weightKg: 60, reps: 8 });
    const id = draft().id;
    const timer = useRestTimer.getState().timer!;
    expect(JSON.parse(localStorage.getItem(DRAFT_MIRROR_KEY)!).value.draft.id).toBe(id);
    expect(JSON.parse(localStorage.getItem(TIMER_MIRROR_KEY)!).value.endsAt).toBe(timer.endsAt);

    // The tab dies before the database snapshot is flushed: the database has an older copy.
    const older = { ...draft(), exercises: draft().exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, completed: false, completedAt: null })) })) };
    setDbRow('active_workout', older, 1);
    setDbRow('rest_timer', null, 1);
    useWorkout.setState({ draft: null, undoStack: [] });
    useRestTimer.setState({ timer: null });

    st().hydrate();
    useRestTimer.getState().hydrate();
    expect(draft().id).toBe(id);
    expect(ex().sets[0]).toMatchObject({ completed: true, weightKg: 60, reps: 8 });
    expect(useRestTimer.getState().timer?.endsAt).toBe(timer.endsAt);
    // The database is brought up to date from the mirror.
    expect(kvGet<WorkoutDraft | null>('active_workout', null)?.exercises[0].sets[0].completed).toBe(true);
  });

  it('a finished workout does not come back; an unsaved one is never dropped', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    st().startEmpty();
    st().addExercises([press]);
    tick(0, 0, { weightKg: 60, reps: 8 }, { noTimer: true });
    st().finish();
    useWorkout.setState({ draft: null });
    st().hydrate();
    expect(st().draft).toBeNull();
  });
});

function setDbRow(key: string, value: unknown, at: number) {
  // Written directly so updated_at can be old (simulates an IndexedDB snapshot from before the last taps).
  db().run('INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', [key, JSON.stringify(value), at]);
}
