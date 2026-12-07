/** Builder explanations. Keys must not clash with other files. */
import type { Explanation } from './types';

export const BUILDER_EXPLANATIONS = {
  builder_defaults: {
    title: 'Workout defaults',
    body: [
      'Defaults are the sets, reps, effort and rest this workout uses unless an exercise says otherwise. New exercises start with them.',
      'An exercise that follows a default is marked “Workout default” and changes when you change the default. Give it its own value and it is marked “Custom” and keeps that value; tap “Custom” to go back to the default.',
      'Each set can go further and have its own weight, reps and effort.',
    ],
  },
  builder_set_targets: {
    title: 'Targets for each set',
    body: [
      'Targets are what you plan to do; “Last” under a set is what you actually did last time. Forge keeps them apart so you can see the step up.',
      'Type an exact number of reps (10) or a range (6–8). Empty boxes follow the exercise’s rep range and effort. Leave weight on Auto and Forge suggests one from your last session when the workout starts.',
      'Copy set duplicates a row; Apply to all working sets copies its targets to the other working sets.',
    ],
    tip: 'Warm-ups don’t count toward volume or records, so they can stay light.',
  },
  builder_weight_method: {
    title: 'How weight is counted',
    body: [
      'Total weight is everything you lift, bar included. Per side is the plates on one side of a bar or one arm of a plate-loaded machine. Per dumbbell is one dumbbell. Machine stack is the pin weight.',
      'Forge compares loads only with the same method, exercise and machine, so 70 lb per side on one machine is never mixed up with 70 lb on another.',
    ],
  },
  builder_tempo: {
    title: 'Tempo',
    body: [
      'Tempo is four numbers in seconds: lowering, pause at the bottom, lifting, pause at the top. 3-1-1-0 means three seconds down, a one-second pause, one second up and no pause.',
      'X means as fast as possible with control. Tempo is optional; most people only use it to slow the lowering phase.',
    ],
  },
  builder_machine: {
    title: 'Machines and setup',
    body: [
      'Choosing your gym’s machine keeps this exercise’s history, suggestions and records tied to that machine, because loads differ between brands and models.',
      'Seat height and other settings are saved from your workouts on the machine and shown here and during the workout.',
    ],
  },
  builder_movements: {
    title: 'Movements',
    body: [
      'A workout can be planned as movements: an upper-chest press, a shoulder press, side delts, triceps. Each movement lists exercises that train the same muscles in a similar way.',
      'Swap replaces an exercise with another one for the same movement and keeps its sets and targets, so the workout’s structure stays the same.',
    ],
  },
  builder_weekly_volume: {
    title: 'Weekly volume from this workout',
    body: [
      'These are this workout’s hard sets for each muscle group: a direct set counts as one. If a training plan uses the workout more than once a week, the weekly total is shown too.',
      'Around 10–20 hard sets per muscle a week across all your workouts suits most people building muscle.',
    ],
  },
} as const satisfies Record<string, Explanation>;
