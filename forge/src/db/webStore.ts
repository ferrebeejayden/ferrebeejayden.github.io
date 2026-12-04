/**
 * IndexedDB storage for the web database (sql.js keeps SQLite in memory; this file is where
 * the bytes live between visits).
 *
 * Layout, all in the object store `files` of the IndexedDB database `forge`:
 *   db:meta            { format, epoch, generation, size, chunkSize, chunks, savedAt, userVersion }
 *   db:chunk:000000…   the SQLite file split into 64 KiB chunks
 *   backup:v<N>        full copy taken before migrating away from schema version N
 *   backup:legacy      the pre-chunk single-value copy, kept once after conversion
 *   forge.db           legacy single value written by builds before the PWA work
 *
 * Guarantees:
 *   - Atomic: every save is ONE readwrite transaction that writes the changed chunks and the
 *     meta row together. IndexedDB commits all of it or none of it, so a crash, a closed tab or
 *     a quota error leaves the previous complete snapshot in place.
 *   - Incremental: only chunks whose bytes changed are written (a logged set touches a few
 *     pages), so a save costs roughly the same on a 30 MB database as on a 1 MB one.
 *   - Fenced: each tab that opens the database for writing bumps `epoch`. A save checks the
 *     epoch and the generation it was diffed against inside its transaction and aborts if
 *     another tab took over or a previous save failed, so a stale tab can never overwrite
 *     newer data and a chunk diff is never applied to the wrong base.
 */

export const IDB_NAME = 'forge';
export const STORE = 'files';
export const LEGACY_KEY = 'forge.db';
export const META_KEY = 'db:meta';
export const CHUNK_PREFIX = 'db:chunk:';
export const BACKUP_PREFIX = 'backup:';
export const CHUNK_SIZE = 64 * 1024;
/** How many pre-migration backups to keep (oldest are pruned). */
export const KEEP_BACKUPS = 3;

export interface SnapshotMeta {
  format: 2;
  epoch: number;
  generation: number;
  size: number;
  chunkSize: number;
  chunks: number;
  savedAt: number;
  userVersion?: number;
}

export interface BackupRecord {
  bytes: Uint8Array;
  savedAt: number;
  userVersion: number | null;
  reason: string;
}

export type StoreErrorKind = 'quota' | 'superseded' | 'conflict' | 'unavailable' | 'corrupt' | 'unknown';

export class StoreError extends Error {
  readonly kind: StoreErrorKind;
  readonly cause?: unknown;
  constructor(kind: StoreErrorKind, message: string, cause?: unknown) {
    super(message);
    this.name = 'StoreError';
    this.kind = kind;
    this.cause = cause;
  }
}

export function classifyError(e: unknown): StoreErrorKind {
  if (e instanceof StoreError) return e.kind;
  const name = (e as { name?: string } | null)?.name ?? '';
  const msg = String((e as { message?: string } | null)?.message ?? e ?? '');
  if (name === 'QuotaExceededError' || /quota|disk is full|no space|not enough space/i.test(msg)) return 'quota';
  if (name === 'InvalidStateError' || name === 'NotFoundError') return 'unavailable';
  return 'unknown';
}

export const chunkKey = (i: number) => CHUNK_PREFIX + String(i).padStart(6, '0');
const CHUNK_RANGE_END = CHUNK_PREFIX + '￿';
export const backupKey = (v: number | 'legacy') => `${BACKUP_PREFIX}${v === 'legacy' ? 'legacy' : 'v' + v}`;

const SQLITE_MAGIC = 'SQLite format 3\u0000';
export function isSqliteFile(bytes: Uint8Array | null | undefined): bytes is Uint8Array {
  if (!bytes || bytes.length < 512 || bytes.length % 512 !== 0) return false;
  for (let i = 0; i < SQLITE_MAGIC.length; i++) if (bytes[i] !== SQLITE_MAGIC.charCodeAt(i)) return false;
  return true;
}

/** Reads `user_version` from the SQLite header (bytes 60-63, big-endian). */
export function headerUserVersion(bytes: Uint8Array): number {
  return ((bytes[60] << 24) | (bytes[61] << 16) | (bytes[62] << 8) | bytes[63]) >>> 0;
}

/** Indices of chunks that differ between `prev` and `next` (or all of them when prev is null). */
export function diffChunks(prev: Uint8Array | null, next: Uint8Array, chunkSize = CHUNK_SIZE): number[] {
  const count = Math.ceil(next.length / chunkSize);
  const out: number[] = [];
  const aligned = !!prev && prev.byteOffset % 4 === 0 && next.byteOffset % 4 === 0 && chunkSize % 4 === 0;
  const p32 = aligned && prev ? new Int32Array(prev.buffer, prev.byteOffset, prev.length >> 2) : null;
  const n32 = aligned ? new Int32Array(next.buffer, next.byteOffset, next.length >> 2) : null;
  for (let i = 0; i < count; i++) {
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, next.length);
    if (!prev || Math.min(start + chunkSize, prev.length) !== end) {
      out.push(i); // new chunk, or its length changed (the file grew or shrank)
      continue;
    }
    let k = start;
    let differs = false;
    if (p32 && n32) {
      const e = end >> 2;
      for (let w = start >> 2; w < e; w++)
        if (p32[w] !== n32[w]) {
          differs = true;
          break;
        }
      k = e << 2;
    }
    for (; !differs && k < end; k++) if (prev[k] !== next[k]) differs = true;
    if (differs) out.push(i);
  }
  return out;
}

export function openIdb(factory: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!factory) return reject(new StoreError('unavailable', 'IndexedDB is not available in this browser.'));
    let req: IDBOpenDBRequest;
    try {
      req = factory.open(IDB_NAME, 1);
    } catch (e) {
      return reject(new StoreError('unavailable', 'IndexedDB could not be opened.', e));
    }
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new StoreError('unavailable', req.error?.message ?? 'IndexedDB could not be opened.', req.error));
  });
}

function txDone(tx: IDBTransaction, abortedBy: () => StoreError | null): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    // Request errors bubble to the transaction and abort it; onabort reports them.
    tx.onabort = () => {
      const own = abortedBy();
      if (own) return reject(own);
      const err = tx.error;
      reject(new StoreError(classifyError(err), err?.message || 'The browser did not save the data.', err));
    };
  });
}

function assemble(keys: IDBValidKey[], values: unknown[], meta: SnapshotMeta): Uint8Array | null {
  if (meta.format !== 2 || !Number.isInteger(meta.size) || meta.size <= 0 || meta.chunks !== Math.ceil(meta.size / meta.chunkSize)) return null;
  const out = new Uint8Array(meta.size);
  let filled = 0;
  for (let i = 0; i < keys.length; i++) {
    const idx = Number(String(keys[i]).slice(CHUNK_PREFIX.length));
    if (!Number.isInteger(idx) || idx >= meta.chunks) continue; // leftovers beyond the end are ignored
    const v = values[i];
    const chunk = v instanceof Uint8Array ? v : v instanceof ArrayBuffer ? new Uint8Array(v) : null;
    const start = idx * meta.chunkSize;
    if (!chunk || chunk.length !== Math.min(meta.chunkSize, meta.size - start)) return null;
    out.set(chunk, start);
    filled++;
  }
  return filled === meta.chunks ? out : null;
}

export interface LoadResult {
  bytes: Uint8Array | null;
  epoch: number;
  generation: number;
  source: 'snapshot' | 'legacy' | 'backup' | 'empty';
  /** Epoch of the tab that owned the data before this claim (0 = none). */
  previousEpoch: number;
  /** Set when the main snapshot was unreadable and a backup was used instead. */
  recoveredFrom?: string;
}

/**
 * Claims the database for this tab (bumps `epoch`, fencing out older tabs) and reads the
 * latest complete snapshot in the same transaction. Converts the legacy single-value format.
 * Throws StoreError('corrupt') rather than starting empty when stored data can't be read.
 */
export async function claimAndLoad(d: IDBDatabase, now = Date.now()): Promise<LoadResult> {
  let result: Omit<LoadResult, 'previousEpoch'> | null = null;
  let unreadable = false;
  let claimed = 1;
  let backupKeys: IDBValidKey[] = [];
  const tx = d.transaction(STORE, 'readwrite');
  const st = tx.objectStore(STORE);
  const done = txDone(tx, () => (unreadable ? new StoreError('corrupt', 'Saved data could not be read.') : null));
  // Requests on one store complete in the order they were issued, so the last callback sees
  // every result and can write synchronously while the transaction is still active.
  const rMeta = st.get(META_KEY) as IDBRequest<SnapshotMeta | undefined>;
  const rKeys = st.getAllKeys(IDBKeyRange.bound(CHUNK_PREFIX, CHUNK_RANGE_END));
  const rVals = st.getAll(IDBKeyRange.bound(CHUNK_PREFIX, CHUNK_RANGE_END));
  const rLegacy = st.get(LEGACY_KEY) as IDBRequest<Uint8Array | ArrayBuffer | undefined>;
  const rBackups = st.getAllKeys(IDBKeyRange.bound(BACKUP_PREFIX, BACKUP_PREFIX + '￿'));
  rBackups.onsuccess = () => {
    backupKeys = rBackups.result;
    const meta = rMeta.result;
    const epoch = (claimed = (meta?.epoch ?? 0) + 1);
    const raw = rLegacy.result;
    const legacy = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
    if (meta && meta.chunks > 0) {
      const bytes = assemble(rKeys.result, rVals.result, meta);
      if (bytes && isSqliteFile(bytes)) {
        st.put({ ...meta, epoch } satisfies SnapshotMeta, META_KEY);
        result = { bytes, epoch, generation: meta.generation, source: 'snapshot' };
      } else {
        unreadable = true;
        tx.abort();
      }
    } else if (legacy && isSqliteFile(legacy)) {
      // One-time conversion from the single-value format; the original is kept as a backup.
      const count = Math.ceil(legacy.length / CHUNK_SIZE);
      for (let i = 0; i < count; i++) st.put(legacy.slice(i * CHUNK_SIZE, Math.min((i + 1) * CHUNK_SIZE, legacy.length)), chunkKey(i));
      const generation = (meta?.generation ?? 0) + 1;
      st.put({ format: 2, epoch, generation, size: legacy.length, chunkSize: CHUNK_SIZE, chunks: count, savedAt: now, userVersion: headerUserVersion(legacy) } satisfies SnapshotMeta, META_KEY);
      st.put({ bytes: legacy, savedAt: now, userVersion: headerUserVersion(legacy), reason: 'converted from single-value storage' } satisfies BackupRecord, backupKey('legacy'));
      st.delete(LEGACY_KEY);
      result = { bytes: legacy, epoch, generation, source: 'legacy' };
    } else if (legacy) {
      unreadable = true;
      tx.abort();
    } else {
      st.put({ format: 2, generation: 0, size: 0, chunkSize: CHUNK_SIZE, chunks: 0, savedAt: now, ...meta, epoch } satisfies SnapshotMeta, META_KEY);
      result = { bytes: null, epoch, generation: meta?.generation ?? 0, source: 'empty' };
    }
  };
  try {
    await done;
  } catch (e) {
    if (!unreadable) throw e;
  }
  const loaded = result as Omit<LoadResult, 'previousEpoch'> | null; // assigned in the callback above
  if (loaded) return { ...loaded, previousEpoch: claimed - 1 };
  // Should never happen (saves are atomic). Fall back to the newest backup, never to empty.
  const fallback = await newestBackup(d, backupKeys);
  if (!fallback) throw new StoreError('corrupt', 'Saved data on this device could not be read and no backup was found. Nothing was deleted.');
  const restored = await restoreSnapshot(d, claimed, fallback.bytes, { force: true, now });
  return { bytes: fallback.bytes, epoch: claimed, generation: restored.generation, source: 'backup', previousEpoch: claimed - 1, recoveredFrom: fallback.key };
}

export interface WriteArgs {
  epoch: number;
  bytes: Uint8Array;
  /** Bytes of the snapshot this one was diffed against; null = full rewrite. */
  base: Uint8Array | null;
  /** Generation `base` was saved as; checked inside the transaction (ignored for full rewrites). */
  baseGeneration: number | null;
  /** Chunk indices to write; computed from base when omitted. */
  changed?: number[];
  userVersion?: number;
  now?: number;
}

export interface WriteResult {
  generation: number;
  chunksWritten: number;
  bytesWritten: number;
}

/** Saves a snapshot atomically (changed chunks + meta in one transaction). */
export function writeSnapshot(d: IDBDatabase, a: WriteArgs): Promise<WriteResult> {
  const changed = a.changed ?? diffChunks(a.base, a.bytes);
  const count = Math.ceil(a.bytes.length / CHUNK_SIZE);
  let ownAbort: StoreError | null = null;
  let result: WriteResult = { generation: 0, chunksWritten: 0, bytesWritten: 0 };
  let tx: IDBTransaction;
  try {
    tx = d.transaction(STORE, 'readwrite');
  } catch (e) {
    return Promise.reject(new StoreError(classifyError(e), 'Could not start saving.', e));
  }
  const done = txDone(tx, () => ownAbort);
  const st = tx.objectStore(STORE);
  const metaReq = st.get(META_KEY) as IDBRequest<SnapshotMeta | undefined>;
  metaReq.onsuccess = () => {
    const cur = metaReq.result;
    if (cur && cur.epoch !== a.epoch) {
      ownAbort = new StoreError('superseded', 'Forge was opened in another tab or window.');
      tx.abort();
      return;
    }
    if (a.base && (cur?.generation ?? 0) !== a.baseGeneration) {
      ownAbort = new StoreError('conflict', 'An earlier save did not complete.');
      tx.abort();
      return;
    }
    try {
      let bytesWritten = 0;
      for (const i of changed) {
        // slice() copies just this chunk; a subarray would make IndexedDB clone the whole buffer.
        const chunk = a.bytes.slice(i * CHUNK_SIZE, Math.min((i + 1) * CHUNK_SIZE, a.bytes.length));
        bytesWritten += chunk.length;
        st.put(chunk, chunkKey(i));
      }
      if (!a.base || (cur && cur.chunks > count)) st.delete(IDBKeyRange.bound(chunkKey(count), CHUNK_RANGE_END));
      const generation = (cur?.generation ?? 0) + 1;
      st.put({ format: 2, epoch: a.epoch, generation, size: a.bytes.length, chunkSize: CHUNK_SIZE, chunks: count, savedAt: a.now ?? Date.now(), userVersion: a.userVersion } satisfies SnapshotMeta, META_KEY);
      result = { generation, chunksWritten: changed.length, bytesWritten };
    } catch (e) {
      // A synchronous failure part-way (out of memory, quota, clone error): undo every put above.
      ownAbort = new StoreError(classifyError(e), (e as Error)?.message || 'The browser did not save the data.', e);
      tx.abort();
    }
  };
  return done.then(() => result);
}

/** Full rewrite of the main snapshot (used to restore a backup). `force` reclaims the epoch first. */
export async function restoreSnapshot(d: IDBDatabase, epoch: number, bytes: Uint8Array, opts: { force?: boolean; now?: number } = {}): Promise<WriteResult> {
  if (opts.force) {
    const tx = d.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    const r = st.get(META_KEY) as IDBRequest<SnapshotMeta | undefined>;
    r.onsuccess = () => st.put({ format: 2, generation: 0, size: 0, chunkSize: CHUNK_SIZE, chunks: 0, savedAt: opts.now ?? Date.now(), ...r.result, epoch } satisfies SnapshotMeta, META_KEY);
    await txDone(tx, () => null);
  }
  return writeSnapshot(d, { epoch, bytes, base: null, baseGeneration: null, userVersion: headerUserVersion(bytes), now: opts.now });
}

/** Stores a full copy taken before a migration from `userVersion`, pruning old backups. */
export async function putBackup(d: IDBDatabase, userVersion: number, bytes: Uint8Array, reason: string, now = Date.now()): Promise<void> {
  const tx = d.transaction(STORE, 'readwrite');
  const st = tx.objectStore(STORE);
  const done = txDone(tx, () => null);
  st.put({ bytes, savedAt: now, userVersion, reason } satisfies BackupRecord, backupKey(userVersion));
  const keysReq = st.getAllKeys(IDBKeyRange.bound(BACKUP_PREFIX + 'v', BACKUP_PREFIX + 'v￿'));
  keysReq.onsuccess = () => {
    const versions = keysReq.result
      .map((k) => Number(String(k).slice((BACKUP_PREFIX + 'v').length)))
      .filter((n) => Number.isInteger(n))
      .sort((x, y) => y - x);
    for (const v of versions.slice(KEEP_BACKUPS)) st.delete(backupKey(v));
  };
  await done;
}

/** Deletes every safety copy (used when the user deletes all their data). */
export function deleteBackups(d: IDBDatabase): Promise<void> {
  const tx = d.transaction(STORE, 'readwrite');
  const st = tx.objectStore(STORE);
  st.delete(IDBKeyRange.bound(BACKUP_PREFIX, BACKUP_PREFIX + '￿'));
  st.delete(LEGACY_KEY);
  return txDone(tx, () => null);
}

function getOne<T>(d: IDBDatabase, key: string): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(key) as IDBRequest<T | undefined>;
    r.onsuccess = () => resolve(r.result ?? null);
    r.onerror = () => reject(new StoreError(classifyError(r.error), 'Could not read saved data.', r.error));
  });
}

export const getBackup = (d: IDBDatabase, key: string) => getOne<BackupRecord>(d, key);
export const getMeta = (d: IDBDatabase) => getOne<SnapshotMeta>(d, META_KEY);

export interface BackupInfo {
  key: string;
  savedAt: number;
  userVersion: number | null;
  size: number;
  reason: string;
}

export function listBackups(d: IDBDatabase): Promise<BackupInfo[]> {
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readonly');
    const st = tx.objectStore(STORE);
    const range = IDBKeyRange.bound(BACKUP_PREFIX, BACKUP_PREFIX + '￿');
    const rk = st.getAllKeys(range);
    const rv = st.getAll(range);
    rv.onsuccess = () => {
      const vals = rv.result as BackupRecord[];
      resolve(
        rk.result
          .map((k, i) => ({ key: String(k), savedAt: vals[i]?.savedAt ?? 0, userVersion: vals[i]?.userVersion ?? null, size: vals[i]?.bytes?.length ?? 0, reason: vals[i]?.reason ?? '' }))
          .sort((x, y) => y.savedAt - x.savedAt),
      );
    };
    rv.onerror = () => reject(rv.error);
  });
}

async function newestBackup(d: IDBDatabase, keys: IDBValidKey[]): Promise<{ key: string; bytes: Uint8Array } | null> {
  const records = await Promise.all(keys.map(async (k) => ({ key: String(k), rec: await getBackup(d, String(k)).catch(() => null) })));
  const ok = records.filter((r): r is { key: string; rec: BackupRecord } => !!r.rec && isSqliteFile(r.rec.bytes)).sort((x, y) => y.rec.savedAt - x.rec.savedAt);
  return ok[0] ? { key: ok[0].key, bytes: ok[0].rec.bytes } : null;
}

/** Reads the current snapshot without claiming it (diagnostics and the raw-file download). */
export function readSnapshot(d: IDBDatabase): Promise<Uint8Array | null> {
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readonly');
    const st = tx.objectStore(STORE);
    const rMeta = st.get(META_KEY) as IDBRequest<SnapshotMeta | undefined>;
    const rKeys = st.getAllKeys(IDBKeyRange.bound(CHUNK_PREFIX, CHUNK_RANGE_END));
    const rVals = st.getAll(IDBKeyRange.bound(CHUNK_PREFIX, CHUNK_RANGE_END));
    const rLegacy = st.get(LEGACY_KEY) as IDBRequest<Uint8Array | undefined>;
    rLegacy.onsuccess = () => {
      const meta = rMeta.result;
      if (meta && meta.chunks > 0) resolve(assemble(rKeys.result, rVals.result, meta));
      else resolve(rLegacy.result ?? null);
    };
    tx.onabort = () => reject(tx.error);
  });
}
