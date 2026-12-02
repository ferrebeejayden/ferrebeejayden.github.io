import { useState } from 'react';

import { hmToMinutes, today, WEEKDAY_SHORT, type DayKey } from '@/core/dates';
import { scheduleLabel } from '@/core/health/habits';
import { formatClockMin } from '@/core/health/time';
import { habitsForDay, habitStats, listHabits, reorderHabits, type Habit } from '@/db/repos/health';
import { HabitRow, HabitSheet } from '@/features/health/HabitParts';
import { DayStepper, Note } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { IconButton, Row } from '@/ui/primitives';

const TABLES = ['habits', 'habit_logs'];
const pct = (p: number | null) => (p == null ? '—' : `${Math.round(p * 100)}%`);

export default function HabitsScreen() {
  const t = today();
  const [date, setDate] = useState<DayKey>(t);
  const [sheet, setSheet] = useState<{ habit: Habit | null } | null>(null);
  const items = useLive(() => habitsForDay(date), [date], TABLES);
  const all = useLive(() => listHabits({ includeInactive: true }), [], TABLES);
  const stats = useLive(() => new Map(all.filter((h) => h.active).map((h) => [h.id, habitStats(h.id, t)])), [all, t], TABLES);
  const active = all.filter((h) => h.active);
  const paused = all.filter((h) => !h.active);
  const move = (i: number, d: -1 | 1) => {
    const ids = active.map((h) => h.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    reorderHabits([...ids, ...paused.map((h) => h.id)]);
  };

  return (
    <Screen title="Habits" back right={<IconButton name="add" label="New habit" onPress={() => setSheet({ habit: null })} />}>
      <DayStepper date={date} onChange={setDate} />
      {items.length ? (
        <Group>
          {items.map((h) => (
            <HabitRow key={h.habit.id} item={h} date={date} onEdit={() => setSheet({ habit: h.habit })} />
          ))}
        </Group>
      ) : (
        <EmptyState
          icon="checkmark-done-outline"
          title="No habits yet"
          message="Pick something small you want to do regularly. Check it off each day to build a streak."
          action="New habit"
          onAction={() => setSheet({ habit: null })}
        />
      )}

      {active.length > 0 && (
        <Section title="Consistency" hint="Streaks count scheduled days only. Today stays open until it ends.">
          <Group>
            {active.map((h, i) => {
              const s = stats.get(h.id);
              const sub = [
                `${scheduleLabel(h.days, WEEKDAY_SHORT)}${h.target > 1 ? ` · ${h.target}${h.unit ? ` ${h.unit}` : '×'}` : ''}`,
                h.reminder_time ? `reminder ${formatClockMin(hmToMinutes(h.reminder_time))}` : null,
                s ? `7d ${pct(s.last7.pct)} · 30d ${pct(s.last30.pct)} · best ${s.streak.longest}` : null,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <ListRow
                  key={h.id}
                  title={h.name}
                  subtitle={sub}
                  value={s ? `${s.streak.current} day${s.streak.current === 1 ? '' : 's'}` : undefined}
                  onPress={() => setSheet({ habit: h })}
                  chevron={false}
                  right={
                    active.length > 1 ? (
                      <Row gap={0}>
                        <IconButton name="arrow-up" label={`Move ${h.name} up`} disabled={i === 0} onPress={() => move(i, -1)} />
                        <IconButton name="arrow-down" label={`Move ${h.name} down`} disabled={i === active.length - 1} onPress={() => move(i, 1)} />
                      </Row>
                    ) : undefined
                  }
                />
              );
            })}
          </Group>
        </Section>
      )}

      {paused.length > 0 && (
        <Section title="Paused">
          <Group>
            {paused.map((h) => (
              <ListRow key={h.id} title={h.name} subtitle="Tap to edit or resume" onPress={() => setSheet({ habit: h })} />
            ))}
          </Group>
        </Section>
      )}
      <Note>Reminders are local notifications on this device and respect your quiet hours.</Note>
      <HabitSheet visible={!!sheet} habit={sheet?.habit} onClose={() => setSheet(null)} />
    </Screen>
  );
}
