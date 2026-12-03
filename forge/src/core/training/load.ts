import type { LoadType, SetType } from '../types';

export interface LoadContext {
  /** Lifter's bodyweight; needed for bodyweight_added / assisted / none. */
  bodyweightKg?: number | null;
  /** Fixed starting resistance of a plate-loaded machine or bar weight not included in entry. */
  baseWeightKg?: number | null;
  /** Single-arm / single-leg exercise (affects per_dumbbell). */
  unilateral?: boolean;
}

/**
 * Converts an entered weight to the load actually moved, so different measurement
 * methods can be compared and summed. Returns null when it cannot be determined
 * (e.g. assisted pull-up without a known bodyweight).
 */
export function effectiveLoadKg(weightKg: number | null | undefined, loadType: LoadType, ctx: LoadContext = {}): number | null {
  const w = weightKg ?? 0;
  const bw = ctx.bodyweightKg ?? null;
  switch (loadType) {
    case 'total':
    case 'stack':
      return weightKg == null ? null : w;
    case 'per_side':
      return weightKg == null ? null : 2 * w + (ctx.baseWeightKg ?? 0);
    case 'per_dumbbell':
      return weightKg == null ? null : ctx.unilateral ? w : 2 * w;
    case 'bodyweight_added':
      return bw == null ? (weightKg == null ? null : w) : bw + w;
    case 'assisted':
      return bw == null ? null : Math.max(0, bw - w);
    case 'none':
      return bw;
  }
}

export interface SetLike {
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  rir?: number | null;
  rpe?: number | null;
  completed: boolean;
  /** Per-side detail for unilateral sets (reps/weightKg then hold the weaker side). */
  leftReps?: number | null;
  rightReps?: number | null;
  leftWeightKg?: number | null;
  rightWeightKg?: number | null;
}

export const isWorkingSet = (s: Pick<SetLike, 'setType'>) => s.setType !== 'warmup';

/**
 * A "hard set" is a completed working set taken reasonably close to failure.
 * Unknown effort counts as hard (most lifters log working sets only when they're real).
 */
export function isHardSet(s: SetLike): boolean {
  if (!s.completed || !isWorkingSet(s)) return false;
  if (s.setType === 'failure' || s.setType === 'amrap') return true;
  if (s.rir != null) return s.rir <= 4;
  if (s.rpe != null) return s.rpe >= 6;
  return true;
}

/**
 * Volume of one completed set (load × reps). A set logged per side counts as the average of
 * its sides, so "30 kg × 10 left / 10 right" adds exactly what "30 kg × 10" always has and
 * history before per-side logging stays comparable.
 */
export function setVolumeKg(s: SetLike, loadType: LoadType, ctx: LoadContext = {}): number {
  if (!s.completed) return 0;
  const sides = (
    [
      [s.leftWeightKg ?? s.weightKg, s.leftReps],
      [s.rightWeightKg ?? s.weightKg, s.rightReps],
    ] as const
  ).filter(([, r]) => r != null);
  if (sides.length) return sides.reduce((sum, [w, r]) => sum + (effectiveLoadKg(w, loadType, ctx) ?? 0) * (r ?? 0), 0) / sides.length;
  if (!s.reps) return 0;
  const load = effectiveLoadKg(s.weightKg, loadType, ctx);
  return load == null ? 0 : load * s.reps;
}

/**
 * Short unit label for a weight entry, so the number is never ambiguous:
 * "kg", "kg / side", "kg each", "+kg" (added to bodyweight), "−kg" (assistance).
 */
export function loadUnitLabel(loadType: LoadType, unit: string, opts: { unilateral?: boolean } = {}): string {
  switch (loadType) {
    case 'per_side':
      return `${unit} / side`;
    case 'per_dumbbell':
      return opts.unilateral ? `${unit} / DB` : `${unit} each`;
    case 'bodyweight_added':
      return `+${unit}`;
    case 'assisted':
      return `−${unit}`;
    default:
      return unit;
  }
}

export interface VolumeSummary {
  volumeKg: number;
  workingVolumeKg: number;
  sets: number;
  workingSets: number;
  hardSets: number;
  reps: number;
}

export function summarizeSets(sets: SetLike[], loadType: LoadType, ctx: LoadContext = {}): VolumeSummary {
  const out: VolumeSummary = { volumeKg: 0, workingVolumeKg: 0, sets: 0, workingSets: 0, hardSets: 0, reps: 0 };
  for (const s of sets) {
    if (!s.completed) continue;
    const v = setVolumeKg(s, loadType, ctx);
    out.sets++;
    out.volumeKg += v;
    out.reps += s.reps ?? 0;
    if (isWorkingSet(s)) {
      out.workingSets++;
      out.workingVolumeKg += v;
    }
    if (isHardSet(s)) out.hardSets++;
  }
  return out;
}

/** Converts between RPE and RIR (RPE 10 = 0 RIR). */
export const rpeToRir = (rpe: number) => Math.max(0, 10 - rpe);
export const rirToRpe = (rir: number) => Math.min(10, 10 - rir);

/** Best-known RIR for a set: explicit RIR, else derived from RPE, else 0 for failure sets. */
export function resolvedRir(s: Pick<SetLike, 'rir' | 'rpe' | 'setType'>): number | null {
  if (s.rir != null) return s.rir;
  if (s.rpe != null) return rpeToRir(s.rpe);
  if (s.setType === 'failure') return 0;
  return null;
}
