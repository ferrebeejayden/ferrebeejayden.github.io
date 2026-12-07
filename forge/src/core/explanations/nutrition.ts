/** Nutrition explanations (owned by the nutrition screens). Keys must not clash with other files. */
import type { Explanation } from './types';

export const NUTRITION_EXPLANATIONS = {} as const satisfies Record<string, Explanation>;
