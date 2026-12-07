import { View } from 'react-native';

import { trimNumber } from '@/core/units';
import { Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export interface MuscleSetRow {
  label: string;
  direct: number;
  secondary: number;
  /** Bar colour (the muscle group's colour); defaults to the accent. */
  color?: string;
}

/**
 * Weekly sets per muscle: solid = direct sets (primary mover), light = secondary sets counted as
 * ½. The shaded band marks a rough 10–20 sets/week guide (a general reference, not a target).
 * Bars take their muscle group's colour; the screen shows a legend naming the groups.
 */
export function MuscleSetBars({ rows, secondaryWeight = 0.5, band = [10, 20] as [number, number] }: { rows: MuscleSetRow[]; secondaryWeight?: number; band?: [number, number] }) {
  const { c } = useTheme();
  const max = Math.max(band[1] + 4, ...rows.map((r) => r.direct + r.secondary * secondaryWeight));
  const pct = (v: number) => `${Math.min(1, v / max) * 100}%` as const;
  return (
    <View style={{ gap: 10 }}>
      <Row gap={space.md}>
        <View style={{ width: 88 }} />
        <View style={{ flex: 1 }} />
        <Text variant="caption" tone="faint" numberOfLines={1} style={{ width: 44, textAlign: 'right' }}>
          Direct
        </Text>
        <Text variant="caption" tone="faint" numberOfLines={1} style={{ width: 40, textAlign: 'right' }}>
          Assist
        </Text>
      </Row>
      {rows.map((r) => {
        const eff = r.direct + r.secondary * secondaryWeight;
        const color = r.color ?? c.accent;
        return (
          <Row key={r.label} gap={space.md} accessible accessibilityLabel={`${r.label}: ${trimNumber(r.direct, 1)} direct sets, ${trimNumber(r.secondary, 1)} assisting sets, about ${trimNumber(eff, 1)} effective sets`}>
            <Text variant="small" style={{ width: 88 }} numberOfLines={1}>
              {r.label}
            </Text>
            <View style={{ flex: 1, height: 12, borderRadius: 6, backgroundColor: c.surface3, overflow: 'hidden', flexDirection: 'row' }}>
              <View style={{ position: 'absolute', left: pct(band[0]), width: `${((Math.min(band[1], max) - band[0]) / max) * 100}%`, top: 0, bottom: 0, backgroundColor: c.textFaint, opacity: 0.18 }} />
              <View style={{ width: pct(r.direct), height: 12, backgroundColor: color }} />
              <View style={{ width: pct(r.secondary * secondaryWeight), height: 12, backgroundColor: color, opacity: 0.4 }} />
            </View>
            <Text variant="smallStrong" tabular numberOfLines={1} style={{ width: 44, textAlign: 'right' }}>
              {trimNumber(r.direct, 1)}
            </Text>
            <Text variant="small" tone="muted" tabular numberOfLines={1} style={{ width: 40, textAlign: 'right' }}>
              {trimNumber(r.secondary, 1)}
            </Text>
          </Row>
        );
      })}
    </View>
  );
}
