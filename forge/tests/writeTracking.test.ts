import { describe, expect, it } from 'vitest';

import { EXERCISE_LIBRARY_VERSION, exerciseLibrary } from '@/data/exercises/library';
import { seedExercises } from '@/db/repos/exercises';
import { ensureSingletons } from '@/db/repos/settings';
import { mayHaveWritten, trackWrites } from '@/db/writeTracking';

import { freshDb } from './helpers/db';

async function tracked() {
  const db = await freshDb();
  const calls = { n: 0 };
  trackWrites(db, () => calls.n++);
  db.run('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
  db.run("INSERT INTO t (id, v) VALUES (1, 'a')");
  calls.n = 0;
  return { db, calls };
}

describe('mayHaveWritten', () => {
  it('counts data changes only when rows changed', () => {
    expect(mayHaveWritten('INSERT OR IGNORE INTO t VALUES (1)', 0)).toBe(false);
    expect(mayHaveWritten('  update t SET v = 1 WHERE 0', 0)).toBe(false);
    expect(mayHaveWritten('-- note\n/* x */ DELETE FROM t', 0)).toBe(false);
    expect(mayHaveWritten('REPLACE INTO t VALUES (1)', 1)).toBe(true);
    expect(mayHaveWritten('INSERT INTO t VALUES (1)', 1)).toBe(true);
  });

  it('always counts statements whose effect it cannot tell from the row count', () => {
    for (const sql of ['CREATE TABLE x (a)', 'PRAGMA user_version = 3', 'VACUUM', 'WITH c AS (SELECT 1) INSERT INTO t SELECT * FROM c', 'ALTER TABLE t ADD COLUMN w']) expect(mayHaveWritten(sql, 0)).toBe(true);
  });
});

describe('trackWrites', () => {
  it('marks dirty after real writes', async () => {
    const { db, calls } = await tracked();
    db.run("INSERT INTO t (id, v) VALUES (2, 'b')");
    db.run("UPDATE t SET v = 'c' WHERE id = 2");
    db.run('DELETE FROM t WHERE id = 2');
    db.exec('CREATE INDEX t_v ON t (v)');
    expect(calls.n).toBe(4);
  });

  it('does not mark dirty for no-op writes, reads or read-only transactions', async () => {
    const { db, calls } = await tracked();
    db.run("INSERT OR IGNORE INTO t (id, v) VALUES (1, 'x')");
    db.run("UPDATE t SET v = 'z' WHERE id = 99");
    db.run('DELETE FROM t WHERE id = 99');
    db.all('SELECT * FROM t');
    db.get('SELECT v FROM t WHERE id = 1');
    db.tx(() => db.get('SELECT v FROM t WHERE id = 1'));
    expect(calls.n).toBe(0);
  });

  it('start-up (singletons + library already seeded) writes nothing', async () => {
    const { db, calls } = await tracked();
    db.tx(() => seedExercises(exerciseLibrary(), EXERCISE_LIBRARY_VERSION));
    calls.n = 0;
    // What bootstrap.ts runs on every start once the data exists.
    db.tx(() => {
      ensureSingletons();
      seedExercises(exerciseLibrary, EXERCISE_LIBRARY_VERSION);
    });
    expect(calls.n).toBe(0);
  });

  it('a write inside a transaction marks dirty even when the transaction is read-mostly', async () => {
    const { db, calls } = await tracked();
    db.tx(() => {
      db.get('SELECT 1');
      db.run("INSERT INTO t (id, v) VALUES (3, 'd')");
    });
    expect(calls.n).toBe(1);
  });

  it('relies on the schema having no triggers (a trigger could write when the statement changed no rows)', async () => {
    const { db } = await tracked();
    expect(db.all("SELECT name FROM sqlite_master WHERE type = 'trigger'")).toEqual([]);
  });
});
