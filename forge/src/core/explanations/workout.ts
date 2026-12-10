/** Workout explanations (owned by the workout screens). Keys must not clash with other files. */
import type { Explanation } from './types';

export const WORKOUT_EXPLANATIONS = {
  summary_prs: {
    title: 'Personal records',
    body: [
      'A personal record is your best result for an exercise, compared only with sets that are truly comparable.',
      'Forge checks the heaviest weight, the most reps at a weight, your estimated one-rep max (e1RM), the most volume in one set and in one workout. Warm-up sets never count.',
      'Records are kept apart by how the weight is entered (total, per side, per dumbbell, machine stack, added or assisted bodyweight). Machines and cables are compared on the same machine, because a stack on one machine rarely matches another.',
    ],
    tip: 'Change the weight method or machine for an exercise and it starts a fresh record line instead of claiming a misleading one.',
  },
  summary_comparison: {
    title: 'Compared with last time',
    body: [
      'Each exercise is compared with the last time you did it on the same equipment and load type (per dumbbell, total, machine stack…), so a change of machine or load type is not counted as progress or a drop.',
      'The whole-workout line compares with the last time you did the same saved workout, or else a recent workout with mostly the same exercises.',
      'Weight and reps come from your top set, volume is weight × reps over all working sets, and effort is the average reps in reserve you recorded.',
      'In a deload, or when your plan set a lighter weight than last time, a lighter session is shown as planned, not as a step back.',
    ],
    tip: 'One session is one data point. Look at the exercise charts to see the trend.',
  },
  summary_muscles: {
    title: 'Muscles trained',
    body: [
      'The map shades each muscle in its group colour: strong shading for direct sets (the muscle is a main mover), light shading for secondary sets (it only assists).',
      'Only completed working sets count. A set logged for one side counts as half a set.',
      'A group shows the most sets any of its muscles got, the way lifters usually count sets per body part.',
    ],
  },
  summary_rating: {
    title: 'Session rating',
    body: [
      'Rate how the workout felt, from Very poor to Excellent.',
      'Over time, ratings help you spot patterns: sleep, food, time of day or a plan that is too hard or too easy.',
    ],
  },
  summary_share: {
    title: 'Sharing a workout',
    body: [
      'Share an image or text summary through your phone’s share sheet. Nothing is uploaded by Forge.',
      'Body weight, notes, your gym’s name and the exact start time are left off unless you switch them on, every time you share.',
    ],
  },
  summary_update_workout: {
    title: 'Updating a saved workout',
    body: [
      'Updating copies today’s exercises and set targets (weight, reps, set count) into a saved workout so next time starts where you finished.',
      'Exercises you did keep their rest, rep range and notes. Exercises you added are added; ones you skipped stay unless you choose to remove them.',
      'Your workout history is never changed: the workout you just finished stays exactly as you logged it.',
    ],
  },
  exercise_muscle_roles: {
    title: 'Primary and secondary muscles',
    body: [
      'Primary muscles do most of the work in an exercise; secondary muscles help or stabilise.',
      'Forge counts a working set as a direct set for each primary muscle and a secondary set for each secondary muscle. Weekly volume targets use direct sets.',
    ],
  },
  exercise_load_method: {
    title: 'Weight method',
    body: [
      'How you enter the weight for this exercise: the total on the bar, per side, per dumbbell, the machine stack, weight added to your body weight, or assistance.',
      'Records and comparisons only compare sets with the same method, so pick the one you will use every time.',
    ],
    tip: 'For dumbbells, “per dumbbell” is the usual choice: enter the number on one dumbbell.',
  },
} as const satisfies Record<string, Explanation>;
