import { diffDays, formatDay, weekday, type DayKey } from '@/core/dates';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** "Today", "Tomorrow", "Wednesday" (within the next week), else "Wed, Dec 16". */
export function upcomingDayLabel(date: DayKey, today: DayKey): string {
  const n = diffDays(today, date);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n > 1 && n < 7) return WEEKDAYS[weekday(date)];
  return formatDay(date);
}

/** "Good morning" / "Good afternoon" / "Good evening" (with the first name when known). */
export function greeting(name: string | null | undefined, hour = new Date().getHours()): string {
  const part = hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const first = name?.trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}
