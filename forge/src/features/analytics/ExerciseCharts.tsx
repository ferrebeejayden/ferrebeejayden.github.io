/**
 * The exercise screen's Charts tab: one exercise over a date range (4 weeks to all time, or
 * dates), as est. 1RM, top set, volume or reps. One load type at a time (a change is flagged and
 * the other can be picked), a warning when machines or gyms mix, and estimates always say "est.".
 */
import { useState } from 'react';

import { dayKey, formatDay, MONTHS_SHORT, today, type DayKey } from '@/core/dates';
import type { EquipmentType, LoadType } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import { exerciseSeries, firstSessionDay } from '@/db/repos/analytics';
import { listGyms } from '@/db/repos/gyms';
import { useLive } from '@/hooks/useLive';
import { LineChart } from '@/ui/charts';
import { Segmented } from '@/ui/inputs';
import { StatTile } from '@/ui/layout';
import { Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { inlineTarget, space, type as typography } from '@/ui/tokens';

import { comparableSeries, loadTypeChoice, loadTypeNote, mixedNote } from './exerciseChart';
import { DateRangeSheet } from './FilterBar';
import { DEFAULT_FILTERS, PERIOD_OPTIONS, resolveRange, type PeriodKey } from './filters';

type Metric = 'e1rm' | 'top' | 'volume' | 'reps';
const TABLES = ['sets', 'exercise_logs', 'workout_sessions'];

export function ExerciseCharts({ exerciseId, equipment, unit }: { exerciseId: string; equipment: EquipmentType; unit: 'kg' | 'lb' }) {
  const { c } = useTheme();
  const t = today();
  const [metric, setMetric] = useState<Metric>('e1rm');
  const [period, setPeriod] = useState<PeriodKey>('all');
  const [custom, setCustom] = useState<{ from: DayKey; to: DayKey } | null>(null);
  const [dates, setDates] = useState(false);
  const [pickedLoad, setPickedLoad] = useState<LoadType | null>(null);
  const [gymId, setGymId] = useState<string | null>(null);

  const firstDay = useLive(() => firstSessionDay({ exerciseId }), [exerciseId], TABLES);
  const range = resolveRange({ ...DEFAULT_FILTERS, period, from: custom?.from ?? null, to: custom?.to ?? null }, t, firstDay);
  const all = useLive(() => exerciseSeries(exerciseId, { from: range.from, to: range.to }), [exerciseId, range.from, range.to], TABLES);
  const gyms = useLive(() => listGyms(), [], ['gyms']);

  const inGym = gymId ? all.filter((p) => p.gymId === gymId) : all;
  const s = comparableSeries(inGym, { equipment, loadType: pickedLoad });
  const gymIds = [...new Set(all.map((p) => p.gymId).filter((g): g is string => !!g))];
  const assisted = s.loadType === 'assisted';
  const w = (kg: number) => `${trimNumber(fromKg(kg, unit), 1)} ${unit}`;

  const series = s.points.map((p) => ({
    x: p.at,
    y:
      metric === 'e1rm'
        ? p.bestE1rm > 0
          ? fromKg(p.bestE1rm, unit)
          : null
        : metric === 'top'
          ? p.topWeightKg == null
            ? null
            : fromKg(p.topWeightKg, unit)
          : metric === 'volume'
            ? fromKg(p.volumeKg, unit)
            : p.reps,
  }));
  const byAt = new Map(s.points.map((p) => [p.at, p]));
  const tooltip = (x: number, y: number | null) => {
    const p = byAt.get(x);
    const day = formatDay(dayKey(x));
    const v = trimNumber(y ?? 0, 1);
    if (metric === 'e1rm') return `est. ${v} ${unit} · ${day}`;
    if (metric === 'top') return `${v} ${unit}${p?.topReps ? ` × ${p.topReps}` : ''}${assisted ? ' assistance' : ''} · ${day}`;
    if (metric === 'volume') return `${v} ${unit} · ${day}`;
    return `${v} reps · ${day}`;
  };
  const estimates = s.points.filter((p) => p.bestE1rm > 0);
  const best = estimates.length ? Math.max(...estimates.map((p) => p.bestE1rm)) : null;
  const lowConf = estimates.filter((p) => p.e1rmLowConfidence).length;
  const fmtX = (x: number) => {
    const d = new Date(x);
    return range.days <= 400 ? `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}` : `${MONTHS_SHORT[d.getMonth()]} ’${String(d.getFullYear()).slice(2)}`;
  };
  const loadNote = loadTypeNote(s);
  const mixNote = mixedNote(s.mixed, { canFilterGym: gymIds.length > 1 });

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
      <Segmented
        options={[
          { value: 'e1rm', label: 'Est. 1RM' },
          { value: 'top', label: assisted ? 'Assistance' : 'Top set' },
          { value: 'volume', label: 'Volume' },
          { value: 'reps', label: 'Reps' },
        ]}
        value={metric}
        onChange={setMetric}
        accessibilityLabel="Chart"
      />
      {s.loadTypes.length > 1 && (
        <Row gap={space.xs} wrap accessibilityLabel="Load type">
          <Text variant="small" tone="muted">
            Logged as
          </Text>
          {s.loadTypes.map((lt) => (
            <Chip key={lt} label={loadTypeChoice(lt)} selected={lt === s.loadType} onPress={() => setPickedLoad(lt)} />
          ))}
        </Row>
      )}
      {gymIds.length > 1 && (s.mixed || gymId) && (
        <Row gap={space.xs} wrap accessibilityLabel="Gym">
          <Chip label="All gyms" selected={!gymId} onPress={() => setGymId(null)} />
          {gymIds.map((g) => (
            <Chip key={g} label={gyms.find((x) => x.id === g)?.name ?? 'Removed gym'} selected={gymId === g} onPress={() => setGymId(g)} />
          ))}
        </Row>
      )}
      <Card>
        <Stack gap={space.sm}>
          <LineChart
            series={[{ points: series, color: c.accent, name: metric }]}
            height={200}
            formatX={fmtX}
            formatTooltip={(p) => tooltip(p.x, p.y)}
            emptyText={all.length ? 'Log this exercise twice in this range to see a trend' : 'No sessions of this exercise in this range'}
          />
          <Text variant="caption" tone="faint">
            {metric === 'e1rm'
              ? `Best estimated 1-rep max per session (Epley, adjusted for reps in reserve): an estimate, not a tested max. Sets over 15 reps give none${lowConf ? `; ${lowConf} point${lowConf > 1 ? 's' : ''} came from 11–15 rep sets, so they are less certain` : ''}.`
              : metric === 'volume'
                ? 'Working-set volume (load × reps) per session.'
                : metric === 'top'
                  ? assisted
                    ? 'Least assistance per session, as entered: lower means you lifted more of your body weight.'
                    : 'Heaviest working set per session, as entered.'
                  : 'Total working reps per session.'}
          </Text>
          {loadNote && (
            <Text variant="caption" tone="warning">
              {loadNote}
            </Text>
          )}
          {mixNote && (
            <Text variant="caption" tone="warning">
              {mixNote}
            </Text>
          )}
        </Stack>
      </Card>
      <Row gap={space.sm}>
        <StatTile label="Sessions" value={String(s.points.length)} sub={period === 'all' ? 'all time' : 'in this range'} style={{ flex: 1 }} />
        <StatTile label="Best est. 1RM" value={best == null ? '—' : w(best)} sub={best == null ? undefined : 'estimate, this range'} style={{ flex: 1 }} />
      </Row>
    </>
  );
}
