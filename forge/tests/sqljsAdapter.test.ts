import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';

import { createSqlJsDb } from '@/db/sqljs';

describe('sql.js adapter', () => {
  it('holds an exclusive lock (single connection to an in-memory file)', async () => {
    const SQL = await initSqlJs();
    const db = createSqlJsDb(SQL);
    expect(db.get<{ locking_mode: string }>('PRAGMA locking_mode')?.locking_mode).toBe('exclusive');
    expect(db.get<{ foreign_keys: number }>('PRAGMA foreign_keys')?.foreign_keys).toBe(1);
  });

  it('exports and reopens correctly after reads, writes and a rolled-back transaction', async () => {
    const SQL = await initSqlJs();
    const db = createSqlJsDb(SQL);
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
    db.tx(() => {
      for (let i = 0; i < 100; i++) db.run('INSERT INTO t (id, v) VALUES (?, ?)', [i, `v${i}`]);
    });
    expect(() =>
      db.tx(() => {
        db.run('DELETE FROM t');
        throw new Error('undo');
      }),
    ).toThrow('undo');
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM t')?.n).toBe(100);
    const first = db.raw.export();
    db.run("UPDATE t SET v = 'x' WHERE id = 5");
    const copy = createSqlJsDb(SQL, db.raw.export());
    expect(copy.get<{ v: string }>('SELECT v FROM t WHERE id = 5')?.v).toBe('x');
    expect(copy.get<{ n: number }>('SELECT COUNT(*) AS n FROM t')?.n).toBe(100);
    expect(copy.get<{ quick_check: string }>('PRAGMA quick_check')?.quick_check).toBe('ok');
    // The earlier export is a consistent snapshot too.
    expect(createSqlJsDb(SQL, first).get<{ v: string }>('SELECT v FROM t WHERE id = 5')?.v).toBe('v5');
  });
});
