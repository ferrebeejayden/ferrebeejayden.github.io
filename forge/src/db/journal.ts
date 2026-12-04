/**
 * Last-moment save journal for the web database.
 *
 * Measured in Chromium (docs/qa/findings-pwa.md): an IndexedDB transaction started from
 * `pagehide` is discarded when the page is reloaded, navigated away or closed, whatever pattern
 * is used (even with `IDBTransaction.commit()`); one started from `beforeunload` survives a
 * reload or navigation. localStorage, on the other hand, is written synchronously. So when the page is hidden or unloads with changes that aren't committed
 * to IndexedDB yet, the chunks that differ are also written here. The next start applies
 * them, but only if the stored snapshot is exactly one this tab could have left behind.
 *
 * The journal holds X's content for every chunk that differs between X (the latest state) and
 * ANY snapshot that may end up stored: the last committed one or any save still in flight.
 * Applied on top of whichever of those is stored, it gives exactly X. Which ones qualify is
 * pinned by epoch (same tab) and generation range.
 */
import { CHUNK_SIZE, diffChunks, isSqliteFile } from './webStore';

export const JOURNAL_KEY = 'forge.db.journal';
/**
 * Above this many changed bytes the journal is skipped (localStorage holds about 5 M
 * characters per site, and base64 adds a third); the IndexedDB save still runs.
 */
export const JOURNAL_MAX_BYTES = 1536 * 1024;

export interface JournalRecord {
  v: 1;
  epoch: number;
  /** Stored generations the journal may be applied on: [minGeneration, maxGeneration]. */
  minGeneration: number;
  maxGeneration: number;
  size: number;
  chunkSize: number;
  /** chunk index → bytes, base64 */
  chunks: Record<string, string>;
  savedAt: number;
}

export interface UnsavedState {
  /** The latest state of the database. */
  bytes: Uint8Array;
  /** Generation of the last committed snapshot. */
  minGeneration: number;
  /** The last committed snapshot followed by every save still in flight (null = nothing stored). */
  candidates: (Uint8Array | null)[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function encodeLatin1(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192) as unknown as number[]);
  return s;
}

export function decodeLatin1(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

// base64, so JSON doesn't escape control bytes (SQLite pages are full of zeros).
export const encodeChunk = (bytes: Uint8Array) => btoa(encodeLatin1(bytes));
export const decodeChunk = (s: string) => decodeLatin1(atob(s));

export function buildJournal(u: UnsavedState, epoch: number, opts: { chunkSize?: number; maxBytes?: number; now?: number } = {}): JournalRecord | null {
  const chunkSize = opts.chunkSize ?? CHUNK_SIZE;
  const need = new Set<number>();
  for (const c of u.candidates) for (const i of diffChunks(c, u.bytes, chunkSize)) need.add(i);
  if (need.size === 0) return null;
  if (need.size * chunkSize > (opts.maxBytes ?? JOURNAL_MAX_BYTES)) return null;
  const chunks: Record<string, string> = {};
  for (const i of [...need].sort((a, b) => a - b)) chunks[i] = encodeChunk(u.bytes.subarray(i * chunkSize, Math.min((i + 1) * chunkSize, u.bytes.length)));
  return { v: 1, epoch, minGeneration: u.minGeneration, maxGeneration: u.minGeneration + u.candidates.length - 1, size: u.bytes.length, chunkSize, chunks, savedAt: opts.now ?? Date.now() };
}

/**
 * The database the journal describes, or null when it doesn't apply to what is stored:
 * `stored` must be the snapshot left by the same tab (epoch) at a generation in range.
 */
export function applyJournal(stored: { bytes: Uint8Array | null; generation: number; epoch: number }, j: JournalRecord | null): Uint8Array | null {
  if (!j || j.v !== 1 || j.epoch !== stored.epoch || stored.generation < j.minGeneration || stored.generation > j.maxGeneration) return null;
  if (!Number.isInteger(j.size) || j.size <= 0 || !Number.isInteger(j.chunkSize) || j.chunkSize <= 0) return null;
  const out = new Uint8Array(j.size);
  const base = stored.bytes;
  if (base) out.set(base.subarray(0, Math.min(base.length, j.size)));
  const count = Math.ceil(j.size / j.chunkSize);
  for (let i = 0; i < count; i++) {
    const start = i * j.chunkSize;
    const len = Math.min(j.chunkSize, j.size - start);
    const enc = j.chunks[i];
    if (enc == null) {
      // Not in the journal = unchanged, so the stored snapshot must cover it completely.
      if (!base || base.length < start + len) return null;
      continue;
    }
    let chunk: Uint8Array;
    try {
      chunk = decodeChunk(enc);
    } catch {
      return null;
    }
    if (chunk.length !== len) return null;
    out.set(chunk, start);
  }
  return isSqliteFile(out) ? out : null;
}

export function readJournal(s: StorageLike | null): JournalRecord | null {
  try {
    const raw = s?.getItem(JOURNAL_KEY);
    return raw ? (JSON.parse(raw) as JournalRecord) : null;
  } catch {
    return null;
  }
}

/**
 * Synchronous by design. False when the browser refused (quota, storage blocked). An older
 * journal left in place is still safe: it either applies (to a state no newer than its own) or
 * its generation range no longer matches.
 */
export function writeJournal(s: StorageLike | null, j: JournalRecord): boolean {
  if (!s) return false;
  try {
    s.setItem(JOURNAL_KEY, JSON.stringify(j));
    return true;
  } catch {
    return false;
  }
}

export function clearJournal(s: StorageLike | null): void {
  try {
    s?.removeItem(JOURNAL_KEY);
  } catch {
    // storage blocked
  }
}

export function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
