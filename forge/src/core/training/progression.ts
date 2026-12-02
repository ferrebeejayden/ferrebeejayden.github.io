import { roundTo } from '../units';
import { e1rm, loadForReps } from './e1rm';
import { resolvedRir } from './load';
import type { SetType } from '../types';

export type ProgressionMethod = 'double' | 'linear' | 'percentage' | 'manual';

export interface SessionSets {
  /** epoch ms of the session */
  at: number;
  sets: { setType: SetType; weightKg: number | null; reps: number | null; rir?: number | null; rpe?: number | null; completed: boolean }[];
}

export interface ProgressionInput {
  method: ProgressionMethod;
  repMin: number;
  repMax: number;
  /** Target reps-in-reserve for working sets (e.g. 1–2). */
  targetRir?: number | null;
  /** Smallest available load change for this exercise in kg (per side for per_side loads). */
  incrementKg: number;
  /** Most recent first. Only completed sessions. */
  history: SessionSets[];
  /** Number of planned working sets for today. */
  plannedSets?: number;
  /** 0–100 readiness; < 40 holds progression. */
  readiness?: number | null;
  /** Percentage-based: intensity as fraction of e1RM (e.g. 0.75). */
  percentage?: number | null;
  /** Deload week: reduce load. */
  deload?: boolean;
  /** Require every working set to hit repMax before increasing (true) or just the first (false). */
  requireAllSets?: boolean;
}

export type ProgressionAction = 'increase' | 'add_reps' | 'maintain' | 'decrease' | 'deload' | 'none';

export interface ProgressionSuggestion {
  action: ProgressionAction;
  weightKg: number | null;
  targetReps: number | null;
  /** Human-readable explanation (shown to the user). */
  reason: string;
  confidence: 'low' | 'medium' | 'high';
}

const working = (s: SessionSets) => s.sets.filter((x) => x.completed && x.setType !== 'warmup' && x.reps != null && x.reps > 0);

/** Top working set by weight, then reps. */
function topSet(s: SessionSets) {
  const w = working(s);
  if (!w.length) return null;
  return w.reduce((a, b) => ((b.weightKg ?? 0) > (a.weightKg ?? 0) || ((b.weightKg ?? 0) === (a.weightKg ?? 0) && (b.reps ?? 0) > (a.reps ?? 0)) ? b : a));
}

export function suggestProgression(input: ProgressionInput): ProgressionSuggestion {
  const { method, repMin, repMax, incrementKg } = input;
  const targetRir = input.targetRir ?? null;
  const last = input.history[0];
  if (method === 'manual') {
    return { action: 'none', weightKg: last ? topSet(last)?.weightKg ?? null : null, targetReps: null, reason: 'Manual progression — previous performance shown for reference.', confidence: 'high' };
  }
  if (!last || !working(last).length) {
    return { action: 'none', weightKg: null, targetReps: repMin, reason: `No previous working sets. Pick a weight you can lift for ${repMin}–${repMax} reps with ${targetRir ?? 2} reps in reserve.`, confidence: 'low' };
  }
  const lastWork = working(last);
  const top = topSet(last)!;
  const w = top.weightKg ?? 0;
  const inc = incrementKg > 0 ? incrementKg : 0;
  const round = (x: number) => (inc ? Math.max(0, roundTo(x, inc)) : x);

  if (input.deload) {
    return { action: 'deload', weightKg: round(w * 0.9), targetReps: repMin, reason: 'Deload week: about 10% lighter and stop well short of failure (3–4 RIR) to let fatigue dissipate.', confidence: 'high' };
  }

  if (method === 'percentage') {
    const best = Math.max(...input.history.slice(0, 6).flatMap((s) => working(s).map((x) => e1rm(x.weightKg ?? 0, x.reps ?? 0, resolvedRir(x as never)))));
    const pct = input.percentage ?? null;
    const target = pct ? best * pct : loadForReps(best, repMin, targetRir ?? 2);
    return {
      action: 'maintain',
      weightKg: round(target),
      targetReps: repMin,
      reason: pct ? `${Math.round(pct * 100)}% of your estimated 1RM (${best.toFixed(1)} kg est.).` : `Load for ${repMin} reps at ${targetRir ?? 2} RIR from your estimated 1RM.`,
      confidence: input.history.length >= 2 ? 'medium' : 'low',
    };
  }

  const atWeight = lastWork.filter((x) => (x.weightKg ?? 0) === w);
  const lowReadiness = input.readiness != null && input.readiness < 40;

  if (method === 'linear') {
    const hitAll = atWeight.every((x) => (x.reps ?? 0) >= repMin);
    if (!hitAll) {
      const prev = input.history[1];
      const failedTwice = prev && topSet(prev)?.weightKg === w && working(prev).some((x) => (x.reps ?? 0) < repMin);
      if (failedTwice) return { action: 'decrease', weightKg: round(w * 0.9), targetReps: repMin, reason: `Missed ${repMin} reps at this weight two sessions in a row — reset about 10% and build back up.`, confidence: 'medium' };
      return { action: 'maintain', weightKg: w, targetReps: repMin, reason: `Repeat ${w ? 'this weight' : ''} and aim to complete ${repMin} reps on every set.`, confidence: 'medium' };
    }
    if (lowReadiness) return { action: 'maintain', weightKg: w, targetReps: repMin, reason: 'Readiness is low today — repeat last session instead of adding weight.', confidence: 'medium' };
    return { action: 'increase', weightKg: round(w + inc), targetReps: repMin, reason: `All sets completed — add ${inc ? 'one increment' : 'weight'} (linear progression).`, confidence: 'high' };
  }

  // Double progression.
  const requireAll = input.requireAllSets ?? true;
  const considered = requireAll ? atWeight : [top];
  const minReps = Math.min(...considered.map((x) => x.reps ?? 0));
  const topReps = top.reps ?? 0;
  const rirs = considered.map((x) => resolvedRir(x as never)).filter((x): x is number => x != null);
  const minRir = rirs.length ? Math.min(...rirs) : null;
  // "Sufficient RIR": not grinding below target (e.g. target 1–2 RIR → at least target − 1).
  const enoughRir = minRir == null || targetRir == null || minRir >= Math.max(0, targetRir - 1);

  if (minReps >= repMax) {
    if (!enoughRir) {
      return { action: 'maintain', weightKg: w, targetReps: repMax, reason: `You reached ${repMax} reps but with ${minRir} RIR (target ${targetRir}). Own this weight with a little more in reserve before adding load.`, confidence: 'medium' };
    }
    if (lowReadiness) return { action: 'maintain', weightKg: w, targetReps: repMax, reason: 'You earned an increase, but readiness is low today — consider holding the weight.', confidence: 'medium' };
    if (!inc) return { action: 'add_reps', weightKg: w, targetReps: repMax + 1, reason: 'Top of the range reached. No increment is set for this equipment — add a rep or set an increment.', confidence: 'medium' };
    return {
      action: 'increase',
      weightKg: round(w + inc),
      targetReps: repMin,
      reason: `${requireAll ? 'All working sets' : 'Your top set'} hit ${repMax} reps${minRir != null ? ` with ${minRir}+ RIR` : ''}. Consider adding one increment and working back up from ${repMin}.`,
      confidence: 'high',
    };
  }

  if (topReps < repMin) {
    const prev = input.history[1];
    const prevTop = prev ? topSet(prev) : null;
    const belowTwice = prevTop && prevTop.weightKg === w && (prevTop.reps ?? 0) < repMin;
    if (belowTwice && inc) {
      return { action: 'decrease', weightKg: round(w - inc), targetReps: repMin, reason: `Below ${repMin} reps two sessions in a row — drop one increment and rebuild.`, confidence: 'medium' };
    }
    return { action: 'maintain', weightKg: w, targetReps: repMin, reason: `Last time you got ${topReps} reps, below the ${repMin}–${repMax} range. Keep the weight and aim for ${repMin}.`, confidence: 'medium' };
  }

  if (topReps === repMin && minReps <= repMin) {
    return { action: 'maintain', weightKg: w, targetReps: repMin + (repMax > repMin ? 1 : 0), reason: `${topReps} reps is the bottom of your ${repMin}–${repMax} range — keep the weight and try for another rep.`, confidence: 'high' };
  }

  return {
    action: 'add_reps',
    weightKg: w,
    targetReps: Math.min(repMax, topReps + 1),
    reason: `${topReps} reps is inside your ${repMin}–${repMax} range — keep the weight and attempt one more rep.`,
    confidence: 'high',
  };
}
