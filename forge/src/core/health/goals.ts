/**
 * Optional daily goals (1.8). Water and step goals are the person's own choice: needs differ with
 * body size, activity, climate and job, so no single number is right for everyone. A goal of 0
 * means "no goal" (the preferences columns are NOT NULL, and goal history keeps 0 the same way).
 *
 * With no goal Forge shows the amounts only: no percentage, no "days at goal", no daily quest and
 * no reminder about falling short. A day without a goal is never counted as missed.
 *
 * New installs start without water and step goals; an existing install keeps the goals it has.
 * Pure: no React or database imports (tests/optionalGoals.test.ts).
 */

/** Stored goal value meaning "no goal". */
export const NO_GOAL = 0;

/** True when `goal` is a real goal (a positive number). 0, null and junk all mean no goal. */
export function hasGoal(goal: number | null | undefined): goal is number {
  return typeof goal === 'number' && Number.isFinite(goal) && goal > 0;
}

/** value / goal, or null when there is no value or no goal (never a division by 0). */
export function goalProgress(value: number | null | undefined, goal: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || !hasGoal(goal)) return null;
  return value / goal;
}

/** Whole percent of the goal, or null without a goal (see goalProgress). */
export function goalPercent(value: number | null | undefined, goal: number | null | undefined): number | null {
  const p = goalProgress(value, goal);
  return p == null ? null : Math.round(p * 100);
}

/** Goals a brand-new install starts with. Sleep keeps its 8-hour default (it has a range most adults share). */
export const NEW_INSTALL_GOALS = { water_goal_ml: NO_GOAL, step_goal: NO_GOAL } as const;

/**
 * Where the water-goal field starts when someone without a goal sets one: 2 litres, a common
 * round number to edit, not a recommendation (the field says so).
 */
export const SUGGESTED_WATER_GOAL_ML = 2000;

/** Step goal limits when one is set (the Steps screen and Profile › Goals). */
export const STEP_GOAL_RANGE: [number, number] = [1000, 50000];

/**
 * Where the step-goal control starts when someone sets a goal for the first time: their own usual
 * daily steps when known (rounded to 500), else 7,500. Only a starting point for the stepper.
 */
export function suggestedStepGoal(avgSteps: number | null | undefined): number {
  if (avgSteps == null || !Number.isFinite(avgSteps) || avgSteps <= 0) return 7500;
  const rounded = Math.round(avgSteps / 500) * 500;
  return Math.max(STEP_GOAL_RANGE[0], Math.min(STEP_GOAL_RANGE[1], rounded));
}
