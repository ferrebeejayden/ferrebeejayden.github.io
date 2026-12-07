/**
 * A/B variations of a workout ("Push A" with machines, "Push B" with free weights). A
 * variation keeps the structure — the same movement slots, sets, rep ranges, effort and rest —
 * and either keeps the exercises or picks each slot's best match for another equipment focus.
 * Pure: the caller reads and saves workouts.
 */
import { uuid } from '../ids';
import type { EquipmentType } from '../types';
import { withNewIds, type BuilderExercise } from './builder';
import { swapExercise } from './builderSlots';
import { getSlot, pickForSlot, type EquipmentFocus } from './slots';

export type VariationMode = 'same' | 'swap';

/** Next free label after the ones in use: A → B → C… */
export function nextVariantLabel(used: readonly (string | null | undefined)[]): string {
  const taken = new Set(used.filter(Boolean).map((l) => l!.toUpperCase()));
  for (let i = 0; i < 26; i++) {
    const l = String.fromCharCode(65 + i);
    if (!taken.has(l)) return l;
  }
  return String(taken.size + 1);
}

/** "Push A" → "Push"; "Push" stays "Push". */
export function variantBaseName(name: string, label?: string | null): string {
  const n = name.trim();
  const l = (label ?? '').trim();
  if (l && n.toUpperCase().endsWith(` ${l.toUpperCase()}`)) return n.slice(0, -(l.length + 1)).trim();
  const m = n.match(/^(.*\S)\s+([A-Z])$/);
  return m ? m[1]! : n;
}

export const variantName = (base: string, label: string) => `${base} ${label}`.trim();

/** The label a workout already carries: its saved label, else a trailing letter in its name ("Upper B"), else A. */
export function currentVariantLabel(name: string, label?: string | null): string {
  if (label?.trim()) return label.trim();
  return name.trim().match(/\s([A-Z])$/)?.[1] ?? 'A';
}

/** Group key shared by a workout's variations: a readable slug plus a short random suffix. */
export function newVariantGroup(base: string): string {
  const slug =
    base
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24) || 'workout';
  return `${slug}-${uuid().slice(0, 6)}`;
}

export interface VariationSource<E extends BuilderExercise> {
  name: string;
  variantGroup?: string | null;
  variantLabel?: string | null;
  exercises: readonly E[];
}

export interface VariationResult<E extends BuilderExercise> {
  group: string;
  /** Label for the original (unchanged when it already had one). */
  originalLabel: string;
  originalName: string;
  label: string;
  name: string;
  exercises: E[];
  /** Exercises swapped for another one in their slot (old → new). */
  swapped: { from: string; to: string }[];
}

export interface VariationOptions {
  mode: VariationMode;
  focus?: EquipmentFocus;
  /** Labels already used in the group (siblings). */
  usedLabels?: readonly (string | null | undefined)[];
  equipmentOf: (id: string) => EquipmentType | null;
  /** Slot of an exercise without one saved (e.g. from its movement pattern). */
  slotOf?: (exerciseId: string) => string | null;
  nameOf: (exerciseId: string) => string | null;
  unilateralOf?: (exerciseId: string) => boolean | undefined;
}

/**
 * Builds a variation. "same" copies the exercises; "swap" replaces each slotted exercise with
 * the slot's top pick for `focus` (equipment that matches the focus first), keeping its sets
 * and targets. A swapped exercise loses its machine and weight targets (loads on other
 * equipment aren't comparable); unchanged exercises keep their machine, so progress stays
 * tracked per machine. New ids throughout: the original is never modified.
 */
export function buildVariation<E extends BuilderExercise>(src: VariationSource<E>, opts: VariationOptions): VariationResult<E> {
  const originalLabel = currentVariantLabel(src.name, src.variantLabel);
  const base = variantBaseName(src.name, src.variantLabel);
  const label = nextVariantLabel([...(opts.usedLabels ?? []), originalLabel]);
  const group = src.variantGroup || newVariantGroup(base);
  const swapped: { from: string; to: string }[] = [];
  let exercises = withNewIds(src.exercises);
  if (opts.mode === 'swap') {
    const used = new Set<string>();
    exercises = exercises.map((e) => {
      const slotId = e.slot ?? opts.slotOf?.(e.exerciseId) ?? null;
      const slot = getSlot(slotId);
      if (!slot) {
        used.add(e.exerciseId);
        return e;
      }
      const picks = pickForSlot(slot, opts.equipmentOf, { focus: opts.focus, exclude: used });
      const best = picks[0];
      if (!best || best === e.exerciseId) {
        used.add(e.exerciseId);
        return { ...e, slot: slot.id };
      }
      used.add(best);
      swapped.push({ from: e.exerciseId, to: best });
      return { ...swapExercise(e, best, opts.nameOf(best) ?? e.name, { clearWeights: true, unilateral: opts.unilateralOf?.(best) }), slot: slot.id };
    });
  }
  return { group, originalLabel, originalName: variantName(base, originalLabel), label, name: variantName(base, label), exercises, swapped };
}

