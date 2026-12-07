/** Training explanations (owned by the training screens). Keys must not clash with other files. */
import type { Explanation } from './types';

export const TRAINING_EXPLANATIONS = {} as const satisfies Record<string, Explanation>;
