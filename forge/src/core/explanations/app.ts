/** App explanations (Health, Body, Progress, Profile). Keys must not clash with other files. */
import type { Explanation } from './types';

export const APP_EXPLANATIONS = {
  health_readiness: {
    title: 'Readiness',
    body: [
      'Readiness is a 0–100 estimate of how prepared you are to train hard today. It is a guide for planning, not a medical measure.',
      'It combines last night’s sleep, your check-in (soreness, stress, energy, motivation), resting heart rate and HRV compared with your own 30-day baseline, and how much you trained in the last few days compared with usual.',
      'Forge only shows a number when it has enough to go on. The more of these you log, the higher the confidence.',
    ],
    tip: 'A low score is a suggestion to train lighter or rest, never a rule. How you feel in the warm-up counts too.',
  },
  health_sleep: {
    title: 'Sleep',
    body: [
      'Most adults do best with 7–9 hours a night. Muscle repair, appetite and training performance all suffer when sleep runs short for several nights in a row.',
      'A regular bedtime matters as much as the total: Forge shows how much your bedtime varies so you can spot a drifting schedule.',
      'Naps are kept separate from nights, so they never hide a short night.',
    ],
  },
  health_water: {
    title: 'Water',
    body: [
      'There is no single right amount. Needs go up with heat, sweat, body size and activity; food also provides some water.',
      'The goal is a reminder to drink regularly, not a target to force. Every drink you log counts toward it.',
    ],
    tip: 'Pale yellow urine is a simple sign you are drinking enough.',
  },
  health_steps_goal: {
    title: 'Step goal',
    body: [
      'Steps are a simple measure of everyday movement. Health benefits rise steadily up to roughly 7,000–10,000 steps a day for most adults, but any increase helps.',
      'Pick a goal a little above your current average and raise it once it feels easy.',
    ],
  },
  health_heart: {
    title: 'Resting heart rate and HRV',
    body: [
      'Resting heart rate is your pulse at complete rest, usually measured overnight by a watch. A lower value than your usual often means good recovery.',
      'HRV (heart rate variability) is the small variation in time between heartbeats. Higher than your own usual tends to mean you are well recovered.',
      'Both differ a lot between people and devices, so Forge only compares them with your own recent readings.',
    ],
  },
  progress_hard_sets: {
    title: 'Hard sets',
    body: [
      'A hard set is a working set taken close to failure: within about 4 reps of the most you could do. These are the sets that drive muscle growth.',
      'If you don’t log reps in reserve or RPE, Forge counts every working set as hard, so the number is an estimate. Warm-ups never count.',
    ],
  },
  progress_plateau: {
    title: 'Progress check',
    body: [
      'Forge compares your best estimated 1-rep max in your last 3 sessions of an exercise with the sessions before, over the last 4 months.',
      'A plateau is normal. Options: add a rep before adding weight, change the rep range, take a lighter week, or swap to a similar exercise for a while.',
    ],
  },
  progress_adherence: {
    title: 'Consistency and plan',
    body: [
      'Weeks trained counts the weeks with at least one workout. The longest run is the most weeks in a row with one.',
      'Plan done compares the workouts your plan scheduled with the ones you did. A planned day counts as done when you log any workout that day, even a different one.',
      'Rest, cardio and recovery days never count. A workout you move counts on its new day only, a workout you skip counts as missed (as on the calendar), and days in a recovery break (Settings → Progression) are never missed. Days still to come are left out.',
    ],
  },
  progress_duration: {
    title: 'Workout length',
    body: [
      'The average time from start to finish of the workouts in each week (or month), as the workout timer recorded it.',
      'Workouts without a recorded time, under a minute or over 6 hours (a timer left running) are left out so they don’t skew it. It measures your sessions, not how hard they were.',
    ],
  },
  muscle_ranges: {
    title: 'Ranges and set counts',
    body: [
      'This week shows sets so far this week. The other ranges show the average sets a week over that period, so 4 weeks and 6 months compare directly.',
      'Combined counts a set where the muscle is a main mover as 1 and a set where it only assists as ½, as Progress and the coach do. Direct and Assist show each kind on its own, not halved.',
      'Under-trained uses the coach’s rule: below about 10 sets a week over the last 4 weeks (6 for beginners), or no direct set for 10 days or more.',
    ],
  },
  progress_records: {
    title: 'Personal records',
    body: [
      'Records are found automatically when you beat a previous best on the same exercise: heaviest weight, most reps at a weight, best set volume, best estimated 1-rep max and more.',
      'The first session of an exercise sets the baseline, so records start from your second session. Editing or deleting a workout recalculates them.',
    ],
  },
  body_measurements: {
    title: 'Body measurements',
    body: [
      'Tape measurements show changes the scale can miss: a smaller waist with the same weight usually means fat loss and muscle gain at once.',
      'Measure at the same spot and time of day, relaxed, with the tape snug but not tight. Every 2–4 weeks is plenty.',
    ],
  },
  offline_use: {
    title: 'What works offline',
    body: [
      'Your data lives in a database on this device, so tracking works without a connection: workouts and plans, food you have logged or saved before, weight, sleep, water, habits, reports and your nutrition targets.',
      'Some things need a connection: searching the food databases, looking up a barcode, sync to your Forge account, Friends, and the optional AI assistant.',
      'Anything you log offline is kept on this device and syncs the next time you are online, if sync is on.',
    ],
  },
  report_logging: {
    title: 'How reports count',
    body: ['Averages only include days you logged. A day with nothing logged counts as not logged, not as zero, so one missed day doesn’t drag an average down.', 'Trend weight and calories burned are estimates.'],
  },
} as const satisfies Record<string, Explanation>;
