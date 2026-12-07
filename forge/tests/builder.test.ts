/**
 * Workout builder logic: defaults and what exercises inherit, set counts, per-set targets,
 * copying and bulk edits, effort scales, reordering, movement categories and A/B variations.
 */
import { describe, expect, it } from 'vitest';

import {
  applyDefaultsChange,
  applySetToWorking,
  blankSet,
  bulkEditSets,
  commonValue,
  convertEffort,
  countInherited,
  copySetAfter,
  dragShift,
  dragTargetIndex,
  duplicateExerciseIn,
  effective,
  effectiveEffort,
  groupedSetLines,
  isInherited,
  materializeDefaults,
  moveTo,
  newExercise,
  normalizeTempo,
  parseRepTarget,
  cleanRepInput,
  pastSetText,
  prescriptionFor,
  resetToDefault,
  setLabel,
  setLines,
  setTags,
  setTargetText,
  setWarmupCount,
  setWorkingSetCount,
  timesPerWeek,
  topPastSet,
  warmupCount,
  weightText,
  withNewIds,
  workingCount,
  type BuilderExercise,
  type BuilderSet,
} from '@/core/training/builder';
import { addSlotGroup, moveSlotGroup, removeSlotGroup, setSlotGroupCount, slotGroups, swapExercise, exerciseForSlot } from '@/core/training/builderSlots';
import { buildVariation, currentVariantLabel, nextVariantLabel, variantBaseName } from '@/core/training/builderVariants';
import { SLOTS, type MovementSlot } from '@/core/training/slots';
import type { EquipmentType } from '@/core/types';
import { fromKg, toKg } from '@/core/units';
import { exerciseLibrary } from '@/data/exercises/library';

const lib = exerciseLibrary();
const byId = new Map(lib.map((e) => [e.id, e]));
const equipmentOf = (id: string): EquipmentType | null => byId.get(id)?.equipment ?? null;
const nameOf = (id: string) => byId.get(id)?.name ?? null;

const set = (over: Partial<BuilderSet> = {}): BuilderSet => ({ ...blankSet(), ...over });
const ex = (over: Partial<BuilderExercise> = {}): BuilderExercise => ({
  ...newExercise({ exerciseId: 'incline-press-mts', name: 'Incline MTS Press' }, { repMin: 6, repMax: 8, targetRir: 1, restSec: 180, workingSets: 2, warmupSets: 0 }),
  ...over,
});

describe('the Incline MTS Press example', () => {
  // warm-up 40 lb per side × 10; set 1: 70 lb per side × 6–8 at 1 RIR; set 2: 70 lb per side × 6–8 at 0 RIR; rest 180 s.
  function build(): BuilderExercise {
    let e = ex({ loadType: 'per_side', restSec: 180, repMin: 6, repMax: 8, targetRir: 1 });
    e = { ...e, sets: setWorkingSetCount(e.sets, 2) };
    e = { ...e, sets: setWarmupCount(e.sets, 1) };
    e = { ...e, sets: bulkEditSets(e.sets, 'working', { weightKg: toKg(70, 'lb'), reps: parseRepTarget('6-8')! }) };
    e = { ...e, sets: bulkEditSets(e.sets, 'warmup', { weightKg: toKg(40, 'lb'), reps: parseRepTarget('10')! }) };
    const work = e.sets.filter((s) => s.setType !== 'warmup');
    e = { ...e, sets: bulkEditSets(e.sets, [work[0]!.id], { rir: 1 }) };
    e = { ...e, sets: bulkEditSets(e.sets, [work[1]!.id], { rir: 0 }) };
    return e;
  }

  it('is built with a few edits and reads back exactly', () => {
    const e = build();
    expect(e.sets.map((s) => s.setType)).toEqual(['warmup', 'normal', 'normal']);
    expect(setLines(e, 'per_side', 'lb').map((l) => `${l.label}: ${l.text}`)).toEqual(['Warm-up: 40 lb per side × 10', 'Set 1: 70 lb per side × 6–8 at 1 RIR', 'Set 2: 70 lb per side × 6–8 at 0 RIR']);
    expect(e.restSec).toBe(180);
  });

  it('stores kilograms that show as 40 and 70 lb again', () => {
    const e = build();
    expect(fromKg(e.sets[0]!.targetWeightKg!, 'lb')).toBeCloseTo(40, 9);
    expect(fromKg(e.sets[1]!.targetWeightKg!, 'lb')).toBeCloseTo(70, 9);
    expect(e.sets[1]!.targetWeightKg).toBeCloseTo(31.7514659, 6);
    // Shown in kg for someone who uses kg.
    expect(weightText(e.sets[1]!.targetWeightKg, 'per_side', 'kg')).toBe('31.75 kg per side');
  });
});

describe('defaults and overrides', () => {
  const d = { repMin: 8, repMax: 12, targetRir: 2, restSec: 120, workingSets: 3, warmupSets: 1 };

  it('treats empty or equal values as inherited and others as overrides', () => {
    const a = ex({ repMin: null, repMax: 12, targetRir: 1, restSec: null });
    expect(isInherited(a, d, 'repMin')).toBe(true);
    expect(isInherited(a, d, 'repMax')).toBe(true);
    expect(isInherited(a, d, 'targetRir')).toBe(false);
    expect(isInherited(a, d, 'restSec')).toBe(true);
    expect(effective(a, d, 'restSec')).toBe(120);
    expect(effective(a, {}, 'restSec', 90)).toBe(90);
    expect(isInherited(a, {}, 'repMin')).toBe(false);
    expect(resetToDefault(a, d, 'targetRir').targetRir).toBe(2);
  });

  it('changing a default updates inheriting exercises and keeps overrides', () => {
    const a = ex({ id: 'a', repMin: 8, repMax: 12, targetRir: 2, restSec: 120, sets: [set({ setType: 'warmup' }), set(), set(), set()] });
    const b = ex({ id: 'b', repMin: 5, repMax: 5, targetRir: 2, restSec: 240, sets: [set(), set(), set(), set(), set()] });
    const next = applyDefaultsChange([a, b], d, { ...d, repMin: 10, repMax: 15, restSec: 90, workingSets: 2, warmupSets: 2 });
    expect(next[0]).toMatchObject({ repMin: 10, repMax: 15, restSec: 90, targetRir: 2 });
    expect(workingCount(next[0]!.sets)).toBe(2);
    expect(warmupCount(next[0]!.sets)).toBe(2);
    expect(next[1]).toMatchObject({ repMin: 5, repMax: 5, restSec: 240 });
    expect(workingCount(next[1]!.sets)).toBe(5);
    expect(countInherited(next[0]!, { ...d, workingSets: 2 }, 'working')).toBe(true);
    expect(countInherited(next[1]!, { ...d, workingSets: 2 }, 'working')).toBe(false);
  });

  it('a new default range never leaves an exercise with min above max', () => {
    const a = ex({ repMin: 8, repMax: 20 });
    const [out] = applyDefaultsChange([a], { repMin: 8 }, { repMin: 25 });
    expect(out!.repMin).toBeLessThanOrEqual(out!.repMax!);
  });

  it('fills empty fields from the defaults before saving', () => {
    const [out] = materializeDefaults([ex({ restSec: null, targetRir: null })], { restSec: 150, targetRir: 1 });
    expect(out).toMatchObject({ restSec: 150, targetRir: 1 });
    expect(materializeDefaults([ex({ restSec: null })], {})[0]!.restSec).toBeNull();
  });

  it('prescribes new exercises from the defaults, then the exercise, then the slot', () => {
    expect(prescriptionFor(d, SLOTS.side_delts, { repMin: 10, repMax: 20, restSec: null, compound: false })).toEqual({ repMin: 8, repMax: 12, targetRir: 2, restSec: 120, workingSets: 3, warmupSets: 1 });
    expect(prescriptionFor({}, SLOTS.side_delts, { repMin: 12, repMax: 15, restSec: null, compound: false })).toEqual({ repMin: 12, repMax: 15, targetRir: 1, restSec: null, workingSets: 3, warmupSets: 0 });
    const p = prescriptionFor({ repMin: 15 }, null, { repMin: 6, repMax: 10, restSec: null, compound: true });
    expect(p.repMin).toBeLessThanOrEqual(p.repMax!);
    const e = newExercise({ exerciseId: 'x', name: 'X' }, prescriptionFor(d, null, { repMin: 6, repMax: 10, restSec: null, compound: true }));
    expect(warmupCount(e.sets)).toBe(1);
    expect(workingCount(e.sets)).toBe(3);
  });
});

describe('sets', () => {
  it('working-set count copies the last working set and removes from the end', () => {
    const sets = [set({ setType: 'warmup' }), set({ targetWeightKg: 50, targetReps: 8 })];
    const three = setWorkingSetCount(sets, 3);
    expect(three.map((s) => s.targetWeightKg)).toEqual([null, 50, 50, 50]);
    expect(new Set(three.map((s) => s.id)).size).toBe(4);
    expect(setWorkingSetCount(three, 1).map((s) => s.setType)).toEqual(['warmup', 'normal']);
    expect(setWorkingSetCount([], 2).length).toBe(2);
  });

  it('warm-up count keeps warm-ups first', () => {
    const sets = setWarmupCount([set(), set()], 2);
    expect(sets.map((s) => s.setType)).toEqual(['warmup', 'warmup', 'normal', 'normal']);
    const heavier = [set({ setType: 'warmup', targetWeightKg: 20 }), set({ setType: 'warmup', targetWeightKg: 40 }), set()];
    expect(setWarmupCount(heavier, 1)[0]!.targetWeightKg).toBe(40);
  });

  it('copy set and apply to all working sets', () => {
    const a = set({ targetWeightKg: 30, repMin: 6, repMax: 8, targetRir: 1 });
    const b = set();
    const w = set({ setType: 'warmup', targetWeightKg: 10 });
    const copied = copySetAfter([w, a, b], a.id);
    expect(copied).toHaveLength(4);
    expect(copied[2]).toMatchObject({ targetWeightKg: 30, repMin: 6, repMax: 8, targetRir: 1 });
    expect(copied[2]!.id).not.toBe(a.id);
    const applied = applySetToWorking([w, a, b], a.id);
    expect(applied[2]).toMatchObject({ targetWeightKg: 30, repMin: 6, repMax: 8, targetRir: 1, id: b.id });
    expect(applied[0]!.targetWeightKg).toBe(10);
  });

  it('bulk edits only the selected sets and only the given fields', () => {
    const sets = [set({ setType: 'warmup' }), set({ targetReps: 5, targetRir: 3 }), set({ targetRir: 3 }), set({ setType: 'drop' })];
    const out = bulkEditSets(sets, 'working', { weightKg: 60, reps: { targetReps: null, repMin: 8, repMax: 10 } });
    expect(out[0]!.targetWeightKg).toBeNull();
    expect(out.slice(1).map((s) => s.targetWeightKg)).toEqual([60, 60, 60]);
    expect(out[1]).toMatchObject({ targetReps: null, repMin: 8, repMax: 10, targetRir: 3 });
    const picked = bulkEditSets(out, [out[2]!.id], { rpe: 9 });
    expect(picked[2]).toMatchObject({ targetRpe: 9, targetRir: null });
    expect(picked[1]!.targetRir).toBe(3);
    expect(commonValue(out, 'targetWeightKg')).toBe(60);
    expect(commonValue(out, 'targetRir')).toBeUndefined();
  });

  it('reads rep targets the way people type them', () => {
    expect(parseRepTarget('6-8')).toEqual({ targetReps: null, repMin: 6, repMax: 8 });
    expect(parseRepTarget('6–8')).toEqual({ targetReps: null, repMin: 6, repMax: 8 });
    expect(parseRepTarget('8 to 6')).toEqual({ targetReps: null, repMin: 6, repMax: 8 });
    expect(parseRepTarget('10')).toEqual({ targetReps: 10, repMin: null, repMax: null });
    expect(parseRepTarget('')).toEqual({ targetReps: null, repMin: null, repMax: null });
    expect(parseRepTarget('abc')).toBeNull();
    expect(parseRepTarget('0')).toBeNull();
    // The number pad's decimal key types the range dash.
    expect(cleanRepInput('6.8')).toBe('6–8');
    expect(cleanRepInput('6,8')).toBe('6–8');
    expect(cleanRepInput('6.')).toBe('6–');
    expect(parseRepTarget(cleanRepInput('6.8'))).toEqual({ targetReps: null, repMin: 6, repMax: 8 });
    expect(parseRepTarget(cleanRepInput('6.'))).toBeNull();
  });

  it('labels and tags sets', () => {
    const sets = [set({ setType: 'warmup' }), set({ setType: 'warmup' }), set(), set({ setType: 'failure' }), set({ setType: 'drop' })];
    expect(setTags(sets)).toEqual(['W', 'W', '1', '2F', 'D']);
    expect(sets.map((_, i) => setLabel(sets, i))).toEqual(['Warm-up 1', 'Warm-up 2', 'Set 1', 'Set 2 · failure', 'Drop set']);
  });

  it('folds identical sets on compact cards but keeps differing ones apart', () => {
    const e = ex({ repMin: 8, repMax: 12, targetRir: 2, sets: [set({ setType: 'warmup' }), set({ setType: 'warmup' }), set(), set(), set(), set({ targetRir: 0 })] });
    expect(groupedSetLines(setLines(e, 'total', 'kg')).map((l) => `${l.label}: ${l.text}`)).toEqual(['2 warm-ups: ', 'Sets 1–3: 8–12 reps at 2 RIR', 'Set 4: 8–12 reps at 0 RIR']);
  });

  it('describes targets with the weight method', () => {
    const e = ex({ repMin: 10, repMax: 12, targetRir: 2 });
    expect(setTargetText(set({ targetWeightKg: toKg(25, 'kg') }), e, 'per_dumbbell', 'kg')).toBe('25 kg per dumbbell × 10–12 at 2 RIR');
    expect(setTargetText(set(), e, 'total', 'kg')).toBe('10–12 reps at 2 RIR');
    expect(setTargetText(set({ setType: 'failure', targetReps: 8 }), e, 'none', 'kg')).toBe('Bodyweight × 8 to failure');
    expect(setTargetText(set({ setType: 'warmup' }), e, 'total', 'kg')).toBe('');
    expect(weightText(toKg(20, 'lb'), 'bodyweight_added', 'lb')).toBe('+20 lb');
    expect(weightText(toKg(40, 'lb'), 'assisted', 'lb')).toBe('40 lb assistance');
  });

  it('switches between RIR and RPE', () => {
    const e = ex({ targetRir: 2, sets: [set({ targetRir: 1 }), set({ targetRir: 0 })] });
    const rpe = convertEffort(e, 'rpe');
    expect(rpe).toMatchObject({ targetRpe: 8, targetRir: null });
    expect(rpe.sets.map((s) => s.targetRpe)).toEqual([9, 10]);
    expect(effectiveEffort(set(), rpe)).toEqual({ scale: 'rpe', value: 8, inherited: true });
    const back = convertEffort(rpe, 'rir');
    expect(back.sets.map((s) => s.targetRir)).toEqual([1, 0]);
  });

  it('normalises tempo', () => {
    expect(normalizeTempo('3-1-1-0')).toBe('3-1-1-0');
    expect(normalizeTempo('31x0')).toBe('3-1-X-0');
    expect(normalizeTempo('2 0 1')).toBe('2-0-1');
    expect(normalizeTempo('slow')).toBeNull();
  });
});

describe('exercise list', () => {
  it('moves, duplicates with new ids and re-ids a whole workout', () => {
    const list = [ex({ id: 'a' }), ex({ id: 'b' }), ex({ id: 'c' })];
    expect(moveTo(list, 0, 2).map((e) => e.id)).toEqual(['b', 'c', 'a']);
    expect(moveTo(list, 2, 0).map((e) => e.id)).toEqual(['c', 'a', 'b']);
    const dup = duplicateExerciseIn(list, 'b');
    expect(dup).toHaveLength(4);
    expect(dup[2]!.id).not.toBe('b');
    expect(dup[2]!.exerciseId).toBe(list[1]!.exerciseId);
    expect(dup[2]!.sets.map((s) => s.id)).not.toEqual(list[1]!.sets.map((s) => s.id));
    const all = withNewIds(list);
    const before = new Set([...list.map((e) => e.id), ...list.flatMap((e) => e.sets.map((s) => s.id))]);
    for (const e of all) {
      expect(before.has(e.id)).toBe(false);
      for (const s of e.sets) expect(before.has(s.id)).toBe(false);
    }
  });

  it('finds where a dragged row lands and how others make room', () => {
    const h = [80, 80, 80, 80];
    expect(dragTargetIndex(h, 0, 0, 8)).toBe(0);
    expect(dragTargetIndex(h, 0, 100, 8)).toBe(1);
    expect(dragTargetIndex(h, 0, 270, 8)).toBe(3);
    expect(dragTargetIndex(h, 3, -180, 8)).toBe(1);
    expect(dragShift(1, 0, 2, 80, 8)).toBe(-88);
    expect(dragShift(3, 0, 2, 80, 8)).toBe(0);
    expect(dragShift(1, 3, 1, 80, 8)).toBe(88);
  });

  it('summarises the last session', () => {
    const sets = [
      { setType: 'warmup' as const, weightKg: toKg(40, 'lb'), reps: 10 },
      { setType: 'normal' as const, weightKg: toKg(70, 'lb'), reps: 8 },
      { setType: 'normal' as const, weightKg: toKg(70, 'lb'), reps: 7 },
    ];
    expect(pastSetText(topPastSet(sets), 'lb')).toBe('70 × 8');
    expect(pastSetText({ setType: 'normal', weightKg: null, reps: 12 }, 'kg')).toBe('12 reps');
  });

  it('counts how often a plan uses a workout each week', () => {
    const plan = {
      cycleDays: 7,
      days: [
        { week: null, templateId: 't', kind: 'workout' },
        { week: null, templateId: 't', kind: 'workout' },
        { week: null, templateId: 'u', kind: 'workout' },
        { week: 2, templateId: 't', kind: 'workout' },
      ],
    };
    expect(timesPerWeek(plan, 't')).toBe(2);
    expect(timesPerWeek({ ...plan, cycleDays: 14 }, 't')).toBe(1);
    expect(timesPerWeek(plan, 'x')).toBe(0);
    expect(timesPerWeek(null, 't')).toBe(0);
  });
});

describe('movement categories', () => {
  const make = (id: string, slot: MovementSlot, like: BuilderExercise | null) => exerciseForSlot(id, nameOf(id) ?? id, slot, like);
  const sx = (id: string, slot: string) => ({ ...ex({ exerciseId: id, name: nameOf(id) ?? id }), slot });

  it('groups adjacent exercises by slot', () => {
    const list = [sx('incline-press-mts', 'upper_chest_press'), sx('lateral-raise-dumbbell', 'side_delts'), sx('lateral-raise-cable', 'side_delts'), sx('triceps-pushdown-rope', 'triceps')];
    expect(slotGroups(list).map((g) => [g.slot, g.items.length])).toEqual([
      ['upper_chest_press', 1],
      ['side_delts', 2],
      ['triceps', 1],
    ]);
  });

  it('adds, resizes, reorders and removes categories', () => {
    let list = addSlotGroup([], 'upper_chest_press', 1, equipmentOf, make);
    list = addSlotGroup(list, 'side_delts', 2, equipmentOf, make);
    list = addSlotGroup(list, 'triceps', 1, equipmentOf, make);
    expect(slotGroups(list).map((g) => [g.slot, g.items.length])).toEqual([
      ['upper_chest_press', 1],
      ['side_delts', 2],
      ['triceps', 1],
    ]);
    // Only canonical library IDs, never the same exercise twice.
    for (const e of list) expect(byId.has(e.exerciseId)).toBe(true);
    expect(new Set(list.map((e) => e.exerciseId)).size).toBe(list.length);

    list = setSlotGroupCount(list, 0, 2, equipmentOf, make);
    expect(slotGroups(list)[0]!.items).toHaveLength(2);
    expect(slotGroups(list)[0]!.items[1]!.slot).toBe('upper_chest_press');
    list = setSlotGroupCount(list, 1, 1, equipmentOf, make);
    expect(slotGroups(list)[1]!.items).toHaveLength(1);

    list = moveSlotGroup(list, 2, -1);
    expect(slotGroups(list).map((g) => g.slot)).toEqual(['upper_chest_press', 'triceps', 'side_delts']);
    list = removeSlotGroup(list, 1);
    expect(slotGroups(list).map((g) => g.slot)).toEqual(['upper_chest_press', 'side_delts']);
  });

  it('a new exercise in a category copies the first one’s sets but not its loads', () => {
    const first = { ...ex({ loadType: 'per_side', equipmentId: 'machine-1' }), slot: 'upper_chest_press', sets: [set({ targetWeightKg: 30, repMin: 6, repMax: 8 })] };
    const added = make('incline-press-dumbbell', SLOTS.upper_chest_press, first)!;
    expect(added.sets[0]).toMatchObject({ targetWeightKg: null, repMin: 6, repMax: 8 });
    expect(added).toMatchObject({ equipmentId: null, loadType: null, slot: 'upper_chest_press' });
  });

  it('swaps like for like, keeping sets and targets', () => {
    const e = { ...ex({ loadType: 'per_side', equipmentId: 'm1', restSec: 180 }), slot: 'upper_chest_press' };
    const s = swapExercise(e, 'incline-press-dumbbell', 'Incline Dumbbell Press');
    expect(s).toMatchObject({ exerciseId: 'incline-press-dumbbell', restSec: 180, slot: 'upper_chest_press', equipmentId: null, loadType: null, id: e.id });
    expect(s.sets).toBe(e.sets);
  });
});

describe('A/B variations', () => {
  const src = {
    name: 'Push',
    variantGroup: null,
    variantLabel: null,
    exercises: [
      {
        ...ex({
          exerciseId: 'incline-press-mts',
          loadType: 'per_side',
          equipmentId: 'mts-1',
          sets: [set({ setType: 'warmup', targetWeightKg: 18 }), set({ targetWeightKg: 32, repMin: 6, repMax: 8, targetRir: 1 }), set({ targetWeightKg: 32, targetRir: 0 })],
        }),
        slot: 'upper_chest_press',
      },
      { ...ex({ exerciseId: 'lateral-raise-selectorized', restSec: 75 }), slot: 'side_delts' },
      { ...ex({ exerciseId: 'some-custom-curl' }), slot: null },
    ],
  };

  it('keeps the same exercises with new ids', () => {
    const v = buildVariation(src, { mode: 'same', equipmentOf, nameOf });
    expect(v).toMatchObject({ originalLabel: 'A', label: 'B', name: 'Push B', originalName: 'Push A' });
    expect(v.exercises.map((e) => e.exerciseId)).toEqual(src.exercises.map((e) => e.exerciseId));
    expect(v.exercises[0]!.equipmentId).toBe('mts-1');
    expect(v.exercises[0]!.id).not.toBe(src.exercises[0]!.id);
    expect(v.swapped).toEqual([]);
  });

  it('swaps equipment focus by slot, keeping the structure', () => {
    const v = buildVariation(src, { mode: 'swap', focus: 'free_weights', equipmentOf, nameOf });
    const [press, raise, custom] = v.exercises;
    expect(['barbell', 'dumbbell']).toContain(equipmentOf(press!.exerciseId));
    expect(['barbell', 'dumbbell', 'cable']).toContain(equipmentOf(raise!.exerciseId));
    expect(press!.slot).toBe('upper_chest_press');
    // Sets, rep ranges, effort and rest stay; machine, weight method and loads go.
    expect(press!.sets.map((s) => [s.setType, s.repMin ?? null, s.repMax ?? null, s.targetRir])).toEqual(src.exercises[0]!.sets.map((s) => [s.setType, s.repMin ?? null, s.repMax ?? null, s.targetRir]));
    expect(press!.sets.every((s) => s.targetWeightKg == null)).toBe(true);
    expect(press).toMatchObject({ equipmentId: null, loadType: null, restSec: 180 });
    expect(raise!.restSec).toBe(75);
    expect(custom!.exerciseId).toBe('some-custom-curl');
    expect(v.swapped.length).toBe(2);
    // The source is untouched.
    expect(src.exercises[0]!.exerciseId).toBe('incline-press-mts');
    expect(src.exercises[0]!.sets[1]!.targetWeightKg).toBe(32);

    const machines = buildVariation({ ...src, exercises: v.exercises }, { mode: 'swap', focus: 'machines', equipmentOf, nameOf });
    for (const e of machines.exercises.slice(0, 2)) expect(['machine_selectorized', 'machine_plate', 'hammer_strength', 'mts', 'cable', 'smith_machine']).toContain(equipmentOf(e.exerciseId));
  });

  it('labels and names variations', () => {
    expect(nextVariantLabel(['A'])).toBe('B');
    expect(nextVariantLabel(['A', 'B'])).toBe('C');
    expect(variantBaseName('Push A', 'A')).toBe('Push');
    expect(variantBaseName('Leg Day')).toBe('Leg Day');
    expect(currentVariantLabel('Upper B')).toBe('B');
    expect(currentVariantLabel('Upper', null)).toBe('A');
    const v = buildVariation({ ...src, name: 'Push A', variantGroup: 'push-x', variantLabel: 'A' }, { mode: 'same', usedLabels: ['A', 'B'], equipmentOf, nameOf });
    expect(v).toMatchObject({ group: 'push-x', label: 'C', name: 'Push C' });
  });
});
