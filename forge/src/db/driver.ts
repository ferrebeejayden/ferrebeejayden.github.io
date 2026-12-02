/**
 * Minimal synchronous database interface. Implemented by expo-sqlite (native) and
 * sql.js (web + unit tests). All repositories depend only on this interface.
 */
export type Param = string | number | null;

export interface Db {
  run(sql: string, params?: readonly Param[]): { changes: number };
  all<T = Record<string, unknown>>(sql: string, params?: readonly Param[]): T[];
  get<T = Record<string, unknown>>(sql: string, params?: readonly Param[]): T | undefined;
  exec(sql: string): void;
  /** Runs fn inside a transaction (nested calls join the outer transaction). */
  tx<T>(fn: () => T): T;
  /** Called after writes so persistent adapters (web) can flush. */
  onWrite?: () => void;
  close?(): void;
}

let current: Db | null = null;

export function setDb(db: Db | null): void {
  current = db;
}

export function db(): Db {
  if (!current) throw new Error('Database not initialised');
  return current;
}

export function hasDb(): boolean {
  return current !== null;
}

/** Wraps a raw adapter with nested-transaction support via SAVEPOINTs. */
export function withNestedTx(base: Omit<Db, 'tx'> & { begin(): void; commit(): void; rollback(): void }): Db {
  let depth = 0;
  const wrapped: Db = {
    run: (s, p) => base.run(s, p),
    all: (s, p) => base.all(s, p),
    get: (s, p) => base.get(s, p),
    exec: (s) => base.exec(s),
    close: base.close?.bind(base),
    tx<T>(fn: () => T): T {
      if (depth === 0) {
        base.begin();
        depth++;
        try {
          const r = fn();
          depth--;
          base.commit();
          wrapped.onWrite?.();
          return r;
        } catch (e) {
          depth--;
          try {
            base.rollback();
          } catch {
            // ignore rollback failure; original error is more useful
          }
          throw e;
        }
      }
      const sp = `sp_${depth}`;
      base.exec(`SAVEPOINT ${sp}`);
      depth++;
      try {
        const r = fn();
        depth--;
        base.exec(`RELEASE ${sp}`);
        return r;
      } catch (e) {
        depth--;
        base.exec(`ROLLBACK TO ${sp}`);
        base.exec(`RELEASE ${sp}`);
        throw e;
      }
    },
  };
  return wrapped;
}
