/**
 * A muscle map coloured by training activity (weekly hard sets), with a worded legend and a
 * selectable muscle. Reusable: pass the numbers per muscle and selection callbacks.
 *
 * Colour is never the only signal: the legend names each band in words, the selected muscle
 * gets a thick outline, and the accessibility label lists every muscle's band. It shows sets
 * logged, not muscle growth; screens that use it should say so (see `ACTIVITY_NOTE`).
 */
import { memo } from 'react';
import { View } from 'react-native';

import { MUSCLE_LABELS, MUSCLES, type MuscleId } from '@/core/types';
import { activityBucket, ACTIVITY_BUCKETS } from '@/db/repos/muscleActivity';
import { mixColor } from '@/ui/color';
import { MuscleMap, type MuscleMapView } from '@/ui/MuscleMap';
import { Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

/** The plain-words caveat shown wherever this map appears. */
export const ACTIVITY_NOTE = 'This shows training activity: the hard sets you’ve logged for each muscle. It doesn’t measure muscle growth, strength or recovery.';

/** How far from the base colour to the accent each legend band sits. */
const BAND_MIX = [0, 0.3, 0.55, 0.8, 1] as const;

export function useActivityColors(): string[] {
  const { c } = useTheme();
  return BAND_MIX.map((t) => (t === 0 ? c.surface3 : mixColor(c.surface3, c.accent, t)));
}

export interface MuscleActivityMapProps {
  /** Sets per muscle for the period shown (e.g. a 4-week weekly average); missing = 0. */
  data: Partial<Record<MuscleId, number>>;
  /** What the numbers are, in words, for the legend and screen readers, e.g. "sets a week, last 4 weeks". */
  measure: string;
  selected?: MuscleId | null;
  /** Tapping a muscle selects it; tapping the selected one again clears the selection (null). */
  onSelect?: (m: MuscleId | null) => void;
  view?: MuscleMapView;
  width?: number;
  /** Default true. */
  showLegend?: boolean;
}

/** One line per band for screen readers: "Under 5 sets: Chest, Lats. None: …". */
export function describeActivity(data: Partial<Record<MuscleId, number>>, measure: string): string {
  const groups = ACTIVITY_BUCKETS.map(() => [] as string[]);
  for (const m of MUSCLES) groups[activityBucket(data[m] ?? 0)].push(MUSCLE_LABELS[m]);
  const parts = ACTIVITY_BUCKETS.map((b, i) => (groups[i].length ? `${b.label}: ${groups[i].join(', ')}` : null))
    .filter(Boolean)
    .reverse();
  return `Muscle map of ${measure}. ${parts.join('. ')}.`;
}

export const MuscleActivityMap = memo(function MuscleActivityMap({ data, measure, selected = null, onSelect, view = 'both', width, showLegend = true }: MuscleActivityMapProps) {
  const { c } = useTheme();
  const bands = useActivityColors();
  const fills: Partial<Record<MuscleId, string>> = {};
  for (const m of MUSCLES) fills[m] = bands[activityBucket(data[m] ?? 0)];
  return (
    <Stack gap={12} style={{ alignItems: 'center' }}>
      <MuscleMap
        fills={fills}
        view={view}
        width={width}
        selected={selected}
        showLabels
        colors={{ base: c.surface3, outline: c.surface, accent: c.accent, background: c.surface, label: c.textMuted, selection: c.text }}
        accessibilityLabel={describeActivity(data, measure)}
        onPressMuscle={onSelect ? (m) => onSelect(m === selected ? null : m) : undefined}
      />
      {showLegend && <ActivityLegend measure={measure} />}
    </Stack>
  );
});

/** The worded legend: a swatch and a label for every band. */
export function ActivityLegend({ measure }: { measure: string }) {
  const { c } = useTheme();
  const bands = useActivityColors();
  return (
    <Stack gap={6} style={{ alignSelf: 'stretch' }} accessible accessibilityLabel={`Legend, ${measure}: ${ACTIVITY_BUCKETS.map((b) => b.label).join(', ')}.`}>
      <Text variant="caption" tone="muted">
        Colour = {measure}
      </Text>
      <Row gap={12} wrap>
        {ACTIVITY_BUCKETS.map((b, i) => (
          <Row key={b.label} gap={6}>
            <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: bands[i], borderWidth: 1, borderColor: c.border }} />
            <Text variant="caption">{b.label}</Text>
          </Row>
        ))}
      </Row>
    </Stack>
  );
}
