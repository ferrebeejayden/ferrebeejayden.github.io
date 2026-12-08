/**
 * The first computation waits for the first paint: not ready until warmProgression's task has
 * run, then ready once, with every listener told; repeated calls schedule it once; the sync
 * after start-up marks it ready too.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { lastProgression, progressionReady, resetProgressionCache, subscribeProgressionReady, warmProgression } from '@/features/progression/state';

describe('the first progression computation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetProgressionCache();
  });
  afterEach(() => {
    resetProgressionCache();
    vi.useRealTimers();
  });

  it('runs after a paint, once, and tells every listener', () => {
    const heard = vi.fn();
    const off = subscribeProgressionReady(heard);
    expect(progressionReady()).toBe(false);
    warmProgression();
    warmProgression();
    expect(progressionReady()).toBe(false);
    vi.runAllTimers();
    expect(progressionReady()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    warmProgression();
    vi.runAllTimers();
    expect(heard).toHaveBeenCalledTimes(1);
    off();
  });

  it('has nothing to keep showing before anything was computed', () => {
    expect(lastProgression()).toBeNull();
  });
});
