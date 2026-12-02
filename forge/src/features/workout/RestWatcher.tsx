import { useEffect } from 'react';
import { AppState } from 'react-native';

import { isDone } from '@/core/training/timer';
import { useNow } from '@/hooks/useNow';
import { haptic } from '@/services/haptics';
import { endRestActivity } from '@/services/liveActivity';
import { useRestTimer } from '@/state/timer';

/**
 * Fires the in-app end-of-rest feedback (haptic) while the app is foregrounded. When the
 * app is backgrounded the scheduled local notification / Live Activity handles it.
 */
export function RestWatcher() {
  const timer = useRestTimer((s) => s.timer);
  const now = useNow(250, !!timer && !timer.alerted);
  useEffect(() => {
    if (!timer || timer.alerted) return;
    if (isDone(timer, now) && AppState.currentState === 'active') {
      haptic('success');
      setTimeout(() => haptic('heavy'), 180);
      useRestTimer.getState().markAlerted();
      endRestActivity();
    }
  }, [timer, now]);
  return null;
}
