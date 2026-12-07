/** Smaller Training-tab blocks: this week's consistency and links to related screens. */
import { router } from 'expo-router';
import { useMemo } from 'react';

import { addDays, startOfWeek } from '@/core/dates';
import { weeklyStreaks } from '@/core/training/stats';
import { calendarRange } from '@/db/repos/programs';
import { allWorkoutDates, sessionTotals } from '@/db/repos/sessions';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { Group, ListRow, StatTile } from '@/ui/layout';
import { Row } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { CALENDAR_TABLES } from './CalendarCard';
import { iconInk } from './ink';

/** Workouts this week vs planned (or the training days chosen in the profile), streak, total. */
export function ConsistencyRow() {
  const prefs = usePrefs();
  const profile = useProfile();
  const t = useToday();
  const dates = useLive(allWorkoutDates, [], ['workout_sessions']);
  const sessionCount = useLive(() => sessionTotals().count, [], ['workout_sessions']);
  const weekFrom = startOfWeek(t, prefs.week_start);
  const week = useLive(() => calendarRange(weekFrom, addDays(weekFrom, 6)), [weekFrom], CALENDAR_TABLES);
  const weekDone = week.filter((d) => d.status === 'completed' || d.status === 'unplanned_workout').length;
  const weekPlanned = week.filter((d) => d.scheduled.some((s) => s.kind === 'workout')).length || profile.training_days.length;
  const streak = useMemo(() => weeklyStreaks(dates, t, prefs.week_start, () => Math.max(1, Math.min(weekPlanned, 3))), [dates, t, prefs.week_start, weekPlanned]);
  return (
    <Row gap={space.sm} align="stretch">
      <StatTile label="This week" value={weekPlanned ? `${weekDone}/${weekPlanned}` : String(weekDone)} sub="workouts" />
      <StatTile label="Week streak" value={String(streak.current)} sub={`best ${streak.longest}`} accent={streak.current > 0} />
      <StatTile label="Total" value={sessionCount.toLocaleString()} sub={sessionCount === 1 ? 'workout' : 'workouts'} onPress={() => router.push('/history')} />
    </Row>
  );
}

export function MoreLinks() {
  const { c } = useTheme();
  return (
    <Group>
      <ListRow icon="business-outline" iconColor={iconInk(c, c.category.strength, c.surface3)} title="Gyms & equipment" subtitle="Machine settings per gym, plates, bars" onPress={() => router.push('/gyms')} />
      <ListRow icon="trophy-outline" iconColor={iconInk(c, c.gold, c.surface3)} title="Personal records" onPress={() => router.push('/progress/records')} />
      <ListRow icon="body-outline" iconColor={iconInk(c, c.category.hypertrophy, c.surface3)} title="Muscle volume & recovery" onPress={() => router.push('/progress')} />
    </Group>
  );
}
