import type { Database, SqlJsStatic } from 'sql.js';

import { withNestedTx, type Db, type Param } from './driver';

export type SqlJsDb = Db & {
  raw: Database;
  /** True while a BEGIN … COMMIT/ROLLBACK opened through tx() is in progress. */
  inTransaction(): boolean;
};

/** sql.js adapter (used on web and in unit tests). */
export function createSqlJsDb(SQL: SqlJsStatic, data?: Uint8Array | null): SqlJsDb {
  const raw = data ? new SQL.Database(data) : new SQL.Database();
  raw.exec('PRAGMA foreign_keys = ON;');
  // The file lives in sql.js's in-memory file system and this is its only connection, so keep
  // the lock for good: SQLite then skips the hot-journal and change-counter checks it otherwise
  // makes (through the emulated file system) before every statement.
  raw.exec('PRAGMA locking_mode = EXCLUSIVE;');
  let open = false;

  const all = <T>(sql: string, params?: readonly Param[]): T[] => {
    const stmt = raw.prepare(sql);
    try {
      if (params && params.length) stmt.bind(params as Param[]);
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  };

  const base = {
    run(sql: string, params?: readonly Param[]) {
      raw.run(sql, (params ?? []) as Param[]);
      return { changes: raw.getRowsModified() };
    },
    all,
    get<T>(sql: string, params?: readonly Param[]): T | undefined {
      return all<T>(sql, params)[0];
    },
    exec(sql: string) {
      raw.exec(sql);
    },
    begin: () => {
      raw.exec('BEGIN');
      open = true;
    },
    commit: () => {
      raw.exec('COMMIT');
      open = false;
    },
    rollback: () => {
      open = false;
      raw.exec('ROLLBACK');
    },
    close: () => raw.close(),
  };
  const wrapped = withNestedTx(base) as SqlJsDb;
  wrapped.raw = raw;
  wrapped.inTransaction = () => open;
  return wrapped;
}
