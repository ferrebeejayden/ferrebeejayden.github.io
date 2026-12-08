/**
 * Progress photo schedule maths (pure, unit tested). Dates are local day keys (YYYY-MM-DD).
 *
 *   weekly    on the chosen weekday. Your last photos count for the chosen weekday nearest to
 *             them (up to 3 days early or late) and the next session is a week after that, so
 *             photos taken a day late (or early) keep the rhythm instead of skipping a week or
 *             being due again two days later.
 *   biweekly  the same, two weeks apart.
 *   monthly   on a day of the month (`monthDay`), moved to the month's last day when it is
 *             shorter (the 31st is the 30th in April and the 28th or 29th in February). Your
 *             last photos count for the nearest such day and the next is a month after it.
 *             With no day set, it is the day of the month of your last photos.
 *   custom    every N days after your last photos.
 *
 * The week-start setting doesn't move any of these dates (it only orders the weekday chips).
 * With no photos yet, weekly and biweekly are due on the next chosen weekday (today counts),
 * monthly on the next chosen day of the month (today when no day is set) and custom today. A
 * due date before today means overdue.
 */
import { addDays, addMonths, daysInMonth, diffDays, weekday, WEEKDAY_LONG, type DayKey } from '@/core/dates';
import { DEFAULT_NOTIFICATIONS, type NotificationPrefs } from '@/db/repos/settings';

export type PhotoSchedule = NotificationPrefs['progress_photos'];
export type PhotoView = 'front' | 'side' | 'back';
export type ScheduleKind = PhotoSchedule['schedule'];

export const PHOTO_VIEWS: readonly PhotoView[] = ['front', 'side', 'back'];
export const VIEW_LABELS: Record<PhotoView, string> = { front: 'Front', side: 'Side', back: 'Back' };
export const SCHEDULE_KINDS: readonly { value: ScheduleKind; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'custom', label: 'Custom' },
];
/** Custom schedule range (days). */
export const CUSTOM_DAYS = { min: 2, max: 120 } as const;

const intIn = (v: unknown, lo: number, hi: number): number | null => {
  const n = typeof v === 'number' ? v : Number.NaN;
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};

/** A complete schedule from a saved value (older or partial values get the defaults). */
export function normalizePhotoSchedule(raw: unknown): PhotoSchedule {
  const d = DEFAULT_NOTIFICATIONS.progress_photos;
  const s = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const kind = SCHEDULE_KINDS.some((k) => k.value === s.schedule) ? (s.schedule as ScheduleKind) : d.schedule;
  const time = typeof s.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) ? s.time : d.time;
  const views = Array.isArray(s.views) ? PHOTO_VIEWS.filter((v) => (s.views as unknown[]).includes(v)) : [];
  const everyRaw = typeof s.everyDays === 'number' && Number.isFinite(s.everyDays) ? Math.round(s.everyDays) : d.everyDays;
  return {
    enabled: s.enabled === true,
    schedule: kind,
    everyDays: Math.max(CUSTOM_DAYS.min, Math.min(CUSTOM_DAYS.max, everyRaw)),
    weekday: intIn(s.weekday, 0, 6) ?? d.weekday,
    time,
    views: views.length ? views : [...d.views],
    monthDay: intIn(s.monthDay, 1, 31),
  };
}

/** `day` of the month containing `inMonth`, or the month's last day when it is shorter. */
export function dayOfMonthIn(inMonth: DayKey, day: number): DayKey {
  const first = `${inMonth.slice(0, 8)}01`;
  const d = Math.max(1, Math.min(Math.round(day), daysInMonth(first)));
  return `${first.slice(0, 8)}${String(d).padStart(2, '0')}`;
}

/** The first `isoWeekday` on or after `from`. */
function nextWeekday(from: DayKey, isoWeekday: number): DayKey {
  return addDays(from, (isoWeekday - weekday(from) + 7) % 7);
}

/** The `day` of the month (clamped to each month's end) nearest to `key`; the earlier one on a tie. */
function nearestMonthDay(key: DayKey, day: number): DayKey {
  let best = dayOfMonthIn(addMonths(key, -1), day);
  for (const k of [0, 1]) {
    const d = dayOfMonthIn(addMonths(key, k), day);
    if (Math.abs(diffDays(key, d)) < Math.abs(diffDays(key, best))) best = d;
  }
  return best;
}

/** When the next session is due (may be before `today`: overdue). */
export function nextPhotoDue(schedule: PhotoSchedule, last: DayKey | null, today: DayKey): DayKey {
  const s = normalizePhotoSchedule(schedule);
  switch (s.schedule) {
    case 'weekly':
    case 'biweekly': {
      if (!last) return nextWeekday(today, s.weekday);
      // The chosen weekday nearest the last photos (3 days either side), then one or two weeks on.
      const counted = nextWeekday(addDays(last, -3), s.weekday);
      return addDays(counted, s.schedule === 'weekly' ? 7 : 14);
    }
    case 'monthly': {
      if (!last) return s.monthDay ? (dayOfMonthIn(today, s.monthDay) >= today ? dayOfMonthIn(today, s.monthDay) : dayOfMonthIn(addMonths(today, 1), s.monthDay)) : today;
      if (!s.monthDay) return dayOfMonthIn(addMonths(last, 1), Number(last.slice(8, 10)));
      return dayOfMonthIn(addMonths(nearestMonthDay(last, s.monthDay), 1), s.monthDay);
    }
    case 'custom':
      return last ? addDays(last, s.everyDays) : today;
  }
}

export interface PhotoDue {
  /** The date the session is due. */
  due: DayKey;
  /** Days from today to the due date (negative: overdue by that many days). */
  days: number;
  state: 'first' | 'upcoming' | 'today' | 'overdue';
}

export function photoDue(schedule: PhotoSchedule, last: DayKey | null, today: DayKey): PhotoDue {
  const due = nextPhotoDue(schedule, last, today);
  const days = diffDays(today, due);
  return { due, days, state: !last && days <= 0 ? 'first' : days > 0 ? 'upcoming' : days === 0 ? 'today' : 'overdue' };
}

/**
 * Days to remind on, from `from` (today, or tomorrow when today's reminder time has passed):
 * the due date (when it is overdue, the next day on or after `from` that is a whole number of
 * weeks after it), then the following sessions as if each one were taken on its reminder day.
 * Strictly increasing.
 */
export function reminderDays(schedule: PhotoSchedule, last: DayKey | null, from: DayKey, count = 3): DayKey[] {
  const s = normalizePhotoSchedule(schedule);
  const out: DayKey[] = [];
  let due = nextPhotoDue(s, last, from);
  // Missed: a gentle nudge once a week (same weekday as the due date) until photos are taken.
  if (due < from) due = addDays(due, Math.ceil(diffDays(due, from) / 7) * 7);
  while (out.length < count) {
    out.push(due);
    let next = nextPhotoDue(s, due, addDays(due, 1));
    if (next <= due) next = addDays(due, 1);
    due = next;
  }
  return out;
}

const ordinal = (n: number) => {
  const r10 = n % 10;
  const r100 = n % 100;
  return `${n}${r10 === 1 && r100 !== 11 ? 'st' : r10 === 2 && r100 !== 12 ? 'nd' : r10 === 3 && r100 !== 13 ? 'rd' : 'th'}`;
};

/** "Every Saturday", "Every other Saturday", "Monthly on the 14th", "Every 10 days". */
export function describePhotoSchedule(schedule: PhotoSchedule, last: DayKey | null = null): string {
  const s = normalizePhotoSchedule(schedule);
  switch (s.schedule) {
    case 'weekly':
      return `Every ${WEEKDAY_LONG[s.weekday]}`;
    case 'biweekly':
      return `Every other ${WEEKDAY_LONG[s.weekday]}`;
    case 'monthly': {
      const day = s.monthDay ?? (last ? Number(last.slice(8, 10)) : null);
      return day ? `Monthly on the ${ordinal(day)}${day > 28 ? ' (or the month’s last day)' : ''}` : 'Monthly, from your first photos';
    }
    case 'custom':
      return `Every ${s.everyDays} days`;
  }
}

/** Plain text for the due state ("Due today", "Due in 3 days", "4 days overdue"). */
export function describeDue(d: PhotoDue): string {
  if (d.state === 'first') return 'Take your first photos whenever you’re ready';
  if (d.state === 'today') return 'Due today';
  if (d.state === 'upcoming') return d.days === 1 ? 'Due tomorrow' : `Due in ${d.days} days`;
  return d.days === -1 ? '1 day overdue' : `${-d.days} days overdue`;
}
