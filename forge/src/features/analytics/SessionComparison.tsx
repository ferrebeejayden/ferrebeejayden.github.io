import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { formatDay } from '@/core/dates';
import type { LogStats, MetricDelta } from '@/core/training/compare';
import { fromKg, trimNumber, type WeightUnit } from '@/core/units';
import { sessionComparison, type ComparisonRef, type ExerciseComparison } from '@/db/repos/analytics';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { Section } from '@/ui/layout';
import { Badge, Card, Divider, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const sideTag = (s: LogStats) => (s.topSide === 'left' ? ' (L)' : s.topSide === 'right' ? ' (R)' : '');

/** "100 kg × 5", "20 kg/side × 8", "BW + 10 kg × 6", "25 kg assist × 8", "12 reps". */
export function topSetText(s: LogStats, u: WeightUnit): string {
  if (s.topReps == null && s.topWeightKg == null) return '—';
  const reps = s.topReps != null ? `${s.topReps}` : '';
  const w = s.topWeightKg != null ? trimNumber(fromKg(s.topWeightKg, u), 2) : null;
  let main: string;
  switch (s.loadType) {
    case 'none':
      return `${reps} reps${sideTag(s)}`;
    case 'bodyweight_added':
      main = w && s.topWeightKg! > 0 ? `BW + ${w} ${u}` : 'BW';
      break;
    case 'assisted':
      main = w && s.topWeightKg! > 0 ? `${w} ${u} assist` : 'BW';
      break;
    case 'per_side':
      main = `${w ?? 0} ${u}/side`;
      break;
    case 'per_dumbbell':
      main = `${w ?? 0} ${u} each`;
      break;
    default:
      main = `${w ?? 0} ${u}`;
  }
  return `${main}${reps ? ` × ${reps}` : ''}${sideTag(s)}`;
}

const signed = (v: number, digits = 1) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${trimNumber(Math.abs(v), digits)}`;

/** Short change text for one metric ("+2.5 kg", "+3", "+4%"). */
export function deltaText(d: MetricDelta, u: WeightUnit): string {
  if (d.direction == null || d.diff == null) return '—';
  if (d.direction === 'same') return 'same';
  switch (d.key) {
    case 'top': {
      if (Math.abs(d.diff) >= 0.125) return `${signed(fromKg(d.diff, u))} ${u}`;
      return d.direction === 'up' ? 'more reps' : 'fewer reps';
    }
    case 'e1rm':
      return `${signed(fromKg(d.diff, u))} ${u}`;
    case 'volume':
      return d.pct != null ? `${signed(d.pct * 100, 0)}%` : `${signed(fromKg(d.diff, u), 0)} ${u}`;
    case 'duration':
      return `${signed(d.diff / 60, 0)} min`;
    default:
      return signed(d.diff, 1);
  }
}

function DeltaPill({ d, u }: { d: MetricDelta; u: WeightUnit }) {
  const { c } = useTheme();
  if (d.direction == null) return null;
  const color = d.direction === 'up' ? c.success : d.direction === 'down' ? c.warning : c.textMuted;
  const icon = d.direction === 'up' ? 'arrow-up' : d.direction === 'down' ? 'arrow-down' : 'remove';
  return (
    <View
      accessible
      accessibilityLabel={`${d.label}: ${d.direction === 'same' ? 'same as last time' : `${d.direction}, ${deltaText(d, u)}`}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: c.surface2 }}
    >
      <Icon name={icon} size={12} color={color} />
      <Text variant="caption" tone="muted">
        {d.key === 'top' ? 'Top' : d.key === 'e1rm' ? 'est. 1RM' : d.label}
      </Text>
      <Text variant="caption" color={color} weight="700" tabular>
        {deltaText(d, u)}
      </Text>
    </View>
  );
}

function Deltas({ deltas, u }: { deltas: MetricDelta[]; u: WeightUnit }) {
  return (
    <Row gap={6} wrap>
      {deltas.map((d) => (
        <DeltaPill key={d.key} d={d} u={u} />
      ))}
    </Row>
  );
}

function RefLine({ label, r, u }: { label: string; r: ComparisonRef; u: WeightUnit }) {
  const where = [r.equipmentName, r.gymName].filter(Boolean).join(' · ');
  return (
    <Pressable onPress={() => router.push({ pathname: '/history/[id]', params: { id: r.sessionId } })} accessibilityRole="link" accessibilityLabel={`${label} ${formatDay(r.date)}, open that workout`}>
      <Text variant="caption" tone="muted">
        {label} {formatDay(r.date)}
        {where ? ` · ${where}` : ''}: {topSetText(r.stats, u)}
        {r.stats.bestE1rm > 0 ? ` · est. 1RM ${trimNumber(fromKg(r.stats.bestE1rm, u), 1)} ${u}` : ''}
      </Text>
    </Pressable>
  );
}

function ExerciseRow({ e, u }: { e: ExerciseComparison; u: WeightUnit }) {
  const cur = e.current;
  return (
    <Stack gap={4}>
      <Row justify="space-between" align="flex-start">
        <Text variant="smallStrong" style={{ flex: 1 }}>
          {e.name}
        </Text>
        {!e.previous ? <Badge label="First time" tone="info" /> : e.machineChanged ? <Badge label="Different machine" tone="warning" /> : null}
      </Row>
      <Text variant="caption" tone="muted" tabular>
        Today: {topSetText(cur, u)}
        {cur.bestE1rm > 0 ? ` · est. 1RM ${trimNumber(fromKg(cur.bestE1rm, u), 1)} ${u}${cur.e1rmLowConfidence ? ' (low confidence)' : ''}` : ''}
        {e.equipmentName ? ` · ${e.equipmentName}` : ''}
      </Text>
      {e.previous && (
        <>
          <RefLine label={e.machineChanged ? 'Last time (other machine)' : 'Last time'} r={e.previous} u={u} />
          {!e.machineChanged && <Deltas deltas={e.previous.deltas} u={u} />}
        </>
      )}
      {e.machineChanged && (
        <>
          <Text variant="caption" tone="warning">
            Machines differ, so weights may not compare directly. {e.sameMachine ? 'Compared with your last time on this machine:' : 'First time on this machine — no like-for-like comparison yet.'}
          </Text>
          {e.sameMachine && (
            <>
              <RefLine label="This machine" r={e.sameMachine} u={u} />
              <Deltas deltas={e.sameMachine.deltas} u={u} />
            </>
          )}
        </>
      )}
    </Stack>
  );
}

/** "Compared with last time": template-level and per-exercise changes for a saved session. */
export function SessionComparison({ sessionId }: { sessionId: string }) {
  const u = usePrefs().unit_weight;
  const [all, setAll] = useState(false);
  const cmp = useLive(() => sessionComparison(sessionId), [sessionId], ['workout_sessions', 'exercise_logs', 'sets', 'body_measurements', 'equipment']);
  if (!cmp || (!cmp.exercises.length && !cmp.template)) return null;
  const t = cmp.template;
  const shown = all ? cmp.exercises : cmp.exercises.slice(0, 6);
  return (
    <Section title="Compared with last time" hint="Working sets only. Up/down is better/worse for you (less assistance counts as up). est. = estimated 1RM, not a tested max.">
      <Card padded={space.md}>
        <Stack gap={space.sm}>
          {t && (
            <Stack gap={6}>
              <Row justify="space-between" align="flex-start">
                <Text variant="smallStrong" style={{ flex: 1 }}>
                  {t.name} template
                </Text>
                {!t.previous && <Badge label="First time" tone="info" />}
              </Row>
              {t.previous ? (
                <>
                  <Pressable onPress={() => router.push({ pathname: '/history/[id]', params: { id: t.previous!.sessionId } })} accessibilityRole="link">
                    <Text variant="caption" tone="muted">
                      vs {formatDay(t.previous.date)} · {Math.round(fromKg(t.prior?.volumeKg ?? 0, u)).toLocaleString()} {u} · {trimNumber(t.prior?.sets ?? 0, 1)} sets
                    </Text>
                  </Pressable>
                  <Deltas deltas={t.deltas} u={u} />
                </>
              ) : (
                <Text variant="caption" tone="muted">
                  First session from this template — next time you will see the change here.
                </Text>
              )}
              {cmp.exercises.length > 0 && <Divider />}
            </Stack>
          )}
          {shown.map((e, i) => (
            <View key={e.exerciseId} style={{ gap: space.sm }}>
              {i > 0 && <Divider />}
              <ExerciseRow e={e} u={u} />
            </View>
          ))}
          {cmp.exercises.length > shown.length && (
            <Pressable onPress={() => setAll(true)} accessibilityRole="button" hitSlop={8}>
              <Row gap={4}>
                <Text variant="smallStrong" tone="accent">
                  Show all {cmp.exercises.length} exercises
                </Text>
                <Icon name="chevron-down" size={14} />
              </Row>
            </Pressable>
          )}
        </Stack>
      </Card>
    </Section>
  );
}
