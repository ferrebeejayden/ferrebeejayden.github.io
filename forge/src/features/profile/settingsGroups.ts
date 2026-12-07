/**
 * Profile's settings groups as plain data: titles, plain-language subtitles, current values and
 * a colour role per row. Kept out of the screen so the wording is unit tested (no "template",
 * "routine" or "program" in user-facing text) and the layout can change per screen size.
 */
import { ensureContrast, tileTint } from '@/features/health/metrics';
import type { IconName } from '@/ui/primitives';
import type { Palette } from '@/ui/tokens';

/**
 * "Training preferences" (/settings/training-prefs) is built in a separate change. Flip this to
 * true once that screen exists, so Profile links to it; until then the row is hidden rather than
 * pointing at a missing screen.
 */
export const TRAINING_PREFS_ROUTE_READY = false;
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
  workoutCount: number;
  unitWeight: string;
  unitDistance: string;
  themeLabel: string;
  aiOn: boolean;
  syncOn: boolean;
  /** Running as the web app (install & offline instead of app & storage). */
  web: boolean;
  version: string;
  /** Show the Training preferences row (defaults to TRAINING_PREFS_ROUTE_READY). */
  trainingPrefs?: boolean;
}

export function profileGroups(s: ProfileState): SettingsGroupDef[] {
  const prefs = s.trainingPrefs ?? TRAINING_PREFS_ROUTE_READY;
  const you: SettingsRowDef[] = [
    { key: 'goals', title: 'Goals', subtitle: 'Your details, goal and targets', value: s.goalLabel ?? undefined, icon: 'flag-outline', tone: 'accent', href: '/settings/goals' },
    ...(prefs
      ? [{ key: 'training-prefs', title: 'Training preferences', subtitle: 'Training days, split, experience and equipment', icon: 'options-outline' as IconName, tone: 'strength' as RowTone, href: TRAINING_PREFS_ROUTE }]
      : []),
    { key: 'gyms', title: 'Gyms & equipment', subtitle: 'Your gyms and their machines', icon: 'business-outline', tone: 'mobility', href: '/gyms' },
    { key: 'friends', title: 'Friends', subtitle: 'Share workouts and challenges', icon: 'people-outline', tone: 'info', href: '/social' },
  ];
  return [
    { key: 'you', title: 'You', rows: you },
    {
      key: 'training',
      title: 'Training',
      rows: [
        {
          key: 'history',
          title: 'Workout history',
          subtitle: 'Every workout you have finished',
          value: s.workoutCount ? s.workoutCount.toLocaleString() : undefined,
          icon: 'time-outline',
          tone: 'strength',
          href: '/history',
        },
        { key: 'workouts', title: 'My workouts & training plans', subtitle: 'Saved workouts and plans', icon: 'albums-outline', tone: 'hypertrophy', href: '/training' },
        { key: 'progress', title: 'Progress & records', subtitle: 'Strength, volume and records', icon: 'trophy-outline', tone: 'gold', href: '/progress' },
        { key: 'reports', title: 'Reports', subtitle: 'Weekly and monthly summaries', icon: 'document-text-outline', tone: 'info', href: '/progress/report' },
      ],
    },
    {
      key: 'preferences',
      title: 'Preferences',
      rows: [
        { key: 'appearance', title: 'Appearance', subtitle: s.themeLabel, icon: 'color-palette-outline', tone: 'accent', href: '/settings/appearance' },
        { key: 'units', title: 'Units', value: `${s.unitWeight} · ${s.unitDistance}`, icon: 'speedometer-outline', tone: 'info', href: '/settings/units' },
        { key: 'workout-settings', title: 'Workout settings', subtitle: 'Rest timer, barbell and plates', icon: 'barbell-outline', tone: 'strength', href: '/settings/training' },
        { key: 'notifications', title: 'Notifications', subtitle: 'Reminders and quiet hours', icon: 'notifications-outline', tone: 'warning', href: '/settings/notifications' },
        { key: 'dashboard', title: 'Home dashboard', subtitle: 'Choose what Home shows', icon: 'grid-outline', tone: 'mobility', href: '/settings/dashboard' },
      ],
    },
    {
      key: 'data',
      title: 'Data & privacy',
      rows: [
        { key: 'connections', title: 'Health connections', subtitle: 'Apple Health and Health Connect', icon: 'heart-outline', tone: 'heart', href: '/health/connections' },
        { key: 'ai', title: 'AI assistant', subtitle: 'Optional and off by default', value: s.aiOn ? 'On' : 'Off', icon: 'sparkles-outline', tone: 'info', href: '/settings/ai' },
        { key: 'sync', title: 'Backup & sync', subtitle: 'Keep a copy in your account', value: s.syncOn ? 'On' : 'Off', icon: 'cloud-outline', tone: 'info', href: '/settings/sync' },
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
