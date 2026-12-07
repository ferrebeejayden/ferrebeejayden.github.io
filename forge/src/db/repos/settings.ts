import type { ActivityLevel, Experience, FitnessGoal, Sex, TrainingPrefs } from '@/core/types';
import type { CalorieStrategy } from '@/core/nutrition/targets';
import type { AccentChoice, ThemePreference } from '@/ui/tokens';

import { emit } from '../bus';
import { db } from '../driver';
import { ALIVE, insert, json, parseJson, update } from '../helpers';

export const ME = 'me';

export interface Profile {
  id: string;
  display_name: string | null;
  birth_date: string | null;
  sex: Sex | null;
  height_cm: number | null;
  activity_level: ActivityLevel;
  occupation: string | null;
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
   * Sessions a week the user trains NOW (null = same as the planned days). Maintenance is
   * estimated from current activity; planned activity is shown as a what-if.
   */
  current_sessions_per_week: number | null;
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
  | 'body_weight';

/** Stored size: "compact" or "full" (shown as Compact / Expanded). */
export type WidgetSize = 'compact' | 'full';

export interface WidgetConfig {
  id: WidgetId;
  visible: boolean;
  size: WidgetSize;
}

/**
 * Home for new users and "Restore defaults". Widgets added in later versions are appended to
 * saved layouts with the visibility and size given here, so most new ones start hidden and an
 * upgraded Home doesn't suddenly fill up.
 */
export const DEFAULT_DASHBOARD: WidgetConfig[] = [
  { id: 'today_workout', visible: true, size: 'full' },
  { id: 'nutrition', visible: true, size: 'full' },
  { id: 'quick_stats', visible: true, size: 'full' },
  { id: 'readiness', visible: true, size: 'compact' },
  { id: 'consistency', visible: true, size: 'compact' },
  { id: 'weight_trend', visible: true, size: 'full' },
  { id: 'goal_progress', visible: true, size: 'compact' },
  { id: 'upcoming', visible: true, size: 'full' },
  { id: 'habits', visible: true, size: 'full' },
  { id: 'prs', visible: true, size: 'compact' },
  { id: 'week_summary', visible: true, size: 'compact' },
  { id: 'coach', visible: true, size: 'full' },
  { id: 'plan_progress', visible: false, size: 'full' },
  { id: 'supplements', visible: false, size: 'full' },
  { id: 'yesterday', visible: false, size: 'compact' },
  { id: 'steps', visible: false, size: 'compact' },
  { id: 'water', visible: false, size: 'compact' },
  { id: 'sleep', visible: false, size: 'compact' },
  { id: 'body_weight', visible: false, size: 'compact' },
  { id: 'insight', visible: false, size: 'full' },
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
};

const isWidgetId = (id: unknown): id is WidgetId => typeof id === 'string' && DEFAULT_DASHBOARD.some((d) => d.id === id);

/**
 * A saved layout brought up to date: unknown ids (from a newer version or a damaged value) and
 * duplicates are dropped, missing or invalid fields take the widget's defaults, and widgets the
 * saved layout doesn't know yet are appended in default order with their default visibility.
 * The user's order, visibility and sizes are kept. Pure; accepts anything JSON can hold.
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
  for (const d of DEFAULT_DASHBOARD) if (!out.some((x) => x.id === d.id)) out.push({ ...d });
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
  reduce_motion: boolean;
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
  };
}

export function ensureSingletons(): void {
  if (!db().get('SELECT id FROM preferences WHERE id = ?', [ME])) {
    // updated_at 0: defaults never win last-writer-wins against a restored backup or a synced copy.
    insert('preferences', { id: ME, dashboard_json: json(DEFAULT_DASHBOARD), notifications_json: json(DEFAULT_NOTIFICATIONS), updated_at: 0 }, { emit: false });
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
      default:
        row[k] = typeof v === 'boolean' ? (v ? 1 : 0) : (v as string | number | null);
    }
  }
  update('preferences', ME, row);
}

function mapProfile(r: Record<string, unknown>): Profile {
  return {
    id: String(r.id),
    display_name: (r.display_name as string) ?? null,
    birth_date: (r.birth_date as string) ?? null,
    sex: (r.sex as Sex) ?? null,
    height_cm: (r.height_cm as number) ?? null,
    activity_level: r.activity_level as ActivityLevel,
    occupation: (r.occupation as string) ?? null,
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
    if (Array.isArray(v) || k === 'training_prefs') row[`${k}_json`] = json(v);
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
