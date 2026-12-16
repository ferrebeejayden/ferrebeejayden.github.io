/**
 * The training week on the Training tab: the calendar (this week on phones, expanding to the
 * month; the month on wider screens) with the day sheet behind every day. The week follows
 * Settings › Units › Week starts on. It also keeps a rolling plan's calendar filled
 * (useRollingPlan), and `useWeekProgress` gives the "2 of 4 this week" line for the today card.
 */
import { useMemo } from 'react';

import { addDays, startOfWeek } from '@/core/dates';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';

import { CalendarCard, useCalendarRange } from './CalendarCard';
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
  const days = useCalendarRange(from, addDays(from, 6));
  const p = useMemo(() => weekProgress(days), [days]);
  return weekProgressText(p, profile.training_days.length);
}
