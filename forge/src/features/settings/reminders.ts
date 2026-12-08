/**
 * App-level reminders (workouts, water, weigh-in, meals, bedtime, steps, weekly check-in,
 * progress photos).
 * Habit and supplement reminders live in features/health/reminders.ts.
 *
 * Rules: quiet hours suppress everything except the rest timer; workout reminders are only
 * scheduled on days with a planned workout (never on planned rest days).
 */
import { addDays, hmToMinutes, startOfDayMs, today } from '@/core/dates';
import { photoDates } from '@/db/repos/body';
import { listScheduled } from '@/db/repos/programs';
import { normalizePhotoSchedule, reminderDays, VIEW_LABELS, type PhotoSchedule } from '@/features/body/photoSchedule';
import { getPreferences, getProfile, type Preferences } from '@/db/repos/settings';
import { cancelByPrefix, hasPermission, inQuietHours, scheduleAt, scheduleDaily, scheduleWeekly } from '@/services/notifications';

const PREFIXES = ['wk:', 'water:', 'weigh:', 'meal:', 'bed:', 'steps:', 'checkin:', 'photos:'];

const minutesToHm = (m: number) => {
  const v = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
};

/** Times for interval reminders between start and end (inclusive of start). */
export function intervalTimes(start: string, end: string, everyMin: number): string[] {
  const s = hmToMinutes(start);
  let e = hmToMinutes(end);
  if (e <= s) e += 1440;
  const out: string[] = [];
  for (let m = s; m <= e && out.length < 24; m += Math.max(30, everyMin)) out.push(minutesToHm(m));
  return out;
}

export function bedtimeReminder(bedtime: string | null, minutesBefore: number): string | null {
  return bedtime ? minutesToHm(hmToMinutes(bedtime) - minutesBefore) : null;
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
  if (n.steps.enabled) await scheduleDaily('steps:daily', n.steps.time, 'Step check', `Your goal is ${prefs.step_goal.toLocaleString()} steps — a short walk can close the gap.`, quiet);
  if (n.weekly_checkin.enabled && !blocked(n.weekly_checkin.time)) await scheduleWeekly('checkin:weekly', n.weekly_checkin.weekday, n.weekly_checkin.time, 'Weekly check-in', 'Review your week and nutrition targets.');
  const photos = normalizePhotoSchedule(n.progress_photos);
  if (photos.enabled && !blocked(photos.time)) await schedulePhotos(photos);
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
