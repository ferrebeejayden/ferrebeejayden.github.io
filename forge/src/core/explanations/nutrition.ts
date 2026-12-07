/** Nutrition explanations (owned by the nutrition screens). Keys must not clash with other files. */
import type { Explanation } from './types';

export const NUTRITION_EXPLANATIONS = {
  maintenance_range: {
    title: 'Why maintenance is a range',
    body: [
      'Equations estimate the energy an average person of your size and activity burns. Real people differ by about 10% either way, so Forge shows a likely range around the estimate.',
      'Your targets start from the middle of the range. After two to three weeks of logging food and weighing in, the weekly check-in narrows it down to what your own weight trend shows.',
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
      'Digesting, absorbing and storing food costs energy: about 10% of what you eat, a little more on high-protein diets.',
      'Forge counts it as its own part of maintenance, separate from everyday movement, so it is neither missed nor counted twice.',
    ],
  },
  daily_life: {
    title: 'Everyday movement',
    body: [
      'Sitting, standing, chores, self-care and the physical part of your job. It is estimated from your activity level as a share of resting energy: 20% for a desk-based day up to 50% for heavy manual work.',
      'Walking is not included here: it comes from your steps, so a step is never counted twice.',
    ],
  },
  current_vs_planned: {
    title: 'Current training, not your plan',
    body: [
      'Maintenance counts the sessions you train now. A plan you have just built is not counted until you are actually doing it, so your calories are not raised before your activity is.',
      'Update “sessions a week now” in Goals once the new routine has stuck, or check the what-if to see the difference.',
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
      'Your target is maintenance plus or minus a daily adjustment. Small adjustments (−100 to −300 or +150 to +300 kcal) are easier to sustain and change your weight slowly.',
      'Forge marks an adjustment unsuitable when it would go below your calorie floor, lose more than about 1% of your body weight a week, cut more than 25% of maintenance, or add more than 500 kcal.',
    ],
    tip: 'You can always pick a smaller step and adjust after a weekly check-in.',
  },
  weekly_rate: {
    title: 'Expected weekly change',
    body: [
      'Calculated as the daily adjustment × 7 ÷ 7,700 kcal per kg (about 3,500 kcal per lb). It is an estimate: water, salt and food volume make single weeks noisy.',
      'For most people, losing 0.25–1% of body weight a week, or gaining 0.1–0.5%, keeps muscle and performance.',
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
      'Minimums are kept: enough fat for hormones and vitamin absorption, and protein matched to your goal.',
    ],
  },
  carbs: {
    title: 'Carbohydrate',
    body: [
      'Carbs fuel hard training. Once protein and a healthy amount of fat are set, carbohydrate fills the remaining calories.',
      'Lower-carb diets work too if you prefer them; keep enough fat and fiber and expect training to feel harder for a week or two.',
    ],
  },
  fat: {
    title: 'Fat',
    body: ['Fat supports hormones and helps you absorb vitamins A, D, E and K. Forge keeps it at about 0.8 g per kg and at least 20% of calories, never below 15%.'],
  },
  goals_primary: {
    title: 'Primary and other goals',
    body: [
      'Your primary goal decides calories and protein: a deficit, a surplus or maintenance.',
      'Up to two other goals shape training suggestions (style, rep ranges, cardio, mobility) and which health features Forge highlights. They never change calories on their own.',
    ],
  },
  goals_conflicts: {
    title: 'When goals compete',
    body: [
      'Some goals pull in opposite directions, like losing fat and building muscle, or high endurance volume and maximal muscle growth. Both can still improve, just more slowly than either alone.',
      'Forge explains the trade-off and, where it helps, suggests a combination that fits, such as body recomposition.',
    ],
  },
  goals_target_date: {
    title: 'Target date',
    body: [
      'With a target weight and a date, Forge works out the weekly change you would need and tells you if it is faster than about 1% of body weight a week.',
      'Your calorie target still follows the pace you choose; the date is a guide, not a deadline.',
    ],
  },
} as const satisfies Record<string, Explanation>;
