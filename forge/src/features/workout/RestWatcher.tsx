import { useEffect } from 'react';
import { AppState } from 'react-native';

import { isDone } from '@/core/training/timer';
import { useNow } from '@/hooks/useNow';
import { useRestTimer } from '@/state/timer';

/**
 * Fires the in-app end-of-rest feedback (haptic, beep, vibration) while the app is in the
 * foreground. When it is in the background, native builds rely on the scheduled local
 * notification / Live Activity; on web the timer store's single wake-up covers pages that
 * are still running (see services/restAlert). Coming back long after the end shows the
 * overtime quietly instead of beeping.
 */
export function RestWatcher() {
  const timer = useRestTimer((s) => s.timer);
  const now = useNow(250, !!timer && !timer.alerted);
  useEffect(() => {
    if (!timer || timer.alerted) return;
    if (isDone(timer, now) && AppState.currentState === 'active') useRestTimer.getState().fireEnd(now);
  }, [timer, now]);
  return null;
}
