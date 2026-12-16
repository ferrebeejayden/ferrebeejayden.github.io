import { useState } from 'react';

import { hmToMinutes, today, type DayKey } from '@/core/dates';
import { formatClockMin } from '@/core/health/time';
import { habitsForDay, habitStats, listHabits, reorderHabits, type Habit } from '@/db/repos/health';
import { MetricHero, useMetricColors } from '@/features/health/dashboard';
import { longDate, scheduleText } from '@/features/health/format';
import { HabitRow, HabitSheet } from '@/features/health/HabitParts';
import { DayStepper, Note } from '@/features/health/ui';
import { DetailSplit, InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { Ring } from '@/ui/charts';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Card, IconButton, Row, Text } from '@/ui/primitives';

const TABLES = ['habits', 'habit_logs'];
const pct = (p: number | null) => (p == null ? '—' : `${Math.round(p * 100)}%`);

export default function HabitsScreen() {
  const color = useMetricColors().habits;
  const prefs = usePrefs();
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

  const scheduled = items.filter((h) => h.scheduled);
  const done = scheduled.filter((h) => h.done).length;
  const dayName = date === t ? 'today' : longDate(date);

  return (
    <Screen title="Habits" subtitle="Small daily actions and streaks" back width="default" right={<IconButton name="add" label="New habit" onPress={() => setSheet({ habit: null })} />}>
      <DayStepper date={date} onChange={setDate} />
      <DetailSplit
        main={
          <>
            {items.length > 0 && (
              <MetricHero
                metric="habits"
                label={date === t ? 'Today' : longDate(date)}
                value={scheduled.length ? `${done}/${scheduled.length}` : null}
                caption={scheduled.length ? (done >= scheduled.length ? `All done ${dayName}` : `${scheduled.length - done} left ${dayName}`) : `Nothing scheduled ${dayName}. Enjoy the day off.`}
                accessibilityLabel={scheduled.length ? `Habits ${dayName}, ${done} of ${scheduled.length} done` : `No habits scheduled ${dayName}`}
                aside={
                  scheduled.length ? (
                    <Ring value={done / scheduled.length} size={72} stroke={8} color={color} accessibilityLabel={`${Math.round((done / scheduled.length) * 100)} percent done`}>
                      <Text variant="smallStrong" tabular>
                        {Math.round((done / scheduled.length) * 100)}%
                      </Text>
                    </Ring>
                  ) : undefined
                }
              />
            )}
            {items.length ? (
              <Group>
                {items.map((h) => (
                  <HabitRow key={h.habit.id} item={h} date={date} onEdit={() => setSheet({ habit: h.habit })} />
                ))}
              </Group>
            ) : (
              <Card padded={false}>
                <EmptyState
                  icon="checkmark-done-outline"
                  title="No habits yet"
                  message="Pick something small you want to do regularly. Check it off each day to build a streak."
                  action="New habit"
                  onAction={() => setSheet({ habit: null })}
                />
              </Card>
            )}
          </>
        }
        side={
          <>
            {active.length > 0 && (
              <InfoSection title="Consistency" hint="Streaks count scheduled days only. Today stays open until it ends.">
                <Group>
                  {active.map((h, i) => {
                    const s = stats.get(h.id);
                    const sub = [
                      `${scheduleText(h.days, prefs.week_start)}${h.target > 1 ? ` · ${h.target}${h.unit ? ` ${h.unit}` : '×'}` : ''}`,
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
              </InfoSection>
            )}

            {paused.length > 0 && (
              <InfoSection title="Paused">
                <Group>
                  {paused.map((h) => (
                    <ListRow key={h.id} title={h.name} subtitle="Tap to edit or resume" onPress={() => setSheet({ habit: h })} />
                  ))}
                </Group>
              </InfoSection>
            )}
            <Note>In the iPhone and Android apps, reminders are notifications on the phone and respect your quiet hours. The web app can’t send them; today’s habits are on the Health tab.</Note>
          </>
        }
      />
      <HabitSheet visible={!!sheet} habit={sheet?.habit} onClose={() => setSheet(null)} />
    </Screen>
  );
}
