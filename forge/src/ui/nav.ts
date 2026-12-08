/** The app's top-level sections, shared by the bottom tab bar, the tablet rail and the desktop sidebar. */
import type { Href } from 'expo-router';

import type { IconName } from './primitives';

export type SectionKey = 'index' | 'training' | 'nutrition' | 'health' | 'profile';

export interface NavSection {
  key: SectionKey;
  label: string;
  href: Href;
  icon: [IconName, IconName];
}

export const NAV_SECTIONS: readonly NavSection[] = [
  { key: 'index', label: 'Home', href: '/', icon: ['home-outline', 'home'] },
  { key: 'training', label: 'Training', href: '/training', icon: ['barbell-outline', 'barbell'] },
  { key: 'nutrition', label: 'Nutrition', href: '/nutrition', icon: ['nutrition-outline', 'nutrition'] },
  { key: 'health', label: 'Health', href: '/health', icon: ['heart-outline', 'heart'] },
  { key: 'profile', label: 'Profile', href: '/profile', icon: ['person-circle-outline', 'person-circle'] },
];

/** Shortcuts under the sections in the desktop sidebar. */
export const NAV_SHORTCUTS: readonly { label: string; href: Href; icon: IconName; section: SectionKey }[] = [
  { label: 'My workouts', href: '/templates', icon: 'albums-outline', section: 'training' },
  { label: 'Training plans', href: '/plans', icon: 'calendar-outline', section: 'training' },
  { label: 'Workout history', href: '/history', icon: 'time-outline', section: 'training' },
  { label: 'Exercise library', href: '/exercises', icon: 'library-outline', section: 'training' },
  { label: 'Progress', href: '/progress', icon: 'trending-up-outline', section: 'training' },
  { label: 'Settings', href: '/profile', icon: 'settings-outline', section: 'profile' },
];

const PREFIX: [string, SectionKey][] = [
  ['/training', 'training'],
  ['/templates', 'training'],
  ['/programs', 'training'],
  ['/plans', 'training'],
  ['/history', 'training'],
  ['/exercises', 'training'],
  ['/workout', 'training'],
  ['/gyms', 'training'],
  ['/progress', 'training'],
  ['/nutrition', 'nutrition'],
  ['/health', 'health'],
  ['/body', 'health'],
  ['/profile', 'profile'],
  ['/settings', 'profile'],
  ['/social', 'profile'],
  ['/assistant', 'profile'],
];

/** Which section a path belongs to (for highlighting the active item). */
export function sectionForPath(path: string): SectionKey | null {
  if (path === '/' || path === '') return 'index';
  for (const [p, key] of PREFIX) if (path === p || path.startsWith(`${p}/`)) return key;
  return null;
}
