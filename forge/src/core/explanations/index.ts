/**
 * Built-in coaching explanations behind the "i" buttons. Plain language, evidence-informed,
 * free and offline: no AI service is needed to understand why Forge suggests something.
 * Keep each one short: what it is, how Forge uses it, and what the user can change.
 *
 * Each area keeps its own file; this index merges them (a duplicate key fails the test in
 * tests/explanations.test.ts).
 */
import { CORE_EXPLANATIONS } from './core';
import { HOME_EXPLANATIONS } from './home';
import { NUTRITION_EXPLANATIONS } from './nutrition';
import { PLANS_EXPLANATIONS } from './plans';
import { TRAINING_EXPLANATIONS } from './training';
import type { Explanation } from './types';
import { WORKOUT_EXPLANATIONS } from './workout';

export type { Explanation } from './types';

export const EXPLANATION_SOURCES = { core: CORE_EXPLANATIONS, nutrition: NUTRITION_EXPLANATIONS, training: TRAINING_EXPLANATIONS, plans: PLANS_EXPLANATIONS, workout: WORKOUT_EXPLANATIONS, home: HOME_EXPLANATIONS } as const;

export const EXPLANATIONS = {
  ...CORE_EXPLANATIONS,
  ...NUTRITION_EXPLANATIONS,
  ...TRAINING_EXPLANATIONS,
  ...PLANS_EXPLANATIONS,
  ...WORKOUT_EXPLANATIONS,
  ...HOME_EXPLANATIONS,
} satisfies Record<string, Explanation>;

export type ExplanationKey = keyof typeof EXPLANATIONS;
