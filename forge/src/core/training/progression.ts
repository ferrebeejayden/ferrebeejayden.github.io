import { roundTo } from '../units';
import { e1rm, loadForReps } from './e1rm';
import { effectiveLoadKg, resolvedRir } from './load';
import type { LoadType, SetType } from '../types';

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
  /**
   * How the entered weight relates to the load (default 'total'). For 'assisted' the entered
   * number is assistance, so progressing means *less* weight.
   */
  loadType?: LoadType;
  /** Bodyweight, so percentage-based loads for bodyweight / assisted movements use the real load. */
  bodyweightKg?: number | null;
  /** Base weight for per-side loads (bar / sled), for percentage-based loads. */
  baseWeightKg?: number | null;
  /**
   * When the next increment is at least this fraction of the working weight (e.g. 2 kg on a
   * 12 kg dumbbell = 17%), suggest up to two extra reps above the range before the jump.
   * Default 0.1. Set to Infinity to disable.
   */
  bigJumpFraction?: number;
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

/** Top working set by weight, then reps. For assisted movements the top set is the one with the least assistance. */
function topSet(s: SessionSets, sign = 1) {
  const w = working(s);
  if (!w.length) return null;
  const k = (x: (typeof w)[number]) => sign * (x.weightKg ?? 0);
  return w.reduce((a, b) => (k(b) > k(a) || (k(b) === k(a) && (b.reps ?? 0) > (a.reps ?? 0)) ? b : a));
}

/** Entered weight that produces `effectiveKg` for a load type (inverse of effectiveLoadKg for two-sided work). */
function enteredFor(effectiveKg: number, loadType: LoadType, bw: number | null, base: number): number | null {
  switch (loadType) {
    case 'per_side':
      return (effectiveKg - base) / 2;
    case 'per_dumbbell':
      return effectiveKg / 2;
    case 'bodyweight_added':
      return bw == null ? null : effectiveKg - bw;
    case 'assisted':
      return bw == null ? null : bw - effectiveKg;
    case 'none':
      return null;
    default:
      return effectiveKg;
  }
}

export function suggestProgression(input: ProgressionInput): ProgressionSuggestion {
  const { method, repMin, repMax, incrementKg } = input;
  const targetRir = input.targetRir ?? null;
  const loadType = input.loadType ?? 'total';
  const assisted = loadType === 'assisted';
  const sign = assisted ? -1 : 1;
  const topSet_ = (s: SessionSets) => topSet(s, sign);
  const last = input.history[0];
  if (method === 'manual') {
    return { action: 'none', weightKg: last ? (topSet_(last)?.weightKg ?? null) : null, targetReps: null, reason: 'Manual progression — previous performance shown for reference.', confidence: 'high' };
  }
  if (!last || !working(last).length) {
    return { action: 'none', weightKg: null, targetReps: repMin, reason: `No previous working sets. Pick a weight you can lift for ${repMin}–${repMax} reps with ${targetRir ?? 2} reps in reserve.`, confidence: 'low' };
  }
  const lastWork = working(last);
  const top = topSet_(last)!;
  const w = top.weightKg ?? 0;
  const inc = incrementKg > 0 ? incrementKg : 0;
  const round = (x: number) => (inc ? Math.max(0, roundTo(x, inc)) : Math.max(0, x));
  // "Up" means harder: more weight, or less assistance on an assisted machine.
  const up = (x: number) => round(x + sign * inc);
  const down = (x: number) => round(x - sign * inc);
  const harder = assisted ? 'one step less assistance' : 'one increment';

  if (input.deload) {
    const deloadW = assisted ? (inc ? down(w) : w) : round(w * 0.9);
    return {
      action: 'deload',
      weightKg: deloadW,
      targetReps: repMin,
      reason: `Deload week: about 10% easier${assisted ? ' (a little more assistance)' : ''} and stop well short of failure (3–4 RIR) to let fatigue dissipate.`,
      confidence: 'high',
    };
  }

  if (method === 'percentage') {
    // Estimates use the real load (bodyweight, both dumbbells, bar/sled), then convert back to the number you enter.
    const ctx = { bodyweightKg: input.bodyweightKg ?? null, baseWeightKg: input.baseWeightKg ?? null };
    const best = Math.max(0, ...input.history.slice(0, 6).flatMap((s) => working(s).map((x) => e1rm(effectiveLoadKg(x.weightKg, loadType, ctx) ?? 0, x.reps ?? 0, resolvedRir(x as never)))));
    const pct = input.percentage ?? null;
    if (!best) {
      return { action: 'none', weightKg: w, targetReps: repMin, reason: 'Not enough data for a percentage-based load (needs a set of 15 reps or fewer with a known load).', confidence: 'low' };
    }
    const targetEffective = pct ? best * pct : loadForReps(best, repMin, targetRir ?? 2);
    const entered = enteredFor(targetEffective, loadType, ctx.bodyweightKg, ctx.baseWeightKg ?? 0);
    if (entered == null) {
      return { action: 'none', weightKg: w, targetReps: repMin, reason: 'Percentage-based loading needs your bodyweight for this exercise — log a weigh-in first.', confidence: 'low' };
    }
    return {
      action: 'maintain',
      weightKg: round(entered),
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
      const failedTwice = prev && topSet_(prev)?.weightKg === w && working(prev).some((x) => (x.reps ?? 0) < repMin);
      if (failedTwice)
        return {
          action: 'decrease',
          weightKg: assisted ? down(w) : round(w * 0.9),
          targetReps: repMin,
          reason: `Missed ${repMin} reps at this weight two sessions in a row — reset about 10% and build back up.`,
          confidence: 'medium',
        };
      return { action: 'maintain', weightKg: w, targetReps: repMin, reason: `Repeat ${w ? 'this weight' : ''} and aim to complete ${repMin} reps on every set.`, confidence: 'medium' };
    }
    if (lowReadiness) return { action: 'maintain', weightKg: w, targetReps: repMin, reason: 'Readiness is low today — repeat last session instead of adding weight.', confidence: 'medium' };
    return { action: 'increase', weightKg: up(w), targetReps: repMin, reason: `All sets completed — add ${inc ? harder : 'weight'} (linear progression).`, confidence: 'high' };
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
      return {
        action: 'maintain',
        weightKg: w,
        targetReps: repMax,
        reason: `You reached ${repMax} reps but with ${minRir} RIR (target ${targetRir}). Own this weight with a little more in reserve before adding load.`,
        confidence: 'medium',
      };
    }
    if (lowReadiness) return { action: 'maintain', weightKg: w, targetReps: repMax, reason: 'You earned an increase, but readiness is low today — consider holding the weight.', confidence: 'medium' };
    if (loadType === 'none')
      return {
        action: 'add_reps',
        weightKg: null,
        targetReps: repMax + 1,
        reason: `Top of the range reached on a bodyweight movement — add a rep, slow the tempo, or add load (vest or belt) and log it as added weight.`,
        confidence: 'medium',
      };
    if (!inc) return { action: 'add_reps', weightKg: w, targetReps: repMax + 1, reason: 'Top of the range reached. No increment is set for this equipment — add a rep or set an increment.', confidence: 'medium' };
    // A jump that is large relative to the load (light dumbbells, big machine steps) is easier to earn with a couple of extra reps first.
    const jump = !assisted && w > 0 ? inc / w : 0;
    const bigJump = input.bigJumpFraction ?? 0.1;
    if (jump >= bigJump && minReps < repMax + 2) {
      return {
        action: 'add_reps',
        weightKg: w,
        targetReps: Math.min(repMax + 2, minReps + 1),
        reason: `You hit ${repMax} reps. The next step is a big jump (+${Math.round(jump * 100)}%), so build to ${repMax + 2} reps first, then add the increment.`,
        confidence: 'medium',
      };
    }
    return {
      action: 'increase',
      weightKg: up(w),
      targetReps: repMin,
      reason: `${requireAll ? 'All working sets' : 'Your top set'} hit ${repMax} reps${minRir != null ? ` with ${minRir}+ RIR` : ''}. Consider ${assisted ? 'using one step less assistance' : 'adding one increment'} and working back up from ${repMin}.`,
      confidence: 'high',
    };
  }

  if (topReps < repMin) {
    const prev = input.history[1];
    const prevTop = prev ? topSet_(prev) : null;
    const belowTwice = prevTop && prevTop.weightKg === w && (prevTop.reps ?? 0) < repMin;
    if (belowTwice && inc) {
      return {
        action: 'decrease',
        weightKg: down(w),
        targetReps: repMin,
        reason: `Below ${repMin} reps two sessions in a row — ${assisted ? 'add one step of assistance' : 'drop one increment'} and rebuild.`,
        confidence: 'medium',
      };
    }
    return { action: 'maintain', weightKg: w, targetReps: repMin, reason: `Last time you got ${topReps} reps, below the ${repMin}–${repMax} range. Keep the weight and aim for ${repMin}.`, confidence: 'medium' };
  }

  if (topReps === repMin && minReps <= repMin) {
    return {
      action: 'maintain',
      weightKg: w,
      targetReps: repMin + (repMax > repMin ? 1 : 0),
      reason: `${topReps} reps is the bottom of your ${repMin}–${repMax} range — keep the weight and try for another rep.`,
      confidence: 'high',
    };
  }

  return {
    action: 'add_reps',
    weightKg: w,
    targetReps: Math.min(repMax, topReps + 1),
    reason: `${topReps} reps is inside your ${repMin}–${repMax} range — keep the weight and attempt one more rep.`,
    confidence: 'high',
  };
}
