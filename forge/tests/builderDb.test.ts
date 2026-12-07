/**
 * Workout builder against the real database: the Incline MTS Press example survives a save and
 * reload in pounds, variations keep the structure and never touch history, duplication makes
 * new ids, and the last performance shown next to targets comes from history.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { bulkEditSets, materializeDefaults, parseRepTarget, setLines, setWarmupCount, setWorkingSetCount } from '@/core/training/builder';
import { fromKg, toKg } from '@/core/units';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { saveEquipment, saveGym } from '@/db/repos/gyms';
import { duplicateTemplate, getTemplate, listVariants, saveTemplate, type Template } from '@/db/repos/templates';
import { exerciseFromLibrary, lastPerformance, machineById, machineSetup } from '@/features/builder/data';
import { createVariation, duplicateWorkout } from '@/features/builder/variants';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
});

type Draft = Omit<Template, 'id' | 'position' | 'lastUsedAt' | 'archived'> & { id?: string };

function mtsWorkout(equipmentId: string | null = null): Draft {
  const defaults = { restSec: 180, repMin: 6, repMax: 8, targetRir: 1, workingSets: 2, warmupSets: 1 };
  let e = exerciseFromLibrary('incline-press-mts', defaults)!;
  e = { ...e, loadType: 'per_side', equipmentId, sets: setWorkingSetCount(setWarmupCount(e.sets, 1), 2) };
  const [w1, w2] = e.sets.filter((s) => s.setType !== 'warmup');
  e = { ...e, sets: bulkEditSets(e.sets, 'working', { weightKg: toKg(70, 'lb'), reps: parseRepTarget('6–8')! }) };
  e = { ...e, sets: bulkEditSets(e.sets, 'warmup', { weightKg: toKg(40, 'lb'), reps: parseRepTarget('10')! }) };
  e = { ...e, sets: bulkEditSets(bulkEditSets(e.sets, [w1!.id], { rir: 1 }), [w2!.id], { rir: 0 }) };
  const raise = exerciseFromLibrary('lateral-raise-selectorized', defaults)!;
  return { name: 'Push', folderId: null, notes: null, warmupNotes: null, color: null, defaults, exercises: materializeDefaults([e, raise], defaults) };
}

const count = (table: string) => db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n;
const historySnapshot = () => ({
  sessions: db().all('SELECT * FROM workout_sessions ORDER BY id'),
  logs: db().all('SELECT * FROM exercise_logs ORDER BY id'),
  sets: db().all('SELECT * FROM sets ORDER BY id'),
});

describe('building the Incline MTS Press example', () => {
  it('saves and reloads exactly: 40 lb × 10 warm-up, two sets of 70 lb per side × 6–8 at 1 and 0 RIR, 3:00 rest', () => {
    const id = saveTemplate(mtsWorkout());
    const t = getTemplate(id)!;
    const e = t.exercises[0]!;
    expect(e).toMatchObject({ exerciseId: 'incline-press-mts', loadType: 'per_side', restSec: 180, repMin: 6, repMax: 8, targetRir: 1, slot: 'upper_chest_press' });
    expect(e.sets.map((s) => fromKg(s.targetWeightKg!, 'lb'))).toEqual([expect.closeTo(40, 9), expect.closeTo(70, 9), expect.closeTo(70, 9)]);
    expect(setLines(e, 'per_side', 'lb', t.defaults).map((l) => `${l.label}: ${l.text}`)).toEqual(['Warm-up: 40 lb per side × 10', 'Set 1: 70 lb per side × 6–8 at 1 RIR', 'Set 2: 70 lb per side × 6–8 at 0 RIR']);
    expect(t.defaults).toEqual({ restSec: 180, repMin: 6, repMax: 8, targetRir: 1, workingSets: 2, warmupSets: 1 });
    // The second exercise inherited every default.
    expect(t.exercises[1]).toMatchObject({ restSec: 180, repMin: 6, repMax: 8, targetRir: 1 });
    expect(t.exercises[1]!.sets.map((s) => s.setType)).toEqual(['warmup', 'normal', 'normal']);
  });

  it('shows the last performance from history, on the same machine', () => {
    const gym = saveGym({ name: 'Home gym' });
    const mts = saveEquipment({ name: 'MTS Incline', gym_id: gym, kind: 'machine', brand: 'Hammer Strength' });
    logSession({
      date: '2026-12-01',
      gymId: gym,
      exercises: [
        {
          id: 'incline-press-mts',
          loadType: 'per_side',
          equipmentId: mts,
          sets: [
            { w: toKg(40, 'lb'), r: 10, type: 'warmup' },
            { w: toKg(70, 'lb'), r: 8 },
            { w: toKg(70, 'lb'), r: 7 },
          ],
        },
      ],
    });
    const last = lastPerformance('incline-press-mts', mts, gym)!;
    expect(last.match).toBe('machine');
    expect(fromKg(last.top!.weightKg!, 'lb')).toBeCloseTo(70, 6);
    expect(last.top!.reps).toBe(8);
    expect(machineById(mts)).toMatchObject({ name: 'MTS Incline', gymName: 'Home gym' });
    expect(machineSetup('incline-press-mts', machineById(mts)!)).toEqual([]);
    expect(lastPerformance('lateral-raise-selectorized', null, gym)).toBeNull();
  });
});

describe('variations', () => {
  it('keep the structure, label the original A and leave history untouched', () => {
    const gym = saveGym({ name: 'Home gym' });
    const mts = saveEquipment({ name: 'MTS Incline', gym_id: gym, kind: 'machine' });
    const id = saveTemplate(mtsWorkout(mts));
    logSession({ date: '2026-12-01', name: 'Push', templateId: id, exercises: [{ id: 'incline-press-mts', loadType: 'per_side', equipmentId: mts, sets: [{ w: toKg(70, 'lb'), r: 8 }] }] });
    const before = historySnapshot();
    const templatesBefore = count('workout_templates');

    const same = createVariation(id, { mode: 'same' })!;
    expect(same).toMatchObject({ label: 'B', name: 'Push B', originalLabel: 'A', originalName: 'Push A' });
    const a = getTemplate(id)!;
    const b = getTemplate(same.id)!;
    expect(a).toMatchObject({ name: 'Push A', variantLabel: 'A' });
    expect(b.variantGroup).toBe(a.variantGroup);
    expect(b.variantLabel).toBe('B');
    expect(b.exercises.map((e) => e.exerciseId)).toEqual(a.exercises.map((e) => e.exerciseId));
    // Same machine: performance stays tracked per machine.
    expect(b.exercises[0]!.equipmentId).toBe(mts);
    expect(b.exercises[0]!.id).not.toBe(a.exercises[0]!.id);
    expect(b.defaults).toEqual(a.defaults);
    // The original's exercises are unchanged.
    expect(a.exercises[0]!.sets.map((s) => s.targetWeightKg)).toEqual(getTemplate(id)!.exercises[0]!.sets.map((s) => s.targetWeightKg));

    const free = createVariation(id, { mode: 'swap', focus: 'free_weights' })!;
    expect(free).toMatchObject({ label: 'C', name: 'Push C' });
    const c = getTemplate(free.id)!;
    expect(c.exercises).toHaveLength(2);
    expect(c.exercises[0]!.slot).toBe('upper_chest_press');
    expect(c.exercises[0]!.exerciseId).not.toBe('incline-press-mts');
    expect(c.exercises[0]!.equipmentId).toBeNull();
    expect(c.exercises[0]!.sets.map((s) => [s.setType, s.targetRir])).toEqual(a.exercises[0]!.sets.map((s) => [s.setType, s.targetRir]));
    expect(listVariants(a.variantGroup!).map((v) => v.variant_label)).toEqual(['A', 'B', 'C']);

    expect(count('workout_templates')).toBe(templatesBefore + 2);
    expect(historySnapshot()).toEqual(before);
  });
});

describe('duplication', () => {
  it('a duplicated workout gets new ids for itself, its exercises and its sets', () => {
    const id = saveTemplate(mtsWorkout());
    const copy = duplicateTemplate(id)!;
    const a = getTemplate(id)!;
    const b = getTemplate(copy)!;
    expect(copy).not.toBe(id);
    const ids = (t: Template) => [...t.exercises.map((e) => e.id), ...t.exercises.flatMap((e) => e.sets.map((s) => s.id))];
    expect(ids(b).filter((x) => ids(a).includes(x))).toEqual([]);
    expect(b.exercises.map((e) => e.exerciseId)).toEqual(a.exercises.map((e) => e.exerciseId));
  });

  it('the builder copy is independent: new ids, same targets, not part of the variation group', () => {
    const id = saveTemplate(mtsWorkout());
    const b = createVariation(id, { mode: 'same' })!;
    const before = historySnapshot();
    const copyId = duplicateWorkout(b.id)!;
    const src = getTemplate(b.id)!;
    const copy = getTemplate(copyId)!;
    expect(copy.name).toBe('Push B (copy)');
    expect(copy.variantGroup ?? null).toBeNull();
    expect(copy.variantLabel ?? null).toBeNull();
    expect(copy.defaults).toEqual(src.defaults);
    const ids = (t: Template) => [...t.exercises.map((e) => e.id), ...t.exercises.flatMap((e) => e.sets.map((s) => s.id))];
    expect(ids(copy).filter((x) => ids(src).includes(x))).toEqual([]);
    const targets = (t: Template) => t.exercises.map((e) => [e.exerciseId, e.equipmentId ?? null, e.sets.map((s) => [s.setType, s.targetWeightKg, s.repMin ?? null, s.repMax ?? null, s.targetRir])]);
    expect(targets(copy)).toEqual(targets(src));
    expect(listVariants(src.variantGroup!).map((v) => v.variant_label)).toEqual(['A', 'B']);
    expect(historySnapshot()).toEqual(before);
  });
});
