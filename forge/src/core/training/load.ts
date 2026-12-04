import type { LoadType, SetType, Side } from '../types';

export interface LoadContext {
  /** Lifter's bodyweight at the time of the set; needed for bodyweight_added / assisted / none. */
  bodyweightKg?: number | null;
  /**
   * Fixed starting resistance of the bar / sled / machine that is not part of the entered
   * number (`equipment.base_weight_kg`, or the bar weight for a plates-per-side barbell).
   * Only used by `per_side`. It belongs to the whole movement, so one-sided work gets half.
   */
  baseWeightKg?: number | null;
  /** Single-arm / single-leg exercise. */
  unilateral?: boolean;
  /**
   * Side a set was performed on. On a unilateral exercise 'both' (the default) means the reps
   * were done on each side; 'left' / 'right' means that side only.
   */
  side?: Side | null;
}

/** True when the set loads one limb (unilateral exercise, or a set logged for one side). */
export const isOneSided = (ctx: LoadContext = {}) => !!ctx.unilateral || ctx.side === 'left' || ctx.side === 'right';

/**
 * How many times a set's work counts in volume: a unilateral set logged for "both" sides was
 * done once per side (×2); everything else counts once.
 */
export const sideMultiplier = (ctx: LoadContext = {}) => (ctx.unilateral && (ctx.side ?? 'both') === 'both' ? 2 : 1);

/**
 * Converts an entered weight to the load lifted per rep, so different measurement methods can
 * be compared and summed. One-sided work returns the load on that side (what an est. 1RM for
 * the movement should use). Returns null when it cannot be determined (e.g. a bodyweight or
 * assisted movement without a known bodyweight) — callers must not treat that as zero load.
 *
 *  total / stack      entered number
 *  per_side           2 × entered + base (one side: entered + base / 2)
 *  per_dumbbell       2 × entered (one side / single dumbbell: entered)
 *  bodyweight_added   bodyweight + entered
 *  assisted           bodyweight − entered, never below 0
 *  none               bodyweight
 */
export function effectiveLoadKg(weightKg: number | null | undefined, loadType: LoadType, ctx: LoadContext = {}): number | null {
  const w = weightKg ?? 0;
  const bw = ctx.bodyweightKg ?? null;
  const oneSided = isOneSided(ctx);
  switch (loadType) {
    case 'total':
    case 'stack':
      return weightKg == null ? null : w;
    case 'per_side': {
      const base = ctx.baseWeightKg ?? 0;
      return weightKg == null ? null : oneSided ? w + base / 2 : 2 * w + base;
    }
    case 'per_dumbbell':
      return weightKg == null ? null : oneSided ? w : 2 * w;
    case 'bodyweight_added':
      return bw == null ? null : bw + w;
    case 'assisted':
      return bw == null ? null : Math.max(0, bw - w);
    case 'none':
      return bw;
    default:
      return null;
  }
}

export interface SetLike {
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  rir?: number | null;
  rpe?: number | null;
  completed: boolean;
  /** Side the set was done on (unilateral tracking); defaults to the context's side. */
  side?: Side | null;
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
 * Volume of one completed set (load × reps). 0 when the load is unknown.
 *
 * - A unilateral set logged for "both" sides was done once per side, so it counts twice.
 * - A set logged per side ("left 10 / right 9") counts each side's own load × reps, using the
 *   one-sided load. "30 kg × 10 left / 10 right" therefore adds exactly what "30 kg × 10" on
 *   both sides always has, so history before per-side logging stays comparable.
 */
export function setVolumeKg(s: SetLike, loadType: LoadType, ctx: LoadContext = {}): number {
  if (!s.completed) return 0;
  const sides = (
    [
      ['left', s.leftWeightKg ?? s.weightKg, s.leftReps],
      ['right', s.rightWeightKg ?? s.weightKg, s.rightReps],
    ] as const
  ).filter(([, , r]) => r != null);
  if (sides.length) return sides.reduce((sum, [side, w, r]) => sum + (effectiveLoadKg(w, loadType, { ...ctx, side }) ?? 0) * (r ?? 0), 0);
  if (!s.reps) return 0;
  const load = effectiveLoadKg(s.weightKg, loadType, ctx);
  return load == null ? 0 : load * s.reps * sideMultiplier(ctx);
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
    const v = setVolumeKg(s, loadType, s.side ? { ...ctx, side: s.side } : ctx);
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
