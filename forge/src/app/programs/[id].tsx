import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { addDays, formatDay, today, WEEKDAY_SHORT, weekday } from '@/core/dates';
import { deleteProgram, getProgram, isDeloadWeek, pauseProgram, programDayFor, programPosition, shiftSchedule, startProgram } from '@/db/repos/programs';
import { listTemplates } from '@/db/repos/templates';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { confirm, Sheet, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, IconButton, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export default function ProgramDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const prefs = usePrefs();
  const p = useLive(() => getProgram(id), [id], ['programs', 'program_days', 'program_blocks', 'scheduled_workouts']);
  const templates = useLive(listTemplates, [], ['workout_templates']);
  const [starting, setStarting] = useState(false);
  if (!p) return <Screen back title="Program">{<EmptyState title="Program not found" />}</Screen>;
  const t = today();
  const pos = p.status === 'active' ? programPosition(p, t) : null;
  const week = pos?.week ?? 1;
  const tname = (tid: string | null) => templates.find((x) => x.id === tid)?.name ?? 'Workout';
  const label = (i: number) => (p.cycleDays !== 7 ? `Day ${i + 1}` : p.startDate ? WEEKDAY_SHORT[weekday(addDays(p.startDate, i))] : WEEKDAY_SHORT[(i + prefs.week_start) % 7]);

  return (
    <Screen back title={p.name} subtitle={p.description ?? undefined} right={<IconButton name="create-outline" label="Edit program" onPress={() => router.push({ pathname: '/programs/edit', params: { id } })} />}>
      <Card>
        <Stack gap={space.sm}>
          <Row justify="space-between">
            <Text variant="overline" tone="muted">
              {p.status === 'active' ? `Week ${week} of ${p.lengthWeeks}` : `${p.lengthWeeks} weeks · ${p.cycleDays}-day cycle`}
            </Text>
            <Badge label={p.status} tone={p.status === 'active' ? 'accent' : 'muted'} />
          </Row>
          {p.status === 'active' && <ProgressBar value={week / p.lengthWeeks} />}
          {p.status === 'active' && isDeloadWeek(p, week) && <Badge label="Deload week" tone="info" />}
          {p.status !== 'active' ? (
            <Button title="Start program" icon="play" onPress={() => setStarting(true)} />
          ) : (
            <Row gap={space.sm}>
              <Button
                title="Shift +1 day"
                variant="secondary"
                onPress={async () => {
                  if (await confirm({ title: 'Push the schedule back a day?', message: 'All planned days from today move one day later. Completed workouts stay put.', confirm: 'Shift' })) {
                    shiftSchedule(id, t, 1);
                    toast('Schedule shifted');
                  }
                }}
                style={{ flex: 1 }}
              />
              <Button title="Pause" variant="ghost" onPress={() => pauseProgram(id)} />
            </Row>
          )}
        </Stack>
      </Card>

      <Section title={p.status === 'active' ? 'This cycle' : 'Cycle'}>
        <Group>
          {Array.from({ length: p.cycleDays }, (_, i) => {
            const d = programDayFor(p, week, i);
            return <ListRow key={i} icon={d?.kind === 'workout' ? 'barbell-outline' : d?.kind === 'cardio' ? 'bicycle-outline' : 'moon-outline'} title={d?.kind === 'workout' ? tname(d.templateId) : d?.label ?? (d?.kind === 'cardio' ? 'Cardio' : 'Rest')} subtitle={label(i)} onPress={d?.templateId ? () => router.push({ pathname: '/templates/[id]', params: { id: d.templateId! } }) : undefined} />;
          })}
        </Group>
      </Section>

      {p.blocks.length > 0 && (
        <Section title="Blocks">
          <Group>
            {p.blocks.map((b) => (
              <ListRow key={b.id} title={b.name} subtitle={`Weeks ${b.startWeek}–${b.endWeek} · ${b.kind}${b.intensityNote ? ` · ${b.intensityNote}` : ''}`} />
            ))}
          </Group>
        </Section>
      )}

      <Button title="Share with friends" icon="people-outline" variant="secondary" onPress={() => router.push({ pathname: '/social/share', params: { kind: 'program', id } })} />
      <Button
        title="Delete program"
        variant="ghost"
        onPress={async () => {
          if (!(await confirm({ title: 'Delete program?', message: 'Planned days are removed; completed workouts are kept.', confirm: 'Delete', destructive: true }))) return;
          deleteProgram(id);
          router.back();
        }}
      />

      <Sheet visible={starting} onClose={() => setStarting(false)} title="Start program">
        <Stack gap={space.sm}>
          <Text tone="muted">Choose the first day of week 1. Starting a program pauses any other active program.</Text>
          {[0, 1, 2, 3, 4, 5, 6].map((n) => {
            const d = addDays(t, n);
            return (
              <ListRow
                key={d}
                title={n === 0 ? `Today · ${formatDay(d, 'short')}` : formatDay(d, 'long')}
                onPress={() => {
                  startProgram(id, d);
                  setStarting(false);
                  toast('Program scheduled on your calendar');
                }}
              />
            );
          })}
        </Stack>
      </Sheet>
    </Screen>
  );
}
