/**
 * App-level reminders (workouts, water, weigh-in, meals, bedtime, steps, readiness check-in,
 * weekly check-in, progress photos, backups), scheduled as local notifications in the iPhone
 * and Android apps. The web app can't schedule them (see core/health/reminders for what each
 * platform really does); there, `dueNow` lists what is due when Forge is opened.
 * Habit and supplement reminders live in features/health/reminders.ts.
 *
 * Rules: quiet hours suppress everything except the rest timer; workout reminders are only
 * scheduled on days with a planned workout (never on planned rest days).
 */
import { backupReminderDays, buildIcs, intervalTimes, minutesToHm, parseExtraReminders, recurringReminders, stepReminderText, type ExtraReminders, type RecurringReminder } from '@/core/health/reminders';
import { addDays, dayKey, hmToMinutes, startOfDayMs, today } from '@/core/dates';
import { lastBackupAt } from '@/features/app/notices';
import { photoDates } from '@/db/repos/body';
import { listScheduled } from '@/db/repos/programs';
import { normalizePhotoSchedule, reminderDays, VIEW_LABELS, type PhotoSchedule } from '@/features/body/photoSchedule';
import { getPreferences, getProfile, updatePreferences, type NotificationPrefs, type Preferences } from '@/db/repos/settings';
import { saveAndShare } from '@/services/files';
import { cancelByPrefix, hasPermission, inQuietHours, scheduleAt, scheduleDaily, scheduleWeekly } from '@/services/notifications';

const PREFIXES = ['wk:', 'water:', 'weigh:', 'meal:', 'bed:', 'steps:', 'checkin:', 'ready:', 'backup:', 'photos:'];

export { intervalTimes } from '@/core/health/reminders';

export function bedtimeReminder(bedtime: string | null, minutesBefore: number): string | null {
  return bedtime ? minutesToHm(hmToMinutes(bedtime) - minutesBefore) : null;
}

/** The readiness check-in and backup reminders (stored inside notifications_json). */
export function getExtraReminders(): ExtraReminders {
  return parseExtraReminders(getPreferences().notifications);
}

/** Saves one of the extra reminders; every other notification setting is kept as it is. */
export function setExtraReminder<K extends keyof ExtraReminders>(k: K, patch: Partial<ExtraReminders[K]>): void {
  const n = getPreferences().notifications;
  const cur = parseExtraReminders(n);
  const next: NotificationPrefs & Partial<ExtraReminders> = { ...n, [k]: { ...cur[k], ...patch } };
  updatePreferences({ notifications: next });
}

/** The recurring reminders that are on, as calendar events would show them. */
export function calendarReminders(): RecurringReminder[] {
  const prefs = getPreferences();
  return recurringReminders(prefs.notifications, parseExtraReminders(prefs.notifications), {
    today: today(),
    quiet: { start: prefs.quiet_start, end: prefs.quiet_end },
    bedtime: getProfile().sleep_bedtime,
    stepGoal: prefs.step_goal,
  });
}

/** Saves the recurring reminders as an .ics file for a calendar app. Null when none are on. */
export async function exportRemindersCalendar(): Promise<'shared' | 'downloaded' | 'saved' | null> {
  const items = calendarReminders();
  if (!items.length) return null;
  return saveAndShare('forge-reminders.ics', buildIcs(items, Date.now()), 'text/calendar');
}

let running: Promise<void> | null = null;

/** Cancels and re-creates all app reminders from current preferences. Safe to call often. */
export function syncAppReminders(): Promise<void> {
  running = (running ?? Promise.resolve()).then(run, run);
  return running;
}

async function run(): Promise<void> {
  for (const p of PREFIXES) await cancelByPrefix(p);
  if (!(await hasPermission())) return;
  const prefs = getPreferences();
  const n = prefs.notifications;
  const quiet = n.quiet_hours.enabled ? { start: prefs.quiet_start, end: prefs.quiet_end } : null;
  const blocked = (hm: string) => !!quiet && inQuietHours(hmToMinutes(hm), quiet.start, quiet.end);

  if (n.workouts.enabled && !blocked(n.workouts.time)) await scheduleWorkouts(prefs);
  if (n.water.enabled) for (const t of intervalTimes(n.water.start, n.water.end, n.water.everyMin)) await scheduleDaily(`water:${t}`, t, 'Water', 'Time for a glass of water.', quiet);
  if (n.weigh_in.enabled) await scheduleDaily('weigh:daily', n.weigh_in.time, 'Morning weigh-in', 'Weigh in after waking for the most consistent trend.', quiet);
  if (n.meals.enabled) for (const t of n.meals.times) await scheduleDaily(`meal:${t}`, t, 'Log your meal', 'A quick log keeps your targets accurate.', quiet);
  if (n.bedtime.enabled) {
    const t = bedtimeReminder(getProfile().sleep_bedtime, n.bedtime.minutesBefore);
    if (t) await scheduleDaily('bed:daily', t, 'Wind down', `Bedtime in ${n.bedtime.minutesBefore} minutes.`, quiet);
  }
  if (n.steps.enabled) await scheduleDaily('steps:daily', n.steps.time, 'Step check', prefs.step_goal > 0 ? `Your goal is ${prefs.step_goal.toLocaleString()} steps — a short walk can close the gap.` : stepReminderText(null), quiet);
  if (n.weekly_checkin.enabled && !blocked(n.weekly_checkin.time)) await scheduleWeekly('checkin:weekly', n.weekly_checkin.weekday, n.weekly_checkin.time, 'Weekly check-in', 'Review your week and nutrition targets.');
  const photos = normalizePhotoSchedule(n.progress_photos);
  if (photos.enabled && !blocked(photos.time)) await schedulePhotos(photos);
  const extra = parseExtraReminders(n);
  if (extra.readiness_checkin.enabled) await scheduleDaily('ready:daily', extra.readiness_checkin.time, 'Readiness check-in', 'How did you sleep, and how do you feel? About 20 seconds.', quiet);
  if (extra.backup.enabled && !blocked(extra.backup.time)) await scheduleBackups(extra.backup);
}

async function scheduleBackups(b: ExtraReminders['backup']): Promise<void> {
  const t = today();
  const mins = hmToMinutes(b.time);
  const from = Date.now() >= startOfDayMs(t) + mins * 60000 ? addDays(t, 1) : t;
  const last = lastBackupAt();
  for (const d of backupReminderDays(b, last == null ? null : dayKey(new Date(last)), from)) {
    await scheduleAt(`backup:${d}`, startOfDayMs(d) + mins * 60000, 'Back up Forge', 'Export a backup: Profile, Data. Your data lives on this device.');
  }
}

/** The next three photo days (one-shot reminders; re-planned whenever settings or photos change). */
async function schedulePhotos(s: PhotoSchedule): Promise<void> {
  const t = today();
  const mins = hmToMinutes(s.time);
  const from = Date.now() >= startOfDayMs(t) + mins * 60000 ? addDays(t, 1) : t;
  const views = s.views.map((v) => VIEW_LABELS[v].toLowerCase());
  const list = views.length > 1 ? `${views.slice(0, -1).join(', ')} and ${views[views.length - 1]}` : views[0];
  for (const d of reminderDays(s, photoDates()[0] ?? null, from, 3)) {
    await scheduleAt(`photos:${d}`, startOfDayMs(d) + mins * 60000, 'Progress photos', `Time for your ${list} photos. They stay on this device.`);
  }
}

async function scheduleWorkouts(prefs: Preferences): Promise<void> {
  const t = today();
  const [h, m] = prefs.notifications.workouts.time.split(':').map(Number);
  const items = listScheduled(t, addDays(t, 13)).filter((s) => s.kind === 'workout' && s.status === 'planned');
  for (const s of items) {
    const at = startOfDayMs(s.date) + (h * 60 + m) * 60000;
    await scheduleAt(`wk:${s.id}`, at, s.template_name ?? s.title ?? 'Workout today', s.is_deload ? 'Deload session planned — lighter loads today.' : 'Your planned workout is ready when you are.');
  }
}
