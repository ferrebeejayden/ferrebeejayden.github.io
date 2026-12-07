import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { addDays, formatDay, relativeDay, WEEKDAY_SHORT, weekday } from '@/core/dates';
import { sessionMinutes, weeklyVolume } from '@/core/training/planResolve';
import { durationLabel } from '@/core/training/templateStats';
import {
  completeProgram,
  deleteProgram,
  getProgram,
  isDeloadWeek,
  isRotation,
  pauseProgram,
  pausedIndex,
  programDayFor,
  programEnd,
  programPosition,
  resumeTrainingPlan,
  shiftSchedule,
  startChoices,
  startProgram,
  type ProgramBlock,
} from '@/db/repos/programs';
import { listTemplates } from '@/db/repos/templates';
import { sessionGroup } from '@/features/plans/format';
import { usePlanLookup } from '@/features/plans/hooks';
import { programCycle } from '@/features/plans/programView';
import { ScheduleStrip } from '@/features/plans/ScheduleStrip';
import { VolumeSummary } from '@/features/plans/VolumeSummary';
import { startTemplateFlow } from '@/features/workout/start';
import { WorkoutPreviewSheet } from '@/features/training/WorkoutPreviewSheet';
import { useLive, useTables } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { FadeIn, HeroCard, InfoButton, MetaRow, TitleWithInfo } from '@/ui/components';
import { confirm, Sheet, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, IconButton, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

const STATUS_TEXT = { draft: 'Draft', active: 'Active', paused: 'Paused', completed: 'Completed' } as const;
const BLOCK_LABEL: Record<ProgramBlock['kind'], string> = { accumulation: 'Build', intensification: 'Intensify', realization: 'Peak', deload: 'Deload', maintenance: 'Maintain' };
const TABLES = ['programs', 'program_days', 'program_blocks', 'scheduled_workouts'];
const TEMPLATE_TABLES = ['workout_templates', 'template_exercises', 'template_sets'];

/** Weeks (or cycles) as a strip of cells, coloured and labelled by training block. */
function BlockTimeline({ blocks, length, current, unit }: { blocks: ProgramBlock[]; length: number; current: number | null; unit: string }) {
  const { c } = useTheme();
  const kindColor = (k: ProgramBlock['kind'] | null) => (k === 'deload' ? c.success : k === 'intensification' || k === 'realization' ? c.warning : k ? c.accent : c.surface3);
  const blockAt = (w: number) => blocks.find((b) => w >= b.startWeek && w <= b.endWeek) ?? null;
  const shown = Math.min(length, 26);
  return (
    <Stack gap={space.sm}>
      <View style={{ flexDirection: 'row', gap: 3 }} accessibilityLabel={`${length} ${unit.toLowerCase()}s${current ? `, now in ${unit.toLowerCase()} ${current}` : ''}`}>
        {Array.from({ length: shown }, (_, i) => {
          const w = Math.round(((i + 1) * length) / shown);
          const b = blockAt(w);
          const now = current != null && w === current;
          return <View key={i} style={{ flex: 1, height: now ? 14 : 10, borderRadius: 3, backgroundColor: kindColor(b?.kind ?? null), opacity: current != null && w > current ? 0.45 : 1, borderWidth: now ? 2 : 0, borderColor: c.text }} />;
        })}
      </View>
      <Row gap={space.md} wrap>
        {blocks.map((b) => (
          <Row key={b.id} gap={6}>
            <View style={{ width: 10, height: 10, borderRadius: radius.sm / 2, backgroundColor: kindColor(b.kind) }} />
            <Text variant="caption" tone="muted">
              {b.name} · {b.startWeek === b.endWeek ? `${unit} ${b.startWeek}` : `${unit}s ${b.startWeek}–${b.endWeek}`}
            </Text>
          </Row>
        ))}
      </Row>
    </Stack>
  );
}

export default function ProgramDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const prefs = usePrefs();
  const t = useToday();
  const { wide, desktop } = useBreakpoint();
  const lookup = usePlanLookup();
  const p = useLive(() => getProgram(id), [id], TABLES);
  const templates = useLive(listTemplates, [], ['workout_templates']);
  const [starting, setStarting] = useState(false);
  const [shifting, setShifting] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const pos = p && p.status === 'active' ? programPosition(p, t) : null;
  const week = pos?.week ?? 1;
  const tplVersion = useTables(TEMPLATE_TABLES);
  const cycle = useMemo(() => (p ? programCycle(p, week) : null), [p, week, tplVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const volume = useMemo(() => (cycle && lookup ? weeklyVolume(cycle, lookup) : null), [cycle, lookup]);
  const minutes = useMemo(() => (cycle && lookup ? sessionMinutes(cycle, lookup) : null), [cycle, lookup]);

  if (!p)
    return (
      <Screen back title="Training plan">
        <EmptyState title="Training plan not found" message="It may have been deleted. Completed workouts are still in your history." action="Back to Training" onAction={() => router.replace('/training')} />
      </Screen>
    );
  const rotation = isRotation(p);
  const unit = rotation ? 'Cycle' : 'Week';
  const end = programEnd(p);
  const finished = p.status === 'active' && !pos && !!end && t > end;
  const notYet = p.status === 'active' && !pos && !!p.startDate && t < p.startDate;
  const tname = (tid: string | null) => templates.find((x) => x.id === tid)?.name ?? 'Workout';
  const label = (i: number) => (rotation ? `Day ${i + 1}` : p.startDate ? WEEKDAY_SHORT[weekday(addDays(p.startDate, i))] : WEEKDAY_SHORT[(i + prefs.week_start) % 7]);
  const resumeAt = p.status === 'paused' ? pausedIndex(p) : 0;
  const resumeWeek = Math.floor(resumeAt / p.cycleDays) + 1;
  const canResume = p.status === 'paused' && resumeAt > 0 && resumeWeek <= p.lengthWeeks;
  const choices = startChoices(p, prefs.week_start, t);
  const deloadNow = pos ? isDeloadWeek(p, week) : false;
  const firstWorkout = (startDate: string, from: string) => {
    for (let i = 0; i < p.lengthWeeks * p.cycleDays; i++) {
      const d = addDays(startDate, i);
      if (d < from) continue;
      const day = programDayFor(p, Math.floor(i / p.cycleDays) + 1, i % p.cycleDays);
      if (day?.kind === 'workout') return `First workout: ${tname(day.templateId)} · ${relativeDay(d, t)}`;
    }
    return undefined;
  };
  const sessionByKey = new Map(cycle?.sessions.map((s) => [s.key, s]) ?? []);
  const cells = Array.from({ length: p.cycleDays }, (_, i) => {
    const d = programDayFor(p, week, i);
    const s = d?.kind === 'workout' && d.templateId ? sessionByKey.get(d.templateId) : null;
    const title = d?.kind === 'workout' ? tname(d.templateId) : d?.kind === 'cardio' ? (d.label ?? 'Cardio') : d?.kind === 'active_recovery' ? (d.label ?? 'Recovery') : null;
    return { key: i, label: label(i)!, title, group: s && lookup ? sessionGroup(s, lookup) : null, today: pos?.dayIndex === i, muted: !!pos && i < pos.dayIndex };
  });
  const workoutDays = Array.from({ length: p.cycleDays }, (_, i) => programDayFor(p, week, i)).filter((d) => d?.kind === 'workout').length;
  const level = p.meta?.level;

  const status = (
    <HeroCard>
      <Stack gap={space.sm}>
        <Row justify="space-between">
          <Text variant="overline" tone="muted">
            {pos
              ? `${unit} ${week} of ${p.lengthWeeks}`
              : finished
                ? `Finished ${formatDay(end!, 'short')}`
                : notYet
                  ? `Starts ${formatDay(p.startDate!, 'long')}`
                  : `${p.lengthWeeks} ${rotation ? (p.lengthWeeks === 1 ? 'cycle' : 'cycles') : 'weeks'} · ${rotation ? `${p.cycleDays}-day rotation` : 'fixed weekdays'}`}
          </Text>
          <Badge label={finished ? 'Finished' : STATUS_TEXT[p.status]} tone={p.status === 'active' && !finished ? 'accent' : 'muted'} />
        </Row>
        {pos && <ProgressBar value={week / p.lengthWeeks} />}
        {deloadNow && <Badge label="Deload week" tone="info" />}
        <MetaRow
          items={[
            { icon: 'calendar-outline', label: rotation ? `${workoutDays} workouts every ${p.cycleDays} days` : `${workoutDays} workouts a week` },
            !!minutes?.average && { icon: 'time-outline', label: `~${durationLabel(minutes.average)} a session` },
            !!p.meta?.split && { icon: 'git-branch-outline', label: p.meta.split },
            !!p.meta?.equipment && { icon: 'barbell-outline', label: p.meta.equipment },
          ]}
        />
        {p.status === 'paused' && (
          <Text variant="small" tone="muted">
            {canResume ? `Paused in ${unit.toLowerCase()} ${resumeWeek}. Resume to carry on from there, or restart from the beginning.` : 'Paused. Nothing is scheduled while a training plan is paused.'}
          </Text>
        )}
        {p.status === 'draft' && (
          <Text variant="small" tone="muted">
            Not started yet. Starting adds its workouts to your calendar; you can pause, shift or edit it at any time.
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
                title={`Resume ${unit.toLowerCase()} ${resumeWeek}`}
                icon="play"
                onPress={() => {
                  resumeTrainingPlan(id, prefs.week_start, t);
                  toast(`Resumed in ${unit.toLowerCase()} ${resumeWeek}`);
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
    </HeroCard>
  );

  const schedule = (
    <Card>
      <Stack gap={space.md}>
        <Row justify="space-between" gap={space.sm}>
          <TitleWithInfo title={pos ? `${unit} ${week}` : rotation ? 'Rotation' : 'Weekly schedule'} topic={rotation ? 'plan_rotation' : 'plan_schedule'} variant="bodyStrong" />
          <Badge label={rotation ? 'Rotation' : 'Fixed weekdays'} tone="muted" />
        </Row>
        <ScheduleStrip
          cells={cells}
          bleed={space.sm}
          action="Open"
          onPress={(i) => {
            const d = programDayFor(p, week, i);
            if (d?.kind === 'workout' && d.templateId) setPreview(d.templateId);
            else router.push({ pathname: '/programs/edit', params: { id } });
          }}
        />
        <Text variant="caption" tone="muted">
          {rotation
            ? `Workouts run in order and the ${p.cycleDays}-day cycle repeats, whatever the weekday.`
            : 'Each workout keeps its weekday, so Monday’s workout stays on Monday.'}{' '}
          Rest days are planned recovery and never count as missed. Tap a workout to preview it.
        </Text>
      </Stack>
    </Card>
  );

  const days = (
    <Section title="Workouts">
      <Group>
        {Array.from({ length: p.cycleDays }, (_, i) => {
          const d = programDayFor(p, week, i);
          const isToday = pos?.dayIndex === i;
          if (d?.kind !== 'workout' && !d?.label) return null;
          return (
            <ListRow
              key={i}
              icon={d?.kind === 'workout' ? 'barbell-outline' : d?.kind === 'cardio' ? 'bicycle-outline' : 'moon-outline'}
              title={d?.kind === 'workout' ? tname(d.templateId) : (d?.label ?? (d?.kind === 'cardio' ? 'Cardio' : d?.kind === 'active_recovery' ? 'Active recovery' : 'Rest'))}
              subtitle={`${label(i)}${isToday ? ' · Today' : ''}`}
              onPress={d?.templateId ? () => setPreview(d.templateId!) : undefined}
            />
          );
        })}
      </Group>
    </Section>
  );

  const volumeCard = volume && volume.groups.length > 0 && (
    <Card>
      <Stack gap={space.md}>
        <TitleWithInfo title="Weekly sets per muscle" topic="plan_weekly_sets" variant="bodyStrong" />
        <VolumeSummary volume={volume} goal={p.goal === 'hypertrophy' ? 'hypertrophy' : 'general'} level={level ?? 'intermediate'} />
      </Stack>
    </Card>
  );

  const blocks = p.blocks.length > 0 && (
    <Card>
      <Stack gap={space.md}>
        <Row gap={6}>
          <Text variant="bodyStrong" accessibilityRole="header">
            Blocks
          </Text>
          <InfoButton topic="plan_deload" />
        </Row>
        <BlockTimeline blocks={p.blocks} length={p.lengthWeeks} current={pos ? week : null} unit={unit} />
        <Group>
          {p.blocks.map((b) => (
            <ListRow
              key={b.id}
              icon={b.kind === 'deload' ? 'leaf-outline' : 'layers-outline'}
              title={b.name}
              subtitle={`${b.startWeek === b.endWeek ? `${unit} ${b.startWeek}` : `${unit}s ${b.startWeek}–${b.endWeek}`} · ${BLOCK_LABEL[b.kind]}${b.intensityNote ? ` · ${b.intensityNote}` : ''}`}
            />
          ))}
        </Group>
      </Stack>
    </Card>
  );

  const manage = (
    <Stack gap={space.md}>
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
    </Stack>
  );

  return (
    <Screen
      back
      title={p.name}
      subtitle={p.description ?? undefined}
      width="wide"
      right={<IconButton name="create-outline" label="Edit training plan" onPress={() => router.push({ pathname: '/programs/edit', params: { id } })} />}
    >
      <FadeIn>
        {desktop ? (
          <Row align="flex-start" gap={space.lg}>
            <Stack gap={space.lg} style={{ flex: 1, minWidth: 0 }}>
              {status}
              {schedule}
              {days}
            </Stack>
            <Stack gap={space.lg} style={{ width: 360 }}>
              {volumeCard}
              {blocks}
              {manage}
            </Stack>
          </Row>
        ) : wide ? (
          // Tablet: the status and the week strip take the full width (seven day tiles need it),
          // then the days and the plan details sit side by side.
          <Stack gap={space.lg}>
            {status}
            {schedule}
            <Row align="flex-start" gap={space.lg}>
              <Stack gap={space.lg} style={{ flex: 1, minWidth: 0 }}>
                {days}
              </Stack>
              <Stack gap={space.lg} style={{ flex: 1, minWidth: 0 }}>
                {volumeCard}
                {blocks}
                {manage}
              </Stack>
            </Row>
          </Stack>
        ) : (
          <Stack gap={space.lg}>
            {status}
            {schedule}
            {days}
            {volumeCard}
            {blocks}
            {manage}
          </Stack>
        )}
      </FadeIn>

      <WorkoutPreviewSheet
        templateId={preview}
        visible={preview != null}
        onClose={() => setPreview(null)}
        onStart={p.status === 'active' && preview ? () => startTemplateFlow(preview, { programId: p.id, deload: deloadNow }) : undefined}
      />

      <Sheet visible={starting} onClose={() => setStarting(false)} title={p.status === 'draft' ? 'Start training plan' : 'Start from the beginning'}>
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            {rotation
              ? 'Choose the day for day 1 of the rotation. The cycle carries on from there.'
              : 'Weekly plans start on the first day of a week. Days already past this week are left empty, never marked as missed.'}{' '}
            Starting pauses any other active training plan.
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
