/**
 * Synchronous browser-storage mirror for the active workout and rest timer (web only).
 *
 * On web the SQLite database lives in memory and is flushed to IndexedDB asynchronously, so a
 * tab killed between a tap and that flush could lose the last change. localStorage writes are
 * synchronous: every change is mirrored here as well, and start-up restores whichever copy is
 * newer. On native (no localStorage) these are no-ops and SQLite alone is the durable copy.
 */
export interface Mirrored<T> {
  savedAt: number;
  value: T;
}

function storage(): Storage | null {
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    return ls && typeof ls.getItem === 'function' ? ls : null;
  } catch {
    return null; // Access can throw (privacy modes, sandboxed frames).
  }
}

export const hasMirror = () => storage() != null;

export function mirrorWrite<T>(key: string, value: T, at = Date.now()): void {
  const ls = storage();
  if (!ls) return;
  try {
    ls.setItem(key, JSON.stringify({ savedAt: at, value } satisfies Mirrored<T>));
  } catch {
    // Quota exceeded or storage disabled: the database copy still exists.
  }
}

export function mirrorRead<T>(key: string): Mirrored<T> | null {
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

export function mirrorClear(key: string): void {
  try {
    storage()?.removeItem(key);
  } catch {
    // ignore
  }
}
