/**
 * What happened or is planned on one calendar day: logged workouts, every planned session (start,
 * move to another day, skip, remove; a day can hold several), the choices for a missed workout
 * (do it today, skip it, shift the plan), plan something new, start a freestyle workout today, or
 * log a past workout for an earlier day. An active-recovery day with a light session can start
 * it, or log an activity instead.
 *
 * Buttons inside a planned row's card use the `raised` variant: the card is the secondary
 * button's own colour, so plain secondary buttons had no visible fill there.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { addDays, diffDays, formatDay, relativeDay, WEEKDAY_SHORT, weekday, type DayKey } from '@/core/dates';
import { isMissed } from '@/core/training/stats';
import { durationLabel } from '@/core/training/templateStats';
import { update } from '@/db/helpers';
import { deleteScheduled, moveScheduled, scheduleWorkout, skipScheduled, type CalendarDay, type ScheduledWorkout } from '@/db/repos/programs';
import { startEmptyFlow, startTemplateFlow } from '@/features/workout/start';
import { useToday } from '@/hooks/useToday';
import { useWorkout } from '@/state/workout';
import { IconTile } from '@/ui/components';
import { Sheet, toast } from '@/ui/inputs';
import { Group, ListRow } from '@/ui/layout';
import { Badge, Button, Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { missedChoices, missedName } from './missed';
import { STATUS_LABEL } from './MonthCalendar';

/**
 * Starts a workout dated on an earlier day (finishing it saves it on that day, its sets dated
 * within an hour of 6 pm: `pastLog`, so finishing doesn't ask when it ended).
 */
export function logPastWorkout(date: string) {
  const w = useWorkout.getState();
  if (w.draft) return router.push('/workout');
  w.startEmpty('Workout');
  const d = useWorkout.getState().draft!;
  useWorkout.getState().startDraft({ ...d, startedAt: new Date(`${date}T18:00:00`).getTime(), pastLog: true });
  router.push('/workout');
}

/** "Today", "Tomorrow", "Fri 11". */
function shortDay(d: DayKey, today: DayKey): string {
  const n = diffDays(today, d);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return `${WEEKDAY_SHORT[weekday(d)]} ${Number(d.slice(8))}`;
}

/** Days a planned row can move to: the coming week from today, except its own day. */
export function moveTargets(date: DayKey, today: DayKey): DayKey[] {
  return Array.from({ length: 8 }, (_, i) => addDays(today, i))
    .filter((d) => d !== date)
    .slice(0, 7);
}

const KIND_ORDER = { workout: 0, cardio: 1, active_recovery: 1, rest: 2 } as const;

export function DaySheet({
  day,
  onClose,
  templates,
  moveFirst,
}: {
  day: CalendarDay | null;
  onClose: () => void;
  templates: { id: string; name: string }[];
  /** Opens with this planned row's "Move to" days showing (Reschedule on Training). */
  moveFirst?: string | null;
}) {
  const { c } = useTheme();
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const t = useToday();
  const date = day?.date ?? null;
  useEffect(() => {
    if (date && moveFirst) setMoving(moveFirst);
  }, [date, moveFirst]);
  if (!day) return null;
  const close = () => {
    setAdding(false);
    setMoving(null);
    onClose();
  };
  const scheduled = [...day.scheduled].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  const workouts = scheduled.filter((s) => s.kind === 'workout').length;
  const move = (s: ScheduledWorkout, to: DayKey) => {
    const undo = moveScheduled(s.id, to);
    setMoving(null);
    const when = shortDay(to, t);
    toast(`${s.kind === 'rest' ? 'Rest day' : (s.template_name ?? s.title ?? 'Workout')} moved to ${when === 'Today' || when === 'Tomorrow' ? when.toLowerCase() : when}`, { label: 'Undo', onPress: undo });
  };
  const remove = (s: ScheduledWorkout) => {
    deleteScheduled(s.id);
    toast('Removed from the calendar', { label: 'Undo', onPress: () => update('scheduled_workouts', s.id, { deleted_at: null }) });
  };
  return (
    <Sheet visible={!!day} onClose={close} title={`${relativeDay(day.date, t)} · ${formatDay(day.date, 'short')}`}>
      <Stack gap={space.md}>
        {STATUS_LABEL[day.status] ? (
          <Row gap={space.xs} wrap>
            <Badge label={STATUS_LABEL[day.status]} tone={day.status === 'missed' ? 'danger' : day.status === 'rest' ? 'muted' : 'accent'} />
            {workouts > 1 && <Badge label={`${workouts} workouts`} tone="muted" />}
          </Row>
        ) : null}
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
        {scheduled.map((s) => {
          const missed = isMissed(s, t, day.sessions.length > 0);
          const name = s.kind === 'rest' ? 'Planned rest' : s.kind === 'workout' ? missedName(s) : (s.title ?? (s.kind === 'cardio' ? 'Cardio' : 'Active recovery'));
          // A whole-plan shift isn't the user's move: say so, and don't call it rescheduled.
          const moved =
            s.original_date && s.original_date !== s.date ? `${day.shifted?.includes(s.id) ? 'Shifted with your plan from' : 'Moved from'} ${formatDay(s.original_date, 'short')}` : null;
          const light = s.kind === 'active_recovery' && s.template_id && s.status === 'planned' && day.date === t;
          return (
            <Card key={s.id} level={2}>
              <Stack gap={space.sm}>
                <Row gap={space.md}>
                  <IconTile
                    icon={s.kind === 'rest' ? 'moon-outline' : s.kind === 'cardio' ? 'bicycle-outline' : s.kind === 'active_recovery' ? 'leaf-outline' : 'barbell-outline'}
                    color={s.kind === 'rest' ? c.textMuted : s.kind === 'cardio' ? c.info : missed ? c.warning : c.accent}
                    size={36}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong">{name}</Text>
                    <Text variant="caption" tone="muted">
                      {[s.status === 'completed' ? 'Completed' : s.status === 'skipped' ? 'Skipped' : missed ? 'Missed' : 'Planned', s.program_id ? 'Training plan' : null, s.is_deload ? 'Deload week' : null, moved]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                </Row>
                {missed && (
                  <Stack gap={space.xs}>
                    {missedChoices(s, t).map((ch) => (
                      <Button
                        key={ch.key}
                        size="sm"
                        variant={ch.key === 'today' ? 'primary' : 'raised'}
                        icon={ch.icon}
                        title={ch.title}
                        accessibilityLabel={`${ch.title}: ${ch.detail}`}
                        style={{ alignSelf: 'stretch' }}
                        onPress={() => {
                          const undo = ch.run();
                          toast(ch.done, { label: 'Undo', onPress: undo });
                        }}
                      />
                    ))}
                  </Stack>
                )}
                {s.status !== 'completed' && (
                  <Row gap={space.xs} wrap>
                    {s.kind === 'workout' && s.template_id && day.date <= t && s.status === 'planned' && !missed && (
                      <Button size="sm" title="Start" icon="play" onPress={() => (close(), startTemplateFlow(s.template_id!, { scheduledId: s.id, programId: s.program_id, deload: !!s.is_deload }))} />
                    )}
                    {light && (
                      <Button
                        size="sm"
                        title="Start session"
                        icon="play"
                        accessibilityLabel={`Start ${name}`}
                        onPress={() => (close(), startTemplateFlow(s.template_id!, { scheduledId: s.id, programId: s.program_id }))}
                      />
                    )}
                    {(s.kind === 'active_recovery' || s.kind === 'cardio') && s.status === 'planned' && day.date === t && (
                      <Button size="sm" variant="raised" title="Log activity" icon="add" onPress={() => (close(), router.push('/health/cardio'))} />
                    )}
                    {s.status === 'planned' && (
                      <Button
                        size="sm"
                        variant="raised"
                        title="Move"
                        icon="swap-horizontal"
                        accessibilityLabel={`Move ${name} to another day`}
                        aria-expanded={moving === s.id}
                        onPress={() => setMoving(moving === s.id ? null : s.id)}
                      />
                    )}
                    {s.kind === 'workout' && !missed && (
                      <Button size="sm" variant="raised" title={s.status === 'skipped' ? 'Unskip' : 'Skip'} onPress={() => skipScheduled(s.id, s.status !== 'skipped')} />
                    )}
                    <Button size="sm" variant="ghost" title="Remove" accessibilityLabel={`Remove ${name} from the calendar`} onPress={() => remove(s)} />
                  </Row>
                )}
                {moving === s.id && (
                  <Stack gap={space.xs}>
                    <Text variant="caption" tone="muted">
                      Move to
                    </Text>
                    <Row gap={space.xs} wrap>
                      {moveTargets(s.date, t).map((d) => (
                        <Chip key={d} label={shortDay(d, t)} accessibilityLabel={`Move to ${formatDay(d, 'long')}`} onPress={() => move(s, d)} />
                      ))}
                    </Row>
                  </Stack>
                )}
              </Stack>
            </Card>
          );
        })}
        {!day.sessions.length && !day.scheduled.length && (
          <Text tone="muted" variant="small">
            Nothing planned.
          </Text>
        )}
        {adding ? (
          <Stack gap={space.xs}>
            <Text variant="smallStrong">{workouts ? 'Add another workout' : 'Schedule a saved workout'}</Text>
            <Group>
              {templates.map((tp) => (
                <ListRow key={tp.id} dense icon="barbell-outline" title={tp.name} onPress={() => (scheduleWorkout({ date: day.date, templateId: tp.id }), setAdding(false))} />
              ))}
              <ListRow dense title="Rest day" icon="moon-outline" iconColor={c.textMuted} onPress={() => (scheduleWorkout({ date: day.date, kind: 'rest' }), setAdding(false))} />
              <ListRow dense title="Cardio" icon="bicycle-outline" iconColor={c.info} onPress={() => (scheduleWorkout({ date: day.date, kind: 'cardio', title: 'Cardio' }), setAdding(false))} />
            </Group>
          </Stack>
        ) : (
          // Wraps rather than truncating (large text, or "Add a workout" beside "Freestyle workout").
          <Row gap={space.sm} wrap>
            <Button title={workouts ? 'Add a workout' : 'Plan something'} icon={workouts ? 'add' : 'calendar-outline'} variant="secondary" onPress={() => setAdding(true)} style={{ flexGrow: 1 }} />
            {day.date === t && <Button title="Freestyle workout" icon="flash-outline" onPress={() => (close(), startEmptyFlow())} style={{ flexGrow: 1 }} />}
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
