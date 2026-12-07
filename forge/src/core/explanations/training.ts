/** Training explanations (owned by the training screens). Keys must not clash with other files. */
import type { Explanation } from './types';

export const TRAINING_EXPLANATIONS = {
  training_plan_week: {
    title: 'Your week in the plan',
    body: [
      'Each day shows what your training plan has scheduled: a tick for a completed workout, a ring for one still to do, a moon for a rest day and a cross for a planned workout that was missed.',
      'Weekly plans follow the calendar week. Rotations (Push, Pull, Legs, Rest, repeat) show the current cycle instead, whatever the weekday.',
      'Rest days are never counted as missed. Workouts you do on other days count as extra.',
    ],
    tip: 'Missed a day? Open the plan and shift the schedule rather than doubling up.',
  },
  training_collections: {
    title: 'Workout collections',
    body: [
      'Collections group your saved workouts, for example by training block or by gym. Favourites always appear first.',
      'Deleting a collection keeps its workouts; they move to “No collection”. Your workout history is never changed.',
    ],
  },
  training_session_volume: {
    title: 'Workout volume',
    body: [
      'Volume is the total weight lifted in working sets: weight × reps, added up. Warm-up sets are not counted.',
      'Bodyweight and assisted exercises use your bodyweight on the day, and one-sided sets count each side, so workouts can be compared fairly.',
    ],
  },
  training_history: {
    title: 'Workout history',
    body: [
      'Every finished workout is kept here, newest first. Editing or deleting a saved workout never changes what you logged.',
      'Search by workout or exercise name, or filter by period, personal records or the saved workout it came from.',
    ],
  },
} as const satisfies Record<string, Explanation>;
