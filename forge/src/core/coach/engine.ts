/**
 * Runs every coaching rule over the gathered data and returns recommendations, most important
 * first. Pure and deterministic: the same data always gives the same list.
 */
import { missedWeekdayAdvice, recoveryReview, struggleAdvice } from './patterns';
import { nextSessionAdvice, plateauAdvice, restAdvice, substitutionAdvice } from './training';
import { volumeAdvice, weeklySummary } from './summary';
import type { CoachCategory, CoachData, CoachPriority, Recommendation } from './types';
import { bodyweightGoalAdvice, nutritionAdvice, recoveryAdvice, trainingGoalAdvice } from './wellbeing';

export * from './types';

const PRIORITY_ORDER: Record<CoachPriority, number> = { high: 0, medium: 1, low: 2, info: 3 };
const CATEGORY_ORDER: CoachCategory[] = ['recovery', 'struggle', 'plateau', 'substitution', 'schedule', 'overload', 'rep_range', 'nutrition', 'volume', 'goal', 'rest', 'weekly'];

/** How many exercises get next-session / rest / plateau cards (most-trained first). */
export const COACH_EXERCISE_LIMIT = 6;

export function runCoach(d: CoachData): Recommendation[] {
  const out: Recommendation[] = [];
  out.push(recoveryAdvice(d.recovery));
  const review = recoveryReview(d);
  if (review) out.push(review);
  out.push(weeklySummary(d.week, d.plan, d.unit));
  const missed = missedWeekdayAdvice(d.plannedDays, d.today);
  if (missed) out.push(missed);
  const sleepShort = d.recovery.sleepNights >= 3 && d.recovery.sleepAvgMin != null && d.recovery.sleepAvgMin < d.recovery.sleepGoalMin - 45;
  for (const ex of d.exercises.slice(0, COACH_EXERCISE_LIMIT)) {
    // A repeated struggle already says to hold and offers the plateau's options: one card, not
    // two or three (the next-session card is dropped when it would only say "hold" for it too).
    const struggle = struggleAdvice(ex, { unit: d.unit, available: d.gym?.available ?? null, readiness: d.readinessScore });
    const next = nextSessionAdvice(ex, { unit: d.unit, distanceUnit: d.distanceUnit, readiness: d.readinessScore, struggleShown: !!struggle });
    if (next) out.push(next);
    if (struggle) out.push(struggle);
    const plateau = struggle ? null : plateauAdvice(ex, { unit: d.unit, available: d.gym?.available ?? null, sleepShort });
    if (plateau) out.push(plateau);
    const rest = restAdvice(ex, { goal: d.goal, defaultSec: d.defaultRestSec, warmupSec: d.warmupRestSec });
    if (rest) out.push(rest);
  }
  out.push(...volumeAdvice(d));
  out.push(...substitutionAdvice(d.nextWorkout, d.gym));
  const bw = bodyweightGoalAdvice(d.bodyweight, d.unit);
  if (bw) out.push(bw);
  const tg = trainingGoalAdvice(d.goal, d.exercises, d.unit);
  if (tg) out.push(tg);
  const nut = nutritionAdvice(d.nutrition);
  if (nut) out.push(nut);
  return sortRecommendations(out);
}

export function sortRecommendations(recs: Recommendation[]): Recommendation[] {
  return recs
    .map((r, i) => ({ r, i }))
    .sort((a, b) => PRIORITY_ORDER[a.r.priority] - PRIORITY_ORDER[b.r.priority] || CATEGORY_ORDER.indexOf(a.r.category) - CATEGORY_ORDER.indexOf(b.r.category) || a.i - b.i)
    .map((x) => x.r);
}

/** Actionable items (not "not enough data", not plain info) — for the Home widget badge. */
export const actionable = (recs: Recommendation[]) => recs.filter((r) => !r.insufficient && r.priority !== 'info');
