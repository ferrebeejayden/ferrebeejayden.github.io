/** Workout explanations (owned by the workout screens). Keys must not clash with other files. */
import type { Explanation } from './types';

export const WORKOUT_EXPLANATIONS = {} as const satisfies Record<string, Explanation>;
