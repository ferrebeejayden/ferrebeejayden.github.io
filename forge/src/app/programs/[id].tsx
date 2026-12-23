import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { addDays, formatDay, WEEKDAY_SHORT, weekday } from '@/core/dates';
import { sessionMinutes, weeklyAreaSets, weeklyVolume } from '@/core/training/planResolve';
import { estimateLabel } from '@/core/training/templateStats';
import {
  advanceOf,
  completeProgram,
  getProgram,
  isDeloadWeek,
  isRotation,
  listScheduled,
  programDaysFor,
  programEnd,
  programPosition,
  resumeTrainingPlan,
  shiftSchedule,
  type ProgramBlock,
  activeProgram,
  blockWeek,
  planAnchor,
  planWeekLabel,
  repeats,
} from '@/db/repos/programs';
import { listTemplates } from '@/db/repos/templates';
import { sessionGroup } from '@/features/plans/format';
import { usePlanLookup } from '@/features/plans/hooks';
import { programCycle } from '@/features/plans/programView';
import { ScheduleStrip } from '@/features/plans/ScheduleStrip';
import { VolumeSummary } from '@/features/plans/VolumeSummary';
import { startTemplateFlow } from '@/features/workout/start';
import { MY_PLANS_HREF } from '@/features/training/PlanCard';
import { archivePlanFlow, deletePlanFlow, duplicatePlanFlow, pausePlanFlow, RenamePlanSheet, resumePoint, StartPlanSheet, unarchivePlanFlow } from '@/features/training/planManage';
import { WorkoutPreviewSheet } from '@/features/training/WorkoutPreviewSheet';
import { useLive, useTables } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { FadeIn, HeroCard, InfoButton, MetaRow, TitleWithInfo } from '@/ui/components';
import { Sheet, toast } from '@/ui/inputs';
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
  const [renaming, setRenaming] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const active = useLive(activeProgram, [], TABLES);
  const pos = p && p.status === 'active' ? programPosition(p, t) : null;
  const week = pos?.week ?? 1;
  const tplVersion = useTables(TEMPLATE_TABLES);
  const cycle = useMemo(() => (p ? programCycle(p, week) : null), [p, week, tplVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const volume = useMemo(() => (cycle && lookup ? weeklyVolume(cycle, lookup) : null), [cycle, lookup]);
  const areaSets = useMemo(() => (cycle && lookup ? weeklyAreaSets(cycle, lookup) : undefined), [cycle, lookup]);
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
  // A draft's days fall on the weekdays it was made with (planAnchor), whatever the week start is now.
  const label = (i: number) => (rotation ? `Day ${i + 1}` : p.startDate ? WEEKDAY_SHORT[weekday(addDays(p.startDate, i))] : WEEKDAY_SHORT[(i + planAnchor(p, prefs.week_start)) % 7]);
  const repeating = repeats(p);
  // A plan without blocks or deloads simply repeats: its "block" length means nothing to the user.
  const repeatText = p.blocks.length ? `Repeats in ${p.lengthWeeks}-${rotation ? 'cycle' : 'week'} blocks` : 'Repeats until you stop it';
  const otherActive = !!active && active.id !== p.id;
  const resume = resumePoint(p);
  const archived = !!p.archivedAt;
  const canResume = !!resume && !archived;
  const deloadNow = pos ? isDeloadWeek(p, week) : false;
  const waits = rotation && advanceOf(p) === 'on_complete';
  const sessionByKey = new Map(cycle?.sessions.map((s) => [s.key, s]) ?? []);
  // A day can hold more than one workout ("Push + Run"); rest, cardio and recovery days hold one entry.
  const dayAt = (i: number) => programDaysFor(p, week, i);
  const cells = Array.from({ length: p.cycleDays }, (_, i) => {
    const ds = dayAt(i);
    const work = ds.filter((d) => d.kind === 'workout');
    const d = work[0] ?? ds[0];
    const s = d?.kind === 'workout' && d.templateId ? sessionByKey.get(d.templateId) : null;
    const title = work.length
      ? work.map((w) => tname(w.templateId)).join(' + ')
      : d?.kind === 'cardio'
        ? (d.label ?? 'Cardio')
        : d?.kind === 'active_recovery'
          ? (d.label ?? 'Recovery')
          : null;
    return { key: i, label: label(i)!, title, group: s && lookup ? sessionGroup(s, lookup) : null, today: pos?.dayIndex === i, muted: !!pos && i < pos.dayIndex };
  });
  const workoutDays = Array.from({ length: p.cycleDays }, (_, i) => dayAt(i)).filter((ds) => ds.some((d) => d.kind === 'workout')).length;
  const level = p.meta?.level;

  const status = (
    <HeroCard>
      <Stack gap={space.sm}>
        <Row justify="space-between">
          <Text variant="overline" tone="muted">
            {pos
              ? planWeekLabel(p, week, unit)
              : finished
                ? `Finished ${formatDay(end!, 'short')}`
                : notYet
                  ? `Starts ${formatDay(p.startDate!, 'long')}`
                  : `${repeating ? repeatText : `${p.lengthWeeks} ${rotation ? (p.lengthWeeks === 1 ? 'cycle' : 'cycles') : 'weeks'}`} · ${rotation ? `${p.cycleDays}-day rotation` : 'fixed weekdays'}`}
          </Text>
          <Badge label={archived ? 'Archived' : finished ? 'Finished' : STATUS_TEXT[p.status]} tone={p.status === 'active' && !finished ? 'accent' : 'muted'} />
        </Row>
        {pos && <ProgressBar value={blockWeek(p, week) / p.lengthWeeks} />}
        {deloadNow && <Badge label="Deload week" tone="info" />}
        <MetaRow
          items={[
            !!pos && repeating && { icon: 'repeat', label: p.blocks.length ? `Repeats · ${p.lengthWeeks}-${rotation ? 'cycle' : 'week'} blocks` : 'Repeats until you stop it' },
            { icon: 'calendar-outline', label: rotation ? `${workoutDays} workouts every ${p.cycleDays} days` : `${workoutDays} workouts a week` },
            !!minutes?.average && { icon: 'time-outline', label: `${estimateLabel({ minutes: minutes.average, low: minutes.low, high: minutes.high })} a session` },
            !!p.meta?.split && { icon: 'git-branch-outline', label: p.meta.split },
            !!p.meta?.equipment && { icon: 'barbell-outline', label: p.meta.equipment },
          ]}
        />
        {archived ? (
          <Text variant="small" tone="muted">
            Archived. It’s out of your lists; its completed workouts stay in your history. Unarchive it to use it again.
          </Text>
        ) : p.status === 'paused' ? (
          <Text variant="small" tone="muted">
            {resume ? `Paused in ${resume.label}. Resume to carry on from there, or restart from the beginning.` : 'Paused. Nothing is scheduled while a training plan is paused.'}
          </Text>
        ) : null}
        {p.status === 'draft' && !archived && (
          <Text variant="small" tone="muted">
            Not started yet. Activating adds its workouts to your calendar and shows today’s on Training; you can pause, shift or edit it at any time.
          </Text>
        )}
        {archived ? (
          <Button title="Unarchive" icon="arrow-undo-outline" variant="secondary" onPress={() => unarchivePlanFlow(p)} />
        ) : finished ? (
          <Row gap={space.sm}>
            <Button title="Mark complete" icon="checkmark" onPress={() => (completeProgram(id), toast('Training plan completed'))} style={{ flex: 1 }} />
            <Button title="Run again" variant="secondary" onPress={() => setStarting(true)} />
          </Row>
        ) : p.status !== 'active' ? (
          canResume ? (
            <Row gap={space.sm}>
              <Button
                title={`Resume ${resume!.label}`}
                icon="play"
                onPress={() => {
                  // With another plan active, the start sheet asks whether to pause or replace it first.
                  if (otherActive) return setStarting(true);
                  resumeTrainingPlan(id, prefs.week_start, t);
                  toast(`Resumed in ${resume!.label}`);
                }}
                style={{ flex: 1 }}
              />
              <Button title="Restart" variant="secondary" onPress={() => setStarting(true)} />
            </Row>
          ) : (
            <Button title={p.status === 'completed' ? 'Run again' : 'Activate training plan'} icon="play" onPress={() => setStarting(true)} />
          )
        ) : (
          <Row gap={space.sm}>
            <Button title="Shift schedule" icon="calendar-outline" variant="secondary" onPress={() => setShifting(true)} style={{ flex: 1 }} />
            <Button
              title="Pause"
              icon="pause"
              variant="ghost"
              onPress={() => void pausePlanFlow(p)}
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
            const d = dayAt(i).find((x) => x.kind === 'workout' && x.templateId);
            if (d?.templateId) setPreview(d.templateId);
            else router.push({ pathname: '/programs/edit', params: { id } });
          }}
        />
        <Text variant="caption" tone="muted">
          {rotation
            ? waits
              ? `Workouts run in order and the ${p.cycleDays}-day cycle repeats. If you miss a workout, the plan waits for you and it moves to the next day.`
              : `Workouts run in order and the ${p.cycleDays}-day cycle repeats, whatever the weekday. A missed workout stays missed and the calendar keeps going.`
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
          const isToday = pos?.dayIndex === i;
          const ds = dayAt(i).filter((d) => d.kind === 'workout' || d.label);
          return ds.map((d, n) => (
            <ListRow
              key={d.id}
              icon={d.kind === 'workout' ? 'barbell-outline' : d.kind === 'cardio' ? 'bicycle-outline' : 'moon-outline'}
              title={d.kind === 'workout' ? tname(d.templateId) : (d.label ?? (d.kind === 'cardio' ? 'Cardio' : d.kind === 'active_recovery' ? 'Active recovery' : 'Rest'))}
              subtitle={[label(i), ds.length > 1 ? `workout ${n + 1} of ${ds.length}` : null, d.kind === 'workout' && d.label ? d.label : null, isToday ? 'Today' : null].filter(Boolean).join(' · ')}
              onPress={d.templateId ? () => setPreview(d.templateId!) : undefined}
            />
          ));
        })}
      </Group>
    </Section>
  );

  const volumeCard = volume && volume.groups.length > 0 && (
    <Card>
      <Stack gap={space.md}>
        <TitleWithInfo title="Weekly sets per muscle" topic="plan_weekly_sets" variant="bodyStrong" />
        <VolumeSummary volume={volume} goal={p.goal === 'hypertrophy' ? 'hypertrophy' : 'general'} level={level ?? 'intermediate'} areas={areaSets} />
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
        <BlockTimeline blocks={p.blocks} length={p.lengthWeeks} current={pos ? blockWeek(p, week) : null} unit={unit} />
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
      <Button title="Share" icon="share-outline" variant="secondary" onPress={() => router.push({ pathname: '/share', params: { kind: 'program', id } })} />
      <Group>
        <ListRow icon="text-outline" title="Rename" onPress={() => setRenaming(true)} />
        <ListRow icon="copy-outline" title="Duplicate" subtitle="Saves a copy as a draft." onPress={() => void duplicatePlanFlow(p)} />
        {archived ? (
          <ListRow icon="arrow-undo-outline" title="Unarchive" onPress={() => unarchivePlanFlow(p)} />
        ) : (
          <ListRow icon="archive-outline" title="Archive" subtitle="Hides it from your lists. History stays." onPress={() => void archivePlanFlow(p)} />
        )}
        <ListRow icon="list-outline" title="All my training plans" onPress={() => router.push(MY_PLANS_HREF)} />
      </Group>
      <Group>
        <ListRow
          icon="trash-outline"
          title="Delete training plan"
          subtitle="Completed workouts are kept."
          destructive
          onPress={async () => {
            if (!(await deletePlanFlow(p))) return;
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
        programId={p.id}
        onStart={
          p.status === 'active' && preview
            ? () => {
                // Starting the workout planned for today completes that day, as Start on the calendar does,
                // so a "wait for me" rotation moves on and the day shows as done.
                const planned = listScheduled(t, t).find((s) => s.program_id === p.id && s.kind === 'workout' && s.template_id === preview && s.status === 'planned');
                startTemplateFlow(preview, { scheduledId: planned?.id ?? null, programId: p.id, deload: planned ? !!planned.is_deload : deloadNow });
              }
            : undefined
        }
      />

      <StartPlanSheet program={p} visible={starting} onClose={() => setStarting(false)} restart={p.status !== 'draft'} />
      <RenamePlanSheet plan={renaming ? p : null} onClose={() => setRenaming(false)} />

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
                  const undo = shiftSchedule(id, t, o.n);
                  setShifting(false);
                  toast(`Schedule moved ${o.n === 7 ? 'a week' : `${o.n} day${o.n > 1 ? 's' : ''}`} later`, { label: 'Undo', onPress: undo });
                }}
              />
            ))}
          </Group>
        </Stack>
      </Sheet>
    </Screen>
  );
}
