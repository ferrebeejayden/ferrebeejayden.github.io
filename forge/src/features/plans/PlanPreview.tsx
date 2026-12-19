import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import {
  addExercises,
  appendDay,
  moveExercise,
  newPlanExercise,
  removeDay,
  removeExercise,
  renameSession,
  setDay,
  setDuration,
  setExerciseNotes,
  setLocked,
  setRepRange,
  setRest,
  setRir,
  setScheduleMode,
  setSets,
  setWarmups,
  swapExercise,
  usedSessions,
} from '@/core/training/planEdit';
import { isRecoverySession } from '@/core/training/planGenerator';
import { sessionMinutes, weeklyAreaSets, weeklyVolume, type EquipmentContext, type VolumeArea } from '@/core/training/planResolve';
import { LEVEL_LABELS, type ExerciseLookup, type PlanDraft, type PlanExercise } from '@/core/training/planTypes';
import { estimateLabel } from '@/core/training/templateStats';
import type { FocusArea, FocusLevel, MuscleGroup } from '@/core/types';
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

/** Volume bars to star for the builder's focus areas (the bars that stand for them). */
const FOCUS_VOLUME: Partial<Record<FocusArea, VolumeArea>> = {
  upper_chest: 'chest',
  chest: 'chest',
  lats: 'back',
  upper_back: 'back',
  side_delts: 'shoulders',
  biceps: 'biceps',
  triceps: 'triceps',
  quads: 'quads',
  hamstrings: 'hamstrings',
  glutes: 'glutes',
};
export function focusVolumeAreas(focus: Partial<Record<FocusArea, FocusLevel>> | null | undefined): VolumeArea[] {
  return [...new Set((Object.keys(focus ?? {}) as FocusArea[]).flatMap((a) => (FOCUS_VOLUME[a] ? [FOCUS_VOLUME[a]!] : [])))];
}

/** Hard sessions and active-recovery days a week (a rotation averaged over seven days). */
export function weekLoad(d: Pick<PlanDraft, 'cycle' | 'scheduleMode' | 'sessions'>): { hard: number; recovery: number } {
  const byKey = new Map(d.sessions.map((s) => [s.key, s]));
  let hard = 0;
  let recovery = 0;
  for (const k of d.cycle) {
    const s = k ? byKey.get(k) : null;
    if (!s) continue;
    if (isRecoverySession(s)) recovery++;
    else hard++;
  }
  const scale = d.scheduleMode === 'rotation' && d.cycle.length ? 7 / d.cycle.length : 1;
  return { hard: hard * scale, recovery: recovery * scale };
}

function Fact({ label, value, note }: { label: string; value: string; note?: string | null }) {
  const { c } = useTheme();
  return (
    <View style={{ flexGrow: 1, flexBasis: 140, backgroundColor: c.surface2, borderRadius: 14, paddingVertical: space.sm, paddingHorizontal: space.md, gap: 2 }} accessible accessibilityLabel={`${label}: ${value}${note ? `, ${note}` : ''}`}>
      <Text variant="caption" tone="muted" numberOfLines={1}>
        {label}
      </Text>
      <Text variant="h3" tabular numberOfLines={1}>
        {value}
      </Text>
      {note ? (
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Everything about a plan before it is saved: key facts, the week (or rotation), weekly sets
 * per muscle and each workout with its exercises. With `onChange` it becomes the customise
 * view: swap, add, remove and reorder exercises, change sets, reps, effort, rest, warm-ups and
 * notes, rename workouts, move days and switch between fixed weekdays and a rotation.
 * "Workouts a week" counts hard sessions only; active-recovery days are noted separately.
 */
export function PlanPreview({
  draft,
  lookup,
  weekStart,
  ctx,
  onChange,
  focus,
  sessionAction,
  header,
  footer,
  lengthLabel,
  locking,
}: {
  draft: PlanDraft;
  lookup: ExerciseLookup;
  weekStart: number;
  ctx?: EquipmentContext;
  onChange?: (d: PlanDraft) => void;
  /** The builder's focus areas: their volume bars are starred. */
  focus?: Partial<Record<FocusArea, FocusLevel>> | null;
  sessionAction?: (key: string) => { label: string; icon?: 'play' | 'eye-outline'; onPress: () => void } | undefined;
  header?: ReactNode;
  /** Shown after the workouts (and the volume card), full width. */
  footer?: ReactNode;
  /** The "Length" fact when the length was chosen elsewhere (the builder's last step). */
  lengthLabel?: string;
  /** 1.7: exercises can be locked (the builder's generated plans): rebuilding keeps them. */
  locking?: boolean;
}) {
  const { wide } = useBreakpoint();
  const { c } = useTheme();
  const [day, setDayOpen] = useState<number | null>(null);
  const volume = useMemo(() => weeklyVolume(draft, lookup), [draft, lookup]);
  const areaSets = useMemo(() => weeklyAreaSets(draft, lookup), [draft, lookup]);
  const minutes = useMemo(() => sessionMinutes({ sessions: usedSessions(draft) }, lookup), [draft, lookup]);
  // Recovery days take the recovery colour, never the colour of the muscles their drills touch.
  const groups = useMemo(() => new Map<string, MuscleGroup | null>(draft.sessions.map((s) => [s.key, isRecoverySession(s) ? null : sessionGroup(s, lookup)])), [draft, lookup]);
  const load = weekLoad(draft);
  const cells = dayCells(draft, weekStart);
  const rotation = draft.scheduleMode === 'rotation';
  const used = usedSessions(draft);
  const edit = onChange;
  const cellIndex = (i: number) => cells[i]!.index;

  const facts = (
    <Row gap={space.sm} wrap>
      <Fact label="Workouts a week" value={perWeekLabel(load.hard)} note={load.recovery ? `+ ${perWeekLabel(load.recovery)} active recovery` : null} />
      <Fact label="Session length" value={estimateLabel({ minutes: minutes.average, low: minutes.low, high: minutes.high })} />
      <Fact label="Length" value={lengthLabel ?? `${draft.lengthWeeks} weeks`} />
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
          cells={cells.map((x) => ({ key: x.index, label: x.label, title: x.session?.name ?? null, group: x.session ? groups.get(x.session.key) : null, recovery: !!x.session && isRecoverySession(x.session) }))}
          onPress={edit ? (i) => setDayOpen(i) : undefined}
          bleed={space.sm}
        />
        <Text variant="caption" tone="muted">
          {rotation
            ? 'Workouts run in this order and the cycle repeats. A missed day simply waits for you.'
            : 'Each workout stays on its weekday. Rest days are planned recovery and never count as missed.'}
          {load.recovery ? ' Easy days are active recovery: a walk, mobility and stretching, no hard sets.' : ''}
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
        <VolumeSummary volume={volume} goal={draft.goal} level={draft.level} priorities={focusVolumeAreas(focus)} areas={areaSets} focus={focus} />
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
              swap: (i, id) => edit(swapExercise(draft, s.key, i, id, lookup)),
              sets: (i, n) => edit(setSets(draft, s.key, i, n)),
              move: (i, dir) => edit(moveExercise(draft, s.key, i, dir)),
              remove: (i) => edit(removeExercise(draft, s.key, i)),
              reps: (i, lo, hi) => edit(setRepRange(draft, s.key, i, lo, hi)),
              rir: (i, r) => edit(setRir(draft, s.key, i, r)),
              rest: (i, sec) => edit(setRest(draft, s.key, i, sec)),
              warmups: (i, n) => edit(setWarmups(draft, s.key, i, n)),
              duration: (i, sec) => edit(setDuration(draft, s.key, i, sec)),
              notes: (i, t) => edit(setExerciseNotes(draft, s.key, i, t)),
              add: (ids) => edit(addExercises(draft, s.key, ids.map((id) => newPlanExercise(id, lookup)).filter((e): e is PlanExercise => !!e))),
              ...(locking ? { lock: (i: number, on: boolean) => edit(setLocked(draft, s.key, i, on)) } : null),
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
        {footer}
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
      {footer}
      {dayPicker}
    </Stack>
  );
}
