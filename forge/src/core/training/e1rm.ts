/**
 * Estimated one-rep max (always shown as "est." in the UI — it is never a tested max).
 *
 * Formula: Epley, `load × (1 + r / 30)`, where r = reps + reps in reserve ("reps to failure").
 * A logged single at 0 RIR is returned as-is. Rep caps keep the estimate honest:
 *  - r ≤ 10 (E1RM_RELIABLE_MAX_REPS): normal confidence;
 *  - 11–15: still estimated, but flagged low confidence;
 *  - r > 15 (E1RM_MAX_REPS): no estimate (high-rep sets say little about a 1RM).
 * RIR above 5 is treated as 5 — estimates of "reps left" that far from failure are guesses.
 */
export type E1rmFormula = 'epley' | 'brzycki';
export type E1rmConfidence = 'high' | 'low';

/** Reps to failure at or below which an estimate is considered reasonably reliable. */
export const E1RM_RELIABLE_MAX_REPS = 10;
/** Sets with more reps to failure than this produce no estimate. */
export const E1RM_MAX_REPS = 15;
/** Largest RIR credited when converting a set to reps to failure. */
export const E1RM_MAX_RIR = 5;

export interface E1rmEstimate {
  value: number;
  confidence: E1rmConfidence;
  /** Reps + credited RIR. */
  repsToFailure: number;
}

/** Reps to failure used by the estimate (reps + RIR, RIR clamped to 0–5). */
export const repsToFailure = (reps: number, rir: number | null = null) => reps + Math.min(E1RM_MAX_RIR, Math.max(0, rir ?? 0));

/** The estimate with its confidence, or null when the set can't support one. */
export function e1rmEstimate(loadKg: number | null | undefined, reps: number | null | undefined, rir: number | null = null, formula: E1rmFormula = 'epley'): E1rmEstimate | null {
  if (loadKg == null || !(loadKg > 0) || reps == null || !(reps >= 1)) return null;
  const r = repsToFailure(reps, rir);
  if (r > E1RM_MAX_REPS) return null;
  const value = r <= 1 ? loadKg : formula === 'brzycki' ? (loadKg * 36) / (37 - r) : loadKg * (1 + r / 30);
  return { value, confidence: r <= E1RM_RELIABLE_MAX_REPS ? 'high' : 'low', repsToFailure: r };
}

/** Estimated 1RM in kg, or 0 when the set can't support an estimate (see caps above). */
export function e1rm(loadKg: number, reps: number, rir: number | null = null, formula: E1rmFormula = 'epley'): number {
  return e1rmEstimate(loadKg, reps, rir, formula)?.value ?? 0;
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
