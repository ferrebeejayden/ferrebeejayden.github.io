import type { Db } from './driver';
import { isUntouched13Dashboard, isUntouched14Dashboard, legacyPrefsPatch } from './legacy';

/**
 * Ordered, append-only schema migrations. `PRAGMA user_version` stores the applied version.
 * NEVER edit a shipped migration — add a new one.
 *
 * Conventions
 *  - User-owned rows: id TEXT (uuid) + created_at/updated_at (epoch ms) + deleted_at tombstone.
 *  - Canonical units: kg, cm, m, ml, kcal, seconds. Calendar days: 'YYYY-MM-DD' local.
 *  - JSON columns are TEXT and named *_json or are documented arrays.
 *  - History tables snapshot names/nutrients so editing definitions never rewrites the past.
 */

const SYNC = `created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER`;

const V1 = `
CREATE TABLE kv (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- Hard-deleted row ids (e.g. sets removed while editing a past workout) so sync can propagate them.
CREATE TABLE tombstones (
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL,
  deleted_at INTEGER NOT NULL,
  PRIMARY KEY (table_name, row_id)
);

CREATE TABLE sync_state (
  table_name TEXT PRIMARY KEY NOT NULL,
  last_pulled_at INTEGER NOT NULL DEFAULT 0,
  last_pushed_at INTEGER NOT NULL DEFAULT 0
);

-- ───────────────────────── User ─────────────────────────
CREATE TABLE profile (
  id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT,
  birth_date TEXT,
  sex TEXT,
  height_cm REAL,
  activity_level TEXT NOT NULL DEFAULT 'light',
  occupation TEXT,
  avg_steps INTEGER,
  experience TEXT NOT NULL DEFAULT 'beginner',
  training_days_json TEXT NOT NULL DEFAULT '[]',
  session_minutes INTEGER NOT NULL DEFAULT 60,
  equipment_access_json TEXT NOT NULL DEFAULT '[]',
  diet_prefs_json TEXT NOT NULL DEFAULT '[]',
  allergies_json TEXT NOT NULL DEFAULT '[]',
  sleep_bedtime TEXT,
  sleep_wake TEXT,
  injuries TEXT,
  onboarded_at INTEGER,
  ${SYNC}
);

CREATE TABLE preferences (
  id TEXT PRIMARY KEY NOT NULL,
  unit_weight TEXT NOT NULL DEFAULT 'lb',
  unit_distance TEXT NOT NULL DEFAULT 'mi',
  unit_length TEXT NOT NULL DEFAULT 'in',
  unit_fluid TEXT NOT NULL DEFAULT 'oz',
  theme TEXT NOT NULL DEFAULT 'dark',
  accent TEXT NOT NULL DEFAULT 'lime',
  text_scale REAL NOT NULL DEFAULT 1,
  reduce_motion INTEGER NOT NULL DEFAULT 0,
  haptics INTEGER NOT NULL DEFAULT 1,
  sounds INTEGER NOT NULL DEFAULT 1,
  keep_awake INTEGER NOT NULL DEFAULT 1,
  week_start INTEGER NOT NULL DEFAULT 0,
  default_rest_sec INTEGER NOT NULL DEFAULT 120,
  warmup_rest_sec INTEGER NOT NULL DEFAULT 60,
  auto_rest_timer INTEGER NOT NULL DEFAULT 1,
  timer_count_up INTEGER NOT NULL DEFAULT 1,
  rest_strategy TEXT NOT NULL DEFAULT 'smart',
  bar_weight_kg REAL NOT NULL DEFAULT 20.411656,
  plates_json TEXT NOT NULL DEFAULT '[]',
  active_gym_id TEXT,
  step_goal INTEGER NOT NULL DEFAULT 10000,
  water_goal_ml INTEGER NOT NULL DEFAULT 2957,
  sleep_goal_min INTEGER NOT NULL DEFAULT 480,
  dashboard_json TEXT NOT NULL DEFAULT '[]',
  notifications_json TEXT NOT NULL DEFAULT '{}',
  quiet_start TEXT NOT NULL DEFAULT '22:00',
  quiet_end TEXT NOT NULL DEFAULT '07:00',
  ai_enabled INTEGER NOT NULL DEFAULT 0,
  ai_provider TEXT NOT NULL DEFAULT 'anthropic',
  ai_permissions_json TEXT NOT NULL DEFAULT '{}',
  health_priority_json TEXT NOT NULL DEFAULT '["manual","apple_health","health_connect"]',
  sync_enabled INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);

CREATE TABLE goals (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL,
  started_on TEXT NOT NULL,
  start_weight_kg REAL,
  target_weight_kg REAL,
  target_body_fat REAL,
  calorie_strategy TEXT NOT NULL DEFAULT 'maintenance',
  custom_adjust_kcal INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  ${SYNC}
);

-- ───────────────────────── Gyms & equipment ─────────────────────────
CREATE TABLE gyms (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  notes TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);

CREATE TABLE equipment (
  id TEXT PRIMARY KEY NOT NULL,
  gym_id TEXT REFERENCES gyms(id),
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'other',
  brand TEXT,
  model TEXT,
  increment_kg REAL,
  base_weight_kg REAL,
  notes TEXT,
  photo_uri TEXT,
  ${SYNC}
);
CREATE INDEX idx_equipment_gym ON equipment(gym_id);

-- ───────────────────────── Exercises ─────────────────────────
CREATE TABLE exercises (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  primary_json TEXT NOT NULL DEFAULT '[]',
  secondary_json TEXT NOT NULL DEFAULT '[]',
  equipment TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'strength',
  pattern TEXT NOT NULL DEFAULT 'other',
  mechanic TEXT NOT NULL DEFAULT 'compound',
  level TEXT NOT NULL DEFAULT 'intermediate',
  metric TEXT NOT NULL DEFAULT 'weight_reps',
  load_type TEXT NOT NULL DEFAULT 'total',
  unilateral INTEGER NOT NULL DEFAULT 0,
  instructions_json TEXT NOT NULL DEFAULT '[]',
  cues_json TEXT NOT NULL DEFAULT '[]',
  mistakes_json TEXT NOT NULL DEFAULT '[]',
  rep_min INTEGER NOT NULL DEFAULT 8,
  rep_max INTEGER NOT NULL DEFAULT 12,
  rest_sec INTEGER NOT NULL DEFAULT 120,
  alternatives_json TEXT NOT NULL DEFAULT '[]',
  family TEXT,
  search_text TEXT NOT NULL DEFAULT '',
  media_uri TEXT,
  is_builtin INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);
CREATE INDEX idx_exercises_equipment ON exercises(equipment);
CREATE INDEX idx_exercises_family ON exercises(family);

-- Derived index (rebuilt from exercises.primary_json/secondary_json; not synced).
CREATE TABLE exercise_muscles (
  exercise_id TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  muscle TEXT NOT NULL,
  role TEXT NOT NULL,
  PRIMARY KEY (exercise_id, muscle)
);
CREATE INDEX idx_exercise_muscles_muscle ON exercise_muscles(muscle, role);

CREATE TABLE exercise_favorites (
  id TEXT PRIMARY KEY NOT NULL, -- = exercise_id
  ${SYNC}
);

-- Per-exercise user overrides of built-in defaults (rest, rep range, load type, progression).
CREATE TABLE exercise_prefs (
  id TEXT PRIMARY KEY NOT NULL, -- = exercise_id
  rest_sec INTEGER,
  warmup_rest_sec INTEGER,
  rep_min INTEGER,
  rep_max INTEGER,
  load_type TEXT,
  progression TEXT,
  increment_kg REAL,
  target_rir REAL,
  notes TEXT,
  ${SYNC}
);

-- Most recent machine setup per exercise per gym (history lives on exercise_logs.settings_json).
CREATE TABLE equipment_settings (
  id TEXT PRIMARY KEY NOT NULL,
  exercise_id TEXT NOT NULL,
  gym_id TEXT,
  equipment_id TEXT,
  values_json TEXT NOT NULL DEFAULT '{}',
  notes TEXT,
  photo_uri TEXT,
  last_used_at INTEGER,
  ${SYNC}
);
CREATE UNIQUE INDEX idx_equipment_settings_unique ON equipment_settings(exercise_id, IFNULL(gym_id, ''));

-- ───────────────────────── Templates & programs ─────────────────────────
CREATE TABLE template_folders (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);

CREATE TABLE workout_templates (
  id TEXT PRIMARY KEY NOT NULL,
  folder_id TEXT,
  name TEXT NOT NULL,
  notes TEXT,
  warmup_notes TEXT,
  color TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  last_used_at INTEGER,
  archived INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);

CREATE TABLE template_exercises (
  id TEXT PRIMARY KEY NOT NULL,
  template_id TEXT NOT NULL REFERENCES workout_templates(id),
  exercise_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  superset_group INTEGER,
  rep_min INTEGER,
  rep_max INTEGER,
  target_rir REAL,
  rest_sec INTEGER,
  load_type TEXT,
  progression TEXT,
  notes TEXT,
  alternatives_json TEXT NOT NULL DEFAULT '[]',
  ${SYNC}
);
CREATE INDEX idx_template_exercises_template ON template_exercises(template_id, position);

CREATE TABLE template_sets (
  id TEXT PRIMARY KEY NOT NULL,
  template_exercise_id TEXT NOT NULL REFERENCES template_exercises(id),
  position INTEGER NOT NULL DEFAULT 0,
  set_type TEXT NOT NULL DEFAULT 'normal',
  target_reps INTEGER,
  target_weight_kg REAL,
  target_rir REAL,
  target_duration_sec INTEGER,
  target_distance_m REAL,
  ${SYNC}
);
CREATE INDEX idx_template_sets_te ON template_sets(template_exercise_id, position);

CREATE TABLE programs (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  goal TEXT,
  length_weeks INTEGER NOT NULL DEFAULT 8,
  cycle_days INTEGER NOT NULL DEFAULT 7,
  start_date TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  notes TEXT,
  ${SYNC}
);

CREATE TABLE program_blocks (
  id TEXT PRIMARY KEY NOT NULL,
  program_id TEXT NOT NULL REFERENCES programs(id),
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'accumulation',
  start_week INTEGER NOT NULL,
  end_week INTEGER NOT NULL,
  volume_targets_json TEXT NOT NULL DEFAULT '{}',
  intensity_note TEXT,
  ${SYNC}
);

-- day_index within the repeating cycle; week NULL = applies every week, else override for that week.
CREATE TABLE program_days (
  id TEXT PRIMARY KEY NOT NULL,
  program_id TEXT NOT NULL REFERENCES programs(id),
  day_index INTEGER NOT NULL,
  week INTEGER,
  kind TEXT NOT NULL DEFAULT 'workout',
  template_id TEXT,
  label TEXT,
  notes TEXT,
  ${SYNC}
);
CREATE INDEX idx_program_days_program ON program_days(program_id, day_index);

CREATE TABLE scheduled_workouts (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'workout',
  title TEXT,
  template_id TEXT,
  program_id TEXT,
  program_day_id TEXT,
  program_week INTEGER,
  is_deload INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'planned',
  session_id TEXT,
  notes TEXT,
  ${SYNC}
);
CREATE INDEX idx_scheduled_date ON scheduled_workouts(date);
CREATE INDEX idx_scheduled_program ON scheduled_workouts(program_id, date);

-- ───────────────────────── Workout history ─────────────────────────
CREATE TABLE workout_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  template_id TEXT,
  scheduled_id TEXT,
  program_id TEXT,
  gym_id TEXT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  duration_sec INTEGER,
  date TEXT NOT NULL,
  notes TEXT,
  rating INTEGER,
  bodyweight_kg REAL,
  source TEXT NOT NULL DEFAULT 'app',
  ${SYNC}
);
CREATE INDEX idx_sessions_started ON workout_sessions(started_at);
CREATE INDEX idx_sessions_date ON workout_sessions(date);

CREATE TABLE exercise_logs (
  id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT NOT NULL REFERENCES workout_sessions(id),
  exercise_id TEXT NOT NULL,
  exercise_name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  superset_group INTEGER,
  load_type TEXT NOT NULL DEFAULT 'total',
  metric TEXT NOT NULL DEFAULT 'weight_reps',
  gym_id TEXT,
  equipment_id TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  rest_sec INTEGER,
  rep_min INTEGER,
  rep_max INTEGER,
  target_rir REAL,
  notes TEXT,
  performed_at INTEGER NOT NULL,
  ${SYNC}
);
CREATE INDEX idx_exercise_logs_session ON exercise_logs(session_id, position);
CREATE INDEX idx_exercise_logs_exercise ON exercise_logs(exercise_id, performed_at);

CREATE TABLE sets (
  id TEXT PRIMARY KEY NOT NULL,
  exercise_log_id TEXT NOT NULL REFERENCES exercise_logs(id),
  session_id TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  set_type TEXT NOT NULL DEFAULT 'normal',
  weight_kg REAL,
  reps INTEGER,
  rpe REAL,
  rir REAL,
  duration_sec INTEGER,
  distance_m REAL,
  resistance REAL,
  tempo TEXT,
  rom TEXT,
  side TEXT NOT NULL DEFAULT 'both',
  completed INTEGER NOT NULL DEFAULT 1,
  completed_at INTEGER,
  rest_sec INTEGER,
  target_reps INTEGER,
  target_weight_kg REAL,
  notes TEXT,
  performed_at INTEGER NOT NULL,
  ${SYNC}
);
CREATE INDEX idx_sets_log ON sets(exercise_log_id, position);
CREATE INDEX idx_sets_exercise ON sets(exercise_id, performed_at);
CREATE INDEX idx_sets_session ON sets(session_id);

CREATE TABLE personal_records (
  id TEXT PRIMARY KEY NOT NULL,
  exercise_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  set_id TEXT,
  kind TEXT NOT NULL,
  value REAL NOT NULL,
  weight_kg REAL,
  reps INTEGER,
  load_type TEXT,
  achieved_at INTEGER NOT NULL,
  ${SYNC}
);
CREATE INDEX idx_prs_exercise ON personal_records(exercise_id, kind, achieved_at);
CREATE INDEX idx_prs_session ON personal_records(session_id);

-- ───────────────────────── Nutrition ─────────────────────────
-- Custom, scanned, API-fetched and recipe foods + reference foods the user has used (cached).
CREATE TABLE foods (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  brand TEXT,
  barcode TEXT,
  source TEXT NOT NULL DEFAULT 'custom',
  source_ref TEXT,
  category TEXT,
  state TEXT,
  servings_json TEXT NOT NULL DEFAULT '[]',
  kcal REAL NOT NULL DEFAULT 0,
  protein REAL NOT NULL DEFAULT 0,
  carbs REAL NOT NULL DEFAULT 0,
  fat REAL NOT NULL DEFAULT 0,
  fiber REAL NOT NULL DEFAULT 0,
  sugar REAL NOT NULL DEFAULT 0,
  sodium REAL NOT NULL DEFAULT 0,
  sat_fat REAL NOT NULL DEFAULT 0,
  micros_json TEXT NOT NULL DEFAULT '{}',
  recipe_id TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  use_count INTEGER NOT NULL DEFAULT 0,
  last_used_at INTEGER,
  ${SYNC}
);
CREATE INDEX idx_foods_barcode ON foods(barcode);
CREATE INDEX idx_foods_recent ON foods(last_used_at);

CREATE TABLE meal_slots (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);

CREATE TABLE food_entries (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL,
  meal TEXT NOT NULL,
  food_id TEXT,
  name TEXT NOT NULL,
  brand TEXT,
  quantity REAL NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'g',
  grams REAL,
  kcal REAL NOT NULL DEFAULT 0,
  protein REAL NOT NULL DEFAULT 0,
  carbs REAL NOT NULL DEFAULT 0,
  fat REAL NOT NULL DEFAULT 0,
  fiber REAL NOT NULL DEFAULT 0,
  sugar REAL NOT NULL DEFAULT 0,
  sodium REAL NOT NULL DEFAULT 0,
  sat_fat REAL NOT NULL DEFAULT 0,
  micros_json TEXT NOT NULL DEFAULT '{}',
  source TEXT NOT NULL DEFAULT 'search',
  is_estimate INTEGER NOT NULL DEFAULT 0,
  logged_at INTEGER NOT NULL,
  notes TEXT,
  ${SYNC}
);
CREATE INDEX idx_food_entries_date ON food_entries(date, meal);

CREATE TABLE saved_meals (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  notes TEXT,
  ${SYNC}
);

CREATE TABLE saved_meal_items (
  id TEXT PRIMARY KEY NOT NULL,
  saved_meal_id TEXT NOT NULL REFERENCES saved_meals(id),
  food_id TEXT NOT NULL,
  name TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'g',
  grams REAL NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);

CREATE TABLE recipes (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  servings REAL NOT NULL DEFAULT 1,
  cooked_weight_g REAL,
  prep_min INTEGER,
  cook_min INTEGER,
  instructions TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  total_cost REAL,
  food_id TEXT,
  notes TEXT,
  ${SYNC}
);

CREATE TABLE recipe_ingredients (
  id TEXT PRIMARY KEY NOT NULL,
  recipe_id TEXT NOT NULL REFERENCES recipes(id),
  food_id TEXT NOT NULL,
  name TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'g',
  grams REAL NOT NULL,
  cost REAL,
  position INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);

CREATE TABLE meal_plans (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  start_date TEXT,
  days INTEGER NOT NULL DEFAULT 7,
  is_template INTEGER NOT NULL DEFAULT 0,
  budget REAL,
  notes TEXT,
  ${SYNC}
);

CREATE TABLE meal_plan_items (
  id TEXT PRIMARY KEY NOT NULL,
  plan_id TEXT NOT NULL REFERENCES meal_plans(id),
  day_index INTEGER NOT NULL,
  meal TEXT NOT NULL,
  food_id TEXT,
  recipe_id TEXT,
  name TEXT NOT NULL,
  servings REAL NOT NULL DEFAULT 1,
  grams REAL,
  prep_day_index INTEGER,
  notes TEXT,
  ${SYNC}
);
CREATE INDEX idx_meal_plan_items_plan ON meal_plan_items(plan_id, day_index);

CREATE TABLE grocery_items (
  id TEXT PRIMARY KEY NOT NULL,
  plan_id TEXT,
  name TEXT NOT NULL,
  quantity REAL,
  unit TEXT,
  category TEXT,
  checked INTEGER NOT NULL DEFAULT 0,
  est_cost REAL,
  food_id TEXT,
  ${SYNC}
);

CREATE TABLE nutrition_targets (
  id TEXT PRIMARY KEY NOT NULL,
  effective_from TEXT NOT NULL,
  day_type TEXT NOT NULL DEFAULT 'all',
  kcal INTEGER NOT NULL,
  protein INTEGER NOT NULL,
  carbs INTEGER NOT NULL,
  fat INTEGER NOT NULL,
  fiber INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'calculated',
  tdee_estimate INTEGER,
  notes TEXT,
  ${SYNC}
);
CREATE INDEX idx_targets_from ON nutrition_targets(effective_from, day_type);

CREATE TABLE nutrition_checkins (
  id TEXT PRIMARY KEY NOT NULL,
  week_start TEXT NOT NULL,
  week_end TEXT NOT NULL,
  avg_intake REAL,
  logged_days INTEGER NOT NULL DEFAULT 0,
  trend_start_kg REAL,
  trend_end_kg REAL,
  est_tdee REAL,
  confidence REAL,
  previous_kcal INTEGER,
  recommended_kcal INTEGER,
  applied INTEGER NOT NULL DEFAULT 0,
  explanation TEXT,
  ${SYNC}
);

-- ───────────────────────── Body & health ─────────────────────────
CREATE TABLE body_measurements (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL,
  measured_at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  value REAL NOT NULL,
  side TEXT NOT NULL DEFAULT 'both',
  method TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  source_id TEXT,
  notes TEXT,
  ${SYNC}
);
CREATE INDEX idx_measurements_kind_date ON body_measurements(kind, date);
CREATE INDEX idx_measurements_source ON body_measurements(source, source_id);

CREATE TABLE progress_photos (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL,
  uri TEXT NOT NULL,
  pose TEXT NOT NULL DEFAULT 'front',
  weight_kg REAL,
  notes TEXT,
  ${SYNC}
);
CREATE INDEX idx_photos_date ON progress_photos(date);

CREATE TABLE sleep_records (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL,
  bed_at INTEGER,
  wake_at INTEGER,
  duration_min INTEGER NOT NULL,
  quality INTEGER,
  awakenings INTEGER,
  deep_min INTEGER,
  rem_min INTEGER,
  light_min INTEGER,
  awake_min INTEGER,
  source TEXT NOT NULL DEFAULT 'manual',
  source_id TEXT,
  notes TEXT,
  ${SYNC}
);
CREATE INDEX idx_sleep_date ON sleep_records(date);

CREATE TABLE hydration_logs (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL,
  logged_at INTEGER NOT NULL,
  amount_ml REAL NOT NULL,
  beverage TEXT NOT NULL DEFAULT 'water',
  sodium_mg REAL,
  potassium_mg REAL,
  magnesium_mg REAL,
  ${SYNC}
);
CREATE INDEX idx_hydration_date ON hydration_logs(date);

-- One row per (date, source); the effective daily value is chosen by source priority.
CREATE TABLE activity_days (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL,
  source TEXT NOT NULL,
  steps INTEGER,
  distance_m REAL,
  active_kcal REAL,
  resting_hr REAL,
  hrv_ms REAL,
  flights INTEGER,
  ${SYNC}
);
CREATE UNIQUE INDEX idx_activity_date_source ON activity_days(date, source);

CREATE TABLE cardio_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  activity TEXT NOT NULL,
  date TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  duration_sec INTEGER NOT NULL,
  distance_m REAL,
  incline_pct REAL,
  resistance REAL,
  avg_speed_kmh REAL,
  avg_hr REAL,
  max_hr REAL,
  zones_json TEXT NOT NULL DEFAULT '[]',
  kcal REAL,
  kcal_estimated INTEGER NOT NULL DEFAULT 1,
  rpe REAL,
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  source_id TEXT,
  session_id TEXT,
  ${SYNC}
);
CREATE INDEX idx_cardio_date ON cardio_sessions(date);
CREATE INDEX idx_cardio_source ON cardio_sessions(source, source_id);

CREATE TABLE recovery_checkins (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL,
  sleep_quality INTEGER,
  soreness INTEGER,
  stress INTEGER,
  energy INTEGER,
  motivation INTEGER,
  sore_muscles_json TEXT NOT NULL DEFAULT '[]',
  score INTEGER,
  recommendation TEXT,
  notes TEXT,
  ${SYNC}
);
CREATE UNIQUE INDEX idx_recovery_date ON recovery_checkins(date);

-- ───────────────────────── Habits & supplements ─────────────────────────
CREATE TABLE supplements (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  dose REAL,
  unit TEXT,
  days_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
  times_json TEXT NOT NULL DEFAULT '[]',
  reminders INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);

CREATE TABLE supplement_logs (
  id TEXT PRIMARY KEY NOT NULL,
  supplement_id TEXT NOT NULL,
  date TEXT NOT NULL,
  taken_at INTEGER NOT NULL,
  dose REAL,
  ${SYNC}
);
CREATE INDEX idx_supplement_logs ON supplement_logs(supplement_id, date);

CREATE TABLE habits (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  icon TEXT,
  target INTEGER NOT NULL DEFAULT 1,
  unit TEXT,
  days_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
  reminder_time TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);

CREATE TABLE habit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  habit_id TEXT NOT NULL,
  date TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 1,
  ${SYNC}
);
CREATE UNIQUE INDEX idx_habit_logs ON habit_logs(habit_id, date);

-- ───────────────────────── AI ─────────────────────────
CREATE TABLE ai_conversations (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT,
  ${SYNC}
);

CREATE TABLE ai_messages (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  actions_json TEXT NOT NULL DEFAULT '[]',
  ${SYNC}
);
CREATE INDEX idx_ai_messages_conv ON ai_messages(conversation_id, created_at);
`;

export interface Migration {
  version: number;
  name: string;
  up: (db: Db) => void;
}

/**
 * v7 (health): every hydration entry records where it came from (manual, assistant, file…), like
 * the other health tables, and sleep records can be marked as naps so they don't count as a
 * night. Weigh-ins the assistant logged before this version were stored as "manual" with a
 * fixed note; they are relabelled so their source shows correctly. Additive only.
 */
const V7_HEALTH = `
ALTER TABLE hydration_logs ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE hydration_logs ADD COLUMN source_id TEXT;
CREATE INDEX IF NOT EXISTS idx_hydration_source ON hydration_logs(source, source_id);
ALTER TABLE sleep_records ADD COLUMN is_nap INTEGER NOT NULL DEFAULT 0;
UPDATE body_measurements SET source = 'assistant' WHERE source = 'manual' AND notes = 'Logged via assistant';
`;

/**
 * v8 (Forge 1.2): themes and personal accent colours; several goals with one primary goal,
 * training preferences and current vs planned activity; target date, preferred rate and a
 * maintenance override on the goal; favourite, defaults, origin (premade library) and A/B
 * variants on saved workouts; RPE, tempo, unilateral, movement slot and gym equipment per
 * exercise; per-set rep ranges and RPE; fixed-weekday or rotating training plans. Additive
 * only: every column is new and nullable or has a default, so data saved by 1.1 is untouched
 * and 1.1 keeps working if it is ever put back (docs/12-RELEASES-AND-ROLLBACK.md).
 */
const V8_PERSONALIZATION: [table: string, column: string, type: string][] = [
  ['preferences', 'custom_accent', 'TEXT'],
  ['profile', 'secondary_goals_json', "TEXT NOT NULL DEFAULT '[]'"],
  ['profile', 'training_prefs_json', "TEXT NOT NULL DEFAULT '{}'"],
  ['profile', 'current_sessions_per_week', 'REAL'],
  ['goals', 'target_date', 'TEXT'],
  ['goals', 'rate_pct_per_week', 'REAL'],
  ['goals', 'maintenance_override_kcal', 'INTEGER'],
  ['workout_templates', 'favorite', 'INTEGER NOT NULL DEFAULT 0'],
  ['workout_templates', 'defaults_json', "TEXT NOT NULL DEFAULT '{}'"],
  ['workout_templates', 'source_id', 'TEXT'],
  ['workout_templates', 'variant_group', 'TEXT'],
  ['workout_templates', 'variant_label', 'TEXT'],
  ['template_exercises', 'target_rpe', 'REAL'],
  ['template_exercises', 'tempo', 'TEXT'],
  ['template_exercises', 'unilateral', 'INTEGER'],
  ['template_exercises', 'slot', 'TEXT'],
  ['template_exercises', 'equipment_id', 'TEXT'],
  ['template_sets', 'rep_min', 'INTEGER'],
  ['template_sets', 'rep_max', 'INTEGER'],
  ['template_sets', 'target_rpe', 'REAL'],
  ['programs', 'schedule_mode', "TEXT NOT NULL DEFAULT 'calendar'"],
  ['programs', 'source_id', 'TEXT'],
  ['programs', 'meta_json', "TEXT NOT NULL DEFAULT '{}'"],
];

/**
 * 1.3 (Phase 9.1): appearance (shape, feel and custom colours), avatar, and how maintenance is
 * estimated (standard multiplier or the detailed breakdown, the multiplier chosen by hand, and
 * training intensity). Additive: all columns are new and nullable, so 1.2 ignores them.
 */
const V9_COLUMNS: [table: string, column: string, type: string][] = [
  ['preferences', 'appearance_json', 'TEXT'],
  ['profile', 'avatar_json', 'TEXT'],
  ['profile', 'tdee_method', 'TEXT'],
  ['profile', 'standard_activity', 'TEXT'],
  ['profile', 'training_intensity', 'TEXT'],
];

/**
 * The 1.3 default Home (frozen here: later versions change DEFAULT_DASHBOARD, not this): steps,
 * sleep, water and weight, everything else available but hidden.
 */
const V9_DEFAULT_HOME = JSON.stringify(
  [
    ['steps', true, 'compact'],
    ['sleep', true, 'compact'],
    ['water', true, 'compact'],
    ['body_weight', true, 'compact'],
    ['today_workout', false, 'full'],
    ['nutrition', false, 'full'],
    ['quick_stats', false, 'full'],
    ['readiness', false, 'compact'],
    ['consistency', false, 'compact'],
    ['weight_trend', false, 'full'],
    ['goal_progress', false, 'compact'],
    ['upcoming', false, 'full'],
    ['habits', false, 'full'],
    ['prs', false, 'compact'],
    ['week_summary', false, 'compact'],
    ['coach', false, 'full'],
    ['plan_progress', false, 'full'],
    ['supplements', false, 'full'],
    ['yesterday', false, 'compact'],
    ['insight', false, 'full'],
  ].map(([id, visible, size]) => ({ id, visible, size })),
);

/**
 * 1.4 (Phase 10): progression. Experience, levels, attributes and exercise mastery are worked
 * out from existing data each time (src/core/progression), so they need no tables. What is
 * stored: achievements once earned (kept even if the data behind one is later edited), the
 * progression settings (on/off switches, recovery breaks), and a video link per exercise and per
 * machine. Additive: one new table and three nullable columns; 1.3 ignores all of them.
 */
const V10_ACHIEVEMENTS = `
CREATE TABLE IF NOT EXISTS achievements (
  id TEXT PRIMARY KEY NOT NULL,
  earned_on TEXT NOT NULL,
  earned_at INTEGER NOT NULL,
  detail TEXT,
  seen_at INTEGER,
  pinned_at INTEGER,
  ${SYNC}
);
CREATE INDEX IF NOT EXISTS idx_achievements_earned ON achievements(earned_on);
`;
const V10_COLUMNS: [table: string, column: string, type: string][] = [
  ['preferences', 'progression_json', 'TEXT'],
  ['exercise_prefs', 'video_url', 'TEXT'],
  ['equipment', 'video_url', 'TEXT'],
];

/**
 * Version 11 (training, 1.5): nullable columns only, so 1.4 opens a database that has been
 * through v11 and ignores them. Nothing already saved changes.
 *  - exercise_prefs.hidden: 1 = the user hid this exercise (left out of pickers, suggestions and
 *    generated plans; history, records and ranks are kept and still shown).
 *  - gyms.unavailable_json: equipment kinds (EquipmentType[]) the user marked as not available
 *    at this gym, subtracted from what the gym offers.
 *  - scheduled_workouts.original_date: the date a planned workout was first scheduled for, set
 *    when it is moved, so the calendar can show it as rescheduled and a plan edit keeps the move.
 *  - programs.archived_at: archived plans are hidden from the lists but keep their history.
 *  - preferences.training_json: Training tab settings (the lifts shown under Strength progress).
 */
const V11_COLUMNS: [table: string, column: string, type: string][] = [
  ['exercise_prefs', 'hidden', 'INTEGER'],
  ['gyms', 'unavailable_json', 'TEXT'],
  ['scheduled_workouts', 'original_date', 'TEXT'],
  ['programs', 'archived_at', 'INTEGER'],
  ['preferences', 'training_json', 'TEXT'],
];

/**
 * Version 12 (1.6): six new tables and nullable columns. 1.5 opens a database that has been
 * through v12 and ignores all of it; nothing already saved changes meaning.
 *  - goal_history: the step, sleep and water goals over time, so a past day is judged against
 *    the goal that applied then (changing a goal never rewrites past days). The id is
 *    `goal:<metric>:<date>`, so two changes on one day leave one row. Seeded below with each
 *    current goal from 0000-01-01.
 *  - routine_blocks: reusable warm-up routines, cool-downs and exercise combinations
 *    (items_json: [{ exercise_id?, name, sets?, reps?, duration_sec?, notes? }]).
 *  - bookmarks: favorites and collections of built-in content (premade plans and sessions…),
 *    which has no row of its own to flag. kind + ref_id; collection NULL = favorites.
 *  - nutrition_days: a day's logging state (`complete` | `incomplete` | `fasting`), id = the date.
 *    The adaptive estimate counts complete days only.
 *  - food_prices: prices the user entered (never fetched), per package.
 *  - pantry_items: what the user already has, subtracted from grocery lists.
 * Columns:
 *  - profile.current_activity_json: what the user does now (session types, minutes, whether
 *    their step count includes workouts), kept apart from planned training.
 *  - preferences: nutrition_json (mode, display, bounded auto-adjust; off unless turned on),
 *    water_containers_json, health_visible_json (metrics shown on Health), time_format
 *    ('12h' | '24h' | NULL = device), measurement_kinds_json (custom measurements),
 *    meal_planner_json (planner preferences).
 *  - nutrition_targets.weekday (0–6, NULL = any day), basis_json (how each macro was entered:
 *    g, g/kg, g/lb, % …), extras_json (optional sodium, sugar, saturated fat, micronutrients).
 *  - nutrition_checkins.answers_json (hunger, energy … answers), details_json (interval,
 *    completeness and the steps behind the estimate).
 *  - recipes.category, recipes.favorite, recipes.photo_uri; saved_meals.favorite.
 *  - meal_plans.prefs_json; grocery_items.package_json, grocery_items.pantry_qty.
 *  - scheduled_workouts.gym_id and program_days.gym_id: where that workout happens (its
 *    equipment), NULL = the active gym.
 *  - workout_templates.warmup_block_id: a routine_blocks warm-up run before the workout.
 */
const V12_TABLES = `
CREATE TABLE IF NOT EXISTS goal_history (
  id TEXT PRIMARY KEY NOT NULL,
  metric TEXT NOT NULL,
  value REAL,
  effective_from TEXT NOT NULL,
  ${SYNC}
);
CREATE INDEX IF NOT EXISTS idx_goal_history_metric ON goal_history(metric, effective_from);
CREATE TABLE IF NOT EXISTS routine_blocks (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'warmup',
  items_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  last_used_at INTEGER,
  ${SYNC}
);
CREATE TABLE IF NOT EXISTS bookmarks (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  collection TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  ${SYNC}
);
CREATE INDEX IF NOT EXISTS idx_bookmarks_kind ON bookmarks(kind, ref_id);
CREATE TABLE IF NOT EXISTS nutrition_days (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL,
  notes TEXT,
  ${SYNC}
);
CREATE INDEX IF NOT EXISTS idx_nutrition_days_date ON nutrition_days(date);
CREATE TABLE IF NOT EXISTS food_prices (
  id TEXT PRIMARY KEY NOT NULL,
  food_id TEXT,
  name TEXT NOT NULL,
  price REAL NOT NULL,
  package_qty REAL,
  package_unit TEXT,
  store TEXT,
  currency TEXT,
  recorded_on TEXT NOT NULL,
  ${SYNC}
);
CREATE INDEX IF NOT EXISTS idx_food_prices_food ON food_prices(food_id, recorded_on);
CREATE TABLE IF NOT EXISTS pantry_items (
  id TEXT PRIMARY KEY NOT NULL,
  food_id TEXT,
  name TEXT NOT NULL,
  quantity REAL,
  unit TEXT,
  notes TEXT,
  ${SYNC}
);
`;
const V12_COLUMNS: [table: string, column: string, type: string][] = [
  ['profile', 'current_activity_json', 'TEXT'],
  ['preferences', 'nutrition_json', 'TEXT'],
  ['preferences', 'water_containers_json', 'TEXT'],
  ['preferences', 'health_visible_json', 'TEXT'],
  ['preferences', 'time_format', 'TEXT'],
  ['preferences', 'measurement_kinds_json', 'TEXT'],
  ['preferences', 'meal_planner_json', 'TEXT'],
  ['nutrition_targets', 'weekday', 'INTEGER'],
  ['nutrition_targets', 'basis_json', 'TEXT'],
  ['nutrition_targets', 'extras_json', 'TEXT'],
  ['nutrition_checkins', 'answers_json', 'TEXT'],
  ['nutrition_checkins', 'details_json', 'TEXT'],
  ['recipes', 'category', 'TEXT'],
  ['recipes', 'favorite', 'INTEGER'],
  ['recipes', 'photo_uri', 'TEXT'],
  ['saved_meals', 'favorite', 'INTEGER'],
  ['meal_plans', 'prefs_json', 'TEXT'],
  ['grocery_items', 'package_json', 'TEXT'],
  ['grocery_items', 'pantry_qty', 'REAL'],
  ['scheduled_workouts', 'gym_id', 'TEXT'],
  ['program_days', 'gym_id', 'TEXT'],
  ['workout_templates', 'warmup_block_id', 'TEXT'],
];
/** Goals tracked in goal_history (the preferences column of the same name holds the current one). */
export const GOAL_METRICS = ['step_goal', 'sleep_goal_min', 'water_goal_ml'] as const;
export type GoalMetric = (typeof GOAL_METRICS)[number];
/** effective_from of the goal that applied before any history was kept. */
export const GOAL_HISTORY_START = '0000-01-01';

/**
 * The 1.4 default Home (frozen here; later versions change DEFAULT_DASHBOARD, not this): the
 * personal status window, then steps, sleep, water and weight. Everything else is hidden.
 */
export const V10_DEFAULT_HOME = JSON.stringify(
  [
    ['status', true, 'full'],
    ['steps', true, 'compact'],
    ['sleep', true, 'compact'],
    ['water', true, 'compact'],
    ['body_weight', true, 'compact'],
    ['today_workout', false, 'full'],
    ['nutrition', false, 'full'],
    ['quick_stats', false, 'full'],
    ['readiness', false, 'compact'],
    ['consistency', false, 'compact'],
    ['weight_trend', false, 'full'],
    ['goal_progress', false, 'compact'],
    ['upcoming', false, 'full'],
    ['habits', false, 'full'],
    ['prs', false, 'compact'],
    ['week_summary', false, 'compact'],
    ['coach', false, 'full'],
    ['plan_progress', false, 'full'],
    ['supplements', false, 'full'],
    ['yesterday', false, 'compact'],
    ['insight', false, 'full'],
    ['cardio', false, 'compact'],
    ['friends', false, 'full'],
  ].map(([id, visible, size]) => ({ id, visible, size })),
);

/**
 * The 1.6 default Home (frozen here; later versions change DEFAULT_DASHBOARD, not this): the
 * player card, today's workout, daily quests, calories and macros, then weight and the training
 * week. Migration v12 moves untouched 1.4/1.5 Homes to it.
 */
export const V12_DEFAULT_HOME = JSON.stringify(
  [
    ['status', true, 'full'],
    ['today_workout', true, 'full'],
    ['quests', true, 'full'],
    ['nutrition', true, 'full'],
    ['body_weight', true, 'compact'],
    ['consistency', true, 'compact'],
    ['steps', false, 'compact'],
    ['sleep', false, 'compact'],
    ['water', false, 'compact'],
    ['quick_stats', false, 'full'],
    ['readiness', false, 'compact'],
    ['weight_trend', false, 'full'],
    ['goal_progress', false, 'compact'],
    ['upcoming', false, 'full'],
    ['habits', false, 'full'],
    ['prs', false, 'compact'],
    ['week_summary', false, 'compact'],
    ['coach', false, 'full'],
    ['plan_progress', false, 'full'],
    ['supplements', false, 'full'],
    ['yesterday', false, 'compact'],
    ['insight', false, 'full'],
    ['cardio', false, 'compact'],
    ['friends', false, 'full'],
    ['avatar', false, 'compact'],
    ['attr_strength', false, 'compact'],
    ['attr_endurance', false, 'compact'],
    ['attr_consistency', false, 'compact'],
    ['attr_mobility', false, 'compact'],
    ['attr_recovery', false, 'compact'],
    ['exercise_ranks', false, 'full'],
    ['achievements', false, 'full'],
    ['next_milestone', false, 'compact'],
    ['xp_progress', false, 'full'],
    ['muscle_progress', false, 'full'],
    ['challenges', false, 'full'],
  ].map(([id, visible, size]) => ({ id, visible, size })),
);

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial schema',
    up: (db) => db.exec(V1),
  },
  {
    // Workout workstream. Unilateral exercises can record each side separately. `reps` and
    // `weight_kg` keep holding the summary (weaker side) so history, analytics and PRs are unchanged.
    version: 3,
    name: 'sets: left/right reps and weights',
    up: (db) => {
      const have = new Set(db.all<{ name: string }>('PRAGMA table_info(sets)').map((c) => c.name));
      for (const [name, type] of [
        ['left_reps', 'INTEGER'],
        ['right_reps', 'INTEGER'],
        ['left_weight_kg', 'REAL'],
        ['right_weight_kg', 'REAL'],
      ])
        if (!have.has(name)) db.exec(`ALTER TABLE sets ADD COLUMN ${name} ${type}`);
    },
  },
  {
    // Analytics: indexes only (additive). Bodyweight-at-session lookups walk weigh-ins by
    // (kind, date, measured_at) without sorting; previous-session-of-template lookups use
    // (template_id, started_at).
    version: 5,
    name: 'analytics indexes',
    up: (db) =>
      db.exec(`
CREATE INDEX IF NOT EXISTS idx_measurements_kind_date_at ON body_measurements(kind, date, measured_at);
CREATE INDEX IF NOT EXISTS idx_sessions_template ON workout_sessions(template_id, started_at);
`),
  },
  {
    // Nutrition: verified diet/allergen facts per food (Open Food Facts allergen tags,
    // ingredient list and analysis, or tags the user set). JSON, NULL = unknown.
    version: 6,
    name: 'food diet facts',
    up: (db) => db.exec(`ALTER TABLE foods ADD COLUMN diet_json TEXT;`),
  },
  {
    version: 7,
    name: 'health: hydration source, naps',
    up: (db) => db.exec(V7_HEALTH),
  },
  {
    version: 8,
    name: 'personalization: themes, goals, workout builder, training plans',
    up: (db) => {
      for (const [table, column, type] of V8_PERSONALIZATION) {
        const have = new Set(db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name));
        if (!have.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      }
      db.exec(`CREATE INDEX IF NOT EXISTS idx_templates_variant ON workout_templates(variant_group);`);
    },
  },
  {
    // Columns only, plus three changes that keep existing settings looking as they did (see
    // src/db/legacy.ts): Light / True Black / Match device keep their lime accent, Match device
    // keeps Forge Original for dark, and a Home layout nobody customised moves to the simpler
    // 1.3 default. A customised Home, every saved target and all other data are left alone.
    // updated_at is not touched, so a newer copy elsewhere still wins a sync.
    version: 9,
    name: 'appearance, avatar, maintenance method',
    up: (db) => {
      for (const [table, column, type] of V9_COLUMNS) {
        const have = new Set(db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name));
        if (!have.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      }
      const rows = db.all<{ id: string; theme: string; accent: string; appearance_json: string | null; dashboard_json: string | null }>(
        'SELECT id, theme, accent, appearance_json, dashboard_json FROM preferences',
      );
      for (const r of rows) {
        const patch = legacyPrefsPatch(r, V9_DEFAULT_HOME);
        const keys = Object.keys(patch) as (keyof typeof patch)[];
        if (!keys.length) continue;
        db.run(`UPDATE preferences SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => patch[k] as string), r.id]);
      }
    },
  },
  {
    // A new table and columns, plus one change: a Home nobody customised in 1.3 moves to the
    // 1.4 default, which adds the personal status window on top (src/db/legacy.ts). A Home the
    // user arranged keeps its layout (the status window is added hidden). updated_at untouched.
    version: 10,
    name: 'progression: achievements, settings, exercise video links',
    up: (db) => {
      db.exec(V10_ACHIEVEMENTS);
      for (const [table, column, type] of V10_COLUMNS) {
        const have = new Set(db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name));
        if (!have.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      }
      for (const r of db.all<{ id: string; dashboard_json: string | null }>('SELECT id, dashboard_json FROM preferences'))
        if (isUntouched13Dashboard(r.dashboard_json)) db.run('UPDATE preferences SET dashboard_json = ? WHERE id = ?', [V10_DEFAULT_HOME, r.id]);
    },
  },
  {
    // Columns only (see V11_COLUMNS). Existing rows read as before: nothing hidden, no
    // equipment marked unavailable, no moved workouts, no archived plans, default Training tab.
    version: 11,
    name: 'training: hidden exercises, unavailable equipment, rescheduling, archived plans',
    up: (db) => {
      for (const [table, column, type] of V11_COLUMNS) {
        const have = new Set(db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name));
        if (!have.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      }
    },
  },
  {
    // New tables and nullable columns (see V12_TABLES). The only rows written are the
    // goal-history seeds: each current goal, in force since 0000-01-01, with updated_at 0 so a
    // copy from another device always wins a sync. Settings, targets and layouts are untouched.
    version: 12,
    name: 'goal history, routines, bookmarks, nutrition days, prices, pantry',
    up: (db) => {
      db.exec(V12_TABLES);
      for (const [table, column, type] of V12_COLUMNS) {
        const have = new Set(db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name));
        if (!have.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      }
      const prefs = db.get<Record<GoalMetric, number | null>>(`SELECT ${GOAL_METRICS.join(', ')} FROM preferences ORDER BY created_at LIMIT 1`);
      if (prefs)
        for (const metric of GOAL_METRICS)
          if (prefs[metric] != null)
            db.run('INSERT OR IGNORE INTO goal_history (id, metric, value, effective_from, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)', [
              `goal:${metric}:${GOAL_HISTORY_START}`,
              metric,
              prefs[metric],
              GOAL_HISTORY_START,
            ]);
      // Untouched 1.4/1.5 Homes move to the 1.6 default; arranged Homes stay exactly as they are.
      for (const r of db.all<{ id: string; dashboard_json: string | null }>('SELECT id, dashboard_json FROM preferences'))
        if (isUntouched14Dashboard(r.dashboard_json)) db.run('UPDATE preferences SET dashboard_json = ? WHERE id = ?', [V12_DEFAULT_HOME, r.id]);
    },
  },
];

/** Migrations in ascending version order (the array is kept sorted; this guards against merge slips). */
const ORDERED = [...MIGRATIONS].sort((a, b) => a.version - b.version);

export const LATEST_VERSION = ORDERED[ORDERED.length - 1].version;

export function currentVersion(db: Db): number {
  const row = db.get<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

export function migrate(db: Db): { from: number; to: number } {
  const from = currentVersion(db);
  for (const m of ORDERED) {
    if (m.version <= from) continue;
    db.tx(() => {
      m.up(db);
      db.exec(`PRAGMA user_version = ${m.version}`);
    });
  }
  return { from, to: currentVersion(db) };
}

/** Tables that sync to the cloud (user-owned, have sync columns). */
export const SYNCED_TABLES = [
  'profile',
  'preferences',
  'goals',
  'gyms',
  'equipment',
  'exercises',
  'exercise_favorites',
  'exercise_prefs',
  'equipment_settings',
  'template_folders',
  'workout_templates',
  'template_exercises',
  'template_sets',
  'programs',
  'program_blocks',
  'program_days',
  'scheduled_workouts',
  'workout_sessions',
  'exercise_logs',
  'sets',
  'personal_records',
  'foods',
  'meal_slots',
  'food_entries',
  'saved_meals',
  'saved_meal_items',
  'recipes',
  'recipe_ingredients',
  'meal_plans',
  'meal_plan_items',
  'grocery_items',
  'nutrition_targets',
  'nutrition_checkins',
  'body_measurements',
  'progress_photos',
  'sleep_records',
  'hydration_logs',
  'activity_days',
  'cardio_sessions',
  'recovery_checkins',
  'supplements',
  'supplement_logs',
  'habits',
  'habit_logs',
  'ai_conversations',
  'ai_messages',
  'achievements',
  'goal_history',
  'routine_blocks',
  'bookmarks',
  'nutrition_days',
  'food_prices',
  'pantry_items',
] as const;
export type SyncedTable = (typeof SYNCED_TABLES)[number];
