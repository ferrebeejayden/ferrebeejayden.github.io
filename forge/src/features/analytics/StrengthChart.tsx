/**
 * One exercise's strength over time: est. 1RM, top set, volume or reps per session, one line per
 * machine (strengthSeries.ts), for the exercise's Charts tab and Progress.
 *
 * Reads top-down: the headline (latest, the change since the first session in range, the best),
 * the chart, then the session under the finger (or the latest): date, workout, the set, the
 * estimate, where it was done, and a way to open the workout. Machines get a legend that also
 * picks which lines show. Too little data never draws a line: 1 or 2 sessions show as dots with
 * what is still needed, none says so.
 */
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { formatDay, MONTHS_SHORT, type DayKey } from '@/core/dates';
import { loadUnitLabel } from '@/core/training/load';
import type { EquipmentType, LoadType } from '@/core/types';
import { fromKg, trimNumber, type WeightUnit } from '@/core/units';
import { exerciseSeries, type AnalyticsFilters, type ExercisePoint } from '@/db/repos/analytics';
import { exercisePlaces, sessionLabel } from '@/db/repos/exerciseLog';
import { e1rmShown, setText } from '@/features/training/strength';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { TrendChart, type TrendSelection } from '@/ui/charts';
import { Segmented } from '@/ui/inputs';
import { Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { comparableSeries, loadTypeChoice, loadTypeNote } from './exerciseChart';
import { chartState, currentSeries, fewText, MIN_TREND_POINTS, placeIndex, seriesChange, splitSeries, type StrengthSeries } from './strengthSeries';

export type StrengthMetric = 'e1rm' | 'top' | 'volume' | 'reps';

const TABLES = ['sets', 'exercise_logs', 'workout_sessions'];
const PLACE_TABLES = ['exercise_logs', 'workout_sessions', 'equipment', 'gyms'];

/** Series colours for exercises done on more than one machine: the app's validated categorical order. */
const SLOT_KEYS = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'] as const;

const METRIC_LABEL: Record<StrengthMetric, string> = { e1rm: 'Est. 1RM', top: 'Top set', volume: 'Volume', reps: 'Reps' };

export function StrengthChart({
  exerciseId,
  equipment,
  unilateral = false,
  unit,
  range,
  filters,
  today,
  height = 200,
}: {
  exerciseId: string;
  equipment: EquipmentType | null;
  unilateral?: boolean;
  unit: WeightUnit;
  range: { from: DayKey; to: DayKey; days: number };
  /** Extra analytics filters (Progress: gym, plan). */
  filters?: Pick<AnalyticsFilters, 'gymId' | 'programId'>;
  today: DayKey;
  height?: number;
}) {
  const { c } = useTheme();
  const [metricPick, setMetric] = useState<StrengthMetric>('e1rm');
  const [pickedLoad, setPickedLoad] = useState<LoadType | null>(null);
  const [only, setOnly] = useState<string | null>(null);
  const [selected, setSelected] = useState<TrendSelection | null>(null);
  const gymId = filters?.gymId ?? null;
  const programId = filters?.programId ?? null;

  const all = useLive(() => exerciseSeries(exerciseId, { from: range.from, to: range.to, gymId, programId }), [exerciseId, range.from, range.to, gymId, programId], TABLES);
  const places = useLive(() => exercisePlaces(exerciseId), [exerciseId], PLACE_TABLES);
  const index = useMemo(() => placeIndex(places, equipment), [places, equipment]);
  const comparable = comparableSeries(all, { equipment, loadType: pickedLoad });
  const loadType = comparable.loadType ?? 'total';
  // An estimate only where it compares (not one-arm dumbbell work, not bodyweight): else top set.
  const canE1rm = comparable.points.some((p) => e1rmShown(p.bestE1rm, loadType, unilateral) != null);
  const metric: StrengthMetric = metricPick === 'e1rm' && !canE1rm ? 'top' : metricPick;
  const assisted = loadType === 'assisted';
  const bodyweight = loadType === 'none';

  const value = (p: ExercisePoint): number | null => {
    if (metric === 'e1rm') {
      const e = e1rmShown(p.bestE1rm, loadType, unilateral);
      return e ? fromKg(e.kg, unit) : null;
    }
    if (metric === 'top') return bodyweight ? p.topReps : p.topWeightKg == null ? null : fromKg(p.topWeightKg, unit);
    if (metric === 'volume') return p.volumeKg > 0 ? fromKg(p.volumeKg, unit) : null;
    return p.reps || null;
  };
  const series = useMemo(() => {
    const valued = comparable.points.filter((p) => value(p) != null);
    return splitSeries(valued, { equipment, places: index });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comparable.points, equipment, index, metric, unit, loadType, unilateral]);
  const multi = index.size > 1 || series.length > 1;
  const colorOf = (s: StrengthSeries<ExercisePoint>) => (multi ? c.muscle[SLOT_KEYS[s.slot % SLOT_KEYS.length]] : c.accent);
  const shown = only && series.some((s) => s.key === only) ? series.filter((s) => s.key === only) : series;
  const state = chartState(shown);
  const current = currentSeries(shown);

  // The latest session of the current line is the default readout; a tap moves it.
  const fallback: TrendSelection | null = current ? { series: current.key, id: current.points[current.points.length - 1].sessionId } : null;
  const live = selected && shown.some((s) => s.key === selected.series && s.points.some((p) => p.sessionId === selected.id)) ? selected : fallback;
  useEffect(() => setSelected(null), [exerciseId, metric, loadType, range.from, range.to, only]);
  const selSeries = live ? (shown.find((s) => s.key === live.series) ?? null) : null;
  const selIndex = selSeries && live ? selSeries.points.findIndex((p) => p.sessionId === live.id) : -1;
  const selPoint = selSeries && selIndex >= 0 ? selSeries.points[selIndex] : null;
  const label = useLive(() => (selPoint ? sessionLabel(selPoint.sessionId) : null), [selPoint?.sessionId], ['workout_sessions']);

  const unitText = metric === 'reps' || (metric === 'top' && bodyweight) ? 'reps' : metric === 'e1rm' ? e1rmUnit(unit, loadType, unilateral) : metric === 'volume' ? unit : loadUnitLabel(loadType, unit, { unilateral });
  // Estimates and volume to the whole unit (a decimal would be false precision); set weights as
  // entered, to one decimal (102.5 kg).
  const dp = metric === 'top' && unitText !== 'reps' ? 1 : 0;
  const fmtV = (v: number) => (unitText === 'reps' ? `${Math.round(v)} reps` : `${trimNumber(v, dp)} ${unitText}`);
  const fmtX = (x: number) => {
    const d = new Date(x);
    return range.days <= 400 ? `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}` : `${MONTHS_SHORT[d.getMonth()]} ’${String(d.getFullYear()).slice(2)}`;
  };

  // Headline: the current line's latest value, its change over the range (a trend only), its best.
  const curValues = current ? current.points.map((p) => value(p) as number) : [];
  const latest = curValues.length ? curValues[curValues.length - 1] : null;
  const change = seriesChange(curValues);
  const lowerBetter = metric === 'top' && assisted;
  const bestIdx = curValues.length ? curValues.reduce((b, v, i) => ((lowerBetter ? v < curValues[b] : v > curValues[b]) ? i : b), 0) : -1;
  const lowConf = metric === 'e1rm' ? comparable.points.filter((p) => p.bestE1rm > 0 && p.e1rmLowConfidence).length : 0;
  const loadNote = loadTypeNote(comparable);

  const step = (d: -1 | 1) => {
    if (!selSeries) return;
    const i = Math.max(0, Math.min(selSeries.points.length - 1, selIndex + d));
    setSelected({ series: selSeries.key, id: selSeries.points[i].sessionId });
  };

  return (
    <Stack gap={space.md}>
      <Segmented
        size="sm"
        options={[
          ...(canE1rm ? [{ value: 'e1rm' as const, label: 'Est. 1RM' }] : []),
          { value: 'top', label: bodyweight ? 'Best set' : assisted ? 'Assistance' : 'Top set' },
          ...(bodyweight ? [] : [{ value: 'volume' as const, label: 'Volume' }]),
          { value: 'reps', label: 'Reps' },
        ]}
        value={metric}
        onChange={setMetric}
        accessibilityLabel="Measure"
      />
      {comparable.loadTypes.length > 1 && (
        <Row gap={space.xs} wrap accessibilityLabel="Load type">
          <Text variant="small" tone="muted">
            Logged as
          </Text>
          {comparable.loadTypes.map((lt) => (
            <Chip key={lt} label={loadTypeChoice(lt)} selected={lt === comparable.loadType} onPress={() => setPickedLoad(lt)} />
          ))}
        </Row>
      )}

      {state.kind === 'empty' ? (
        <View style={{ paddingVertical: space.xl, alignItems: 'center', gap: space.xs }}>
          <Icon name="analytics-outline" size={28} color={c.textFaint} />
          <Text variant="smallStrong" center>
            No sessions in this range
          </Text>
          <Text variant="caption" tone="muted" center>
            Pick a longer range, or log this exercise to start its chart.
          </Text>
        </View>
      ) : (
        <>
          {latest != null && current && (
            <View accessible accessibilityLabel={`${METRIC_LABEL[metric]}: latest ${fmtV(latest)}${change ? `, ${signed(change.delta, unitText, dp)} since ${formatDay(current.points[0].date)}` : ''}`}>
              <Row gap={space.sm} align="flex-end" wrap>
                <Text variant="metric">{trimNumber(latest, dp)}</Text>
                <Text variant="small" tone="muted" style={{ marginBottom: 4 }}>
                  {unitText === 'reps' ? 'reps' : unitText}
                  {metric === 'e1rm' ? ' · estimate' : ''}
                </Text>
                {change && change.delta !== 0 && (
                  <View style={{ marginBottom: 4 }}>
                    <ChangeText delta={change.delta} good={lowerBetter ? change.delta < 0 : change.delta > 0} text={`${signed(change.delta, unitText, dp)} since ${formatDay(current.points[0].date)}`} />
                  </View>
                )}
              </Row>
              <Text variant="caption" tone="faint">
                {`Latest session, ${formatDay(current.points[current.points.length - 1].date)}`}
                {multi && current.kind !== 'all' ? ` · ${current.label}` : ''}
                {bestIdx >= 0 && bestIdx !== curValues.length - 1
                  ? ` · best ${fmtV(curValues[bestIdx])} on ${formatDay(current.points[bestIdx].date)}`
                  : bestIdx >= 0 && curValues.length > 1
                    ? ' · your best in this range'
                    : ''}
              </Text>
            </View>
          )}
          {multi && series.length > 1 && (
            <Row gap={space.xs} wrap accessibilityLabel="Machines: tap one to show it alone">
              {series.map((s) => (
                <LegendChip
                  key={s.key}
                  color={colorOf(s)}
                  label={s.label}
                  a11y={[s.label, s.sub, `${s.points.length} session${s.points.length === 1 ? '' : 's'}`].filter(Boolean).join(', ')}
                  selected={only === s.key}
                  dim={!!only && only !== s.key}
                  onPress={() => setOnly(only === s.key ? null : s.key)}
                />
              ))}
            </Row>
          )}
          {state.kind === 'ok' ? (
            <TrendChart
              series={shown.map((s) => ({ key: s.key, color: colorOf(s), line: s.trend, points: s.points.map((p) => ({ x: p.at, y: value(p) as number, id: p.sessionId })) }))}
              height={height}
              formatX={fmtX}
              endLabel={shown.length === 1}
              selected={live}
              onSelect={(s) => {
                haptic('selection');
                setSelected(s);
              }}
              accessibilityLabel={`${METRIC_LABEL[metric]} chart, ${shown.map((s) => `${s.label}: ${s.points.length} sessions`).join('; ')}. Tap a point for its session.`}
            />
          ) : (
            <View style={{ borderRadius: radius.lg, backgroundColor: c.surface2, padding: space.md, gap: 4 }}>
              <Text variant="smallStrong">{state.kind === 'few' ? `${state.sessions} session${state.sessions === 1 ? '' : 's'} so far` : ''}</Text>
              <Text variant="caption" tone="muted">
                {state.kind === 'few' ? fewText(state.needed, multi && current && current.kind !== 'all' ? current.label : null) : ''}
              </Text>
            </View>
          )}
          {selPoint && selSeries && (
            <PointCard
              color={colorOf(selSeries)}
              title={`${formatDay(selPoint.date)}${label ? ` · ${label.name}` : ''}`}
              set={setText(selPoint.topWeightKg, selPoint.topReps, loadType, unit, unilateral)}
              e1rm={(() => {
                const e = e1rmShown(selPoint.bestE1rm, loadType, unilateral);
                return e ? `est. 1RM ${Math.round(fromKg(e.kg, unit))} ${unit}${e.qualifier ? ` ${e.qualifier}` : ''}` : null;
              })()}
              extra={metric === 'volume' ? `${Math.round(fromKg(selPoint.volumeKg, unit)).toLocaleString()} ${unit} volume` : metric === 'reps' ? `${selPoint.reps} reps in ${trimNumber(selPoint.sets, 1)} sets` : null}
              place={selSeries.kind === 'all' ? null : [selSeries.label, selSeries.sub].filter(Boolean).join(' · ')}
              canPrev={selIndex > 0}
              canNext={selIndex < selSeries.points.length - 1}
              onPrev={() => step(-1)}
              onNext={() => step(1)}
              onOpen={() => router.push({ pathname: '/history/[id]', params: { id: selPoint.sessionId } })}
              latest={selIndex === selSeries.points.length - 1 && selSeries === current}
              today={today}
              date={selPoint.date}
            />
          )}
          {multi && series.some((s) => !s.trend) && state.kind === 'ok' && (
            <Text variant="caption" tone="muted">
              {series
                .filter((s) => !s.trend)
                .map((s) => `${s.label}: ${s.points.length} session${s.points.length === 1 ? '' : 's'}, shown as ${s.points.length === 1 ? 'a dot' : 'dots'} until it has ${MIN_TREND_POINTS}.`)
                .join(' ')}
            </Text>
          )}
          {multi && series.length > 1 && (
            <Text variant="caption" tone="faint">
              Each machine and gym has its own line: pulleys, levers and sled weights differ, so their numbers don’t compare.
            </Text>
          )}
        </>
      )}
      <Text variant="caption" tone="faint">
        {metric === 'e1rm'
          ? `Best estimated 1-rep max per session, from your reps and reps in reserve: an estimate, not a tested max. Sets over 15 reps give none${lowConf ? `; ${lowConf} session${lowConf > 1 ? 's' : ''} came from 11–15 rep sets, so less certain` : ''}.`
          : metric === 'volume'
            ? 'Working-set volume (load × reps) per session.'
            : metric === 'top'
              ? assisted
                ? 'Least assistance per session, as entered: lower means you lifted more of your body weight.'
                : bodyweight
                  ? 'Most reps in one set per session.'
                  : 'Heaviest working set per session, as entered.'
              : 'Total working reps per session.'}
        {` A line needs ${MIN_TREND_POINTS} sessions.`}
      </Text>
      {loadNote && (
        <Text variant="caption" tone="warning">
          {loadNote}
        </Text>
      )}
    </Stack>
  );
}

/** "kg", "kg each", "kg per side": what an est. 1RM is of. */
function e1rmUnit(unit: WeightUnit, loadType: LoadType, unilateral: boolean): string {
  const q = e1rmShown(1, loadType, unilateral)?.qualifier;
  return q ? `${unit} ${q}` : unit;
}

function signed(v: number, unitText: string, dp = 1): string {
  const n = unitText === 'reps' ? String(Math.round(Math.abs(v))) : trimNumber(Math.abs(v), dp);
  return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${n} ${unitText === 'reps' ? 'reps' : unitText.split(' ')[0]}`;
}

function ChangeText({ delta, good, text }: { delta: number; good: boolean; text: string }) {
  const { c } = useTheme();
  return (
    <Row gap={2}>
      <Icon name={delta > 0 ? 'arrow-up' : 'arrow-down'} size={13} color={good ? c.success : c.textMuted} />
      <Text variant="caption" tone={good ? 'success' : 'muted'} tabular>
        {text}
      </Text>
    </Row>
  );
}

function PointCard({
  color,
  title,
  set,
  e1rm,
  extra,
  place,
  canPrev,
  canNext,
  onPrev,
  onNext,
  onOpen,
  latest,
  today,
  date,
}: {
  color: string;
  title: string;
  set: string | null;
  e1rm: string | null;
  extra: string | null;
  place: string | null;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onOpen: () => void;
  latest: boolean;
  today: DayKey;
  date: DayKey;
}) {
  const { c } = useTheme();
  const when = date === today ? 'Today' : latest ? 'Latest' : null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: radius.lg, backgroundColor: c.surface2, paddingVertical: space.xs }}>
      <IconButton name="chevron-back" size={18} label="Previous session" disabled={!canPrev} onPress={onPrev} color={c.textMuted} />
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${[set, e1rm, extra, place].filter(Boolean).join(', ')}`}
        accessibilityHint="Opens the workout"
        style={({ pressed }) => ({ flex: 1, minWidth: 0, gap: 2, paddingVertical: space.xs, paddingHorizontal: space.xs, borderRadius: radius.md, opacity: pressed ? 0.7 : 1 })}
        {...insetFocus}
      >
        <Row gap={space.xs}>
          {when && (
            <Text variant="overline" tone="accent">
              {when}
            </Text>
          )}
          <Text variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
            {title}
          </Text>
          <Icon name="open-outline" size={14} color={c.textFaint} />
        </Row>
        <Row gap={space.sm} wrap align="flex-end">
          <Text variant="bodyStrong" tabular>
            {set ?? '—'}
          </Text>
          {!!(e1rm || extra) && (
            <Text variant="small" tone="muted" tabular style={{ marginBottom: 1 }}>
              {[e1rm, extra].filter(Boolean).join(' · ')}
            </Text>
          )}
        </Row>
        {place && (
          <Row gap={6}>
            <View style={{ width: 12, height: 3, borderRadius: 2, backgroundColor: color }} />
            <Text variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
              {place}
            </Text>
          </Row>
        )}
      </Pressable>
      <IconButton name="chevron-forward" size={18} label="Next session" disabled={!canNext} onPress={onNext} color={c.textMuted} />
    </View>
  );
}

function LegendChip({ color, label, a11y, selected, dim, onPress }: { color: string; label: string; a11y: string; selected: boolean; dim: boolean; onPress: () => void }) {
  const { c, ui } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      aria-pressed={selected}
      accessibilityLabel={`${a11y}. ${selected ? 'Showing only this one; tap to show all' : 'Show only this one'}`}
      style={{ minHeight: 44, justifyContent: 'center', marginVertical: -4 }}
      {...insetFocus}
    >
      {({ pressed }) => (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            minHeight: 32,
            paddingHorizontal: 12,
            borderRadius: ui.chipRadius,
            borderWidth: 1,
            borderColor: selected ? c.borderStrong : c.border,
            backgroundColor: selected || pressed ? c.surface2 : 'transparent',
            opacity: dim ? 0.5 : 1,
          }}
        >
          <View style={{ width: 14, height: 3, borderRadius: 2, backgroundColor: color }} />
          <Text variant="caption" weight="600" numberOfLines={1}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
