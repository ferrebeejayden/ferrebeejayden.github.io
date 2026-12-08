/**
 * Hooks for the game screen: whether it is actually visible (so games do no work otherwise),
 * a rest-timer clock that redraws once per displayed second, keys on the web, and an interval
 * that only runs while enabled.
 */
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import type { TimerState } from '@/core/training/timer';

import { nextTickMs } from './gate';

function pageVisible(): boolean {
  if (Platform.OS === 'web' && typeof document !== 'undefined') return document.visibilityState !== 'hidden';
  return AppState.currentState == null || AppState.currentState === 'active';
}

/**
 * The game screen is on top and the app is in the foreground: false when another screen is
 * pushed over it, the tab or app is in the background (`document.visibilityState` on web,
 * AppState on iOS and Android) or the phone is locked.
 */
export function useGameVisible(): boolean {
  const focused = useIsFocused();
  const [shown, setShown] = useState(pageVisible);
  useEffect(() => {
    const update = () => setShown(pageVisible());
    const sub = AppState.addEventListener('change', update);
    const doc = Platform.OS === 'web' && typeof document !== 'undefined' ? document : null;
    doc?.addEventListener('visibilitychange', update);
    update();
    return () => {
      sub.remove();
      doc?.removeEventListener('visibilitychange', update);
    };
  }, []);
  return focused && shown;
}

/**
 * Current time for the rest countdown, refreshed just after each change of the displayed second
 * (never on a fast interval), and not at all while paused, finished without count-up, or hidden.
 */
export function useRestNow(timer: TimerState | null, countUp: boolean, enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    let id: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const n = Date.now();
      setNow(n);
      const ms = nextTickMs(timer, n, countUp);
      if (ms != null) id = setTimeout(tick, ms);
    };
    tick();
    return () => clearTimeout(id);
  }, [timer, countUp, enabled]);
  return now;
}

/** Calls `fn` every `ms` while `enabled` (the latest `fn`, without restarting the interval). */
export function useInterval(fn: () => void, ms: number, enabled: boolean): void {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms, enabled]);
}

/** Web keyboard: `onKey` gets each keydown while `enabled` (returns true when it handled the key). */
export function useKeys(onKey: (key: string) => boolean, enabled: boolean): void {
  const ref = useRef(onKey);
  useEffect(() => {
    ref.current = onKey;
  });
  useEffect(() => {
    if (!enabled || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handler = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (ref.current(e.key)) e.preventDefault();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [enabled]);
}

/** Monotonic milliseconds for reaction timing. */
export const monotonicNow = (): number => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
