/**
 * Full backups (JSON), spreadsheet exports (CSV), workout-history import from other apps, and
 * "delete all my data". The generic row helpers here are shared with cloud sync.
 */
import { toCsv } from '@/core/data/csv';
import type { ImportedWorkout } from '@/core/data/importers';
import { dayKey } from '@/core/dates';
import type { MuscleId } from '@/core/types';
import { customKindKey, isCustomKindKey } from '@/core/health/prefs';
import { fromKg, type WeightUnit } from '@/core/units';
import { emptyDraft, newSet, type DraftExercise } from '@/core/workout';
import { forgetSeen } from '@/features/progression/seen';
import { currentBuildContext, buildDraftExercise } from '@/features/workout/build';

import { batch, emit } from '../bus';
import { db, type Param } from '../driver';
import { ALIVE, json, kvSet, now } from '../helpers';
import { jsonStrings } from '../jsonShape';
import { isUntouched13Dashboard, isUntouched14Dashboard, legacyPrefsPatch } from '../legacy';
import { LATEST_VERSION, SYNCED_TABLES, V12_DEFAULT_HOME, type SyncedTable } from '../migrations';

import { checkRow, tableColumns } from './backupRules';
import { getHealthPrefs } from './health/prefs';
import { exerciseIndex, invalidateExerciseIndex, saveCustomExercise, searchExercises } from './exercises';
import { saveWorkout } from './sessions';
import { ensureSingletons } from './settings';

export const BACKUP_FORMAT = 'forge-backup';
export const BACKUP_VERSION = 1;

/** Local files (photos) can't be restored on another device, so they are not in backups or sync. */
export const PORTABLE_TABLES = SYNCED_TABLES.filter((t) => t !== 'progress_photos' && t !== 'ai_conversations' && t !== 'ai_messages');
export type PortableTable = (typeof PORTABLE_TABLES)[number];

type Row = Record<string, Param>;

/**
 * A progress photo carried in a full backup when the user chose "Include photos" (never in sync,
 * never in a shared file). `data` is the image as base64; `mime` is image/jpeg, png or webp.
 */
export interface BackupPhoto {
  id: string;
  date: string;
  pose: string;
  weight_kg: number | null;
  notes: string | null;
  created_at: number;
  updated_at: number;
  mime: string;
  data: string;
}

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  schema: number;
  exported_at: number;
  tables: Partial<Record<SyncedTable, Row[]>>;
  tombstones: { table_name: string; row_id: string; deleted_at: number }[];
  /** Only when the user included photos (1.6). Older versions ignore it. */
  photos?: BackupPhoto[];
}

/** Rows owned by the user (built-in library exercises are seeded on every device and excluded). */
const OWNED: Partial<Record<SyncedTable, string>> = { exercises: 'is_builtin = 0' };

export function userRows(table: SyncedTable, opts: { since?: number; includeDeleted?: boolean } = {}): Row[] {
  const where = [OWNED[table] ?? '1=1'];
  const params: Param[] = [];
  if (!opts.includeDeleted) where.push(ALIVE);
  if (opts.since != null) {
    where.push('updated_at > ?');
    params.push(opts.since);
  }
  return db().all<Row>(`SELECT * FROM ${table} WHERE ${where.join(' AND ')} ORDER BY updated_at`, params);
}

// ───────────────────────── Restore categories ─────────────────────────

/** What a selective restore can pick. Every portable table belongs to exactly one. */
export const RESTORE_CATEGORIES = ['training', 'nutrition', 'body', 'settings', 'progression'] as const;
export type RestoreCategory = (typeof RESTORE_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<RestoreCategory, string> = {
  training: 'Training',
  nutrition: 'Nutrition',
  body: 'Health and body',
  settings: 'Profile and settings',
  progression: 'Achievements',
};

const CATEGORY_TABLES: Record<RestoreCategory, readonly string[]> = {
  settings: ['profile', 'preferences', 'goals', 'goal_history'],
  training: [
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
    'routine_blocks',
    'bookmarks',
  ],
  nutrition: [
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
    'nutrition_days',
    'food_prices',
    'pantry_items',
  ],
  body: ['body_measurements', 'sleep_records', 'hydration_logs', 'activity_days', 'cardio_sessions', 'recovery_checkins', 'supplements', 'supplement_logs', 'habits', 'habit_logs'],
  progression: ['achievements'],
};

/** The category a table restores with. A table added later without a category counts as settings. */
export function categoryOf(table: string): RestoreCategory {
  for (const c of RESTORE_CATEGORIES) if (CATEGORY_TABLES[c].includes(table)) return c;
  return 'settings';
}

/** Tables restored for the chosen categories. */
export function tablesFor(categories: readonly RestoreCategory[]): Set<string> {
  return new Set(PORTABLE_TABLES.filter((t) => categories.includes(categoryOf(t))));
}

// ───────────────────────── Applying rows ─────────────────────────

/** Settings that are consent given on this device: never switched on by a backup file or another device. */
const DEVICE_PREFS: readonly string[] = ['ai_enabled', 'ai_provider', 'ai_permissions_json', 'sync_enabled'];
/** Singleton rows are updated, never deleted, by a backup or sync. */
const SINGLETONS: readonly string[] = ['profile', 'preferences'];
/** Accept a little clock difference between devices; anything further ahead is treated as "now". */
const MAX_FUTURE_MS = 5 * 60_000;
const isPortable = (t: string): t is SyncedTable => (PORTABLE_TABLES as readonly string[]).includes(t);
const validId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
const finite = (v: unknown, fallback: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
};
const isRowObject = (r: unknown): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r);

/**
 * Tables with a second unique key besides the id. A row arriving under a new id with the same key
 * is the same record (the same day's activity, the same machine setup): the newer one wins, and
 * the older local row is removed with a tombstone. Without this, SQLite's REPLACE would delete the
 * local row whatever its age.
 */
const UNIQUE_KEYS: Partial<Record<SyncedTable, { where: string; params: (r: Record<string, unknown>) => Param[] }>> = {
  equipment_settings: { where: `exercise_id = ? AND IFNULL(gym_id, '') = ?`, params: (r) => [r.exercise_id as Param, (r.gym_id as Param) ?? ''] },
  activity_days: { where: 'date = ? AND source = ?', params: (r) => [r.date as Param, r.source as Param] },
  recovery_checkins: { where: 'date = ?', params: (r) => [r.date as Param] },
  habit_logs: { where: 'habit_id = ? AND date = ?', params: (r) => [r.habit_id as Param, r.date as Param] },
};

/**
 * Settings from older versions, brought up to date the way their migrations did. An untouched
 * Home from before 1.6 lands where that device's own migrations take it: the 1.6 default
 * (`V12_DEFAULT_HOME`, frozen), never a later default, so restoring or syncing an older copy gives
 * the Home that person had (1.8's new default is for new installs only).
 */
function upgradeLegacyRow(table: string, r: Record<string, unknown>): Record<string, unknown> {
  // Settings from Forge 1.2 or earlier (a backup, or a device not yet updated): the same
  // changes migration v9 makes, so the restored look matches what that device showed.
  if (table === 'preferences' && !('appearance_json' in r)) return { ...r, ...legacyPrefsPatch(r, V12_DEFAULT_HOME) };
  // From 1.3: an untouched 1.3 Home moves on as migrations v10 and v12 move it.
  if (table === 'preferences' && !('progression_json' in r) && isUntouched13Dashboard(r.dashboard_json)) return { ...r, dashboard_json: V12_DEFAULT_HOME };
  // From 1.4 or 1.5 (no 1.6 settings column): an untouched 1.4 Home moves to the 1.6 default, as migration v12 does.
  if (table === 'preferences' && !('nutrition_json' in r) && isUntouched14Dashboard(r.dashboard_json)) return { ...r, dashboard_json: V12_DEFAULT_HOME };
  return r;
}

export interface ApplyOptions {
  /** Only these tables are written (selective restore). Default: every portable table. */
  tables?: ReadonlySet<string>;
  /** Row ids to leave out, per table (duplicates found by content). */
  skip?: ReadonlyMap<string, ReadonlySet<string>>;
  /** Our own snapshot (undo): rows are written as they are, without the checks for outside data. */
  trusted?: boolean;
}

export interface ApplyReport {
  /** Rows written. */
  written: number;
  /** Rows not written, for any reason (the four counts below, and rows of tables not chosen). */
  skipped: number;
  /** Rows this device already has in the same or a newer version. */
  upToDate: number;
  /** Rows refused because a required value was missing, impossible or the wrong type. */
  invalid: number;
  /** Rows left out as duplicates of a record this device already has under another id. */
  duplicates: number;
  /** Values cleared to empty or their default because they were the wrong type or impossible. */
  cleared: number;
  /** Local rows removed by deletions recorded in the file. */
  deleted: number;
  /** The first few reasons for refused rows or cleared values, for the report. */
  reasons: string[];
}

const MAX_REASONS = 20;

/**
 * Last-writer-wins upsert of rows from a backup or the cloud. A row is written only when it is
 * newer than the local copy; unknown columns (from a newer app version) are ignored.
 * Runs with foreign keys off so rows can arrive in any order.
 *
 * Input is untrusted (a file someone sent, or rows another device pushed), so: only portable
 * tables are touched (never progress photos or assistant chats); every value is checked against
 * its column (see backupRules.ts) and rows that can't be stored are skipped one by one instead of
 * failing the whole restore; built-in exercises can't be overwritten or deleted; timestamps from
 * the future are capped at "now" so a bad clock can't win every later conflict; the singleton
 * settings rows are never deleted; media paths must be local; video links must be secure; and
 * device consent settings (assistant, sync) keep this device's values.
 */
export function applyRowsReport(
  byTable: Partial<Record<string, Row[]>>,
  tombstones: { table_name: string; row_id: string; deleted_at: number }[] = [],
  opts: ApplyOptions = {},
): ApplyReport {
  const rep: ApplyReport = { written: 0, skipped: 0, upToDate: 0, invalid: 0, duplicates: 0, cleared: 0, deleted: 0, reasons: [] };
  const note = (reason: string) => rep.reasons.length < MAX_REASONS && rep.reasons.push(reason);
  const touched = new Set<string>();
  const latest = now() + MAX_FUTURE_MS;
  const chosen = (t: string) => !opts.tables || opts.tables.has(t);
  for (const [table, rows] of Object.entries(byTable)) if ((!isPortable(table) || !chosen(table)) && Array.isArray(rows)) rep.skipped += rows.length;
  db().exec('PRAGMA foreign_keys = OFF');
  try {
    db().tx(() => {
      for (const table of PORTABLE_TABLES) {
        const rows = byTable[table];
        if (!Array.isArray(rows) || !rows.length || !chosen(table)) continue;
        const skipIds = opts.skip?.get(table);
        const unique = UNIQUE_KEYS[table];
        for (const raw of rows as unknown[]) {
          if (!isRowObject(raw) || !validId(raw.id) || (table === 'exercises' && raw.is_builtin)) {
            rep.skipped++;
            rep.invalid++;
            note(`${table}: a row without a valid id`);
            continue;
          }
          if (skipIds?.has(raw.id)) {
            rep.skipped++;
            rep.duplicates++;
            continue;
          }
          const r = upgradeLegacyRow(table, raw);
          const updatedAt = Math.min(finite(r.updated_at, 0), latest);
          const local = db().get<Record<string, Param>>(`SELECT * FROM ${table} WHERE id = ?`, [r.id as string]);
          if (local && (Number(local.updated_at) >= updatedAt || (table === 'exercises' && local.is_builtin))) {
            rep.skipped++;
            rep.upToDate++;
            continue;
          }
          const skipColumns = table === 'preferences' ? DEVICE_PREFS : [];
          let pairs: [string, Param][];
          if (opts.trusted) {
            pairs = Object.keys(r)
              .filter((k) => tableColumns(table).has(k) && k !== 'updated_at' && !skipColumns.includes(k))
              .map((k) => [k, r[k] as Param]);
          } else {
            const check = checkRow(table, r, skipColumns);
            if (!check.ok) {
              rep.skipped++;
              rep.invalid++;
              note(check.reason);
              continue;
            }
            pairs = check.pairs;
            rep.cleared += check.cleared;
            for (const reason of check.reasons) note(reason);
          }
          pairs.push(['updated_at', updatedAt]);
          // Consent settings keep this device's values (or the schema defaults, which are off).
          if (table === 'preferences' && local) for (const k of DEVICE_PREFS) pairs.push([k, local[k]]);
          if (unique && !local) {
            const values = Object.fromEntries(pairs);
            const twin = db().get<{ id: string; updated_at: number }>(`SELECT id, updated_at FROM ${table} WHERE id != ? AND ${unique.where}`, [r.id as string, ...unique.params(values)]);
            if (twin && Number(twin.updated_at) >= updatedAt) {
              rep.skipped++;
              rep.upToDate++;
              continue;
            }
            if (twin) {
              db().run(`DELETE FROM ${table} WHERE id = ?`, [twin.id]);
              db().run('INSERT OR REPLACE INTO tombstones (table_name, row_id, deleted_at) VALUES (?, ?, ?)', [table, twin.id, now()]);
            }
          }
          try {
            db().run(
              `INSERT OR REPLACE INTO ${table} (${pairs.map(([k]) => k).join(',')}) VALUES (${pairs.map(() => '?').join(',')})`,
              pairs.map(([, v]) => v),
            );
            touched.add(table);
            rep.written++;
          } catch {
            // The row breaks a constraint (missing required value, failed check): skip just this row.
            rep.skipped++;
            rep.invalid++;
            note(`${table}: a row with a missing required value`);
          }
        }
      }
      for (const t of tombstones) {
        if (!t || typeof t.table_name !== 'string' || !isPortable(t.table_name) || !chosen(t.table_name) || SINGLETONS.includes(t.table_name) || !validId(t.row_id)) continue;
        const deletedAt = Math.min(finite(t.deleted_at, 0), latest);
        const local = db().get<{ updated_at: number; is_builtin?: number }>(`SELECT * FROM ${t.table_name} WHERE id = ?`, [t.row_id]);
        if (local && (local.updated_at > deletedAt || (t.table_name === 'exercises' && local.is_builtin))) continue;
        // Already deleted here (sync re-reads a few rows each time): nothing to do.
        if (!local && (db().get<{ d: number }>('SELECT deleted_at AS d FROM tombstones WHERE table_name = ? AND row_id = ?', [t.table_name, t.row_id])?.d ?? -1) >= deletedAt) continue;
        if (local) rep.deleted++;
        db().run(`DELETE FROM ${t.table_name} WHERE id = ?`, [t.row_id]);
        db().run('INSERT OR REPLACE INTO tombstones (table_name, row_id, deleted_at) VALUES (?, ?, ?)', [t.table_name, t.row_id, deletedAt]);
        touched.add(t.table_name);
      }
    });
  } finally {
    db().exec('PRAGMA foreign_keys = ON');
  }
  if (touched.has('exercises')) rebuildExerciseMuscles();
  if (touched.has('preferences') || touched.has('profile')) ensureSingletons();
  batch(() => emit([...touched]));
  return rep;
}

/** applyRowsReport with the short result sync and older callers use. */
export function applyRows(byTable: Partial<Record<string, Row[]>>, tombstones: { table_name: string; row_id: string; deleted_at: number }[] = []): { written: number; skipped: number } {
  const r = applyRowsReport(byTable, tombstones);
  return { written: r.written, skipped: r.skipped };
}

/** exercise_muscles is a derived index; rebuild it for custom exercises after restoring them. */
function rebuildExerciseMuscles() {
  const rows = db().all<{ id: string; primary_json: string; secondary_json: string }>('SELECT id, primary_json, secondary_json FROM exercises WHERE is_builtin = 0');
  db().tx(() => {
    for (const r of rows) {
      db().run('DELETE FROM exercise_muscles WHERE exercise_id = ?', [r.id]);
      const ins = (list: string, role: string) => {
        for (const m of jsonStrings(list)) db().run('INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle, role) VALUES (?, ?, ?)', [r.id, m, role]);
      };
      ins(r.primary_json, 'primary');
      ins(r.secondary_json, 'secondary');
    }
  });
  invalidateExerciseIndex();
}

// ───────────────────────── JSON backup ─────────────────────────

export function exportBackup(): Backup {
  const tables: Backup['tables'] = {};
  for (const t of PORTABLE_TABLES) {
    const rows = userRows(t, { includeDeleted: true });
    if (rows.length) tables[t] = rows;
  }
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, schema: LATEST_VERSION, exported_at: now(), tables, tombstones: db().all('SELECT table_name, row_id, deleted_at FROM tombstones') };
}

export function backupSummary(b: Backup): { rows: number; workouts: number; foodEntries: number; weighIns: number; photos: number; exportedAt: number } {
  const alive = (r: unknown) => isRowObject(r) && r.deleted_at == null;
  return {
    rows: Object.values(b.tables).reduce((n, r) => n + (r?.length ?? 0), 0),
    workouts: b.tables.workout_sessions?.filter(alive).length ?? 0,
    foodEntries: b.tables.food_entries?.filter(alive).length ?? 0,
    weighIns: b.tables.body_measurements?.filter((r) => alive(r) && r.kind === 'weight').length ?? 0,
    photos: b.photos?.length ?? 0,
    exportedAt: b.exported_at,
  };
}

/** Backups bigger than this are refused before parsing (a phone could run out of memory). */
export const MAX_BACKUP_CHARS = 150_000_000;
const MAX_BACKUP_ROWS = 2_000_000;
/** Photos carried in one backup, and the largest image (base64 characters, ~15 MB of image). */
export const MAX_BACKUP_PHOTOS = 5000;
export const MAX_PHOTO_CHARS = 20_000_000;
const PHOTO_MIME = ['image/jpeg', 'image/png', 'image/webp'];

/** The photos section of a backup, keeping only well-formed entries (contents are checked when restored). */
function parsePhotos(raw: unknown): BackupPhoto[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: BackupPhoto[] = [];
  for (const p of raw.slice(0, MAX_BACKUP_PHOTOS) as unknown[]) {
    if (!isRowObject(p) || !validId(p.id) || typeof p.data !== 'string' || p.data.length > MAX_PHOTO_CHARS || !/^[A-Za-z0-9+/=\s]+$/.test(p.data.slice(0, 1000))) continue;
    if (typeof p.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.date) || !PHOTO_MIME.includes(p.mime as string)) continue;
    out.push({
      id: p.id,
      date: p.date,
      pose: typeof p.pose === 'string' && ['front', 'side', 'back', 'other'].includes(p.pose) ? p.pose : 'front',
      weight_kg: typeof p.weight_kg === 'number' && Number.isFinite(p.weight_kg) && p.weight_kg > 0 && p.weight_kg <= 700 ? p.weight_kg : null,
      notes: typeof p.notes === 'string' ? p.notes.slice(0, 2000) : null,
      created_at: finite(p.created_at, 0),
      updated_at: finite(p.updated_at, 0),
      mime: p.mime as string,
      data: p.data,
    });
  }
  return out;
}

/**
 * Checks a backup file's structure. Tables this version doesn't restore (unknown names, progress
 * photos, assistant chats) are dropped and listed in `ignored`; damaged structure is refused.
 * Row contents are checked one by one when the backup is applied (see applyRows).
 */
export function parseBackup(text: string): (Backup & { ignored: string[] }) | { error: string } {
  if (typeof text !== 'string' || text.length > MAX_BACKUP_CHARS) return { error: 'This file is too large to be a Forge backup.' };
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    return { error: 'This file is not valid JSON.' };
  }
  const x = b as Partial<Backup> | null;
  if (!x || typeof x !== 'object' || x.format !== BACKUP_FORMAT || typeof x.tables !== 'object' || !x.tables || Array.isArray(x.tables)) return { error: 'This is not a Forge backup file.' };
  const version = finite(x.version, 0);
  const schema = finite(x.schema, 0);
  if (version > BACKUP_VERSION || schema > LATEST_VERSION) return { error: 'This backup was made by a newer version of Forge. Update the app first.' };
  const tables: Backup['tables'] = {};
  const ignored: string[] = [];
  let count = 0;
  for (const [name, rows] of Object.entries(x.tables as Record<string, unknown>)) {
    // Tables this version doesn't restore are listed and ignored, whatever they hold.
    if (!isPortable(name)) {
      ignored.push(name.slice(0, 64));
      continue;
    }
    if (!Array.isArray(rows)) return { error: 'This backup file is damaged.' };
    count += rows.length;
    if (count > MAX_BACKUP_ROWS) return { error: 'This backup has more rows than Forge can restore.' };
    tables[name] = rows as Row[];
  }
  const tombstones = (Array.isArray(x.tombstones) ? (x.tombstones as unknown[]) : []).filter((t): t is Backup['tombstones'][number] => {
    const o = t as Record<string, unknown> | null;
    return !!o && typeof o === 'object' && typeof o.table_name === 'string' && isPortable(o.table_name) && validId(o.row_id) && Number.isFinite(o.deleted_at);
  });
  const photos = parsePhotos((x as { photos?: unknown }).photos);
  return { format: BACKUP_FORMAT, version, schema, exported_at: finite(x.exported_at, 0), tables, tombstones, ignored, ...(photos?.length ? { photos } : {}) };
}

/**
 * Items in the backup that this device already has in a newer version: restoring keeps those
 * (see applyRows), so the restore sheet names them instead of skipping them silently. Typically
 * the profile and settings created by setting up a new device before restoring onto it.
 */
export function newerOnDevice(b: Backup, tables?: ReadonlySet<string>): { rows: number; tables: SyncedTable[] } {
  const latest = now() + MAX_FUTURE_MS;
  let rows = 0;
  const out: SyncedTable[] = [];
  for (const table of PORTABLE_TABLES) {
    const list = b.tables[table];
    if (!Array.isArray(list) || !list.length || (tables && !tables.has(table))) continue;
    const local = new Map(
      db()
        .all<{ id: string; updated_at: number }>(`SELECT id, updated_at FROM ${table}`)
        .map((r) => [r.id, Number(r.updated_at)]),
    );
    let n = 0;
    for (const r of list) {
      if (!isRowObject(r) || !validId(r.id) || (table === 'exercises' && r.is_builtin)) continue;
      const mine = local.get(r.id);
      if (mine != null && mine > Math.min(finite(r.updated_at, 0), latest)) n++;
    }
    if (n) {
      rows += n;
      out.push(table);
    }
  }
  return { rows, tables: out };
}

// ───────────────────────── Duplicates by content ─────────────────────────

const minute = (v: unknown) => Math.floor(Number(v) / 60_000);
const second = (v: unknown) => Math.floor(Number(v) / 1000);
const low = (v: unknown) => String(v ?? '').trim().toLowerCase();
const num = (v: unknown) => (v == null || v === '' ? '' : String(Math.round(Number(v) * 100) / 100));

/**
 * What makes two rows the same record when their ids differ: the same workout started in the
 * same second, the same food logged in the same minute, the same weigh-in… Used only for rows
 * whose id this device doesn't have (the same id is handled by last-writer-wins).
 */
const CONTENT_KEYS: Partial<Record<SyncedTable, { columns: string; key: (r: Record<string, unknown>) => string }>> = {
  workout_sessions: { columns: 'started_at, name', key: (r) => `${second(r.started_at)}|${low(r.name)}` },
  food_entries: { columns: 'date, meal, name, quantity, unit, kcal, logged_at', key: (r) => `${r.date}|${low(r.meal)}|${low(r.name)}|${num(r.quantity)}|${low(r.unit)}|${Math.round(Number(r.kcal))}|${minute(r.logged_at)}` },
  body_measurements: { columns: 'kind, side, measured_at, value', key: (r) => `${r.kind}|${r.side ?? 'both'}|${minute(r.measured_at)}|${num(r.value)}` },
  sleep_records: { columns: 'date, bed_at, wake_at, duration_min', key: (r) => `${r.date}|${minute(r.bed_at)}|${minute(r.wake_at)}|${r.duration_min}` },
  hydration_logs: { columns: 'logged_at, amount_ml, beverage', key: (r) => `${minute(r.logged_at)}|${num(r.amount_ml)}|${low(r.beverage)}` },
  cardio_sessions: { columns: 'started_at, activity, duration_sec', key: (r) => `${minute(r.started_at)}|${low(r.activity)}|${r.duration_sec}` },
  supplement_logs: { columns: 'supplement_id, date, taken_at', key: (r) => `${r.supplement_id}|${r.date}|${minute(r.taken_at)}` },
};
/** Children that go with a duplicate workout. */
const SESSION_CHILDREN = ['exercise_logs', 'sets', 'personal_records'] as const;

export interface DuplicateReport {
  /** Row ids to leave out, per table. */
  skip: Map<string, Set<string>>;
  /** Count per table of records (not children) that are duplicates. */
  counts: Partial<Record<SyncedTable, number>>;
  /** A few examples for the preview ("Workout “Push A” on 3 Dec"). */
  examples: string[];
}

/**
 * Finds rows in a backup that this device already has under a different id: they are shown in
 * the preview and left out of the restore, so restoring the same data exported twice, or from a
 * device that re-logged it, doesn't double it.
 */
export function findDuplicates(b: Backup, tables?: ReadonlySet<string>): DuplicateReport {
  const out: DuplicateReport = { skip: new Map(), counts: {}, examples: [] };
  for (const [table, spec] of Object.entries(CONTENT_KEYS) as [SyncedTable, NonNullable<(typeof CONTENT_KEYS)[SyncedTable]>][]) {
    const rows = b.tables[table];
    if (!Array.isArray(rows) || !rows.length || (tables && !tables.has(table))) continue;
    const localIds = new Set(
      db()
        .all<{ id: string }>(`SELECT id FROM ${table}`)
        .map((r) => r.id),
    );
    const localKeys = new Set(db().all<Record<string, unknown>>(`SELECT ${spec.columns} FROM ${table} WHERE ${ALIVE}`).map(spec.key));
    const skip = new Set<string>();
    for (const r of rows as unknown[]) {
      if (!isRowObject(r) || !validId(r.id) || r.deleted_at != null || localIds.has(r.id)) continue;
      if (!localKeys.has(spec.key(r))) continue;
      skip.add(r.id);
      if (out.examples.length < 5) out.examples.push(table === 'workout_sessions' ? `Workout “${String(r.name).slice(0, 40)}” on ${r.date}` : table === 'food_entries' ? `${String(r.name).slice(0, 40)} on ${r.date}` : `${categoryOf(table) === 'body' ? 'Entry' : 'Item'} on ${String(r.date ?? '')}`.trim());
    }
    if (!skip.size) continue;
    out.skip.set(table, skip);
    out.counts[table] = skip.size;
  }
  const sessions = out.skip.get('workout_sessions');
  if (sessions?.size)
    for (const child of SESSION_CHILDREN) {
      const ids = new Set<string>();
      for (const r of (b.tables[child] ?? []) as unknown[]) if (isRowObject(r) && validId(r.id) && sessions.has(r.session_id as string)) ids.add(r.id);
      if (ids.size) out.skip.set(child, ids);
    }
  return out;
}

// ───────────────────────── Preview ─────────────────────────

export type RestoreMode = 'merge' | 'replace';

export interface CategoryPreview {
  category: RestoreCategory;
  /** Rows of this category in the file. */
  inFile: number;
  /** New to this device. */
  add: number;
  /** Older on this device: the file's version replaces it. */
  update: number;
  /** Same or newer on this device: kept (merge only). */
  keep: number;
  /** Skipped: this device has the same record under another id. */
  duplicates: number;
  /** Refused: damaged or impossible values. */
  invalid: number;
  /** Rows on this device the file deletes (merge), or that replace removes. */
  remove: number;
}

export interface RestorePreview {
  mode: RestoreMode;
  categories: CategoryPreview[];
  newer: { rows: number; tables: SyncedTable[] };
  duplicates: DuplicateReport;
  /** Values that will be cleared (wrong type or impossible). */
  cleared: number;
  /** The first few reasons rows are refused or values cleared. */
  reasons: string[];
  photos: number;
}

/**
 * What a restore would do, computed without writing anything: per category, what is added,
 * replaced, kept, skipped as a duplicate or refused, and (replace) what this device loses.
 */
export function previewRestore(b: Backup, opts: { mode?: RestoreMode; categories?: readonly RestoreCategory[] } = {}): RestorePreview {
  const mode = opts.mode ?? 'merge';
  const tables = mode === 'replace' ? tablesFor(RESTORE_CATEGORIES) : tablesFor(opts.categories ?? RESTORE_CATEGORIES);
  const latest = now() + MAX_FUTURE_MS;
  const dup = mode === 'merge' ? findDuplicates(b, tables) : { skip: new Map<string, Set<string>>(), counts: {}, examples: [] };
  const byCat = new Map<RestoreCategory, CategoryPreview>(RESTORE_CATEGORIES.map((c) => [c, { category: c, inFile: 0, add: 0, update: 0, keep: 0, duplicates: 0, invalid: 0, remove: 0 }]));
  const reasons: string[] = [];
  let cleared = 0;
  for (const table of PORTABLE_TABLES) {
    const cat = byCat.get(categoryOf(table))!;
    const rows = (b.tables[table] ?? []) as unknown[];
    const local = new Map(
      db()
        .all<{ id: string; updated_at: number; is_builtin?: number }>(`SELECT id, updated_at${table === 'exercises' ? ', is_builtin' : ''} FROM ${table}`)
        .map((r) => [r.id, r]),
    );
    if (mode === 'replace') cat.remove += db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${ALIVE}${table === 'exercises' ? ' AND is_builtin = 0' : ''}`)?.n ?? 0;
    if (!tables.has(table)) continue;
    cat.inFile += rows.length;
    const seen = new Set<string>();
    for (const raw of rows) {
      if (!isRowObject(raw) || !validId(raw.id) || (table === 'exercises' && raw.is_builtin)) {
        cat.invalid++;
        continue;
      }
      if (dup.skip.get(table)?.has(raw.id)) {
        cat.duplicates++;
        continue;
      }
      const r = upgradeLegacyRow(table, raw);
      const check = checkRow(table, r, table === 'preferences' ? DEVICE_PREFS : []);
      if (!check.ok) {
        cat.invalid++;
        if (reasons.length < MAX_REASONS) reasons.push(check.reason);
        continue;
      }
      cleared += check.cleared;
      for (const reason of check.reasons) if (reasons.length < MAX_REASONS) reasons.push(reason);
      const mine = mode === 'replace' ? undefined : local.get(raw.id);
      const theirs = Math.min(finite(raw.updated_at, 0), latest);
      if (seen.has(raw.id)) continue; // the same id twice in the file: one record
      seen.add(raw.id);
      if (!mine) cat.add++;
      else if ((table === 'exercises' && mine.is_builtin) || Number(mine.updated_at) >= theirs) cat.keep++;
      else cat.update++;
    }
  }
  if (mode === 'merge')
    for (const t of b.tombstones) {
      if (!tables.has(t.table_name) || SINGLETONS.includes(t.table_name)) continue;
      const local = db().get<{ updated_at: number; deleted_at: number | null }>(`SELECT updated_at, deleted_at FROM ${t.table_name} WHERE id = ?`, [t.row_id]);
      if (local && local.deleted_at == null && Number(local.updated_at) <= Math.min(finite(t.deleted_at, 0), latest)) byCat.get(categoryOf(t.table_name))!.remove++;
    }
  return {
    mode,
    categories: [...byCat.values()],
    newer: mode === 'replace' ? { rows: 0, tables: [] } : newerOnDevice(b, tables),
    duplicates: dup,
    cleared,
    reasons,
    photos: b.photos?.length ?? 0,
  };
}

// ───────────────────────── Restore ─────────────────────────

export interface RestoreOptions {
  /** Merge (default): newest version of each item wins. Replace: this device's data is replaced by the file's. */
  mode?: RestoreMode;
  /** Merge only: the categories to restore (default: all). */
  categories?: readonly RestoreCategory[];
}

/**
 * Removes every portable row on this device (photos, assistant chats and app state stay). Returns
 * a function that puts this device's consent settings (assistant, sync) back afterwards: a
 * replaced or undone restore never switches them on or off.
 */
function clearPortableData(): () => void {
  const consent = db().get<Record<string, Param>>(`SELECT ${DEVICE_PREFS.join(', ')} FROM preferences WHERE id = 'me'`);
  db().exec('PRAGMA foreign_keys = OFF');
  try {
    db().tx(() => {
      for (const t of [...PORTABLE_TABLES].reverse()) db().run(t === 'exercises' ? 'DELETE FROM exercises WHERE is_builtin = 0' : `DELETE FROM ${t}`);
      db().run('DELETE FROM exercise_muscles WHERE exercise_id NOT IN (SELECT id FROM exercises)');
      db().run(`DELETE FROM tombstones WHERE table_name IN (${PORTABLE_TABLES.map(() => '?').join(',')})`, [...PORTABLE_TABLES]);
    });
  } finally {
    db().exec('PRAGMA foreign_keys = ON');
  }
  invalidateExerciseIndex();
  return () => {
    ensureSingletons();
    if (consent) db().run(`UPDATE preferences SET ${DEVICE_PREFS.map((k) => `${k} = ?`).join(', ')} WHERE id = 'me'`, DEVICE_PREFS.map((k) => consent[k]));
  };
}

/** Clears this device's portable data and writes new rows in one transaction: all or nothing. */
function replaceAll(write: () => ApplyReport): ApplyReport {
  // Foreign keys can only be switched off outside a transaction.
  db().exec('PRAGMA foreign_keys = OFF');
  try {
    return db().tx(() => {
      const keepConsent = clearPortableData();
      const res = write();
      keepConsent();
      return res;
    });
  } finally {
    db().exec('PRAGMA foreign_keys = ON');
    invalidateExerciseIndex();
  }
}

/**
 * Restores a backup into this device.
 * - merge (default): newer rows win, nothing is deleted except recorded deletions, duplicates by
 *   content are left out; `categories` limits it to part of the file;
 * - replace: everything portable on this device is removed first, then the file is written. The
 *   caller takes a snapshot first so it can be undone (features/settings/restoreSafety).
 * Rows are checked one by one either way (see applyRowsReport).
 */
export function restoreBackup(b: Backup, opts: RestoreOptions = {}): ApplyReport {
  const mode = opts.mode ?? 'merge';
  let res: ApplyReport;
  if (mode === 'replace') {
    res = replaceAll(() => applyRowsReport(b.tables as Record<string, Row[]>, b.tombstones));
  } else {
    const tables = tablesFor(opts.categories ?? RESTORE_CATEGORIES);
    const dup = findDuplicates(b, tables);
    res = applyRowsReport(b.tables as Record<string, Row[]>, b.tombstones, { tables, skip: dup.skip });
  }
  ensureSingletons();
  // Levels reached in the restored history are stored again silently (no burst of level-ups).
  forgetSeen();
  if (mode === 'replace') batch(() => emit([...PORTABLE_TABLES]));
  return res;
}

/** Puts back a snapshot taken by this device before a restore (Undo restore): an exact replace. */
export function restoreSnapshot(b: Backup): ApplyReport {
  const res = replaceAll(() => applyRowsReport(b.tables as Record<string, Row[]>, b.tombstones, { trusted: true }));
  ensureSingletons();
  forgetSeen();
  batch(() => emit([...PORTABLE_TABLES]));
  return res;
}

// ───────────────────────── CSV exports ─────────────────────────

export function workoutsCsv(unit: WeightUnit): string {
  const rows = db().all<Row>(
    `SELECT s.date, s.started_at, s.name AS workout, s.duration_sec, l.exercise_name, x.position, x.set_type, x.weight_kg, x.reps, x.rir, x.rpe, x.distance_m, x.duration_sec AS seconds, x.notes
     FROM sets x JOIN exercise_logs l ON l.id = x.exercise_log_id JOIN workout_sessions s ON s.id = l.session_id
     WHERE x.${ALIVE} AND l.${ALIVE} AND s.${ALIVE} AND x.completed = 1 ORDER BY s.started_at, l.position, x.position`,
  );
  const w = unit === 'lb' ? 'Weight (lb)' : 'Weight (kg)';
  return toCsv(
    ['Date', 'Start', 'Workout', 'Duration (min)', 'Exercise', 'Set', 'Set Type', w, 'Reps', 'RIR', 'RPE', 'Distance (m)', 'Time (s)', 'Notes'],
    rows.map((r) => {
      const d = new Date(Number(r.started_at));
      return [
        r.date,
        `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
        r.workout,
        r.duration_sec == null ? null : Math.round(Number(r.duration_sec) / 60),
        r.exercise_name,
        Number(r.position) + 1,
        r.set_type,
        r.weight_kg == null ? null : fromKg(Number(r.weight_kg), unit),
        r.reps,
        r.rir,
        r.rpe,
        r.distance_m,
        r.seconds,
        r.notes,
      ];
    }),
  );
}

export function nutritionCsv(): string {
  const rows = db().all<Row>(`SELECT date, meal, name, quantity, unit, grams, kcal, protein, carbs, fat, fiber, is_estimate, source FROM food_entries WHERE ${ALIVE} ORDER BY date, meal, created_at`);
  return toCsv(
    ['Date', 'Meal', 'Food', 'Quantity', 'Unit', 'Grams', 'kcal', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Fiber (g)', 'Estimate', 'Source'],
    rows.map((r) => [r.date, r.meal, r.name, r.quantity, r.unit, r.grams, r.kcal, r.protein, r.carbs, r.fat, r.fiber, r.is_estimate ? 'yes' : '', r.source]),
  );
}

export function bodyCsv(unit: WeightUnit): string {
  const rows = db().all<Row>(`SELECT measured_at, kind, value, side, source, notes FROM body_measurements WHERE ${ALIVE} ORDER BY measured_at`);
  // The user's own measurements are stored as `custom:<id>`: export their name and their unit.
  const custom = new Map(getHealthPrefs().measurementKinds.map((k) => [customKindKey(k.id), k]));
  return toCsv(
    ['Date', 'Time', 'Measurement', 'Value', 'Unit', 'Side', 'Source', 'Notes'],
    rows.map((r) => {
      const at = Number(r.measured_at);
      const d = new Date(at);
      const kind = String(r.kind);
      const own = custom.get(kind);
      const weight = kind === 'weight' || kind === 'lean_mass';
      const pct = kind === 'body_fat';
      const unitText = own ? (own.unit === 'length' ? 'cm' : own.unit === 'percent' ? '%' : (own.unitLabel ?? '')) : weight ? unit : pct ? '%' : 'cm';
      return [
        dayKey(at),
        `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
        own ? own.name : isCustomKindKey(kind) ? 'Custom measurement' : kind,
        weight ? fromKg(Number(r.value), unit) : r.value,
        unitText,
        r.side === 'left' || r.side === 'right' ? r.side : '',
        r.source,
        r.notes,
      ];
    }),
  );
}

// ───────────────────────── Workout import ─────────────────────────

const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(([^)]*)\)/g, ' $1 ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !['the', 'with', 'and', 'on'].includes(t))
    .map((t) => (t.length > 3 && t.endsWith('s') ? t.slice(0, -1) : t));

/** Strong/Hevy name exercises "Bench Press (Barbell)" (Forge uses the same order since library v2; v1 names are aliases). */
export function matchExercise(name: string): { id: string; name: string } | null {
  const want = new Set(tokens(name));
  if (!want.size) return null;
  const normalized = name.replace(/^(.*)\s*\(([^)]+)\)\s*$/, '$2 $1');
  const idx = exerciseIndex();
  // Every word of the imported name must appear in the match ("Incline Bench Press (Dumbbell)"
  // must not become flat "Dumbbell Bench Press"); among those, prefer the fewest extra words.
  let best: { id: string; name: string; score: number } | null = null;
  for (const q of [normalized, name]) {
    for (const hit of searchExercises({ query: q, sort: 'relevance' }, idx).slice(0, 10)) {
      for (const candidate of [hit.name, ...(hit.aliases ?? [])]) {
        const have = new Set(tokens(candidate));
        if (![...want].every((t) => have.has(t))) continue;
        const score = want.size / have.size;
        if (!best || score > best.score) best = { id: hit.id, name: hit.name, score };
      }
    }
  }
  return best && best.score >= 0.5 ? { id: best.id, name: best.name } : null;
}

const GUESS: [RegExp, MuscleId[]][] = [
  [/bench|chest|fly|pec|push ?up|dip/, ['chest']],
  [/pull ?down|pull ?up|chin|lat\b/, ['lats']],
  [/row|face pull|rear delt/, ['upper_back']],
  [/squat|leg press|lunge|leg extension|split/, ['quads']],
  [/leg curl|hamstring|rdl|romanian|good morning/, ['hamstrings']],
  [/deadlift|back extension|hyperextension/, ['lower_back']],
  [/hip thrust|glute|bridge|kickback/, ['glutes']],
  [/overhead|shoulder|military|arnold/, ['front_delts']],
  [/lateral raise|upright/, ['side_delts']],
  [/curl/, ['biceps']],
  [/tricep|pushdown|skull|extension/, ['triceps']],
  [/calf|calves/, ['calves']],
  [/shrug/, ['traps']],
  [/crunch|plank|ab |abs|sit ?up|leg raise/, ['abs']],
];

function guessMuscles(name: string): MuscleId[] {
  const n = name.toLowerCase();
  return GUESS.find(([re]) => re.test(n))?.[1] ?? ['abs'];
}

export interface ImportPlan {
  workouts: ImportedWorkout[];
  newWorkouts: number;
  duplicates: number;
  matched: Map<string, { id: string; name: string }>;
  unmatched: string[];
}

const importId = (key: string) => {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < key.length; i++) {
    h1 = Math.imul(h1 ^ key.charCodeAt(i), 16777619) >>> 0;
    h2 = Math.imul(h2 ^ key.charCodeAt(i), 2246822519) >>> 0;
  }
  return `imp-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
};

export function planImport(workouts: ImportedWorkout[]): ImportPlan {
  const names = [...new Set(workouts.flatMap((w) => w.exercises.map((e) => e.name)))];
  const matched = new Map<string, { id: string; name: string }>();
  const unmatched: string[] = [];
  for (const n of names) {
    const m = matchExercise(n);
    if (m) matched.set(n, m);
    else unmatched.push(n);
  }
  const existing = new Set(
    db()
      .all<{ id: string }>(`SELECT id FROM workout_sessions WHERE id LIKE 'imp-%'`)
      .map((r) => r.id),
  );
  const duplicates = workouts.filter((w) => existing.has(importId(w.key))).length;
  return { workouts, newWorkouts: workouts.length - duplicates, duplicates, matched, unmatched };
}

/** Writes the planned workouts as completed sessions (oldest first so PRs are computed in order). */
export function runImport(plan: ImportPlan, source: string): { imported: number; createdExercises: number } {
  const ids = new Map(plan.matched);
  let created = 0;
  for (const name of plan.unmatched) {
    const id = saveCustomExercise({ name: name.slice(0, 80), primary: guessMuscles(name), equipment: 'other', aliases: [] });
    ids.set(name, { id, name });
    created++;
  }
  invalidateExerciseIndex();
  const ctx = currentBuildContext({ gymId: null });
  let imported = 0;
  for (const w of [...plan.workouts].sort((a, b) => a.startedAt - b.startedAt)) {
    const id = importId(w.key);
    if (db().get('SELECT id FROM workout_sessions WHERE id = ?', [id])) continue;
    const draft = { ...emptyDraft(w.name, w.startedAt), id, notes: w.notes };
    for (const e of w.exercises) {
      const ref = ids.get(e.name);
      if (!ref) continue;
      const base = buildDraftExercise(ref.id, ctx);
      if (!base) continue;
      const ex: DraftExercise = {
        ...base,
        notes: e.notes,
        settings: {},
        equipmentId: null,
        sets: e.sets.map((s, i) =>
          newSet({
            setType: s.setType,
            weightKg: s.weightKg,
            reps: s.reps,
            distanceM: s.distanceM,
            durationSec: s.durationSec,
            rpe: s.rpe,
            rir: s.rir,
            notes: s.notes,
            completed: true,
            completedAt: w.startedAt + i * 1000,
          }),
        ),
      };
      draft.exercises.push(ex);
    }
    if (!draft.exercises.length) continue;
    saveWorkout(draft, { endedAt: w.startedAt + (w.durationSec ?? 0) * 1000, source });
    imported++;
  }
  kvSet('import.last', { source, at: now(), imported });
  return { imported, createdExercises: created };
}

// ───────────────────────── Delete everything ─────────────────────────

/** Permanently deletes all personal data on this device (the built-in libraries stay). */
export function deleteAllData(): void {
  db().exec('PRAGMA foreign_keys = OFF');
  try {
    db().tx(() => {
      for (const t of [...SYNCED_TABLES].reverse()) db().run(t === 'exercises' ? 'DELETE FROM exercises WHERE is_builtin = 0' : `DELETE FROM ${t}`);
      db().run('DELETE FROM exercise_muscles WHERE exercise_id NOT IN (SELECT id FROM exercises)');
      for (const t of ['tombstones', 'sync_state']) db().run(`DELETE FROM ${t}`);
      db().run(`DELETE FROM kv WHERE key NOT LIKE '%library_version%' AND key NOT LIKE 'seed%'`);
    });
  } finally {
    db().exec('PRAGMA foreign_keys = ON');
  }
  ensureSingletons();
  invalidateExerciseIndex();
  batch(() => emit([...SYNCED_TABLES, 'kv']));
}

export const _internal = { importId, json };
