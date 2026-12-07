/** Plans explanations (owned by the plans screens). Keys must not clash with other files. */
import type { Explanation } from './types';

export const PLANS_EXPLANATIONS = {} as const satisfies Record<string, Explanation>;
