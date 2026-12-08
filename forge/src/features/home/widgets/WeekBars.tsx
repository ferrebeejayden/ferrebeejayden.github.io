/**
 * Seven small bars (oldest → today) for expanded metric widgets. A day with nothing logged
 * shows an empty track, never an estimate. Bars scale to the goal or the highest day.
 */
import { View } from 'react-native';

import { formatDay, WEEKDAY_LETTER, weekday, type DayKey } from '@/core/dates';
import { Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { barHeights } from '../history';

export function WeekBars({ days, values, goal, color, format, today, label }: { days: DayKey[]; values: (number | null)[]; goal?: number | null; color: string; format: (v: number) => string; today: DayKey; label: string }) {
  const { c } = useTheme();
  const H = 40;
  const heights = barHeights(values, goal ?? null);
  const summary = days.map((d, i) => `${formatDay(d, 'weekday')} ${values[i] == null ? 'nothing logged' : format(values[i]!)}`).join(', ');
  return (
    <Row gap={6} align="flex-end" accessible accessibilityLabel={`${label}, last 7 days: ${summary}`}>
      {days.map((d, i) => (
        <View key={d} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
          <View style={{ width: '100%', maxWidth: 22, height: H, borderRadius: 4, backgroundColor: c.surface3, justifyContent: 'flex-end', overflow: 'hidden' }}>
            {heights[i] > 0 && <View style={{ height: Math.max(3, heights[i] * H), backgroundColor: color, opacity: d === today ? 1 : 0.75 }} />}
          </View>
          <Text variant="caption" tone={d === today ? 'default' : 'faint'} weight={d === today ? '700' : '500'}>
            {WEEKDAY_LETTER[weekday(d)]}
          </Text>
        </View>
      ))}
    </Row>
  );
}
