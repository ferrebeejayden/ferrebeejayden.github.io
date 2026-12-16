/**
 * Progressive-overload suggestions (pure). Every suggestion carries the reason in plain gym
 * language, and none is ever applied by itself: the workout shows it and the lifter chooses
 * "Use" or "Not today" (features/workout). Methods:
 *
 *  - double:      reps up to the top of the range, then one increment (the default);
 *  - linear:      weight progression, one increment each session the reps are hit;
 *  - percentage:  strength-focused, a percentage of the estimated one-rep max;
 *  - reps:        rep progression for reps-only work, one rep at a time to the top of the range,
 *                 then a harder variation or added load;
 *  - bodyweight:  reps first, then a harder variation, added load or a slower tempo;
 *  - time:        holds and timed sets, about 5–10 % longer, capped (then make it harder);
 *  - distance:    carries and cardio, about 5 % further;
 *  - manual:      no suggestion, last time shown for reference.
 *
 * Safety comes after the method and only ever holds: a deload week, low readiness, pain noted on
 * the exercise last time, or a heavy compound lift taken to failure never earn an increase.
 * Repeated struggle (two sessions below the range, or grinding at 0 RIR without progress) holds
 * the weight and points at a smaller jump or a substitute. Rehab exercises get no suggestion.
 */
import { roundTo } from '../units';
import { e1rm, loadForReps } from './e1rm';
import { effectiveLoadKg, resolvedRir } from './load';
import type { LoadType, SetType, TrackingMetric } from '../types';

export type ProgressionMethod = 'double' | 'linear' | 'percentage' | 'manual' | 'reps' | 'bodyweight' | 'time' | 'distance';

/** Plain names for each method (settings, coach inputs, the suggestion's details). */
export const PROGRESSION_METHOD_LABELS: Record<ProgressionMethod, string> = {
  double: 'Double progression (reps, then weight)',
  linear: 'Weight progression (add weight each session)',
  percentage: 'Strength-focused (% of estimated 1RM)',
  reps: 'Rep progression (one rep at a time)',
  bodyweight: 'Bodyweight (reps, then make it harder)',
  time: 'Time (hold a little longer)',
  distance: 'Distance (go a little further)',
  manual: 'Manual (no suggestions)',
};

export interface SessionSets {
  /** epoch ms of the session */
  at: number;
  /** The note written on the exercise that day, if any. */
  notes?: string | null;
  sets: {
    setType: SetType;
    weightKg: number | null;
    reps: number | null;
    rir?: number | null;
    rpe?: number | null;
    completed: boolean;
    durationSec?: number | null;
    distanceM?: number | null;
    /** A note on the set ("slight pain at the bottom"). */
    notes?: string | null;
  }[];
}

export interface ProgressionInput {
  method: ProgressionMethod;
  repMin: number;
  repMax: number;
  /** Target reps-in-reserve for working sets (e.g. 1–2). */
  targetRir?: number | null;
  /** Smallest available load change for this exercise in kg (per side for per_side loads). */
  incrementKg: number;
  /** Most recent first. Only completed sessions, and only with the same load type (see exerciseHistory). */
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
  /** What is logged (default weight × reps). Reps-only, timed and distance work pick their own method. */
  metric?: TrackingMetric;
  /** Compound or isolation: heavy compound lifts are never pushed to failure. */
  mechanic?: 'compound' | 'isolation' | null;
  /** Library category: rehab gets no suggestion; mobility and stretching holds are capped lower. */
  category?: string | null;
  /** The exercise's standing notes (saved workout or exercise settings), so a cue isn't read as a pain note. */
  standingNotes?: string | null;
  /** Longest hold worth suggesting, in seconds (past it, make the exercise harder instead). */
  maxDurationSec?: number | null;
}

export type ProgressionAction = 'increase' | 'add_reps' | 'maintain' | 'decrease' | 'deload' | 'harder' | 'none';

/** Which safety rule held the suggestion, if any. */
export type ProgressionHold = 'deload' | 'readiness' | 'pain' | 'failure' | 'struggle';

export interface ProgressionSuggestion {
  action: ProgressionAction;
  weightKg: number | null;
  targetReps: number | null;
  /** Human-readable explanation (shown to the user). */
  reason: string;
  confidence: 'low' | 'medium' | 'high';
  /** Suggested time for timed sets (seconds). */
  durationSec?: number | null;
  /** Suggested distance (metres). */
  distanceM?: number | null;
  /** The method actually used (reps-only, timed and distance work choose their own). */
  method?: ProgressionMethod;
  /** The safety rule or struggle check that held the numbers. */
  hold?: ProgressionHold | null;
  /** Offer substitutes: repeated struggle, pain, or a harder variation. */
  alternatives?: boolean;
}


const working = (s: SessionSets) => s.sets.filter((x) => x.completed && x.setType !== 'warmup' && x.reps != null && x.reps > 0);
const timed = (s: SessionSets) => s.sets.filter((x) => x.completed && x.setType !== 'warmup' && (x.durationSec ?? 0) > 0);
const distanced = (s: SessionSets) => s.sets.filter((x) => x.completed && x.setType !== 'warmup' && (x.distanceM ?? 0) > 0);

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

/**
 * The method that fits what is logged: timed and distance work progress time and distance,
 * reps-only work progresses reps, and a weight × reps exercise with no load is bodyweight work.
 * Manual always stays manual.
 */
export function methodFor(method: ProgressionMethod | string | null | undefined, metric: TrackingMetric = 'weight_reps', loadType: LoadType = 'total'): ProgressionMethod {
  const m = (method && method in PROGRESSION_METHOD_LABELS ? method : 'double') as ProgressionMethod;
  if (m === 'manual') return 'manual';
  if (metric === 'duration' || metric === 'weight_duration') return 'time';
  if (metric === 'distance_duration' || metric === 'weight_distance') return 'distance';
  if (metric === 'reps_only') return m === 'bodyweight' ? 'bodyweight' : 'reps';
  if (m === 'time' || m === 'distance') return 'double';
  if (loadType === 'none') return m === 'reps' ? 'reps' : 'bodyweight';
  // Rep progression with a load is double progression one rep at a time.
  return m === 'reps' || m === 'bodyweight' ? 'double' : m;
}

// ───────────── Notes ─────────────

const PAIN = /\b(pain|painful|hurts?|hurting|hurt|injur(?:y|ed|ies)|tweak(?:ed)?|strain(?:ed)?|sprain(?:ed)?|twinge|aching|sharp)\b/i;
const NOT_PAIN = /\b(?:no|without|zero|any)\s+(?:pain|hurt|twinges?)\b|\bpain[-\s]?free\b|\bdid(?:n['’]?t| not) hurt\b|\bstop if (?:it )?(?:hurts|painful)\b|\bif (?:it )?(?:hurts|painful)\b/gi;

/** True when a note mentions pain or an injury ("no pain", "pain-free" and "stop if it hurts" don't count). */
export function mentionsPain(text: string | null | undefined): boolean {
  if (!text) return false;
  return PAIN.test(text.replace(NOT_PAIN, ' '));
}

/** Pain noted on the exercise in a session: on a set, or on the exercise (unless it is the standing cue). */
function painNoted(s: SessionSets | undefined, standing: string | null | undefined): boolean {
  if (!s) return false;
  const log = s.notes?.trim();
  if (log && log !== standing?.trim() && mentionsPain(log)) return true;
  return s.sets.some((x) => x.completed && mentionsPain(x.notes));
}

// ───────────── Text helpers ─────────────

/** "45 s", "1:30", "1:02:03". */
export function secondsText(sec: number): string {
  const s = Math.round(sec);
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

// ───────────── Entry point ─────────────

export function suggestProgression(input: ProgressionInput): ProgressionSuggestion {
  const method = methodFor(input.method, input.metric, input.loadType);
  if (method === 'manual') {
    const last = input.history[0];
    const sign = input.loadType === 'assisted' ? -1 : 1;
    return { action: 'none', weightKg: last ? (topSet(last, sign)?.weightKg ?? null) : null, targetReps: null, reason: 'Manual progression — previous performance shown for reference.', confidence: 'high', method };
  }
  if (input.category === 'rehab') {
    return { action: 'none', weightKg: null, targetReps: null, reason: 'Rehab exercise: follow the plan from your physio or clinician. Forge doesn’t change it.', confidence: 'high', method };
  }
  let s: ProgressionSuggestion;
  switch (method) {
    case 'time':
      s = timeProgression(input);
      break;
    case 'distance':
      s = distanceProgression(input);
      break;
    case 'reps':
    case 'bodyweight':
      s = repProgression(input, method);
      break;
    default:
      s = loadProgression({ ...input, method });
  }
  return applySafety(input, { ...s, method });
}

// ───────────── Safety (holds only) ─────────────

interface LastTop {
  weightKg: number | null;
  reps: number | null;
  durationSec: number | null;
  distanceM: number | null;
}

function lastTop(input: Pick<ProgressionInput, 'history' | 'loadType'>): LastTop | null {
  const last = input.history[0];
  if (!last) return null;
  const sign = input.loadType === 'assisted' ? -1 : 1;
  const top = topSet(last, sign);
  const t = timed(last);
  const d = distanced(last);
  if (!top && !t.length && !d.length) return null;
  return {
    weightKg: top?.weightKg ?? (t[0] ?? d[0])?.weightKg ?? null,
    reps: top?.reps ?? null,
    durationSec: t.length ? Math.max(...t.map((x) => x.durationSec ?? 0)) : null,
    distanceM: d.length ? Math.max(...d.map((x) => x.distanceM ?? 0)) : null,
  };
}

/**
 * True when the suggestion adds load over last time's top set: more weight, or less assistance
 * on an assisted machine. The logger asks before using one of these ("Use"); a suggestion that
 * keeps or lowers the load (another rep, a few more seconds, a deload) is today's target as is.
 */
export function addsLoad(input: Pick<ProgressionInput, 'history' | 'loadType'>, s: Pick<ProgressionSuggestion, 'weightKg' | 'action'>): boolean {
  if (s.weightKg == null || s.action === 'none' || s.action === 'harder') return false;
  const top = lastTop(input);
  if (top?.weightKg == null) return false;
  const sign = input.loadType === 'assisted' ? -1 : 1;
  return sign * s.weightKg > sign * top.weightKg + 1e-9;
}

/** True when the suggestion asks for more than last time (more load, reps, time or distance, or a harder version). */
function goesUp(s: ProgressionSuggestion, top: LastTop, sign: number): boolean {
  if (s.action === 'increase' || s.action === 'add_reps' || s.action === 'harder') return true;
  if (s.action !== 'maintain') return false;
  if (s.weightKg != null && top.weightKg != null && sign * s.weightKg > sign * top.weightKg + 1e-9) return true;
  if (s.durationSec != null && top.durationSec != null && s.durationSec > top.durationSec) return true;
  if (s.distanceM != null && top.distanceM != null && s.distanceM > top.distanceM) return true;
  return false;
}

function applySafety(input: ProgressionInput, s: ProgressionSuggestion): ProgressionSuggestion {
  if (s.action === 'none' || s.action === 'deload' || input.deload) return s;
  const top = lastTop(input);
  if (!top) return s;
  const sign = input.loadType === 'assisted' ? -1 : 1;
  const hold = (reason: string, why: ProgressionHold, alternatives = false): ProgressionSuggestion => ({
    action: 'maintain',
    weightKg: top.weightKg,
    targetReps: top.reps,
    durationSec: top.durationSec,
    distanceM: top.distanceM,
    reason,
    confidence: 'medium',
    method: s.method,
    hold: why,
    alternatives: alternatives || !!s.alternatives,
  });
  // Pain overrides everything else, even a hold: suggest no more than last time.
  if (painNoted(input.history[0], input.standingNotes)) {
    return hold('You noted pain on this exercise last time. Hold last time’s numbers or go lighter, and stop if it hurts. If it keeps hurting, try a substitute and get it checked.', 'pain', true);
  }
  if (!goesUp(s, top, sign)) return s;
  const last = input.history[0]!;
  const heavyCompound = input.mechanic === 'compound' && input.repMax <= 6 && (input.metric ?? 'weight_reps') === 'weight_reps';
  if (heavyCompound && working(last).some((x) => resolvedRir(x) === 0)) {
    return hold('You went to failure on a heavy compound lift last time. Hold the weight and stop 1–2 reps short — it’s safer and builds strength just as well.', 'failure');
  }
  if (input.readiness != null && input.readiness < 40) {
    return hold('Readiness is low today — hold last time’s numbers instead of adding.', 'readiness');
  }
  return s;
}

// ───────────── Weight × reps ─────────────

/** Sessions in a row (most recent first) at the same top weight whose top set was below `repMin`. */
function belowRangeStreak(history: SessionSets[], w: number, sign: number, repMin: number): number {
  let n = 0;
  for (const h of history) {
    const t = topSet(h, sign);
    if (!t || (t.weightKg ?? 0) !== w || (t.reps ?? 0) >= repMin) break;
    n++;
  }
  return n;
}

/** Two sessions in a row at the same weight taken to 0 RIR with no more reps than the time before. */
function grindingWithoutProgress(history: SessionSets[], w: number, sign: number): boolean {
  const [a, b] = history;
  if (!a || !b) return false;
  const ta = topSet(a, sign);
  const tb = topSet(b, sign);
  if (!ta || !tb || (ta.weightKg ?? 0) !== w || (tb.weightKg ?? 0) !== w) return false;
  const atZero = (s: SessionSets) => working(s).some((x) => (x.weightKg ?? 0) === w && resolvedRir(x) === 0);
  return atZero(a) && atZero(b) && (ta.reps ?? 0) <= (tb.reps ?? 0);
}

function loadProgression(input: ProgressionInput & { method: 'double' | 'linear' | 'percentage' }): ProgressionSuggestion {
  const { method, repMin, repMax, incrementKg } = input;
  const targetRir = input.targetRir ?? null;
  const loadType = input.loadType ?? 'total';
  const assisted = loadType === 'assisted';
  const sign = assisted ? -1 : 1;
  const topSet_ = (s: SessionSets) => topSet(s, sign);
  const last = input.history[0];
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
  const harder = assisted ? 'one step less assistance' : 'one increment';
  const struggleReason = (what: string) =>
    `${what} Hold the weight; consider a smaller jump${assisted ? ' (or a little more assistance)' : ''} or a substitute.`;

  if (input.deload) {
    const down = (x: number) => round(x - sign * inc);
    const deloadW = assisted ? (inc ? down(w) : w) : round(w * 0.9);
    return {
      action: 'deload',
      weightKg: deloadW,
      targetReps: repMin,
      reason: `Deload week: about 10% easier${assisted ? ' (a little more assistance)' : ''} and stop well short of failure (3–4 RIR) to let fatigue dissipate.`,
      confidence: 'high',
      hold: 'deload',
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
  const below = belowRangeStreak(input.history, w, sign, repMin);

  if (method === 'linear') {
    const hitAll = atWeight.every((x) => (x.reps ?? 0) >= repMin);
    if (!hitAll) {
      const prev = input.history[1];
      const failedTwice = prev && topSet_(prev)?.weightKg === w && working(prev).some((x) => (x.reps ?? 0) < repMin);
      if (failedTwice)
        return {
          action: 'maintain',
          weightKg: w,
          targetReps: repMin,
          reason: struggleReason(`Missed ${repMin} reps at this weight two sessions in a row.`),
          confidence: 'medium',
          hold: 'struggle',
          alternatives: true,
        };
      return { action: 'maintain', weightKg: w, targetReps: repMin, reason: `Repeat ${w ? 'this weight' : ''} and aim to complete ${repMin} reps on every set.`, confidence: 'medium' };
    }
    if (grindingWithoutProgress(input.history, w, sign))
      return { action: 'maintain', weightKg: w, targetReps: repMin, reason: struggleReason('Two sessions in a row at this weight went to failure without more reps.'), confidence: 'medium', hold: 'struggle', alternatives: true };
    if (lowReadiness) return { action: 'maintain', weightKg: w, targetReps: repMin, reason: 'Readiness is low today — repeat last session instead of adding weight.', confidence: 'medium', hold: 'readiness' };
    return { action: 'increase', weightKg: up(w), targetReps: repMin, reason: `All sets completed — add ${inc ? harder : 'weight'} (weight progression).`, confidence: 'high' };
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

  if (below >= 2) {
    return {
      action: 'maintain',
      weightKg: w,
      targetReps: repMin,
      reason: struggleReason(`Below ${repMin} reps at this weight ${below} sessions in a row.`),
      confidence: 'medium',
      hold: 'struggle',
      alternatives: true,
    };
  }
  if (grindingWithoutProgress(input.history, w, sign) && topReps < repMax) {
    return { action: 'maintain', weightKg: w, targetReps: Math.max(repMin, topReps), reason: struggleReason('Two sessions in a row at this weight went to failure without another rep.'), confidence: 'medium', hold: 'struggle', alternatives: true };
  }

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
    if (lowReadiness) return { action: 'maintain', weightKg: w, targetReps: repMax, reason: 'You earned an increase, but readiness is low today — consider holding the weight.', confidence: 'medium', hold: 'readiness' };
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

// ───────────── Reps only / bodyweight ─────────────

function repProgression(input: ProgressionInput, method: 'reps' | 'bodyweight'): ProgressionSuggestion {
  const { repMin, repMax } = input;
  const last = input.history[0];
  const keepW = input.loadType === 'bodyweight_added' || input.loadType === 'assisted';
  if (!last || !working(last).length) {
    return { action: 'none', weightKg: null, targetReps: repMin, reason: `No previous sets. Aim for ${repMin}–${repMax} clean reps, stopping with 1–2 in reserve.`, confidence: 'low' };
  }
  const sets = working(last);
  const w = keepW ? (topSet(last, input.loadType === 'assisted' ? -1 : 1)?.weightKg ?? null) : null;
  const top = Math.max(...sets.map((x) => x.reps ?? 0));
  const min = Math.min(...sets.map((x) => x.reps ?? 0));
  const harderWays = method === 'bodyweight' ? 'a harder variation, added load (log it as added weight) or a slower tempo (3 seconds down)' : 'a harder variation or added load';

  if (input.deload) {
    return { action: 'deload', weightKg: w, targetReps: Math.max(1, Math.round(top * 0.7)), reason: 'Deload week: about a third fewer reps, easy effort, to let fatigue settle.', confidence: 'high', hold: 'deload' };
  }
  // Two sessions in a row under the range: hold and look at an easier version.
  const prev = input.history[1];
  const prevTop = prev && working(prev).length ? Math.max(...working(prev).map((x) => x.reps ?? 0)) : null;
  if (prevTop != null && top < repMin && prevTop < repMin) {
    return {
      action: 'maintain',
      weightKg: w,
      targetReps: top,
      reason: `Below ${repMin} reps two sessions in a row. Hold here; consider an easier variation (or assistance) or a substitute, and build back up.`,
      confidence: 'medium',
      hold: 'struggle',
      alternatives: true,
    };
  }
  if (min >= repMax) {
    return {
      action: 'harder',
      weightKg: w,
      targetReps: repMin,
      reason: `You hit ${repMax} reps on every set. Make it harder rather than longer: ${harderWays}, then build back up from ${repMin}.`,
      confidence: 'medium',
      alternatives: true,
    };
  }
  // Easy sets (3+ in reserve) can take two more reps; otherwise one, never past the top of the range.
  const rirs = sets.map((x) => resolvedRir(x)).filter((x): x is number => x != null);
  const easy = method === 'bodyweight' && rirs.length > 0 && Math.min(...rirs) >= 3;
  const next = Math.min(repMax, Math.max(repMin, top + (easy ? 2 : 1)));
  return {
    action: 'add_reps',
    weightKg: w,
    targetReps: next,
    reason:
      top < repMin
        ? `Last time your best set was ${top} reps. Aim for ${next} with good form.`
        : `${top} reps last time, inside your ${repMin}–${repMax} range — add ${next - top === 1 ? 'a rep' : `${next - top} reps`}, stopping with a rep or two in reserve.`,
    confidence: 'high',
  };
}

// ───────────── Time ─────────────

/** Default longest hold worth suggesting: cardio 60 min, mobility and stretching 1 min, other holds 2 min. */
export function defaultMaxDuration(category: string | null | undefined): number {
  if (category === 'cardio') return 3600;
  if (category === 'stretching' || category === 'mobility') return 60;
  return 120;
}

function timeProgression(input: ProgressionInput): ProgressionSuggestion {
  const last = input.history[0];
  const sets = last ? timed(last) : [];
  if (!sets.length) {
    return { action: 'none', weightKg: null, targetReps: null, reason: 'No previous time. Start with a length you can hold with good form.', confidence: 'low' };
  }
  const top = Math.max(...sets.map((x) => x.durationSec ?? 0));
  const w = sets.find((x) => x.durationSec === top)?.weightKg ?? null;
  const cap = input.maxDurationSec ?? defaultMaxDuration(input.category);
  const step = top >= 600 ? 60 : top >= 120 ? 15 : 5;
  const base = { weightKg: w, targetReps: null } as const;
  if (input.deload) {
    return { ...base, action: 'deload', durationSec: Math.max(step, Math.round((top * 0.7) / step) * step), reason: 'Deload week: about 30% shorter at an easy effort.', confidence: 'high', hold: 'deload' };
  }
  const prev = input.history[1];
  const prevTop = prev && timed(prev).length ? Math.max(...timed(prev).map((x) => x.durationSec ?? 0)) : null;
  if (prevTop != null && top < prevTop * 0.9) {
    return { ...base, action: 'maintain', durationSec: top, reason: `${secondsText(top)} last time, down from ${secondsText(prevTop)}. Hold ${secondsText(top)} with good form before adding time.`, confidence: 'medium' };
  }
  if (top >= cap) {
    return {
      ...base,
      action: 'harder',
      durationSec: cap,
      reason: `You held ${secondsText(top)}. Past ${secondsText(cap)}, make it harder (a harder variation or added load) rather than longer.`,
      confidence: 'medium',
      alternatives: true,
    };
  }
  // About 5–10% longer, in sensible steps, never past the cap.
  const next = Math.min(cap, Math.max(top + step, Math.round((top * 1.075) / step) * step));
  return { ...base, action: 'increase', durationSec: next, reason: `${secondsText(top)} last time. Add about 5–10% (${secondsText(next)}), keeping good form throughout.`, confidence: 'high' };
}

// ───────────── Distance ─────────────

function distanceStep(m: number): number {
  if (m < 200) return 5;
  if (m < 1000) return 10;
  if (m < 5000) return 100;
  return 250;
}

function distanceProgression(input: ProgressionInput): ProgressionSuggestion {
  const last = input.history[0];
  const sets = last ? distanced(last) : [];
  if (!sets.length) {
    return { action: 'none', weightKg: null, targetReps: null, reason: 'No previous distance. Start with a distance you can cover comfortably.', confidence: 'low' };
  }
  const top = Math.max(...sets.map((x) => x.distanceM ?? 0));
  const w = sets.find((x) => x.distanceM === top)?.weightKg ?? null;
  const step = distanceStep(top);
  const base = { weightKg: w, targetReps: null } as const;
  if (input.deload) {
    return { ...base, action: 'deload', distanceM: Math.max(step, Math.round((top * 0.7) / step) * step), reason: 'Deload week: about 30% less distance at an easy effort.', confidence: 'high', hold: 'deload' };
  }
  const prev = input.history[1];
  const prevTop = prev && distanced(prev).length ? Math.max(...distanced(prev).map((x) => x.distanceM ?? 0)) : null;
  if (prevTop != null && top < prevTop * 0.9) {
    return { ...base, action: 'maintain', distanceM: top, reason: 'Shorter than the time before. Repeat last time’s distance before adding more.', confidence: 'medium' };
  }
  const next = Math.max(top + step, Math.round((top * 1.05) / step) * step);
  return { ...base, action: 'increase', distanceM: next, reason: 'Last time’s distance plus about 5%. Build distance by no more than about 10% a week.', confidence: 'high' };
}
