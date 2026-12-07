/**
 * What each Home widget is, for the dashboard editor and the layout: a short description, an
 * icon and colour, its group, whether it is a small metric tile, and a rough height used to
 * balance columns on tablets and desktop. Pure (no React, no database).
 */
import { WIDGET_LABELS, type WidgetId, type WidgetSize } from '@/db/repos/settings';
import type { IconName } from '@/ui/primitives';

export type WidgetGroup = 'training' | 'nutrition' | 'health' | 'progress' | 'other';

/** Palette key for the widget's colour (resolved against the theme in the UI). */
export type WidgetTint = 'accent' | 'info' | 'gold' | 'protein' | 'strength' | 'hypertrophy' | 'cardio' | 'mobility' | 'recovery';

export interface WidgetMeta {
  id: WidgetId;
  title: string;
  description: string;
  icon: IconName;
  tint: WidgetTint;
  group: WidgetGroup;
  /** One small metric (steps, water…): paired side by side on phones. */
  small?: boolean;
  /** What changes between Compact and Expanded (null: the widget looks the same at both sizes). */
  sizes: { compact: string; full: string } | null;
  /** Approximate height in rows of ~100 pt, per size (for column balancing). */
  weight: Record<WidgetSize, number>;
}

const m = (id: WidgetId, rest: Omit<WidgetMeta, 'id' | 'title'>): WidgetMeta => ({ id, title: WIDGET_LABELS[id], ...rest });

export const WIDGET_META: Record<WidgetId, WidgetMeta> = {
  today_workout: m('today_workout', {
    description: 'Your planned workout with Start, Preview and Change',
    icon: 'barbell-outline',
    tint: 'accent',
    group: 'training',
    sizes: { compact: 'One line with the main action', full: 'Muscles, sets, time and quick actions' },
    weight: { compact: 1, full: 3 },
  }),
  consistency: m('consistency', {
    description: 'This week’s workouts, rest days and completed vs planned',
    icon: 'calendar-outline',
    tint: 'strength',
    group: 'training',
    sizes: { compact: 'Week strip and count', full: 'Adds rest days and your streak' },
    weight: { compact: 1.5, full: 2 },
  }),
  plan_progress: m('plan_progress', {
    description: 'Your week in the training plan and workouts done',
    icon: 'map-outline',
    tint: 'strength',
    group: 'training',
    sizes: { compact: 'Week and progress bar', full: 'Adds the last four weeks' },
    weight: { compact: 1.2, full: 2 },
  }),
  upcoming: m('upcoming', {
    description: 'Your next planned sessions',
    icon: 'time-outline',
    tint: 'strength',
    group: 'training',
    sizes: { compact: 'Next session only', full: 'The next three sessions' },
    weight: { compact: 1.2, full: 2.2 },
  }),
  prs: m('prs', {
    description: 'Personal records from the last two weeks',
    icon: 'trophy-outline',
    tint: 'gold',
    group: 'training',
    sizes: { compact: 'Three latest records', full: 'Up to six records' },
    weight: { compact: 2, full: 3 },
  }),
  nutrition: m('nutrition', {
    description: 'Calories left and protein, carbs and fat',
    icon: 'nutrition-outline',
    tint: 'protein',
    group: 'nutrition',
    sizes: { compact: 'Calories bar and macro totals', full: 'Ring, macro bars and logging buttons' },
    weight: { compact: 1.6, full: 2.8 },
  }),
  quick_stats: m('quick_stats', {
    description: 'Steps, sleep, water and weight in one card',
    icon: 'grid-outline',
    tint: 'accent',
    group: 'health',
    sizes: { compact: 'Four small tiles in one row', full: 'Two rows with goals and sources' },
    weight: { compact: 1, full: 2.4 },
  }),
  steps: m('steps', { description: 'Today’s steps against your goal', icon: 'footsteps-outline', tint: 'cardio', group: 'health', small: true, sizes: null, weight: { compact: 1.2, full: 1.2 } }),
  water: m('water', { description: 'Water today, with a one-tap glass', icon: 'water-outline', tint: 'info', group: 'health', small: true, sizes: null, weight: { compact: 1.2, full: 1.2 } }),
  sleep: m('sleep', { description: 'Last night’s sleep against your goal', icon: 'moon-outline', tint: 'mobility', group: 'health', small: true, sizes: null, weight: { compact: 1.2, full: 1.2 } }),
  body_weight: m('body_weight', { description: 'Latest weigh-in and trend', icon: 'scale-outline', tint: 'hypertrophy', group: 'health', small: true, sizes: null, weight: { compact: 1.2, full: 1.2 } }),
  readiness: m('readiness', {
    description: 'Readiness estimate from sleep, check-ins and training load',
    icon: 'pulse-outline',
    tint: 'recovery',
    group: 'health',
    sizes: { compact: 'Score and advice', full: 'All reasons and what to add' },
    weight: { compact: 1.6, full: 3 },
  }),
  habits: m('habits', {
    description: 'Today’s habits, checked off in one tap',
    icon: 'checkmark-done-outline',
    tint: 'mobility',
    group: 'health',
    sizes: { compact: 'First three habits', full: 'Up to six habits' },
    weight: { compact: 2, full: 3 },
  }),
  supplements: m('supplements', {
    description: 'Doses due today, logged in one tap',
    icon: 'medkit-outline',
    tint: 'mobility',
    group: 'health',
    sizes: { compact: 'Count and next dose', full: 'Every supplement due today' },
    weight: { compact: 1.2, full: 2.5 },
  }),
  weight_trend: m('weight_trend', {
    description: 'Smoothed weight trend and weekly rate',
    icon: 'trending-down-outline',
    tint: 'hypertrophy',
    group: 'progress',
    sizes: { compact: 'Trend and weekly rate', full: 'Adds the 30-day change' },
    weight: { compact: 1.2, full: 1.6 },
  }),
  goal_progress: m('goal_progress', {
    description: 'Progress toward your target weight, with an estimated date',
    icon: 'flag-outline',
    tint: 'accent',
    group: 'progress',
    sizes: { compact: 'Progress bar and amount to go', full: 'Adds start, current and estimate' },
    weight: { compact: 1.4, full: 2 },
  }),
  week_summary: m('week_summary', {
    description: 'Workouts, sets, food, sleep and steps for the week so far',
    icon: 'stats-chart-outline',
    tint: 'info',
    group: 'progress',
    sizes: { compact: 'Five headline numbers', full: 'Adds workouts and water' },
    weight: { compact: 1.6, full: 2 },
  }),
  yesterday: m('yesterday', {
    description: 'What you trained, ate and slept yesterday',
    icon: 'arrow-undo-outline',
    tint: 'info',
    group: 'progress',
    sizes: { compact: 'Headline numbers', full: 'Adds habits and water' },
    weight: { compact: 1.4, full: 2 },
  }),
  coach: m('coach', { description: 'Rule-based suggestions from your own logs', icon: 'bulb-outline', tint: 'gold', group: 'other', sizes: null, weight: { compact: 1.6, full: 1.6 } }),
  insight: m('insight', { description: 'Optional assistant; Forge works fully without it', icon: 'sparkles-outline', tint: 'accent', group: 'other', sizes: null, weight: { compact: 1, full: 1 } }),
};

export const GROUP_LABELS: Record<WidgetGroup, string> = { training: 'Training', nutrition: 'Nutrition', health: 'Health', progress: 'Progress', other: 'Other' };
