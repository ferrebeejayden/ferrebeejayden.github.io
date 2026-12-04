import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

const TAG = 'active-workout';

type Sentinel = { released: boolean; release: () => Promise<void>; addEventListener?: (t: 'release', cb: () => void) => void };
type WakeLockApi = { request: (type: 'screen') => Promise<Sentinel> };

export type ScreenAwakeState = 'off' | 'on' | 'unsupported' | 'blocked';

/**
 * Keeps the screen on while a workout is open (setting "Keep screen on during workouts").
 *
 * Native: expo-keep-awake. Web: the Screen Wake Lock API, which browsers release whenever the
 * page is hidden (tab switch, app switch, screen lock), so it is requested again each time the
 * page becomes visible. Supported by Chrome/Android and Safari 16.4+ (home-screen apps from
 * iOS 18.4); elsewhere it is a no-op and the state says "unsupported".
 */
export function useScreenAwake(enabled: boolean): ScreenAwakeState {
  const [state, setState] = useState<ScreenAwakeState>('off');
  useEffect(() => {
    if (!enabled) {
      setState('off');
      return;
    }
    if (Platform.OS !== 'web') {
      void activateKeepAwakeAsync(TAG).then(
        () => setState('on'),
        () => setState('unsupported'),
      );
      return () => void deactivateKeepAwake(TAG).catch(() => {});
    }
    const api = typeof navigator !== 'undefined' ? (navigator as unknown as { wakeLock?: WakeLockApi }).wakeLock : undefined;
    if (!api || typeof document === 'undefined') {
      setState('unsupported');
      return;
    }
    let lock: Sentinel | null = null;
    let alive = true;
    const acquire = async () => {
      if (!alive || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        lock = await api.request('screen');
        if (!alive) {
          void lock.release().catch(() => {});
          return;
        }
        setState('on');
        lock.addEventListener?.('release', () => alive && document.visibilityState === 'visible' && setState('off'));
      } catch {
        // NotAllowedError: battery saver, no user activation yet, or permissions policy.
        if (alive) setState('blocked');
      }
    };
    const onVisible = () => void acquire();
    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    // Some browsers refuse the first request until the page has had a user gesture.
    document.addEventListener('pointerdown', onVisible, { passive: true });
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('pointerdown', onVisible);
      if (lock && !lock.released) void lock.release().catch(() => {});
    };
  }, [enabled]);
  return state;
}
