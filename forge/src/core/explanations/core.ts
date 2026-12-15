/** Shared coaching explanations (nutrition basics, training principles). See ./index.ts. */
import type { Explanation } from './types';

export const CORE_EXPLANATIONS = {
  calories: {
    title: 'Calorie target',
    body: [
      'Your daily calorie target is your estimated maintenance plus or minus an adjustment from your body-composition goal (fat loss, muscle building, recomposition or maintenance).',
      'Maintenance is an estimate, not a measurement, so Forge shows it as a range and rounds to 10 kcal. After two to three weeks of logging food and weighing in, the weekly check-in can suggest a better number from your own trend; nothing changes until you apply it.',
      'You can set your own maintenance, choose a different deficit or surplus, or edit calories and macros directly.',
    ],
    tip: 'Judge a target by your weekly average weight over two to three weeks, not by single days.',
  },
  maintenance: {
    title: 'Maintenance estimate',
    body: [
      'Maintenance is the energy you burn on an average day. Forge starts from resting energy (Mifflin–St Jeor, or Katch–McArdle when you enter body fat) and multiplies it by an activity level: 1.2 sedentary up to 1.9 extremely active.',
      'The multiplier covers the whole day, including walking, training and digestion, so nothing is added on top. These multipliers are conventional approximations, not measured values; Forge suggests a level from your work day, steps and current training, and you can pick another.',
      'Resting-energy equations are within ±10% for about 4 in 5 adults, and individual error can be larger, which is why Forge shows a range and lets your check-ins refine it.',
    ],
  },
  deficit: {
    title: 'Deficits and surpluses',
    body: [
      'Forge estimates the weekly change with about 7,700 kcal per kg (3,500 kcal per lb): a 300 kcal daily deficit is about 0.3 kg (0.6 lb) a week at first.',
      'That rule is a short-term approximation. Over months it overstates the change, because expenditure falls as weight falls; the weekly check-in follows what really happens.',
      'Slower changes are easier to sustain and protect muscle and performance. For muscle gain, small surpluses (about +150 to +300 kcal) limit fat gain.',
    ],
  },
  macros: {
    title: 'Macronutrient targets',
    body: [
      'Protein is set from the highest need of all your goals, fat is kept between 20% and 35% of calories, and carbohydrate fills the rest within a range that suits your training. Fiber is 14 g per 1,000 kcal.',
      'Calories always equal 4 × protein + 4 × carbs + 9 × fat. Fiber is counted inside carbs, so it adds nothing extra.',
      'Change any macro yourself; Forge rebalances the others so the total stays consistent.',
    ],
  },
  protein: {
    title: 'Protein',
    body: [
      'Protein supports building and keeping muscle. For people who lift, Forge uses 1.6 g per kg for strength, performance and health goals, 1.8 for muscle building and 2.0 for fat loss or recomposition (and in any lifting deficit). Gains level off around 1.6 g per kg on average, with 2.2 as an upper estimate.',
      'Every goal counts: the highest need wins, so a habits or health goal never lowers protein for a lifter.',
      'With a BMI of 30 or more, protein uses an adjusted body weight (ideal weight + 25% of the difference) so it is not inflated by body fat. With a known body-fat %, lean mass is used when it is lower.',
    ],
  },
  fiber: {
    title: 'Fiber',
    body: [
      'Fiber supports digestion and fullness. Forge suggests 14 g per 1,000 kcal, the basis of the US Adequate Intake (38 g for men and 25 g for women aged 19–50).',
      'Forge counts fiber inside carbohydrate, as US labels and USDA data do, so the fiber target adds no calories of its own. European labels list carbohydrate without fiber, so foods from those labels may show slightly fewer carbs.',
    ],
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
      'Once you have at least 7 fully logged days and 3 weigh-ins, the weekly check-in estimates maintenance from what actually happened: average intake minus the energy implied by your smoothed weight trend.',
      'The estimate moves gradually: by up to 60% of the gap, scaled by confidence, and a result far from your current number counts half. Targets change by at most 150 kcal a week, and only when you apply the check-in.',
    ],
  },
  steps: {
    title: 'Steps',
    body: [
      'With the standard method, steps help choose your activity level: 7,500 a day or more counts as somewhat active and 12,500 or more as highly active.',
      'In the detailed breakdown, walking is counted from your current daily steps: about 0.35 kcal per 1,000 steps per kg (ACSM walking equation, assuming 0.7 m steps). Everyday movement leaves walking out, so every step counts once.',
      'A step goal is a plan: the what-if shows its effect without changing your targets.',
    ],
  },
  training_energy: {
    title: 'Training in the estimate',
    body: [
      'Lifting burns less than people expect: much of a session is rest between sets. Forge weights training time by effort (light 0.5, moderate 0.7, hard 1.0) when it suggests your activity level, so six sessions a week alone do not make a day very active.',
      'In the detailed breakdown, a typical session counts at 3.5 MET (6.0 for hard sessions) from the Compendium of Physical Activities, minus the resting energy already counted.',
      'Forge counts the sessions you train now, not the plan you are building.',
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
      'Two hard sets close to failure can build as much as three or four easier ones, so fewer sets suit people who prefer short, intense sessions. More sets suit people who recover well and like more practice.',
    ],
  },
  warmups: {
    title: 'Warm-up sets',
    body: [
      'A warm-up set is a lighter, easy set before your working sets: about half, then three-quarters of the working weight for a few reps. It rehearses the movement and readies joints without tiring you.',
      'Automatic adds one or two before the first heavy lift of a session, where they matter most. Before every compound adds one before each later press, row, squat or hinge too. None leaves them to you.',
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
      'Each working set is timed from its reps (about 3–4 seconds a rep, twice for one side at a time) or its hold, plus your rest after it. Warm-up sets, and setting up each exercise (longer for a barbell than a machine), are added. Supersets rest once per round.',
      'Real sessions vary with how busy the gym is and how long you really rest, so Forge shows a range, such as 50–60 min.',
    ],
  },
} as const satisfies Record<string, Explanation>;
