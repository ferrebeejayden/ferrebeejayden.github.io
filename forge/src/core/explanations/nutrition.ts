/** Nutrition explanations (owned by the nutrition screens). Keys must not clash with other files. */
import type { Explanation } from './types';

export const NUTRITION_EXPLANATIONS = {
  maintenance_range: {
    title: 'Why maintenance is a range',
    body: [
      'The Forge estimate is built from parts, and each part is uncertain: resting energy (equations miss by about 10% for many people), the base for your work day, your steps and each kind of training. Forge combines them into an 80% range: about 4 in 5 people with your numbers would fall inside it.',
      'The range is wider when steps or training are not known, when training is self-reported, with a BMI of 35 or more, at 65 or older, or with body fat outside 10–40%. These widening amounts are Forge’s engineering defaults.',
      'Your targets start from the middle. After about four weeks of complete logging and regular weigh-ins, the weekly check-in narrows the range to what your own weight trend shows.',
    ],
  },
  maintenance_method: {
    title: 'How maintenance is estimated',
    body: [
      'Forge estimate (default): resting energy × a base for your work day (walking left out), plus walking above 2,500 steps a day, plus each kind of training you do now, by type and minutes. Each part is counted once and shown with its share of the uncertainty.',
      'Classic multiplier: resting energy × one activity factor for the whole day. Simple and widely used but approximate: the bands are wide, and “6 days a week” can mean very different days.',
      'You can also adjust Forge’s assumptions, enter a maintenance you know, or set calories yourself. Weekly check-ins refine whichever you start from.',
    ],
  },
  activity_level: {
    title: 'Activity level (classic multiplier)',
    body: [
      'With the classic multiplier, Forge suggests a level from three things you do now: training (hours a week weighted by effort: light 0.5, moderate 0.7, hard 1.0), your work day and your daily steps.',
      'Training gives 0–4 points (under 1 h, 1–3, 3–6, 6–9, 9+ effort-weighted hours). Daily life gives the higher of work (desk 0, on your feet 1, physical 2, heavy 3) and steps (7,500+ is 1, 12,500+ is 2). The total picks the level.',
      'Lifting six days a week is not automatically “very active”: much of a session is rest between sets. You can always choose a different level.',
    ],
  },
  maintenance_override: {
    title: 'Setting your own maintenance',
    body: [
      'If you already know your maintenance, for example from months of tracking, you can enter it and Forge builds your targets on that number instead of the estimate.',
      'The estimate stays visible next to it. Clear your number at any time to go back to the estimate or to the check-in result.',
    ],
  },
  digestion: {
    title: 'Digestion (thermic effect of food)',
    body: [
      'Digesting, absorbing and storing food costs energy: about 5–15% of daily expenditure on a mixed diet, more for protein.',
      'In the Forge estimate it is already inside the base for your work day. Steps and training above the base are divided by 0.9, so the food eaten to fuel them is counted too (an engineering default).',
    ],
  },
  daily_life: {
    title: 'Your work day (the base)',
    body: [
      'The base covers resting energy, digestion, sitting, standing, chores and the physical part of your job, without walking. For a desk day Forge uses 1.45 × resting energy: the FAO/WHO/UNU office-worker day (1.53) with its hour of walking replaced by light activity.',
      'On your feet adds 0.10, physical work 0.15 and heavy work 0.275. These adders are Forge’s engineering defaults and cover non-walking work only, because walking comes from your steps and is never counted twice.',
    ],
  },
  current_vs_planned: {
    title: 'Current training, not your plan',
    body: [
      'Maintenance counts the training you do now. A plan you have just built is not counted until you are actually doing it, so your calories are not raised before your activity is.',
      'If Forge doesn’t know how you train now, it counts no training and widens the range upward instead of guessing from your plan. Update “Training right now” once a new routine has stuck, or check the what-if to see the difference.',
    ],
  },
  maintenance_what_if: {
    title: 'What-if',
    body: [
      'A what-if shows how maintenance would change if you walked more or trained more often. It never changes your targets.',
      'When the change becomes your normal week, update your current steps or sessions and Forge recalculates.',
    ],
  },
  target_adjustment: {
    title: 'Choosing a deficit or surplus',
    body: [
      'Your target is maintenance plus or minus a daily adjustment: −100, −200, −300 or −500 kcal, a small surplus of +250 kcal, or your own number.',
      'Smaller steps are easier to sustain and change your weight slowly. Forge marks an adjustment unsuitable when it would go below your calorie floor, lose more than about 1% of your body weight a week, cut more than 25% of maintenance, or add more than 500 kcal.',
    ],
    tip: 'You can always pick a smaller step and adjust after a weekly check-in.',
  },
  weekly_rate: {
    title: 'Expected weekly change',
    body: [
      'Calculated as the daily adjustment × 7 ÷ 7,700 kcal per kg (about 3,500 kcal per lb). It is a short-term estimate: over months the real change is smaller, because expenditure adapts as your weight changes.',
      'Water, salt and food volume make single weeks noisy. For most people, losing 0.25–1% of body weight a week, or gaining 0.25–0.5%, keeps muscle and performance.',
    ],
  },
  calorie_floor: {
    title: 'Calorie floor',
    body: [
      'Forge never suggests a target below the higher of your estimated resting energy and 1,200 kcal (women) or 1,500 kcal (men).',
      'Eating below that without medical supervision makes it hard to get enough protein, vitamins and minerals, and costs muscle and energy.',
    ],
  },
  macro_balance: {
    title: 'Keeping macros consistent',
    body: [
      'Calories always equal 4 × protein + 4 × carbs + 9 × fat. When you change protein or fat, carbs move to keep the total; when you change carbs, fat moves.',
      'Fiber sits inside carbs and adds no calories of its own. Minimums are kept: enough fat for hormones and vitamin absorption, and protein matched to your goals.',
    ],
  },
  carbs: {
    title: 'Carbohydrate',
    body: [
      'Carbs fuel hard training. Once protein and fat are set, carbohydrate fills the remaining calories, kept within a range for your training: about 3–5 g per kg for lifting and 5–7 g per kg with an endurance or sport goal.',
      'If the remainder is above the range, the extra goes to fat (up to 35% of calories); if it is below, fat is lowered toward 20% first. Lower-carb diets work too if you prefer them; expect training to feel harder for a week or two.',
    ],
  },
  fat: {
    title: 'Fat',
    body: [
      'Fat supports hormones and helps you absorb vitamins A, D, E and K. Forge starts at 25% of calories and keeps fat between 20% and 35% (the adult acceptable range), and at least 0.5 g per kg.',
    ],
  },
  protein_goals: {
    title: 'Protein with several goals',
    body: [
      'Every goal you pick has a protein need; Forge uses the highest one. For a lifter that is at least 1.6 g per kg, 1.8 for muscle building and 2.0 for fat loss, recomposition or any deficit.',
      'So a goal like consistent habits or general health never lowers protein for someone who trains. If you don’t lift, health goals use 1.2 g per kg.',
    ],
  },
  goals_primary: {
    title: 'How several goals combine',
    body: [
      'Calories follow your body-composition goals: fat loss, muscle building, recomposition or maintenance. Fat loss together with muscle building becomes a recomposition-style small deficit. With none of them, Forge eats at maintenance.',
      'Protein follows the highest need of all your goals, and carbs follow your training (more for endurance). Health, habit and performance goals also shape training suggestions and what Forge highlights.',
    ],
  },
  goals_conflicts: {
    title: 'When goals compete',
    body: [
      'Some goals pull in opposite directions, like losing fat and building muscle, or high endurance volume and maximal muscle growth. Both can still improve, just more slowly than either alone.',
      'Forge explains the trade-off and, where it helps, suggests a combination that fits, such as body recomposition. It never blocks a combination.',
    ],
  },
  goals_target_date: {
    title: 'Target date',
    body: [
      'With a target weight and a date, Forge works out the weekly change you would need and tells you if it is faster than about 1% of body weight a week.',
      'Your calorie target still follows the pace you choose; the date is a guide, not a deadline.',
    ],
  },
  targets_review: {
    title: 'Reviewing your targets',
    body: [
      'Forge never changes saved targets on its own. When the calculation gives noticeably different numbers, for example after a formula update or a profile change, it shows old and new side by side.',
      'Use the new targets, or keep yours. Either way your history stays as it is.',
    ],
  },
  checkin_confidence: {
    title: 'Check-in confidence',
    body: [
      'The check-in compares what you ate on complete days with your weight trend over the last 28 days. It needs at least 14 complete days and 8 weigh-ins, and leaves out the first 10 days after a diet start or a big target change, when weight change is mostly water and glycogen.',
      'Forge weighs each new result against the current estimate by how certain each is, so a noisy week moves it only a little. Confidence comes from the width of the 80% range: high under ± 150 kcal, moderate under ± 300 kcal, otherwise low.',
    ],
  },
} as const satisfies Record<string, Explanation>;
