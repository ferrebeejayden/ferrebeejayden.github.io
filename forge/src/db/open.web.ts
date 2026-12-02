/**
 * Web database bootstrap: sql.js (inline WASM build, no extra asset loading) persisted to
 * IndexedDB. Writes are flushed with a short debounce and on page hide.
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — no type declarations for the inline build path
import initSqlJs from 'sql.js/dist/sql-wasm-inline.js';
import type { SqlJsStatic } from 'sql.js';

import type { Db } from './driver';
import { createSqlJsDb } from './sqljs';

export const DB_NAME = 'forge.db';
const IDB_NAME = 'forge';
const STORE = 'files';

function idb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function loadBytes(): Promise<Uint8Array | null> {
  const d = await idb();
  if (!d) return null;
  return new Promise((resolve) => {
    try {
      const r = d.transaction(STORE, 'readonly').objectStore(STORE).get(DB_NAME);
      r.onsuccess = () => resolve((r.result as Uint8Array | undefined) ?? null);
      r.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveBytes(bytes: Uint8Array): Promise<void> {
  const d = await idb();
  if (!d) return;
  await new Promise<void>((resolve) => {
    try {
      const t = d.transaction(STORE, 'readwrite');
      t.objectStore(STORE).put(bytes, DB_NAME);
      t.oncomplete = () => resolve();
      t.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

let flushTimer: ReturnType<typeof setTimeout> | null = null;

export async function openAppDb(): Promise<Db> {
  const SQL = (await (initSqlJs as (cfg?: object) => Promise<SqlJsStatic>)()) as SqlJsStatic;
  const bytes = await loadBytes();
  const database = createSqlJsDb(SQL, bytes);
  const flush = () => {
    flushTimer = null;
    void saveBytes(database.raw.export());
  };
  const schedule = () => {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 400);
  };
  // Persist after every statement that writes; sql.js has no hooks so we wrap run/exec.
  const run = database.run.bind(database);
  const exec = database.exec.bind(database);
  database.run = (s, p) => {
    const r = run(s, p);
    schedule();
    return r;
  };
  database.exec = (s) => {
    exec(s);
    schedule();
  };
  database.onWrite = schedule;
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => flushTimer && flush());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && flushTimer) flush();
    });
  }
  return database;
}

export async function exportDbFile(): Promise<Uint8Array> {
  throw new Error('Use JSON backup on web');
}
