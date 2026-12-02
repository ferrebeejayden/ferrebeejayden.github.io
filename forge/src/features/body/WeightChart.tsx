import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { addDays, dayKey, parseDay, type DayKey } from '@/core/dates';
import { rollingAverage } from '@/core/health/weight';
import { trendWeight, type WeighIn } from '@/core/nutrition/adaptive';
import { fromKg, trimNumber, type WeightUnit } from '@/core/units';
import { shortDate } from '@/features/health/format';
import { Legend, LineChart, type LineSeries } from '@/ui/charts';
import { Segmented } from '@/ui/inputs';
import { Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export type WeightRange = 30 | 90 | 365 | 0;
export type WeightLine = 'trend' | 'avg7';

const RANGES: { value: WeightRange; label: string }[] = [
  { value: 30, label: '30D' },
  { value: 90, label: '90D' },
  { value: 365, label: '1Y' },
  { value: 0, label: 'All' },
];

const ms = (d: DayKey) => parseDay(d).getTime();

/** Raw weigh-ins as dots plus a smoothed line (EWMA trend or 7-day average). */
export function WeightChart({ weighIns, unit, today, height = 180, initialRange = 90 }: { weighIns: WeighIn[]; unit: WeightUnit; today: DayKey; height?: number; initialRange?: WeightRange }) {
  const { c } = useTheme();
  const [range, setRange] = useState<WeightRange>(initialRange);
  const [line, setLine] = useState<WeightLine>('trend');

  const series = useMemo<LineSeries[]>(() => {
    const from = range ? addDays(today, -(range - 1)) : '0000-00-00';
    const conv = (kg: number) => Number(fromKg(kg, unit).toFixed(2));
    const inRange = weighIns.filter((w) => w.date >= from && w.date <= today);
    // Smooth over all history so the start of the window isn't distorted.
    const smooth =
      line === 'trend'
        ? trendWeight(weighIns, 0.1, today)
            .filter((p) => p.date >= from)
            .map((p) => ({ x: ms(p.date), y: conv(p.trend), label: shortDate(p.date) }))
        : rollingAverage(weighIns)
            .filter((p) => p.date >= from && p.date <= today)
            .map((p) => ({ x: ms(p.date), y: conv(p.avg), label: shortDate(p.date) }));
    return [
      { name: line === 'trend' ? 'Trend line (estimate)' : '7-day average line', points: smooth, color: c.accent },
      { name: 'Daily weigh-ins (dots)', points: inRange.map((w) => ({ x: ms(w.date), y: conv(w.kg), label: shortDate(w.date) })), color: c.textMuted, dotsOnly: true },
    ];
  }, [weighIns, unit, today, range, line, c.accent, c.textMuted]);

  const count = series[1].points.length;
  return (
    <View style={{ gap: space.md }}>
      <Segmented options={RANGES} value={range} onChange={setRange} />
      <LineChart
        series={series}
        height={height}
        formatY={(v) => trimNumber(v, 1)}
        formatX={(x) => shortDate(dayKey(x))}
        formatTooltip={(p) => `${p.label ?? ''} · ${trimNumber(p.y ?? 0, 1)} ${unit}`}
        emptyText="Log at least two weigh-ins to see a chart"
      />
      <Legend items={series.map((s) => ({ label: s.name ?? '', color: s.color! }))} />
      <Segmented
        options={[
          { value: 'trend', label: 'Trend' },
          { value: 'avg7', label: '7-day avg' },
        ]}
        value={line}
        onChange={setLine}
      />
      <Text variant="caption" tone="faint">
        {count} weigh-in{count === 1 ? '' : 's'} in range.{' '}
        {line === 'trend' ? 'The trend smooths out day-to-day water and food swings; it is an estimate, not a reading.' : 'Average of the weigh-ins in the 7 days up to each point.'}
      </Text>
    </View>
  );
}
