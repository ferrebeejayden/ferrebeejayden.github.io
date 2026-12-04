import { afterEach, describe, expect, it } from 'vitest';

import { PRELOADED_ROUTES, preloadRoutes, resetPreloadRoutes } from '@/services/preloadRoutes.web';

const idleQueue: (() => void)[] = [];
const idle = (cb: () => void) => void idleQueue.push(cb);
/** Runs queued idle callbacks (and the promise callbacks they trigger) until none are left. */
async function drain() {
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 0));
    const cb = idleQueue.shift();
    if (!cb) return;
    cb();
  }
}

afterEach(() => {
  resetPreloadRoutes();
  idleQueue.length = 0;
});

describe('preloadRoutes (web)', () => {
  it('loads each chunk once, one per idle period, and keeps going after a failure', async () => {
    const log: string[] = [];
    const loader =
      (name: string, fail = false) =>
      () => {
        log.push(name);
        return fail ? Promise.reject(new Error('offline')) : Promise.resolve();
      };
    const done = preloadRoutes([loader('a'), loader('b', true), loader('c')], idle);
    expect(log).toEqual([]); // nothing before the app is idle
    idleQueue.shift()!();
    expect(log).toEqual(['a']);
    await drain();
    await done;
    expect(log).toEqual(['a', 'b', 'c']);
    await preloadRoutes([loader('d')], idle);
    expect(log).toEqual(['a', 'b', 'c']);
  });

  it('does nothing when the browser asks to save data', async () => {
    const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { value: { connection: { saveData: true } }, configurable: true });
    try {
      let called = 0;
      await preloadRoutes([() => (called++, Promise.resolve())], idle);
      expect(called).toBe(0);
      expect(idleQueue).toEqual([]);
    } finally {
      if (nav) Object.defineProperty(globalThis, 'navigator', nav);
      else delete (globalThis as { navigator?: unknown }).navigator;
    }
  });

  it('covers the tabs and the most-used screens', () => {
    expect(PRELOADED_ROUTES.length).toBeGreaterThanOrEqual(8);
  });
});
