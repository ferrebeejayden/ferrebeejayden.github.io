/** Plans explanations (owned by the plans screens). Keys must not clash with other files. */
import type { Explanation } from './types';

export const PLANS_EXPLANATIONS = {
  plan_split: {
    title: 'Training splits',
    body: [
      'A split is how a plan divides your body across the week: everything each session (full body), upper and lower days, or push, pull and legs.',
      'Fewer days suit full-body sessions so each muscle still gets trained about twice a week. With more days, splitting the body lets each session go deeper on fewer muscles.',
      'No split is magic. Pick the one that fits the days you can reliably train.',
    ],
  },
  plan_rotation: {
    title: 'Rotation',
    body: [
      'A rotation runs your workouts in order and ignores the weekday: Push, Pull, Legs, rest, then again. If you miss a day, the next workout simply waits for you.',
      'It suits changing schedules and cycles that do not fit neatly into seven days, such as five sessions spread over eight days.',
      'Fixed weekdays pin each workout to a day (Push on Monday). That is easier to plan around work and family.',
    ],
  },
  plan_schedule: {
    title: 'Fixed weekdays or rotation',
    body: [
      'Fixed weekdays repeat the same week: each workout belongs to a weekday, and rest days stay where you put them.',
      'A rotation repeats a cycle of workouts and rest days in order, whatever the date. Its length can be anything from 2 to 28 days.',
      'You can switch at any time. Your workout history is never changed.',
    ],
  },
  plan_weekly_sets: {
    title: 'Weekly sets per muscle',
    body: [
      'This counts hard working sets per muscle in a typical week of the plan. Sets where a muscle only helps count as half; warm-ups and cardio are not counted.',
      'Around 10–20 sets per muscle a week suits most people building muscle. Beginners grow well on less.',
      'For a rotation, the count is averaged over seven days.',
    ],
  },
  plan_deload: {
    title: 'Deload week',
    body: [
      'A deload is a planned easier week: about half the sets, lighter loads, and several reps left in reserve.',
      'It lets fatigue drop so you start the next block feeling strong. Plans for intermediate and advanced lifters end with one; beginners rarely need it.',
      'If you feel fresh, you can remove it in the plan editor.',
    ],
  },
  plan_priority: {
    title: 'Priority muscles',
    body: [
      'Priority muscles get extra weekly sets and are trained earlier in a session, while you are fresh.',
      'Pick one or two. Prioritising everything means prioritising nothing, and the extra sets have to come out of your recovery and session time.',
    ],
  },
  plan_equipment: {
    title: 'Equipment',
    body: [
      'Exercises are chosen from what you have. Each exercise fills a movement slot (such as a horizontal press), so it can be swapped for another that trains the same thing.',
      'Machines are easy to learn and to push close to failure. Free weights train balance and carry over to everyday strength. Cables keep tension through the whole movement. A mix works well for most people.',
    ],
  },
  plan_duration: {
    title: 'Session length',
    body: [
      'The estimate includes warm-up sets, working sets, rest between sets and moving between exercises.',
      'If a session runs longer than your time, Forge first trims small accessory exercises, then sets, and keeps the main lifts.',
    ],
  },
  plan_length: {
    title: 'Plan length',
    body: [
      'Most plans run 6–8 weeks: long enough to see progress on each lift, short enough to review and adjust.',
      'When a plan ends, you can start it again with heavier loads, change exercises, or try another plan.',
    ],
  },
  premade_versions: {
    title: 'Versions of a workout',
    body: [
      'Every premade workout comes in several versions that train the same day differently: a balanced one, versions that lean on one area (upper chest, lats, glutes), and versions for machines, free weights, home, beginners or low volume.',
      'They are not better or worse, just different. Pick the one that fits your equipment, your experience and what you want to bring up, or rotate between two for variety.',
      'In a plan, Push A and Push B are two versions used on different days of the week.',
    ],
  },
  premade_tags: {
    title: 'Workout tags',
    body: [
      'Machines: mostly machines and cables. Free weights: mostly barbells and dumbbells. Home gym: dumbbells, a bench, bands or bodyweight. Dumbbells only: nothing else needed.',
      'Beginner friendly: simple exercises, fewer of them, and a few reps left in the tank. Low volume, high effort: one or two hard sets per exercise taken close to failure. Short: about 35 minutes or less.',
    ],
  },
  premade_substitutes: {
    title: 'Swapping exercises',
    body: [
      'Each exercise fills a movement, such as a horizontal press or a hip hinge. Any swap listed trains the same movement with equipment you have.',
      'The first suggestions are the ones the workout was written with in mind. Swapping keeps the sets, reps and rest the same.',
    ],
  },
  plan_copy: {
    title: 'Your own copy',
    body: [
      'Saving a plan adds its workouts to My workouts and creates a training plan you can start when you are ready.',
      'Your copy is yours to edit: rename it, swap exercises or move days. The original stays in the library, and changing a saved workout never changes your workout history.',
    ],
  },
} as const satisfies Record<string, Explanation>;
