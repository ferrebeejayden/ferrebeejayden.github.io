/**
 * The exercise screen's Charts tab: one exercise over a date range (4 weeks to all time, or
 * dates) as est. 1RM, top set, volume or reps, one line per machine, with the session under
 * the finger and a way to open it (StrengthChart). Estimates always say "est.".
 */
import { useState } from 'react';

import { today, type DayKey } from '@/core/dates';
import type { EquipmentType } from '@/core/types';
import type { WeightUnit } from '@/core/units';
import { firstSessionDay } from '@/db/repos/analytics';
import { useLive } from '@/hooks/useLive';
import { Segmented } from '@/ui/inputs';
import { Card, Row, Text } from '@/ui/primitives';
import { inlineTarget, type as typography } from '@/ui/tokens';

import { DateRangeSheet } from './FilterBar';
import { DEFAULT_FILTERS, PERIOD_OPTIONS, resolveRange, type PeriodKey } from './filters';
import { StrengthChart } from './StrengthChart';

const TABLES = ['sets', 'exercise_logs', 'workout_sessions'];

export function ExerciseCharts({ exerciseId, equipment, unilateral, unit }: { exerciseId: string; equipment: EquipmentType; unilateral?: boolean; unit: WeightUnit }) {
  const t = today();
  const [period, setPeriod] = useState<PeriodKey>('all');
  const [custom, setCustom] = useState<{ from: DayKey; to: DayKey } | null>(null);
  const [dates, setDates] = useState(false);

  const firstDay = useLive(() => firstSessionDay({ exerciseId }), [exerciseId], TABLES);
  const range = resolveRange({ ...DEFAULT_FILTERS, period, from: custom?.from ?? null, to: custom?.to ?? null }, t, firstDay);

  return (
    <>
      <Segmented options={PERIOD_OPTIONS} value={period} onChange={(p) => (p === 'custom' ? setDates(true) : setPeriod(p))} accessibilityLabel="Date range" />
      <Row justify="space-between">
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          {range.label}
        </Text>
        {period === 'custom' && (
          <Text variant="caption" tone="accent" onPress={() => setDates(true)} accessibilityRole="button" style={inlineTarget(typography.caption.lineHeight)}>
            Edit dates
          </Text>
        )}
      </Row>
      <DateRangeSheet
        visible={dates}
        onClose={() => setDates(false)}
        initial={{ from: custom?.from ?? range.from, to: custom?.to ?? range.to }}
        firstDay={firstDay}
        onApply={(from, to) => {
          setDates(false);
          setCustom({ from, to });
          setPeriod('custom');
        }}
      />
      <Card>
        <StrengthChart exerciseId={exerciseId} equipment={equipment} unilateral={unilateral} unit={unit} range={range} today={t} height={220} />
      </Card>
    </>
  );
}
