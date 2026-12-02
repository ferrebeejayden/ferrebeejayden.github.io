/** Native (iOS/Android) database bootstrap using expo-sqlite's synchronous API. */
import * as SQLite from 'expo-sqlite';

import { withNestedTx, type Db, type Param } from './driver';

export const DB_NAME = 'forge.db';

export async function openAppDb(): Promise<Db> {
  const raw = SQLite.openDatabaseSync(DB_NAME);
  raw.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const base = {
    run(sql: string, params?: readonly Param[]) {
      const r = raw.runSync(sql, (params ?? []) as Param[]);
      return { changes: r.changes };
    },
    all<T>(sql: string, params?: readonly Param[]): T[] {
      return raw.getAllSync<T>(sql, (params ?? []) as Param[]);
    },
    get<T>(sql: string, params?: readonly Param[]): T | undefined {
      return raw.getFirstSync<T>(sql, (params ?? []) as Param[]) ?? undefined;
    },
    exec(sql: string) {
      raw.execSync(sql);
    },
    begin: () => raw.execSync('BEGIN'),
    commit: () => raw.execSync('COMMIT'),
    rollback: () => raw.execSync('ROLLBACK'),
    close: () => raw.closeSync(),
  };
  return withNestedTx(base);
}

/** Serialises the whole database (used for JSON-free full backups). */
export async function exportDbFile(): Promise<Uint8Array> {
  const raw = SQLite.openDatabaseSync(DB_NAME);
  return raw.serializeSync();
}
