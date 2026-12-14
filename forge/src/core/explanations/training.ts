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
  training_week_strip: {
    title: 'Your training week',
    body: [
      'A filled day is a workout you did. A ring is a workout still to do, and a dashed ring is one you moved to that day yourself. Moving your whole plan (“Shift my plan”) keeps days looking planned, not moved.',
      'A short line marks a rest day, a blue dot cardio, a green dot active recovery and a red dot a planned workout that was missed. “×2” means two workouts that day.',
      'Rest, cardio and recovery days are never counted as missed. Tap any day to see it, start it, move it or plan something.',
    ],
  },
  training_week_progress: {
    title: 'This week',
    body: [
      '“2 of 4 this week” counts planned strength workouts done this week. Recovery sessions, cardio and rest days are not in it, and a workout you skip on purpose leaves the count.',
      'Without a plan, it counts workouts against the training days from your setup, if you set any.',
    ],
  },
  training_strength_progress: {
    title: 'Strength progress',
    body: [
      'Each lift shows your latest top set as you entered it, the trend of your last sessions and your heaviest set on record. Choose the lifts you want; until you do, Forge picks your most-trained main lifts.',
      'Est. 1RM is an estimate of the most you could lift once, worked out from a set of up to 15 reps and how close to failure it was (Epley). It is not a tested max.',
      'Numbers only compare with the same kind of load: per side, per dumbbell, total, or a machine stack. Sessions logged another way are left out, and the card says so.',
    ],
    tip: 'Ranks appear here when exercise mastery is on. They describe practice in Forge, not strength standards.',
  },
  training_history: {
    title: 'Workout history',
    body: [
      'Every finished workout is kept here, newest first. Editing or deleting a saved workout never changes what you logged.',
      'Search by workout or exercise name, or filter by period, personal records or the saved workout it came from.',
    ],
  },
} as const satisfies Record<string, Explanation>;
