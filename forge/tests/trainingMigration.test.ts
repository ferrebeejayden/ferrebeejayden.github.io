/**
 * Migration v11 (Forge 1.5, training): five nullable columns. A 1.4 database upgrades with every
 * saved value unchanged, the new columns start empty, and backups carry them (and still restore
 * 1.4 backups, which don't have them).
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';

import { setDb } from '@/db/driver';
import { LATEST_VERSION, MIGRATIONS, migrate } from '@/db/migrations';
import { applyRows, exportBackup } from '@/db/repos/backup';
import { ensureSingletons } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';

async function v10Db() {
  const SQL = await initSqlJs();
  const db = createSqlJsDb(SQL);
  for (const m of [...MIGRATIONS].sort((a, b) => a.version - b.version).filter((m) => m.version <= 10)) {
    m.up(db);
    db.exec(`PRAGMA user_version = ${m.version}`);
  }
  db.run(`INSERT INTO preferences (id, updated_at, theme, accent, progression_json) VALUES ('me', 1000, 'graphite', 'theme', '{"levels":false}')`);
  db.run(`INSERT INTO profile (id, updated_at, display_name) VALUES ('me', 1000, 'Sam')`);
  db.run(`INSERT INTO exercise_prefs (id, rest_sec, notes, created_at, updated_at) VALUES ('bench-press', 150, 'Elbows in', 1000, 1000)`);
  db.run(`INSERT INTO gyms (id, name, is_default, created_at, updated_at) VALUES ('g1', 'Home gym', 1, 1000, 1000)`);
  db.run(`INSERT INTO programs (id, name, status, start_date, created_at, updated_at) VALUES ('p1', 'PPL', 'active', '2026-11-02', 1000, 1000)`);
  db.run(
    `INSERT INTO scheduled_workouts (id, date, kind, title, program_id, status, created_at, updated_at) VALUES ('s1', '2026-11-03', 'workout', 'Push A', 'p1', 'planned', 1000, 1000)`,
  );
  setDb(db);
  migrate(db);
  ensureSingletons();
  return db;
}

const columns = (db: Awaited<ReturnType<typeof v10Db>>, t: string) => db.all<{ name: string }>(`PRAGMA table_info(${t})`).map((c) => c.name);

describe('migration v11', () => {
  it('adds the training columns and leaves every saved value as it was', async () => {
    const db = await v10Db();
    expect(LATEST_VERSION).toBeGreaterThanOrEqual(11);
    expect(columns(db, 'exercise_prefs')).toContain('hidden');
    expect(columns(db, 'gyms')).toContain('unavailable_json');
    expect(columns(db, 'scheduled_workouts')).toContain('original_date');
    expect(columns(db, 'programs')).toContain('archived_at');
    expect(columns(db, 'preferences')).toContain('training_json');

    expect(db.get('SELECT rest_sec, notes, hidden, updated_at FROM exercise_prefs')).toEqual({ rest_sec: 150, notes: 'Elbows in', hidden: null, updated_at: 1000 });
    expect(db.get('SELECT name, is_default, unavailable_json, updated_at FROM gyms')).toEqual({ name: 'Home gym', is_default: 1, unavailable_json: null, updated_at: 1000 });
    expect(db.get('SELECT status, archived_at, updated_at FROM programs')).toEqual({ status: 'active', archived_at: null, updated_at: 1000 });
    expect(db.get('SELECT date, title, status, original_date FROM scheduled_workouts')).toEqual({ date: '2026-11-03', title: 'Push A', status: 'planned', original_date: null });
    expect(db.get('SELECT theme, progression_json, training_json, updated_at FROM preferences')).toEqual({
      theme: 'graphite',
      progression_json: '{"levels":false}',
      training_json: null,
      updated_at: 1000,
    });
  });

  it('is idempotent: running it twice changes nothing', async () => {
    const db = await v10Db();
    const v11 = MIGRATIONS.find((m) => m.version === 11)!;
    expect(() => v11.up(db)).not.toThrow();
    expect(columns(db, 'programs').filter((c) => c === 'archived_at')).toHaveLength(1);
  });

  it('exports the new columns and restores them, and still restores a 1.4 backup without them', async () => {
    const db = await v10Db();
    db.run(`UPDATE exercise_prefs SET hidden = 1, updated_at = 2000`);
    db.run(`UPDATE programs SET archived_at = 3000, updated_at = 2000`);
    db.run(`UPDATE scheduled_workouts SET original_date = '2026-11-03', date = '2026-11-04', updated_at = 2000`);
    const b = exportBackup();
    expect(b.tables.exercise_prefs?.[0]).toMatchObject({ hidden: 1 });
    expect(b.tables.programs?.[0]).toMatchObject({ archived_at: 3000 });
    expect(b.tables.scheduled_workouts?.[0]).toMatchObject({ original_date: '2026-11-03', date: '2026-11-04' });

    // A 1.4 backup row (no new columns) that is newer than the local row: restores, new columns stay as they were.
    applyRows({ gyms: [{ id: 'g1', name: 'Garage', is_default: 1, created_at: 1000, updated_at: 5000 }] });
    expect(db.get('SELECT name, unavailable_json FROM gyms')).toEqual({ name: 'Garage', unavailable_json: null });

    // A 1.5 backup row with the new column restores it.
    applyRows({ gyms: [{ id: 'g1', name: 'Garage', is_default: 1, unavailable_json: '["smith_machine"]', created_at: 1000, updated_at: 6000 }] });
    expect(db.get('SELECT unavailable_json FROM gyms')).toEqual({ unavailable_json: '["smith_machine"]' });
  });
});
