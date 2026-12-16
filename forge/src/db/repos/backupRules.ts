/**
 * Per-table and per-column checks for rows arriving from outside this device: a backup file,
 * a shared file, or another device through sync (AW-1, AW-3, AW-4). Pure apart from reading
 * the column list once.
 *
 * Every value is checked against its column's declared type, then against a rule for its kind of
 * column:
 * - `*_json` (and `achievements.detail`): valid JSON of the expected kind (array or object),
 *   nested at most MAX_JSON_DEPTH deep; `__proto__` / `constructor` / `prototype` keys removed;
 * - calendar days (`date`, `*_on`, `effective_from`…): `YYYY-MM-DD`; times of day `HH:MM`;
 * - epoch-millisecond columns (`*_at`): between 1970 and 2100;
 * - media paths (`*_uri`): local files only; `video_url`: a secure https video link only;
 * - numbers people log: inside the hard plausibility ranges of `core/validation`;
 * - plain text: control characters removed, at most MAX_TEXT_CHARS.
 *
 * A bad value in a column that may be empty (or has a default) is cleared and counted. A bad
 * value in a required column, or an impossible number in the column that *is* the record (a
 * weigh-in's value, a set's weight or reps, a food entry's calories…), rejects the row: it is
 * skipped and counted, never half-written.
 */
import { impossibleReason, isClearlyImpossible, isImpossible, type Measure } from '@/core/validation';
import { safeVideoUrl } from '@/core/videoLinks';

import { db, type Param } from '../driver';
import { hasUnsafeKeys, isPlainObject, jsonDepth, MAX_JSON_DEPTH, withoutUnsafeKeys } from '../jsonShape';

/** Longest plain-text cell kept (notes, names). Forge's editors cap far below this. */
export const MAX_TEXT_CHARS = 100_000;
/** Longest JSON or media cell kept (a profile picture is a data URL on the web). */
export const MAX_BLOB_CHARS = 1_000_000;
/** Latest epoch-ms timestamp accepted (2100-01-01): anything later is a damaged value. */
export const MAX_TIMESTAMP = Date.UTC(2100, 0, 1);

/** Media columns hold paths to files on the device; a remote or script URL never belongs there. */
export const LOCAL_URI = /^(file|content|ph|assets-library|blob|idb):|^data:image\/(png|jpe?g|webp|gif|heic);/i;

type JsonKind = 'array' | 'object';

/**
 * The kind of value each JSON column holds, by column name (the same name means the same kind in
 * every table). Columns not listed only need to be valid JSON: their shape belongs to newer code.
 */
const JSON_KIND: Record<string, JsonKind> = {
  training_days_json: 'array',
  equipment_access_json: 'array',
  diet_prefs_json: 'array',
  allergies_json: 'array',
  secondary_goals_json: 'array',
  training_prefs_json: 'object',
  avatar_json: 'object',
  current_activity_json: 'object',
  plates_json: 'array',
  dashboard_json: 'array',
  notifications_json: 'object',
  ai_permissions_json: 'object',
  health_priority_json: 'array',
  appearance_json: 'object',
  progression_json: 'object',
  training_json: 'object',
  unavailable_json: 'array',
  aliases_json: 'array',
  primary_json: 'array',
  secondary_json: 'array',
  instructions_json: 'array',
  cues_json: 'array',
  mistakes_json: 'array',
  alternatives_json: 'array',
  values_json: 'object',
  defaults_json: 'object',
  meta_json: 'object',
  volume_targets_json: 'object',
  settings_json: 'object',
  servings_json: 'array',
  micros_json: 'object',
  tags_json: 'array',
  zones_json: 'array',
  sore_muscles_json: 'array',
  days_json: 'array',
  times_json: 'array',
  items_json: 'array',
  actions_json: 'array',
  detail: 'object',
};

const CIRCUMFERENCES = new Set(['waist', 'hips', 'chest', 'shoulders', 'neck', 'arm', 'forearm', 'thigh', 'calf', 'glutes']);

type MeasureRule = Measure | ((row: Record<string, unknown>) => Measure | null);

/** Numbers people log, by table and column, checked against the hard ranges. */
const MEASURES: Record<string, Record<string, MeasureRule>> = {
  profile: { height_cm: 'heightCm', avg_steps: 'steps' },
  preferences: { step_goal: 'steps', water_goal_ml: 'waterGoalMl', sleep_goal_min: 'sleepMin', default_rest_sec: 'restSec', warmup_rest_sec: 'restSec' },
  goals: { start_weight_kg: 'bodyWeightKg', target_weight_kg: 'bodyWeightKg', target_body_fat: 'bodyFatPct', maintenance_override_kcal: 'targetKcal' },
  workout_sessions: { duration_sec: 'workoutDurationSec', bodyweight_kg: 'bodyWeightKg' },
  sets: {
    weight_kg: 'setWeightKg',
    left_weight_kg: 'setWeightKg',
    right_weight_kg: 'setWeightKg',
    target_weight_kg: 'setWeightKg',
    reps: 'reps',
    left_reps: 'reps',
    right_reps: 'reps',
    target_reps: 'reps',
    rpe: 'rpe',
    rir: 'rir',
    duration_sec: 'setDurationSec',
    distance_m: 'distanceM',
    rest_sec: 'restSec',
  },
  template_sets: {
    target_reps: 'reps',
    rep_min: 'reps',
    rep_max: 'reps',
    target_weight_kg: 'setWeightKg',
    target_rir: 'rir',
    target_rpe: 'rpe',
    target_duration_sec: 'setDurationSec',
    target_distance_m: 'distanceM',
  },
  template_exercises: { rep_min: 'reps', rep_max: 'reps', target_rir: 'rir', target_rpe: 'rpe', rest_sec: 'restSec' },
  exercise_logs: { rep_min: 'reps', rep_max: 'reps', target_rir: 'rir', rest_sec: 'restSec' },
  exercise_prefs: { rest_sec: 'restSec', warmup_rest_sec: 'restSec', rep_min: 'reps', rep_max: 'reps', target_rir: 'rir' },
  personal_records: { weight_kg: 'setWeightKg', reps: 'reps' },
  food_entries: {
    quantity: 'foodQuantity',
    grams: 'foodGrams',
    kcal: 'foodKcal',
    protein: 'foodNutrientG',
    carbs: 'foodNutrientG',
    fat: 'foodNutrientG',
    fiber: 'foodNutrientG',
    sugar: 'foodNutrientG',
    sat_fat: 'foodNutrientG',
  },
  saved_meal_items: { quantity: 'foodQuantity', grams: 'foodGrams' },
  recipe_ingredients: { quantity: 'foodQuantity', grams: 'foodGrams' },
  nutrition_targets: { kcal: 'targetKcal', protein: 'targetNutrientG', carbs: 'targetNutrientG', fat: 'targetNutrientG', fiber: 'targetNutrientG', tdee_estimate: 'targetKcal' },
  body_measurements: {
    // Custom kinds (their unit is the user's) only need a finite number.
    value: (r) => (r.kind === 'weight' || r.kind === 'lean_mass' ? 'bodyWeightKg' : r.kind === 'body_fat' ? 'bodyFatPct' : CIRCUMFERENCES.has(r.kind as string) ? 'circumferenceCm' : null),
  },
  progress_photos: { weight_kg: 'bodyWeightKg' },
  sleep_records: { duration_min: 'sleepMin', deep_min: 'sleepMin', rem_min: 'sleepMin', light_min: 'sleepMin', awake_min: 'sleepMin' },
  hydration_logs: { amount_ml: 'waterMl' },
  activity_days: { steps: 'steps', distance_m: 'distanceM', active_kcal: 'activityKcal', resting_hr: 'heartRateBpm' },
  cardio_sessions: { duration_sec: 'workoutDurationSec', distance_m: 'distanceM', avg_hr: 'heartRateBpm', max_hr: 'heartRateBpm', kcal: 'activityKcal', rpe: 'rpe' },
};

/**
 * Columns that are the record itself: an impossible value there means the row is damaged, so it
 * is skipped rather than kept with the value cleared.
 */
const KEY_COLUMNS = new Set([
  'body_measurements.value',
  'sets.weight_kg',
  'sets.reps',
  'food_entries.kcal',
  'hydration_logs.amount_ml',
  'sleep_records.duration_min',
  'activity_days.steps',
  'cardio_sessions.duration_sec',
]);

/** Calendar-day columns (text 'YYYY-MM-DD'). */
const DATE_NAME = /^(date|birth_date|start_date|target_date|original_date|effective_from|week_start|week_end|recorded_on|earned_on|started_on)$/;
/** Time-of-day columns (text 'HH:MM'). */
const TIME_COLUMNS = new Set(['preferences.quiet_start', 'preferences.quiet_end', 'profile.sleep_bedtime', 'profile.sleep_wake', 'habits.reminder_time']);

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CLOCK = /^([01]?\d|2[0-3]):[0-5]\d$/;
const NUMERIC = /^\s*-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i;
// Control characters other than tab, newline and carriage return.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export interface ColumnInfo {
  type: 'INTEGER' | 'REAL' | 'TEXT' | 'OTHER';
  notNull: boolean;
  hasDefault: boolean;
}

/** Per open database (tests and the startup check open more than one). */
let columnInfoCache = new WeakMap<object, Map<string, Map<string, ColumnInfo>>>();

/** Declared columns of a table (cached; the schema only changes through migrations). */
export function tableColumns(table: string): Map<string, ColumnInfo> {
  const handle = db();
  let byTable = columnInfoCache.get(handle);
  if (!byTable) columnInfoCache.set(handle, (byTable = new Map()));
  let m = byTable.get(table);
  if (!m) {
    m = new Map();
    for (const c of db().all<{ name: string; type: string; notnull: number; dflt_value: unknown; pk: number }>(`PRAGMA table_info(${table})`)) {
      const t = c.type.toUpperCase();
      m.set(c.name, { type: t === 'INTEGER' || t === 'REAL' || t === 'TEXT' ? t : 'OTHER', notNull: !!c.notnull || !!c.pk, hasDefault: c.dflt_value != null });
    }
    byTable.set(table, m);
  }
  return m;
}

/** Forgets cached column lists (tests that switch databases). */
export function resetColumnCache(): void {
  columnInfoCache = new WeakMap();
}

type Check = { ok: true; value: Param } | { ok: false; reason: string };
const ok = (value: Param): Check => ({ ok: true, value });
const bad = (reason: string): Check => ({ ok: false, reason });

/** The type check every column gets, from its declared type. */
function typed(info: ColumnInfo, v: unknown, column: string): Check {
  if (v === null || v === undefined) return ok(null);
  if (typeof v === 'boolean') return info.type === 'TEXT' ? bad(`${column}: true/false in a text column`) : ok(v ? 1 : 0);
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return bad(`${column}: not a finite number`);
    return info.type === 'TEXT' ? ok(String(v)) : ok(v);
  }
  if (typeof v === 'string') {
    if (info.type === 'INTEGER' || info.type === 'REAL') {
      if (!NUMERIC.test(v)) return bad(`${column}: "${v.slice(0, 20)}" is not a number`);
      const n = Number(v);
      return Number.isFinite(n) ? ok(n) : bad(`${column}: not a finite number`);
    }
    return ok(v);
  }
  return bad(`${column}: ${Array.isArray(v) ? 'a list' : typeof v} can’t be stored`);
}

function measureOf(table: string, column: string, row: Record<string, unknown>): Measure | null {
  const rule = MEASURES[table]?.[column];
  if (!rule) return null;
  return typeof rule === 'function' ? rule(row) : rule;
}

/** The checks specific to a column's kind (after the type check). */
function special(table: string, column: string, v: Param, row: Record<string, unknown>): Check {
  if (v === null) return ok(null);
  if (typeof v === 'string') {
    const isJson = column.endsWith('_json') || (table === 'achievements' && column === 'detail');
    const isMedia = column.endsWith('_uri');
    if (v.length > (isJson || isMedia ? MAX_BLOB_CHARS : MAX_TEXT_CHARS)) return bad(`${column}: too long`);
    if (isJson) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(v);
      } catch {
        return bad(`${column}: not valid JSON`);
      }
      if (jsonDepth(parsed) > MAX_JSON_DEPTH) return bad(`${column}: nested too deeply`);
      const kind = JSON_KIND[column];
      // A null JSON value reads as "not set" everywhere, so it is accepted for any kind.
      if (parsed !== null && kind === 'array' && !Array.isArray(parsed)) return bad(`${column}: expected a list`);
      if (parsed !== null && kind === 'object' && !isPlainObject(parsed)) return bad(`${column}: expected an object`);
      return ok(hasUnsafeKeys(parsed) ? JSON.stringify(withoutUnsafeKeys(parsed)) : v);
    }
    if (isMedia) return LOCAL_URI.test(v) ? ok(v) : bad(`${column}: not a file on this device`);
    if (column === 'video_url') return safeVideoUrl(v) ? ok(v) : bad(`${column}: not a secure web link`);
    if (DATE_NAME.test(column)) return DAY.test(v) ? ok(v) : bad(`${column}: "${v.slice(0, 20)}" is not a date`);
    if (TIME_COLUMNS.has(`${table}.${column}`)) return CLOCK.test(v) ? ok(v) : bad(`${column}: "${v.slice(0, 20)}" is not a time`);
    const clean = v.replace(CONTROL, '');
    return ok(clean);
  }
  if (typeof v === 'number') {
    if (/_at$/.test(column) && (v < 0 || v > MAX_TIMESTAMP)) return bad(`${column}: not a real time`);
    const m = measureOf(table, column, row);
    if (m && isImpossible(m, v)) return bad(`${column}: ${v} is impossible`);
  }
  return ok(v);
}

export type RowCheck =
  | { ok: true; pairs: [string, Param][]; cleared: number; reasons: string[] }
  | { ok: false; reason: string };

/**
 * Checks one incoming row for `table`. Returns the column/value pairs to write (known columns
 * only, `updated_at` excluded: the caller sets it), or why the row must be skipped.
 * `skipColumns` are left out (device consent settings).
 */
export function checkRow(table: string, row: Record<string, unknown>, skipColumns: readonly string[] = []): RowCheck {
  const cols = tableColumns(table);
  const pairs: [string, Param][] = [];
  const reasons: string[] = [];
  let cleared = 0;
  for (const key of Object.keys(row)) {
    const info = cols.get(key);
    if (!info || key === 'updated_at' || skipColumns.includes(key)) continue;
    let check = typed(info, row[key], key);
    if (check.ok) check = special(table, key, check.value, row);
    if (check.ok) {
      pairs.push([key, check.value]);
      continue;
    }
    const keyColumn = KEY_COLUMNS.has(`${table}.${key}`);
    if (key === 'id' || keyColumn || (info.notNull && !info.hasDefault)) return { ok: false, reason: `${table}.${check.reason}` };
    reasons.push(`${table}.${check.reason}`);
    cleared++;
    // Nullable: cleared to empty. Required with a default: left out so the default applies.
    if (!info.notNull) pairs.push([key, null]);
  }
  return { ok: true, pairs, cleared, reasons };
}

/**
 * The repositories' guard (AW-4): a write with a clearly impossible number in a column people log
 * (NaN, infinite, negative, or beyond any human) is refused with a message, instead of being saved
 * and shown as "1e+308 kg" or "NaN reps" everywhere afterwards. Null means "not recorded" and is
 * always allowed. Returns the message, or null when the row is fine.
 */
export function impossibleWrite(table: string, row: Record<string, unknown>): string | null {
  const rules = MEASURES[table];
  if (!rules) return null;
  for (const column of Object.keys(rules)) {
    const v = row[column];
    if (v === null || v === undefined) continue;
    const m = measureOf(table, column, row);
    if (m && isClearlyImpossible(m, v)) return `That number isn’t possible: ${impossibleReason(m, v)}.`;
  }
  return null;
}
