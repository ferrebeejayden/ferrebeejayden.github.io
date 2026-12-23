/**
 * What each Home widget is, for the widget catalogue, the editor and the grid: a one-line
 * description, an icon and colour, its catalogue group, the sizes it comes in (with what each
 * size shows) and whether it needs something switched on first. Pure (no React, no database).
 *
 * Sizes: "compact" is a tile that takes one grid column (half the width on phones), "full"
 * (shown as Expanded) takes two (the full width on phones). A widget may support one or both.
 */
import { WIDGET_LABELS, type WidgetConfig, type WidgetId, type WidgetSize } from '@/db/repos/settings';
import type { IconName } from '@/ui/primitives';

import { widgetAvailable, type ProgressionSwitches } from './progressionWidgets';

export type WidgetGroup = 'training' | 'nutrition' | 'health' | 'progress' | 'progression' | 'social';

/** Palette key for the widget's colour (resolved against the theme in the UI). */
export type WidgetTint = 'accent' | 'accent2' | 'info' | 'gold' | 'protein' | 'strength' | 'hypertrophy' | 'cardio' | 'mobility' | 'recovery';

/** Something that must be set up before the widget is offered in the catalogue. */
export type WidgetRequirement = 'friends' | 'assistant';

export interface WidgetMeta {
  id: WidgetId;
  title: string;
  /** One line for the catalogue. */
  description: string;
  icon: IconName;
  tint: WidgetTint;
  group: WidgetGroup;
  /** What each supported size shows; at least one. */
  sizes: Partial<Record<WidgetSize, string>>;
  requires?: WidgetRequirement;
  /** The catalogue's size line, when "Expanded only" would mislead (the status window opens compact or expanded on itself). */
  sizesNote?: string;
}

const m = (id: WidgetId, rest: Omit<WidgetMeta, 'id' | 'title'>): WidgetMeta => ({ id, title: WIDGET_LABELS[id], ...rest });

const BOTH = (compact: string, full: string) => ({ compact, full });

export const WIDGET_META: Record<WidgetId, WidgetMeta> = {
  // ───────── Training ─────────
  today_workout: m('today_workout', {
    description: 'Your next planned session, with Start',
    icon: 'barbell-outline',
    tint: 'accent',
    group: 'training',
    sizes: BOTH('Workout name and Start', 'Muscles, sets, time, Preview and Change'),
  }),
  consistency: m('consistency', {
    description: 'Workouts done this week against your plan',
    icon: 'calendar-outline',
    tint: 'strength',
    group: 'training',
    sizes: BOTH('Count and the week at a glance', 'Adds rest days and your streak'),
  }),
  plan_progress: m('plan_progress', {
    description: 'Where you are in your training plan',
    icon: 'map-outline',
    tint: 'strength',
    group: 'training',
    sizes: BOTH('Week and progress bar', 'Adds workouts done, missed and the last four weeks'),
  }),
  upcoming: m('upcoming', {
    description: 'Your next planned sessions',
    icon: 'time-outline',
    tint: 'strength',
    group: 'training',
    sizes: BOTH('The next session', 'The next three sessions'),
  }),
  prs: m('prs', {
    description: 'Personal records from the last two weeks',
    icon: 'trophy-outline',
    tint: 'gold',
    group: 'training',
    sizes: BOTH('The latest record', 'Up to six records'),
  }),
  cardio: m('cardio', {
    description: 'Cardio sessions and minutes this week',
    icon: 'walk-outline',
    tint: 'cardio',
    group: 'training',
    sizes: BOTH('Minutes and sessions', 'Adds distance, calories and the last session'),
  }),
  // ───────── Nutrition ─────────
  nutrition: m('nutrition', {
    description: 'Calories left today, or the full macro breakdown',
    icon: 'nutrition-outline',
    tint: 'protein',
    group: 'nutrition',
    sizes: BOTH('Calories left', 'Calories, protein, carbs, fat and logging buttons'),
  }),
  // ───────── Health ─────────
  steps: m('steps', { description: 'Today’s steps, and your goal if you set one', icon: 'footsteps-outline', tint: 'cardio', group: 'health', sizes: BOTH('Today’s steps', 'Adds the last seven days') }),
  sleep: m('sleep', { description: 'Last night’s sleep against your goal', icon: 'moon-outline', tint: 'mobility', group: 'health', sizes: BOTH('Last night', 'Adds the last seven nights') }),
  water: m('water', { description: 'Water today, with your cups and bottles one tap away', icon: 'water-outline', tint: 'info', group: 'health', sizes: BOTH('Today’s water', 'Adds the last seven days') }),
  body_weight: m('body_weight', { description: 'Your latest weigh-in, with a one-tap weigh-in for today', icon: 'scale-outline', tint: 'hypertrophy', group: 'health', sizes: BOTH('Latest weigh-in', 'Adds the trend and the last 30 days') }),
  quick_stats: m('quick_stats', {
    description: 'Steps, sleep, water and weight in one card',
    icon: 'grid-outline',
    tint: 'accent',
    group: 'health',
    sizes: { full: 'Four tiles with goals and sources' },
  }),
  readiness: m('readiness', {
    description: 'Readiness estimate from sleep, check-ins and training load',
    icon: 'pulse-outline',
    tint: 'recovery',
    group: 'health',
    sizes: BOTH('Score and how ready you are', 'The reasons behind it and what to add'),
  }),
  habits: m('habits', {
    description: 'Today’s habits, checked off in one tap',
    icon: 'checkmark-done-outline',
    tint: 'mobility',
    group: 'health',
    sizes: BOTH('How many are done', 'Up to six habits to check off'),
  }),
  supplements: m('supplements', {
    description: 'Doses due today, logged in one tap',
    icon: 'medkit-outline',
    tint: 'mobility',
    group: 'health',
    sizes: BOTH('Doses taken and the next one', 'Every supplement due today'),
  }),
  // ───────── Progress ─────────
  weight_trend: m('weight_trend', {
    description: 'Smoothed weight trend and weekly rate',
    icon: 'trending-down-outline',
    tint: 'hypertrophy',
    group: 'progress',
    sizes: BOTH('Trend and weekly rate', 'Adds the 30-day change'),
  }),
  goal_progress: m('goal_progress', {
    description: 'Progress toward your target weight',
    icon: 'flag-outline',
    tint: 'accent',
    group: 'progress',
    sizes: BOTH('Progress and amount to go', 'Adds start, current and an estimated date'),
  }),
  week_summary: m('week_summary', {
    description: 'Workouts, sets, food, sleep and steps this week',
    icon: 'stats-chart-outline',
    tint: 'info',
    group: 'progress',
    sizes: { full: 'Headline numbers for the week so far' },
  }),
  yesterday: m('yesterday', {
    description: 'What you trained, ate and slept yesterday',
    icon: 'arrow-undo-outline',
    tint: 'info',
    group: 'progress',
    sizes: { full: 'Yesterday’s logged numbers' },
  }),
  coach: m('coach', { description: 'Suggestions worked out from your own logs', icon: 'bulb-outline', tint: 'gold', group: 'progress', sizes: { full: 'The top suggestions' } }),
  insight: m('insight', {
    description: 'Ask the optional assistant about your data',
    icon: 'sparkles-outline',
    tint: 'accent2',
    group: 'progress',
    sizes: { compact: 'A shortcut to the assistant' },
    requires: 'assistant',
  }),
  quests: m('quests', {
    description: 'Today’s goals in one list: training or rest, steps, sleep, habits, protein and water, with the XP each earns',
    icon: 'list-circle-outline',
    tint: 'gold',
    group: 'progress',
    sizes: { full: 'Each goal with its progress and XP' },
  }),
  // ───────── Progression (1.4; each follows its switch in Settings → Progression) ─────────
  status: m('status', {
    description: 'Your level, XP to the next level, top exercise rank and attributes',
    icon: 'person-circle-outline',
    tint: 'accent',
    group: 'progression',
    sizes: { full: 'The full width; compact or expanded is switched on the widget' },
    sizesNote: 'Full width · opens compact or expanded',
  }),
  avatar: m('avatar', {
    description: 'Your custom avatar with your level',
    icon: 'happy-outline',
    tint: 'accent2',
    group: 'progression',
    sizes: BOTH('Head and shoulders, name and level', 'The whole figure, level and top rank'),
  }),
  attr_strength: m('attr_strength', { description: 'Strength level, from strength sets, records and improvements', icon: 'barbell-outline', tint: 'strength', group: 'progression', sizes: BOTH('Level and progress', 'Adds XP in the last 4 weeks and 8 weeks of history') }),
  attr_endurance: m('attr_endurance', { description: 'Endurance level, from cardio, conditioning and step goals', icon: 'heart-outline', tint: 'cardio', group: 'progression', sizes: BOTH('Level and progress', 'Adds XP in the last 4 weeks and 8 weeks of history') }),
  attr_consistency: m('attr_consistency', { description: 'Consistency level, from training days, your plan, weekly targets and habits', icon: 'calendar-outline', tint: 'accent', group: 'progression', sizes: BOTH('Level and progress', 'Adds XP in the last 4 weeks and 8 weeks of history') }),
  attr_mobility: m('attr_mobility', { description: 'Mobility level, from mobility, stretching and rehab work', icon: 'accessibility-outline', tint: 'mobility', group: 'progression', sizes: BOTH('Level and progress', 'Adds XP in the last 4 weeks and 8 weeks of history') }),
  attr_recovery: m('attr_recovery', { description: 'Recovery habits level, from sleep goals, check-ins and planned rest', icon: 'moon-outline', tint: 'recovery', group: 'progression', sizes: BOTH('Level and progress', 'Adds XP in the last 4 weeks and 8 weeks of history') }),
  exercise_ranks: m('exercise_ranks', {
    description: 'Your most practised exercises with their mastery rank',
    icon: 'podium-outline',
    tint: 'gold',
    group: 'progression',
    sizes: BOTH('The top exercise', 'The top five exercises'),
  }),
  achievements: m('achievements', {
    description: 'Pinned and recently earned achievements',
    icon: 'ribbon-outline',
    tint: 'gold',
    group: 'progression',
    sizes: BOTH('The latest achievement', 'Pinned first, then the latest four'),
  }),
  next_milestone: m('next_milestone', {
    description: 'The achievement you are closest to',
    icon: 'trail-sign-outline',
    tint: 'gold',
    group: 'progression',
    sizes: BOTH('The closest one and its progress', 'The next three with progress'),
  }),
  xp_progress: m('xp_progress', {
    description: 'XP earned this week, by where it came from',
    icon: 'flash-outline',
    tint: 'accent',
    group: 'progression',
    sizes: BOTH('XP this week', 'XP this week by source'),
  }),
  muscle_progress: m('muscle_progress', {
    description: 'Sets per muscle group this week against your 4-week average (training activity, not growth)',
    icon: 'body-outline',
    tint: 'cardio',
    group: 'progression',
    sizes: { full: 'Six muscle groups, this week and the 4-week average' },
  }),
  challenges: m('challenges', {
    description: 'Challenges you joined with friends (needs Friends)',
    icon: 'medal-outline',
    tint: 'accent2',
    group: 'progression',
    sizes: { full: 'Your current challenges, or how to set up Friends' },
  }),
  // ───────── Social ─────────
  friends: m('friends', {
    description: 'Workouts and records your friends posted',
    icon: 'people-outline',
    tint: 'accent2',
    group: 'social',
    sizes: { full: 'The three latest posts' },
    requires: 'friends',
  }),
};

export const GROUP_ORDER: readonly WidgetGroup[] = ['training', 'nutrition', 'health', 'progress', 'progression', 'social'];
export const GROUP_LABELS: Record<WidgetGroup, string> = { training: 'Training', nutrition: 'Nutrition', health: 'Health', progress: 'Progress', progression: 'Progression', social: 'Social' };

export const SIZE_LABELS: Record<WidgetSize, string> = { compact: 'Compact', full: 'Expanded' };

/** Sizes a widget comes in, compact first. */
export function supportedSizes(id: WidgetId): WidgetSize[] {
  const s = WIDGET_META[id].sizes;
  return (['compact', 'full'] as const).filter((k) => s[k] != null);
}

export const canResize = (id: WidgetId) => supportedSizes(id).length > 1;

/** The size a widget is drawn at: its saved size when it comes in that size, else the one it has. */
export function effectiveSize(w: Pick<WidgetConfig, 'id' | 'size'>): WidgetSize {
  const sizes = supportedSizes(w.id);
  return sizes.includes(w.size) ? w.size : sizes[0];
}

/** Grid columns a widget takes: one when compact, two when expanded. */
export const spanOf = (w: Pick<WidgetConfig, 'id' | 'size'>) => (effectiveSize(w) === 'compact' ? 1 : 2);

/** "Compact or expanded" / "Expanded only", for the catalogue. */
export function sizesText(id: WidgetId): string {
  const note = WIDGET_META[id].sizesNote;
  if (note) return note;
  const s = supportedSizes(id);
  return s.length > 1 ? 'Compact or expanded' : `${SIZE_LABELS[s[0]]} only`;
}

export interface CatalogEntry {
  meta: WidgetMeta;
  onHome: boolean;
}

/**
 * The widget catalogue: every widget by group, in a fixed order, marked when it is already on
 * Home. A widget that needs something not set up yet (Friends, the assistant) is left out
 * unless it is already on Home. With `progression` (the Settings → Progression switches), a
 * widget whose switch is off is left out whether or not it is on Home: Home doesn't draw it
 * either (see progressionWidgets.ts, and catalogNote for the explanation shown instead). Empty
 * groups are dropped.
 */
export function catalogGroups(
  list: readonly WidgetConfig[],
  available: Partial<Record<WidgetRequirement, boolean>>,
  progression?: ProgressionSwitches,
): { group: WidgetGroup; label: string; entries: CatalogEntry[] }[] {
  const onHome = new Set(list.filter((w) => w.visible).map((w) => w.id));
  const all = Object.values(WIDGET_META);
  const allowed = (m: WidgetMeta) => !progression || widgetAvailable(m.id, progression);
  return GROUP_ORDER.map((group) => ({
    group,
    label: GROUP_LABELS[group],
    entries: all.filter((m) => m.group === group && allowed(m) && (onHome.has(m.id) || !m.requires || !!available[m.requires])).map((meta) => ({ meta, onHome: onHome.has(meta.id) })),
  })).filter((g) => g.entries.length > 0);
}
