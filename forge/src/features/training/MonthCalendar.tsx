import type { ReactNode } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { addDays, formatDay, monthGrid, MONTHS, startOfWeek, today, WEEKDAY_LETTER, WEEKDAY_LONG, weekdayOrder, type DayKey } from '@/core/dates';
import type { DayStatus } from '@/core/training/stats';
import type { CalendarDay } from '@/db/repos/programs';
import { IconButton, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

export const STATUS_LABEL: Record<DayStatus, string> = {
  completed: 'Completed',
  unplanned_workout: 'Workout',
  planned: 'Planned',
  rescheduled: 'Rescheduled',
  missed: 'Missed',
  rest: 'Rest day',
  cardio: 'Cardio',
  active_recovery: 'Active recovery',
  none: '',
};

/**
 * Month grid of training days (done, planned, rescheduled, rest, missed, cardio, active
 * recovery; "×2" on a day with two workouts). Rows moved by a whole-plan shift count as planned,
 * not rescheduled (calendarRange). `mode="week"` shows only
 * the week containing `weekOf` (the compact view on phones). Day cells stay at least 44 pt.
 */
export function MonthCalendar({
  month,
  days,
  weekStart,
  selected,
  onSelect,
  onMonth,
  mode = 'month',
  weekOf,
  title,
  headerRight,
  legend = true,
}: {
  month: DayKey;
  days: Map<DayKey, CalendarDay>;
  weekStart: number;
  selected?: DayKey | null;
  onSelect: (d: DayKey) => void;
  onMonth: (delta: number) => void;
  mode?: 'month' | 'week';
  weekOf?: DayKey;
  /** Replaces the month name in the header (e.g. "This week"). */
  title?: string;
  /** Extra controls at the end of the header row (e.g. expand / collapse). */
  headerRight?: ReactNode;
  legend?: boolean;
}) {
  const { c } = useTheme();
  const t = today();
  const week = mode === 'week';
  const grid = week ? { from: startOfWeek(weekOf ?? t, weekStart), cells: 7 } : monthGrid(month, weekStart);
  const gridStart = grid.from;
  const cells = grid.cells;
  const [y, m] = month.split('-').map(Number);
  // Column headings from the first day of the user's week (Settings › Units).
  const letters = weekdayOrder(weekStart).map((i) => ({ letter: WEEKDAY_LETTER[i], name: WEEKDAY_LONG[i] }));

  return (
    <View style={{ gap: space.sm }}>
      <Row justify="space-between">
        <Text variant="h3" accessibilityRole="header" style={{ flexShrink: 1 }}>
          {title ?? `${MONTHS[m - 1]} ${y}`}
        </Text>
        <Row gap={0}>
          {!week && (
            <>
              <IconButton name="chevron-back" size={20} label="Previous month" onPress={() => onMonth(-1)} />
              <IconButton name="chevron-forward" size={20} label="Next month" onPress={() => onMonth(1)} />
            </>
          )}
          {headerRight}
        </Row>
      </Row>
      <View style={{ flexDirection: 'row' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {letters.map((l) => (
          <Text key={l.name} variant="caption" tone="muted" center style={{ flex: 1 }}>
            {l.letter}
          </Text>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {Array.from({ length: cells }, (_, i) => {
          const d = addDays(gridStart, i);
          const inMonth = week || d.slice(0, 7) === month.slice(0, 7);
          const info = days.get(d);
          const st = info?.status ?? 'none';
          const filled = st === 'completed' || st === 'unplanned_workout';
          // A workout moved here: the planned outline, dashed (the day it left shows nothing).
          const upcoming = st === 'planned' || st === 'rescheduled';
          const isToday = d === t;
          const sel = selected === d;
          const workouts = info ? info.scheduled.filter((s) => s.kind === 'workout').length : 0;
          return (
            <Pressable
              key={d}
              onPress={() => onSelect(d)}
              accessibilityRole="button"
              accessibilityLabel={`${formatDay(d, 'long')}${STATUS_LABEL[st] ? `, ${STATUS_LABEL[st]}` : ''}${workouts > 1 ? `, ${workouts} workouts` : ''}${isToday ? ', today' : ''}`}
              {...(Platform.OS === 'web' ? { 'aria-pressed': sel } : { 'aria-selected': sel })}
              style={{ width: `${100 / 7}%`, aspectRatio: 1, maxHeight: 56, padding: 3 }}
            >
              <View
                style={{
                  flex: 1,
                  borderRadius: radius.md,
                  alignItems: 'center',
                  justifyContent: 'center',
                  // Today: a tinted cell, so it reads apart from a planned day's ring.
                  backgroundColor: filled ? c.accent : sel ? c.surface3 : isToday ? c.accentDim : 'transparent',
                  borderWidth: upcoming || isToday ? 1.5 : 0,
                  borderStyle: st === 'rescheduled' ? 'dashed' : 'solid',
                  borderColor: upcoming ? c.accent : c.textMuted,
                  opacity: inMonth ? 1 : 0.35,
                }}
              >
                {workouts > 1 && (
                  <Text variant="caption" tabular style={{ position: 'absolute', top: 1, right: 4, fontSize: 9, lineHeight: 11, color: filled ? c.onAccent : c.textMuted }}>
                    ×{workouts}
                  </Text>
                )}
                <Text variant="smallStrong" tabular style={{ color: filled ? c.onAccent : isToday ? c.accent : st === 'rest' ? c.textFaint : c.text }}>
                  {Number(d.slice(8))}
                </Text>
                {(st === 'missed' || st === 'cardio' || st === 'rest' || st === 'active_recovery') && (
                  <View
                    style={{
                      position: 'absolute',
                      bottom: 4,
                      width: st === 'rest' ? 10 : 5,
                      height: st === 'rest' ? 2 : 5,
                      borderRadius: 3,
                      backgroundColor: st === 'missed' ? c.danger : st === 'cardio' ? c.info : st === 'active_recovery' ? c.category.recovery : c.textFaint,
                    }}
                  />
                )}
              </View>
            </Pressable>
          );
        })}
      </View>
      {legend && (
        <Row gap={space.md} wrap>
          <Legend swatch={<View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: c.accent }} />} label="Done" />
          <Legend swatch={<View style={{ width: 12, height: 12, borderRadius: 4, borderWidth: 1.5, borderColor: c.accent }} />} label="Planned" />
          <Legend swatch={<View style={{ width: 12, height: 12, borderRadius: 4, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.accent }} />} label="Rescheduled" />
          <Legend swatch={<View style={{ width: 10, height: 2, backgroundColor: c.textFaint }} />} label="Rest" />
          <Legend swatch={<View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.danger }} />} label="Missed" />
          <Legend swatch={<View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.info }} />} label="Cardio" />
          <Legend swatch={<View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.category.recovery }} />} label="Recovery" />
        </Row>
      )}
    </View>
  );
}

function Legend({ swatch, label }: { swatch: ReactNode; label: string }) {
  return (
    <Row gap={6}>
      {swatch}
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </Row>
  );
}
