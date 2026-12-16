/**
 * Where the "Undo restore" copy is kept on the web: one string in its own IndexedDB database
 * ("forge-snapshots"), separate from the app database so a large copy never slows saving. Only
 * the latest copy is kept. Same export as snapshotStore.ts (native).
 */
import type { SnapshotStore } from './restoreSafety';

const IDB_NAME = 'forge-snapshots';
const STORE = 'snapshots';
const KEY = 'last-restore';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('This browser has no IndexedDB storage.'));
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open storage for the undo copy.'));
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const r = fn(t.objectStore(STORE));
      let value: T | undefined;
      if (r) r.onsuccess = () => (value = r.result);
      t.oncomplete = () => resolve(value);
      t.onerror = () => reject(t.error ?? new Error('Could not save the undo copy.'));
      t.onabort = () => reject(t.error ?? new Error('Could not save the undo copy (storage may be full).'));
    });
  } finally {
    d.close();
  }
}

export const snapshotStore: SnapshotStore = {
  async save(text) {
    await run('readwrite', (s) => s.put(text, KEY));
  },
  async load() {
    const v = await run<unknown>('readonly', (s) => s.get(KEY));
    return typeof v === 'string' ? v : null;
  },
  async clear() {
    await run('readwrite', (s) => s.delete(KEY));
  },
  async freeBytes() {
    try {
      const est = await navigator.storage?.estimate?.();
      if (!est || est.quota == null || est.usage == null) return null;
      return Math.max(0, est.quota - est.usage);
    } catch {
      return null;
    }
  },
};
