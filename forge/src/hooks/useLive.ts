import { useCallback, useMemo, useSyncExternalStore, type DependencyList } from 'react';

import { subscribe, tableVersion } from '@/db/bus';
import { hasDb } from '@/db/driver';

/**
 * Runs a synchronous query and re-runs it whenever one of `tables` is written.
 * Queries are synchronous (expo-sqlite sync API / sql.js), so data is available on the
 * first render with no loading state.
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
  return useMemo(() => (hasDb() ? fn() : (undefined as T)), [version, key, ...deps]);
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
