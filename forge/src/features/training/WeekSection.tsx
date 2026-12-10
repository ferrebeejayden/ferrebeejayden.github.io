/**
 * "This week" on the Training tab, in one card: the calendar week (expands to the month on
 * phones), the week's workouts vs plan with the week streak and total, the training plan rows
 * and the next planned workouts. The week follows Settings › Units › Week starts on. A missed
 * workout, if any, shows above it with its choices.
 */
import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { addDays, endOfWeek, startOfWeek } from '@/core/dates';
import { weeklyStreaks } from '@/core/training/stats';
import { calendarRange, listScheduled } from '@/db/repos/programs';
import { allWorkoutDates, sessionTotals } from '@/db/repos/sessions';
import { upcomingDayLabel } from '@/features/home/dates';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { ListRow } from '@/ui/layout';
import { Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { CALENDAR_TABLES, CalendarCard } from './CalendarCard';
import { MissedWorkoutCard } from './MissedWorkoutCard';
import { usePlanRows } from './PlanCard';
import { useRollingPlan } from './useRollingPlan';
import { WorkoutPreviewSheet } from './WorkoutPreviewSheet';

/** Planned workouts after today shown under the week. */
const UPCOMING = 3;

export function WeekSection({ collapsible, templates }: { collapsible: boolean; templates: { id: string; name: string }[] }) {
  const prefs = usePrefs();
  const profile = useProfile();
  const t = useToday();
  useRollingPlan(t);
  const dates = useLive(allWorkoutDates, [], ['workout_sessions']);
  const total = useLive(() => sessionTotals().count, [], ['workout_sessions']);
  const weekFrom = startOfWeek(t, prefs.week_start);
  const week = useLive(() => calendarRange(weekFrom, endOfWeek(t, prefs.week_start)), [weekFrom, t, prefs.week_start], CALENDAR_TABLES);
  const upcoming = useLive(
    () =>
      listScheduled(addDays(t, 1), addDays(t, 14))
        .filter((s) => s.kind === 'workout' && s.status === 'planned')
        .slice(0, UPCOMING),
    [t],
    CALENDAR_TABLES,
  );
  const [preview, setPreview] = useState<string | null>(null);
  const planRows = usePlanRows();
  const done = week.filter((d) => d.status === 'completed' || d.status === 'unplanned_workout').length;
  const planned = week.filter((d) => d.scheduled.some((s) => s.kind === 'workout')).length || profile.training_days.length;
  const streak = useMemo(() => weeklyStreaks(dates, t, prefs.week_start, () => Math.max(1, Math.min(planned, 3))), [dates, t, prefs.week_start, planned]);

  const footer = (
    <View>
      <Row gap={0} style={{ paddingVertical: space.sm }}>
        <Stat value={planned ? `${done}/${planned}` : String(done)} label="this week" a11y={planned ? `${done} of ${planned} workouts this week` : `${done} workouts this week`} />
        <Stat value={String(streak.current)} label="week streak" a11y={`Week streak ${streak.current}, best ${streak.longest}`} accent={streak.current > 0} />
        <Stat value={total.toLocaleString()} label={total === 1 ? 'workout' : 'workouts'} a11y={`${total} workouts in total`} />
      </Row>
      <Rows>
        {[
          ...planRows,
          ...upcoming.map((s) => (
            <ListRow
              key={s.id}
              dense
              icon="barbell-outline"
              title={s.template_name ?? s.title ?? 'Workout'}
              value={upcomingDayLabel(s.date, t)}
              accessibilityLabel={`Up next: ${s.template_name ?? s.title ?? 'Workout'}, ${upcomingDayLabel(s.date, t)}`}
              onPress={s.template_id ? () => setPreview(s.template_id) : s.program_id ? () => router.push({ pathname: '/programs/[id]', params: { id: s.program_id! } }) : undefined}
            />
          )),
        ]}
      </Rows>
      <WorkoutPreviewSheet templateId={preview} visible={!!preview} onClose={() => setPreview(null)} />
    </View>
  );
  return (
    <View style={{ gap: space.md }}>
      <MissedWorkoutCard />
      <CalendarCard collapsible={collapsible} templates={templates} footer={footer} />
    </View>
  );
}

/** Hairlines above each row that is present (plan and upcoming rows are optional). */
function Rows({ children }: { children: ReactNode[] }) {
  const { c } = useTheme();
  return (
    <>
      {children.map((row, i) => (
        <View key={i} style={{ borderTopWidth: 1, borderTopColor: c.border }}>
          {row}
        </View>
      ))}
    </>
  );
}

function Stat({ value, label, a11y, accent }: { value: string; label: string; a11y: string; accent?: boolean }) {
  const { c } = useTheme();
  return (
    <View accessible accessibilityLabel={a11y} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 0 }}>
      <Text variant="h3" tabular color={accent ? c.accent : c.text}>
        {value}
      </Text>
      <Text variant="caption" tone="muted" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}
