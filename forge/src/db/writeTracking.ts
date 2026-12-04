/**
 * Tells the web build's saver (persister.ts) when the database may have changed.
 *
 * A save serialises and diffs the whole database (tens of MB of work on a large history), so
 * it should only follow statements that can have changed the file:
 *   - INSERT / UPDATE / DELETE / REPLACE count only when they changed at least one row. One
 *     that changed nothing (INSERT OR IGNORE of an existing row, UPDATE … WHERE matching
 *     nothing) leaves the file untouched, because the schema has no triggers (checked by
 *     tests/writeTracking.test.ts).
 *   - Everything else run through `run` or `exec` (DDL, PRAGMA, VACUUM, …) always counts.
 *   - Reads (`all`, `get`) and transactions on their own never count. Start-up runs a
 *     read-only transaction (singletons, library version), which used to trigger a full save.
 */
import type { Db } from './driver';

/** First keyword of a data-changing statement (comments and whitespace skipped). */
const DML = /^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*(?:insert|update|delete|replace)\b/i;

/** True when a statement run with `run()` may have changed the database file. */
export function mayHaveWritten(sql: string, changes: number): boolean {
  return changes > 0 || !DML.test(sql);
}

/** Wraps `run` and `exec` so `markDirty` is called after statements that may have written. */
export function trackWrites(database: Db, markDirty: () => void): void {
  const run = database.run.bind(database);
  const exec = database.exec.bind(database);
  database.run = (sql, params) => {
    const r = run(sql, params);
    if (mayHaveWritten(sql, r.changes)) markDirty();
    return r;
  };
  database.exec = (sql) => {
    exec(sql);
    markDirty();
  };
}
