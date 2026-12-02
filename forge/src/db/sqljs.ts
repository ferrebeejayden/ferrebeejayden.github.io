import type { Database, SqlJsStatic } from 'sql.js';

import { withNestedTx, type Db, type Param } from './driver';

/** sql.js adapter (used on web and in unit tests). */
export function createSqlJsDb(SQL: SqlJsStatic, data?: Uint8Array | null): Db & { raw: Database } {
  const raw = data ? new SQL.Database(data) : new SQL.Database();
  raw.exec('PRAGMA foreign_keys = ON;');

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
    begin: () => raw.exec('BEGIN'),
    commit: () => raw.exec('COMMIT'),
    rollback: () => raw.exec('ROLLBACK'),
    close: () => raw.close(),
  };
  const wrapped = withNestedTx(base) as Db & { raw: Database };
  wrapped.raw = raw;
  return wrapped;
}
