/**
 * The app tour's steps: one per tab (Home gets two: what it is, then how to make it yours),
 * ending on the Training tab with an invitation to build a first plan. Each step opens its tab
 * for real, then highlights `anchor` (or `fallback` when the anchor isn't on screen in this
 * layout; neither: the bubble is centred without a highlight).
 */
import type { Href } from 'expo-router';

import type { TutorialAnchorId } from './ids';

export interface TutorialStep {
  key: string;
  /** The tab the step opens. */
  route: Href;
  anchor: TutorialAnchorId;
  fallback?: TutorialAnchorId;
  title: string;
  body: string;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    key: 'home',
    route: '/',
    anchor: 'tab.home',
    fallback: 'home.main',
    title: 'Home',
    body: 'Your daily overview: today’s workout, steps, sleep, water and weight in one place.',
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

/** "2 of 7". */
export const stepLabel = (step: number, total: number = TUTORIAL_STEPS.length): string => `${step + 1} of ${total}`;
