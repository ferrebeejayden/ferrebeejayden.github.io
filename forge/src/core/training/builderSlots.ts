/**
 * Movement categories in the workout builder. A workout can be read as a list of movement
 * slots ("Upper-chest press ×1, Side delts ×2, Triceps ×1"): each category is a run of adjacent
 * exercises that share a slot. Categories can be added, removed, reordered and resized, and an
 * exercise can be swapped for another one in the same slot. Exercise IDs always come from the
 * library (pickForSlot), so no duplicate exercise records are ever made.
 */
import { uuid } from '../ids';
import type { EquipmentType } from '../types';
import { blankSet, type BuilderExercise } from './builder';
import { getSlot, pickForSlot, type EquipmentFocus, type MovementSlot } from './slots';

export interface SlotGroup<E extends BuilderExercise = BuilderExercise> {
  /** Stable key for lists (the first exercise's id). */
  key: string;
  slot: string | null;
  /** Index of the first exercise in the workout. */
  start: number;
  items: E[];
}

/** Adjacent exercises with the same slot, in workout order. Exercises without a slot each stand alone. */
export function slotGroups<E extends BuilderExercise>(list: readonly E[]): SlotGroup<E>[] {
  const out: SlotGroup<E>[] = [];
  list.forEach((e, i) => {
    const slot = e.slot ?? null;
    const last = out[out.length - 1];
    if (last && slot != null && last.slot === slot) last.items.push(e);
    else out.push({ key: e.id, slot, start: i, items: [e] });
  });
  return out;
}

const flatten = <E extends BuilderExercise>(groups: readonly SlotGroup<E>[]): E[] => groups.flatMap((g) => g.items);

/** Moves a whole category up or down past its neighbour. */
export function moveSlotGroup<E extends BuilderExercise>(list: readonly E[], groupIndex: number, dir: -1 | 1): E[] {
  const groups = slotGroups(list);
  const j = groupIndex + dir;
  if (groupIndex < 0 || groupIndex >= groups.length || j < 0 || j >= groups.length) return [...list];
  const next = [...groups];
  [next[groupIndex], next[j]] = [next[j]!, next[groupIndex]!];
  return flatten(next);
}

/** Removes a category and its exercises. */
export function removeSlotGroup<E extends BuilderExercise>(list: readonly E[], groupIndex: number): E[] {
  const groups = slotGroups(list);
  return flatten(groups.filter((_, i) => i !== groupIndex));
}

/** Builds the exercise for a slot pick: the template's sets and targets, a new id. */
export type MakeExercise<E extends BuilderExercise> = (exerciseId: string, slot: MovementSlot, like: E | null) => E | null;

/**
 * Recommended exercises for a slot that are not in the workout yet, best first. `equipmentOf`
 * returns null for IDs the library doesn't have (they are skipped).
 */
export function slotChoices(
  slot: MovementSlot,
  equipmentOf: (id: string) => EquipmentType | null,
  opts: { exclude?: Iterable<string>; focus?: EquipmentFocus; available?: ReadonlySet<EquipmentType> | null } = {},
): string[] {
  return pickForSlot(slot, equipmentOf, { focus: opts.focus, available: opts.available, exclude: new Set(opts.exclude ?? []) });
}

/**
 * Sets how many exercises a category has. Extra exercises are the next recommendations for the
 * slot (copying the category's first exercise's sets); removals come off the end.
 */
export function setSlotGroupCount<E extends BuilderExercise>(list: readonly E[], groupIndex: number, n: number, equipmentOf: (id: string) => EquipmentType | null, make: MakeExercise<E>): E[] {
  const groups = slotGroups(list);
  const g = groups[groupIndex];
  const slot = getSlot(g?.slot);
  if (!g) return [...list];
  const target = Math.max(1, Math.round(n));
  let items = [...g.items];
  if (items.length > target) items = items.slice(0, target);
  else if (items.length < target && slot) {
    const used = new Set(list.map((e) => e.exerciseId));
    const picks = slotChoices(slot, equipmentOf, { exclude: used });
    for (const id of picks) {
      if (items.length >= target) break;
      const e = make(id, slot, items[0] ?? null);
      if (e) items.push(e);
    }
  }
  const next = [...groups];
  next[groupIndex] = { ...g, items };
  return flatten(next);
}

/**
 * Adds a category at the end of the workout with `count` exercises chosen for it.
 * Returns the list unchanged when the slot has no usable exercises.
 */
export function addSlotGroup<E extends BuilderExercise>(list: readonly E[], slotId: string, count: number, equipmentOf: (id: string) => EquipmentType | null, make: MakeExercise<E>, focus?: EquipmentFocus): E[] {
  const slot = getSlot(slotId);
  if (!slot) return [...list];
  const used = new Set(list.map((e) => e.exerciseId));
  const picks = slotChoices(slot, equipmentOf, { exclude: used, focus }).slice(0, Math.max(1, count));
  const added = picks.map((id) => make(id, slot, null)).filter((x): x is E => !!x);
  return [...list, ...added];
}

/** What `loadsComparable` compares. */
export interface LoadFacts {
  equipment: string;
  family?: string | null;
  pattern?: string | null;
  mechanic?: string | null;
  unilateral?: boolean;
}

/**
 * True when one exercise's planned weights make sense for another (1.5.1): the same equipment and
 * either the same exercise family, or the same movement pattern and mechanic done the same way
 * (both arms or one). A dumbbell fly is not done at dumbbell bench press weights, even though
 * both use dumbbells.
 */
export function loadsComparable(a: LoadFacts | null | undefined, b: LoadFacts | null | undefined): boolean {
  if (!a || !b || a.equipment !== b.equipment) return false;
  if (a.family && a.family === b.family) return true;
  return !!a.pattern && a.pattern === b.pattern && (a.mechanic ?? null) === (b.mechanic ?? null) && !!a.unilateral === !!b.unilateral;
}

/**
 * Swaps an exercise for another one in the same slot. Sets, rep ranges, effort, rest, notes and
 * position stay; the machine and weight method belong to the old exercise and are cleared,
 * and so are weight targets when `clearWeights` (another exercise's loads aren't comparable).
 */
export function swapExercise<E extends BuilderExercise>(e: E, exerciseId: string, name: string, opts: { clearWeights?: boolean; unilateral?: boolean } = {}): E {
  if (exerciseId === e.exerciseId) return e;
  return {
    ...e,
    exerciseId,
    name,
    equipmentId: null,
    loadType: null,
    unilateral: opts.unilateral ?? e.unilateral,
    alternatives: e.alternatives.filter((a) => a !== exerciseId),
    sets: opts.clearWeights ? e.sets.map((s) => ({ ...s, targetWeightKg: null })) : e.sets,
  };
}

/** A fresh exercise for a slot, shaped like `like` (same sets and targets) or the slot's own prescription. */
export function exerciseForSlot(exerciseId: string, name: string, slot: MovementSlot, like: BuilderExercise | null, opts: { unilateral?: boolean } = {}): BuilderExercise {
  if (like)
    return {
      ...swapExercise({ ...like, id: uuid(), supersetGroup: null, notes: null, alternatives: [], sets: like.sets.map((s) => ({ ...s, id: uuid() })) }, exerciseId, name, {
        clearWeights: true,
        unilateral: opts.unilateral,
      }),
      slot: slot.id,
    };
  return {
    id: uuid(),
    exerciseId,
    name,
    supersetGroup: null,
    repMin: slot.repMin,
    repMax: slot.repMax,
    targetRir: slot.compound ? 2 : 1,
    restSec: slot.restSec,
    loadType: null,
    progression: 'double',
    notes: null,
    alternatives: [],
    sets: Array.from({ length: slot.sets }, () => blankSet('normal')),
    targetRpe: null,
    tempo: null,
    unilateral: !!opts.unilateral,
    slot: slot.id,
    equipmentId: null,
  };
}
