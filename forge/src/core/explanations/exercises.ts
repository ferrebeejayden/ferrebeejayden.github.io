/** Exercise library explanations (substitutes, hiding, gym equipment, guides). Keys must not clash with other files. */
import type { Explanation } from './types';

export const EXERCISE_EXPLANATIONS = {
  exercise_substitutes: {
    title: 'How substitutes are picked',
    body: [
      'Close matches are the same movement on other equipment or at a slightly different angle: an incline Smith, machine or barbell press for an incline dumbbell press.',
      'Same muscle, different movement trains the same main muscle another way, such as an incline fly for an incline press. It is a good stand-in, but not a like-for-like swap.',
      'Favourites and exercises you’ve done recently rank higher. Exercises above your level are marked Harder. Hidden exercises and equipment marked as not at your gym are left out.',
      'Swapping never moves history: each exercise keeps its own sets, records and ranks.',
    ],
  },
  exercise_hidden: {
    title: 'Hidden exercises',
    body: [
      'Hide an exercise you don’t want suggested. It is left out of search, pickers, suggestions and substitutes.',
      'Nothing is deleted: its history, records and ranks stay on its page. Turn on Show hidden in the filters to find it, then tap Unhide.',
    ],
  },
  gym_unavailable_equipment: {
    title: 'Not available here',
    body: [
      'Mark equipment your gym doesn’t have (or that is often broken) and Forge stops suggesting exercises that need it there.',
      'It only changes suggestions and the My gym filter. Your logged workouts and machine settings are kept.',
    ],
  },
  exercise_guidance: {
    title: 'Breathing and safety',
    body: [
      'These are general coaching points for the movement: when to breathe and what to watch for. They are not medical advice.',
      'For your own exercises, Forge shows the general points for the movement pattern you chose, or for the exercise it is based on.',
    ],
    tip: 'Stop if you feel sharp or unusual pain, and follow any advice from your clinician.',
  },
} satisfies Record<string, Explanation>;
