/**
 * How much one set counts for a muscle: the single muscle-contribution model every volume figure
 * uses (plan previews and the generator, the workout editor, Progress, the muscle map, the coach).
 *
 *   direct      the muscle is a main mover (the exercise's primary list)        1
 *   secondary   a meaningful assistant, moving under load (secondary list)       0.5
 *   incidental  a stabiliser, grip or bracing only (built-ins' stabiliser list)  0
 *   warm-up     any warm-up set                                                  0
 *
 * The half set is an estimate: how much an assisting muscle works varies with the exercise and
 * the lifter, so screens show it apart from direct sets and label the sum as an estimate.
 *
 * Built-in exercises are graded by the rules in `src/data/exercises/muscleRoles.ts` (bracing,
 * grip and isometric holds are incidental; see docs/training-volume.md). Exercises the user
 * made keep their own lists: their secondary muscles count half, as they always did.
 *
 * Pure (no database): repositories pass the roles they read from `exercise_muscles`.
 */
import type { FocusArea, MuscleId, SetType } from '../types';
import { FOCUS_AREA_INFO, type ExerciseInfo } from './planTypes';

/** The four kinds of set contribution and their weights. */
export const CONTRIBUTION = { direct: 1, secondary: 0.5, incidental: 0, warmup: 0 } as const;
export type ContributionKind = keyof typeof CONTRIBUTION;

/** The weight of a meaningful secondary set (direct sets weigh 1). */
export const SECONDARY_WEIGHT = CONTRIBUTION.secondary;

/** A muscle's role in an exercise, as `exercise_muscles.role` stores it. */
export type MuscleRole = 'primary' | 'secondary' | 'stabiliser';

/** The muscle lists the model reads (a library entry, a custom exercise or plan lookup info). */
export interface MuscleLists {
  primary: readonly MuscleId[];
  secondary: readonly MuscleId[];
  /** Built-ins only: muscles that only stabilise, grip or brace (count 0). */
  stabilisers?: readonly MuscleId[];
}

/** The kind of contribution a role makes (null or unknown: incidental). */
export function kindOfRole(role: string | null | undefined): ContributionKind {
  if (role === 'primary') return 'direct';
  if (role === 'secondary') return 'secondary';
  return 'incidental';
}

/** How much one set counts for a muscle in this role. Warm-up sets never count. */
export function roleWeight(role: string | null | undefined, setType?: SetType | null): number {
  if (setType === 'warmup') return CONTRIBUTION.warmup;
  return CONTRIBUTION[kindOfRole(role)];
}

/** The role a muscle plays in an exercise (null: not listed). Primary wins over secondary. */
export function muscleRole(ex: MuscleLists, m: MuscleId): MuscleRole | null {
  if (ex.primary.includes(m)) return 'primary';
  if (ex.secondary.includes(m)) return 'secondary';
  if (ex.stabilisers?.includes(m)) return 'stabiliser';
  return null;
}

/** How much one working set of this exercise counts for each muscle it lists (0 entries left out). */
export function exerciseContribution(ex: MuscleLists): Map<MuscleId, number> {
  const out = new Map<MuscleId, number>();
  for (const m of ex.primary) out.set(m, CONTRIBUTION.direct);
  for (const m of ex.secondary) if (!out.has(m)) out.set(m, CONTRIBUTION.secondary);
  return out;
}

/**
 * The role an exercise plays for a focus area: direct when one of the area's muscles is a main
 * mover (upper chest: only through incline pressing), secondary when one assists (areas narrower
 * than a muscle, like the upper chest, get no secondary credit), else null.
 */
export function areaRole(info: Pick<ExerciseInfo, 'primary' | 'secondary' | 'pattern'>, area: FocusArea): 'primary' | 'secondary' | null {
  const A = FOCUS_AREA_INFO[area];
  if (info.primary.some((m) => A.muscles.includes(m))) return !A.patterns || A.patterns.includes(info.pattern) ? 'primary' : null;
  if (!A.patterns && info.secondary.some((m) => A.muscles.includes(m))) return 'secondary';
  return null;
}

/** Direct sets plus the half-weighted secondary estimate: the "estimated total". */
export const combinedSets = (direct: number, secondarySets: number) => direct + SECONDARY_WEIGHT * secondarySets;
