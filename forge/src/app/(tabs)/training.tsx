import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { addDays, addMonths, dayKey, daysInMonth, formatDay, formatMinutes, relativeDay, startOfMonth, startOfWeek, type DayKey } from '@/core/dates';
import { weeklyStreaks } from '@/core/training/stats';
import { activeProgram, calendarRange, deleteScheduled, listPrograms, moveScheduled, programPosition, scheduleWorkout, skipScheduled, type CalendarDay } from '@/db/repos/programs';
import { allWorkoutDates, sessionTotals } from '@/db/repos/sessions';
import { listFolders, listTemplates, type TemplateSummary } from '@/db/repos/templates';
import { FolderSheet } from '@/features/training/FolderSheet';
import { MonthCalendar, STATUS_LABEL } from '@/features/training/MonthCalendar';
import { TodayWorkoutCard } from '@/features/training/TodayWorkoutCard';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { startEmptyFlow, startTemplateFlow } from '@/features/workout/start';
import { useWorkout } from '@/state/workout';
import { Sheet, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { Badge, Button, Card, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const TABLES = ['workout_sessions', 'scheduled_workouts', 'programs', 'program_days', 'workout_templates', 'template_exercises', 'cardio_sessions'];

export default function Training() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const profile = useProfile();
  const t = useToday();
  const [month, setMonth] = useState(startOfMonth(t));
  const [selected, setSelected] = useState<DayKey | null>(null);
  const [folderSheet, setFolderSheet] = useState(false);

  const gridFrom = startOfWeek(month, prefs.week_start);
  const gridTo = addDays(month, daysInMonth(month) + 7);
  const days = useLive(() => new Map(calendarRange(gridFrom, gridTo).map((d) => [d.date, d])), [gridFrom, gridTo], TABLES);
  const program = useLive(activeProgram, [], TABLES);
  const programs = useLive(listPrograms, [], TABLES);
  const templates = useLive(listTemplates, [], TABLES);
  const folders = useLive(listFolders, [], ['template_folders']);
  const groups = [
    ...folders.map((f) => ({ id: f.id, name: f.name, list: templates.filter((tp) => tp.folder_id === f.id) })),
    { id: null, name: folders.length ? 'Other' : null, list: templates.filter((tp) => !tp.folder_id || !folders.some((f) => f.id === tp.folder_id)) },
  ].filter((g) => g.list.length);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const dates = useLive(allWorkoutDates, [], ['workout_sessions']);
  const sessionCount = useLive(() => sessionTotals().count, [], ['workout_sessions']);

  const weekFrom = startOfWeek(t, prefs.week_start);
  const week = useLive(() => calendarRange(weekFrom, addDays(weekFrom, 6)), [weekFrom], TABLES);
  const weekDone = week.filter((d) => d.status === 'completed' || d.status === 'unplanned_workout').length;
  const weekPlanned = week.filter((d) => d.scheduled.some((s) => s.kind === 'workout')).length || profile.training_days.length;
  const streak = useMemo(() => weeklyStreaks(dates, t, prefs.week_start, () => Math.max(1, Math.min(weekPlanned, 3))), [dates, t, prefs.week_start, weekPlanned]);

  return (
    <Screen
      tabBar
      title="Training"
      right={
        <>
          <IconButton name="time-outline" label="Workout history" onPress={() => router.push('/history')} />
          <IconButton name="stats-chart-outline" label="Progress" onPress={() => router.push('/progress')} />
          <IconButton name="library-outline" label="Exercise library" onPress={() => router.push('/exercises')} />
        </>
      }
    >
      <TodayWorkoutCard />

      {/* Consistency */}
      <Row gap={space.sm}>
        <StatTile label="This week" value={`${weekDone}/${weekPlanned}`} sub="workouts" style={{ flex: 1 }} />
        <StatTile label="Week streak" value={String(streak.current)} sub={`best ${streak.longest}`} style={{ flex: 1 }} accent={streak.current > 0} />
        <StatTile label="Total" value={sessionCount.toLocaleString()} sub={sessionCount === 1 ? 'workout' : 'workouts'} style={{ flex: 1 }} onPress={() => router.push('/history')} />
      </Row>

      {/* Calendar: narrower side padding so day cells stay 44 pt even on a 360 px wide phone. */}
      <Card style={{ paddingHorizontal: space.sm }}>
        <MonthCalendar month={month} days={days} weekStart={prefs.week_start} selected={selected} onSelect={setSelected} onMonth={(d) => setMonth(addMonths(month, d))} />
      </Card>

      {/* Programs */}
      <Section title="Training plans" action="New" onAction={() => router.push('/programs/edit')}>
        {programs.length ? (
          <Group>
            {programs.map((p) => {
              const pp = p.status === 'active' && program ? programPosition(program, t) : null;
              return (
                <ListRow
                  key={p.id}
                  icon={p.status === 'active' ? 'flash' : 'albums-outline'}
                  iconColor={p.status === 'active' ? c.accent : undefined}
                  title={p.name}
                  subtitle={`${p.workoutDays} days/${p.cycleDays === 7 ? 'week' : `${p.cycleDays}-day cycle`} · ${p.lengthWeeks} weeks${pp ? ` · Week ${pp.week}` : ''}`}
                  value={p.status === 'active' ? 'Active' : p.status === 'paused' ? 'Paused' : p.status === 'completed' ? 'Done' : 'Draft'}
                  onPress={() => router.push({ pathname: '/programs/[id]', params: { id: p.id } })}
                />
              );
            })}
          </Group>
        ) : (
          <Card level={2} onPress={() => router.push('/programs/edit')}>
            <Text variant="bodyStrong">Build a training plan</Text>
            <Text variant="small" tone="muted">
              Schedule your saved workouts across the week, add blocks and deloads. Missed days can be shifted; rest days are never counted as missed.
            </Text>
          </Card>
        )}
      </Section>

      {/* Templates */}
      <Section title="My workouts" action="New" onAction={() => router.push({ pathname: '/templates/[id]', params: { id: 'new' } })}>
        {templates.length ? (
          <Stack gap={space.sm}>
            {groups.map((g) => (
              <Stack key={g.id ?? 'none'} gap={space.sm}>
                {g.name && (
                  <Row justify="space-between">
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${g.name}, ${g.list.length} workouts`}
                      aria-expanded={!closed[g.id ?? 'none']}
                      onPress={() => setClosed((x) => ({ ...x, [g.id ?? 'none']: !x[g.id ?? 'none'] }))}
                      onLongPress={g.id ? () => setFolderSheet(true) : undefined}
                      style={{ minHeight: 44, justifyContent: 'center', flex: 1 }}
                    >
                      <Row gap={space.xs}>
                        <Icon name={closed[g.id ?? 'none'] ? 'chevron-forward' : 'chevron-down'} size={16} color={c.textMuted} />
                        <Icon name="folder-outline" size={16} color={c.textMuted} />
                        <Text variant="smallStrong" tone="muted">
                          {g.name} · {g.list.length}
                        </Text>
                      </Row>
                    </Pressable>
                    {g.id && <IconButton name="ellipsis-horizontal" size={18} color={c.textMuted} label={`Manage collections`} onPress={() => setFolderSheet(true)} />}
                  </Row>
                )}
                {!closed[g.id ?? 'none'] && g.list.map((tp) => <TemplateCard key={tp.id} tp={tp} />)}
              </Stack>
            ))}
          </Stack>
        ) : (
          <EmptyState
            icon="list-outline"
            title="No saved workouts yet"
            message="Build a workout, or save any finished workout for later."
            action="Build a workout"
            onAction={() => router.push({ pathname: '/templates/[id]', params: { id: 'new' } })}
          />
        )}
      </Section>

      <Section title="More">
        <Group>
          <ListRow icon="business-outline" title="Gyms & equipment" subtitle="Machine settings per gym, plates, bars" onPress={() => router.push('/gyms')} />
          <ListRow icon="trophy-outline" title="Personal records" onPress={() => router.push('/progress/records')} />
          <ListRow icon="body-outline" title="Muscle volume & recovery" onPress={() => router.push('/progress')} />
        </Group>
      </Section>

      <DaySheet day={selected ? (days.get(selected) ?? null) : null} onClose={() => setSelected(null)} templates={templates} />
      <FolderSheet visible={folderSheet} onClose={() => setFolderSheet(false)} />
    </Screen>
  );
}

function DaySheet({ day, onClose, templates }: { day: CalendarDay | null; onClose: () => void; templates: { id: string; name: string }[] }) {
  const [adding, setAdding] = useState(false);
  const t = useToday();
  if (!day) return null;
  return (
    <Sheet visible={!!day} onClose={() => (setAdding(false), onClose())} title={`${relativeDay(day.date)} · ${formatDay(day.date, 'short')}`}>
      <Stack gap={space.md}>
        {STATUS_LABEL[day.status] ? <Badge label={STATUS_LABEL[day.status]} tone={day.status === 'missed' ? 'danger' : day.status === 'rest' ? 'muted' : 'accent'} style={{ alignSelf: 'flex-start' }} /> : null}
        {day.sessions.map((s) => (
          <ListRow
            key={s.id}
            icon="checkmark-circle"
            title={s.name}
            subtitle={s.duration_sec ? formatMinutes(s.duration_sec / 60) : undefined}
            onPress={() => (onClose(), router.push({ pathname: '/history/[id]', params: { id: s.id } }))}
          />
        ))}
        {day.scheduled.map((s) => (
          <Card key={s.id} level={2}>
            <Stack gap={space.sm}>
              <Text variant="bodyStrong">{s.kind === 'rest' ? 'Planned rest' : (s.template_name ?? s.title ?? s.kind)}</Text>
              <Text variant="caption" tone="muted">
                {s.status === 'completed' ? 'Completed' : s.status === 'skipped' ? 'Skipped' : 'Planned'}
                {s.is_deload ? ' · Deload week' : ''}
              </Text>
              {s.status !== 'completed' && (
                <Row gap={space.xs} wrap>
                  {s.kind === 'workout' && s.template_id && day.date <= t && s.status === 'planned' && (
                    <Button size="sm" title="Start" onPress={() => (onClose(), startTemplateFlow(s.template_id!, { scheduledId: s.id, programId: s.program_id, deload: !!s.is_deload }))} />
                  )}
                  <Button size="sm" variant="secondary" title="Move +1 day" onPress={() => (moveScheduled(s.id, addDays(s.date, 1)), toast('Moved to the next day'))} />
                  {s.kind === 'workout' && <Button size="sm" variant="secondary" title={s.status === 'skipped' ? 'Unskip' : 'Skip'} onPress={() => skipScheduled(s.id, s.status !== 'skipped')} />}
                  <Button size="sm" variant="ghost" title="Remove" onPress={() => deleteScheduled(s.id)} />
                </Row>
              )}
            </Stack>
          </Card>
        ))}
        {!day.sessions.length && !day.scheduled.length && (
          <Text tone="muted" variant="small">
            Nothing planned.
          </Text>
        )}
        {adding ? (
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Schedule a saved workout</Text>
            {templates.map((tp) => (
              <ListRow key={tp.id} title={tp.name} onPress={() => (scheduleWorkout({ date: day.date, templateId: tp.id }), setAdding(false))} />
            ))}
            <ListRow title="Rest day" icon="moon-outline" onPress={() => (scheduleWorkout({ date: day.date, kind: 'rest' }), setAdding(false))} />
            <ListRow title="Cardio" icon="bicycle-outline" onPress={() => (scheduleWorkout({ date: day.date, kind: 'cardio', title: 'Cardio' }), setAdding(false))} />
          </Stack>
        ) : (
          <Row gap={space.sm}>
            <Button title="Plan something" icon="calendar-outline" variant="secondary" onPress={() => setAdding(true)} style={{ flex: 1 }} />
            {day.date === t && <Button title="Freestyle workout" onPress={() => (onClose(), startEmptyFlow())} style={{ flex: 1 }} />}
          </Row>
        )}
        {day.date < t && !day.sessions.length && (
          <Button
            title="Log a past workout"
            variant="ghost"
            onPress={() => {
              onClose();
              const w = useWorkout.getState();
              if (w.draft) return router.push('/workout');
              w.startEmpty('Workout');
              const d = useWorkout.getState().draft!;
              useWorkout.getState().startDraft({ ...d, startedAt: new Date(`${day.date}T18:00:00`).getTime() });
              router.push('/workout');
            }}
          />
        )}
      </Stack>
    </Sheet>
  );
}

function TemplateCard({ tp }: { tp: TemplateSummary }) {
  const rel = tp.last_used_at ? relativeDay(dayKey(tp.last_used_at)) : null;
  // "today", "3 days ago", or a date as written ("Mon 12 Nov").
  const lastUsed = rel && (rel === 'Today' || rel === 'Yesterday' || rel.endsWith(' ago')) ? rel.toLowerCase() : rel;
  return (
    <Card level={1} onPress={() => router.push({ pathname: '/templates/[id]', params: { id: tp.id } })}>
      <Row justify="space-between" align="flex-start">
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="h3">{tp.name}</Text>
          <Text variant="small" tone="muted" numberOfLines={2}>
            {tp.exercise_names || 'No exercises'}
          </Text>
          <Text variant="caption" tone="faint">
            {tp.exercise_count} exercise{tp.exercise_count === 1 ? '' : 's'} · {tp.set_count} sets{lastUsed ? ` · Last used ${lastUsed}` : ''}
          </Text>
        </View>
        <Button title="Start" icon="play" size="sm" variant="tonal" onPress={() => startTemplateFlow(tp.id)} accessibilityLabel={`Start ${tp.name}`} />
      </Row>
    </Card>
  );
}
