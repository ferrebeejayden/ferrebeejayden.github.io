/**
 * The first computation waits for the first paint: not ready until warmProgression's task has
 * run, then ready once, with every listener told; repeated calls schedule it once; the catch-up
 * after start-up never runs before it, and computes it after 3 s when nothing on screen did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { lastProgression, progressionReady, resetProgressionCache, startProgression, subscribeProgressionReady, warmProgression } from '@/features/progression/state';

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

  it('the catch-up after start-up waits for the first computation, or computes it after 3 s', () => {
    const heard = vi.fn();
    const off = subscribeProgressionReady(heard);
    startProgression();
    vi.advanceTimersByTime(2900);
    expect(progressionReady()).toBe(false);
    vi.advanceTimersByTime(200);
    vi.runAllTimers();
    expect(progressionReady()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    off();
  });

  it('has nothing to keep showing before anything was computed', () => {
    expect(lastProgression()).toBeNull();
  });
});
