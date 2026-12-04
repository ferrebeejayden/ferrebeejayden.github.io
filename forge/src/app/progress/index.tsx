import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { addDays, dayKey, diffDays, formatDay, formatMinutes, MONTHS_SHORT, startOfDayMs, today } from '@/core/dates';
import { trendWeight } from '@/core/nutrition/adaptive';
import type { TrendStatus } from '@/core/training/stats';
import { MUSCLE_LABELS, MUSCLES, type MuscleId } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import { effectiveSets, exerciseSeries, filterOptions, SECONDARY_SET_WEIGHT } from '@/db/repos/analytics';
import { weighIns } from '@/db/repos/body';
import { useCoachSummary } from '@/features/coach/useCoach';
import { DateRangeSheet, FilterBar } from '@/features/analytics/FilterBar';
import { activeFilterCount, clearDimensions, dayLabel, DEFAULT_FILTERS, loadFilters, PERIOD_OPTIONS, saveFilters, toAnalytics, type PeriodKey, type ProgressFilters } from '@/features/analytics/filters';
import { MuscleSetBars } from '@/features/analytics/MuscleSetBars';
import { loadProgress } from '@/features/analytics/progressData';
import { useMuscleColors } from '@/features/exercises/useMuscleColors';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { BarChart, Legend, LineChart } from '@/ui/charts';
import { Segmented } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Badge, Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { inlineTarget, space, type as typography } from '@/ui/tokens';

type StrengthMetric = 'e1rm' | 'top' | 'volume';
type TrendMetric = 'hardSets' | 'volume' | 'workouts';
type MuscleWindow = 'week' | 'avg';

const MAJOR: MuscleId[] = ['chest', 'lats', 'upper_back', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'abs'];
/** Rough weekly hard-set guide per muscle (shown as a band, never a requirement). */
const GUIDE: [number, number] = [10, 20];

const STATUS: Record<TrendStatus, { label: string; tone: 'success' | 'warning' | 'danger' | 'muted' }> = {
  progressing: { label: 'Progressing', tone: 'success' },
  plateau: { label: 'Plateau', tone: 'warning' },
  regressing: { label: 'Down', tone: 'danger' },
  insufficient: { label: 'Not enough data', tone: 'muted' },
};

const FILTER_TABLES = ['workout_sessions', 'gyms', 'programs', 'workout_templates', 'exercise_logs'];
const DATA_TABLES = ['sets', 'workout_sessions', 'exercise_logs', 'body_measurements', 'equipment'];

export default function Progress() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const { width } = useWindowDimensions();
  const muscleColors = useMuscleColors();
  const [filters, setFiltersState] = useState<ProgressFilters>(() => {
    try {
      return loadFilters();
    } catch {
      return DEFAULT_FILTERS;
    }
  });
  const setFilters = (f: ProgressFilters) => {
    setFiltersState(f);
    saveFilters(f);
  };
  const [dates, setDates] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [metric, setMetric] = useState<StrengthMetric>('e1rm');
  const [trendMetric, setTrendMetric] = useState<TrendMetric>('hardSets');
  const [muscleWindow, setMuscleWindow] = useState<MuscleWindow>('avg');
  const [picked, setPicked] = useState<string | null>(null);
  const t = today();

  const options = useLive(() => filterOptions(), [], FILTER_TABLES);
  const data = useLive(() => loadProgress(filters, t, prefs.week_start), [filters, t, prefs.week_start], DATA_TABLES);
  const coach = useCoachSummary();
  const range = data.range;
  const af = toAnalytics(filters, range);

  const exerciseId = (picked && data.exercises.some((e) => e.exerciseId === picked) ? picked : null) ?? data.exercises[0]?.exerciseId ?? null;
  const chosen = data.exercises.find((e) => e.exerciseId === exerciseId) ?? null;
  const points = useLive(
    () => (exerciseId ? exerciseSeries(exerciseId, { ...af, family: null, equipment: null, exerciseId: null }) : []),
    [exerciseId, af.from, af.to, af.gymId, af.programId],
    ['sets', 'exercise_logs', 'workout_sessions'],
  );
  const weights = useLive(() => weighIns(addDays(range.from, -30), range.to), [range.from, range.to], ['body_measurements']);
  const trend = useMemo(() => trendWeight(weights).filter((p) => p.date >= range.from), [weights, range.from]);

  const delta = (a: number, b: number | undefined) => (b != null && b > 0 ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}% vs prior` : undefined);
  const compact = (v: number) => (v >= 10000 ? `${trimNumber(v / 1000, 1)}K` : Math.round(v).toLocaleString());
  const showVol = (kg: number) => compact(fromKg(kg, u));

  const muscles = muscleWindow === 'week' ? data.muscles7 : data.musclesAvg;
  const muscleRows = (showAll ? [...MUSCLES] : MAJOR).map((m) => ({ label: MUSCLE_LABELS[m], direct: muscles.get(m)?.direct ?? 0, secondary: muscles.get(m)?.secondary ?? 0 }));
  const intensities = Object.fromEntries(MUSCLES.map((m) => [m, Math.min(1, effectiveSets(muscles.get(m)) / GUIDE[1])])) as Partial<Record<MuscleId, number>>;
  const exerciseFilter = !!(filters.equipment || filters.family || filters.exerciseId);
  const neglected = exerciseFilter
    ? []
    : MUSCLES.filter((m) => m !== 'neck')
        .map((m) => ({ m, days: data.lastTrained.has(m) ? diffDays(dayKey(data.lastTrained.get(m)!), range.to) : null }))
        .filter((x) => x.days == null || x.days >= 10)
        .sort((a, b) => (b.days ?? 9999) - (a.days ?? 9999))
        .slice(0, 5);

  const assisted = points.some((p) => p.loadType === 'assisted');
  const strengthSeries = points.map((p) => ({
    x: p.at,
    y: metric === 'e1rm' ? (p.bestE1rm > 0 ? fromKg(p.bestE1rm, u) : null) : metric === 'top' ? (p.topWeightKg == null ? null : fromKg(p.topWeightKg, u)) : fromKg(p.volumeKg, u),
  }));
  const lowConf = points.filter((p) => p.bestE1rm > 0 && p.e1rmLowConfidence).length;
  const gymsInChart = new Set(points.map((p) => p.gymId ?? '')).size;
  const machinesInChart = new Set(points.map((p) => p.equipmentId).filter(Boolean)).size;
  const fmtMonth = (x: number) => {
    const d = new Date(x);
    return range.days <= 120 ? `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}` : range.days <= 400 ? MONTHS_SHORT[d.getMonth()] : `${MONTHS_SHORT[d.getMonth()]} ’${String(d.getFullYear()).slice(2)}`;
  };

  const bars = data.bars.map((b, i) => ({
    label: data.bars.length > 10 && i % Math.ceil(data.bars.length / 8) !== 0 ? '' : b.label,
    value: trendMetric === 'hardSets' ? b.hardSets : trendMetric === 'workouts' ? b.workouts : fromKg(b.volumeKg, u),
  }));
  const bucketText = data.bucket === 'week' ? 'per week' : data.bucket === 'month' ? 'per week, averaged by month' : 'per week, averaged by quarter';

  const nFilters = activeFilterCount(filters);
  const anyHistory = options.families.length > 0 || weights.length > 0;
  // No workout ever logged: periods and filters have nothing to act on, so they stay hidden.
  const noWorkouts = options.families.length === 0 && data.cur.workouts === 0;
  const noMatch = data.cur.workouts === 0 && (data.prev?.workouts ?? 0) === 0;

  const pickPeriod = (p: PeriodKey) => (p === 'custom' ? setDates(true) : setFilters({ ...filters, period: p }));

  const bodyWeight = (
    <Section title="Body weight" action="Details" onAction={() => router.push('/body')} hint={nFilters ? 'Not affected by gym or exercise filters.' : undefined}>
      <Card>
        {trend.length >= 2 ? (
          <Stack gap={space.sm}>
            <LineChart
              series={[
                { points: trend.map((p) => ({ x: startOfDayMs(p.date), y: p.raw == null ? null : fromKg(p.raw, u) })), color: c.textFaint, dotsOnly: true, name: 'Scale' },
                { points: trend.map((p) => ({ x: startOfDayMs(p.date), y: fromKg(p.trend, u) })), color: c.accent, name: 'Trend' },
              ]}
              height={170}
              formatX={fmtMonth}
              formatTooltip={(p, s) => `${s.name}: ${trimNumber(p.y ?? 0, 1)} ${u}`}
            />
            <Legend
              items={[
                { label: 'Scale weight', color: c.textFaint },
                { label: 'Trend (smoothed)', color: c.accent },
              ]}
            />
          </Stack>
        ) : (
          <Text variant="small" tone="muted">
            Log your weight on a few mornings to see a smoothed trend.
          </Text>
        )}
      </Card>
    </Section>
  );

  return (
    <Screen back title="Progress">
      {!noWorkouts && (
        <>
          <Segmented options={PERIOD_OPTIONS} value={filters.period} onChange={pickPeriod} />
          <FilterBar filters={filters} options={options} onChange={setFilters} />
          <Row justify="space-between">
            <Text variant="caption" tone="muted" style={{ flex: 1 }}>
              {range.label}
              {nFilters ? ` · ${nFilters} filter${nFilters > 1 ? 's' : ''}` : ''}
            </Text>
            {filters.period === 'custom' && (
              <Text variant="caption" tone="accent" onPress={() => setDates(true)} accessibilityRole="button" style={inlineTarget(typography.caption.lineHeight)}>
                Edit dates
              </Text>
            )}
          </Row>
        </>
      )}
      <DateRangeSheet
        visible={dates}
        onClose={() => setDates(false)}
        initial={{ from: filters.from ?? range.from, to: filters.to ?? range.to }}
        firstDay={data.firstDay}
        onApply={(from, to) => {
          setDates(false);
          setFilters({ ...filters, period: 'custom', from, to });
        }}
      />

      {!anyHistory && data.cur.workouts === 0 ? (
        <EmptyState
          icon="stats-chart-outline"
          title="Your progress shows up here"
          message="Finish a workout or log your weight and charts will start to fill in."
          action="Start a workout"
          onAction={() => router.push('/training')}
        />
      ) : options.families.length === 0 && data.cur.workouts === 0 ? (
        // Weigh-ins but no workouts yet: no empty charts and rows of zeros, just the next step.
        <>
          <EmptyState
            icon="barbell-outline"
            title="No workouts yet"
            message="Finish your first workout and your volume, hard sets and strength trends show up here."
            action="Start a workout"
            onAction={() => router.push('/training')}
          />
          {bodyWeight}
        </>
      ) : noMatch && (nFilters > 0 || filters.period !== DEFAULT_FILTERS.period) ? (
        <EmptyState
          icon="funnel-outline"
          title={nFilters ? 'No workouts match these filters' : 'No workouts in this date range'}
          message={nFilters ? 'Try a longer period or remove a filter. Filters combine, so every one must match.' : 'Pick a longer period to see your history.'}
          action={nFilters ? 'Clear filters' : 'Show all time'}
          onAction={() => setFilters(nFilters ? clearDimensions(filters) : { ...filters, period: 'all' })}
        />
      ) : (
        <>
          {coach && coach.count > 0 && (
            <Card onPress={() => router.push('/progress/coach')} accessibilityLabel="Open coach">
              <Row gap={space.sm}>
                <Icon name="bulb-outline" size={20} color={c.accent} />
                <Stack gap={2} style={{ flex: 1 }}>
                  <Text variant="smallStrong">{coach.headline}</Text>
                  <Text variant="caption" tone="muted">
                    {coach.count} suggestion{coach.count > 1 ? 's' : ''} from your logs · offline, rule-based
                  </Text>
                </Stack>
                <Icon name="chevron-forward" size={18} color={c.textMuted} />
              </Row>
            </Card>
          )}
          <Row gap={space.sm}>
            <StatTile style={{ flex: 1 }} label="Workouts" value={String(data.cur.workouts)} sub={delta(data.cur.workouts, data.prev?.workouts)} />
            <StatTile style={{ flex: 1 }} label="Time" value={formatMinutes(data.cur.seconds / 60)} sub={data.cur.workouts ? `avg ${formatMinutes(data.cur.seconds / data.cur.workouts / 60)}` : undefined} />
          </Row>
          <Row gap={space.sm}>
            <StatTile style={{ flex: 1 }} label={`Volume (${u})`} value={showVol(data.cur.volumeKg)} sub={delta(data.cur.volumeKg, data.prev?.volumeKg)} />
            <StatTile style={{ flex: 1 }} label="Hard sets (est.)" value={trimNumber(data.cur.hardSets, 1)} sub={delta(data.cur.hardSets, data.prev?.hardSets)} />
          </Row>
          {data.cur.bodyweightMissingSets > 0 && (
            <Text variant="caption" tone="warning">
              {trimNumber(data.cur.bodyweightMissingSets, 1)} bodyweight set{data.cur.bodyweightMissingSets === 1 ? '' : 's'} not in volume — no body weight on record for those days. Log your weight to include them.
            </Text>
          )}

          <Section title="Weekly trend (est.)" hint={`Working sets only. Hard sets = within 4 reps of failure (or no RIR/RPE logged), so they are an estimate. Showing ${bucketText}.`}>
            <Card>
              <Stack gap={space.sm}>
                <Segmented
                  size="sm"
                  options={[
                    { value: 'hardSets', label: 'Hard sets' },
                    { value: 'volume', label: `Volume (${u})` },
                    { value: 'workouts', label: 'Workouts' },
                  ]}
                  value={trendMetric}
                  onChange={setTrendMetric}
                />
                <BarChart bars={bars} height={150} formatValue={(v) => (trendMetric === 'volume' ? compact(v) : trimNumber(v, 1))} />
                <Text variant="caption" tone="faint">
                  {dayLabel(range.from, t)} → {dayLabel(range.to, t)}
                </Text>
              </Stack>
            </Card>
          </Section>

          <Section
            title="Sets per muscle (est.)"
            action={showAll ? 'Major only' : 'All muscles'}
            onAction={() => setShowAll(!showAll)}
            hint={`Direct = the muscle is a primary mover; secondary = it assists (bar shows it at ×${SECONDARY_SET_WEIGHT}). The band marks ${GUIDE[0]}–${GUIDE[1]} hard sets a week, a rough general guide — not a requirement.`}
          >
            <Card>
              <Stack gap={space.md}>
                <Segmented
                  size="sm"
                  options={[
                    { value: 'avg', label: data.bucket === 'week' && range.days <= 7 ? 'This range' : 'Avg per week' },
                    { value: 'week', label: 'Last 7 days' },
                  ]}
                  value={muscleWindow}
                  onChange={setMuscleWindow}
                />
                <MuscleSetBars rows={muscleRows} band={GUIDE} />
                <Legend
                  items={[
                    { label: 'Direct sets', color: c.accent },
                    { label: `Secondary (×${SECONDARY_SET_WEIGHT})`, color: `${c.accent}66` },
                  ]}
                />
              </Stack>
            </Card>
          </Section>

          <Section title="Heat map (est.)">
            <Card style={{ alignItems: 'center' }}>
              <MuscleMap
                intensities={intensities}
                width={Math.min(320, width - 64)}
                colors={muscleColors}
                onPressMuscle={(m) => router.push({ pathname: '/exercises', params: { muscle: m } })}
                accessibilityLabel={`Estimated weekly sets per muscle (${muscleWindow === 'week' ? 'last 7 days' : 'average per week'}); brighter means more sets`}
              />
              <Text variant="caption" tone="faint" center>
                Brighter = more effective sets ({muscleWindow === 'week' ? 'last 7 days' : 'avg per week'}; full colour at {GUIDE[1]}). Estimated from exercise muscle maps. Tap a muscle to browse exercises.
              </Text>
            </Card>
            {neglected.length > 0 && (
              <>
                <Text variant="caption" tone="faint">
                  Longest since a direct set (muscle as a primary mover{filters.gymId || filters.programId ? ', with these filters' : ''}):
                </Text>
                <Group>
                  {neglected.map((n) => (
                    <ListRow key={n.m} dense title={MUSCLE_LABELS[n.m]} value={n.days == null ? 'No direct sets yet' : `${n.days} days ago`} />
                  ))}
                </Group>
              </>
            )}
          </Section>

          <Section title="Strength progression">
            {data.exercises.length ? (
              <Card>
                <Stack gap={space.md}>
                  <Row gap={space.xs} wrap>
                    {data.exercises.slice(0, 8).map((e) => (
                      <Chip key={e.exerciseId} label={e.name} selected={e.exerciseId === exerciseId} onPress={() => setPicked(e.exerciseId)} />
                    ))}
                  </Row>
                  <Segmented
                    size="sm"
                    options={[
                      { value: 'e1rm', label: 'Est. 1RM' },
                      { value: 'top', label: assisted ? 'Assistance' : 'Top set' },
                      { value: 'volume', label: 'Volume' },
                    ]}
                    value={metric}
                    onChange={setMetric}
                  />
                  <LineChart
                    series={[{ points: strengthSeries, color: c.accent, name: metric }]}
                    height={170}
                    formatX={fmtMonth}
                    formatTooltip={(p) => `${metric === 'e1rm' ? 'est. ' : ''}${trimNumber(p.y ?? 0, 1)} ${u} · ${dayLabel(dayKey(p.x), t)}`}
                    emptyText="Log this exercise at least twice in this range to see a trend"
                  />
                  {metric === 'e1rm' && (
                    <Text variant="caption" tone="faint">
                      Est. 1RM = estimated from your sets (Epley, adjusted for reps in reserve; per side for one-sided sets). Not a tested max. Sets above 15 reps to failure give no estimate
                      {lowConf ? `; ${lowConf} point${lowConf > 1 ? 's' : ''} came from 11–15 rep sets (low confidence)` : ''}.
                    </Text>
                  )}
                  {metric === 'top' && assisted && (
                    <Text variant="caption" tone="faint">
                      Assistance as entered — lower means you lifted more of your bodyweight.
                    </Text>
                  )}
                  {(gymsInChart > 1 || machinesInChart > 1) && chosen && (chosen.equipment === 'machine_selectorized' || chosen.equipment === 'cable' || machinesInChart > 1) && (
                    <Text variant="caption" tone="warning">
                      Includes {machinesInChart > 1 ? 'different machines' : 'more than one gym'} — machine weights may not compare. Filter by gym for like-for-like.
                    </Text>
                  )}
                  {exerciseId && <ListRow dense title="Open exercise" onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: exerciseId } })} />}
                </Stack>
              </Card>
            ) : (
              <Text variant="small" tone="muted">
                {nFilters ? 'No weighted exercises match these filters in this range.' : 'Log the same exercise a few times to see a trend.'}
              </Text>
            )}
          </Section>

          {data.plateaus.length > 0 && (
            <Section title="Progress check" hint="Best est. 1RM in your last 3 sessions vs the sessions before (last 4 months of the range).">
              <Group>
                {data.plateaus.map((p) => (
                  <ListRow
                    key={p.exerciseId}
                    title={p.name}
                    subtitle={
                      p.status === 'plateau'
                        ? 'Options: add a rep before adding weight, adjust the rep range, take a deload, or try a variation.'
                        : p.changePct != null
                          ? `${p.changePct >= 0 ? '+' : ''}${trimNumber(p.changePct, 1)}% est. 1RM`
                          : `${p.sessions} session${p.sessions === 1 ? '' : 's'} logged — needs 5 over 3+ weeks`
                    }
                    right={<Badge label={STATUS[p.status].label} tone={STATUS[p.status].tone} />}
                    onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: p.exerciseId } })}
                  />
                ))}
              </Group>
            </Section>
          )}

          {bodyWeight}
        </>
      )}

      <Group>
        <ListRow icon="bulb-outline" title="Coach" subtitle="Rule-based suggestions from your own logs" onPress={() => router.push('/progress/coach')} />
        <ListRow icon="trophy-outline" title="Personal records" subtitle={nFilters ? 'Uses these filters' : undefined} onPress={() => router.push('/progress/records')} />
        <ListRow icon="document-text-outline" title="Weekly & monthly reports" onPress={() => router.push('/progress/report')} />
        <ListRow icon="time-outline" title="Workout history" onPress={() => router.push('/history')} />
      </Group>
    </Screen>
  );
}
