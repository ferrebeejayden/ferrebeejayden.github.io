/**
 * Swapping an exercise mid-workout: the substitute takes the place's settings (sets, rep range,
 * rest, notes, slot), the routine's alternatives are offered first, "Only today" leaves the saved
 * workout alone, "Also change <workout>" changes its exercise in that place (weights cleared when
 * the equipment differs) and can be undone, logged sets stay with the exercise they were done on,
 * and "Update a saved workout" afterwards puts the swap into the replaced exercise's place.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import type { WorkoutDraft } from '@/core/workout';
import { kvSet } from '@/db/helpers';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { getTemplate, saveTemplate, type TemplateExercise } from '@/db/repos/templates';
import { previewWorkoutUpdate, updateWorkoutFromSession } from '@/features/summary/saveOptions';
import { preferredSwaps, restoreSavedWorkout, savedWorkoutFor, sessionSlots } from '@/features/workout/swap';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';

import { freshDb } from './helpers/db';

let bench: string;
let dbPress: string;
let smith: string;
let machine: string;
let row: string;
let tplId: string;

const te = (o: Partial<TemplateExercise> & Pick<TemplateExercise, 'id' | 'exerciseId' | 'name'>): TemplateExercise => ({
  supersetGroup: null,
  repMin: 6,
  repMax: 10,
  targetRir: 2,
  restSec: 150,
  loadType: null,
  progression: 'double',
  notes: null,
  alternatives: [],
  sets: [1, 2, 3].map((i) => ({ id: `${o.id}-s${i}`, setType: 'normal' as const, targetReps: 8, targetWeightKg: 60, targetRir: 2, targetDurationSec: null, targetDistanceM: null })),
  ...o,
});

const w = () => useWorkout.getState();
const draft = () => w().draft!;
const first = () => draft().exercises[0];
const tick = (exId: string, setId: string, weightKg: number, reps: number) => {
  w().updateSet(exId, setId, { weightKg, reps });
  w().completeSet(exId, setId, { noTimer: true });
};

beforeEach(async () => {
  await freshDb();
  bench = saveCustomExercise({ name: 'Test Bench Press', primary: ['chest'], equipment: 'barbell', mechanic: 'compound', loadType: 'total', repMin: 5, repMax: 8 });
  dbPress = saveCustomExercise({ name: 'Test Dumbbell Press', primary: ['chest'], equipment: 'dumbbell', mechanic: 'compound', loadType: 'per_side', repMin: 8, repMax: 12 });
  smith = saveCustomExercise({ name: 'Test Barbell Floor Press', primary: ['chest'], equipment: 'barbell', mechanic: 'compound', loadType: 'total' });
  machine = saveCustomExercise({ name: 'Test Chest Machine', primary: ['chest'], equipment: 'machine_selectorized', mechanic: 'compound', loadType: 'stack' });
  row = saveCustomExercise({ name: 'Test Cable Row', primary: ['lats'], equipment: 'cable', mechanic: 'compound', loadType: 'stack' });
  invalidateExerciseIndex();
  tplId = saveTemplate({
    folderId: null,
    name: 'Push A',
    notes: null,
    warmupNotes: null,
    color: null,
    exercises: [
      te({ id: 'te-bench', exerciseId: bench, name: 'Test Bench Press', notes: 'Brace hard', slot: 'chest_press', alternatives: [machine] }),
      te({ id: 'te-row', exerciseId: row, name: 'Test Cable Row', restSec: 90 }),
    ],
  });
  useWorkout.setState({ draft: null, undoStack: [] });
  useRestTimer.setState({ timer: null });
});

describe('a draft remembers its place in the saved workout', () => {
  it('carries the saved exercise id, slot and alternatives', () => {
    expect(w().startTemplate(tplId)).toBe(true);
    const e = first();
    expect(e).toMatchObject({ templateExerciseId: 'te-bench', slot: 'chest_press', alternatives: [machine] });
    expect(preferredSwaps(e)).toEqual([machine]);
    expect(savedWorkoutFor(draft(), e)).toEqual({ id: tplId, name: 'Push A' });
  });

  it('old drafts without these fields still load and swap', () => {
    w().startTemplate(tplId);
    const old = JSON.parse(JSON.stringify(draft())) as WorkoutDraft;
    for (const e of old.exercises) {
      const x = e as unknown as Record<string, unknown>;
      delete x.templateExerciseId;
      delete x.slot;
      delete x.alternatives;
      delete x.replaces;
      delete x.suggestionStatus;
      delete x.suggestionUndo;
    }
    kvSet('active_workout', old);
    useWorkout.setState({ draft: null, undoStack: [] });
    w().hydrate();
    const e = first();
    expect(e.exerciseId).toBe(bench);
    expect(preferredSwaps(e)).toEqual([]);
    expect(savedWorkoutFor(draft(), e)).toBeNull();
    // Without a place there is nothing to change in the saved workout: today only.
    expect(w().replaceExercise(e.id, dbPress, 'keep', 'workout')).toBeNull();
    expect(first().exerciseId).toBe(dbPress);
    expect(first().replaces).toEqual({ exerciseId: bench, name: 'Test Bench Press' });
    expect(getTemplate(tplId)!.exercises[0].exerciseId).toBe(bench);
  });
});

describe('swap for today', () => {
  it('the substitute takes the place’s sets, rep range, rest and notes; the saved workout is untouched', () => {
    w().startTemplate(tplId);
    const id = first().id;
    expect(w().replaceExercise(id, dbPress, 'keep', 'today')).toBeNull();
    const e = first();
    expect(e).toMatchObject({ exerciseId: dbPress, repMin: 6, repMax: 10, restSec: 150, notes: 'Brace hard', slot: 'chest_press', templateExerciseId: 'te-bench' });
    expect(e.sets).toHaveLength(3);
    // Weights belonged to the barbell; the dumbbell press starts from its own numbers.
    expect(e.sets.every((s) => s.targetWeightKg == null)).toBe(true);
    expect(e.replaces).toEqual({ exerciseId: bench, name: 'Test Bench Press' });
    // Both the routine's alternative and the original are offered when swapping again.
    expect(preferredSwaps(e).sort()).toEqual([bench, machine].sort());
    expect(getTemplate(tplId)!.exercises[0].exerciseId).toBe(bench);
  });

  it('swapping back clears "in place of"', () => {
    w().startTemplate(tplId);
    const id = first().id;
    w().replaceExercise(id, dbPress);
    w().replaceExercise(id, bench);
    expect(first().exerciseId).toBe(bench);
    expect(first().replaces ?? null).toBeNull();
  });

  it('logged sets stay with the exercise they were done on (keep), or move (move)', () => {
    w().startTemplate(tplId);
    let e = first();
    tick(e.id, e.sets[0].id, 60, 8);
    w().replaceExercise(e.id, dbPress, 'keep', 'today');
    const [kept, sub] = draft().exercises;
    expect(kept.exerciseId).toBe(bench);
    expect(kept.sets).toHaveLength(1);
    expect(kept.sets[0]).toMatchObject({ completed: true, weightKg: 60, reps: 8 });
    expect(sub.exerciseId).toBe(dbPress);
    expect(sub.sets.filter((s) => !s.completed)).toHaveLength(2);
    expect(sub.templateExerciseId).toBe('te-bench');

    w().undo();
    e = first();
    w().replaceExercise(e.id, dbPress, 'move', 'today');
    expect(draft().exercises).toHaveLength(2);
    expect(first().exerciseId).toBe(dbPress);
    expect(first().sets[0]).toMatchObject({ completed: true, weightKg: 60, reps: 8 });
  });
});

describe('also change the saved workout', () => {
  it('changes the exercise in its place, keeping sets, rep range, rest, notes and slot; clears weights when equipment differs; undoable', () => {
    w().startTemplate(tplId);
    const res = w().replaceExercise(first().id, dbPress, 'keep', 'workout');
    expect(res).toMatchObject({ templateId: tplId, name: 'Push A' });
    const t = getTemplate(tplId)!;
    expect(t.exercises.map((x) => x.id)).toEqual(['te-bench', 'te-row']);
    const x = t.exercises[0];
    expect(x).toMatchObject({ exerciseId: dbPress, name: 'Test Dumbbell Press', repMin: 6, repMax: 10, restSec: 150, notes: 'Brace hard', slot: 'chest_press', targetRir: 2 });
    expect(x.sets).toHaveLength(3);
    expect(x.sets.every((s) => s.targetWeightKg == null && s.targetReps === 8)).toBe(true);
    expect(x.alternatives.sort()).toEqual([bench, machine].sort());
    // The other exercise is untouched.
    expect(t.exercises[1]).toMatchObject({ exerciseId: row, restSec: 90 });
    // Undo from the toast puts the saved workout back.
    restoreSavedWorkout(res!.before);
    expect(getTemplate(tplId)!.exercises[0]).toMatchObject({ exerciseId: bench, name: 'Test Bench Press' });
    expect(getTemplate(tplId)!.exercises[0].sets.every((s) => s.targetWeightKg === 60)).toBe(true);
  });

  it('same equipment keeps the planned weights', () => {
    w().startTemplate(tplId);
    w().replaceExercise(first().id, smith, 'keep', 'workout');
    const x = getTemplate(tplId)!.exercises[0];
    expect(x.exerciseId).toBe(smith);
    expect(x.sets.every((s) => s.targetWeightKg === 60)).toBe(true);
  });

  it('never changes the saved workout while editing a past session', () => {
    w().startTemplate(tplId);
    useWorkout.setState({ meta: { mode: 'edit', lastAction: null } });
    expect(w().replaceExercise(first().id, dbPress, 'keep', 'workout')).toBeNull();
    expect(getTemplate(tplId)!.exercises[0].exerciseId).toBe(bench);
  });
});

describe('"Update a saved workout" after a swap', () => {
  it('puts the swap into the replaced exercise’s place instead of adding one and skipping the other', () => {
    w().startTemplate(tplId);
    const e = first();
    w().replaceExercise(e.id, dbPress, 'keep', 'today');
    const sub = first();
    for (const s of sub.sets) tick(sub.id, s.id, 25, 10);
    const r = draft().exercises[1];
    tick(r.id, r.sets[0].id, 50, 10);
    const res = w().finish()!;
    expect(sessionSlots(res.sessionId)).toMatchObject({ templateId: tplId, slots: { [sub.id]: 'te-bench', [r.id]: 'te-row' } });

    const p = previewWorkoutUpdate(tplId, res.sessionId)!;
    expect(p.swapped).toEqual(['Test Bench Press → Test Dumbbell Press']);
    expect(p.added).toEqual([]);
    expect(p.skipped).toEqual([]);
    expect(p.updated).toEqual(['Test Cable Row']);

    expect(updateWorkoutFromSession(tplId, res.sessionId)).toBe(true);
    const t = getTemplate(tplId)!;
    expect(t.exercises).toHaveLength(2);
    expect(t.exercises[0]).toMatchObject({ exerciseId: dbPress, repMin: 6, repMax: 10, restSec: 150, notes: 'Brace hard', slot: 'chest_press' });
    expect(t.exercises[0].alternatives).toContain(bench);
    expect(t.exercises[0].sets).toHaveLength(3);
    expect(t.exercises[1].exerciseId).toBe(row);
  });

  it('with sets on both the original and the substitute, the one with more working sets takes the place', () => {
    w().startTemplate(tplId);
    let e = first();
    tick(e.id, e.sets[0].id, 60, 8);
    w().replaceExercise(e.id, dbPress, 'keep', 'today');
    const sub = draft().exercises[1];
    for (const s of sub.sets) tick(sub.id, s.id, 25, 10);
    e = draft().exercises[0];
    const res = w().finish()!;
    const p = previewWorkoutUpdate(tplId, res.sessionId)!;
    expect(p.swapped).toEqual(['Test Bench Press → Test Dumbbell Press']);
    expect(p.added).toEqual([]);
    expect(p.skipped).toEqual(['Test Cable Row']);
    updateWorkoutFromSession(tplId, res.sessionId);
    const t = getTemplate(tplId)!;
    expect(t.exercises.map((x) => x.exerciseId)).toEqual([dbPress, row]);
    expect(e.exerciseId).toBe(bench);
  });

  it('a workout without a swap stores no places and updates as before', () => {
    w().startTemplate(tplId);
    const e = first();
    tick(e.id, e.sets[0].id, 62.5, 8);
    const res = w().finish()!;
    expect(sessionSlots(res.sessionId)).toBeNull();
    const p = previewWorkoutUpdate(tplId, res.sessionId)!;
    expect(p).toMatchObject({ updated: ['Test Bench Press'], swapped: [], added: [], skipped: ['Test Cable Row'] });
  });
});
