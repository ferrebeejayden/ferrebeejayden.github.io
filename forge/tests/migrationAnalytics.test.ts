import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';

import { setDb } from '@/db/driver';
import { currentVersion, migrate, MIGRATIONS } from '@/db/migrations';
import { createSqlJsDb } from '@/db/sqljs';

describe('migration 5 (analytics indexes)', () => {
  it('upgrades a v1 database with data without losing anything', async () => {
    const SQL = await initSqlJs();
    const db = createSqlJsDb(SQL);
    setDb(db);
    db.tx(() => {
      MIGRATIONS[0].up(db);
      db.exec('PRAGMA user_version = 1');
    });
    db.run(`INSERT INTO workout_sessions (id, name, template_id, started_at, date, created_at, updated_at) VALUES ('s1', 'Push', 't1', 1000, '2026-11-01', 1, 1)`);
    db.run(`INSERT INTO exercise_logs (id, session_id, exercise_id, exercise_name, performed_at) VALUES ('l1', 's1', 'bench', 'Bench', 1000)`);
    db.run(`INSERT INTO sets (id, exercise_log_id, session_id, exercise_id, weight_kg, reps, performed_at) VALUES ('x1', 'l1', 's1', 'bench', 100, 5, 1000)`);
    db.run(`INSERT INTO body_measurements (id, date, measured_at, kind, value) VALUES ('b1', '2026-11-01', 900, 'weight', 80)`);
    const before = ['workout_sessions', 'exercise_logs', 'sets', 'body_measurements'].map((t) => db.all(`SELECT * FROM ${t} ORDER BY id`));

    const r = migrate(db);
    expect(r.from).toBe(1);
    expect(currentVersion(db)).toBeGreaterThanOrEqual(5);
    const after = ['workout_sessions', 'exercise_logs', 'sets', 'body_measurements'].map((t) => db.all<Record<string, unknown>>(`SELECT * FROM ${t} ORDER BY id`));
    // Every original column keeps its value (later migrations may add nullable columns).
    expect(after.map((rows, i) => rows.map((r, j) => Object.fromEntries(Object.keys(before[i][j] as object).map((k) => [k, r[k]]))))).toEqual(before);
    const idx = db.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'index'`).map((x) => x.name);
    expect(idx).toContain('idx_measurements_kind_date_at');
    expect(idx).toContain('idx_sessions_template');
    // Running again is a no-op.
    expect(migrate(db).from).toBe(currentVersion(db));
  });
});
