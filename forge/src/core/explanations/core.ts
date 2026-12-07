/** Shared coaching explanations (nutrition basics, training principles). See ./index.ts. */
import type { Explanation } from './types';

export const CORE_EXPLANATIONS = {
  calories: {
    title: 'Calorie target',
    body: [
      'Your daily calorie target is your estimated maintenance plus or minus the adjustment for your primary goal.',
      'Maintenance is an estimate, not a measurement, so Forge shows it as a range. After two to three weeks of logging food and weighing in, the adaptive estimate replaces the formula with what your own trend shows.',
      'You can override maintenance, choose a different deficit or surplus, or set calories directly in the target editor.',
    ],
    tip: 'Judge a target by your weekly average weight over two to three weeks, not by single days.',
  },
  maintenance: {
    title: 'Maintenance estimate',
    body: [
      'Maintenance is the energy you burn on an average day: resting metabolism (BMR), everyday movement, walking, the training you do now, and digestion.',
      'Forge uses the Mifflin–St Jeor equation for BMR (or Katch–McArdle when you enter body fat), then adds everyday movement, every step you walk, your current training sessions and digestion (about 10% of what you eat) as separate parts, so the same activity is never counted twice.',
      'Formulas are typically within about 10% for most people, which is why Forge shows a range and refines it from your logged intake and weight trend.',
    ],
  },
  deficit: {
    title: 'Deficits and surpluses',
    body: [
      'Roughly 7,700 kcal of stored energy corresponds to 1 kg of body weight (about 3,500 kcal per lb), so a 500 kcal daily deficit trends toward about 0.45 kg (1 lb) a week.',
      'Slower changes are easier to sustain and protect muscle and training performance. Forge warns when an adjustment would put intake below a safe floor or ask for a rate of loss above about 1% of body weight a week.',
      'For muscle gain, small surpluses (+150 to +300 kcal) limit fat gain; larger ones mostly add fat.',
    ],
  },
  macros: {
    title: 'Macronutrient targets',
    body: [
      'Protein is set from body weight and goal, fat has a healthy minimum, and carbohydrate fills the remaining calories, so the macros always add up to your calorie target.',
      'Protein: 4 kcal per gram. Carbohydrate: 4 kcal per gram. Fat: 9 kcal per gram.',
      'Change any macro in the target editor; Forge rebalances the others so the total stays consistent.',
    ],
  },
  protein: {
    title: 'Protein',
    body: [
      'Protein supports building and keeping muscle. Most evidence supports about 1.6–2.2 g per kg of body weight a day for people who lift, with the higher end useful during a deficit.',
      'Spreading it over three to five meals is practical, but the daily total matters most.',
    ],
  },
  fiber: {
    title: 'Fiber',
    body: ['Fiber supports digestion and fullness. A common guideline is about 14 g per 1,000 kcal eaten, from vegetables, fruit, legumes and whole grains.'],
  },
  weight_trend: {
    title: 'Weight trend',
    body: [
      'Daily weight swings by 0.5–2 kg with water, salt, carbohydrate and digestion. The trend line smooths those swings so you can see the real direction.',
      'Forge compares the trend over the last two to three weeks with your intake to estimate your actual maintenance.',
    ],
    tip: 'Weigh at the same time each day, ideally in the morning after the bathroom.',
  },
  adaptive: {
    title: 'Adaptive maintenance',
    body: [
      'Once you have logged food and weight for long enough, Forge estimates maintenance from what actually happened: average intake minus the energy implied by your weight trend.',
      'It changes gradually and ignores days without logging, so one missed day or a salty meal will not move your targets.',
    ],
  },
  steps: {
    title: 'Steps in the estimate',
    body: [
      'Walking is counted from your current daily steps: roughly 0.35 kcal per 1,000 steps per kg of body weight (about 30 kcal per 1,000 steps at 88 kg). The everyday-movement part of the estimate leaves walking out, so every step counts exactly once.',
      'Current steps describe what you do now; a step goal is a plan. Use the what-if view to see how a higher step count would change maintenance without changing your targets.',
    ],
  },
  training_energy: {
    title: 'Training in the estimate',
    body: [
      'Resistance training burns less than people expect, typically about 3–6 kcal per minute of session time (around 3.5 MET), because much of a session is rest between sets.',
      'Forge counts your current sessions per week, not the plan you are building, so a new plan does not inflate your calories before you are actually doing it.',
    ],
  },
  exercise_selection: {
    title: 'Exercise selection',
    body: [
      'Each slot in a workout targets a movement (for example, an upper-chest press or a side-delt raise). Any exercise that trains the same muscles through a similar movement can fill it.',
      'Choose exercises you can load safely, feel in the target muscle and progress over time. Machines and cables make it easier to train close to failure with good form; free weights add stability demands.',
    ],
  },
  volume: {
    title: 'Training volume',
    body: [
      'Volume here means hard working sets per muscle per week. Around 10–20 sets per muscle a week suits most people building muscle; beginners grow well on less.',
      'Direct sets count fully. Sets where a muscle helps (such as triceps in a bench press) count as half.',
      'More is not always better: if performance stalls and soreness lingers, recovery is the limit, not effort.',
    ],
  },
  working_sets: {
    title: 'Working sets and warm-ups',
    body: [
      'Working sets are the hard sets that count toward volume and progress. Warm-up sets prepare you with lighter loads and are not counted as volume or used for records.',
    ],
  },
  rest: {
    title: 'Rest between sets',
    body: [
      'Longer rest (2–3 minutes for big compound lifts, 1–2 for isolation work) lets you keep more reps and load in later sets, which tends to build more muscle and strength than short rest.',
      'Supersets of unrelated muscles save time without costing much performance.',
    ],
  },
  overload: {
    title: 'Progressive overload',
    body: [
      'To keep improving, gradually ask more of a muscle: more reps at the same weight, then more weight once you reach the top of the rep range (double progression).',
      'Forge suggests the next target from your last session, and only compares sets done on the same exercise and equipment.',
    ],
  },
  recovery: {
    title: 'Recovery',
    body: [
      'Muscles typically need 48–72 hours between hard sessions for the same muscle group. Sleep, total calories and protein all affect how quickly you recover.',
      'A deload (a lighter week every 4–8 weeks, or when performance drops) lets fatigue clear so progress can continue.',
    ],
  },
  frequency: {
    title: 'Training frequency',
    body: [
      'Training each muscle about twice a week is a reliable default for growth, mainly because it spreads weekly volume into higher-quality sessions.',
      'The best split is the one that fits the days you can actually train.',
    ],
  },
  rep_ranges: {
    title: 'Rep ranges',
    body: [
      'Muscle grows across a wide range (roughly 5–30 reps) as long as sets end close to failure. Heavier, lower-rep work (1–6) builds maximal strength best.',
      'A range such as 6–8 or 10–12 tells you when to add weight: reach the top for all sets, then increase.',
    ],
  },
  rir: {
    title: 'Reps in reserve (RIR)',
    body: [
      'RIR is how many more good reps you could have done. 0 RIR means you could not do another; 2 RIR means two more were possible.',
      'Most growth-focused sets work well at 0–3 RIR. Compound lifts are usually kept at 1–3 RIR; isolation exercises can go closer to failure.',
      'RPE is the same idea on a 10-point scale: RPE 8 ≈ 2 RIR, RPE 10 = failure.',
    ],
  },
  e1rm: {
    title: 'Estimated 1-rep max',
    body: [
      'An estimate of the most you could lift once, calculated from a set of several reps (Epley formula). It lets sets at different weights and reps be compared.',
      'Estimates are most reliable for sets of 10 reps or fewer.',
    ],
  },
  workout: {
    title: 'Workouts, splits and training plans',
    body: [
      'A workout is a single session (for example, Push A). A training split is how muscles are divided across sessions (push/pull/legs, upper/lower, full body). A training plan schedules workouts over weeks.',
      'Plans can follow weekdays (Push every Monday) or a rotation (Push, Pull, Legs, Rest, repeat) that continues whatever the day.',
    ],
  },
  variations: {
    title: 'A/B variations',
    body: [
      'Two versions of the same session (for example, Push A with machines and Push B with free weights) keep the structure while varying the exercises. Alternating them adds variety without losing track of progress.',
      'Each exercise keeps its own history, and machine settings are tracked per machine, so loads are only compared like-for-like.',
    ],
  },
  duration: {
    title: 'Estimated duration',
    body: [
      'Duration is estimated from the number of sets, about 40 seconds per working set, your rest times, warm-ups and roughly a minute of set-up per exercise. Supersets rest once per round.',
    ],
  },
} as const satisfies Record<string, Explanation>;
