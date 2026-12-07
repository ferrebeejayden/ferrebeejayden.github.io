/** Home explanations (owned by the home screens). Keys must not clash with other files. */
import type { Explanation } from './types';

export const HOME_EXPLANATIONS = {
  home_dashboard: {
    title: 'Your Home dashboard',
    body: [
      'Home shows the widgets you choose, in your order, at the size you pick: Compact for a glance, Expanded for detail.',
      'Tap Customize (or Profile › Home dashboard) to show, hide, reorder or resize widgets. Drag the handle, or use the arrows. Restore defaults brings back the original layout.',
      'Widgets only show numbers you have logged or imported. When something is missing, the widget says what to add instead of guessing.',
    ],
  },
  home_week: {
    title: 'This week',
    body: [
      'The count is planned workouts done out of planned workouts this week. A workout on an unplanned day counts as extra.',
      'Without a training plan, the target is the number of training days you chose in setup.',
      'Rest days are part of the plan and never count as missed. The streak counts weeks in a row where you met your weekly target (up to three workouts).',
    ],
  },
  home_plan: {
    title: 'Training plan progress',
    body: [
      'Shows the week you are in, the block (for example a deload), and how many planned workouts have come due and been done.',
      'Workouts planned for today only count once they are done; rest days are never counted as missed.',
      'If a week goes off track, you can shift the schedule from the plan screen instead of starting over.',
    ],
  },
  home_goal: {
    title: 'Goal progress',
    body: [
      'Progress compares your smoothed weight trend with where you started and your target, so a single heavy or light morning doesn’t move it much.',
      'The estimated date uses your recent rate of change over the last two to four weeks and shows a range, because rates change.',
      'Change your target weight or goal in Profile & goal at any time.',
    ],
    tip: 'Weigh in at the same time of day, a few times a week, for the most stable trend.',
  },
} as const satisfies Record<string, Explanation>;
