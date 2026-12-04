/**
 * Web: loads the code of the most-used screens while the app is idle after start-up.
 *
 * expo-router puts every screen in its own chunk. The first time a screen whose chunk isn't
 * loaded yet is opened, it suspends, and React keeps the loading fallback up for at least
 * 300 ms before revealing it, so the first visit to each tab took ~0.4 s even with the file in
 * the cache. Once a chunk is loaded expo-router renders the screen synchronously. The PWA's
 * service worker already holds these files, so this normally costs no download. Skipped when
 * the browser asks to save data.
 */
export const PRELOADED_ROUTES: readonly (() => Promise<unknown>)[] = [
  () => import('@/app/(tabs)/training'),
  () => import('@/app/(tabs)/nutrition'),
  () => import('@/app/(tabs)/health'),
  () => import('@/app/(tabs)/profile'),
  () => import('@/app/history/index'),
  () => import('@/app/exercises/index'),
  () => import('@/app/progress/index'),
  () => import('@/app/body/weight'),
  () => import('@/app/workout/index'),
];

type Idle = (cb: () => void) => void;

const browserIdle: Idle = (cb) => {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(cb, { timeout: 1000 });
  else setTimeout(cb, 50);
};

let started = false;

/** Loads the chunks one at a time, each in an idle period, so start-up work is never delayed. */
export function preloadRoutes(loaders: readonly (() => Promise<unknown>)[] = PRELOADED_ROUTES, idle: Idle = browserIdle): Promise<void> {
  if (started) return Promise.resolve();
  started = true;
  const conn = (globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection;
  if (conn?.saveData) return Promise.resolve();
  return new Promise((resolve) => {
    let i = 0;
    const next = () => {
      if (i >= loaders.length) return resolve();
      const load = loaders[i++];
      load()
        .catch(() => {}) // offline and not cached: the screen loads on demand as before
        .finally(() => idle(next));
    };
    idle(next);
  });
}

/** Tests only. */
export function resetPreloadRoutes(): void {
  started = false;
}
