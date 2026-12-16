/**
 * Planned workouts per week (or month): each bar is as tall as the workouts planned, the filled
 * part the ones done and the light part the ones missed, with a 2 px gap between. Press and drag
 * to read a bar; the accessibility label lists every bar in words. Follows the chart kit's marks
 * (≤ 24 px bars, 4 px rounded data ends, hairline baseline).
 */
import { useState } from 'react';
import { Platform, View } from 'react-native';
import Svg, { G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { edgeLabel, Legend } from '@/ui/charts';
import { mixColor } from '@/ui/color';
import { Stack } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import type { AdherenceWeek } from './adherence';
import { compactWeekLabel } from './axis';

const chartFont = Platform.OS === 'web' ? 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' : undefined;

/** A bar path with rounded top corners from y to the baseline. */
function topRounded(x: number, y: number, w: number, base: number): string {
  const h = base - y;
  if (h <= 0) return '';
  const r = Math.min(4, h, w / 2);
  return `M${x},${base} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${base} Z`;
}

export function AdherenceBars({ weeks, height = 130, unit = 'Week of' }: { weeks: AdherenceWeek[]; height?: number; unit?: string }) {
  const { c } = useTheme();
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...weeks.map((b) => b.planned));
  const padB = 18;
  const padT = 16;
  const base = height - padB;
  const slot = weeks.length ? w / weeks.length : 0;
  const bw = Math.min(24, slot * 0.6);
  const sy = (v: number) => padT + (1 - v / max) * (height - padT - padB);
  const hi = hover ?? weeks.length - 1;
  const every = weeks.length > 10 ? Math.ceil(weeks.length / 8) : 1;
  const labels = weeks.map((b) => b.label);
  const done = c.accent;
  // A neutral that reads against the card in light and dark themes (surface3 vanished in dark).
  const missed = mixColor(c.surface, c.textMuted, 0.4);
  const label = weeks.map((b) => `${unit} ${b.label}: ${b.planned ? `${b.done} of ${b.planned} done` : 'nothing planned'}`).join('; ');
  return (
    <Stack gap={8}>
      <View
        style={{ height }}
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => setHover(Math.max(0, Math.min(weeks.length - 1, Math.floor(e.nativeEvent.locationX / (slot || 1)))))}
        onResponderMove={(e) => setHover(Math.max(0, Math.min(weeks.length - 1, Math.floor(e.nativeEvent.locationX / (slot || 1)))))}
        onResponderRelease={() => setHover(null)}
        accessibilityRole="image"
        accessibilityLabel={`Planned workouts done and missed. ${label}.`}
      >
        {w > 0 && (
          <Svg width={w} height={height}>
            <Line x1={0} x2={w} y1={base} y2={base} stroke={c.chartGrid} strokeWidth={1} />
            {weeks.map((b, i) => {
              const x = i * slot + (slot - bw) / 2;
              const yDone = sy(b.done);
              const yPlanned = sy(b.planned);
              const miss = b.planned - b.done;
              // Missed sits on top of done, separated by a 2 px gap.
              const missBase = b.done > 0 ? yDone - 2 : base;
              return (
                <G key={b.key} opacity={i === hi ? 1 : 0.75}>
                  {miss > 0 && <Path d={topRounded(x, yPlanned, bw, missBase)} fill={missed} />}
                  {b.done > 0 && (miss > 0 ? <Rect x={x} y={yDone} width={bw} height={base - yDone} fill={done} /> : <Path d={topRounded(x, yDone, bw, base)} fill={done} />)}
                  {i === hi && b.planned > 0 && (
                    <SvgText fontFamily={chartFont} x={x + bw / 2} y={Math.max(11, yPlanned - 4)} fontSize={10} fontWeight="600" fill={c.text} textAnchor="middle">
                      {`${b.done}/${b.planned}`}
                    </SvgText>
                  )}
                  {(i % every === 0 || i === hi) && (
                    <SvgText fontFamily={chartFont} y={height - 4} fontSize={10} fill={i === hi ? c.text : c.textFaint} {...edgeLabel(x + bw / 2, compactWeekLabel(labels, i, every), w)}>
                      {compactWeekLabel(labels, i, every)}
                    </SvgText>
                  )}
                </G>
              );
            })}
          </Svg>
        )}
      </View>
      <Legend
        items={[
          { label: 'Done', color: done },
          { label: 'Missed', color: missed },
        ]}
      />
    </Stack>
  );
}
