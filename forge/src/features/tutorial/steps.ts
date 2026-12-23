/**
 * The app tour's steps: one per tab, ending on the Training tab with an invitation to build a
 * first plan. Home gets three (what it is, the status window, how to make it yours) and Training
 * two (what it is, Strength progress). Each step opens its tab for real, then highlights `anchor`
 * (or `fallback` when the anchor isn't on screen in this layout; neither: the bubble is centred
 * without a highlight).
 *
 * 1.5.1 added the status window and Strength progress steps, so new users learn how character
 * progression and strength tracking work. Every claim is checked against the code:
 * progression comes only from saved logs (core/progression/engine.ts), daily and weekly limits
 * (rules.ts → XP), planned rest days and recovery breaks never break the weekly streak, games
 * never give XP (they are not an engine input), and Settings › Progression › "Game features" turns
 * it all off. Strength progress follows chosen lifts (features/training/StrengthProgress.tsx).
 * People who finished or skipped the tour before are not sent through it again (machine.ts).
 */
import type { Href } from 'expo-router';

import { anyProgression, type ProgressionPrefs } from '@/core/progression/prefs';

import type { TutorialAnchorId } from './ids';

/** What a step's text may depend on: whether the status window is on Home now. */
export interface TutorialContext {
  /** Settings › Progression shows something (Game features on and at least one of its parts). */
  progression: boolean;
  /** The status window is on Home (not removed in Edit Home). */
  statusOnHome: boolean;
}

/** The context from saved preferences (the Home layout and Settings › Progression). */
export function tutorialContext(p: { dashboard: readonly { id: string; visible: boolean }[]; progression: Pick<ProgressionPrefs, 'levels' | 'mastery' | 'attributes' | 'achievements'> }): TutorialContext {
  return { progression: anyProgression(p.progression), statusOnHome: p.dashboard.some((w) => w.id === 'status' && w.visible) };
}

export interface TutorialStep {
  key: string;
  /** The tab the step opens. */
  route: Href;
  anchor: TutorialAnchorId;
  fallback?: TutorialAnchorId;
  title: string;
  body: string;
  /** Short points under the body (optional). */
  points?: readonly string[];
  /** Different wording when the step's part is hidden (see `stepText`). */
  hidden?: (ctx: TutorialContext) => { body: string; points?: readonly string[] } | null;
}

/** The status window step when it can't point at the status window. */
function statusHidden(ctx: TutorialContext): { body: string; points?: readonly string[] } | null {
  if (!ctx.progression)
    return {
      body: 'Your level, attributes and exercise ranks are switched off in Profile › Progression, so the status window is hidden. Nothing was deleted: switch them back on and they return, worked out from what you logged.',
    };
  if (!ctx.statusOnHome)
    return {
      body: 'The full status window is not on Home right now. Your level, worked out only from what you log, shows in a small line at the top of Home once there is something real. Add the window with Edit Home to see your attributes and exercise ranks too.',
    };
  return null;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    key: 'home',
    route: '/',
    anchor: 'tab.home',
    fallback: 'home.main',
    title: 'Home',
    body: 'Your daily overview: today’s workout, food, steps, water, sleep and weight in one place. The + button logs any of them, for today or an earlier day.',
  },
  {
    key: 'status',
    route: '/',
    anchor: 'home.status',
    fallback: 'home.main',
    title: 'Your status window',
    body: 'Your level, attributes and exercise ranks, worked out only from what you log: mostly your workouts and how regularly you train. Nothing shows until there is something real.',
    points: [
      'Daily and weekly limits mean extra training earns nothing extra.',
      'Planned rest days, and recovery breaks for injury or illness, never break your streak.',
      'Games while resting are just for fun: they never give XP.',
      'Not for you? Turn off Game features in Profile › Progression, or choose another look in Profile › Appearance.',
    ],
    hidden: statusHidden,
  },
  {
    key: 'customise',
    route: '/',
    anchor: 'home.main',
    title: 'Make Home yours',
    body: 'Tap the sliders button or Edit Home to choose what Home shows and in which order. You can also press and hold a widget.',
  },
  {
    key: 'training',
    route: '/training',
    anchor: 'tab.training',
    fallback: 'training.main',
    title: 'Training',
    body: 'Your training plans and workouts, the exercise library with how-to guides, and your progress and records.',
  },
  {
    key: 'strength',
    route: '/training',
    anchor: 'training.strength',
    fallback: 'training.main',
    title: 'Strength progress',
    body: 'Follows your main lifts from the sets you log: the latest top set, an estimated one-rep max (est. 1RM) where one makes sense, and your best set.',
    points: [
      'Records (PRs) show up after a workout that beats a previous best.',
      'Tap Choose lifts to pick up to 6 lifts to follow. Until you do, Forge shows your most-trained ones.',
    ],
  },
  {
    key: 'nutrition',
    route: '/nutrition',
    anchor: 'tab.nutrition',
    fallback: 'nutrition.main',
    title: 'Nutrition',
    body: 'Log what you eat and see your calorie and macro targets. Change your targets any time in Nutrition › Targets.',
  },
  {
    key: 'health',
    route: '/health',
    anchor: 'tab.health',
    fallback: 'health.main',
    title: 'Health',
    body: 'Sleep, water, body weight and measurements, and how recovered you are.',
  },
  {
    key: 'profile',
    route: '/profile',
    anchor: 'tab.profile',
    fallback: 'profile.main',
    title: 'Profile',
    body: 'Settings, appearance, your goals and your data and backups. Replay this tour from Help & about.',
  },
  {
    key: 'plan',
    route: '/training',
    anchor: 'training.createPlan',
    fallback: 'tab.training',
    title: 'Create your first plan',
    body: 'Answer a few questions about your week and equipment, and Forge builds a training plan for you. You can change everything later.',
  },
];

/** Where the last step's main button goes. */
export const CREATE_PLAN_HREF = '/plans/build' as Href;

/** "2 of 9". */
export const stepLabel = (step: number, total: number = TUTORIAL_STEPS.length): string => `${step + 1} of ${total}`;

/** The step's text for this person: its own body and points, or the wording for a hidden part. */
export function stepText(step: TutorialStep, ctx: TutorialContext): { body: string; points: readonly string[] } {
  const alt = step.hidden?.(ctx);
  if (alt) return { body: alt.body, points: alt.points ?? [] };
  return { body: step.body, points: step.points ?? [] };
}
