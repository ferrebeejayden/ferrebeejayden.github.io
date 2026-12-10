/**
 * "Compared with last time" for the workout summary (pure). Builds on core/training/compare:
 * each exercise gets a verdict and the changes a lifter looks for (weight, reps, volume, est.
 * 1RM and effort), and the session gets one honest headline.
 *
 * Intentional reductions are never called worse: in a deload session, or when the plan set a
 * lighter target than last time, a lower top set is "lighter by plan" (shown neutrally).
 * Effort (average RIR) is reported, not judged: fewer reps in reserve is harder, not better.
 */
import { compareTopSet, type LogStats } from '@/core/training/compare';
import { LOAD_TYPE_LABELS, type LoadType } from '@/core/types';

export type ComparisonVerdict = 'improved' | 'matched' | 'lower' | 'lighter_by_plan' | 'first_time' | 'not_comparable';

/**
 * Why an exercise isn't compared: logged with another load type last time (20 kg per dumbbell is
 * not 20 kg total), or done on another machine with no history on this one (stacks differ).
 */
export type NotComparableReason = 'load_type' | 'machine';

export type StatsWithEffort = LogStats & {
  /** Average reps in reserve over working sets (RPE converted), null when none recorded. */
  avgRir: number | null;
};

export interface ExerciseComparisonInput {
  exerciseId: string;
  name: string;
  current: StatsWithEffort;
  /** The last comparable time (same machine when one is recorded); null = first time. */
  previous: StatsWithEffort | null;
  previousDate?: string | null;
  previousSessionId?: string | null;
  /** The last time was on another machine and this machine has no history yet. */
  machineChanged?: boolean;
  /** Heaviest working-set target the plan set today (kg, entered weight), when there was one. */
  plannedTopKg?: number | null;
}

export interface ExerciseComparisonRow extends ExerciseComparisonInput {
  verdict: ComparisonVerdict;
  /** Entered top-set weight change (kg); null when not comparable. */
  weightDiffKg: number | null;
  /** Heavier top set, or less assistance for assisted movements. */
  weightBetter: boolean | null;
  /** Top-set reps change. */
  repsDiff: number | null;
  /** Working-set volume change (fraction, 0.05 = +5 %). */
  volumePct: number | null;
  e1rmDiffKg: number | null;
  /** current − previous average RIR: negative means closer to failure (harder). */
  rirDiff: number | null;
  /** Set when the verdict is not_comparable. */
  reason?: NotComparableReason;
}

/** Volume and est. 1RM changes inside this band are "about the same". */
const VOLUME_SAME = 0.02;
const E1RM_SAME = 0.01;
const KG_EPS = 0.05;

/** True when today's planned top weight was below what was lifted last time. */
export function plannedLighter(plannedTopKg: number | null | undefined, previous: Pick<LogStats, 'topWeightKg' | 'loadType'> | null): boolean {
  if (plannedTopKg == null || previous?.topWeightKg == null) return false;
  // Assisted: a lighter session means more assistance (a higher entered number).
  return previous.loadType === 'assisted' ? plannedTopKg > previous.topWeightKg + KG_EPS : plannedTopKg < previous.topWeightKg - KG_EPS;
}

export function compareExercise(input: ExerciseComparisonInput, ctx: { deload?: boolean } = {}): ExerciseComparisonRow {
  const { current: cur, previous: prev } = input;
  const empty = { weightDiffKg: null, weightBetter: null, repsDiff: null, volumePct: null, e1rmDiffKg: null, rirDiff: null };
  if (!prev) return { ...input, ...empty, verdict: 'first_time' };
  if (cur.loadType !== prev.loadType) return { ...input, ...empty, verdict: 'not_comparable', reason: 'load_type' };
  if (input.machineChanged) return { ...input, ...empty, verdict: 'not_comparable', reason: 'machine' };

  const top = compareTopSet(cur, prev);
  const weightDiffKg = cur.topWeightKg != null && prev.topWeightKg != null ? cur.topWeightKg - prev.topWeightKg : null;
  const weightBetter = weightDiffKg == null || Math.abs(weightDiffKg) < KG_EPS ? null : cur.loadType === 'assisted' ? weightDiffKg < 0 : weightDiffKg > 0;
  const repsDiff = cur.topReps != null && prev.topReps != null ? cur.topReps - prev.topReps : null;
  const volumePct = prev.volumeKg > 0 && cur.volumeKg >= 0 ? (cur.volumeKg - prev.volumeKg) / prev.volumeKg : null;
  const e1rmDiffKg = cur.bestE1rm > 0 && prev.bestE1rm > 0 ? cur.bestE1rm - prev.bestE1rm : null;
  const e1rmPct = e1rmDiffKg != null ? e1rmDiffKg / prev.bestE1rm : null;
  const rirDiff = cur.avgRir != null && prev.avgRir != null ? cur.avgRir - prev.avgRir : null;

  let verdict: ComparisonVerdict;
  if (top.direction === 'up' || (e1rmPct != null && e1rmPct > E1RM_SAME)) verdict = 'improved';
  else if (top.direction === 'down') verdict = 'lower';
  else if ((volumePct != null && volumePct > VOLUME_SAME) || (top.direction == null && cur.reps > prev.reps)) verdict = 'improved';
  else if ((volumePct != null && volumePct < -VOLUME_SAME) || (top.direction == null && cur.reps < prev.reps)) verdict = 'lower';
  else verdict = 'matched';
  if (verdict === 'lower' && (ctx.deload || plannedLighter(input.plannedTopKg, prev))) verdict = 'lighter_by_plan';

  return { ...input, verdict, weightDiffKg, weightBetter, repsDiff, volumePct, e1rmDiffKg, rirDiff };
}

export interface ComparisonSummary {
  improved: number;
  matched: number;
  lower: number;
  lighterByPlan: number;
  firstTime: number;
  notComparable: number;
  /** Exercises with a like-for-like previous time. */
  compared: number;
  headline: string;
  /** positive = progress, neutral = steady/planned/first time, caution = mostly below last time. */
  tone: 'positive' | 'neutral' | 'caution';
}

export function summarizeComparison(rows: readonly ExerciseComparisonRow[], ctx: { deload?: boolean } = {}): ComparisonSummary {
  const count = (v: ComparisonVerdict) => rows.filter((r) => r.verdict === v).length;
  const s = {
    improved: count('improved'),
    matched: count('matched'),
    lower: count('lower'),
    lighterByPlan: count('lighter_by_plan'),
    firstTime: count('first_time'),
    notComparable: count('not_comparable'),
  };
  const compared = s.improved + s.matched + s.lower + s.lighterByPlan;
  const n = (k: number, word = 'exercise') => `${k} ${word}${k === 1 ? '' : 's'}`;
  let headline: string;
  let tone: ComparisonSummary['tone'] = 'neutral';
  if (ctx.deload) {
    headline = s.improved ? `Deload session, and still ahead on ${n(s.improved)}. Lighter loads were the plan.` : 'Deload session: lighter loads were the plan, so nothing here is a step back.';
  } else if (!compared) {
    headline = rows.length ? 'First time for these exercises. Next time you will see the change here.' : 'Nothing to compare yet.';
  } else if (!s.improved && !s.lower) {
    headline = s.lighterByPlan ? 'Matched last time, and lighter where the plan said so.' : 'Matched last time across the board.';
  } else if (s.improved && !s.lower) {
    headline = s.improved === compared ? `Progress on every exercise you can compare (${s.improved}).` : `Progress on ${s.improved} of ${n(compared)}; the rest held steady.`;
    tone = 'positive';
  } else if (s.improved >= s.lower) {
    headline = `Progress on ${n(s.improved)}, ${s.lower} below last time.`;
    tone = 'positive';
  } else {
    headline = `${s.improved ? `${n(s.improved)} up, ` : ''}${n(s.lower)} below last time. One session is just one data point.`;
    tone = s.lower > s.matched + s.improved ? 'caution' : 'neutral';
  }
  return { ...s, compared, headline, tone };
}

/** The badge and the one-line explanation for an exercise that isn't compared. */
export function notComparableText(r: Pick<ExerciseComparisonRow, 'reason' | 'current' | 'previous'>): { badge: string; text: string } {
  if (r.reason === 'load_type' && r.previous) {
    const was = LOAD_TYPE_LABELS[r.previous.loadType as LoadType]?.toLowerCase() ?? 'another load type';
    const now = LOAD_TYPE_LABELS[r.current.loadType as LoadType]?.toLowerCase() ?? 'another load type';
    return { badge: 'Different load type', text: `Last time was logged as ${was}, today as ${now}, so the numbers aren’t compared.` };
  }
  return { badge: 'Different machine', text: 'Last time was on another machine and this one has no history yet. Machine weights differ, so the numbers aren’t compared.' };
}

/** Where the whole-workout comparison comes from, in words. */
export function sessionBasisText(basis: 'saved_workout' | 'similar'): string {
  return basis === 'saved_workout' ? 'the last time you did this saved workout' : 'a similar workout (most of the same exercises)';
}

/** "+2.5", "−1", "±0" with a fixed number of decimals trimmed. */
export function signed(v: number, digits = 1): string {
  const r = Math.round(Math.abs(v) * 10 ** digits) / 10 ** digits;
  const t = String(r);
  return v > 0 && r > 0 ? `+${t}` : v < 0 && r > 0 ? `−${t}` : '±0';
}

/** Effort change in words ("harder", "easier", "same effort"). Not a judgement. */
export function effortText(rirDiff: number | null): string | null {
  if (rirDiff == null) return null;
  if (Math.abs(rirDiff) < 0.25) return 'same effort';
  return rirDiff < 0 ? 'closer to failure' : 'further from failure';
}
