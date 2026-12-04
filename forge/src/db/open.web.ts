/**
 * Web database bootstrap: sql.js (inline WASM build, so it works offline with no extra asset)
 * kept in memory and saved to IndexedDB.
 *
 * Crash safety (see webStore.ts and persister.ts for the details):
 *   - every write marks the database dirty; a save follows within ~150 ms (max 1 s);
 *   - the page being hidden, `beforeunload`, `pagehide` and `freeze` force an immediate save;
 *     when hidden or unloading, unsaved chunks also go to a synchronous localStorage journal,
 *     because browsers drop IndexedDB work started while a page goes away (journal.ts);
 *   - each save is one atomic IndexedDB transaction of the changed 64 KiB chunks + meta;
 *   - failures (quota, browser errors) are surfaced in `persistState` and retried;
 *   - only one tab or window may write (Web Locks + epoch fencing, writerLock.ts);
 *   - migrations run on a backup copy and are rolled back if they throw (safeMigrate.ts).
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — no type declarations for the inline build path
import initSqlJs from 'sql.js/dist/sql-wasm-inline.js';
import type { SqlJsStatic } from 'sql.js';

import type { Db } from './driver';
import { applyJournal, browserStorage, buildJournal, clearJournal, readJournal, writeJournal, type UnsavedState } from './journal';
import { persistState } from './persistence';
import { Persister } from './persister';
import { migrateSafely, type SafeMigrateResult } from './safeMigrate';
import { createSqlJsDb, type SqlJsDb } from './sqljs';
import { backupKey, claimAndLoad, deleteBackups, diffChunks, getBackup, headerUserVersion, listBackups, openIdb, putBackup, readSnapshot, restoreSnapshot, writeSnapshot, type BackupInfo } from './webStore';
import { writerLock } from './writerLock';

export const DB_NAME = 'forge.db';

let idb: IDBDatabase | null = null;
let persister: Persister | null = null;
let epoch = 0;
let current: SqlJsDb | null = null;
let memoryBackup: Uint8Array | null = null;

const storage = browserStorage();

/** Writes what isn't committed yet to the synchronous journal (see journal.ts). */
function journal(u: UnsavedState) {
  const j = buildJournal(u, epoch);
  if (j) writeJournal(storage, j);
}

function installLifecycleFlush() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const urgent = () => void persister?.flushNow({ journal });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') urgent();
  });
  // Reload, navigation, closing the tab: an IndexedDB save started here still completes in
  // Chromium (one started in pagehide doesn't). No prompt is shown.
  window.addEventListener('beforeunload', () => void persister?.flushNow());
  window.addEventListener('pagehide', urgent);
  // Page Lifecycle API (Chromium): the tab is about to be frozen in the background.
  document.addEventListener('freeze', urgent);
}

/**
 * Applies a journal left by the previous owner of the data when it matches the stored
 * snapshot exactly, after checking the result is a sound SQLite database.
 */
function withJournal(SQL: SqlJsStatic, loaded: { bytes: Uint8Array | null; generation: number; previousEpoch: number; source: string }): Uint8Array | null {
  const j = readJournal(storage);
  if (!j) return null;
  const applied = loaded.source === 'snapshot' || loaded.source === 'empty' ? applyJournal({ bytes: loaded.bytes, generation: loaded.generation, epoch: loaded.previousEpoch }, j) : null;
  if (applied) {
    try {
      const probe = new SQL.Database(applied);
      const ok = probe.exec('PRAGMA quick_check')[0]?.values[0]?.[0] === 'ok';
      probe.close();
      if (ok) return applied;
    } catch {
      // fall through: keep the stored snapshot
    }
  }
  clearJournal(storage); // stale (already saved) or not applicable
  return null;
}

export async function openAppDb(): Promise<Db> {
  const SQL = (await (initSqlJs as (cfg?: object) => Promise<SqlJsStatic>)()) as SqlJsStatic;
  try {
    idb = await openIdb();
  } catch {
    idb = null;
  }
  if (!idb) {
    // Private browsing in some browsers, or storage blocked: work in memory and say so loudly.
    persistState.set({ mode: 'memory', status: 'idle' });
    current = createSqlJsDb(SQL, null);
    return current;
  }

  const lock = writerLock();
  await lock.acquire();
  const loaded = await claimAndLoad(idb);
  epoch = loaded.epoch;
  const fromJournal = withJournal(SQL, loaded);
  const database = createSqlJsDb(SQL, fromJournal ?? loaded.bytes);
  current = database;
  const store = idb;
  const p = new Persister(
    {
      exportBytes: () => database.raw.export(),
      inTransaction: () => database.inTransaction(),
      diff: (base, next) => diffChunks(base, next),
      write: ({ bytes, base, baseGeneration, changed }) => writeSnapshot(store, { epoch, bytes, base, baseGeneration, changed, userVersion: headerUserVersion(bytes) }),
    },
    { base: loaded.bytes, baseGeneration: loaded.generation, onAllSaved: () => clearJournal(storage) },
    persistState,
  );
  persister = p;
  persistState.set({ recoveredFrom: loaded.recoveredFrom ?? null });

  // Persist after every statement that writes; sql.js has no hooks so run/exec are wrapped.
  const run = database.run.bind(database);
  const exec = database.exec.bind(database);
  database.run = (s, params) => {
    const r = run(s, params);
    p.markDirty();
    return r;
  };
  database.exec = (s) => {
    exec(s);
    p.markDirty();
  };
  database.onWrite = () => p.markDirty();

  lock.setBeforeRelease(() => p.flushNow());
  lock.subscribe((s) => {
    if (s.status === 'lost') p.stop(s.reason ?? 'lost');
  });
  p.onLost((reason) => {
    if (reason === 'superseded') lock.markLost('superseded');
  });
  // Changes recovered from the journal are saved to IndexedDB right away.
  if (fromJournal) p.markDirty();
  installLifecycleFlush();
  if (typeof window !== 'undefined') {
    // Diagnostics (used by e2e/pwa.spec.cjs): save state and how this start loaded the data.
    const w = window as unknown as { __forgePersist?: () => unknown; __forgeBoot?: unknown };
    w.__forgePersist = () => persistState.get();
    w.__forgeBoot = { source: loaded.source, journal: !!fromJournal, generation: loaded.generation };
  }
  return database;
}

export async function migrateWithBackup(db: Db): Promise<SafeMigrateResult> {
  const sdb = db as SqlJsDb;
  return migrateSafely(db, {
    backup: async (from) => {
      const bytes = sdb.raw.export();
      if (idb) await putBackup(idb, from, bytes, `before updating from schema ${from}`);
      else memoryBackup = bytes;
    },
    restore: async (from) => {
      // Never save the half-migrated database.
      persister?.stop('migration-failed');
      if (!idb) return;
      const b = await getBackup(idb, backupKey(from));
      if (!b) throw new Error('The pre-update copy is missing.');
      await restoreSnapshot(idb, epoch, b.bytes);
    },
    before: () => persister?.pause(),
    after: (ok) => {
      if (ok) persister?.resume();
    },
  });
}

/** Saves now; resolves true when everything written so far is on disk. */
export async function flushNow(): Promise<boolean> {
  if (!persister) return persistState.get().mode !== 'memory';
  return persister.flushNow();
}

/**
 * After "Delete all data": removes the pre-update safety copies and compacts the database so
 * deleted rows don't linger in free pages of the stored file, then saves.
 */
export async function wipeLocalCopies(): Promise<void> {
  memoryBackup = null;
  clearJournal(storage);
  try {
    current?.exec('VACUUM');
  } catch {
    // VACUUM fails inside a transaction; the next delete-all will compact
  }
  if (idb) await deleteBackups(idb).catch(() => {});
  await persister?.flushNow();
}

export async function listDbBackups(): Promise<BackupInfo[]> {
  return idb ? listBackups(idb) : [];
}

/** The raw SQLite file: the live database when open, otherwise what is stored (or the newest backup). */
export async function readRawDatabase(): Promise<Uint8Array | null> {
  if (current) {
    try {
      return current.raw.export();
    } catch {
      // fall through to storage
    }
  }
  if (!idb) {
    try {
      idb = await openIdb();
    } catch {
      return memoryBackup;
    }
  }
  const snap = await readSnapshot(idb).catch(() => null);
  if (snap) return snap;
  const backups = await listBackups(idb).catch(() => []);
  for (const b of backups) {
    const rec = await getBackup(idb, b.key).catch(() => null);
    if (rec?.bytes) return rec.bytes;
  }
  return memoryBackup;
}

export async function exportDbFile(): Promise<Uint8Array> {
  const bytes = await readRawDatabase();
  if (!bytes) throw new Error('No database to export');
  return bytes;
}
