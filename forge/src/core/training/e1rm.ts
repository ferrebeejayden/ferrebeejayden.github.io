/**
 * Estimated one-rep max. Estimates are least reliable above ~12 reps; callers should
 * label results as "est." in the UI. When RIR is known, reps-to-failure = reps + RIR.
 */
export type E1rmFormula = 'epley' | 'brzycki';

export function e1rm(loadKg: number, reps: number, rir: number | null = null, formula: E1rmFormula = 'epley'): number {
  if (!loadKg || !reps || reps < 1) return 0;
  const r = Math.min(30, reps + Math.max(0, rir ?? 0));
  if (r === 1) return loadKg;
  if (formula === 'brzycki') return r >= 37 ? loadKg * 2 : (loadKg * 36) / (37 - r);
  return loadKg * (1 + r / 30);
}

/** Inverse of Epley: load for a target reps (+RIR) given an e1RM. */
export function loadForReps(e1rmKg: number, reps: number, rir = 0): number {
  const r = reps + rir;
  if (r <= 1) return e1rmKg;
  return e1rmKg / (1 + r / 30);
}

/** Fraction of 1RM (0..1) typically liftable for reps + RIR. */
export function percentOf1rm(reps: number, rir = 0): number {
  const r = reps + rir;
  return r <= 1 ? 1 : 1 / (1 + r / 30);
}

export const E1RM_RELIABLE_MAX_REPS = 12;
