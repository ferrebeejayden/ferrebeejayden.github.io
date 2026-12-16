import { useCallback, useMemo, useSyncExternalStore, type DependencyList } from 'react';

import { subscribe, tableVersion } from '@/db/bus';
import { db, hasDb } from '@/db/driver';

/**
 * Reads shared between components within one task. A screen renders many components that read
 * the same thing (preferences 9 times when Training opens, the active plan in three places); a
 * read with no dependencies through the same function and tables runs once per render pass and
 * the components share the result. Entries are keyed by the database and the tables' versions,
 * and the whole cache is dropped once the task ends, so a write that forgot to emit can never
 * serve a stale value for longer than the render pass that was already reading.
 */
let shared: Map<unknown, Map<string, unknown>> | null = null;
let sharedDb: unknown = null;

function sharedRead<T>(fn: () => T, key: string, owner: unknown = fn): T {
  const d = db();
  if (!shared || sharedDb !== d) {
    shared = new Map();
    sharedDb = d;
    // Dropped when the current task ends (renders, layout effects and their re-renders included).
    setTimeout(() => {
      shared = null;
      sharedDb = null;
    }, 0);
  }
  let byKey = shared.get(owner);
  if (!byKey) shared.set(owner, (byKey = new Map()));
  if (byKey.has(key)) return byKey.get(key) as T;
  const value = fn();
  byKey.set(key, value);
  return value;
}

/**
 * Runs a synchronous query and re-runs it whenever one of `tables` is written.
 * Queries are synchronous (expo-sqlite sync API / sql.js), so data is available on the
 * first render with no loading state.
 *
 * With no dependencies (a plain repository function such as getPreferences), components that
 * read the same function and tables in one render pass share one query.
 */
export function useLive<T>(fn: () => T, deps: DependencyList, tables: readonly string[]): T {
  'use no memo';
  const key = tables.join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sub = useCallback((cb: () => void) => subscribe(key.split('|'), cb), [key]);
  const version = useSyncExternalStore(
    sub,
    () => tables.reduce((n, t) => n + tableVersion(t), 0),
    () => 0,
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (hasDb() ? (deps.length ? fn() : sharedRead(fn, `${key}#${tables.map(tableVersion).join(',')}`)) : (undefined as T)), [version, key, ...deps]);
}

/**
 * useLive for a read several components make with the same arguments (this week's calendar on
 * Training is read by the week list, the week strip and the today card's "2 of 4"): `id` names
 * the read and its arguments, and components asking for the same id in one render pass share
 * one query.
 */
export function useSharedLive<T>(id: string, fn: () => T, tables: readonly string[]): T {
  'use no memo';
  const key = tables.join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sub = useCallback((cb: () => void) => subscribe(key.split('|'), cb), [key]);
  const version = useSyncExternalStore(
    sub,
    () => tables.reduce((n, t) => n + tableVersion(t), 0),
    () => 0,
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (hasDb() ? sharedRead(fn, `${key}#${tables.map(tableVersion).join(',')}`, `id:${id}`) : (undefined as T)), [version, key, id]);
}

/** Re-renders when any of the given tables change (for components doing their own reads). */
export function useTables(tables: readonly string[]): number {
  const key = tables.join('|');
  const sub = useCallback((cb: () => void) => subscribe(key.split('|'), cb), [key]);
  return useSyncExternalStore(
    sub,
    () => tables.reduce((n, t) => n + tableVersion(t), 0),
    () => 0,
  );
}
