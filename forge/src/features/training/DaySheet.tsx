/**
 * What happened or is planned on one calendar day: logged workouts, planned sessions (start,
 * move, skip, remove), plan something new, start a freestyle workout today, or log a past
 * workout for an earlier day.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { addDays, formatDay, relativeDay } from '@/core/dates';
import { durationLabel } from '@/core/training/templateStats';
import { deleteScheduled, moveScheduled, scheduleWorkout, skipScheduled, type CalendarDay } from '@/db/repos/programs';
import { startEmptyFlow, startTemplateFlow } from '@/features/workout/start';
import { useToday } from '@/hooks/useToday';
import { useWorkout } from '@/state/workout';
import { IconTile } from '@/ui/components';
import { Sheet, toast } from '@/ui/inputs';
import { Group, ListRow } from '@/ui/layout';
import { Badge, Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { STATUS_LABEL } from './MonthCalendar';

/** Starts a workout dated on an earlier day (finishing it saves it on that day). */
export function logPastWorkout(date: string) {
  const w = useWorkout.getState();
  if (w.draft) return router.push('/workout');
  w.startEmpty('Workout');
  const d = useWorkout.getState().draft!;
  useWorkout.getState().startDraft({ ...d, startedAt: new Date(`${date}T18:00:00`).getTime() });
  router.push('/workout');
}

export function DaySheet({ day, onClose, templates }: { day: CalendarDay | null; onClose: () => void; templates: { id: string; name: string }[] }) {
  const { c } = useTheme();
  const [adding, setAdding] = useState(false);
  const t = useToday();
  if (!day) return null;
  const close = () => {
    setAdding(false);
    onClose();
  };
  return (
    <Sheet visible={!!day} onClose={close} title={`${relativeDay(day.date, t)} · ${formatDay(day.date, 'short')}`}>
      <Stack gap={space.md}>
        {STATUS_LABEL[day.status] ? <Badge label={STATUS_LABEL[day.status]} tone={day.status === 'missed' ? 'danger' : day.status === 'rest' ? 'muted' : 'accent'} style={{ alignSelf: 'flex-start' }} /> : null}
        {day.sessions.length > 0 && (
          <Group>
            {day.sessions.map((s) => (
              <ListRow
                key={s.id}
                left={<IconTile icon="checkmark" color={c.success} size={32} />}
                title={s.name}
                subtitle={s.duration_sec ? durationLabel(Math.max(1, Math.round(s.duration_sec / 60))) : 'Logged workout'}
                onPress={() => (close(), router.push({ pathname: '/history/[id]', params: { id: s.id } }))}
              />
            ))}
          </Group>
        )}
        {day.scheduled.map((s) => (
          <Card key={s.id} level={2}>
            <Stack gap={space.sm}>
              <Row gap={space.md}>
                <IconTile icon={s.kind === 'rest' ? 'moon-outline' : s.kind === 'cardio' ? 'bicycle-outline' : s.kind === 'active_recovery' ? 'leaf-outline' : 'barbell-outline'} color={s.kind === 'rest' ? c.textMuted : s.kind === 'cardio' ? c.info : c.accent} size={36} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong">{s.kind === 'rest' ? 'Planned rest' : (s.template_name ?? s.title ?? s.kind)}</Text>
                  <Text variant="caption" tone="muted">
                    {s.status === 'completed' ? 'Completed' : s.status === 'skipped' ? 'Skipped' : 'Planned'}
                    {s.program_id ? ' · Training plan' : ''}
                    {s.is_deload ? ' · Deload week' : ''}
                  </Text>
                </View>
              </Row>
              {s.status !== 'completed' && (
                <Row gap={space.xs} wrap>
                  {s.kind === 'workout' && s.template_id && day.date <= t && s.status === 'planned' && (
                    <Button size="sm" title="Start" icon="play" onPress={() => (close(), startTemplateFlow(s.template_id!, { scheduledId: s.id, programId: s.program_id, deload: !!s.is_deload }))} />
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
            <Group>
              {templates.map((tp) => (
                <ListRow key={tp.id} dense icon="barbell-outline" title={tp.name} onPress={() => (scheduleWorkout({ date: day.date, templateId: tp.id }), setAdding(false))} />
              ))}
              <ListRow dense title="Rest day" icon="moon-outline" iconColor={c.textMuted} onPress={() => (scheduleWorkout({ date: day.date, kind: 'rest' }), setAdding(false))} />
              <ListRow dense title="Cardio" icon="bicycle-outline" iconColor={c.info} onPress={() => (scheduleWorkout({ date: day.date, kind: 'cardio', title: 'Cardio' }), setAdding(false))} />
            </Group>
          </Stack>
        ) : (
          <Row gap={space.sm}>
            <Button title="Plan something" icon="calendar-outline" variant="secondary" onPress={() => setAdding(true)} style={{ flex: 1 }} />
            {day.date === t && <Button title="Freestyle workout" icon="flash-outline" onPress={() => (close(), startEmptyFlow())} style={{ flex: 1 }} />}
          </Row>
        )}
        {day.date < t && !day.sessions.length && (
          <Button
            title="Log a past workout"
            icon="create-outline"
            variant="ghost"
            onPress={() => {
              close();
              logPastWorkout(day.date);
            }}
          />
        )}
      </Stack>
    </Sheet>
  );
}
