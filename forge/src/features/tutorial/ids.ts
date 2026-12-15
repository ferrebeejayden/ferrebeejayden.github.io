/**
 * Ids of the elements the app tour can highlight. Screens mark an element with
 * `useTutorialAnchor(id)` or `<TutorialAnchor id>` (anchors.tsx); the tour finds it by id.
 *
 * - `tab.*`: the section's item in whichever navigation is showing (bottom tab bar on phones,
 *   icon rail on tablets, sidebar on desktop).
 * - `*.main`: the top of each tab screen (its header), used when the navigation item is hidden.
 * - `training.createPlan`: the action that starts the plan builder on the Training tab.
 * - `home.status`: the status window on Home; `training.strength`: Strength progress on Training.
 */
import type { SectionKey } from '@/ui/nav';

export const TUTORIAL_ANCHOR_IDS = [
  'tab.home',
  'tab.training',
  'tab.nutrition',
  'tab.health',
  'tab.profile',
  'home.main',
  'home.status',
  'training.main',
  'training.createPlan',
  'training.strength',
  'nutrition.main',
  'health.main',
  'profile.main',
] as const;

export type TutorialAnchorId = (typeof TUTORIAL_ANCHOR_IDS)[number];

/** The anchor id of a navigation section's item (tab bar, rail and sidebar share these). */
export const TAB_ANCHOR: Record<SectionKey, TutorialAnchorId> = {
  index: 'tab.home',
  training: 'tab.training',
  nutrition: 'tab.nutrition',
  health: 'tab.health',
  profile: 'tab.profile',
};

export const isTabAnchor = (id: TutorialAnchorId): boolean => id.startsWith('tab.');
