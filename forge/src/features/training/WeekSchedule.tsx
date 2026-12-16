/**
 * This week by name (1.5.1): each day of the user's week with what is planned ("Upper", "Rest")
 * and how it went (done, today, missed, moved), plus the week's completion. The calendar above
 * shows the month; this list answers "what am I doing this week?" without opening days. Tapping
 * a day opens the same day sheet as the calendar (start, move, skip, swap). Shown only when the
 * week has something planned.
 */
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { addDays, formatDay, startOfWeek, WEEKDAY_SHORT, weekday, type DayKey } from '@/core/dates';
import { calendarRange, type CalendarDay } from '@/db/repos/programs';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { TextAction } from '@/ui/layout';
import { Card, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { CALENDAR_TABLES } from './CalendarCard';
import { DaySheet } from './DaySheet';
import { weekProgress } from './weekProgress';

export interface WeekRow {
  date: DayKey;
  /** "Mon 14". */
  label: string;
  /** "Upper", "Push + Run", "Rest", "Active recovery". */
  title: string;
  state: 'done' | 'today' | 'planned' | 'missed' | 'moved' | 'skipped' | 'rest' | 'extra';
  /** True for rest, cardio and recovery days (shown quieter). */
  light: boolean;
}

/** The week's rows from calendar days (pure; see calendarRange). */
export function weekRows(days: readonly CalendarDay[], today: DayKey): WeekRow[] {
  return days.map((d) => {
    const work = d.scheduled.filter((s) => s.kind === 'workout');
    const other = d.scheduled.find((s) => s.kind !== 'workout' && s.kind !== 'rest');
    const names = work.map((s) => s.template_name ?? s.title ?? 'Workout');
    const label = `${WEEKDAY_SHORT[weekday(d.date)]} ${Number(d.date.slice(8))}`;
    if (work.length) {
      const open = work.filter((s) => s.status === 'planned');
      const done = work.every((s) => s.status === 'completed') || (d.status === 'completed' && !open.length);
      const skipped = work.every((s) => s.status === 'skipped');
      const moved = open.some((s) => s.original_date && s.original_date !== s.date && !d.shifted?.includes(s.id));
      const state: WeekRow['state'] = done ? 'done' : skipped ? 'skipped' : d.status === 'missed' ? 'missed' : d.date === today ? 'today' : moved ? 'moved' : 'planned';
      return { date: d.date, label, title: names.join(' + '), state, light: false };
    }
    if (d.sessions.length) return { date: d.date, label, title: d.sessions.map((s) => s.name).join(' + '), state: 'extra', light: false };
    if (other) return { date: d.date, label, title: other.template_name ?? other.title ?? (other.kind === 'cardio' ? 'Cardio' : 'Active recovery'), state: d.date === today ? 'today' : 'rest', light: true };
    return { date: d.date, label, title: 'Rest', state: 'rest', light: true };
  });
}

const STATE_TEXT: Record<WeekRow['state'], string | null> = { done: 'Done', today: 'Today', planned: null, missed: 'Missed', moved: 'Moved', skipped: 'Skipped', rest: null, extra: 'Extra' };

export function WeekSchedule({
  templates,
  fallback = null,
  calendarOpen,
  onCalendar,
}: {
  templates: { id: string; name: string }[];
  /** Shown instead when nothing is planned this week (the Training tab's week strip). */
  fallback?: ReactNode;
  calendarOpen?: boolean;
  /** Adds a Calendar toggle to the header (the month is shown by the screen). */
  onCalendar?: () => void;
}) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const t = useToday();
  const from = startOfWeek(t, prefs.week_start);
  const days = useLive(() => calendarRange(from, addDays(from, 6)), [from], CALENDAR_TABLES);
  const [open, setOpen] = useState<DayKey | null>(null);
  const planned = days.some((d) => d.scheduled.some((s) => s.kind === 'workout'));
  if (!planned) return <>{fallback}</>;
  const rows = weekRows(days, t);
  const p = weekProgress(days);
  const icon = (r: WeekRow): { name: IconName; color: string } =>
    r.state === 'done' || r.state === 'extra'
      ? { name: 'checkmark-circle', color: c.success }
      : r.state === 'missed'
        ? { name: 'alert-circle-outline', color: c.warning }
        : r.state === 'today'
          ? { name: 'play-circle', color: c.accent }
          : r.state === 'skipped'
            ? { name: 'remove-circle-outline', color: c.textFaint }
            : r.light
              ? { name: 'moon-outline', color: c.textFaint }
              : { name: 'ellipse-outline', color: c.textMuted };
  return (
    <Card padded={false} style={{ paddingVertical: space.md }}>
      <Row justify="space-between" style={{ paddingHorizontal: space.lg, paddingBottom: space.xs }}>
        <Row gap={space.sm} style={{ flexShrink: 1 }}>
          <Text variant="bodyStrong" accessibilityRole="header">
            This week
          </Text>
          <Text variant="small" tone="muted" accessibilityLabel={`${p.done} of ${p.planned} planned workouts done this week`}>
            {p.done} of {p.planned} done
          </Text>
        </Row>
        {onCalendar && <TextAction label={calendarOpen ? 'Hide month' : 'Month'} onPress={onCalendar} accessibilityLabel={calendarOpen ? 'Hide the month calendar' : 'Show the month calendar'} />}
      </Row>
      <View>
        {rows.map((r) => {
          const ic = icon(r);
          const state = STATE_TEXT[r.state];
          return (
            <Pressable
              key={r.date}
              accessibilityRole="button"
              accessibilityLabel={`${formatDay(r.date, 'long')}: ${r.title}${state ? `, ${state.toLowerCase()}` : ''}. Open day`}
              onPress={() => setOpen(r.date)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                minHeight: 44,
                paddingHorizontal: space.lg,
                backgroundColor: pressed ? c.surface2 : r.date === t ? c.accentSoft : 'transparent',
                borderRadius: r.date === t ? radius.md : 0,
              })}
              {...insetFocus}
            >
              <Text variant="small" tone={r.light ? 'faint' : 'muted'} tabular style={{ width: 52 }}>
                {r.label}
              </Text>
              <Icon name={ic.name} size={16} color={ic.color} />
              <Text variant={r.light ? 'small' : 'body'} tone={r.light ? 'muted' : undefined} weight={r.light ? undefined : '600'} numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
                {r.title}
              </Text>
              {state && (
                <Text variant="caption" tone={r.state === 'missed' ? 'warning' : r.state === 'today' ? 'accent' : 'muted'} weight="600">
                  {state}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
      <DaySheet day={open ? (days.find((d) => d.date === open) ?? null) : null} onClose={() => setOpen(null)} templates={templates} />
    </Card>
  );
}
