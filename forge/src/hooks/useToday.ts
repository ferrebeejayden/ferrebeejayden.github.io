import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { addDays, startOfDayMs, today, type DayKey } from '@/core/dates';

/** Milliseconds from `nowMs` until the next local midnight (plus a small margin). */
export function msUntilNextDay(nowMs: number, day: DayKey): number {
  return Math.max(1000, startOfDayMs(addDays(day, 1)) - nowMs + 500);
}

/**
 * Today's date key that rolls over at midnight. A screen left open overnight (Home on a
 * phone, a pinned PWA tab) otherwise keeps showing yesterday's food, water and plan.
 * Re-checks when the app returns to the foreground, since timers are paused in the background.
 */
export function useToday(): DayKey {
  const [day, setDay] = useState(today);
  useEffect(() => {
    const check = () => setDay((d) => (d === today() ? d : today()));
    check();
    // A single timeout to the next midnight (timestamps, not a ticking interval).
    const h = setTimeout(check, msUntilNextDay(Date.now(), day));
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    const onVisible = () => document.visibilityState === 'visible' && check();
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(h);
      sub.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, [day]);
  return day;
}
