import { useMemo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import type { TemplateStats } from '@/core/training/templateStats';
import { estimateSpoken } from '@/core/training/templateStats';
import { MUSCLE_LABELS, type MuscleId } from '@/core/types';
import { mixColor } from '@/ui/color';
import { MuscleMap } from '@/ui/MuscleMap';
import { Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

/**
 * A small front-and-back figure of what a workout trains: muscles shaded by working sets
 * (primary sets count 1, secondary 0.5), the most-trained at full strength. Muscles with no sets
 * stay the base colour, so a leg day and an upper day look different at a glance.
 */
export function WorkoutFigure({ stats, width, tint, surface, style }: { stats: Pick<TemplateStats, 'muscleSets' | 'primaryMuscles'>; width: number; tint?: string; surface?: string; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const color = tint ?? c.accent;
  const bg = surface ?? c.surface;
  const intensities = useMemo(() => {
    const entries = Object.entries(stats.muscleSets) as [MuscleId, number][];
    const max = Math.max(1, ...entries.map(([, s]) => s));
    // A floor of 0.3 keeps a single secondary set visible; the top muscle is full colour.
    return Object.fromEntries(entries.filter(([, s]) => s > 0).map(([m, s]) => [m, 0.3 + 0.7 * Math.min(1, s / max)])) as Partial<Record<MuscleId, number>>;
  }, [stats.muscleSets]);
  const named = stats.primaryMuscles.slice(0, 4).map((m) => MUSCLE_LABELS[m] ?? m);
  return (
    <View style={style}>
      <MuscleMap
        accessibilityLabel={named.length ? `Muscles trained: ${named.join(', ')}` : 'Muscle map'}
        intensities={intensities}
        view="both"
        width={width}
        showLabels={false}
        colors={{ base: mixColor(bg, c.textFaint, 0.22), outline: bg, accent: color, background: bg }}
      />
    </View>
  );
}

/** "6 · 18 · 50–60" as three big figures with small labels underneath. */
export function WorkoutNumbers({ stats, style }: { stats: Pick<TemplateStats, 'exercises' | 'workingSets' | 'minutes' | 'minutesLow' | 'minutesHigh'>; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  // Plain minutes ("40–50", "75"), never "1 h 15": the label underneath says minutes.
  const time = !stats.minutes ? '—' : stats.minutesLow < stats.minutesHigh ? `${stats.minutesLow}–${stats.minutesHigh}` : String(stats.minutes);
  const cells: { value: string; label: string; spoken: string }[] = [
    { value: String(stats.exercises), label: stats.exercises === 1 ? 'exercise' : 'exercises', spoken: `${stats.exercises} exercise${stats.exercises === 1 ? '' : 's'}` },
    { value: String(stats.workingSets), label: stats.workingSets === 1 ? 'set' : 'sets', spoken: `${stats.workingSets} working set${stats.workingSets === 1 ? '' : 's'}` },
    { value: time, label: 'minutes', spoken: estimateSpoken(stats) },
  ];
  return (
    <Row style={[{ alignItems: 'stretch' }, style]} accessible accessibilityRole="text" accessibilityLabel={cells.map((x) => x.spoken).join(', ')}>
      {cells.map((x, i) => (
        <Stack key={x.label} gap={0} style={{ flex: 1, minWidth: 0, paddingLeft: i ? space.md : 0, borderLeftWidth: i ? 1 : 0, borderLeftColor: c.border }}>
          <Text variant="metric" tabular numberOfLines={1}>
            {x.value}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {x.label}
          </Text>
        </Stack>
      ))}
    </Row>
  );
}
