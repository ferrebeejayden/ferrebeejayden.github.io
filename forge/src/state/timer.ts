/**
 * Rest timer store. The state is absolute timestamps only (see core/training/timer), so the
 * countdown is right after backgrounding, phone lock, throttled timers, reloads and crashes.
 * It is saved to the kv table and, on web, mirrored synchronously to localStorage.
 */
import { create } from 'zustand';

import { adjustTimer, pauseTimer, remainingMs, restartTimer, resumeTimer, startTimer, type TimerState } from '@/core/training/timer';
import { db, hasDb } from '@/db/driver';
import { kvDelete, kvSet, parseJson } from '@/db/helpers';
import { getPreferences } from '@/db/repos/settings';
import { haptic } from '@/services/haptics';
import { resolvePalette } from '@/ui/tokens';
import { endRestActivity, updateRestActivity } from '@/services/liveActivity';
import { cancelRestNotifications, scheduleRestEnd } from '@/services/notifications';
import { cancelRestAlert, clearRestNotification, LATE_ALERT_MS, pageHidden, playRestBeep, scheduleRestAlert, showRestNotification, vibrate } from '@/services/restAlert';

import { mirrorRead, mirrorWrite } from './mirror';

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
  /** Rewrites the "Next: …" line (after a set is added while resting). */
  setReason: (reason: string | null) => void;
  /** End-of-rest feedback, once per timer (on-screen watcher and the web wake-up both call it). */
  fireEnd: (now?: number) => void;
  hydrate: () => void;
}

const KEY = 'rest_timer';
export const TIMER_MIRROR_KEY = 'forge.rest_timer.v1';
/** Timers that ended longer ago than this are dropped on start-up. */
const STALE_MS = 30 * 60 * 1000;

function persist(t: RestTimer | null) {
  const at = Date.now();
  if (hasDb()) {
    if (t) kvSet(KEY, t);
    else kvDelete(KEY);
  }
  mirrorWrite(TIMER_MIRROR_KEY, t, at);
}

function sideEffects(t: RestTimer | null) {
  if (!t) {
    void cancelRestNotifications();
    cancelRestAlert();
    void clearRestNotification();
    endRestActivity();
    return;
  }
  const prefs = hasDb() ? getPreferences() : null;
  const now = Date.now();
  const paused = t.pausedRemainingMs != null;
  if (paused) {
    void cancelRestNotifications();
    cancelRestAlert();
  } else {
    if (prefs?.notifications.rest_timer.enabled !== false) void scheduleRestEnd(t.endsAt, t.label, prefs?.sounds ?? true);
    if (!t.alerted) scheduleRestAlert(t.endsAt, () => useRestTimer.getState().fireEnd());
  }
  updateRestActivity({ startedAt: t.startedAt, endsAt: t.endsAt, title: t.label || 'Rest', subtitle: t.reason ?? 'Next set coming up', paused, remainingSec: Math.round(remainingMs(t, now) / 1000), accent: prefs ? lockScreenAccent(prefs) : undefined });
}

/** The user's accent on a dark theme (Lock Screen and Dynamic Island are dark). */
function lockScreenAccent(p: ReturnType<typeof getPreferences>): string {
  return resolvePalette({ pref: p.theme === 'custom' ? 'custom' : 'graphite', accent: p.accent, customAccent: p.custom_accent, appearance: { ...p.appearance, mode: 'dark' } }).c.accent;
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
    setReason: (reason) => {
      const t = get().timer;
      if (t && t.reason !== reason) {
        const n = { ...t, reason };
        set({ timer: n });
        persist(n);
      }
    },
    markAlerted: () => {
      const t = get().timer;
      if (t && !t.alerted) {
        const n = { ...t, alerted: true };
        set({ timer: n });
        persist(n);
      }
    },
    fireEnd: (now = Date.now()) => {
      const t = get().timer;
      if (!t || t.alerted || t.pausedRemainingMs != null || now < t.endsAt) return;
      get().markAlerted();
      endRestActivity();
      // Coming back long after the end: show the overtime quietly instead of beeping.
      if (now - t.endsAt > LATE_ALERT_MS) return;
      const prefs = hasDb() ? getPreferences() : null;
      haptic('success');
      setTimeout(() => haptic('heavy'), 180);
      if (prefs?.sounds !== false) playRestBeep();
      if (prefs?.haptics !== false) vibrate();
      if (pageHidden() && prefs?.notifications.rest_timer.enabled !== false) void showRestNotification('Rest complete', t.reason ?? (t.label ? `Time for your next set — ${t.label}` : 'Time for your next set'));
    },
    hydrate: () => {
      // Newest of the database copy and the web mirror.
      const row = hasDb() ? db().get<{ value: string; updated_at: number }>('SELECT value, updated_at FROM kv WHERE key = ?', [KEY]) : undefined;
      const fromDb = row ? { savedAt: row.updated_at, value: parseJson<RestTimer | null>(row.value, null) } : null;
      const mirror = mirrorRead<RestTimer | null>(TIMER_MIRROR_KEY);
      const pick = mirror && (!fromDb || mirror.savedAt > fromDb.savedAt) ? mirror : fromDb;
      const t = pick?.value ?? null;
      // Drop stale timers (e.g. app reopened hours later).
      if (t && Date.now() - t.endsAt > STALE_MS && t.pausedRemainingMs == null) {
        apply(null);
        return;
      }
      set({ timer: t });
      if (pick === mirror && hasDb()) {
        if (t) kvSet(KEY, t);
        else kvDelete(KEY);
      }
      // Web: re-arm the in-page wake-up. Native notifications scheduled before a restart still
      // exist, so they are not scheduled again (that would fire twice).
      if (t && !t.alerted && t.pausedRemainingMs == null) scheduleRestAlert(t.endsAt, () => useRestTimer.getState().fireEnd());
    },
  };
});
