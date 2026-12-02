import { create } from 'zustand';

import { adjustTimer, pauseTimer, remainingMs, restartTimer, resumeTimer, startTimer, type TimerState } from '@/core/training/timer';
import { hasDb } from '@/db/driver';
import { kvDelete, kvGet, kvSet } from '@/db/helpers';
import { getPreferences } from '@/db/repos/settings';
import { haptic } from '@/services/haptics';
import { endRestActivity, updateRestActivity } from '@/services/liveActivity';
import { cancelRestNotifications, scheduleRestEnd } from '@/services/notifications';

export interface RestTimer extends TimerState {
  label: string;
  /** Exercise/set the rest follows (used to record actual rest taken). */
  exerciseLogId: string | null;
  setId: string | null;
  reason: string | null;
  /** Has the end haptic/alert fired in-app already? */
  alerted: boolean;
}

interface TimerStore {
  timer: RestTimer | null;
  start: (sec: number, ctx: { label: string; exerciseLogId?: string | null; setId?: string | null; reason?: string | null }) => void;
  adjust: (deltaSec: number) => void;
  pause: () => void;
  resume: () => void;
  restart: () => void;
  skip: () => void;
  markAlerted: () => void;
  hydrate: () => void;
}

const KEY = 'rest_timer';

function persist(t: RestTimer | null) {
  if (!hasDb()) return;
  if (t) kvSet(KEY, t);
  else kvDelete(KEY);
}

function sideEffects(t: RestTimer | null) {
  if (!t) {
    void cancelRestNotifications();
    endRestActivity();
    return;
  }
  const prefs = hasDb() ? getPreferences() : null;
  const now = Date.now();
  if (t.pausedRemainingMs != null) void cancelRestNotifications();
  else if (prefs?.notifications.rest_timer.enabled !== false) void scheduleRestEnd(t.endsAt, t.label, prefs?.sounds ?? true);
  updateRestActivity({ startedAt: t.startedAt, endsAt: t.endsAt, title: t.label || 'Rest', subtitle: t.reason ?? 'Next set coming up', paused: t.pausedRemainingMs != null, remainingSec: Math.round(remainingMs(t, now) / 1000) });
}

export const useRestTimer = create<TimerStore>((set, get) => {
  const apply = (t: RestTimer | null) => {
    set({ timer: t });
    persist(t);
    sideEffects(t);
  };
  return {
    timer: null,
    start: (sec, ctx) => apply({ ...startTimer(Date.now(), sec), label: ctx.label, exerciseLogId: ctx.exerciseLogId ?? null, setId: ctx.setId ?? null, reason: ctx.reason ?? null, alerted: false }),
    adjust: (d) => {
      const t = get().timer;
      if (t) {
        haptic('selection');
        apply({ ...t, ...adjustTimer(t, d, Date.now()), alerted: false });
      }
    },
    pause: () => {
      const t = get().timer;
      if (t) apply({ ...t, ...pauseTimer(t, Date.now()) });
    },
    resume: () => {
      const t = get().timer;
      if (t) apply({ ...t, ...resumeTimer(t, Date.now()) });
    },
    restart: () => {
      const t = get().timer;
      if (t) apply({ ...t, ...restartTimer(t, Date.now()), alerted: false });
    },
    skip: () => apply(null),
    markAlerted: () => {
      const t = get().timer;
      if (t && !t.alerted) {
        const n = { ...t, alerted: true };
        set({ timer: n });
        persist(n);
      }
    },
    hydrate: () => {
      const t = kvGet<RestTimer | null>(KEY, null);
      // Drop stale timers (e.g. app reopened hours later).
      if (t && Date.now() - t.endsAt > 30 * 60 * 1000 && t.pausedRemainingMs == null) {
        apply(null);
        return;
      }
      set({ timer: t });
    },
  };
});
