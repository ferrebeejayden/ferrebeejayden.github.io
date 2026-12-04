/** Native (iOS/Android) database bootstrap using expo-sqlite's synchronous API. */
import * as SQLite from 'expo-sqlite';

import { withNestedTx, type Db, type Param } from './driver';
import { persistState } from './persistence';
import { migrateSafely, type SafeMigrateResult } from './safeMigrate';
import type { BackupInfo } from './webStore';

export const DB_NAME = 'forge.db';
const backupName = (version: number) => `forge.pre-v${version}.db`;

let raw: SQLite.SQLiteDatabase | null = null;

export async function openAppDb(): Promise<Db> {
  raw = SQLite.openDatabaseSync(DB_NAME);
  const conn = raw;
  conn.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  persistState.set({ mode: 'native', status: 'saved' });
  const base = {
    run(sql: string, params?: readonly Param[]) {
      const r = conn.runSync(sql, (params ?? []) as Param[]);
      return { changes: r.changes };
    },
    all<T>(sql: string, params?: readonly Param[]): T[] {
      return conn.getAllSync<T>(sql, (params ?? []) as Param[]);
    },
    get<T>(sql: string, params?: readonly Param[]): T | undefined {
      return conn.getFirstSync<T>(sql, (params ?? []) as Param[]) ?? undefined;
    },
    exec(sql: string) {
      conn.execSync(sql);
    },
    begin: () => conn.execSync('BEGIN'),
    commit: () => conn.execSync('COMMIT'),
    rollback: () => conn.execSync('ROLLBACK'),
    close: () => conn.closeSync(),
  };
  return withNestedTx(base);
}

/** Copies `source` into `dest` with SQLite's online backup API (consistent even in WAL mode). */
function copyDatabase(source: SQLite.SQLiteDatabase, dest: SQLite.SQLiteDatabase) {
  SQLite.backupDatabaseSync({ sourceDatabase: source, destDatabase: dest });
}

/**
 * Migrates with a safety copy: before an existing database is migrated, it is copied to
 * `forge.pre-v<N>.db`; if a migration throws, the copy is written back over forge.db.
 */
export async function migrateWithBackup(db: Db): Promise<SafeMigrateResult> {
  return migrateSafely(db, {
    backup: (from) => {
      if (!raw) return;
      const bk = SQLite.openDatabaseSync(backupName(from));
      try {
        copyDatabase(raw, bk);
      } finally {
        bk.closeSync();
      }
      // Keep the three most recent copies.
      for (let v = from - 3; v >= 1; v--) {
        try {
          SQLite.deleteDatabaseSync(backupName(v));
        } catch {
          break; // older copies don't exist
        }
      }
    },
    restore: (from) => {
      if (!raw) return;
      const bk = SQLite.openDatabaseSync(backupName(from));
      try {
        copyDatabase(bk, raw);
      } finally {
        bk.closeSync();
      }
    },
  });
}

/** Native writes go straight to SQLite; nothing to flush. */
export async function flushNow(): Promise<boolean> {
  return true;
}

/** After "Delete all data": removes pre-update copies and compacts the file. */
export async function wipeLocalCopies(): Promise<void> {
  for (let v = 1; v <= 64; v++) {
    try {
      SQLite.deleteDatabaseSync(backupName(v));
    } catch {
      // not present
    }
  }
  try {
    raw?.execSync('VACUUM');
  } catch {
    // ignore: VACUUM can't run inside a transaction
  }
}

export async function listDbBackups(): Promise<BackupInfo[]> {
  return [];
}

export async function readRawDatabase(): Promise<Uint8Array | null> {
  return raw ? raw.serializeSync() : null;
}

/** Serialises the whole database (used for JSON-free full backups). */
export async function exportDbFile(): Promise<Uint8Array> {
  const conn = raw ?? SQLite.openDatabaseSync(DB_NAME);
  return conn.serializeSync();
}
