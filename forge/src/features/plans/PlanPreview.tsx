import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { appendDay, moveExercise, removeDay, removeExercise, renameSession, setDay, setScheduleMode, setSets, swapExercise, usedSessions } from '@/core/training/planEdit';
import { sessionMinutes, weeklyVolume, type EquipmentContext, type VolumeArea } from '@/core/training/planResolve';
import { LEVEL_LABELS, type ExerciseLookup, type PlanDraft, type PriorityArea } from '@/core/training/planTypes';
import type { MuscleGroup } from '@/core/types';
import { InfoButton, TitleWithInfo } from '@/ui/components';
import { Segmented, Sheet } from '@/ui/inputs';
import { Group, ListRow } from '@/ui/layout';
import { Button, Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { dayCells, daysOf, perWeekLabel, sessionGroup } from './format';
import { ScheduleStrip } from './ScheduleStrip';
import { SessionBlock } from './SessionBlock';
import { VolumeSummary } from './VolumeSummary';

/** Volume bars to star for the builder's priority areas. */
export function priorityVolumeAreas(areas: readonly PriorityArea[]): VolumeArea[] {
  const out: VolumeArea[] = [];
  for (const a of areas) {
    if (a === 'arms') out.push('biceps', 'triceps');
    else if (a === 'chest' || a === 'back' || a === 'shoulders' || a === 'quads' || a === 'hamstrings' || a === 'glutes') out.push(a);
  }
  return out;
}

function Fact({ label, value }: { label: string; value: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexGrow: 1, flexBasis: 120, backgroundColor: c.surface2, borderRadius: 14, paddingVertical: space.sm, paddingHorizontal: space.md, gap: 2 }} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant="caption" tone="muted" numberOfLines={1}>
        {label}
      </Text>
      <Text variant="h3" tabular numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

/**
 * Everything about a plan before it is saved: key facts, the week (or rotation), weekly sets
 * per muscle and each workout with its exercises. With `onChange` it becomes the customise
 * view: swap exercises within their slot, change sets, rename workouts, move days and switch
 * between fixed weekdays and a rotation.
 */
export function PlanPreview({
  draft,
  lookup,
  weekStart,
  ctx,
  onChange,
  priorities = [],
  sessionAction,
  header,
}: {
  draft: PlanDraft;
  lookup: ExerciseLookup;
  weekStart: number;
  ctx?: EquipmentContext;
  onChange?: (d: PlanDraft) => void;
  priorities?: readonly PriorityArea[];
  sessionAction?: (key: string) => { label: string; icon?: 'play' | 'eye-outline'; onPress: () => void } | undefined;
  header?: ReactNode;
}) {
  const { wide } = useBreakpoint();
  const { c } = useTheme();
  const [day, setDayOpen] = useState<number | null>(null);
  const volume = useMemo(() => weeklyVolume(draft, lookup), [draft, lookup]);
  const minutes = useMemo(() => sessionMinutes({ sessions: usedSessions(draft) }, lookup), [draft, lookup]);
  const groups = useMemo(() => new Map<string, MuscleGroup | null>(draft.sessions.map((s) => [s.key, sessionGroup(s, lookup)])), [draft, lookup]);
  const cells = dayCells(draft, weekStart);
  const rotation = draft.scheduleMode === 'rotation';
  const used = usedSessions(draft);
  const edit = onChange;
  const cellIndex = (i: number) => cells[i]!.index;

  const facts = (
    <Row gap={space.sm} wrap>
      <Fact label="Workouts a week" value={perWeekLabel(volume.sessionsPerWeek)} />
      <Fact label="Session length" value={minutes.average ? `~${minutes.average} min` : '—'} />
      <Fact label="Length" value={`${draft.lengthWeeks} weeks`} />
      <Fact label="Level" value={LEVEL_LABELS[draft.level]} />
    </Row>
  );

  const schedule = (
    <Card>
      <Stack gap={space.md}>
        <Row justify="space-between" gap={space.sm}>
          <TitleWithInfo title={rotation ? `Rotation · ${draft.cycle.length} days` : 'Your week'} topic={rotation ? 'plan_rotation' : 'plan_schedule'} variant="bodyStrong" />
          {draft.deload && (
            <Row gap={4}>
              <Icon name="leaf-outline" size={14} color={c.textMuted} />
              <Text variant="caption" tone="muted">
                Deload last week
              </Text>
              <InfoButton topic="plan_deload" size={16} />
            </Row>
          )}
        </Row>
        {edit && (
          <Segmented
            accessibilityLabel="Schedule type"
            value={draft.scheduleMode}
            onChange={(m) => edit(setScheduleMode(draft, m))}
            options={[
              { value: 'calendar', label: 'Fixed weekdays' },
              { value: 'rotation', label: 'Rotation' },
            ]}
          />
        )}
        <ScheduleStrip
          cells={cells.map((x) => ({ key: x.index, label: x.label, title: x.session?.name ?? null, group: x.session ? groups.get(x.session.key) : null }))}
          onPress={edit ? (i) => setDayOpen(i) : undefined}
          bleed={space.sm}
        />
        <Text variant="caption" tone="muted">
          {rotation
            ? 'Workouts run in this order and the cycle repeats. A missed day simply waits for you.'
            : 'Each workout stays on its weekday. Rest days are planned recovery and never count as missed.'}
          {edit ? ' Tap a day to change it.' : ''}
        </Text>
        {edit && rotation && draft.cycle.length < 28 && <Button title="Add a day" icon="add" variant="ghost" size="sm" onPress={() => edit(appendDay(draft))} />}
      </Stack>
    </Card>
  );

  const volumeCard = (
    <Card>
      <Stack gap={space.md}>
        <TitleWithInfo title="Weekly sets per muscle" topic="plan_weekly_sets" variant="bodyStrong" />
        <VolumeSummary volume={volume} goal={draft.goal} level={draft.level} priorities={priorityVolumeAreas(priorities)} />
      </Stack>
    </Card>
  );

  const workouts = (
    <Stack gap={space.md}>
      <TitleWithInfo title={used.length === 1 ? 'Workout' : `${used.length} workouts`} topic="plan_duration" />
      {used.map((s) => (
        <SessionBlock
          key={s.key}
          session={s}
          lookup={lookup}
          ctx={ctx}
          group={groups.get(s.key)}
          days={daysOf(s.key, cells)}
          action={sessionAction?.(s.key)}
          edits={
            edit && {
              rename: (n) => edit(renameSession(draft, s.key, n)),
              swap: (i, id) => edit(swapExercise(draft, s.key, i, id)),
              sets: (i, n) => edit(setSets(draft, s.key, i, n)),
              move: (i, dir) => edit(moveExercise(draft, s.key, i, dir)),
              remove: (i) => edit(removeExercise(draft, s.key, i)),
            }
          }
        />
      ))}
    </Stack>
  );

  const dayPicker = edit && (
    <Sheet visible={day != null} onClose={() => setDayOpen(null)} title={day != null ? (cells[day]?.label ?? 'Day') : ''}>
      {day != null && (
        <Stack gap={space.md}>
          <Group>
            {draft.sessions.map((s) => {
              const sel = draft.cycle[cellIndex(day)] === s.key;
              return (
                <ListRow
                  key={s.key}
                  title={s.name}
                  subtitle={s.focus}
                  chevron={false}
                  right={sel ? <Icon name="checkmark-circle" size={20} color={c.accent} /> : undefined}
                  onPress={() => {
                    edit(setDay(draft, cellIndex(day), s.key));
                    setDayOpen(null);
                  }}
                />
              );
            })}
            <ListRow
              icon="moon-outline"
              title="Rest day"
              chevron={false}
              right={draft.cycle[cellIndex(day)] == null ? <Icon name="checkmark-circle" size={20} color={c.accent} /> : undefined}
              onPress={() => {
                const next = setDay(draft, cellIndex(day), null);
                if (!next.cycle.some(Boolean)) return;
                edit(next);
                setDayOpen(null);
              }}
            />
          </Group>
          {rotation && draft.cycle.length > 1 && (
            <Button
              title="Remove this day"
              icon="trash-outline"
              variant="ghost"
              onPress={() => {
                edit(removeDay(draft, cellIndex(day)));
                setDayOpen(null);
              }}
            />
          )}
        </Stack>
      )}
    </Sheet>
  );

  if (wide)
    return (
      <Stack gap={space.lg}>
        {header}
        {facts}
        <Row align="flex-start" gap={space.lg}>
          <Stack gap={space.lg} style={{ flex: 1, minWidth: 0 }}>
            {schedule}
            {workouts}
          </Stack>
          <Stack gap={space.lg} style={{ width: 360 }}>
            {volumeCard}
          </Stack>
        </Row>
        {dayPicker}
      </Stack>
    );
  return (
    <Stack gap={space.lg}>
      {header}
      {facts}
      {schedule}
      {volumeCard}
      {workouts}
      {dayPicker}
    </Stack>
  );
}
