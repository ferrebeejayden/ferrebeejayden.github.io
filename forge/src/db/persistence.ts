/**
 * App-wide persistence status (web: IndexedDB saves; native: always 'native'). Screens and
 * banners subscribe to it; `src/db/open.web.ts` updates it.
 */
import { useSyncExternalStore } from 'react';

import { PersistStateStore, type PersistState } from './persister';
import { writerLock, type WriterState } from './writerLock';

export const persistState = new PersistStateStore();

export function usePersistState(): PersistState {
  return useSyncExternalStore(persistState.subscribe, persistState.get, persistState.get);
}

export function useWriterState(): WriterState {
  const lock = writerLock();
  return useSyncExternalStore(lock.subscribe, lock.get, lock.get);
}
