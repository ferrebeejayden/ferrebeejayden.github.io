/**
 * Reminders, honestly (HH-3, HH-15). Pure: no React, database or notification imports.
 *
 * What Forge's reminders actually do, by where it runs (audited against services/notifications
 * and services/restAlert):
 *  - Web, tab open: scheduled reminders never pop up (the notification service is a no-op on
 *    web). The rest timer beeps, vibrates where supported and can show a notification while the
 *    page is running.
 *  - Installed web app (PWA) in the background: still no reminders. The rest-timer alert may fire
 *    while the browser keeps the page running (desktop, Android for a while); iPhone suspends
 *    hidden web apps, so it shows when you come back.
 *  - Installed web app closed: nothing. Forge has no push server, by design (no account needed).
 *  - iPhone / Android app: local notifications scheduled with the system, which fire with Forge
 *    closed if notifications are allowed. Not verified on physical devices in this release.
 *
 * Instead, on the web: what is due shows when you open Forge (`dueReminders`), and the recurring
 * reminders can be added to any calendar app as an .ics file (`buildIcs`), which then reminds
 * you with the calendar's own alerts.
 */
import { addDays, hmToMinutes, type DayKey } from '@/core/dates';
import { formatHmText } from '@/core/timeFormat';

// ───────────── Where reminders can reach you ─────────────

export type ReminderPlatform = 'browser' | 'installed' | 'ios' | 'android';

export interface ReminderSupport {
  /** Scheduled reminders reach the user when Forge is closed. */
  scheduled: boolean;
  /** One line per situation, for the settings screen. */
  open: string;
  background: string;
  closed: string;
}

export const REMINDER_SUPPORT: Record<ReminderPlatform, ReminderSupport> = {
  browser: {
    scheduled: false,
    open: 'No reminder pop-ups. The rest timer beeps and can show a notification.',
    background: 'No reminders. The rest timer may still alert while the browser keeps the tab running.',
    closed: 'Nothing. Forge has no push server.',
  },
  installed: {
    scheduled: false,
    open: 'No reminder pop-ups. The rest timer beeps and can show a notification.',
    background: 'No reminders. The rest timer alert may be late or wait until you return (iPhone pauses web apps).',
    closed: 'Nothing. Forge has no push server.',
  },
  ios: {
    scheduled: true,
    open: 'Reminders and the rest timer show as notifications.',
    background: 'Reminders arrive as system notifications.',
    closed: 'Reminders still arrive, if notifications are allowed for Forge.',
  },
  android: {
    scheduled: true,
    open: 'Reminders and the rest timer show as notifications.',
    background: 'Reminders arrive as system notifications.',
    closed: 'Reminders still arrive, if notifications are allowed for Forge.',
  },
};

export const REMINDER_PLATFORM_LABELS: Record<ReminderPlatform, string> = {
  browser: 'Web browser',
  installed: 'Installed web app',
  ios: 'iPhone app',
  android: 'Android app',
};

/** The settings screen's summary for this platform. */
export function reminderSummary(p: ReminderPlatform): string {
  return REMINDER_SUPPORT[p].scheduled
    ? 'Reminders are scheduled on this device and arrive even when Forge is closed, as long as notifications are allowed.'
    : 'Reminders can’t pop up in the web app: Forge has no push server, and a web page can only notify while it’s open. What’s due shows in the app instead (health reminders on Health, today’s workout on Training, meals on Nutrition), and you can add reminders to your calendar.';
}

// ───────────── Extra reminder settings (kept inside notifications_json) ─────────────

export interface ExtraReminders {
  /** Daily readiness check-in on the Recovery screen. */
  readiness_checkin: { enabled: boolean; time: string };
  /** Reminder to export a backup every `everyWeeks` weeks, on `weekday` (0 = Monday) at `time`. */
  backup: { enabled: boolean; everyWeeks: 1 | 2 | 4; weekday: number; time: string };
}

export const DEFAULT_EXTRA_REMINDERS: ExtraReminders = {
  readiness_checkin: { enabled: false, time: '08:00' },
  backup: { enabled: false, everyWeeks: 2, weekday: 6, time: '10:00' },
};

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const hmOr = (v: unknown, d: string) => (typeof v === 'string' && HM.test(v) ? v : d);

/** Reads the extra reminder settings from the saved notifications object, leniently. */
export function parseExtraReminders(n: unknown): ExtraReminders {
  const o = n && typeof n === 'object' ? (n as Record<string, unknown>) : {};
  const r = o.readiness_checkin && typeof o.readiness_checkin === 'object' ? (o.readiness_checkin as Record<string, unknown>) : {};
  const b = o.backup && typeof o.backup === 'object' ? (o.backup as Record<string, unknown>) : {};
  const d = DEFAULT_EXTRA_REMINDERS;
  const weeks = b.everyWeeks === 1 || b.everyWeeks === 2 || b.everyWeeks === 4 ? b.everyWeeks : d.backup.everyWeeks;
  const wd = typeof b.weekday === 'number' && Number.isInteger(b.weekday) && b.weekday >= 0 && b.weekday <= 6 ? b.weekday : d.backup.weekday;
  return {
    readiness_checkin: { enabled: r.enabled === true, time: hmOr(r.time, d.readiness_checkin.time) },
    backup: { enabled: b.enabled === true, everyWeeks: weeks, weekday: wd, time: hmOr(b.time, d.backup.time) },
  };
}

// ───────────── The recurring reminders, as data ─────────────

export type Recurrence = { freq: 'DAILY'; interval?: number } | { freq: 'WEEKLY'; weekday: number; interval?: number } | { freq: 'MONTHLY'; monthDay: number };

export interface RecurringReminder {
  /** Stable key ("water-0900"), used for the calendar event's UID. */
  key: string;
  title: string;
  body: string;
  /** Local time HH:MM. */
  hm: string;
  /** First day it can happen (the rule's first match on or after it is used). */
  from: DayKey;
  rule: Recurrence;
}

/** The subset of notification settings the recurring list needs (NotificationPrefs fits). */
export interface ReminderSettings {
  water: { enabled: boolean; everyMin: number; start: string; end: string };
  weigh_in: { enabled: boolean; time: string };
  meals: { enabled: boolean; times: string[] };
  bedtime: { enabled: boolean; minutesBefore: number };
  steps: { enabled: boolean; time: string };
  weekly_checkin: { enabled: boolean; weekday: number; time: string };
  quiet_hours: { enabled: boolean };
}

const MEAL_NAMES = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

/** Minutes since midnight → "HH:MM". */
export function minutesToHm(m: number): string {
  const v = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}

/** Times for interval reminders between start and end (start included), at most 24. */
export function intervalTimes(start: string, end: string, everyMin: number): string[] {
  const s = hmToMinutes(start);
  let e = hmToMinutes(end);
  if (e <= s) e += 1440;
  const out: string[] = [];
  for (let m = s; m <= e && out.length < 24; m += Math.max(30, everyMin)) out.push(minutesToHm(m));
  return out;
}

export function inQuiet(hm: string, quiet: { start: string; end: string } | null): boolean {
  if (!quiet) return false;
  const m = hmToMinutes(hm);
  const s = hmToMinutes(quiet.start);
  const e = hmToMinutes(quiet.end);
  return s <= e ? m >= s && m < e : m >= s || m < e;
}

/**
 * Every recurring reminder that is switched on, skipping times inside quiet hours (as the phone
 * apps do). Workout reminders follow the plan and photo reminders follow the last photo, so they
 * are added by the caller when wanted; habits and supplements are left out so their names stay
 * off shared calendars.
 */
export function recurringReminders(n: ReminderSettings, extra: ExtraReminders, o: { today: DayKey; quiet: { start: string; end: string } | null; bedtime: string | null; stepGoal: number }): RecurringReminder[] {
  const quiet = n.quiet_hours.enabled ? o.quiet : null;
  const out: RecurringReminder[] = [];
  const daily = (key: string, hm: string, title: string, body: string) => {
    if (!inQuiet(hm, quiet)) out.push({ key, title, body, hm, from: o.today, rule: { freq: 'DAILY' } });
  };
  if (n.water.enabled) for (const t of intervalTimes(n.water.start, n.water.end, n.water.everyMin)) daily(`water-${t.replace(':', '')}`, t, 'Water', 'Log a drink if you’ve had one.');
  if (n.weigh_in.enabled) daily('weigh-in', n.weigh_in.time, 'Morning weigh-in', 'Weigh in after waking for the most consistent trend.');
  if (n.meals.enabled) n.meals.times.forEach((t, i) => daily(`meal-${i + 1}`, t, `Log ${(MEAL_NAMES[i] ?? `meal ${i + 1}`).toLowerCase()}`, 'A quick log keeps your targets accurate.'));
  if (n.bedtime.enabled && o.bedtime) daily('bedtime', minutesToHm(hmToMinutes(o.bedtime) - n.bedtime.minutesBefore), 'Wind down', `Bedtime in ${n.bedtime.minutesBefore} minutes.`);
  if (n.steps.enabled) daily('steps', n.steps.time, 'Step check', stepReminderText(o.stepGoal));
  if (extra.readiness_checkin.enabled) daily('readiness-checkin', extra.readiness_checkin.time, 'Readiness check-in', 'How did you sleep, and how do you feel? About 20 seconds.');
  if (n.weekly_checkin.enabled && !inQuiet(n.weekly_checkin.time, quiet))
    out.push({ key: 'weekly-checkin', title: 'Weekly check-in', body: 'Review your week and nutrition targets.', hm: n.weekly_checkin.time, from: o.today, rule: { freq: 'WEEKLY', weekday: n.weekly_checkin.weekday } });
  if (extra.backup.enabled && !inQuiet(extra.backup.time, quiet))
    out.push({
      key: 'backup',
      title: 'Back up Forge',
      body: 'Export a backup in Forge: Profile, Data. Your data lives on this device.',
      hm: extra.backup.time,
      from: o.today,
      rule: { freq: 'WEEKLY', weekday: extra.backup.weekday, interval: extra.backup.everyWeeks },
    });
  return out;
}

// ───────────── Calendar file (.ics, RFC 5545) ─────────────

const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

/** Escapes a TEXT value (RFC 5545 §3.3.11). */
export function icsText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Folds a content line at 75 octets (RFC 5545 §3.1), never splitting a UTF-8 character. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    // The first line holds 75 octets; continuation lines start with a space, so 74 more.
    const limit = parts.length ? 74 : 75;
    if (bytes + b > limit) {
      parts.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO weekday (0 = Monday) of a day key. */
const isoWeekday = (d: DayKey) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;

/** The first day on or after `from` that the rule matches (its DTSTART). */
export function firstOccurrence(from: DayKey, rule: Recurrence): DayKey {
  if (rule.freq === 'WEEKLY') return addDays(from, (rule.weekday - isoWeekday(from) + 7) % 7);
  if (rule.freq === 'MONTHLY') {
    for (let i = 0; i < 62; i++) {
      const d = addDays(from, i);
      const [y, m, day] = d.split('-').map(Number);
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      if (day === Math.min(rule.monthDay, last)) return d;
    }
  }
  return from;
}

function rrule(rule: Recurrence): string {
  if (rule.freq === 'DAILY') return `RRULE:FREQ=DAILY${rule.interval && rule.interval > 1 ? `;INTERVAL=${rule.interval}` : ''}`;
  if (rule.freq === 'WEEKLY') return `RRULE:FREQ=WEEKLY${rule.interval && rule.interval > 1 ? `;INTERVAL=${rule.interval}` : ''};BYDAY=${BYDAY[rule.weekday]}`;
  // Day 29–31 falls back to the month's last day: the last of the valid days 28…n.
  if (rule.monthDay >= 29) {
    const days = Array.from({ length: rule.monthDay - 27 }, (_, i) => 28 + i).join(',');
    return `RRULE:FREQ=MONTHLY;BYMONTHDAY=${days};BYSETPOS=-1`;
  }
  return `RRULE:FREQ=MONTHLY;BYMONTHDAY=${rule.monthDay}`;
}

/**
 * An iCalendar file with one repeating event per reminder, each with an alert at its time. Times
 * are "floating" (no time zone), so they follow the calendar's local time, like Forge's own
 * reminders. UIDs are stable, so importing again updates rather than duplicates in most apps.
 */
export function buildIcs(items: readonly RecurringReminder[], nowMs: number): string {
  const d = new Date(nowMs);
  const stamp = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Forge//Reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Forge reminders'];
  for (const r of items) {
    const day = firstOccurrence(r.from, r.rule).replace(/-/g, '');
    const [h, m] = r.hm.split(':');
    lines.push(
      'BEGIN:VEVENT',
      `UID:forge-reminder-${r.key}`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${day}T${h}${m}00`,
      'DURATION:PT5M',
      rrule(r.rule),
      `SUMMARY:${icsText(r.title)}`,
      `DESCRIPTION:${icsText(r.body)}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsText(r.title)}`,
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/**
 * Days for the phone apps' backup reminders: `everyWeeks` after the last backup (from `from` if
 * never), moved to the chosen weekday, then two weekly nudges in case it's missed. `lastBackup`
 * is a local day key.
 */
export function backupReminderDays(b: ExtraReminders['backup'], lastBackup: DayKey | null, from: DayKey, count = 3): DayKey[] {
  const due = lastBackup == null ? from : addDays(lastBackup, b.everyWeeks * 7);
  const first = firstOccurrence(due < from ? from : due, { freq: 'WEEKLY', weekday: b.weekday });
  return Array.from({ length: count }, (_, i) => addDays(first, i * 7));
}

/** "Every day at 9:00 AM" / "Saturdays every 2 weeks at 10:00". */
export function describeRecurrence(r: RecurringReminder): string {
  const at = formatHmText(r.hm);
  const days = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
  if (r.rule.freq === 'DAILY') return r.rule.interval && r.rule.interval > 1 ? `Every ${r.rule.interval} days at ${at}` : `Every day at ${at}`;
  if (r.rule.freq === 'WEEKLY') return `${days[r.rule.weekday]}${r.rule.interval && r.rule.interval > 1 ? ` every ${r.rule.interval} weeks` : ''} at ${at}`;
  return `Monthly on day ${r.rule.monthDay} at ${at}`;
}

// ───────────── What is due now (shown when Forge opens) ─────────────

export type DueKey = 'workout' | 'meal' | 'water' | 'weigh_in' | 'steps' | 'readiness_checkin' | 'weekly_checkin' | 'bedtime' | 'photos' | 'backup';

export interface DueReminder {
  key: DueKey;
  title: string;
  detail: string;
}

/** Facts about today, gathered by the caller. Times are minutes since local midnight. */
export interface DueFacts {
  nowMin: number;
  /** ISO weekday today (0 = Monday). */
  weekday: number;
  /** A planned workout today that isn't done yet (its name), or null. */
  plannedWorkout: string | null;
  weighedInToday: boolean;
  /** Minute of the latest food entry today, or null. */
  lastFoodMin: number | null;
  /** Minute of the latest drink today, or null. */
  lastDrinkMin: number | null;
  waterMl: number;
  waterGoalMl: number;
  steps: number | null;
  stepGoal: number;
  checkedInToday: boolean;
  /** A weekly nutrition check-in was done since this week's check-in day. */
  weeklyCheckinDone: boolean;
  /** Bedtime from the sleep schedule (HH:MM), or null. */
  bedtime: string | null;
  photosDueToday: boolean;
  backupDue: boolean;
}

/**
 * The step reminder's text. The step goal is optional (core/health/goals): without one it asks
 * for a look at the day's steps and never mentions a target.
 */
export function stepReminderText(stepGoal: number | null | undefined): string {
  return stepGoal != null && stepGoal > 0 ? `Your goal is ${stepGoal.toLocaleString('en-US')} steps.` : 'How are your steps today? A short walk counts.';
}

/**
 * The reminders whose time has passed today and whose thing isn't done yet, for the web app
 * (where reminders can't pop up) and phones without notification permission. Water is only
 * suggested below the goal and never pushes drinking more than it; without a water goal it follows
 * the reminder times alone, like the phone's water reminders. Without a step goal the step check is
 * due only while no steps are logged: nothing counts as missed.
 */
export function dueReminders(n: ReminderSettings & { workouts: { enabled: boolean; time: string } }, extra: ExtraReminders, f: DueFacts): DueReminder[] {
  const out: DueReminder[] = [];
  const passed = (hm: string) => f.nowMin >= hmToMinutes(hm);
  if (n.workouts.enabled && f.plannedWorkout && passed(n.workouts.time)) out.push({ key: 'workout', title: f.plannedWorkout, detail: 'Planned for today' });
  if (n.weigh_in.enabled && !f.weighedInToday && passed(n.weigh_in.time) && f.nowMin < 12 * 60) out.push({ key: 'weigh_in', title: 'Morning weigh-in', detail: 'Not logged yet today' });
  if (extra.readiness_checkin.enabled && !f.checkedInToday && passed(extra.readiness_checkin.time)) out.push({ key: 'readiness_checkin', title: 'Readiness check-in', detail: 'About 20 seconds' });
  if (n.meals.enabled) {
    const times = n.meals.times.map(hmToMinutes);
    // The latest meal time that has passed; due if nothing was logged since.
    let idx = -1;
    times.forEach((t, i) => {
      if (f.nowMin >= t && (idx < 0 || t >= times[idx])) idx = i;
    });
    if (idx >= 0 && (f.lastFoodMin == null || f.lastFoodMin < times[idx])) out.push({ key: 'meal', title: `Log ${(MEAL_NAMES[idx] ?? `meal ${idx + 1}`).toLowerCase()}`, detail: 'Nothing logged since then' });
  }
  if (n.water.enabled && (!(f.waterGoalMl > 0) || f.waterMl < f.waterGoalMl)) {
    const passedTimes = intervalTimes(n.water.start, n.water.end, n.water.everyMin)
      .map(hmToMinutes)
      .filter((t) => t <= f.nowMin);
    const latest = passedTimes.length ? passedTimes[passedTimes.length - 1] : null;
    if (latest != null && hmToMinutes(n.water.end) >= f.nowMin - n.water.everyMin && (f.lastDrinkMin == null || f.lastDrinkMin < latest))
      out.push({ key: 'water', title: 'Water', detail: 'No drink logged since your last reminder time' });
  }
  if (n.steps.enabled && passed(n.steps.time) && (f.stepGoal > 0 ? (f.steps ?? 0) < f.stepGoal : f.steps == null))
    out.push({ key: 'steps', title: 'Step check', detail: f.steps == null ? 'No steps logged today' : `${f.steps.toLocaleString('en-US')} of ${f.stepGoal.toLocaleString('en-US')} so far` });
  if (n.weekly_checkin.enabled && f.weekday === n.weekly_checkin.weekday && passed(n.weekly_checkin.time) && !f.weeklyCheckinDone)
    out.push({ key: 'weekly_checkin', title: 'Weekly check-in', detail: 'Review your week and nutrition targets' });
  if (n.bedtime.enabled && f.bedtime) {
    // The wind-down window can cross midnight (bedtime 00:15, an hour before): work modulo a day.
    const from = (hmToMinutes(f.bedtime) - n.bedtime.minutesBefore + 1440) % 1440;
    if (n.bedtime.minutesBefore > 0 && (f.nowMin - from + 1440) % 1440 < n.bedtime.minutesBefore) out.push({ key: 'bedtime', title: 'Wind down', detail: `Bedtime at ${formatHmText(f.bedtime)}` });
  }
  if (f.photosDueToday) out.push({ key: 'photos', title: 'Progress photos', detail: 'Due today' });
  if (extra.backup.enabled && f.backupDue) out.push({ key: 'backup', title: 'Back up your data', detail: 'Your last backup is a while ago' });
  return out;
}
