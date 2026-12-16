/**
 * The progression method a planned exercise starts with (1.6, TR-10). Generated plans used to
 * give every exercise double progression; the method now follows the lift:
 *
 *   heavy barbell main lifts on a strength plan (and a beginner's)   weight progression (linear)
 *   other weight × reps work: isolation, machines, dumbbells          double progression
 *   reps-only body-weight work                                        reps first, then harder
 *   holds and timed sets                                              time
 *   carries and distance work                                         distance
 *
 * Linear progression adds weight each session the reps are hit, which is how strength plans
 * and new lifters progress the main barbell lifts. Double progression (reps to the top of the
 * range, then more weight) suits lifts that move in bigger jumps relative to their load. The
 * user can change any of them in the workout editor.
 */
import type { EquipmentType } from '../types';
import type { ExerciseInfo, PlanExercise, PlanGoal, PlanLevel } from './planTypes';
import type { ProgressionMethod } from './progression';

/** Equipment where load goes up in small, even steps (plates on a bar). */
const BARBELL_LIKE: ReadonlySet<EquipmentType> = new Set(['barbell', 'trap_bar', 'smith_machine', 'ez_bar', 'landmine']);

export interface ProgressionContext {
  goal: PlanGoal;
  level: PlanLevel;
  /** The session's main lift (or a secondary heavy lift on a strength plan). */
  role: 'main' | 'secondary' | 'accessory';
}

/** The method an exercise starts with in a generated plan. */
export function defaultProgression(info: Pick<ExerciseInfo, 'equipment' | 'mechanic' | 'metric'> | null, ctx: ProgressionContext): ProgressionMethod {
  if (!info) return 'double';
  if (info.metric === 'duration' || info.metric === 'weight_duration') return 'time';
  if (info.metric === 'distance_duration' || info.metric === 'weight_distance') return 'distance';
  if (info.metric === 'reps_only') return 'bodyweight';
  const strength = ctx.goal === 'strength' || ctx.goal === 'powerlifting';
  const heavy = info.mechanic === 'compound' && BARBELL_LIKE.has(info.equipment);
  if (heavy && (ctx.role === 'main' || (strength && ctx.role === 'secondary')) && (strength || ctx.level === 'beginner')) return 'linear';
  return 'double';
}

/**
 * The method after swapping a planned exercise for another: a method that suits the old lift
 * (weight progression on a barbell) falls back to the new lift's own default when it no longer
 * fits (a machine, body weight or a timed hold).
 */
export function progressionAfterSwap(prev: Pick<PlanExercise, 'progression'>, info: Pick<ExerciseInfo, 'equipment' | 'mechanic' | 'metric'> | null): ProgressionMethod | null {
  const p = prev.progression ?? null;
  if (!p || !info) return p;
  if (info.metric !== 'weight_reps') return defaultProgression(info, { goal: 'hypertrophy', level: 'intermediate', role: 'accessory' });
  if (p === 'linear' && !(info.mechanic === 'compound' && BARBELL_LIKE.has(info.equipment))) return 'double';
  if (p === 'time' || p === 'distance' || p === 'bodyweight' || p === 'reps') return 'double';
  return p;
}
