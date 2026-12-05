/**
 * Rollback safety: every schema migration must be additive (new tables, new columns with a
 * default, new indexes, backfills). If a release is rolled back, the older build opens data
 * that a newer build already migrated (src/db/safeMigrate.ts leaves it untouched), so a
 * migration must never drop, rename or rebuild something an older build still reads or writes.
 *
 * If a destructive change is ever unavoidable, ship it in two releases: first stop using the
 * old table or column, then (in a later release, once nobody needs to roll back past it)
 * remove it, and add it to ALLOWED below with the reason.
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';

import type { Db } from '@/db/driver';
import { MIGRATIONS } from '@/db/migrations';
import { createSqlJsDb } from '@/db/sqljs';

const DESTRUCTIVE = [/\bDROP\s+TABLE\b/i, /\bDROP\s+COLUMN\b/i, /\bRENAME\s+(TO|COLUMN)\b/i, /\bDELETE\s+FROM\b/i, /\bDROP\s+VIEW\b/i];
/** `${version}:${pattern source}` → why it is safe. Empty: no migration has needed one. */
const ALLOWED: Record<string, string> = {};

function recording(db: Db, out: string[]): Db {
  return {
    ...db,
    run: (sql, p) => (out.push(sql), db.run(sql, p)),
    exec: (sql) => (out.push(sql), db.exec(sql)),
    all: (sql, p) => db.all(sql, p),
    get: (sql, p) => db.get(sql, p),
    tx: (fn) => db.tx(fn),
  } as Db;
}

describe('migrations are additive (safe to roll back)', () => {
  it('no migration drops, renames or deletes', async () => {
    const SQL = await initSqlJs();
    const db = createSqlJsDb(SQL);
    const problems: string[] = [];
    for (const m of [...MIGRATIONS].sort((a, b) => a.version - b.version)) {
      const sql: string[] = [];
      m.up(recording(db, sql));
      db.exec(`PRAGMA user_version = ${m.version}`);
      const text = sql.join('\n');
      if (!text.trim()) problems.push(`v${m.version}: recorded no SQL (does it bypass db.exec/run?)`);
      for (const re of DESTRUCTIVE) if (re.test(text) && !ALLOWED[`${m.version}:${re.source}`]) problems.push(`v${m.version} (${m.name}): ${re.source}`);
    }
    expect(problems).toEqual([]);
  });

  it('new NOT NULL columns always have a default (older builds insert rows without them)', async () => {
    const SQL = await initSqlJs();
    const db = createSqlJsDb(SQL);
    const problems: string[] = [];
    for (const m of [...MIGRATIONS].sort((a, b) => a.version - b.version)) {
      const sql: string[] = [];
      m.up(recording(db, sql));
      for (const stmt of sql.join('\n').split(';')) {
        const add = /ALTER\s+TABLE\s+(\w+)\s+ADD\s+(?:COLUMN\s+)?(\w+)([^;]*)/i.exec(stmt);
        if (add && /NOT\s+NULL/i.test(add[3]) && !/DEFAULT/i.test(add[3])) problems.push(`v${m.version}: ${add[1]}.${add[2]}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
