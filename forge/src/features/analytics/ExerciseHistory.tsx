/**
 * The exercise screen's History tab: every workout with this exercise, newest first. Each shows
 * the day and workout, where it was done (machine and gym, which is what makes machine weights
 * comparable), every completed set, the session's est. 1RM and volume, and its records. A tap
 * opens the workout.
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { formatClock, formatDay } from '@/core/dates';
import { isMachineLoad, PR_ORDER, PR_SHORT, type PrKind } from '@/core/training/prs';
import type { EquipmentType, TrackingMetric } from '@/core/types';
import { fromKg, type WeightUnit } from '@/core/units';
import { exerciseSeries } from '@/db/repos/analytics';
import { exerciseSessionCount, exerciseSessions, type ExerciseSession } from '@/db/repos/exerciseLog';
import { effortText, setLabel, setText } from '@/features/training/historyModel';
import { PrPill } from '@/features/training/history/SessionCard';
import { e1rmShown } from '@/features/training/strength';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { EmptyState } from '@/ui/layout';
import { Button, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

const TABLES = ['sets', 'exercise_logs', 'workout_sessions', 'personal_records', 'equipment', 'gyms'];
const PAGE = 20;

export function ExerciseHistory({ exerciseId, equipment, unilateral, metric, unit }: { exerciseId: string; equipment: EquipmentType; unilateral: boolean; metric: TrackingMetric; unit: WeightUnit }) {
  const { wide } = useBreakpoint();
  const [limit, setLimit] = useState(PAGE);
  const rows = useLive(() => exerciseSessions(exerciseId, limit), [exerciseId, limit], TABLES);
  const total = useLive(() => exerciseSessionCount(exerciseId), [exerciseId], TABLES);
  // The analytics estimate per session (the same numbers as the Charts tab), for the shown days.
  const span = rows.length ? { from: rows[rows.length - 1].date, to: rows[0].date } : null;
  const points = useLive(() => (span ? exerciseSeries(exerciseId, span) : []), [exerciseId, span?.from, span?.to], TABLES);
  const bySession = useMemo(() => new Map(points.map((p) => [p.sessionId, p])), [points]);
  // Machine names only matter when the exercise was done in more than one place.
  const places = new Set(rows.map((r) => (isMachineLoad(r.loadType, equipment) ? `${r.equipmentId ?? ''}|${r.gymId ?? ''}` : 'all')));
  const showPlace = places.size > 1 || rows.some((r) => r.equipmentId);

  if (!rows.length) return <EmptyState icon="time-outline" title="No history yet" message="Sets you log for this exercise appear here, with the machine and gym they were done on." />;
  return (
    <Stack gap={space.sm}>
      <Text variant="caption" tone="muted">
        {total.toLocaleString()} workout{total === 1 ? '' : 's'} · newest first · tap one to open it
      </Text>
      <View style={{ flexDirection: wide ? 'row' : 'column', flexWrap: 'wrap', gap: space.sm }}>
        {rows.map((r) => {
          const p = bySession.get(r.sessionId);
          const est = p ? e1rmShown(p.bestE1rm, r.loadType, unilateral) : null;
          const summary = [
            est ? `est. 1RM ${Math.round(fromKg(est.kg, unit))} ${unit}${est.qualifier ? ` ${est.qualifier}` : ''}` : null,
            p && p.volumeKg > 0 ? `${Math.round(fromKg(p.volumeKg, unit)).toLocaleString()} ${unit} volume` : null,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            // Two to a row on wide screens; a lone last card keeps its half width.
            <View key={r.logId} style={wide ? { flexBasis: '40%', flexGrow: 1, maxWidth: '50%' } : undefined}>
              <SessionBlock r={r} unit={unit} metric={metric} summary={summary} place={showPlace ? placeText(r, equipment) : null} stretch={wide} />
            </View>
          );
        })}
      </View>
      {rows.length < total && <Button title={`Show ${Math.min(PAGE, total - rows.length)} more`} variant="secondary" onPress={() => setLimit(limit + PAGE)} />}
    </Stack>
  );
}

function placeText(r: ExerciseSession, equipment: EquipmentType): string {
  const gym = r.gymId ? (r.gymName ?? 'Removed gym') : null;
  if (r.equipmentId) return [r.equipmentName ?? 'Removed machine', gym].filter(Boolean).join(' · ');
  if (isMachineLoad(r.loadType, equipment)) return gym ? `${gym} · machine not recorded` : 'Machine not recorded';
  return gym ?? 'No gym set';
}

function SessionBlock({ r, unit, metric, summary, place, stretch }: { r: ExerciseSession; unit: WeightUnit; metric: TrackingMetric; summary: string; place: string | null; stretch: boolean }) {
  const { c, ui } = useTheme();
  const kinds = (PR_ORDER as readonly string[]).filter((k) => r.records.includes(k)) as PrKind[];
  const sets = r.sets.map((s) => ({ set_type: s.setType, weight_kg: s.weightKg, reps: s.reps, rir: s.rir, rpe: s.rpe, duration_sec: s.durationSec, left_reps: s.leftReps, right_reps: s.rightReps }));
  const log = { load_type: r.loadType, metric };
  return (
    <Pressable
      onPress={() => {
        haptic('selection');
        router.push({ pathname: '/history/[id]', params: { id: r.sessionId } });
      }}
      accessibilityRole="button"
      accessibilityLabel={`${formatDay(r.date, 'long')}, ${r.name}${place ? `, ${place}` : ''}. ${sets.map((s) => setText(s, log, unit)).join(', ')}${summary ? `. ${summary}` : ''}${kinds.length ? `. Records: ${kinds.map((k) => PR_SHORT[k]).join(', ')}` : ''}`}
      accessibilityHint="Opens the workout"
      style={({ pressed }) => ({ flex: stretch ? 1 : undefined, backgroundColor: pressed ? c.surface2 : c.surface, borderRadius: ui.cardRadius, borderWidth: 1, borderColor: c.border, padding: space.md, gap: space.sm })}
      {...insetFocus}
    >
      <View style={{ gap: 2 }}>
        <Row gap={space.sm}>
          <Text variant="smallStrong" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
            {formatDay(r.date)} · {r.name}
          </Text>
          {kinds.length > 0 && <PrPill count={kinds.length} label={kinds.length === 1 ? PR_SHORT[kinds[0]] : `${kinds.length} PRs`} />}
          <Icon name="chevron-forward" size={16} color={c.textFaint} />
        </Row>
        <Text variant="caption" tone="faint" numberOfLines={2}>
          {[formatClock(r.startedAt), place].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={{ gap: 2 }}>
        {sets.map((s, i) => (
          <Row key={i} gap={space.sm}>
            <Text variant="caption" tone={s.set_type === 'normal' ? 'faint' : 'muted'} weight="700" tabular style={{ width: 22, textAlign: 'center' }}>
              {setLabel(sets, i)}
            </Text>
            <Text variant="small" tabular tone={s.set_type === 'warmup' ? 'muted' : 'default'} style={{ flex: 1 }}>
              {setText(s, log, unit)}
            </Text>
            {!!effortText(s) && (
              <Text variant="caption" tone="faint" tabular>
                {effortText(s)}
              </Text>
            )}
          </Row>
        ))}
      </View>
      {!!summary && (
        <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.sm }}>
          <Text variant="caption" tone="muted" tabular>
            {summary}
          </Text>
        </View>
      )}
      {!!r.notes && (
        <View style={{ backgroundColor: c.surface2, borderRadius: radius.md, padding: space.sm }}>
          <Text variant="caption" tone="muted">
            {r.notes}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
