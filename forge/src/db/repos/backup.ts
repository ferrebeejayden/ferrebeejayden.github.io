/**
 * Full backups (JSON), spreadsheet exports (CSV), workout-history import from other apps, and
 * "delete all my data". The generic row helpers here are shared with cloud sync.
 */
import { toCsv } from '@/core/data/csv';
import type { ImportedWorkout } from '@/core/data/importers';
import { dayKey } from '@/core/dates';
import type { MuscleId } from '@/core/types';
import { fromKg, type WeightUnit } from '@/core/units';
import { emptyDraft, newSet, type DraftExercise } from '@/core/workout';
import { currentBuildContext, buildDraftExercise } from '@/features/workout/build';

import { batch, emit } from '../bus';
import { db, type Param } from '../driver';
import { ALIVE, json, kvSet, now } from '../helpers';
import { LATEST_VERSION, SYNCED_TABLES, type SyncedTable } from '../migrations';
import { exerciseIndex, invalidateExerciseIndex, saveCustomExercise, searchExercises } from './exercises';
import { saveWorkout } from './sessions';
import { ensureSingletons } from './settings';

export const BACKUP_FORMAT = 'forge-backup';
export const BACKUP_VERSION = 1;

/** Local files (photos) can't be restored on another device, so they are not in backups or sync. */
export const PORTABLE_TABLES = SYNCED_TABLES.filter((t) => t !== 'progress_photos' && t !== 'ai_conversations' && t !== 'ai_messages');

type Row = Record<string, Param>;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  schema: number;
  exported_at: number;
  tables: Partial<Record<SyncedTable, Row[]>>;
  tombstones: { table_name: string; row_id: string; deleted_at: number }[];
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

const columnCache = new Map<string, Set<string>>();
function columns(table: string): Set<string> {
  let c = columnCache.get(table);
  if (!c) {
    c = new Set(
      db()
        .all<{ name: string }>(`PRAGMA table_info(${table})`)
        .map((r) => r.name),
    );
    columnCache.set(table, c);
  }
  return c;
}

/**
 * Last-writer-wins upsert of rows from a backup or the cloud. A row is written only when it is
 * newer than the local copy; unknown columns (from a newer app version) are ignored.
 * Runs with foreign keys off so rows can arrive in any order.
 */
export function applyRows(byTable: Partial<Record<string, Row[]>>, tombstones: { table_name: string; row_id: string; deleted_at: number }[] = []): { written: number; skipped: number } {
  let written = 0;
  let skipped = 0;
  const touched = new Set<string>();
  db().exec('PRAGMA foreign_keys = OFF');
  try {
    db().tx(() => {
      for (const table of SYNCED_TABLES) {
        const rows = byTable[table];
        if (!rows?.length) continue;
        const cols = columns(table);
        for (const raw of rows) {
          if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') {
            skipped++;
            continue;
          }
          if (table === 'exercises' && raw.is_builtin) {
            skipped++;
            continue;
          }
          const local = db().get<{ updated_at: number }>(`SELECT updated_at FROM ${table} WHERE id = ?`, [raw.id]);
          if (local && local.updated_at >= Number(raw.updated_at ?? 0)) {
            skipped++;
            continue;
          }
          const keys = Object.keys(raw).filter((k) => cols.has(k));
          db().run(
            `INSERT OR REPLACE INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
            keys.map((k) => (raw[k] === undefined ? null : (raw[k] as Param))),
          );
          touched.add(table);
          written++;
        }
      }
      for (const t of tombstones) {
        if (!(SYNCED_TABLES as readonly string[]).includes(t.table_name)) continue;
        const local = db().get<{ updated_at: number }>(`SELECT updated_at FROM ${t.table_name} WHERE id = ?`, [t.row_id]);
        if (local && local.updated_at > t.deleted_at) continue;
        db().run(`DELETE FROM ${t.table_name} WHERE id = ?`, [t.row_id]);
        db().run('INSERT OR REPLACE INTO tombstones (table_name, row_id, deleted_at) VALUES (?, ?, ?)', [t.table_name, t.row_id, t.deleted_at]);
        touched.add(t.table_name);
      }
    });
  } finally {
    db().exec('PRAGMA foreign_keys = ON');
  }
  if (touched.has('exercises')) rebuildExerciseMuscles();
  batch(() => emit([...touched]));
  return { written, skipped };
}

/** exercise_muscles is a derived index; rebuild it for custom exercises after restoring them. */
function rebuildExerciseMuscles() {
  const rows = db().all<{ id: string; primary_json: string; secondary_json: string }>('SELECT id, primary_json, secondary_json FROM exercises WHERE is_builtin = 0');
  db().tx(() => {
    for (const r of rows) {
      db().run('DELETE FROM exercise_muscles WHERE exercise_id = ?', [r.id]);
      const ins = (list: string, role: string) => {
        let arr: string[] = [];
        try {
          arr = JSON.parse(list);
        } catch {
          /* ignore */
        }
        for (const m of arr) db().run('INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle, role) VALUES (?, ?, ?)', [r.id, m, role]);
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

export function backupSummary(b: Backup): { rows: number; workouts: number; foodEntries: number; weighIns: number; exportedAt: number } {
  return {
    rows: Object.values(b.tables).reduce((n, r) => n + (r?.length ?? 0), 0),
    workouts: b.tables.workout_sessions?.filter((r) => r.deleted_at == null).length ?? 0,
    foodEntries: b.tables.food_entries?.filter((r) => r.deleted_at == null).length ?? 0,
    weighIns: b.tables.body_measurements?.filter((r) => r.deleted_at == null && r.kind === 'weight').length ?? 0,
    exportedAt: b.exported_at,
  };
}

export function parseBackup(text: string): Backup | { error: string } {
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    return { error: 'This file is not valid JSON.' };
  }
  const x = b as Partial<Backup>;
  if (!x || x.format !== BACKUP_FORMAT || typeof x.tables !== 'object' || !x.tables) return { error: 'This is not a Forge backup file.' };
  if ((x.version ?? 0) > BACKUP_VERSION || (x.schema ?? 0) > LATEST_VERSION) return { error: 'This backup was made by a newer version of Forge. Update the app first.' };
  return { ...x, tombstones: Array.isArray(x.tombstones) ? x.tombstones : [] } as Backup;
}

/** Merges a backup into this device: newer rows win, nothing is deleted except recorded deletions. */
export function restoreBackup(b: Backup) {
  const res = applyRows(b.tables as Record<string, Row[]>, b.tombstones);
  ensureSingletons();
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
  const rows = db().all<Row>(`SELECT measured_at, kind, value, source, notes FROM body_measurements WHERE ${ALIVE} ORDER BY measured_at`);
  return toCsv(
    ['Date', 'Time', 'Measurement', 'Value', 'Unit', 'Source', 'Notes'],
    rows.map((r) => {
      const at = Number(r.measured_at);
      const d = new Date(at);
      const weight = r.kind === 'weight' || r.kind === 'lean_mass';
      const pct = r.kind === 'body_fat';
      return [
        dayKey(at),
        `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
        r.kind,
        weight ? fromKg(Number(r.value), unit) : r.value,
        weight ? unit : pct ? '%' : 'cm',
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
