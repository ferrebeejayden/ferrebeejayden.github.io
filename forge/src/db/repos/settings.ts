import type { ActivityLevel, AvatarConfig, Experience, FitnessGoal, OccupationType, Sex, StandardActivity, TdeeMethod, TrainingIntensity, TrainingPrefs } from '@/core/types';
import type { CalorieStrategy } from '@/core/nutrition/targets';
import { normalizeCurrentActivity, type CurrentActivity } from '@/core/nutrition/forgeEstimate';
import { parseProgressionPrefs, type ProgressionPrefs } from '@/core/progression/prefs';
import { DEFAULT_THEME, parseAppearance, type AccentChoice, type Appearance, type ThemePreference } from '@/ui/tokens';

import { emit } from '../bus';
import { db } from '../driver';
import { ALIVE, insert, json, parseJson, update } from '../helpers';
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
  | 'challenges';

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
 * Home for new users and "Restore defaults" (1.4): the personal status window, then a short
 * overview of steps, sleep, water and weight; every other widget is available in the editor
 * but hidden. Widgets a saved layout doesn't know yet are appended hidden (see mergeDashboard),
 * so an upgraded Home doesn't suddenly fill up. Migration v9 moved untouched pre-1.3 Homes to
 * the 1.3 default and migration v10 moves untouched 1.3 Homes to this one (`V10_DEFAULT_HOME`,
 * which lists the same widgets in the same order; the 1.4 widgets after Friends are only here).
 */
export const DEFAULT_DASHBOARD: WidgetConfig[] = [
  { id: 'status', visible: true, size: 'full' },
  { id: 'steps', visible: true, size: 'compact' },
  { id: 'sleep', visible: true, size: 'compact' },
  { id: 'water', visible: true, size: 'compact' },
  { id: 'body_weight', visible: true, size: 'compact' },
  { id: 'today_workout', visible: false, size: 'full' },
  { id: 'nutrition', visible: false, size: 'full' },
  { id: 'quick_stats', visible: false, size: 'full' },
  { id: 'readiness', visible: false, size: 'compact' },
  { id: 'consistency', visible: false, size: 'compact' },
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

function mapPrefs(r: PrefRow): Preferences {
  // The saved layout plus any widgets added in newer versions (see mergeDashboard).
  const merged = mergeDashboard(parseJson<unknown>(r.dashboard_json, []));
  return {
    unit_weight: r.unit_weight as Preferences['unit_weight'],
    unit_distance: r.unit_distance as Preferences['unit_distance'],
    unit_length: r.unit_length as Preferences['unit_length'],
    unit_fluid: r.unit_fluid as Preferences['unit_fluid'],
    theme: r.theme as ThemePreference,
    accent: r.accent as AccentChoice,
    custom_accent: (r.custom_accent as string) ?? null,
    text_scale: Number(r.text_scale),
    reduce_motion: !!r.reduce_motion,
    appearance: parseAppearance(parseJson<unknown>(r.appearance_json, null), !!r.reduce_motion),
    haptics: !!r.haptics,
    sounds: !!r.sounds,
    keep_awake: !!r.keep_awake,
    week_start: Number(r.week_start),
    default_rest_sec: Number(r.default_rest_sec),
    warmup_rest_sec: Number(r.warmup_rest_sec),
    auto_rest_timer: !!r.auto_rest_timer,
    timer_count_up: !!r.timer_count_up,
    rest_strategy: r.rest_strategy as 'smart' | 'fixed',
    bar_weight_kg: Number(r.bar_weight_kg),
    plates: parseJson<number[]>(r.plates_json, []),
    active_gym_id: (r.active_gym_id as string) ?? null,
    step_goal: Number(r.step_goal),
    water_goal_ml: Number(r.water_goal_ml),
    sleep_goal_min: Number(r.sleep_goal_min),
    dashboard: merged,
    notifications: { ...DEFAULT_NOTIFICATIONS, ...parseJson<Partial<NotificationPrefs>>(r.notifications_json, {}) },
    quiet_start: String(r.quiet_start),
    quiet_end: String(r.quiet_end),
    ai_enabled: !!r.ai_enabled,
    ai_provider: r.ai_provider as 'anthropic' | 'openai',
    ai_permissions: { ...DEFAULT_AI_PERMISSIONS, ...parseJson<Partial<AiPermissions>>(r.ai_permissions_json, {}) },
    health_priority: parseJson<string[]>(r.health_priority_json, ['manual', 'apple_health', 'health_connect']),
    sync_enabled: !!r.sync_enabled,
    progression: parseProgressionPrefs(r.progression_json),
  };
}

export function ensureSingletons(): void {
  if (!db().get('SELECT id FROM preferences WHERE id = ?', [ME])) {
    // updated_at 0: defaults never win last-writer-wins against a restored backup or a synced copy.
    // New users start on the neutral Graphite theme with its own (steel blue) accent; the
    // column defaults ('dark' / 'lime') are what pre-1.3 rows were created with.
    insert(
      'preferences',
      { id: ME, theme: DEFAULT_THEME, accent: 'theme', dashboard_json: json(DEFAULT_DASHBOARD), notifications_json: json(DEFAULT_NOTIFICATIONS), updated_at: 0 },
      { emit: false },
    );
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
  db().tx(() => {
    update('preferences', ME, row);
    if (before) for (const m of goals) if (row[m] !== before[m]) recordGoalChange(m, row[m] as number | null, before[m]);
  });
}

function mapProfile(r: Record<string, unknown>): Profile {
  return {
    id: String(r.id),
    display_name: (r.display_name as string) ?? null,
    birth_date: (r.birth_date as string) ?? null,
    sex: (r.sex as Sex) ?? null,
    height_cm: (r.height_cm as number) ?? null,
    activity_level: r.activity_level as ActivityLevel,
    occupation: (r.occupation as OccupationType) ?? null,
    avg_steps: (r.avg_steps as number) ?? null,
    experience: r.experience as Experience,
    training_days: parseJson<number[]>(r.training_days_json, []),
    session_minutes: Number(r.session_minutes),
    equipment_access: parseJson<string[]>(r.equipment_access_json, []),
    diet_prefs: parseJson<string[]>(r.diet_prefs_json, []),
    allergies: parseJson<string[]>(r.allergies_json, []),
    sleep_bedtime: (r.sleep_bedtime as string) ?? null,
    sleep_wake: (r.sleep_wake as string) ?? null,
    injuries: (r.injuries as string) ?? null,
    onboarded_at: (r.onboarded_at as number) ?? null,
    secondary_goals: parseJson<FitnessGoal[]>(r.secondary_goals_json, []),
    training_prefs: parseJson<TrainingPrefs>(r.training_prefs_json, {}),
    current_sessions_per_week: r.current_sessions_per_week == null ? null : Number(r.current_sessions_per_week),
    avatar: parseJson<AvatarConfig | null>(r.avatar_json, null),
    current_activity: normalizeCurrentActivity(parseJson<unknown>(r.current_activity_json, null)),
    tdee_method: r.tdee_method === 'forge' || r.tdee_method === 'advanced' || r.tdee_method === 'standard' ? r.tdee_method : null,
    standard_activity: (r.standard_activity as StandardActivity) ?? null,
    training_intensity: (r.training_intensity as TrainingIntensity) ?? null,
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
