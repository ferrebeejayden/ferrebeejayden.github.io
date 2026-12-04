import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { parseTime } from '@/features/workout/format';
import { cancelRestAlert } from '@/services/restAlert';
import { TIMER_MIRROR_KEY, useRestTimer } from '@/state/timer';

describe('parseTime (phone number pads have no colon)', () => {
  it.each([
    ['1:30', 90],
    ['90', 90],
    ['1.30', 90],
    ['1,30', 90],
    ['2,05', 125],
    ['1.5', 90],
    ['1,5', 90],
    ['1:02:03', 3723],
    ['', null],
    ['abc', null],
  ])('%s → %s', (text, sec) => expect(parseTime(text)).toBe(sec));
});

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

/**
 * The web build's end-of-rest alert: one timestamp-based wake-up, alerts exactly once, and is
 * quiet when the page only gets to run long after the end (a suspended iPhone web app).
 */
describe('rest timer end alerts (web)', () => {
  let visibility: 'visible' | 'hidden';
  let vibrate: ReturnType<typeof vi.fn>;
  let shown: string[];
  const timer = () => useRestTimer.getState();

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-03T09:00:00Z') });
    visibility = 'visible';
    vibrate = vi.fn(() => true);
    shown = [];
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {
      get visibilityState() {
        return visibility;
      },
    });
    vi.stubGlobal('navigator', { vibrate });
    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'granted';
        constructor(title: string) {
          shown.push(title);
        }
      },
    );
    vi.stubGlobal('localStorage', memoryStorage());
    useRestTimer.setState({ timer: null });
  });

  afterEach(() => {
    timer().skip();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('alerts once at the end, from the single wake-up timeout', () => {
    timer().start(90, { label: 'Bench' });
    vi.advanceTimersByTime(89_000);
    expect(vibrate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(timer().timer?.alerted).toBe(true);
    // The on-screen watcher also calls fireEnd: still one alert.
    timer().fireEnd();
    vi.advanceTimersByTime(10_000);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(shown).toEqual([]); // visible page: no system notification
  });

  it('shows a notification when the rest ends while the page is hidden but still running', () => {
    timer().start(60, { label: 'Bench' });
    visibility = 'hidden';
    vi.advanceTimersByTime(61_000);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(shown).toEqual(['Rest complete']);
  });

  it('stays quiet when the page only runs again long after the end', () => {
    timer().start(60, { label: 'Bench' });
    visibility = 'hidden';
    // Suspended: no timers ran while the clock moved on 3 minutes past the end.
    vi.setSystemTime(Date.now() + 240_000);
    visibility = 'visible';
    timer().fireEnd();
    vi.advanceTimersByTime(1_000);
    expect(vibrate).not.toHaveBeenCalled();
    expect(shown).toEqual([]);
    expect(timer().timer?.alerted).toBe(true); // overtime is shown, not alerted again
  });

  it('skipping cancels the pending alert', () => {
    timer().start(60, { label: 'Bench' });
    timer().skip();
    vi.advanceTimersByTime(120_000);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('a reload mid-rest keeps the end time and still alerts on time', () => {
    timer().start(120, { label: 'Bench' });
    const endsAt = timer().timer!.endsAt;
    vi.advanceTimersByTime(30_000);
    // Page reload: in-memory state and timeouts are gone, the mirror remains.
    cancelRestAlert(); // (vi.clearAllTimers would also rewind the fake clock)
    useRestTimer.setState({ timer: null });
    timer().hydrate();
    expect(timer().timer?.endsAt).toBe(endsAt);
    expect(endsAt - Date.now()).toBe(90_000);
    vi.advanceTimersByTime(89_000);
    expect(vibrate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('drops a timer that ended more than 30 minutes before start-up', () => {
    timer().start(60, { label: 'Bench' });
    cancelRestAlert();
    useRestTimer.setState({ timer: null });
    vi.setSystemTime(Date.now() + 2 * 3600_000);
    timer().hydrate();
    expect(timer().timer).toBeNull();
    expect(localStorage.getItem(TIMER_MIRROR_KEY)).toContain('"value":null');
    expect(vibrate).not.toHaveBeenCalled();
  });
});
