import { View } from 'react-native';

import { areaVolume, HYPERTROPHY_RANGES, type VolumeArea, type WeeklyVolume } from '@/core/training/planResolve';
import type { PlanGoal, PlanLevel } from '@/core/training/planTypes';
import type { MuscleGroup } from '@/core/types';
import { MuscleChip, useMuscleColor } from '@/ui/components';
import { mixColor } from '@/ui/color';
import { Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

const AREA_INFO: Record<VolumeArea, { label: string; group: MuscleGroup }> = {
  chest: { label: 'Chest', group: 'Chest' },
  back: { label: 'Back', group: 'Back' },
  shoulders: { label: 'Side delts', group: 'Shoulders' },
  biceps: { label: 'Biceps', group: 'Arms' },
  triceps: { label: 'Triceps', group: 'Arms' },
  quads: { label: 'Quads', group: 'Legs' },
  hamstrings: { label: 'Hamstrings', group: 'Legs' },
  glutes: { label: 'Glutes', group: 'Legs' },
};

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * Weekly working sets: muscle-group chips, then one bar per muscle. For muscle-building goals
 * the typical range for the user's level is shaded behind each bar.
 */
export function VolumeSummary({ volume, goal, level, priorities = [] }: { volume: WeeklyVolume; goal: PlanGoal; level: PlanLevel; priorities?: readonly VolumeArea[] }) {
  const { c } = useTheme();
  const groupColor = useMuscleColor();
  const areas = areaVolume(volume.muscles);
  const range = goal === 'hypertrophy' ? HYPERTROPHY_RANGES[level] : null;
  const max = Math.max(range ? range[1] + 4 : 0, ...Object.values(areas), 10);
  if (!volume.groups.length)
    return (
      <Text variant="small" tone="muted">
        No strength work yet. Add exercises to see weekly sets per muscle.
      </Text>
    );
  return (
    <Stack gap={space.md}>
      <Row gap={space.xs} wrap>
        {volume.groups.map((g) => (
          <MuscleChip key={g.group} group={g.group} sets={g.sets} />
        ))}
      </Row>
      <Stack gap={space.sm}>
        {(Object.keys(AREA_INFO) as VolumeArea[]).map((a) => {
          const v = areas[a];
          const color = groupColor(AREA_INFO[a].group);
          const prio = priorities.includes(a);
          return (
            <Row key={a} gap={space.sm} accessible accessibilityLabel={`${AREA_INFO[a].label}: ${fmt(v)} sets a week${prio ? ', priority' : ''}${range ? `. Typical range ${range[0]} to ${range[1]}` : ''}`}>
              <Text variant="small" numberOfLines={1} style={{ width: 92 }}>
                {AREA_INFO[a].label}
                {prio ? ' ★' : ''}
              </Text>
              <View style={{ flex: 1, height: 10, borderRadius: radius.pill, backgroundColor: c.surface3, overflow: 'hidden' }}>
                {range && (
                  <View
                    style={{
                      position: 'absolute',
                      left: `${(range[0] / max) * 100}%`,
                      width: `${((range[1] - range[0]) / max) * 100}%`,
                      top: 0,
                      bottom: 0,
                      backgroundColor: mixColor(c.surface3, c.text, 0.12),
                    }}
                  />
                )}
                <View style={{ width: `${Math.min(1, v / max) * 100}%`, height: 10, borderRadius: radius.pill, backgroundColor: color }} />
              </View>
              <Text variant="smallStrong" tabular style={{ width: 36, textAlign: 'right' }}>
                {fmt(v)}
              </Text>
            </Row>
          );
        })}
      </Stack>
      <Text variant="caption" tone="muted">
        {range ? `Sets per week. The shaded band is a typical range for building muscle at your level (${range[0]}–${range[1]}).` : 'Sets per week. Secondary muscles count as half a set.'}
        {priorities.length ? ' ★ marks a priority muscle.' : ''}
      </Text>
    </Stack>
  );
}
