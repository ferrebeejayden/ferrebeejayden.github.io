import { View } from 'react-native';

import { areaVolume, HYPERTROPHY_RANGES, type AreaSets, type VolumeArea, type WeeklyVolume } from '@/core/training/planResolve';
import { FOCUS_AREA_INFO, type PlanGoal, type PlanLevel } from '@/core/training/planTypes';
import type { FocusArea, FocusLevel, MuscleGroup } from '@/core/types';
import { MuscleChip, useMuscleColor } from '@/ui/components';
import { mixColor } from '@/ui/color';
import { Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { breakdownRows } from './volumeRows';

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

/** Number columns: direct, from other lifts, estimated total. */
const COLS = [44, 60, 60] as const;
const COL_HEADS = ['Direct', 'From other lifts', 'Estimated total'] as const;

/**
 * One muscle: its name and three numbers (direct · from other lifts · estimated total), then a
 * bar across the full width: direct sets solid, the help from other lifts lighter, and the
 * typical range as a thin line underneath.
 */
function AreaRow({ a, color, max, band, level, sub }: { a: AreaSets; color: string; max: number; band: readonly [number, number] | null; level: FocusLevel | undefined; sub: boolean }) {
  const { c } = useTheme();
  const info = FOCUS_AREA_INFO[a.area];
  // Opens like the eight-row list ("Chest: 12 sets a week, priority") so screen readers and the
  // browser checks read the direct number first; the estimated extra and total follow.
  const label = `${info.label}: ${fmt(a.direct)} sets a week${level ? (level === 'emphasis' ? ', priority with extra emphasis' : ', priority') : ''}, direct work${a.secondary ? `, plus about ${fmt(a.secondary)} from exercises where it helps` : ''}, about ${fmt(a.total)} in total${band ? `. Typical range ${band[0]} to ${band[1]}` : ''}${a.area === 'upper_chest' ? '. Part of the chest total' : ''}`;
  const pct = (v: number) => `${Math.min(1, Math.max(0, v) / max) * 100}%` as const;
  return (
    <View accessible accessibilityLabel={label} style={{ gap: 5, paddingLeft: sub ? space.md : 0 }}>
      <Row gap={space.sm}>
        <Row gap={5} style={{ flex: 1, minWidth: 0 }}>
          <Text variant={sub ? 'caption' : 'small'} tone={sub ? 'muted' : 'default'} weight={level ? '600' : undefined} numberOfLines={1} style={{ flexShrink: 1 }}>
            {sub ? `${info.label} · in chest` : info.label}
          </Text>
          {level ? <Icon name="star" size={12} color={color} /> : null}
        </Row>
        <Text variant={sub ? 'caption' : 'smallStrong'} tone={a.direct ? 'default' : 'muted'} tabular style={{ width: COLS[0], textAlign: 'right' }}>
          {fmt(a.direct)}
        </Text>
        <Text variant="caption" tone="muted" tabular style={{ width: COLS[1], textAlign: 'right' }}>
          {a.secondary ? `+${fmt(a.secondary)}` : '–'}
        </Text>
        <Text variant={sub ? 'caption' : 'small'} tone="muted" tabular style={{ width: COLS[2], textAlign: 'right' }}>
          {fmt(a.total)}
        </Text>
      </Row>
      <View>
        <View style={{ height: sub ? 4 : 6, borderRadius: radius.pill, backgroundColor: c.surface3, overflow: 'hidden', flexDirection: 'row' }}>
          <View style={{ width: pct(a.direct), backgroundColor: color }} />
          <View style={{ width: pct(a.secondary), backgroundColor: mixColor(c.surface3, color, 0.4) }} />
        </View>
        {band ? <View style={{ position: 'absolute', left: pct(band[0]), width: pct(band[1] - band[0]), bottom: -4, height: 2, borderRadius: 1, backgroundColor: c.textFaint }} /> : null}
      </View>
    </View>
  );
}

/** A small key swatch: a bar segment, never colour alone (each has its word). */
function Key({ fill, label, thin }: { fill: string; label: string; thin?: boolean }) {
  return (
    <Row gap={6}>
      <View style={{ width: 16, height: thin ? 2 : 6, borderRadius: radius.pill, backgroundColor: fill }} />
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </Row>
  );
}

/**
 * The full breakdown: per group, each muscle's direct sets, the estimated help from other lifts
 * and the estimated total, with bars on one scale and the typical range marked.
 */
function AreaRows({ areas, range, focus }: { areas: readonly AreaSets[]; range: readonly [number, number] | null; focus: Partial<Record<FocusArea, FocusLevel>> }) {
  const { c } = useTheme();
  const groupColor = useMuscleColor();
  const groups = breakdownRows(areas, focus);
  const shown = new Set(groups.flatMap((g) => g.rows.map((r) => r.area)));
  const max = Math.max(range ? range[1] + 2 : 0, ...groups.flatMap((g) => g.rows.map((a) => a.total)), 10);
  // Minor muscles left out of the rows that still get help from other lifts: named in one line.
  const helpers = areas.filter((a) => !shown.has(a.area) && a.secondary > 0).sort((p, q) => q.secondary - p.secondary);
  return (
    <Stack gap={space.lg}>
      <Row gap={space.sm} align="flex-end" accessible accessibilityLabel="Columns: direct sets, from other lifts, estimated total">
        <View style={{ flex: 1 }} />
        {COL_HEADS.map((h, n) => (
          <Text key={h} variant="caption" tone="muted" style={{ width: COLS[n], textAlign: 'right' }}>
            {h}
          </Text>
        ))}
      </Row>
      {groups.map(({ group, rows }) => {
        const color = groupColor(group);
        return (
          <Stack key={group} gap={space.md}>
            <Row gap={6}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
              <Text variant="overline" tone="muted">
                {group}
              </Text>
            </Row>
            {rows.map((a) => (
              <AreaRow key={a.area} a={a} color={color} max={max} band={range && RANGED.has(a.area) ? range : null} level={focus[a.area]} sub={a.area === 'upper_chest'} />
            ))}
          </Stack>
        );
      })}
      <Stack gap={space.sm}>
        <Row gap={space.md} wrap>
          <Key fill={c.textMuted} label="Direct" />
          <Key fill={mixColor(c.surface3, c.textMuted, 0.4)} label="From other lifts" />
          {range ? <Key fill={c.textFaint} label={`Typical range, ${range[0]}–${range[1]}`} thin /> : null}
        </Row>
        {helpers.length ? (
          <Text variant="caption" tone="muted">
            {`Also helped by other lifts: ${helpers.map((a) => `${FOCUS_AREA_INFO[a.area].label.toLowerCase()} ${fmt(a.secondary)}`).join(', ')}.`}
          </Text>
        ) : null}
      </Stack>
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
        <AreaRows areas={areaSets} range={range} focus={focus ?? {}} />
        <Text variant="caption" tone="muted">
          {`Hard sets a week. Direct: the muscle does the main work. From other lifts: half a set for each set where it helps, so the total is an estimate.${focus && Object.keys(focus).length ? ' ★ marks a focus area.' : ''}`}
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
