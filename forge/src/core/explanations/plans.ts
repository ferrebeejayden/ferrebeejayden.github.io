/** Plans explanations (owned by the plans screens). Keys must not clash with other files. */
import type { Explanation } from './types';

export const PLANS_EXPLANATIONS = {
  plan_split: {
    title: 'Training splits',
    body: [
      'A split is how a plan divides your body across the week: everything each session (full body), upper and lower days, push, pull and legs, or one or two muscle groups a day.',
      'Fewer days suit full-body sessions so each muscle is still trained often. With more days, splitting the body lets each session go deeper on fewer muscles. Seven free days become at most six hard sessions plus easy active-recovery days, never seven hard days.',
      'No split is best for everyone. Forge builds every split that fits your days and marks the one that fits your answers best, with how often each muscle is trained, session length and weekly sets, so you can compare and pick another.',
      'Pick the one you can reliably keep up: consistency matters more than the split.',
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
      'Direct sets are sets of exercises that train the muscle as a main mover. "From other lifts" estimates the help it gets elsewhere: half a set for each set where it is a real helper (triceps in a bench press). Gripping, bracing and holding still count nothing, and so do warm-ups, cardio, mobility and stretching. The estimated total adds the two.',
      'Smaller muscles (forearms, traps, lower back, abs and obliques) get a row when you choose them or the plan trains them directly. Otherwise one line says how much they get from other lifts.',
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
    title: 'Focus muscles',
    body: [
      'Forge builds the same plan without focus muscles and compares. A priority muscle must beat it in at least two ways: two more sets a week, one more training day, an earlier place in a session, or one more exercise. It never moves later in a session. Extra emphasis aims for about 6 more sets and, where the split has room, another day a week. Muscles you mark as lagging are treated at least as a priority.',
      'The week does not get longer: the extra sets come from other work, first from muscles above their minimum. When a muscle ends up with two or more sets a week fewer, or below its minimum, the plan names it. Upper chest counts as part of the chest, not as extra.',
      'Pick a few. With many focus areas the extra work is shared, so each gets less; prioritising everything is close to prioritising nothing.',
    ],
  },
  plan_volume_style: {
    title: 'Volume',
    body: [
      'Volume is how many hard sets you do. Standard aims for the usual range per muscle a week: about 10–20 for most people building muscle, 6–14 for beginners.',
      'Low uses fewer exercises and about 2 sets each, for short sessions. Left on automatic its effort is high (0–1 reps in reserve on machines and isolation work); you can set effort separately.',
      'High adds sets toward the top of the range for experienced lifters who recover well. Every style stays within a set budget per session and per week, and within your time.',
    ],
  },
  plan_effort: {
    title: 'Effort, reps and rest',
    body: [
      'Effort is how close each set ends to failure, in reps in reserve (RIR). It is set apart from volume: two sets at 0–1 RIR or four at 2–3 can both build muscle.',
      'Automatic follows your experience: beginners keep 2 or more in reserve on compound lifts. Heavy free-weight compounds (squats, deadlifts, presses with a bar or dumbbells) never go below 1 RIR (2 for beginners), whatever you choose, because form breaks down near failure with no safety catch.',
      'Longer rests (2–4 minutes on compounds) keep later sets strong; shorter rests save time. Progress by adding reps within your range, then weight.',
      'A plan gives each exercise one effort for all its sets, and the last set can be one rep closer. For a different target on every set, edit the saved workout after you save the plan.',
    ],
  },
  plan_extras: {
    title: 'Cardio, mobility and conditioning',
    body: [
      'Mobility adds one or two short drills at the start of each session for the joints you are about to train.',
      'Conditioning adds a short interval finisher (about 8 minutes) after the lifting once or twice a week, away from leg days where possible. Cardio adds 10–15 minutes at an easy to moderate pace at the end of up to three sessions a week.',
      'All of it counts toward your session time. When time is tight, extras are shortened first and only left out as a last resort.',
    ],
  },
  plan_active_recovery: {
    title: 'Active recovery',
    body: [
      'Active-recovery days are easy on purpose: about 20 minutes of walking or easy cycling, then mobility drills and stretches, around 30 minutes in all with no hard sets.',
      'They never count as hard training. With seven free days, Forge plans at most six hard sessions and fills the other days with active recovery, because seven hard days a week leave no time to recover.',
      'Short on time? Skip one. It will not set your training back.',
    ],
  },
  plan_avoid: {
    title: 'Exercises you avoid',
    body: [
      'Exercises on your avoid list are never put in a plan. Forge takes the next exercise that trains the same thing with your equipment.',
      'If every option for a movement is on the list, a similar movement takes its place (for example a split squat for a squat), or an optional exercise is left out. The plan’s notes say what changed.',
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
      'Extras you asked for (mobility, cardio, a conditioning finisher) count toward the time too. They are shortened first and only left out as a last resort.',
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
  plan_paths: {
    title: 'Three ways to build a plan',
    body: [
      'Recommended for me: answer a few questions and Forge builds a plan around your days, time, equipment and focus muscles. Every day is filled; change any of it before saving.',
      'Start from a premade plan: pick one from the library, then swap the version of any day, edit exercises and move days. The library plan itself never changes.',
      'Build from scratch: the same questions and split, but you choose what goes on each day, from premade versions or your own exercises.',
      'All three are free, work offline and give the same answers every time.',
    ],
  },
  plan_focus_map: {
    title: 'Choosing focus muscles',
    body: [
      'Tap a muscle once for priority, twice for extra emphasis and a third time to clear it. The list below the figure does the same and works with a screen reader.',
      'The figure has one chest. Upper chest is in the list: picking it favours incline pressing, and the chest on the figure shows the stronger of the two.',
      'Mark a chosen muscle as lagging if it is behind the rest. It is treated at least as a priority and named in the plan’s notes.',
    ],
  },
  plan_slots: {
    title: 'Workouts and versions',
    body: [
      'Each workout in your week is a slot, such as Push A or Legs B. The days that use it follow any change.',
      'Tap a slot to choose its version: the one built for your answers, a premade version, or your own exercises. Fill every day for me picks a version for each slot, with A and B days different from each other.',
      'Whatever you choose becomes your own copy when you save. The premade versions in the library never change.',
    ],
  },
  plan_remember: {
    title: 'Remembering your answers',
    body: [
      'With this on, your focus muscles, exercises to avoid, volume style, extras, equipment preference, schedule type and experience are saved to your training preferences, and the next plan starts from them.',
      'Your profile’s session length and training days are not changed, so your nutrition targets stay the same. You can change any of it in Settings.',
    ],
  },
} as const satisfies Record<string, Explanation>;
