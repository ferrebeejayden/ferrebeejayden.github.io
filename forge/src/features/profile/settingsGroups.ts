/**
 * Profile's settings groups as plain data: titles, plain-language subtitles, current values and
 * a colour role per row. Kept out of the screen so the wording is unit tested (no "template",
 * "routine" or "program" in user-facing text) and the layout can change per screen size.
 */
import { ensureContrast, tileTint } from '@/features/health/metrics';
import type { IconName } from '@/ui/primitives';
import type { Palette } from '@/ui/tokens';

/** Profile links to Training preferences (/settings/training-prefs). Kept as a switch for tests. */
export const TRAINING_PREFS_ROUTE_READY = true;
export const TRAINING_PREFS_ROUTE = '/settings/training-prefs';

/** Colour role of a row's icon tile (resolved against the palette by `toneColor`). */
export type RowTone = 'accent' | 'info' | 'success' | 'warning' | 'danger' | 'gold' | 'muted' | 'strength' | 'hypertrophy' | 'cardio' | 'mobility' | 'recovery' | 'heart';

export interface SettingsRowDef {
  key: string;
  title: string;
  subtitle?: string;
  value?: string;
  icon: IconName;
  tone: RowTone;
  href: string;
}

export interface SettingsGroupDef {
  key: string;
  title: string;
  rows: SettingsRowDef[];
}

export interface ProfileState {
  goalLabel?: string | null;
  /** Logged workouts (shown in the Profile header, not in the groups). */
  workoutCount?: number;
  unitWeight: string;
  unitDistance: string;
  themeLabel: string;
  aiOn: boolean;
  syncOn: boolean;
  /** The optional Friends server is set up in this build (Friends works only then). */
  friendsServer?: boolean;
  /** False when this copy has no assistant server (the row says so instead of On/Off). */
  aiServer?: boolean;
  /** False when this copy has no sync server. */
  syncServer?: boolean;
  /** The account this device's data belongs to, if any. */
  accountEmail?: string | null;
  /** Running as the web app (install & offline instead of app & storage). */
  web: boolean;
  version: string;
  /** Show the Training preferences row (defaults to TRAINING_PREFS_ROUTE_READY). */
  trainingPrefs?: boolean;
}

export function profileGroups(s: ProfileState): SettingsGroupDef[] {
  const prefs = s.trainingPrefs ?? TRAINING_PREFS_ROUTE_READY;
  // Training destinations (history, saved workouts, plans, progress, gyms) live on the Training
  // tab; Profile keeps the person, their settings and their data.
  const you: SettingsRowDef[] = [
    { key: 'goals', title: 'Goals', subtitle: 'Your details and targets', value: s.goalLabel ?? undefined, icon: 'flag-outline', tone: 'accent', href: '/settings/goals' },
    { key: 'avatar', title: 'Profile picture', subtitle: 'Custom avatar, photo or initials', icon: 'person-circle-outline', tone: 'info', href: '/settings/avatar' },
    ...(prefs ? [{ key: 'training-prefs', title: 'Training preferences', subtitle: 'Days, split and equipment', icon: 'options-outline' as IconName, tone: 'strength' as RowTone, href: TRAINING_PREFS_ROUTE }] : []),
    { key: 'friends', title: 'Friends', subtitle: s.friendsServer === false ? 'Share workouts by code or file' : 'Share workouts and challenges', icon: 'people-outline', tone: 'mobility', href: '/social' },
  ];
  return [
    { key: 'you', title: 'You', rows: you },
    {
      key: 'preferences',
      title: 'Preferences',
      rows: [
        { key: 'appearance', title: 'Appearance', subtitle: s.themeLabel, icon: 'color-palette-outline', tone: 'accent', href: '/settings/appearance' },
        { key: 'units', title: 'Units', value: `${s.unitWeight} · ${s.unitDistance}`, icon: 'speedometer-outline', tone: 'info', href: '/settings/units' },
        { key: 'workout-settings', title: 'Workout settings', subtitle: 'Rest timer, barbell and plates', icon: 'barbell-outline', tone: 'strength', href: '/settings/training' },
        { key: 'notifications', title: 'Notifications', subtitle: 'Reminders and quiet hours', icon: 'notifications-outline', tone: 'warning', href: '/settings/notifications' },
        { key: 'dashboard', title: 'Home widgets', subtitle: 'Choose what Home shows', icon: 'grid-outline', tone: 'mobility', href: '/settings/dashboard' },
        { key: 'progression', title: 'Progression', subtitle: 'Levels, mastery and achievements', icon: 'trophy-outline', tone: 'gold', href: '/settings/progression' },
      ],
    },
    {
      key: 'data',
      title: 'Data & privacy',
      rows: [
        { key: 'connections', title: 'Health connections', subtitle: 'Import Apple Health and CSV files', icon: 'heart-outline', tone: 'heart', href: '/health/connections' },
        { key: 'ai', title: 'AI assistant', subtitle: s.aiServer === false ? 'Not set up in this copy' : 'Optional and off by default', value: s.aiServer === false ? undefined : s.aiOn ? 'On' : 'Off', icon: 'sparkles-outline', tone: 'info', href: '/settings/ai' },
        {
          key: 'sync',
          title: 'Account & sync',
          subtitle: s.syncServer === false ? 'Not set up in this copy; back up to a file' : (s.accountEmail ?? 'Optional: keep your data safe in the cloud'),
          value: s.syncServer === false || !s.accountEmail ? undefined : s.syncOn ? 'Sync on' : 'Sync off',
          icon: 'person-circle-outline',
          tone: 'info',
          href: '/account',
        },
        { key: 'data', title: 'Export & import', subtitle: 'Backups and spreadsheets', icon: 'download-outline', tone: 'success', href: '/settings/data' },
        s.web
          ? { key: 'app', title: 'Install & offline', subtitle: 'Add Forge to your home screen', icon: 'phone-portrait-outline', tone: 'muted', href: '/settings/app' }
          : { key: 'app', title: 'App & storage', subtitle: 'Version, updates and storage', icon: 'phone-portrait-outline', tone: 'muted', href: '/settings/app' },
      ],
    },
    {
      key: 'help',
      title: 'Help & about',
      rows: [
        { key: 'device-test', title: 'Check this device', subtitle: 'A quick checklist for this device', icon: 'checkbox-outline', tone: 'muted', href: '/settings/device-test' },
        { key: 'report', title: 'Report a problem', icon: 'bug-outline', tone: 'warning', href: '/settings/report' },
        { key: 'releases', title: 'Release notes', value: s.version, icon: 'newspaper-outline', tone: 'muted', href: '/settings/releases' },
        { key: 'about', title: 'About, privacy & data sources', icon: 'information-circle-outline', tone: 'muted', href: '/settings/about' },
      ],
    },
  ];
}

/** The palette colour behind a row tone, ≥ 3:1 on cards and on its icon tile in every theme. */
export function toneColor(c: Palette, tone: RowTone): string {
  return ensureContrast(baseTone(c, tone), (x) => [c.surface, c.surface2, tileTint(c, x)], c.text);
}

function baseTone(c: Palette, tone: RowTone): string {
  switch (tone) {
    case 'accent':
      return c.accent;
    case 'info':
      return c.info;
    case 'success':
      return c.success;
    case 'warning':
      return c.warning;
    case 'danger':
      return c.danger;
    case 'gold':
      return c.gold;
    case 'muted':
      return c.textMuted;
    case 'heart':
      return c.muscle.Legs;
    default:
      return c.category[tone];
  }
}

/** Every user-facing string in the groups (for wording checks). */
export function groupStrings(groups: SettingsGroupDef[]): string[] {
  return groups.flatMap((g) => [g.title, ...g.rows.flatMap((r) => [r.title, r.subtitle ?? '', r.value ?? ''])]).filter(Boolean);
}
