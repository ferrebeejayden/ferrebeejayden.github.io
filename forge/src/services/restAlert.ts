/**
 * End-of-rest alerts for the web build (PWA in mobile Safari/Chrome and desktop browsers).
 *
 * What a browser can do, honestly:
 *  - Sound: Web Audio beeps. Mobile browsers only allow audio after a user gesture, so the
 *    context is unlocked on the "complete set" tap (`unlockRestAudio`).
 *  - Vibration: `navigator.vibrate` (Android Chrome; not supported by iOS Safari).
 *  - Notification: `ServiceWorkerRegistration.showNotification` (or `new Notification` on
 *    desktop) when permission was granted. A web page cannot schedule a notification for
 *    later: it only appears if the page's JavaScript is still running at the end time. iOS
 *    suspends hidden web apps, so on iPhone nothing fires until the app is opened again; the
 *    timer is timestamp-based, so the remaining time/overtime is correct on return.
 *
 * Everything here is a no-op where the APIs don't exist (native builds use expo-notifications
 * and Live Activities; tests run in Node).
 */

type AudioCtx = AudioContext;

const hasWindow = () => typeof window !== 'undefined' && typeof document !== 'undefined' && typeof navigator !== 'undefined';

let ctx: AudioCtx | null = null;

function audio(): AudioCtx | null {
  if (!hasWindow()) return null;
  if (ctx) return ctx;
  const C = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!C) return null;
  try {
    ctx = new C();
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Call inside a tap handler: lets later beeps play (iOS/Android autoplay rules). */
export function unlockRestAudio(): void {
  const a = audio();
  if (!a) return;
  try {
    if (a.state === 'suspended') void a.resume().catch(() => {});
    // A silent one-sample buffer completes the unlock on older iOS versions.
    const b = a.createBuffer(1, 1, 22050);
    const src = a.createBufferSource();
    src.buffer = b;
    src.connect(a.destination);
    src.start(0);
  } catch {
    // ignore
  }
}

/** Three short rising beeps (about 0.6 s). Returns false if audio isn't available/unlocked. */
export function playRestBeep(): boolean {
  const a = audio();
  if (!a || a.state !== 'running') return false;
  try {
    const t0 = a.currentTime + 0.02;
    [0, 0.2, 0.4].forEach((dt, i) => {
      const osc = a.createOscillator();
      const gain = a.createGain();
      osc.type = 'sine';
      osc.frequency.value = i === 2 ? 1320 : 880;
      gain.gain.setValueAtTime(0.0001, t0 + dt);
      gain.gain.exponentialRampToValueAtTime(0.35, t0 + dt + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.16);
      osc.connect(gain).connect(a.destination);
      osc.start(t0 + dt);
      osc.stop(t0 + dt + 0.18);
    });
    return true;
  } catch {
    return false;
  }
}

export function vibrate(pattern: number[] = [220, 120, 220]): boolean {
  if (!hasWindow()) return false;
  try {
    return typeof navigator.vibrate === 'function' ? navigator.vibrate(pattern) : false;
  } catch {
    return false;
  }
}

export type WebNotificationState = 'granted' | 'denied' | 'default' | 'unsupported';

export function notificationState(): WebNotificationState {
  if (!hasWindow() || typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission as WebNotificationState;
}

/** Must be called from a tap. iOS only offers this to web apps added to the Home Screen (16.4+). */
export async function requestNotificationPermission(): Promise<WebNotificationState> {
  if (notificationState() === 'unsupported') return 'unsupported';
  try {
    return (await Notification.requestPermission()) as WebNotificationState;
  } catch {
    return notificationState();
  }
}

export async function showRestNotification(title: string, body: string): Promise<boolean> {
  if (notificationState() !== 'granted') return false;
  const opts: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = { body, tag: 'forge-rest', renotify: true, vibrate: [220, 120, 220], data: { url: '/workout' }, icon: undefined };
  try {
    const reg = 'serviceWorker' in navigator ? await Promise.race([navigator.serviceWorker.getRegistration(), new Promise<undefined>((r) => setTimeout(() => r(undefined), 500))]) : undefined;
    if (reg) {
      await reg.showNotification(title, opts);
      return true;
    }
  } catch {
    // fall through to the page-level constructor
  }
  try {
    // Desktop browsers; Android Chrome throws here (it requires a service worker).
    new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}

export async function clearRestNotification(): Promise<void> {
  if (notificationState() !== 'granted' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    for (const n of (await reg?.getNotifications({ tag: 'forge-rest' })) ?? []) n.close();
  } catch {
    // ignore
  }
}

export const pageHidden = () => hasWindow() && document.visibilityState === 'hidden';

let timeout: ReturnType<typeof setTimeout> | null = null;

/**
 * Best-effort wake-up at the end of rest while the page is still running (also when hidden:
 * desktop browsers and, for a while, Android Chrome keep timers alive). One un-chained timeout,
 * which browsers throttle far less than repeating intervals. Visible pages are also covered by
 * the on-screen watcher, so a late or skipped timeout never loses the alert.
 */
export function scheduleRestAlert(endsAt: number, fire: () => void): void {
  cancelRestAlert();
  if (!hasWindow()) return;
  timeout = setTimeout(fire, Math.max(0, endsAt - Date.now()) + 50);
}

export function cancelRestAlert(): void {
  if (timeout) clearTimeout(timeout);
  timeout = null;
}

/** Alerts later than this after the end are skipped (the lifter is already looking at overtime). */
export const LATE_ALERT_MS = 15_000;
