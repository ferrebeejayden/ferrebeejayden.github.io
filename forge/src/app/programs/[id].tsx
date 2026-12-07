import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { addDays, formatDay, relativeDay, WEEKDAY_SHORT, weekday } from '@/core/dates';
import {
  completeProgram,
  deleteProgram,
  getProgram,
  isDeloadWeek,
  pauseProgram,
  pausedIndex,
  programDayFor,
  programEnd,
  programPosition,
  resumeProgram,
  shiftSchedule,
  startChoices,
  startProgram,
} from '@/db/repos/programs';
import { listTemplates } from '@/db/repos/templates';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { confirm, Sheet, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, IconButton, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const STATUS_TEXT = { draft: 'Draft', active: 'Active', paused: 'Paused', completed: 'Completed' } as const;

export default function ProgramDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const prefs = usePrefs();
  const t = useToday();
  const p = useLive(() => getProgram(id), [id], ['programs', 'program_days', 'program_blocks', 'scheduled_workouts']);
  const templates = useLive(listTemplates, [], ['workout_templates']);
  const [starting, setStarting] = useState(false);
  const [shifting, setShifting] = useState(false);
  if (!p)
    return (
      <Screen back title="Training plan">
        <EmptyState title="Training plan not found" message="It may have been deleted. Completed workouts are still in your history." action="Back to Training" onAction={() => router.replace('/training')} />
      </Screen>
    );
  const pos = p.status === 'active' ? programPosition(p, t) : null;
  const end = programEnd(p);
  const finished = p.status === 'active' && !pos && !!end && t > end;
  const notYet = p.status === 'active' && !pos && !!p.startDate && t < p.startDate;
  const week = pos?.week ?? 1;
  const tname = (tid: string | null) => templates.find((x) => x.id === tid)?.name ?? 'Workout';
  const label = (i: number) => (p.cycleDays !== 7 ? `Day ${i + 1}` : p.startDate ? WEEKDAY_SHORT[weekday(addDays(p.startDate, i))] : WEEKDAY_SHORT[(i + prefs.week_start) % 7]);
  const resumeAt = p.status === 'paused' ? pausedIndex(p) : 0;
  const resumeWeek = Math.floor(resumeAt / p.cycleDays) + 1;
  const canResume = p.status === 'paused' && resumeAt > 0 && resumeWeek <= p.lengthWeeks;
  const choices = startChoices(p, prefs.week_start, t);
  const firstWorkout = (startDate: string, from: string) => {
    for (let i = 0; i < p.lengthWeeks * p.cycleDays; i++) {
      const d = addDays(startDate, i);
      if (d < from) continue;
      const day = programDayFor(p, Math.floor(i / p.cycleDays) + 1, i % p.cycleDays);
      if (day?.kind === 'workout') return `First workout: ${tname(day.templateId)} · ${relativeDay(d, t)}`;
    }
    return undefined;
  };

  return (
    <Screen back title={p.name} subtitle={p.description ?? undefined} right={<IconButton name="create-outline" label="Edit training plan" onPress={() => router.push({ pathname: '/programs/edit', params: { id } })} />}>
      <Card>
        <Stack gap={space.sm}>
          <Row justify="space-between">
            <Text variant="overline" tone="muted">
              {pos
                ? `Week ${week} of ${p.lengthWeeks}`
                : finished
                  ? `Finished ${formatDay(end!, 'short')}`
                  : notYet
                    ? `Starts ${formatDay(p.startDate!, 'long')}`
                    : `${p.lengthWeeks} weeks · ${p.cycleDays === 7 ? 'weekly' : `${p.cycleDays}-day cycle`}`}
            </Text>
            <Badge label={finished ? 'Finished' : STATUS_TEXT[p.status]} tone={p.status === 'active' && !finished ? 'accent' : 'muted'} />
          </Row>
          {pos && <ProgressBar value={week / p.lengthWeeks} />}
          {pos && isDeloadWeek(p, week) && <Badge label="Deload week" tone="info" />}
          {p.status === 'paused' && (
            <Text variant="small" tone="muted">
              {canResume ? `Paused in week ${resumeWeek}. Resume to carry on from there, or restart from week 1.` : 'Paused. Nothing is scheduled while a training plan is paused.'}
            </Text>
          )}
          {finished ? (
            <Row gap={space.sm}>
              <Button title="Mark complete" icon="checkmark" onPress={() => (completeProgram(id), toast('Training plan completed'))} style={{ flex: 1 }} />
              <Button title="Run again" variant="secondary" onPress={() => setStarting(true)} />
            </Row>
          ) : p.status !== 'active' ? (
            canResume ? (
              <Row gap={space.sm}>
                <Button
                  title={`Resume week ${resumeWeek}`}
                  icon="play"
                  onPress={() => {
                    resumeProgram(id, prefs.week_start, t);
                    toast(`Resumed in week ${resumeWeek}`);
                  }}
                  style={{ flex: 1 }}
                />
                <Button title="Restart" variant="secondary" onPress={() => setStarting(true)} />
              </Row>
            ) : (
              <Button title={p.status === 'completed' ? 'Run again' : 'Start training plan'} icon="play" onPress={() => setStarting(true)} />
            )
          ) : (
            <Row gap={space.sm}>
              <Button title="Shift schedule" icon="calendar-outline" variant="secondary" onPress={() => setShifting(true)} style={{ flex: 1 }} />
              <Button
                title="Pause"
                icon="pause"
                variant="ghost"
                onPress={async () => {
                  if (!(await confirm({ title: 'Pause training plan?', message: 'Upcoming planned days are removed from your calendar. Completed workouts stay. You can resume where you left off.', confirm: 'Pause' }))) return;
                  pauseProgram(id);
                  toast('Training plan paused');
                }}
              />
            </Row>
          )}
        </Stack>
      </Card>

      <Section title={pos ? `Week ${week}` : 'Cycle'} hint={pos ? undefined : p.cycleDays === 7 ? 'Days follow your week, so Monday’s workout stays on Monday.' : undefined}>
        <Group>
          {Array.from({ length: p.cycleDays }, (_, i) => {
            const d = programDayFor(p, week, i);
            const isToday = pos?.dayIndex === i;
            return (
              <ListRow
                key={i}
                icon={d?.kind === 'workout' ? 'barbell-outline' : d?.kind === 'cardio' ? 'bicycle-outline' : 'moon-outline'}
                title={d?.kind === 'workout' ? tname(d.templateId) : (d?.label ?? (d?.kind === 'cardio' ? 'Cardio' : d?.kind === 'active_recovery' ? 'Active recovery' : 'Rest'))}
                subtitle={`${label(i)}${isToday ? ' · Today' : ''}`}
                onPress={d?.templateId ? () => router.push({ pathname: '/templates/[id]', params: { id: d.templateId! } }) : undefined}
              />
            );
          })}
        </Group>
      </Section>

      {p.blocks.length > 0 && (
        <Section title="Blocks">
          <Group>
            {p.blocks.map((b) => (
              <ListRow
                key={b.id}
                icon={b.kind === 'deload' ? 'leaf-outline' : 'layers-outline'}
                title={b.name}
                subtitle={`Weeks ${b.startWeek}–${b.endWeek} · ${b.kind}${b.intensityNote ? ` · ${b.intensityNote}` : ''}`}
              />
            ))}
          </Group>
        </Section>
      )}

      <Button title="Share with friends" icon="people-outline" variant="secondary" onPress={() => router.push({ pathname: '/social/share', params: { kind: 'program', id } })} />
      <Group>
        <ListRow
          icon="trash-outline"
          title="Delete training plan"
          subtitle="Completed workouts are kept."
          destructive
          onPress={async () => {
            if (!(await confirm({ title: 'Delete training plan?', message: 'Planned days are removed; completed workouts are kept.', confirm: 'Delete', destructive: true }))) return;
            deleteProgram(id);
            toast('Training plan deleted');
            if (router.canGoBack()) router.back();
            else router.replace('/training');
          }}
        />
      </Group>

      <Sheet visible={starting} onClose={() => setStarting(false)} title={p.status === 'draft' ? 'Start training plan' : 'Start from week 1'}>
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            {p.cycleDays === 7 ? 'Weekly plans start on the first day of a week. Days already past this week are left empty, never marked as missed.' : 'Choose day 1 of the cycle.'} Starting pauses any other active
            program.
          </Text>
          <Group>
            {choices.map((ch) => (
              <ListRow
                key={ch.startDate + ch.from}
                title={ch.label ? `${ch.label} · ${formatDay(ch.startDate, 'short')}` : ch.from === t ? `Today · ${formatDay(ch.from, 'short')}` : formatDay(ch.from, 'long')}
                subtitle={firstWorkout(ch.startDate, ch.from)}
                onPress={() => {
                  startProgram(id, ch.startDate, { from: ch.from });
                  setStarting(false);
                  toast('Training plan scheduled on your calendar');
                }}
              />
            ))}
          </Group>
        </Stack>
      </Sheet>

      <Sheet visible={shifting} onClose={() => setShifting(false)} title="Shift schedule">
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            Missed a day or travelling? Every planned day from today moves later. Completed workouts stay where they are.
          </Text>
          <Group>
            {[
              { n: 1, title: 'Push back 1 day' },
              { n: 2, title: 'Push back 2 days' },
              { n: 7, title: 'Push back a week' },
            ].map((o) => (
              <ListRow
                key={o.n}
                icon="arrow-forward-outline"
                title={o.title}
                onPress={() => {
                  shiftSchedule(id, t, o.n);
                  setShifting(false);
                  toast(`Schedule moved ${o.n === 7 ? 'a week' : `${o.n} day${o.n > 1 ? 's' : ''}`} later`, { label: 'Undo', onPress: () => shiftSchedule(id, addDays(t, o.n), -o.n) });
                }}
              />
            ))}
          </Group>
        </Stack>
      </Sheet>
    </Screen>
  );
}
