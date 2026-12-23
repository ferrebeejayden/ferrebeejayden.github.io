import { ACTIVITY_LEVELS, FITNESS_GOALS, OCCUPATION_TYPES, STANDARD_ACTIVITY_LEVELS, type ActivityLevel, type AvatarConfig, type Experience, type FitnessGoal, type OccupationType, type Sex, type StandardActivity, type TdeeMethod, type TrainingIntensity, type TrainingPrefs } from '@/core/types';
import type { CalorieStrategy } from '@/core/nutrition/targets';
import { NEW_INSTALL_GOALS } from '@/core/health/goals';
import { normalizeCurrentActivity, type CurrentActivity } from '@/core/nutrition/forgeEstimate';
import { parseProgressionPrefs, type ProgressionPrefs } from '@/core/progression/prefs';
import { ACCENTS, DEFAULT_THEME, parseAppearance, THEME_IDS, type AccentChoice, type Appearance, type ThemePreference } from '@/ui/tokens';

import { emit } from '../bus';
import { db } from '../driver';
import { ALIVE, insert, json, update } from '../helpers';
import { finiteOr, finiteOrNull, isPlainObject, jsonNumbers, jsonObject, jsonObjectOrNull, jsonStrings, jsonValue, oneOf, oneOfOrNull, stringOrNull, UNSAFE_KEYS } from '../jsonShape';
import { GOAL_METRICS, type GoalMetric } from '../migrations';

import { recordGoalChange } from './goalHistory';

export const ME = 'me';

export interface Profile {
  id: string;
  display_name: string | null;
  birth_date: string | null;
  sex: Sex | null;
  height_cm: number | null;
  activity_level: ActivityLevel;
  /** Kind of work or study day; used to suggest the activity level. */
  occupation: OccupationType | null;
  avg_steps: number | null;
  experience: Experience;
  training_days: number[];
  session_minutes: number;
  equipment_access: string[];
  diet_prefs: string[];
  allergies: string[];
  sleep_bedtime: string | null;
  sleep_wake: string | null;
  injuries: string | null;
  onboarded_at: number | null;
  /** Up to two goals besides the primary one (the active row in `goals`). Training and health only. */
  secondary_goals: FitnessGoal[];
  /** Training preferences from setup (style, sets, reps, equipment, priorities, schedule). */
  training_prefs: TrainingPrefs;
  /**
   * Sessions a week the user trains NOW (null = not known; never the planned days, audit NC-2).
   * Maintenance is estimated from current activity; planned activity is shown as a what-if.
   * Kept in step with `current_activity` (its total) so 1.5 builds read the same count.
   */
  current_sessions_per_week: number | null;
  /** What the user does now by session type (1.6, `current_activity_json`); null = not answered yet. */
  current_activity?: CurrentActivity | null;
  /** Profile picture (null = initials on the accent colour). */
  avatar: AvatarConfig | null;
  /** Maintenance method: null = the Forge estimate (1.6 default); 'standard' = classic multiplier; 'advanced' (1.5) is read as Forge. */
  tdee_method: TdeeMethod | null;
  /** Multiplier category chosen by hand (null = Forge's suggestion from work, steps and training). */
  standard_activity: StandardActivity | null;
  /** Typical session effort (null = moderate). */
  training_intensity: TrainingIntensity | null;
}

export type WidgetId =
  | 'today_workout'
  | 'nutrition'
  | 'quick_stats'
  | 'weight_trend'
  | 'readiness'
  | 'consistency'
  | 'upcoming'
  | 'habits'
  | 'prs'
  | 'insight'
  | 'week_summary'
  | 'coach'
  // Added in 1.2: appended to saved layouts by mergeDashboard.
  | 'goal_progress'
  | 'plan_progress'
  | 'supplements'
  | 'yesterday'
  | 'steps'
  | 'water'
  | 'sleep'
  | 'body_weight'
  // Added in 1.3: appended hidden.
  | 'cardio'
  | 'friends'
  // Added in 1.4. The status window is first on the default Home (and on untouched 1.3 Homes,
  // migration v10); on an arranged Home it, like every other 1.4 widget, arrives hidden.
  | 'status'
  | 'avatar'
  | 'attr_strength'
  | 'attr_endurance'
  | 'attr_consistency'
  | 'attr_mobility'
  | 'attr_recovery'
  | 'exercise_ranks'
  | 'achievements'
  | 'next_milestone'
  | 'xp_progress'
  | 'muscle_progress'
  | 'challenges'
  // Added in 1.6: second on the 1.6 default Home (and on untouched 1.4/1.5 Homes, migration v12).
  | 'quests';

/**
 * Stored size, shown as Compact / Expanded: on phones a compact widget is a half-width tile
 * and an expanded one spans the full width (wider screens fit more of each per row). Widgets
 * that come in one size only ignore the other (see features/home/widgetMeta).
 */
export type WidgetSize = 'compact' | 'full';

export interface WidgetConfig {
  id: WidgetId;
  visible: boolean;
  size: WidgetSize;
}

/**
 * Home for new users and "Restore default" (1.8, "Daily essentials"): today's workout (name,
 * estimated time, Start, or the rest day), calories and macros, then steps, water, sleep and
 * weight as four tiles. Level and XP stay small, in the header's level line (the status window
 * is hidden). Every other widget is available in the editor but hidden. Widgets a saved layout
 * doesn't know yet are appended hidden (see mergeDashboard), so an arranged Home never fills up
 * on its own.
 *
 * A saved Home is never moved to this one: there is no migration for 1.8, and an existing Home
 * changes only when the person picks a layout. Earlier defaults are frozen where they were moved:
 * migration v9 moved untouched pre-1.3 Homes to the 1.3 default, v10 untouched 1.3 Homes to the
 * 1.4 default (`V10_DEFAULT_HOME`) and v12 untouched 1.4/1.5 Homes to the 1.6 default
 * (`V12_DEFAULT_HOME`, the "Balanced" layout in features/home/layout.ts).
 */
export const DEFAULT_DASHBOARD: WidgetConfig[] = [
  { id: 'today_workout', visible: true, size: 'full' },
  { id: 'nutrition', visible: true, size: 'full' },
  { id: 'steps', visible: true, size: 'compact' },
  { id: 'water', visible: true, size: 'compact' },
  { id: 'sleep', visible: true, size: 'compact' },
  { id: 'body_weight', visible: true, size: 'compact' },
  // The 1.6 default's player card, daily quests and training week: one tap away in Edit Home.
  { id: 'status', visible: false, size: 'full' },
  { id: 'quests', visible: false, size: 'full' },
  { id: 'consistency', visible: false, size: 'compact' },
  { id: 'quick_stats', visible: false, size: 'full' },
  { id: 'readiness', visible: false, size: 'compact' },
  { id: 'weight_trend', visible: false, size: 'full' },
  { id: 'goal_progress', visible: false, size: 'compact' },
  { id: 'upcoming', visible: false, size: 'full' },
  { id: 'habits', visible: false, size: 'full' },
  { id: 'prs', visible: false, size: 'compact' },
  { id: 'week_summary', visible: false, size: 'compact' },
  { id: 'coach', visible: false, size: 'full' },
  { id: 'plan_progress', visible: false, size: 'full' },
  { id: 'supplements', visible: false, size: 'full' },
  { id: 'yesterday', visible: false, size: 'compact' },
  { id: 'insight', visible: false, size: 'full' },
  { id: 'cardio', visible: false, size: 'compact' },
  { id: 'friends', visible: false, size: 'full' },
  // 1.4 progression widgets, hidden until added (they also follow Settings → Progression).
  { id: 'avatar', visible: false, size: 'compact' },
  { id: 'attr_strength', visible: false, size: 'compact' },
  { id: 'attr_endurance', visible: false, size: 'compact' },
  { id: 'attr_consistency', visible: false, size: 'compact' },
  { id: 'attr_mobility', visible: false, size: 'compact' },
  { id: 'attr_recovery', visible: false, size: 'compact' },
  { id: 'exercise_ranks', visible: false, size: 'full' },
  { id: 'achievements', visible: false, size: 'full' },
  { id: 'next_milestone', visible: false, size: 'compact' },
  { id: 'xp_progress', visible: false, size: 'full' },
  { id: 'muscle_progress', visible: false, size: 'full' },
  { id: 'challenges', visible: false, size: 'full' },
];

export const WIDGET_LABELS: Record<WidgetId, string> = {
  today_workout: "Today's workout",
  nutrition: 'Calories & macros',
  quick_stats: 'Daily snapshot',
  weight_trend: 'Weight trend',
  readiness: 'Readiness & recovery',
  consistency: 'Weekly training',
  upcoming: 'Upcoming workouts',
  habits: 'Habits',
  prs: 'Recent records',
  insight: 'Assistant',
  week_summary: 'Weekly summary',
  coach: 'Coach suggestions',
  goal_progress: 'Goal progress',
  plan_progress: 'Training plan progress',
  supplements: 'Supplements',
  yesterday: "Yesterday's summary",
  steps: 'Steps',
  water: 'Water',
  sleep: 'Sleep',
  body_weight: 'Body weight',
  cardio: 'Cardio this week',
  friends: "Friends' activity",
  status: 'Status window',
  avatar: 'Avatar',
  attr_strength: 'Strength',
  attr_endurance: 'Endurance',
  attr_consistency: 'Consistency',
  attr_mobility: 'Mobility',
  attr_recovery: 'Recovery habits',
  exercise_ranks: 'Exercise ranks',
  achievements: 'Achievements',
  next_milestone: 'Next milestone',
  xp_progress: 'XP this week',
  muscle_progress: 'Muscle activity',
  challenges: 'Weekly challenges',
  quests: 'Daily quests',
};

const isWidgetId = (id: unknown): id is WidgetId => typeof id === 'string' && DEFAULT_DASHBOARD.some((d) => d.id === id);

/**
 * Widgets that earlier versions added to an existing Home as visible (Coach in 1.1, Goal
 * progress in 1.2), so a layout saved before them shows them as it did then. Every other widget
 * a saved layout doesn't know yet arrives hidden: upgrades never fill up a Home. The 1.4 status
 * window is deliberately not here: an arranged Home gets it hidden, and Home offers it once in a
 * dismissible notice (features/home/progressionWidgets.ts → showStatusNotice).
 */
const APPENDED_VISIBLE: readonly WidgetId[] = ['coach', 'goal_progress'];

/**
 * A saved layout brought up to date: unknown ids (from a newer version or a damaged value) and
 * duplicates are dropped, missing or invalid fields take the widget's defaults, and widgets the
 * saved layout doesn't know yet are appended in default order (hidden, except APPENDED_VISIBLE).
 * The user's order, visibility and sizes are kept. Nothing saved (or nothing usable) means the
 * default Home. Pure; accepts anything JSON can hold.
 */
export function mergeDashboard(saved: unknown): WidgetConfig[] {
  const out: WidgetConfig[] = [];
  for (const raw of Array.isArray(saved) ? saved : []) {
    if (!raw || typeof raw !== 'object') continue;
    const w = raw as { id?: unknown; visible?: unknown; size?: unknown };
    const id = w.id;
    if (!isWidgetId(id) || out.some((x) => x.id === id)) continue;
    const def = DEFAULT_DASHBOARD.find((d) => d.id === id)!;
    out.push({ id, visible: typeof w.visible === 'boolean' ? w.visible : def.visible, size: w.size === 'compact' || w.size === 'full' ? w.size : def.size });
  }
  if (!out.length) return DEFAULT_DASHBOARD.map((d) => ({ ...d }));
  for (const d of DEFAULT_DASHBOARD) if (!out.some((x) => x.id === d.id)) out.push({ ...d, visible: APPENDED_VISIBLE.includes(d.id) });
  return out;
}

export interface NotificationPrefs {
  workouts: { enabled: boolean; time: string };
  rest_timer: { enabled: boolean };
  water: { enabled: boolean; everyMin: number; start: string; end: string };
  weigh_in: { enabled: boolean; time: string };
  meals: { enabled: boolean; times: string[] };
  supplements: { enabled: boolean };
  bedtime: { enabled: boolean; minutesBefore: number };
  steps: { enabled: boolean; time: string };
  weekly_checkin: { enabled: boolean; weekday: number; time: string };
  quiet_hours: { enabled: boolean };
  /**
   * Progress photo schedule (1.4). `everyDays` is used with the custom schedule; `weekday` (ISO,
   * 0 = Monday) picks the day for weekly and biweekly; monthly uses `monthDay` (1–31, the
   * month's last day when it is shorter), else the day of the month of the last photo. `views`
   * are the poses to take each time. Read it through normalizePhotoSchedule
   * (features/body/photoSchedule.ts): saved values are merged shallowly.
   */
  progress_photos: { enabled: boolean; schedule: 'weekly' | 'biweekly' | 'monthly' | 'custom'; everyDays: number; weekday: number; time: string; views: ('front' | 'side' | 'back')[]; monthDay?: number | null };
}

export const DEFAULT_NOTIFICATIONS: NotificationPrefs = {
  workouts: { enabled: true, time: '08:00' },
  rest_timer: { enabled: true },
  water: { enabled: false, everyMin: 120, start: '09:00', end: '20:00' },
  weigh_in: { enabled: false, time: '07:30' },
  meals: { enabled: false, times: ['08:00', '12:30', '18:30'] },
  supplements: { enabled: true },
  bedtime: { enabled: false, minutesBefore: 30 },
  steps: { enabled: false, time: '18:00' },
  weekly_checkin: { enabled: true, weekday: 0, time: '09:00' },
  quiet_hours: { enabled: true },
  progress_photos: { enabled: false, schedule: 'monthly', everyDays: 28, weekday: 6, time: '08:00', views: ['front', 'side', 'back'] },
};

export interface AiPermissions {
  training: boolean;
  nutrition: boolean;
  body: boolean;
  sleep_recovery: boolean;
  activity: boolean;
  profile: boolean;
}

export const DEFAULT_AI_PERMISSIONS: AiPermissions = { training: true, nutrition: true, body: false, sleep_recovery: false, activity: false, profile: true };

export interface Preferences {
  unit_weight: 'kg' | 'lb';
  unit_distance: 'km' | 'mi';
  unit_length: 'cm' | 'in';
  unit_fluid: 'ml' | 'oz';
  theme: ThemePreference;
  accent: AccentChoice;
  /** `#rrggbb` used when `accent` is "custom" (fitted to each theme for contrast). */
  custom_accent: string | null;
  text_scale: number;
  /** Older on/off motion setting, kept in step with `appearance.motion` for earlier versions. */
  reduce_motion: boolean;
  /** Shape, feel and custom colours (parsed from `appearance_json` with defaults). */
  appearance: Appearance;
  haptics: boolean;
  sounds: boolean;
  keep_awake: boolean;
  week_start: number;
  default_rest_sec: number;
  warmup_rest_sec: number;
  auto_rest_timer: boolean;
  timer_count_up: boolean;
  rest_strategy: 'smart' | 'fixed';
  bar_weight_kg: number;
  plates: number[];
  active_gym_id: string | null;
  step_goal: number;
  water_goal_ml: number;
  sleep_goal_min: number;
  dashboard: WidgetConfig[];
  notifications: NotificationPrefs;
  quiet_start: string;
  quiet_end: string;
  ai_enabled: boolean;
  ai_provider: 'anthropic' | 'openai';
  ai_permissions: AiPermissions;
  health_priority: string[];
  sync_enabled: boolean;
  /** Progression switches, status window style and recovery breaks (1.4). */
  progression: ProgressionPrefs;
}

type PrefRow = Record<string, unknown>;

const SOURCES_DEFAULT = ['manual', 'apple_health', 'health_connect'];
const ACCENT_CHOICES = [...(Object.keys(ACCENTS) as AccentChoice[]), 'theme', 'custom'] as const;
const THEME_PREFS = [...THEME_IDS, 'system', 'custom', 'dark'] as const;
const flag = (v: unknown, fallback: boolean) => (v == null ? fallback : typeof v === 'boolean' ? v : Number(v) === 1);

/**
 * Notification settings merged key by key over the defaults: a section that is missing or the
 * wrong shape (from a damaged backup or a newer version) takes its default, so screens that read
 * `meals.times` or `progress_photos.views` always get the shape they expect.
 */
export function normalizeNotifications(raw: unknown): NotificationPrefs {
  const saved = isPlainObject(raw) ? raw : {};
  const out = { ...DEFAULT_NOTIFICATIONS } as Record<string, unknown>;
  for (const [k, def] of Object.entries(DEFAULT_NOTIFICATIONS) as [keyof NotificationPrefs, Record<string, unknown>][]) {
    const v = saved[k];
    if (!isPlainObject(v)) continue;
    const merged: Record<string, unknown> = { ...def };
    for (const [field, d] of Object.entries(def)) {
      const x = v[field];
      if (x === undefined) continue;
      if (Array.isArray(d)) merged[field] = Array.isArray(x) ? x.filter((i) => typeof i === typeof (d[0] ?? '')) : d;
      else if (typeof x === typeof d) merged[field] = typeof x === 'number' && !Number.isFinite(x) ? d : x;
    }
    // Keys a newer version added to a section are kept as they are.
    for (const [field, x] of Object.entries(v)) if (!(field in def) && !UNSAFE_KEYS.has(field)) merged[field] = x;
    out[k] = merged;
  }
  // Sections this version doesn't define (the 1.6 readiness check-in and backup reminders, read by
  // features/settings/reminders, or a newer version's) are kept as they are, when they are objects.
  for (const [k, v] of Object.entries(saved)) if (!(k in DEFAULT_NOTIFICATIONS) && !UNSAFE_KEYS.has(k) && isPlainObject(v)) out[k] = v;
  return out as unknown as NotificationPrefs;
}

function mapPrefs(r: PrefRow): Preferences {
  // The saved layout plus any widgets added in newer versions (see mergeDashboard).
  const merged = mergeDashboard(jsonValue(r.dashboard_json, []));
  const aiSaved = jsonObject<Record<string, unknown>>(r.ai_permissions_json, {});
  const ai = { ...DEFAULT_AI_PERMISSIONS };
  for (const k of Object.keys(ai) as (keyof AiPermissions)[]) if (typeof aiSaved[k] === 'boolean') ai[k] = aiSaved[k] as boolean;
  // Every column is read defensively: a wrong-typed value (a damaged or hand-edited backup) falls
  // back to its default instead of reaching screens that would crash on it (AW-1).
  return {
    unit_weight: oneOf(r.unit_weight, ['kg', 'lb'] as const, 'lb'),
    unit_distance: oneOf(r.unit_distance, ['km', 'mi'] as const, 'mi'),
    unit_length: oneOf(r.unit_length, ['cm', 'in'] as const, 'in'),
    unit_fluid: oneOf(r.unit_fluid, ['ml', 'oz'] as const, 'oz'),
    theme: oneOf<ThemePreference>(r.theme, THEME_PREFS, DEFAULT_THEME),
    accent: oneOf<AccentChoice>(r.accent, ACCENT_CHOICES, 'theme'),
    custom_accent: typeof r.custom_accent === 'string' && /^#[0-9a-f]{6}$/i.test(r.custom_accent) ? r.custom_accent : null,
    text_scale: finiteOr(r.text_scale, 1, { min: 0.5, max: 2 }),
    reduce_motion: flag(r.reduce_motion, false),
    appearance: parseAppearance(jsonValue(r.appearance_json, null), flag(r.reduce_motion, false)),
    haptics: flag(r.haptics, true),
    sounds: flag(r.sounds, true),
    keep_awake: flag(r.keep_awake, true),
    week_start: finiteOr(r.week_start, 0, { min: 0, max: 6 }),
    default_rest_sec: finiteOr(r.default_rest_sec, 120, { min: 0, max: 3600 }),
    warmup_rest_sec: finiteOr(r.warmup_rest_sec, 60, { min: 0, max: 3600 }),
    auto_rest_timer: flag(r.auto_rest_timer, true),
    timer_count_up: flag(r.timer_count_up, true),
    rest_strategy: oneOf(r.rest_strategy, ['smart', 'fixed'] as const, 'smart'),
    bar_weight_kg: finiteOr(r.bar_weight_kg, 20, { min: 0, max: 200 }),
    plates: jsonNumbers(r.plates_json, [], { min: 0, max: 1000 }),
    active_gym_id: stringOrNull(r.active_gym_id),
    step_goal: finiteOr(r.step_goal, 10000, { min: 0, max: 300_000 }),
    water_goal_ml: finiteOr(r.water_goal_ml, 2957, { min: 0, max: 20_000 }),
    sleep_goal_min: finiteOr(r.sleep_goal_min, 480, { min: 0, max: 1440 }),
    dashboard: merged,
    notifications: normalizeNotifications(jsonValue(r.notifications_json, {})),
    quiet_start: typeof r.quiet_start === 'string' ? r.quiet_start : '22:00',
    quiet_end: typeof r.quiet_end === 'string' ? r.quiet_end : '07:00',
    ai_enabled: flag(r.ai_enabled, false),
    ai_provider: oneOf(r.ai_provider, ['anthropic', 'openai'] as const, 'anthropic'),
    ai_permissions: ai,
    health_priority: jsonStrings(r.health_priority_json, SOURCES_DEFAULT),
    sync_enabled: flag(r.sync_enabled, false),
    progression: parseProgressionPrefs(r.progression_json),
  };
}

/**
 * kv key: the "status window is available" notice on Home was answered (features/home/
 * progressionWidgets.ts → showStatusNotice). A new install starts with it answered: its Home was
 * set up without the status window on purpose (the header shows the level line instead).
 */
export const STATUS_NOTICE_KEY = 'home.statusNotice.dismissed';

export function ensureSingletons(): void {
  if (!db().get('SELECT id FROM preferences WHERE id = ?', [ME])) {
    // updated_at 0: defaults never win last-writer-wins against a restored backup or a synced copy.
    // New users start on the neutral Graphite theme with its own (steel blue) accent; the
    // column defaults ('dark' / 'lime') are what pre-1.3 rows were created with. They also start
    // without water and step goals (1.8, core/health/goals.ts): the column defaults (2,957 ml,
    // 10,000 steps) are what earlier installs were created with, and those rows keep them.
    insert(
      'preferences',
      { id: ME, theme: DEFAULT_THEME, accent: 'theme', dashboard_json: json(DEFAULT_DASHBOARD), notifications_json: json(DEFAULT_NOTIFICATIONS), ...NEW_INSTALL_GOALS, updated_at: 0 },
      { emit: false },
    );
    db().run('INSERT OR IGNORE INTO kv (key, value, updated_at) VALUES (?, ?, ?)', [STATUS_NOTICE_KEY, json(true), Date.now()]);
  }
  if (!db().get('SELECT id FROM profile WHERE id = ?', [ME])) insert('profile', { id: ME, updated_at: 0 }, { emit: false });
}

export function getPreferences(): Preferences {
  const r = db().get<PrefRow>('SELECT * FROM preferences WHERE id = ?', [ME]);
  if (!r) {
    ensureSingletons();
    return getPreferences();
  }
  return mapPrefs(r);
}

/** Kept per device and never synced (db/repos/backup.ts DEVICE_PREFS lists the same columns). */
const DEVICE_ONLY_PREFS = new Set(['ai_enabled', 'ai_provider', 'ai_permissions_json', 'sync_enabled']);

export function updatePreferences(patch: Partial<Preferences>): void {
  const row: Record<string, string | number | null> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    switch (k) {
      case 'dashboard':
        row.dashboard_json = json(v);
        break;
      case 'notifications':
        row.notifications_json = json(v);
        break;
      case 'ai_permissions':
        row.ai_permissions_json = json(v);
        break;
      case 'plates':
        row.plates_json = json(v);
        break;
      case 'health_priority':
        row.health_priority_json = json(v);
        break;
      case 'progression':
        row.progression_json = json(v);
        break;
      case 'appearance': {
        const a = v as Appearance;
        row.appearance_json = json(a);
        // Earlier versions read only the on/off switch.
        if (patch.reduce_motion === undefined) row.reduce_motion = a.motion === 'full' ? 0 : 1;
        break;
      }
      default:
        row[k] = typeof v === 'boolean' ? (v ? 1 : 0) : (v as string | number | null);
    }
  }
  // A changed step, sleep or water goal applies from today on; earlier days keep theirs.
  const goals = GOAL_METRICS.filter((m) => m in row);
  const before = goals.length ? db().get<Record<GoalMetric, number | null>>(`SELECT ${goals.join(', ')} FROM preferences WHERE id = ?`, [ME]) : undefined;
  // Switches that belong to this device alone (they never sync) don't make the row newer, so a
  // fresh device that turns sync on can't win last-writer-wins against the account's settings.
  const deviceOnly = Object.keys(row).length > 0 && Object.keys(row).every((k) => DEVICE_ONLY_PREFS.has(k));
  db().tx(() => {
    update('preferences', ME, row, { touch: !deviceOnly });
    if (before) for (const m of goals) if (row[m] !== before[m]) recordGoalChange(m, row[m] as number | null, before[m]);
  });
}

/** Profile pictures may only point at this device (a remote address would load from that site). */
const LOCAL_PHOTO = /^(file|content|ph|assets-library|blob|idb):|^data:image\/(png|jpe?g|webp|gif|heic);/i;

/** The saved avatar if it has a known kind; a photo must be a local image. */
export function parseAvatar(raw: unknown): AvatarConfig | null {
  const o = jsonObjectOrNull<Record<string, unknown>>(raw);
  if (!o || !['initials', 'photo', 'figure', 'none'].includes(o.kind as string)) return null;
  const a = o as unknown as AvatarConfig;
  if (a.photoUri != null && (typeof a.photoUri !== 'string' || !LOCAL_PHOTO.test(a.photoUri))) return { ...a, photoUri: null, ...(a.kind === 'photo' ? { kind: 'initials' } : {}) };
  return a;
}

function mapProfile(r: Record<string, unknown>): Profile {
  return {
    id: String(r.id),
    display_name: stringOrNull(r.display_name),
    birth_date: stringOrNull(r.birth_date),
    sex: oneOfOrNull<Sex>(r.sex, ['male', 'female']),
    height_cm: finiteOrNull(r.height_cm, { min: 0, max: 300 }),
    activity_level: oneOf<ActivityLevel>(r.activity_level, ACTIVITY_LEVELS, 'light'),
    occupation: oneOfOrNull<OccupationType>(r.occupation, OCCUPATION_TYPES),
    avg_steps: finiteOrNull(r.avg_steps, { min: 0, max: 300_000 }),
    experience: oneOf<Experience>(r.experience, ['beginner', 'intermediate', 'advanced'], 'beginner'),
    training_days: jsonNumbers(r.training_days_json, [], { min: 0, max: 6, int: true }),
    session_minutes: finiteOr(r.session_minutes, 60, { min: 0, max: 1440 }),
    equipment_access: jsonStrings(r.equipment_access_json),
    diet_prefs: jsonStrings(r.diet_prefs_json),
    allergies: jsonStrings(r.allergies_json),
    sleep_bedtime: stringOrNull(r.sleep_bedtime),
    sleep_wake: stringOrNull(r.sleep_wake),
    injuries: stringOrNull(r.injuries),
    onboarded_at: finiteOrNull(r.onboarded_at),
    secondary_goals: jsonStrings<FitnessGoal>(r.secondary_goals_json, [], { allowed: FITNESS_GOALS }),
    training_prefs: jsonObject<TrainingPrefs & Record<string, unknown>>(r.training_prefs_json, {}) as TrainingPrefs,
    current_sessions_per_week: finiteOrNull(r.current_sessions_per_week, { min: 0, max: 21 }),
    avatar: parseAvatar(r.avatar_json),
    current_activity: normalizeCurrentActivity(jsonValue(r.current_activity_json, null)),
    tdee_method: r.tdee_method === 'forge' || r.tdee_method === 'advanced' || r.tdee_method === 'standard' ? r.tdee_method : null,
    standard_activity: oneOfOrNull<StandardActivity>(r.standard_activity, STANDARD_ACTIVITY_LEVELS),
    training_intensity: oneOfOrNull<TrainingIntensity>(r.training_intensity, ['light', 'moderate', 'hard']),
  };
}

export function getProfile(): Profile {
  const r = db().get<Record<string, unknown>>('SELECT * FROM profile WHERE id = ?', [ME]);
  if (!r) {
    ensureSingletons();
    return getProfile();
  }
  return mapProfile(r);
}

export function updateProfile(patch: Partial<Profile>): void {
  const row: Record<string, string | number | null> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || k === 'id') continue;
    if (Array.isArray(v) || k === 'training_prefs' || k === 'avatar' || k === 'current_activity') row[`${k}_json`] = v === null ? null : json(v);
    else row[k] = v as string | number | null;
  }
  update('profile', ME, row);
}

export interface Goal {
  id: string;
  type: FitnessGoal;
  started_on: string;
  start_weight_kg: number | null;
  target_weight_kg: number | null;
  target_body_fat: number | null;
  calorie_strategy: CalorieStrategy;
  custom_adjust_kcal: number | null;
  is_active: number;
  notes: string | null;
  /** Optional date to reach the target weight by ('YYYY-MM-DD'). */
  target_date?: string | null;
  /** Preferred rate of weight change, % of body weight per week (negative = loss). */
  rate_pct_per_week?: number | null;
  /** Maintenance calories the user set themselves (replaces the estimate when set). */
  maintenance_override_kcal?: number | null;
}

export function getActiveGoal(): Goal | null {
  return db().get<Goal>(`SELECT * FROM goals WHERE is_active = 1 AND ${ALIVE} ORDER BY started_on DESC LIMIT 1`) ?? null;
}

export function setGoal(g: Omit<Goal, 'id' | 'is_active'>): string {
  return db().tx(() => {
    db().run(`UPDATE goals SET is_active = 0, updated_at = ? WHERE is_active = 1`, [Date.now()]);
    const id = insert('goals', { ...g, is_active: 1 });
    emit('goals');
    return id;
  });
}

export function updateGoal(id: string, patch: Partial<Goal>): void {
  update('goals', id, patch as Record<string, string | number | null>);
}
