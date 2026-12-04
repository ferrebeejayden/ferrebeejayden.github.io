/** Local reminders for habits and supplements (weekly triggers on the scheduled weekdays). */
import { Platform } from 'react-native';

import { hmToMinutes } from '@/core/dates';
import { trimNumber } from '@/core/units';
import type { Habit, Supplement } from '@/db/repos/health';
import { getPreferences } from '@/db/repos/settings';
import { cancelByPrefix, ensurePermission, inQuietHours, scheduleWeekly } from '@/services/notifications';

export type ReminderOutcome = 'scheduled' | 'none' | 'denied' | 'quiet_hours' | 'disabled' | 'unsupported';

/** Scheduled local notifications need the native app; the web build can't fire them. */
export const REMINDERS_SUPPORTED = Platform.OS !== 'web';

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

function blockedByQuiet(hm: string): boolean {
  const p = getPreferences();
  return p.notifications.quiet_hours.enabled && inQuietHours(hmToMinutes(hm), p.quiet_start, p.quiet_end);
}

export async function syncHabitReminder(h: Habit): Promise<ReminderOutcome> {
  await cancelByPrefix(`habit:${h.id}:`);
  if (!h.active || !h.reminder_time) return 'none';
  if (!REMINDERS_SUPPORTED) return 'unsupported';
  if (blockedByQuiet(h.reminder_time)) return 'quiet_hours';
  if (!(await ensurePermission())) return 'denied';
  const body = h.target > 1 ? `Today's target: ${h.target}${h.unit ? ` ${h.unit}` : ''}` : 'Tap to check it off in Forge.';
  for (const d of h.days.length ? h.days : ALL_DAYS) await scheduleWeekly(`habit:${h.id}:${d}`, d, h.reminder_time, h.name, body);
  return 'scheduled';
}

export const cancelHabitReminder = (id: string) => cancelByPrefix(`habit:${id}:`);

export async function syncSupplementReminders(s: Supplement): Promise<ReminderOutcome> {
  await cancelByPrefix(`supp:${s.id}:`);
  if (!s.active || !s.reminders || !s.times.length) return 'none';
  if (!REMINDERS_SUPPORTED) return 'unsupported';
  if (!getPreferences().notifications.supplements.enabled) return 'disabled';
  if (!(await ensurePermission())) return 'denied';
  const dose = s.dose != null ? ` · ${trimNumber(s.dose, 2)}${s.unit ? ` ${s.unit}` : ''}` : '';
  let n = 0;
  for (const t of s.times) {
    if (blockedByQuiet(t)) continue;
    for (const d of s.days.length ? s.days : ALL_DAYS) {
      await scheduleWeekly(`supp:${s.id}:${d}:${t}`, d, t, s.name, `Your reminder${dose}`);
      n++;
    }
  }
  return n ? 'scheduled' : 'quiet_hours';
}

export const cancelSupplementReminders = (id: string) => cancelByPrefix(`supp:${id}:`);

export const REMINDER_MESSAGES: Record<ReminderOutcome, string | null> = {
  scheduled: 'Reminder set',
  none: null,
  denied: 'Notifications are off for Forge — enable them in system settings to get reminders.',
  quiet_hours: 'That time is inside your quiet hours, so no reminder will fire.',
  disabled: 'Supplement reminders are turned off in Settings → Notifications.',
  unsupported: 'Saved. Reminders only fire in the iPhone or Android app — the web app can’t send scheduled notifications.',
};
