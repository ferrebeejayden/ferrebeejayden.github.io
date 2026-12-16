/**
 * The active workout: opt-in suggestions (sets default to last time; "Use" fills the remaining
 * working sets and can be undone; "Not today" hides it), every set type and tracking style saved
 * as logged, per-set rest, and draft writes batched while typing but flushed on the way out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import type { TrackingMetric, LoadType, EquipmentType } from '@/core/types';
import { canUseSuggestion, setDefaults, type DraftExercise, type DraftSet } from '@/core/workout';
import { kvGet } from '@/db/helpers';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { getSession } from '@/db/repos/sessions';
import { useRestTimer } from '@/state/timer';
import { filledSet, flushDraft, hasPendingDraftWrite, PERSIST_DEBOUNCE_MS, registerDraftFlush, useWorkout } from '@/state/workout';

import { freshDb } from './helpers/db';

const w = () => useWorkout.getState();
const exAt = (i = 0) => w().draft!.exercises[i];
const mk = (name: string, metric: TrackingMetric, loadType: LoadType, equipment: EquipmentType = 'bodyweight', extra: Record<string, unknown> = {}) =>
  saveCustomExercise({ name, primary: ['chest'], equipment, metric, loadType, mechanic: 'isolation', repMin: 8, repMax: 12, ...extra });

/** Logs one finished workout with the given sets for one exercise. */
function logOnce(exerciseId: string, sets: Partial<DraftSet>[]) {
  w().startEmpty('Past');
  w().addExercises([exerciseId]);
  const e = exAt();
  const extra = sets.length - e.sets.length;
  for (let i = 0; i < extra; i++) w().addSet(e.id);
  for (let i = exAt().sets.length - 1; i >= sets.length; i--) w().removeSet(e.id, exAt().sets[i].id);
  exAt().sets.forEach((s, i) => {
    w().updateSet(e.id, s.id, sets[i]);
    expect(w().completeSet(e.id, s.id, { noTimer: true })).toBe(true);
  });
  expect(w().finish()).not.toBeNull();
}

beforeEach(async () => {
  await freshDb();
  invalidateExerciseIndex();
  useWorkout.setState({ draft: null, undoStack: [] });
  useRestTimer.setState({ timer: null });
});

describe('suggestions: more weight is opt-in, the rest is today’s target', () => {
  // Revised in 1.6. Every case used to assert that the sets kept last time's numbers until
  // "Use", so the card said "Try 11 reps" while the rows showed 10. Now the card and the rows
  // agree: a suggestion that keeps the load (more reps, time or distance) is today's target, and
  // only one that adds weight waits for "Use".
  type Field = 'weightKg' | 'reps' | 'durationSec' | 'distanceM';
  const cases: { name: string; metric: TrackingMetric; loadType: LoadType; equipment?: EquipmentType; last: Partial<DraftSet>[]; check: Field[]; up: Field }[] = [
    { name: 'Press', metric: 'weight_reps', loadType: 'total', equipment: 'machine_selectorized', last: [{ weightKg: 60, reps: 12, rir: 2 }, { weightKg: 60, reps: 12, rir: 2 }], check: ['weightKg', 'reps'], up: 'weightKg' },
    { name: 'Push-ups', metric: 'reps_only', loadType: 'none', last: [{ reps: 10 }, { reps: 9 }], check: ['reps'], up: 'reps' },
    { name: 'Plank', metric: 'duration', loadType: 'none', last: [{ durationSec: 30 }, { durationSec: 30 }], check: ['durationSec'], up: 'durationSec' },
    { name: 'Carry', metric: 'weight_distance', loadType: 'total', equipment: 'kettlebell', last: [{ weightKg: 32, distanceM: 400 }, { weightKg: 32, distanceM: 400 }], check: ['weightKg', 'distanceM'], up: 'distanceM' },
  ];
  const suggested = (g: NonNullable<DraftExercise['suggestion']>, k: Field) => (k === 'reps' ? g.targetReps : g[k]) ?? null;

  it('weight_reps: without "Use" the sets never default above last time; "Use" fills them', () => {
    const c = cases[0];
    const id = mk(c.name, c.metric, c.loadType, c.equipment);
    logOnce(id, c.last);
    w().startEmpty('Today');
    w().addExercises([id]);
    const e = exAt();
    expect(e.suggestion).toMatchObject({ optIn: true });
    // The suggestion asks for more weight than last time…
    const target = suggested(e.suggestion!, c.up)!;
    expect(target).toBeGreaterThan(Math.max(...c.last.map((s) => (s[c.up] as number) ?? 0)));
    expect(e.suggestionStatus ?? null).toBeNull();
    for (let i = 0; i < e.sets.length; i++) {
      const f = filledSet(e, i);
      for (const k of c.check) {
        const lastMax = Math.max(...c.last.map((s) => (s[k] as number) ?? 0));
        expect(f[k] as number | null).not.toBeNull();
        expect(f[k] as number).toBeLessThanOrEqual(lastMax);
      }
    }
    // One tap per set still works and records last time's numbers.
    expect(w().completeSet(e.id, e.sets[0].id, { noTimer: true })).toBe(true);
    for (const k of c.check) expect(exAt().sets[0][k]).toBe(c.last[0][k]);
    // "Use" fills the rest (never the ticked set).
    expect(canUseSuggestion(exAt())).toBe(true);
    w().acceptSuggestion(e.id);
    const used = exAt();
    expect(used.suggestionStatus).toBe('used');
    for (const k of c.check) expect(used.sets[0][k]).toBe(c.last[0][k]);
    expect(used.sets.length).toBeGreaterThan(1);
    expect(filledSet(used, 1)[c.up]).toBeCloseTo(target, 5);
  });

  for (const c of cases.slice(1)) {
    it(`${c.metric}: the suggestion keeps the load, so every set shows it; "Not today" goes back to last time`, () => {
      const id = mk(c.name, c.metric, c.loadType, c.equipment);
      logOnce(id, c.last);
      w().startEmpty('Today');
      w().addExercises([id]);
      const e = exAt();
      expect(e.suggestion).toMatchObject({ optIn: false });
      const target = suggested(e.suggestion!, c.up)!;
      expect(target).toBeGreaterThan(Math.max(...c.last.map((s) => (s[c.up] as number) ?? 0)));
      // Rows and dock show the suggestion; nothing to "Use"; nothing written into the sets.
      for (let i = 0; i < e.sets.length; i++) expect(filledSet(e, i)[c.up]).toBeCloseTo(target, 5);
      expect(canUseSuggestion(e)).toBe(false);
      expect(e.sets.every((s) => s.targetReps == null && s.targetDurationSec == null && s.targetDistanceM == null)).toBe(true);
      // Load never goes above last time.
      if (c.check.includes('weightKg')) for (let i = 0; i < e.sets.length; i++) expect(filledSet(e, i).weightKg).toBe(c.last[0].weightKg);
      // One tap records today's target.
      expect(w().completeSet(e.id, e.sets[0].id, { noTimer: true })).toBe(true);
      expect(exAt().sets[0][c.up]).toBeCloseTo(target, 5);
      // "Not today": the sets left go back to last time's numbers; the ticked one stays.
      w().dismissSuggestion(e.id);
      const lastMax = Math.max(...c.last.map((s) => (s[c.up] as number) ?? 0));
      for (let i = 1; i < exAt().sets.length; i++) expect(filledSet(exAt(), i)[c.up] as number).toBeLessThanOrEqual(lastMax);
      expect(exAt().sets[0][c.up]).toBeCloseTo(target, 5);
    });
  }

  it('"Not today" hides it for this workout and changes nothing; undo brings it back', () => {
    const id = mk('Press', 'weight_reps', 'total', 'machine_selectorized');
    logOnce(id, [{ weightKg: 60, reps: 12, rir: 2 }, { weightKg: 60, reps: 12, rir: 2 }]);
    w().startEmpty('Today');
    w().addExercises([id]);
    const before = exAt().sets.map((s) => [s.targetWeightKg, s.targetReps]);
    w().dismissSuggestion(exAt().id);
    expect(exAt().suggestionStatus).toBe('dismissed');
    expect(exAt().sets.map((s) => [s.targetWeightKg, s.targetReps])).toEqual(before);
    w().undo();
    expect(exAt().suggestionStatus ?? null).toBeNull();
  });

  it('"Use" is undoable and leaves warm-ups alone', () => {
    const id = mk('Press', 'weight_reps', 'total', 'machine_selectorized');
    logOnce(id, [{ weightKg: 60, reps: 12, rir: 2 }, { weightKg: 60, reps: 12, rir: 2 }]);
    w().startEmpty('Today');
    w().addExercises([id]);
    const e = exAt();
    w().addSet(e.id, 'warmup');
    const warm = exAt().sets.find((s) => s.setType === 'warmup')!;
    const targets = exAt().sets.map((s) => [s.id, s.targetWeightKg, s.targetReps]);
    w().acceptSuggestion(e.id);
    expect(exAt().sets.find((s) => s.id === warm.id)!.targetWeightKg).toBe(warm.targetWeightKg);
    const g = exAt().suggestion!.weightKg!;
    expect(g).toBeGreaterThan(60);
    expect(exAt().sets.filter((s) => s.setType === 'normal').every((s) => s.targetWeightKg === g)).toBe(true);
    // The undo button on the banner.
    w().revertSuggestion(e.id);
    expect(exAt().sets.map((s) => [s.id, s.targetWeightKg, s.targetReps])).toEqual(targets);
    expect(exAt().suggestionStatus ?? null).toBeNull();
    // The header undo works too.
    w().acceptSuggestion(e.id);
    w().undo();
    expect(exAt().sets.map((s) => [s.id, s.targetWeightKg, s.targetReps])).toEqual(targets);
  });

  it('"Make it harder" has nothing to fill', () => {
    const id = mk('Push-ups', 'reps_only', 'none');
    logOnce(id, [{ reps: 12 }, { reps: 12 }]);
    w().startEmpty('Today');
    w().addExercises([id]);
    expect(exAt().suggestion).toMatchObject({ action: 'harder', alternatives: true });
    expect(canUseSuggestion(exAt())).toBe(false);
    w().acceptSuggestion(exAt().id);
    expect(exAt().suggestionStatus ?? null).toBeNull();
    // Defaults are still last time's.
    expect(setDefaults(exAt(), 0).reps).toBe(12);
  });
});

describe('every set type and tracking style is saved as logged', () => {
  it('warm-up, working, drop, failure, AMRAP, supersets, bodyweight, assisted, weighted bodyweight, unilateral, time and distance', () => {
    const bench = mk('Bench', 'weight_reps', 'total', 'barbell');
    const curl = mk('Curl', 'weight_reps', 'per_side', 'dumbbell');
    const pushdown = mk('Pushdown', 'weight_reps', 'stack', 'cable');
    const pushup = mk('Push-up', 'reps_only', 'none');
    const assisted = mk('Assisted pull-up', 'weight_reps', 'assisted', 'assisted_machine');
    const dip = mk('Dip', 'weight_reps', 'bodyweight_added');
    const lunge = mk('Lunge', 'weight_reps', 'per_side', 'dumbbell', { unilateral: true });
    const plank = mk('Plank', 'duration', 'none');
    const carry = mk('Carry', 'weight_distance', 'total', 'kettlebell');
    const run = mk('Run', 'distance_duration', 'none', 'other');
    w().startEmpty('Everything');
    w().addExercises([bench, curl, pushdown, pushup, assisted, dip, lunge, plank, carry, run]);
    const ids = w().draft!.exercises.map((e) => e.id);
    const set = (i: number, k: number, patch: Partial<DraftSet>) => {
      const e = exAt(i);
      while (exAt(i).sets.length <= k) w().addSet(e.id);
      w().updateSet(e.id, exAt(i).sets[k].id, patch);
      expect(w().completeSet(e.id, exAt(i).sets[k].id, { noTimer: true })).toBe(true);
    };
    // Bench: warm-up, working, failure (one tap), drop, AMRAP.
    const b = exAt(0);
    w().addSet(b.id, 'warmup');
    set(0, 0, { weightKg: 20, reps: 10 });
    set(0, 1, { weightKg: 60, reps: 8, rir: 2 });
    set(0, 2, { weightKg: 60, reps: 7 });
    w().setEffort(b.id, exAt(0).sets[2].id, 'failure');
    w().addSet(b.id, 'drop');
    set(0, 4, { weightKg: 40, reps: 10 });
    w().addSet(b.id, 'amrap');
    set(0, 5, { weightKg: 50, reps: 14 });
    w().removeSet(b.id, exAt(0).sets[3].id); // the unticked planned set
    // Curl + pushdown as a superset.
    w().linkSuperset(ids[1]);
    set(1, 0, { weightKg: 12, reps: 12 });
    set(2, 0, { weightKg: 30, reps: 12 });
    // Bodyweight, assisted, weighted and unweighted dips.
    set(3, 0, { reps: 15 });
    set(4, 0, { weightKg: 30, reps: 8 });
    // Weight is optional on weighted bodyweight work: no added load, then +10 kg.
    set(5, 0, { reps: 10 });
    set(5, 1, { weightKg: 10, reps: 8 });
    // Unilateral: left and right separately.
    w().setSplitSides(ids[6], true);
    set(6, 0, { weightKg: 20, leftReps: 10, rightReps: 9 });
    // Time and distance.
    set(7, 0, { durationSec: 45 });
    set(8, 0, { weightKg: 32, distanceM: 40 });
    set(9, 0, { distanceM: 5000, durationSec: 1500 });

    const res = w().finish()!;
    const s = getSession(res.sessionId)!;
    const log = (exerciseId: string) => s.logs.find((l) => l.exercise_id === exerciseId)!;
    const rows = (exerciseId: string) => log(exerciseId).sets.map((x) => ({ t: x.set_type, w: x.weight_kg, r: x.reps, rir: x.rir }));
    expect(rows(bench)).toEqual([
      { t: 'warmup', w: 20, r: 10, rir: null },
      { t: 'normal', w: 60, r: 8, rir: 2 },
      { t: 'failure', w: 60, r: 7, rir: 0 },
      { t: 'drop', w: 40, r: 10, rir: null },
      { t: 'amrap', w: 50, r: 14, rir: null },
    ]);
    expect(log(curl).superset_group).not.toBeNull();
    expect(log(curl).superset_group).toBe(log(pushdown).superset_group);
    expect(log(bench).superset_group).toBeNull();
    expect(log(pushup).sets[0]).toMatchObject({ weight_kg: null, reps: 15 });
    expect(log(assisted)).toMatchObject({ load_type: 'assisted' });
    expect(log(assisted).sets[0]).toMatchObject({ weight_kg: 30, reps: 8 });
    expect(log(dip).sets.map((x) => [x.weight_kg, x.reps])).toEqual([
      [null, 10],
      [10, 8],
    ]);
    expect(log(lunge).sets[0]).toMatchObject({ weight_kg: 20, left_reps: 10, right_reps: 9, reps: 9 });
    expect(log(plank).sets[0]).toMatchObject({ duration_sec: 45, reps: null });
    expect(log(carry).sets[0]).toMatchObject({ weight_kg: 32, distance_m: 40 });
    expect(log(run).sets[0]).toMatchObject({ distance_m: 5000, duration_sec: 1500 });
  });
});

describe('rest after one set', () => {
  it('a set’s own rest wins over the exercise’s', () => {
    const id = mk('Press', 'weight_reps', 'total', 'machine_selectorized', { restSec: 120 });
    w().startEmpty();
    w().addExercises([id]);
    const e = exAt();
    w().updateSet(e.id, e.sets[0].id, { weightKg: 50, reps: 10, restAfterSec: 45 });
    w().completeSet(e.id, e.sets[0].id);
    expect(useRestTimer.getState().timer?.durationSec).toBe(45);
    w().updateSet(e.id, e.sets[1].id, { weightKg: 50, reps: 10 });
    w().completeSet(e.id, e.sets[1].id);
    expect(useRestTimer.getState().timer?.durationSec).not.toBe(45);
  });
});

describe('draft writes', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const stored = () => kvGet<{ exercises: { sets: { reps: number | null }[] }[] } | null>('active_workout', null);

  it('typing is written within 250 ms (not pushed back), ticks at once', () => {
    vi.useFakeTimers();
    const id = mk('Press', 'weight_reps', 'total', 'machine_selectorized');
    w().startEmpty();
    w().addExercises([id]);
    const e = exAt();
    w().updateSet(e.id, e.sets[0].id, { reps: 1 });
    expect(hasPendingDraftWrite()).toBe(true);
    expect(stored()!.exercises[0].sets[0].reps).toBeNull();
    vi.advanceTimersByTime(200);
    w().updateSet(e.id, e.sets[0].id, { reps: 12 });
    vi.advanceTimersByTime(PERSIST_DEBOUNCE_MS - 200 - 1);
    expect(stored()!.exercises[0].sets[0].reps).toBeNull();
    vi.advanceTimersByTime(1);
    expect(hasPendingDraftWrite()).toBe(false);
    expect(stored()!.exercises[0].sets[0].reps).toBe(12);
    // A tick is written straight away.
    w().updateSet(e.id, e.sets[0].id, { weightKg: 50 });
    w().completeSet(e.id, e.sets[0].id, { noTimer: true });
    expect(hasPendingDraftWrite()).toBe(false);
    expect(kvGet<{ exercises: { sets: { completed: boolean; weightKg: number }[] }[] }>('active_workout', null as never).exercises[0].sets[0]).toMatchObject({ completed: true, weightKg: 50 });
  });

  it('flushDraft writes a pending change now', () => {
    vi.useFakeTimers();
    const id = mk('Press', 'weight_reps', 'total', 'machine_selectorized');
    w().startEmpty();
    w().addExercises([id]);
    const e = exAt();
    w().updateSet(e.id, e.sets[0].id, { reps: 7 });
    flushDraft();
    expect(hasPendingDraftWrite()).toBe(false);
    expect(stored()!.exercises[0].sets[0].reps).toBe(7);
    flushDraft(); // nothing pending: harmless
  });

  it('page hide, unload, freeze and a hidden tab flush; a visible tab does not', () => {
    vi.useFakeTimers();
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const off = registerDraftFlush(win, doc);
    const id = mk('Press', 'weight_reps', 'total', 'machine_selectorized');
    w().startEmpty();
    w().addExercises([id]);
    const e = exAt();
    let n = 0;
    const type = () => w().updateSet(e.id, e.sets[0].id, { reps: ++n });
    type();
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(hasPendingDraftWrite()).toBe(true);
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(hasPendingDraftWrite()).toBe(false);
    expect(stored()!.exercises[0].sets[0].reps).toBe(n);
    for (const [target, ev] of [
      [win, 'pagehide'],
      [win, 'beforeunload'],
      [doc, 'freeze'],
    ] as const) {
      type();
      expect(hasPendingDraftWrite()).toBe(true);
      target.dispatchEvent(new Event(ev));
      expect(hasPendingDraftWrite()).toBe(false);
      expect(stored()!.exercises[0].sets[0].reps).toBe(n);
    }
    off();
    type();
    win.dispatchEvent(new Event('pagehide'));
    expect(hasPendingDraftWrite()).toBe(true);
    vi.advanceTimersByTime(PERSIST_DEBOUNCE_MS);
    expect(stored()!.exercises[0].sets[0].reps).toBe(n);
  });

  it('finishing or discarding never leaves a stale typed write behind', () => {
    vi.useFakeTimers();
    const id = mk('Press', 'weight_reps', 'total', 'machine_selectorized');
    w().startEmpty();
    w().addExercises([id]);
    const e = exAt();
    w().updateSet(e.id, e.sets[0].id, { reps: 3 });
    w().discard();
    vi.advanceTimersByTime(PERSIST_DEBOUNCE_MS * 2);
    expect(kvGet('active_workout', null)).toBeNull();
  });
});
