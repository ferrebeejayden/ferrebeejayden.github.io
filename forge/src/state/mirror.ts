/**
 * Crash-safe mirror for the active workout and rest timer (web only).
 *
 * On web the SQLite database lives in memory and is flushed to IndexedDB after a short debounce
 * (~150 ms), so a tab or browser killed between a tap and that flush could lose the last change.
 * Every change is therefore mirrored twice, straight away:
 *
 *   - to localStorage, synchronously. That survives a reload, a closed tab and a renderer crash,
 *     but the browser writes localStorage to disk lazily (Chromium batches it for seconds), so
 *     when the whole browser process is killed (OS memory pressure, force-quit, power loss) the
 *     last seconds of localStorage writes are gone as well;
 *   - as a small record in its own IndexedDB database ("forge-mirror"). The write is issued in
 *     the same task as the tap, with no debounce, and is on disk a few milliseconds later, so it
 *     survives the browser process being killed.
 *
 * Start-up reads the IndexedDB copy first (`preloadMirror`) and `mirrorRead` returns whichever
 * copy is newer. On native (no localStorage, no IndexedDB) these are no-ops and SQLite alone is
 * the durable copy.
 */
export interface Mirrored<T> {
  savedAt: number;
  value: T;
}

export const MIRROR_IDB_NAME = 'forge-mirror';
const MIRROR_STORE = 'kv';

function storage(): Storage | null {
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    return ls && typeof ls.getItem === 'function' ? ls : null;
  } catch {
    return null; // Access can throw (privacy modes, sandboxed frames).
  }
}

// ───────────── IndexedDB copy ─────────────

let factoryOverride: IDBFactory | null | undefined;
let dbPromise: Promise<IDBDatabase | null> | null = null;
/** Newest known IndexedDB copy per key (null = cleared): what start-up read plus what this page wrote since. */
const durable = new Map<string, Mirrored<unknown> | null>();
/** Writes not handed to IndexedDB yet (coalesced per key while a transaction is in flight). */
const queue = new Map<string, Mirrored<unknown> | null>();
let flushing: Promise<void> | null = null;

function idbFactory(): IDBFactory | null {
  if (factoryOverride !== undefined) return factoryOverride;
  try {
    const f = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    return f && typeof f.open === 'function' ? f : null;
  } catch {
    return null;
  }
}

function openMirrorDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  const f = idbFactory();
  if (!f) return (dbPromise = Promise.resolve(null));
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const r = f.open(MIRROR_IDB_NAME, 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(MIRROR_STORE)) r.result.createObjectStore(MIRROR_STORE);
      };
      r.onsuccess = () => {
        const d = r.result;
        // Another tab deleting or upgrading the database: let go, reopen on the next write.
        d.onversionchange = () => {
          d.close();
          dbPromise = null;
        };
        resolve(d);
      };
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function parseDoc(raw: unknown): Mirrored<unknown> | null {
  if (typeof raw !== 'string') return null;
  try {
    const v = JSON.parse(raw) as Mirrored<unknown>;
    return v && typeof v.savedAt === 'number' ? v : null;
  } catch {
    return null;
  }
}

async function pump(): Promise<void> {
  const d = await openMirrorDb();
  while (queue.size) {
    const batch = [...queue];
    queue.clear();
    if (!d) return; // no IndexedDB here: localStorage is the only mirror
    await new Promise<void>((resolve) => {
      try {
        const tx = d.transaction(MIRROR_STORE, 'readwrite');
        const store = tx.objectStore(MIRROR_STORE);
        for (const [k, v] of batch) {
          if (v) store.put(JSON.stringify(v), k);
          else store.delete(k);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
        (tx as IDBTransaction & { commit?: () => void }).commit?.();
      } catch {
        resolve(); // quota, closed connection: the localStorage copy still exists
      }
    });
  }
}

function kick() {
  if (flushing) return;
  flushing = pump().finally(() => {
    flushing = null;
    if (queue.size) kick();
  });
}

function durableWrite(key: string, doc: Mirrored<unknown> | null) {
  if (!idbFactory()) return;
  durable.set(key, doc);
  queue.set(key, doc);
  kick();
}

/**
 * Reads the IndexedDB copy of `keys` so `mirrorRead` can use it. Call once at start-up, before
 * restoring the workout. Never waits longer than `timeoutMs` (a broken IndexedDB must not keep
 * the app from starting; the localStorage copy and the database are still there).
 */
export async function preloadMirror(keys: string[], timeoutMs = 2000): Promise<void> {
  if (!idbFactory()) return;
  const read = (async () => {
    const d = await openMirrorDb();
    if (!d) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = d.transaction(MIRROR_STORE, 'readonly');
        const store = tx.objectStore(MIRROR_STORE);
        for (const k of keys) {
          const r = store.get(k);
          r.onsuccess = () => {
            // A write made while this read was pending is newer than what is stored.
            if (!durable.has(k)) durable.set(k, parseDoc(r.result));
          };
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([read, new Promise<void>((r) => (timer = setTimeout(r, timeoutMs)))]);
  clearTimeout(timer);
}

/** Resolves once every mirror write made so far has been handed to IndexedDB and settled. */
export async function mirrorSettled(): Promise<void> {
  while (flushing) await flushing;
}

/** Test hooks: use another IndexedDB factory (null = none), and forget in-memory state as a killed page would. */
export function __setMirrorIdbForTests(factory: IDBFactory | null | undefined): void {
  factoryOverride = factory;
  dbPromise = null;
  durable.clear();
  queue.clear();
  flushing = null;
}

// ───────────── API ─────────────

export const hasMirror = () => storage() != null || idbFactory() != null;

export function mirrorWrite<T>(key: string, value: T, at = Date.now()): void {
  const doc: Mirrored<T> = { savedAt: at, value };
  const ls = storage();
  if (ls) {
    try {
      ls.setItem(key, JSON.stringify(doc));
    } catch {
      // Quota exceeded or storage disabled: the IndexedDB and database copies still exist.
    }
  }
  durableWrite(key, doc);
}

function readLocal<T>(key: string): Mirrored<T> | null {
  const ls = storage();
  if (!ls) return null;
  try {
    const raw = ls.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Mirrored<T>;
    return v && typeof v.savedAt === 'number' ? v : null;
  } catch {
    return null;
  }
}

/** The newer of the localStorage and IndexedDB copies (see preloadMirror). */
export function mirrorRead<T>(key: string): Mirrored<T> | null {
  const local = readLocal<T>(key);
  const fromIdb = (durable.get(key) ?? null) as Mirrored<T> | null;
  if (!fromIdb) return local;
  if (!local) return fromIdb;
  return fromIdb.savedAt > local.savedAt ? fromIdb : local;
}

export function mirrorClear(key: string): void {
  try {
    storage()?.removeItem(key);
  } catch {
    // ignore
  }
  durableWrite(key, null);
}
