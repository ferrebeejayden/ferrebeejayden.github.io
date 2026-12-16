/**
 * Training calendar card: the month grid with a day-detail sheet. On phones it starts as this
 * week only (one row) and expands to the month; on wider screens the month is always shown.
 * `footer` adds rows under the grid inside the same card (the week's numbers and plan).
 */
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { addDays, addMonths, daysInMonth, startOfMonth, startOfWeek, type DayKey } from '@/core/dates';
import { calendarRange, type CalendarDay } from '@/db/repos/programs';
import { useSharedLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { InfoButton } from '@/ui/components';
import { Card, IconButton } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { DaySheet } from './DaySheet';
import { MonthCalendar } from './MonthCalendar';

export const CALENDAR_TABLES = ['workout_sessions', 'scheduled_workouts', 'programs', 'program_days', 'workout_templates', 'cardio_sessions'];

/** The calendar days from `from` to `to`, read once per render pass however many components show them. */
export function useCalendarRange(from: DayKey, to: DayKey): CalendarDay[] {
  return useSharedLive(`calendarRange:${from}:${to}`, () => calendarRange(from, to), CALENDAR_TABLES);
}

export function CalendarCard({ collapsible, templates, footer }: { collapsible: boolean; templates: { id: string; name: string }[]; footer?: ReactNode }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const t = useToday();
  const [month, setMonth] = useState(startOfMonth(t));
  const [selected, setSelected] = useState<DayKey | null>(null);
  const [expanded, setExpanded] = useState(false);
  const week = collapsible && !expanded;
  const weekFrom = startOfWeek(t, prefs.week_start);
  const gridFrom = week ? weekFrom : startOfWeek(month, prefs.week_start);
  const gridTo = week ? addDays(weekFrom, 6) : addDays(month, daysInMonth(month) + 7);
  const range = useCalendarRange(gridFrom, gridTo);
  const days = useMemo(() => new Map(range.map((d) => [d.date, d])), [range]);
  const otherMonth = startOfMonth(t) !== month;
  const toggle = collapsible ? (
    <IconButton
      name={expanded ? 'chevron-up' : 'chevron-down'}
      size={20}
      label={expanded ? 'Show this week only' : 'Show the whole month'}
      onPress={() => {
        if (expanded) setMonth(startOfMonth(t));
        setExpanded(!expanded);
      }}
    />
  ) : null;
  return (
    <>
      {/* Narrower side padding so day cells stay 44 pt even on a 360 px wide phone. */}
      <Card style={{ paddingHorizontal: space.sm, paddingVertical: space.md, overflow: 'hidden' }}>
        <MonthCalendar
          month={month}
          days={days}
          weekStart={prefs.week_start}
          selected={selected}
          onSelect={setSelected}
          onMonth={(d) => setMonth(addMonths(month, d))}
          mode={week ? 'week' : 'month'}
          weekOf={t}
          title={week ? 'This week' : undefined}
          legend={!week}
          headerRight={
            <>
              <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <InfoButton topic="training_week_strip" label="What the calendar marks mean" />
              </View>
              {!week && otherMonth && <IconButton name="today-outline" size={20} label="Back to this month" onPress={() => setMonth(startOfMonth(t))} />}
              {toggle}
            </>
          }
        />
        {footer ? <View style={{ marginHorizontal: -space.sm, marginBottom: -space.md, marginTop: space.sm, borderTopWidth: 1, borderTopColor: c.border }}>{footer}</View> : null}
      </Card>
      <DaySheet day={selected ? (days.get(selected) ?? null) : null} onClose={() => setSelected(null)} templates={templates} />
    </>
  );
}
