/**
 * The builder's live summary: estimated duration, sets and exercises; muscle groups with set
 * counts and a front/back map; what the workout adds to each muscle's weekly volume; and the
 * workout defaults. On desktop it is the right-hand panel; on phones the parts sit around the
 * exercise list.
 */
import { View } from 'react-native';

import { restText, type BuilderDefaults } from '@/core/training/builder';
import { estimateLabel, muscleGroupOf, type TemplateStats } from '@/core/training/templateStats';
import { MUSCLE_LABELS, type MuscleId } from '@/core/types';
import { useMuscleColors } from '@/features/exercises/useMuscleColors';
import { InfoButton, MetaRow, MuscleChip, TitleWithInfo, useMuscleColor } from '@/ui/components';
import { MuscleMap } from '@/ui/MuscleMap';
import { Card, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { TextAction } from '@/ui/layout';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const fmtSets = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Duration · sets · exercises as one line (phones, under the name). */
export function SummaryStrip({ stats }: { stats: TemplateStats }) {
  if (!stats.exercises) return null;
  return (
    <View style={{ gap: space.sm }}>
      <MetaRow
        items={[
          { icon: 'time-outline', label: estimateLabel(stats) },
          { icon: 'layers-outline', label: `${stats.workingSets} working set${stats.workingSets === 1 ? '' : 's'}${stats.warmupSets ? ` + ${stats.warmupSets} warm-up` : ''}` },
          { icon: 'barbell-outline', label: `${stats.exercises} exercise${stats.exercises === 1 ? '' : 's'}` },
        ]}
      />
      {stats.groups.length > 0 && (
        <Row gap={6} wrap>
          {stats.groups.map((g) => (
            <MuscleChip key={g.group} group={g.group} sets={g.sets} />
          ))}
        </Row>
      )}
    </View>
  );
}

/** Big numbers for the side panel. */
export function SummaryStats({ stats }: { stats: TemplateStats }) {
  const { c } = useTheme();
  // The time is a range ("40–50"), wider than the other numbers, so it gets a smaller size (and a
  // long range, "100–120", smaller again): adjustsFontSizeToFit does nothing on the web.
  const tile = (label: string, value: string, sub?: string) => (
    <View style={{ flex: 1, minWidth: 0, backgroundColor: c.surface2, borderRadius: 14, padding: space.md, gap: 2 }}>
      <Text variant="caption" tone="muted" numberOfLines={1}>
        {label}
      </Text>
      <Text variant="metric" tabular numberOfLines={1} adjustsFontSizeToFit style={value.length > 5 ? { fontSize: 18, lineHeight: 32 } : value.length > 3 ? { fontSize: 22, lineHeight: 32 } : undefined}>
        {value}
      </Text>
      {sub ? (
        <Text variant="caption" tone="faint" numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
  return (
    <Stack gap={space.sm}>
      <Row justify="space-between">
        <TitleWithInfo title="Summary" topic="duration" variant="h3" />
      </Row>
      <Row gap={space.sm} align="stretch">
        {tile('Est. time', stats.exercises ? (stats.minutesLow < stats.minutesHigh ? `${stats.minutesLow}–${stats.minutesHigh}` : `${stats.minutes}`) : '—', stats.exercises ? 'minutes' : undefined)}
        {tile('Working sets', String(stats.workingSets), stats.warmupSets ? `+ ${stats.warmupSets} warm-up` : undefined)}
        {tile('Exercises', String(stats.exercises))}
      </Row>
    </Stack>
  );
}

/**
 * Muscles this workout trains: group chips with direct sets, a front/back map shaded by sets,
 * and the weekly volume it adds (times per week from the active training plan, if it's in one).
 */
export function MuscleSummary({ stats, timesPerWeek, mapWidth }: { stats: TemplateStats; timesPerWeek: number; mapWidth: number | null }) {
  const { c } = useTheme();
  const colors = useMuscleColors(c.surface);
  const muscleColor = useMuscleColor();
  const max = Math.max(0, ...Object.values(stats.muscleSets).map((v) => v ?? 0));
  const intensities = Object.fromEntries(Object.entries(stats.muscleSets).map(([m, v]) => [m, max ? Math.max(0.25, (v ?? 0) / max) : 0])) as Partial<Record<MuscleId, number>>;
  const top = (Object.entries(stats.muscleSets) as [MuscleId, number][]).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (!stats.exercises)
    return (
      <Stack gap={space.xs}>
        <TitleWithInfo title="Muscles" topic="builder_weekly_volume" variant="h3" />
        <Text variant="small" tone="muted">
          Add exercises to see which muscles this workout trains and how many sets each gets.
        </Text>
      </Stack>
    );
  const week = timesPerWeek > 0 ? timesPerWeek : 1;
  return (
    <Stack gap={space.md}>
      <TitleWithInfo title="Muscles" topic="builder_weekly_volume" variant="h3" />
      {stats.groups.length > 0 && (
        <Row gap={6} wrap>
          {stats.groups.map((g) => (
            <MuscleChip key={g.group} group={g.group} sets={g.sets} />
          ))}
        </Row>
      )}
      {mapWidth != null && max > 0 && (
        <MuscleMap
          intensities={intensities}
          width={mapWidth}
          colors={colors}
          style={{ alignSelf: 'center' }}
          accessibilityLabel={`Muscles trained: ${top.map(([m, v]) => `${MUSCLE_LABELS[m]} ${fmtSets(v)} sets`).join(', ')}`}
        />
      )}
      <Stack gap={space.sm}>
        <Text variant="smallStrong" tone="muted">
          {timesPerWeek > 0 ? `Weekly volume · ${timesPerWeek === 1 ? 'once' : `${fmtSets(timesPerWeek)}×`} a week in your training plan` : 'Sets per muscle each time you do it'}
        </Text>
        {top.map(([m, v]) => {
          const weekly = v * week;
          const group = muscleGroupOf(m);
          return (
            <View key={m} style={{ gap: 4 }}>
              <Row justify="space-between">
                <Text variant="small">{MUSCLE_LABELS[m]}</Text>
                <Text variant="small" tone="muted" tabular>
                  {fmtSets(weekly)} set{weekly === 1 ? '' : 's'}
                  {timesPerWeek > 0 ? ' a week' : ''}
                </Text>
              </Row>
              {/* Bar against 20 sets, the top of the usual weekly range. */}
              <ProgressBar value={weekly / 20} color={group ? muscleColor(group) : c.accent} height={5} />
            </View>
          );
        })}
        <Row gap={4}>
          <Text variant="caption" tone="faint" style={{ flex: 1 }}>
            Bars show progress toward 20 sets, the top of the 10–20 weekly sets most people grow well on. Half sets come from muscles that assist.
          </Text>
          <InfoButton topic="volume" />
        </Row>
      </Stack>
    </Stack>
  );
}

export function defaultsText(d: BuilderDefaults | undefined): string {
  if (!d) return 'Not set';
  const parts = [
    d.workingSets != null ? `${d.workingSets} working set${d.workingSets === 1 ? '' : 's'}` : null,
    d.warmupSets ? `${d.warmupSets} warm-up` : null,
    d.repMin != null && d.repMax != null ? `${d.repMin === d.repMax ? d.repMin : `${d.repMin}–${d.repMax}`} reps` : null,
    d.targetRir != null ? `${d.targetRir} RIR` : null,
    d.restSec != null ? `${restText(d.restSec)} rest` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Each exercise uses its own';
}

/** Workout defaults in a sentence, with Edit. */
export function DefaultsSummary({ defaults, onEdit, card = true }: { defaults: BuilderDefaults | undefined; onEdit: () => void; card?: boolean }) {
  const body = (
    <Stack gap={space.xs}>
      <Row justify="space-between">
        <TitleWithInfo title="Workout defaults" topic="builder_defaults" variant="h3" />
        <TextAction label="Edit" onPress={onEdit} accessibilityLabel="Edit workout defaults" />
      </Row>
      <Text variant="small" tone="muted">
        {defaultsText(defaults)}
      </Text>
      <Text variant="caption" tone="faint">
        New exercises start with these. Each exercise and set can override them.
      </Text>
    </Stack>
  );
  return card ? <Card padded={space.lg}>{body}</Card> : body;
}
