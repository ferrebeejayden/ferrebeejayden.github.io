import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { hmToMinutes } from '@/core/dates';

/**
 * Local notifications: rest timer, reminders. Remote push is not used.
 * All functions are safe no-ops on web or when permission is denied.
 */
const isWeb = Platform.OS === 'web';
let configured = false;

export async function configureNotifications(): Promise<void> {
  if (isWeb || configured) return;
  configured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('rest-timer', { name: 'Rest timer', importance: Notifications.AndroidImportance.HIGH, vibrationPattern: [0, 250, 150, 250], sound: 'default' });
      await Notifications.setNotificationChannelAsync('rest-ongoing', { name: 'Rest timer (ongoing)', importance: Notifications.AndroidImportance.LOW, sound: null, vibrationPattern: null });
      await Notifications.setNotificationChannelAsync('reminders', { name: 'Reminders', importance: Notifications.AndroidImportance.DEFAULT });
    }
  } catch {
    // ignore
  }
}

export async function ensurePermission(): Promise<boolean> {
  if (isWeb) return false;
  try {
    const cur = await Notifications.getPermissionsAsync();
    if (cur.granted) return true;
    if (!cur.canAskAgain) return false;
    const r = await Notifications.requestPermissionsAsync();
    return r.granted;
  } catch {
    return false;
  }
}

let restEndId: string | null = null;
let restOngoingId: string | null = null;

export async function scheduleRestEnd(endsAt: number, label: string, sound: boolean): Promise<void> {
  await cancelRestNotifications();
  if (isWeb) return;
  const seconds = Math.max(1, Math.round((endsAt - Date.now()) / 1000));
  try {
    restEndId = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Rest complete',
        body: label ? `Time for your next set — ${label}` : 'Time for your next set',
        sound: sound ? 'default' : undefined,
        interruptionLevel: 'timeSensitive',
        data: { url: '/workout' },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds, channelId: 'rest-timer' },
    });
    if (Platform.OS === 'android') {
      const end = new Date(endsAt);
      restOngoingId = await Notifications.scheduleNotificationAsync({
        content: {
          data: { url: '/workout' },
          title: 'Resting',
          body: `Next set at ${end.getHours()}:${String(end.getMinutes()).padStart(2, '0')}:${String(end.getSeconds()).padStart(2, '0')}${label ? ` · ${label}` : ''}`,
          sticky: true,
          autoDismiss: false,
        },
        trigger: { channelId: 'rest-ongoing' },
      });
    }
  } catch {
    // permission denied etc.
  }
}

export async function cancelRestNotifications(): Promise<void> {
  if (isWeb) return;
  const ids = [restEndId, restOngoingId].filter(Boolean) as string[];
  restEndId = null;
  restOngoingId = null;
  for (const id of ids) {
    try {
      await Notifications.cancelScheduledNotificationAsync(id);
      await Notifications.dismissNotificationAsync(id);
    } catch {
      // ignore
    }
  }
}

export function inQuietHours(minutes: number, start: string, end: string): boolean {
  const s = hmToMinutes(start);
  const e = hmToMinutes(end);
  return s <= e ? minutes >= s && minutes < e : minutes >= s || minutes < e;
}

/** Schedules a daily reminder at HH:MM unless it falls inside quiet hours. Returns the id. */
export async function scheduleDaily(key: string, hm: string, title: string, body: string, quiet?: { start: string; end: string } | null): Promise<string | null> {
  if (isWeb) return null;
  if (quiet && inQuietHours(hmToMinutes(hm), quiet.start, quiet.end)) return null;
  const [hour, minute] = hm.split(':').map(Number);
  try {
    return await Notifications.scheduleNotificationAsync({
      identifier: key,
      content: { title, body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute, channelId: 'reminders' },
    });
  } catch {
    return null;
  }
}

export async function scheduleWeekly(key: string, weekday0Mon: number, hm: string, title: string, body: string): Promise<string | null> {
  if (isWeb) return null;
  const [hour, minute] = hm.split(':').map(Number);
  try {
    // expo weekday: 1 = Sunday … 7 = Saturday
    const weekday = ((weekday0Mon + 1) % 7) + 1;
    return await Notifications.scheduleNotificationAsync({
      identifier: key,
      content: { title, body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday, hour, minute, channelId: 'reminders' },
    });
  } catch {
    return null;
  }
}

export async function cancelByPrefix(prefix: string): Promise<void> {
  if (isWeb) return;
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of all) if (n.identifier.startsWith(prefix)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  } catch {
    // ignore
  }
}

/** One-shot reminder at an exact time (skipped if in the past). */
export async function scheduleAt(key: string, atMs: number, title: string, body: string): Promise<string | null> {
  if (isWeb || atMs <= Date.now()) return null;
  try {
    return await Notifications.scheduleNotificationAsync({
      identifier: key,
      content: { title, body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(atMs), channelId: 'reminders' },
    });
  } catch {
    return null;
  }
}

export async function hasPermission(): Promise<boolean> {
  if (isWeb) return false;
  try {
    return (await Notifications.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

/** Where a tapped reminder should open, from its identifier prefix. */
const ROUTES: [string, string][] = [
  ['wk:', '/training'],
  ['water:', '/health/water'],
  ['weigh:', '/body/weight'],
  ['meal:', '/nutrition'],
  ['bed:', '/health/sleep'],
  ['steps:', '/health/activity'],
  ['checkin:', '/nutrition/checkin'],
  ['ready:', '/health/recovery'],
  ['backup:', '/settings/data'],
  ['habit:', '/health/habits'],
  ['supp:', '/health/supplements'],
  ['photos:', '/body/photos'],
];

export function routeForNotification(identifier: string, data?: Record<string, unknown> | null): string | null {
  if (typeof data?.url === 'string' && data.url.startsWith('/')) return data.url;
  return ROUTES.find(([p]) => identifier.startsWith(p))?.[1] ?? null;
}

/** Opens the matching screen when the user taps a notification (including the one that launched the app). */
export function handleNotificationTaps(open: (url: string) => void): () => void {
  if (isWeb) return () => {};
  const go = (r: Notifications.NotificationResponse | null) => {
    if (!r || r.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const url = routeForNotification(r.notification.request.identifier, r.notification.request.content.data);
    if (url) open(url);
  };
  try {
    go(Notifications.getLastNotificationResponse());
  } catch {
    // Not available on this platform.
  }
  const sub = Notifications.addNotificationResponseReceivedListener(go);
  return () => sub.remove();
}
