/**
 * Backups across versions. Older app versions are recreated by running the migrations up to
 * their schema (1.2 = v8, 1.3 = v9, 1.4 = v10, 1.5 = v11), filling them with the e2e demo data
 * (only the columns that version had) and exporting every row the way those versions did. The
 * file is then restored into this version on a new device. Also: the 1.6 tables are in backups,
 * and a 1.6 file says which schema it needs, so 1.5.1 refuses it with a message instead of
 * misreading it (checked in the browser too, see docs/qa/phase12-w8.md).
 */
import { createRequire } from 'node:module';
import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { EXERCISE_LIBRARY_VERSION, EXERCISES } from '@/data/exercises';
import { db, setDb, type Db } from '@/db/driver';
import { LATEST_VERSION, MIGRATIONS } from '@/db/migrations';
import { normalizePriority } from '@/core/health/source';
import { BACKUP_VERSION, exportBackup, parseBackup, PORTABLE_TABLES, restoreBackup, type Backup } from '@/db/repos/backup';
import { dailyWeighIns } from '@/db/repos/body';
import { invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { countHistory } from '@/db/repos/history';
import { getPreferences, getProfile } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';

import { freshDb } from './helpers/db';

const require = createRequire(import.meta.url);
const { makeBackup } = require('../e2e/seed.cjs') as { makeBackup: (o?: { weeks?: number }) => Backup & { meta: Record<string, unknown> } };

async function dbAt(version: number): Promise<Db> {
  const SQL = await initSqlJs();
  const db = createSqlJsDb(SQL);
  for (const m of [...MIGRATIONS].sort((a, b) => a.version - b.version).filter((m) => m.version <= version)) {
    m.up(db);
    db.exec(`PRAGMA user_version = ${m.version}`);
  }
  setDb(db);
  return db;
}

async function fresh() {
  await freshDb();
  invalidateExerciseIndex();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
}

const columns = (db: Db, table: string) => new Set(db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name));
const alive = (db: Db, table: string) => db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE deleted_at IS NULL`)?.n ?? 0;

/** A backup as an older version made it: every row of each of its synced tables. */
function oldExport(db: Db, schema: number, tables: string[]): Backup {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const t of tables) out[t] = db.all<Record<string, unknown>>(`SELECT * FROM ${t}${t === 'exercises' ? ' WHERE is_builtin = 0' : ''}`);
  return { format: 'forge-backup', version: 1, schema, exported_at: Date.now() - 86_400_000, tables: out, tombstones: [] } as unknown as Backup;
}

beforeEach(fresh);

describe('restoring older backups', () => {
  for (const [schema, app] of [
    [8, '1.2'],
    [9, '1.3'],
    [10, '1.4'],
    [11, '1.5'],
  ] as const) {
    it(`a ${app} backup (schema ${schema}) restores completely`, async () => {
      const seed = makeBackup({ weeks: 3 });
      const old = await dbAt(schema);
      const expected: Record<string, number> = {};
      const tables: string[] = [];
      for (const [table, rows] of Object.entries(seed.tables)) {
        const cols = columns(old, table);
        if (!cols.size || !(PORTABLE_TABLES as readonly string[]).includes(table)) continue;
        tables.push(table);
        for (const r of rows as Record<string, unknown>[]) {
          const keys = Object.keys(r).filter((k) => cols.has(k));
          old.run(
            `INSERT OR REPLACE INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
            keys.map((k) => {
              const v = r[k];
              return v != null && typeof v === 'object' ? JSON.stringify(v) : (v as string | number | null);
            }),
          );
        }
        expected[table] = alive(old, table);
      }
      expect(tables.length).toBeGreaterThan(10);
      const file = JSON.stringify(oldExport(old, schema, tables));

      await fresh(); // a new device on this version
      const parsed = parseBackup(file);
      if ('error' in parsed) throw new Error(parsed.error);
      const res = restoreBackup(parsed);
      expect(res.invalid, res.reasons.join('; ')).toBe(0);
      expect(res.cleared, res.reasons.join('; ')).toBe(0);
      for (const [table, n] of Object.entries(expected)) {
        if (table === 'profile' || table === 'preferences') continue; // singletons exist already
        expect(alive(db(), table), table).toBe(n);
      }
      expect(countHistory({})).toBe(seed.meta.sessions);
      expect(getProfile().onboarded_at).not.toBeNull();
      expect(dailyWeighIns().length).toBeGreaterThan(5);
      expect(normalizePriority(getPreferences().health_priority).length).toBeGreaterThan(0);
    });
  }
});

describe('1.6 backups', () => {
  it('carry the new tables', async () => {
    const t = Date.now();
    db().run(`INSERT INTO goal_history (id, metric, value, effective_from, created_at, updated_at) VALUES ('g1', 'weight', 80, '2026-11-01', ?, ?)`, [t, t]);
    db().run(`INSERT INTO routine_blocks (id, name, kind, items_json, created_at, updated_at) VALUES ('r1', 'Hips warm-up', 'warmup', '[]', ?, ?)`, [t, t]);
    db().run(`INSERT INTO bookmarks (id, kind, ref_id, created_at, updated_at) VALUES ('b1', 'exercise', 'deadlift-barbell', ?, ?)`, [t, t]);
    db().run(`INSERT INTO nutrition_days (id, date, status, created_at, updated_at) VALUES ('n1', '2026-12-01', 'complete', ?, ?)`, [t, t]);
    db().run(`INSERT INTO food_prices (id, name, price, recorded_on, created_at, updated_at) VALUES ('p1', 'Oats', 2.5, '2026-12-01', ?, ?)`, [t, t]);
    db().run(`INSERT INTO pantry_items (id, name, quantity, unit, created_at, updated_at) VALUES ('i1', 'Rice', 2, 'kg', ?, ?)`, [t, t]);
    const b = exportBackup();
    expect(b.schema).toBe(LATEST_VERSION);
    expect(b.version).toBe(BACKUP_VERSION);
    const NEW = ['goal_history', 'routine_blocks', 'bookmarks', 'nutrition_days', 'food_prices', 'pantry_items'];
    for (const table of NEW) expect(b.tables[table as keyof typeof b.tables]?.length, table).toBe(1);
    const text = JSON.stringify(b);
    await fresh();
    const parsed = parseBackup(text);
    if ('error' in parsed) throw new Error(parsed.error);
    const res = restoreBackup(parsed);
    expect(res.invalid).toBe(0);
    for (const table of NEW) expect(alive(db(), table), table).toBe(1);
  });

  it('say they need this schema, which 1.5.1 (schema 11) refuses with a message', () => {
    const b = exportBackup();
    expect(b.schema).toBe(12);
    // 1.5.1's rule, copied from its parseBackup: a newer schema is refused, not misread.
    const v151 = (x: { version: number; schema: number }) => (x.version > 1 || x.schema > 11 ? 'This backup was made by a newer version of Forge. Update the app first.' : 'ok');
    expect(v151(b)).toBe('This backup was made by a newer version of Forge. Update the app first.');
    expect(parseBackup(JSON.stringify({ ...b, schema: LATEST_VERSION + 1 }))).toEqual({ error: 'This backup was made by a newer version of Forge. Update the app first.' });
  });
});
