/**
 * Starting a saved workout carries the builder's per-set plan into the workout screen: the
 * Incline MTS Press example keeps its 40 lb × 10 warm-up and two sets of 70 lb per side × 6–8 at
 * 1 and 0 RIR, the chosen machine is used, and the plan reads separately from history.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { bulkEditSets, materializeDefaults, parseRepTarget, setWarmupCount, setWorkingSetCount } from '@/core/training/builder';
import { fromKg, toKg } from '@/core/units';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { saveEquipment, saveGym } from '@/db/repos/gyms';
import { getPreferences } from '@/db/repos/settings';
import { saveTemplate } from '@/db/repos/templates';
import { exerciseFromLibrary } from '@/features/builder/data';
import { draftFromTemplate } from '@/features/workout/build';
import { hasPlan, planLines } from '@/features/workout/plan';

import { freshDb } from './helpers/db';

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
});

function saveMts(equipmentId: string | null, tempo: string | null = null) {
  const defaults = { restSec: 180, repMin: 6, repMax: 8, targetRir: 1, workingSets: 2, warmupSets: 1 };
  let e = exerciseFromLibrary('incline-press-mts', defaults)!;
  e = { ...e, loadType: 'per_side', equipmentId, tempo, sets: setWorkingSetCount(setWarmupCount(e.sets, 1), 2) };
  const [w1, w2] = e.sets.filter((s) => s.setType !== 'warmup');
  e = { ...e, sets: bulkEditSets(e.sets, 'working', { weightKg: toKg(70, 'lb'), reps: parseRepTarget('6–8')! }) };
  e = { ...e, sets: bulkEditSets(e.sets, 'warmup', { weightKg: toKg(40, 'lb'), reps: parseRepTarget('10')! }) };
  e = { ...e, sets: bulkEditSets(bulkEditSets(e.sets, [w1!.id], { rir: 1 }), [w2!.id], { rir: 0 }) };
  return saveTemplate({ name: 'Push', folderId: null, notes: null, warmupNotes: null, color: null, defaults, exercises: materializeDefaults([e], defaults) });
}

describe('starting a saved workout', () => {
  it('keeps each set’s weight, rep range and effort as the plan', () => {
    const id = saveMts(null, '3-1-1-0');
    const d = draftFromTemplate(id, { gymId: null, prefs: { ...getPreferences(), unit_weight: 'lb' } })!;
    const ex = d.exercises[0]!;
    expect(ex.restSec).toBe(180);
    expect(ex.sets.map((s) => s.setType)).toEqual(['warmup', 'normal', 'normal']);
    expect(ex.sets.map((s) => Math.round(fromKg(s.targetWeightKg!, 'lb')))).toEqual([40, 70, 70]);
    expect(ex.sets.slice(1).map((s) => [s.targetRepMin, s.targetRepMax, s.targetRir])).toEqual([
      [6, 8, 1],
      [6, 8, 0],
    ]);
    // Planned effort is never pre-filled as if it had been done.
    expect(ex.sets.every((s) => s.rir == null && s.reps == null && s.weightKg == null && !s.completed)).toBe(true);
    // A suggested rep count, if any, stays inside the set's own range.
    for (const s of ex.sets.slice(1)) if (s.targetReps != null) expect(s.targetReps).toBeGreaterThanOrEqual(6), expect(s.targetReps).toBeLessThanOrEqual(8);
    expect(hasPlan(ex)).toBe(true);
    expect(planLines(ex, 'lb')).toEqual(['Warm-up: 40 lb per side × 10', 'Set 1: 70 lb per side × 6–8 at 1 RIR', 'Set 2: 70 lb per side × 6–8 at 0 RIR', 'Tempo 3-1-1-0']);
  });

  it('uses the machine chosen in the saved workout when it belongs to this gym', () => {
    const gymId = saveGym({ name: 'Home gym' });
    const machine = saveEquipment({ gym_id: gymId, name: 'MTS incline' });
    const id = saveMts(machine);
    const d = draftFromTemplate(id, { gymId, prefs: getPreferences() })!;
    expect(d.exercises[0]!.equipmentId).toBe(machine);
    // At another gym that machine isn't there, so the workout falls back to none.
    const other = saveGym({ name: 'Other gym' });
    expect(draftFromTemplate(id, { gymId: other, prefs: getPreferences() })!.exercises[0]!.equipmentId).toBeNull();
  });

  it('shows no plan box for workouts without per-set targets', () => {
    const defaults = {};
    const e = exerciseFromLibrary('incline-press-mts', defaults)!;
    const plain = { ...e, sets: e.sets.map((s) => ({ ...s, repMin: null, repMax: null, targetRir: null, targetRpe: null })), tempo: null };
    const id = saveTemplate({ name: 'Plain', folderId: null, notes: null, warmupNotes: null, color: null, exercises: [plain] });
    const d = draftFromTemplate(id, { gymId: null, prefs: getPreferences() })!;
    expect(hasPlan(d.exercises[0]!)).toBe(false);
    expect(planLines(d.exercises[0]!, 'kg')).toEqual([]);
  });
});
