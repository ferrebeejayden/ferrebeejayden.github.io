import { View } from 'react-native';

import { areaVolume, HYPERTROPHY_RANGES, type AreaSets, type VolumeArea, type WeeklyVolume } from '@/core/training/planResolve';
import { FOCUS_AREA_INFO, type PlanGoal, type PlanLevel } from '@/core/training/planTypes';
import type { FocusArea, FocusLevel, MuscleGroup } from '@/core/types';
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

/** Areas the typical weekly range applies to (small or helper muscles have no target of their own). */
const RANGED: ReadonlySet<FocusArea> = new Set(['chest', 'side_delts', 'triceps', 'biceps', 'lats', 'upper_back', 'quads', 'hamstrings', 'glutes']);
const GROUP_ORDER: readonly MuscleGroup[] = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'];

/**
 * Every focus area, grouped: direct sets as a solid bar, the estimated sets from exercises where
 * the muscle only helps as a lighter extension, and the typical range shaded behind.
 */
function AreaRows({ areas, range, focus }: { areas: readonly AreaSets[]; range: readonly [number, number] | null; focus: Partial<Record<FocusArea, FocusLevel>> }) {
  const { c } = useTheme();
  const groupColor = useMuscleColor();
  const max = Math.max(range ? range[1] + 4 : 0, ...areas.map((a) => a.direct + a.secondary), 10);
  return (
    <Stack gap={space.md}>
      {GROUP_ORDER.map((g) => {
        const list = areas.filter((a) => FOCUS_AREA_INFO[a.area].group === g);
        if (!list.length) return null;
        const color = groupColor(g);
        return (
          <Stack key={g} gap={6}>
            <Text variant="caption" tone="muted">
              {g}
            </Text>
            {list.map(({ area, direct, secondary }) => {
              const info = FOCUS_AREA_INFO[area];
              const level = focus[area];
              const band = range && RANGED.has(area) ? range : null;
              // Same opening as the eight-row list ("Chest: 12 sets a week, priority"), so screen readers and the
              // browser checks read the direct number first; the estimated extra follows.
              const label = `${info.label}: ${fmt(direct)} sets a week${level ? (level === 'emphasis' ? ', priority with extra emphasis' : ', priority') : ''}, direct work${secondary ? `, plus about ${fmt(secondary)} from exercises where it helps` : ''}${band ? `. Typical range ${band[0]} to ${band[1]}` : ''}${area === 'upper_chest' ? '. Part of the chest total' : ''}`;
              return (
                <Row key={area} gap={space.sm} accessible accessibilityLabel={label}>
                  <Text variant="small" numberOfLines={1} style={{ width: 112 }}>
                    {info.label}
                    {level ? ' ★' : ''}
                  </Text>
                  <View style={{ flex: 1, height: 10, borderRadius: radius.pill, backgroundColor: c.surface3, overflow: 'hidden', flexDirection: 'row' }}>
                    {band && (
                      <View
                        style={{
                          position: 'absolute',
                          left: `${(band[0] / max) * 100}%`,
                          width: `${((band[1] - band[0]) / max) * 100}%`,
                          top: 0,
                          bottom: 0,
                          backgroundColor: mixColor(c.surface3, c.text, 0.12),
                        }}
                      />
                    )}
                    <View style={{ width: `${Math.min(1, direct / max) * 100}%`, height: 10, backgroundColor: color }} />
                    <View style={{ width: `${Math.min(1, secondary / max) * 100}%`, height: 10, backgroundColor: mixColor(c.surface3, color, 0.45) }} />
                  </View>
                  <Row gap={2} style={{ width: 64, justifyContent: 'flex-end' }}>
                    <Text variant="smallStrong" tabular>
                      {direct || secondary ? fmt(direct) : '—'}
                    </Text>
                    {secondary ? (
                      <Text variant="caption" tone="muted" tabular>
                        {`+${fmt(secondary)}`}
                      </Text>
                    ) : null}
                  </Row>
                </Row>
              );
            })}
          </Stack>
        );
      })}
    </Stack>
  );
}

/**
 * Weekly working sets: muscle-group chips, then one bar per muscle. For muscle-building goals
 * the typical range for the user's level is shaded behind each bar. With `areas` (from
 * `weeklyAreaSets`) every focus area is listed, direct sets apart from estimated secondary ones;
 * without it, the eight main muscles are shown as before.
 */
export function VolumeSummary({
  volume,
  goal,
  level,
  priorities = [],
  areas: areaSets,
  focus,
}: {
  volume: WeeklyVolume;
  goal: PlanGoal;
  level: PlanLevel;
  priorities?: readonly VolumeArea[];
  /** Every focus area with direct and estimated secondary sets: shows the full breakdown. */
  areas?: readonly AreaSets[];
  /** The plan's focus areas (marked ★ in the full breakdown). */
  focus?: Partial<Record<FocusArea, FocusLevel>> | null;
}) {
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
  if (areaSets?.length)
    return (
      <Stack gap={space.md}>
        <Row gap={space.xs} wrap>
          {volume.groups.map((g) => (
            <MuscleChip key={g.group} group={g.group} sets={g.sets} />
          ))}
        </Row>
        <AreaRows areas={areaSets} range={range} focus={focus ?? {}} />
        <Text variant="caption" tone="muted">
          {`Sets per week. The number and solid bar are direct sets, where the muscle does the main work; +n and the lighter bar estimate the extra from exercises where it helps (half a set each).${range ? ` The shaded band is a typical range for building muscle at your level (${range[0]}–${range[1]}).` : ''} Upper chest counts incline pressing and is part of the chest total.${focus && Object.keys(focus).length ? ' ★ marks a focus area.' : ''}`}
        </Text>
      </Stack>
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
