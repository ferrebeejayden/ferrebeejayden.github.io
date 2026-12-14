/**
 * The training week on the Training tab: the calendar (this week on phones, expanding to the
 * month; the month on wider screens) with the day sheet behind every day. The week follows
 * Settings › Units › Week starts on. It also keeps a rolling plan's calendar filled
 * (useRollingPlan), and `useWeekProgress` gives the "2 of 4 this week" line for the today card.
 */
import { addDays, startOfWeek } from '@/core/dates';
import { calendarRange } from '@/db/repos/programs';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';

import { CALENDAR_TABLES, CalendarCard } from './CalendarCard';
import { useRollingPlan } from './useRollingPlan';
import { weekProgress, weekProgressText } from './weekProgress';

export function WeekSection({ collapsible, templates }: { collapsible: boolean; templates: { id: string; name: string }[] }) {
  const t = useToday();
  useRollingPlan(t);
  return <CalendarCard collapsible={collapsible} templates={templates} />;
}

/** "2 of 4 this week": planned strength workouts done this week (weekProgress.ts). */
export function useWeekProgress(): string | null {
  const prefs = usePrefs();
  const profile = useProfile();
  const t = useToday();
  const from = startOfWeek(t, prefs.week_start);
  const p = useLive(() => weekProgress(calendarRange(from, addDays(from, 6))), [from], CALENDAR_TABLES);
  return weekProgressText(p, profile.training_days.length);
}
