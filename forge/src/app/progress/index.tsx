import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { addDays, dayKey, formatMinutes, MONTHS_SHORT, startOfDayMs, today } from '@/core/dates';
import { NOT_RECENT_DAYS, sinceDirectText } from '@/core/coach/summary';
import { trendWeight } from '@/core/nutrition/adaptive';
import { anyProgression } from '@/core/progression/prefs';
import type { TrendStatus } from '@/core/training/stats';
import { MUSCLE_LABELS, MUSCLES, type LoadType, type MuscleId } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import { effectiveSets, exerciseSeries, filterOptions, SECONDARY_SET_WEIGHT } from '@/db/repos/analytics';
import { weighIns } from '@/db/repos/body';
import { AdherenceBars } from '@/features/analytics/AdherenceBars';
import { comparableSeries, loadTypeChoice, loadTypeNote, mixedNote } from '@/features/analytics/exerciseChart';
import { DateRangeSheet, FilterBar } from '@/features/analytics/FilterBar';
import { activeFilterCount, clearDimensions, dayLabel, DEFAULT_FILTERS, loadFilters, PERIOD_OPTIONS, saveFilters, toAnalytics, type PeriodKey, type ProgressFilters } from '@/features/analytics/filters';
import { MuscleSetBars } from '@/features/analytics/MuscleSetBars';
import { loadProgress } from '@/features/analytics/progressData';
import { compactVolume, muscleGroupOf, periodTitle, previousLabel, progressHero, type Delta } from '@/features/analytics/summary';
import { useCoachSummary } from '@/features/coach/useCoach';
import { useMuscleColors } from '@/features/exercises/useMuscleColors';
import { useMetricColors } from '@/features/health/dashboard';
import { PanelCard, tileIconColor, TileRow } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { BarChart, Legend, LineChart } from '@/ui/charts';
import { FadeIn, HeroCard, IconTile, MuscleChip } from '@/ui/components';
import { Segmented } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Masonry, Screen, StatTile } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Badge, Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { inlineTarget, MUSCLE_GROUP_KEYS, space, type as typography } from '@/ui/tokens';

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
const DATA_TABLES = ['sets', 'workout_sessions', 'exercise_logs', 'body_measurements', 'equipment', 'scheduled_workouts'];

export default function Progress() {
  const { c } = useTheme();
  const { bp, wide } = useBreakpoint();
  const prefs = usePrefs();
  const profile = useProfile();
  const u = prefs.unit_weight;
  const muscleColors = useMuscleColors();
  const metricColors = useMetricColors();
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
  const [pickedLoad, setPickedLoad] = useState<LoadType | null>(null);
  const [mapWidth, setMapWidth] = useState(0);
  const t = today();

  const options = useLive(() => filterOptions(), [], FILTER_TABLES);
  const breaks = prefs.progression.breaks;
  const breaksKey = JSON.stringify(breaks);
  const data = useLive(
    () => loadProgress(filters, t, prefs.week_start, { breaks, experience: profile.experience }),
    [filters, t, prefs.week_start, breaksKey, profile.experience],
    DATA_TABLES,
  );
  const coach = useCoachSummary();
  const range = data.range;
  const af = toAnalytics(filters, range);

  const exerciseId = (picked && data.exercises.some((e) => e.exerciseId === picked) ? picked : null) ?? data.exercises[0]?.exerciseId ?? null;
  const chosen = data.exercises.find((e) => e.exerciseId === exerciseId) ?? null;
  const allPoints = useLive(
    () => (exerciseId ? exerciseSeries(exerciseId, { ...af, family: null, equipment: null, exerciseId: null }) : []),
    [exerciseId, af.from, af.to, af.gymId, af.programId],
    ['sets', 'exercise_logs', 'workout_sessions'],
  );
  const weights = useLive(() => weighIns(addDays(range.from, -30), range.to), [range.from, range.to], ['body_measurements']);
  const trend = useMemo(() => trendWeight(weights).filter((p) => p.date >= range.from), [weights, range.from]);

  const muscles = muscleWindow === 'week' ? data.muscles7 : data.musclesAvg;
  const muscleRows = (showAll ? [...MUSCLES] : MAJOR).map((m) => {
    const g = muscleGroupOf(m);
    return { label: MUSCLE_LABELS[m], direct: muscles.get(m)?.direct ?? 0, secondary: muscles.get(m)?.secondary ?? 0, color: g ? c.muscle[g] : c.textMuted };
  });
  const intensities = Object.fromEntries(MUSCLES.map((m) => [m, Math.min(1, effectiveSets(muscles.get(m)) / GUIDE[1])])) as Partial<Record<MuscleId, number>>;
  // The coach's under-trained rule (empty with exercise filters: they would skew it).
  const underTrained = data.underTrained;

  // One load type at a time (the latest unless picked), and a warning when machines or gyms mix.
  const comparable = comparableSeries(allPoints, { equipment: chosen?.equipment ?? null, loadType: pickedLoad });
  const points = comparable.points;
  const assisted = comparable.loadType === 'assisted';
  const strengthSeries = points.map((p) => ({
    x: p.at,
    y: metric === 'e1rm' ? (p.bestE1rm > 0 ? fromKg(p.bestE1rm, u) : null) : metric === 'top' ? (p.topWeightKg == null ? null : fromKg(p.topWeightKg, u)) : fromKg(p.volumeKg, u),
  }));
  const lowConf = points.filter((p) => p.bestE1rm > 0 && p.e1rmLowConfidence).length;
  const loadNote = loadTypeNote(comparable);
  const mixNote = mixedNote(comparable.mixed, { canFilterGym: !filters.gymId });
  const fmtMonth = (x: number) => {
    const d = new Date(x);
    return range.days <= 120 ? `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}` : range.days <= 400 ? MONTHS_SHORT[d.getMonth()] : `${MONTHS_SHORT[d.getMonth()]} ’${String(d.getFullYear()).slice(2)}`;
  };

  const bars = data.bars.map((b, i) => ({
    label: data.bars.length > 10 && i % Math.ceil(data.bars.length / 8) !== 0 ? '' : b.label,
    value: trendMetric === 'hardSets' ? b.hardSets : trendMetric === 'workouts' ? b.workouts : fromKg(b.volumeKg, u),
  }));
  const bucketText = data.bucket === 'week' ? 'per week' : data.bucket === 'month' ? 'per week, averaged by month' : 'per week, averaged by quarter';
  // Workout length: bars with no timed workout stay empty (not zero minutes).
  const lengthBars = data.bars.map((b, i) => ({ label: bars[i].label, value: b.minutes ?? 0, color: c.category.strength }));
  const len = data.length;
  const adh = data.adherence;
  const cons = data.consistency;

  const nFilters = activeFilterCount(filters);
  const anyHistory = options.families.length > 0 || weights.length > 0;
  // No workout ever logged: periods and filters have nothing to act on, so they stay hidden.
  const noWorkouts = options.families.length === 0 && data.cur.workouts === 0;
  const noMatch = data.cur.workouts === 0 && (data.prev?.workouts ?? 0) === 0;
  const hero = progressHero(data.cur, data.prev, range.days, u);

  const pickPeriod = (p: PeriodKey) => (p === 'custom' ? setDates(true) : setFilters({ ...filters, period: p }));

  const bodyWeight = (
    <PanelCard
      key="body"
      title="Body weight"
      topic="weight_trend"
      icon="scale-outline"
      iconColor={metricColors.weight}
      action="Details"
      onAction={() => router.push('/body')}
      hint={nFilters ? 'Not affected by gym or exercise filters.' : undefined}
    >
      {trend.length >= 2 ? (
        <Stack gap={space.sm}>
          <LineChart
            series={[
              { points: trend.map((p) => ({ x: startOfDayMs(p.date), y: p.raw == null ? null : fromKg(p.raw, u) })), color: c.textFaint, dotsOnly: true, name: 'Scale' },
              { points: trend.map((p) => ({ x: startOfDayMs(p.date), y: fromKg(p.trend, u) })), color: metricColors.weight, name: 'Trend' },
            ]}
            height={170}
            formatX={fmtMonth}
            formatTooltip={(p, s) => `${s.name}: ${trimNumber(p.y ?? 0, 1)} ${u}`}
          />
          <Legend
            items={[
              { label: 'Scale weight', color: c.textFaint },
              { label: 'Trend (smoothed)', color: metricColors.weight },
            ]}
          />
        </Stack>
      ) : (
        <EmptyState compact icon="scale-outline" title="No weight trend yet" message="Log your weight on a few mornings to see a smoothed trend." action="Open body" onAction={() => router.push('/body')} />
      )}
    </PanelCard>
  );

  const explore = (
    <Group key="explore">
      {anyProgression(prefs.progression) && (
        <TileRow icon="person-circle-outline" color={c.accent} title="Level and attributes" subtitle="Your progression, exercise ranks and XP" onPress={() => router.push('/progress/level')} />
      )}
      <TileRow icon="bulb-outline" color={c.info} title="Coach" subtitle="Suggestions from your own logs" onPress={() => router.push('/progress/coach')} />
      <TileRow icon="trophy-outline" color={c.gold} title="Personal records" subtitle={nFilters ? 'Uses these filters' : 'Your best lifts and sets'} onPress={() => router.push('/progress/records')} />
      <TileRow icon="body-outline" color={c.category.cardio} title="Muscle map" subtitle="Sets, frequency and records per muscle" onPress={() => router.push('/progress/muscles')} />
      <TileRow icon="document-text-outline" color={c.accent} title="Weekly & monthly reports" subtitle="Training, food, body and sleep" onPress={() => router.push('/progress/report')} />
      <TileRow icon="time-outline" color={c.category.strength} title="Workout history" subtitle="Every workout you have finished" onPress={() => router.push('/history')} />
    </Group>
  );

  const cards = [
    <PanelCard key="trend" title="Weekly trend" topic="progress_hard_sets" icon="bar-chart-outline" iconColor={c.category.strength} hint={`Working sets only, ${bucketText}. Hard sets are an estimate.`}>
      <Segmented
        size="sm"
        options={[
          { value: 'hardSets', label: 'Hard sets' },
          { value: 'volume', label: `Volume (${u})` },
          { value: 'workouts', label: 'Workouts' },
        ]}
        value={trendMetric}
        onChange={setTrendMetric}
        accessibilityLabel="Trend measure"
      />
      <BarChart bars={bars.map((b) => ({ ...b, color: c.category.strength }))} height={150} formatValue={(v) => (trendMetric === 'volume' ? compactVolume(v) : trimNumber(v, 1))} />
      <Text variant="caption" tone="faint">
        {dayLabel(range.from, t)} → {dayLabel(range.to, t)}
      </Text>
    </PanelCard>,
    <PanelCard
      key="length"
      title="Workout length"
      topic="progress_duration"
      icon="time-outline"
      iconColor={c.info}
      hint={`Average per workout, ${data.bucket === 'week' ? 'by week' : data.bucket === 'month' ? 'by month' : 'by quarter'}. Workouts timed from 1 minute to 6 hours.`}
    >
      {len.avgMinutes != null ? (
        <>
          <Row gap={space.sm}>
            <StatTile label="Average" value={formatMinutes(len.avgMinutes)} sub="per workout" style={{ flex: 1 }} />
            <StatTile label="Timed workouts" value={`${len.timed} of ${data.cur.workouts}`} sub="with a recorded time" style={{ flex: 1 }} />
          </Row>
          <BarChart bars={lengthBars} height={130} formatValue={(v) => formatMinutes(v)} />
        </>
      ) : (
        <Text variant="small" tone="muted">
          No workouts with a recorded time in this range. Workouts you time with the workout timer show up here.
        </Text>
      )}
    </PanelCard>,
    <PanelCard
      key="consistency"
      title="Consistency"
      topic="progress_adherence"
      icon="calendar-outline"
      iconColor={c.info}
      hint={nFilters ? 'Weeks trained use these filters; planned workouts follow only the training plan filter.' : undefined}
    >
      <Row gap={space.sm}>
        <StatTile label="Weeks trained" value={`${cons.trained} of ${cons.total}`} sub={`longest run ${cons.longestRun}`} style={{ flex: 1 }} />
        <StatTile
          label="Plan done"
          value={adh.pct == null ? '—' : `${Math.round(adh.pct * 100)}%`}
          sub={adh.planned ? `${adh.done} of ${adh.planned} workouts` : 'nothing planned'}
          style={{ flex: 1 }}
        />
      </Row>
      {adh.planned > 0 ? (
        <AdherenceBars weeks={adh.bars} unit={data.bucket === 'week' ? 'Week of' : ''} />
      ) : (
        <Text variant="small" tone="muted">
          No planned workouts in this range. Start a training plan or schedule workouts to see planned vs done here.
        </Text>
      )}
      <Text variant="caption" tone="faint">
        Rest, cardio and recovery days are not counted. A day counts as done when you log any workout that day.
        {adh.moved ? ` ${adh.moved} moved workout${adh.moved === 1 ? '' : 's'} counted on ${adh.moved === 1 ? 'its' : 'their'} new day only.` : ''}
        {adh.skipped ? ` ${adh.skipped} skipped, counted as missed as on the calendar.` : ''}
        {adh.excused ? ` ${adh.excused} in a recovery break, not counted as missed.` : ''}
      </Text>
    </PanelCard>,
    <PanelCard key="strength" title="Strength progression" topic="e1rm" icon="trending-up-outline" iconColor={c.success}>
      {data.exercises.length ? (
        <Stack gap={space.md}>
          <Row gap={space.xs} wrap>
            {data.exercises.slice(0, 8).map((e) => (
              <Chip
                key={e.exerciseId}
                label={e.name}
                selected={e.exerciseId === exerciseId}
                onPress={() => {
                  setPicked(e.exerciseId);
                  setPickedLoad(null);
                }}
              />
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
            accessibilityLabel="Strength measure"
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
          <LineChart
            series={[{ points: strengthSeries, color: c.success, name: metric }]}
            height={170}
            formatX={fmtMonth}
            formatTooltip={(p) => `${metric === 'e1rm' ? 'est. ' : ''}${trimNumber(p.y ?? 0, 1)} ${u}${metric === 'top' && assisted ? ' assistance' : ''} · ${dayLabel(dayKey(p.x), t)}`}
            emptyText="Log this exercise at least twice in this range to see a trend"
          />
          {metric === 'e1rm' && (
            <Text variant="caption" tone="faint">
              Estimated from your sets, not a tested max. Sets of more than 15 reps don’t give an estimate
              {lowConf ? `; ${lowConf} point${lowConf > 1 ? 's' : ''} came from 11–15 rep sets, so they are less certain` : ''}.
            </Text>
          )}
          {metric === 'top' && assisted && (
            <Text variant="caption" tone="faint">
              Assistance as entered: lower means you lifted more of your body weight.
            </Text>
          )}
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
          {exerciseId && <ListRow dense title="Open exercise" onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: exerciseId } })} />}
        </Stack>
      ) : (
        <EmptyState
          compact
          icon="trending-up-outline"
          title="No strength trend yet"
          message={nFilters ? 'No weighted exercises match these filters in this range.' : 'Log the same exercise a few times to see a trend.'}
        />
      )}
    </PanelCard>,
    <PanelCard
      key="muscles"
      title="Sets per muscle"
      topic="volume"
      icon="body-outline"
      iconColor={c.muscle.Chest}
      action={showAll ? 'Major only' : 'All muscles'}
      onAction={() => setShowAll(!showAll)}
      hint={`Direct = sets where the muscle is a main mover (solid). Assist = sets where it only helps (faded, counted ×${SECONDARY_SET_WEIGHT} in the bar). The shaded band is a rough ${GUIDE[0]}–${GUIDE[1]} sets a week.`}
    >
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
      <Row gap={6} wrap>
        {MUSCLE_GROUP_KEYS.map((g) => (
          <MuscleChip key={g} group={g} />
        ))}
      </Row>
    </PanelCard>,
    <PanelCard
      key="map"
      title="Muscle heat map"
      icon="flame-outline"
      iconColor={c.category.cardio}
      action="Details"
      onAction={() => router.push('/progress/muscles')}
      hint={`Brighter = more sets (${muscleWindow === 'week' ? 'last 7 days' : 'average per week'}; full colour at ${GUIDE[1]}). Tap a muscle to browse exercises.`}
    >
      <View style={{ alignItems: 'center' }} onLayout={(e) => setMapWidth(e.nativeEvent.layout.width)}>
        {mapWidth > 0 && (
          <MuscleMap
            intensities={intensities}
            width={Math.min(340, mapWidth)}
            colors={muscleColors}
            onPressMuscle={(m) => router.push({ pathname: '/exercises', params: { muscle: m } })}
            accessibilityLabel={`Estimated weekly sets per muscle (${muscleWindow === 'week' ? 'last 7 days' : 'average per week'}); brighter means more sets`}
          />
        )}
      </View>
      {underTrained.length > 0 && (
        <Stack gap={space.xs}>
          <Text variant="smallStrong">
            Under-trained, last 4 weeks{filters.gymId || filters.programId ? ' (with these filters)' : ''}
          </Text>
          <Group style={{ marginHorizontal: -space.lg, borderRadius: 0, borderWidth: 0, backgroundColor: 'transparent' }}>
            {underTrained.slice(0, 5).map((n) => (
              <ListRow
                key={n.muscle}
                dense
                title={MUSCLE_LABELS[n.muscle]}
                subtitle={`${trimNumber(n.perWeek, 1)} sets a week${sinceDirectText(n) ? ` · ${sinceDirectText(n)}` : ''}`}
                onPress={() => router.push({ pathname: '/progress/muscles', params: { muscle: n.muscle } })}
              />
            ))}
          </Group>
          <Text variant="caption" tone="faint">
            Below ~{profile.experience === 'beginner' ? 6 : 10} sets a week (assisting sets count half), or no direct set for {NOT_RECENT_DAYS}+ days. The coach and the muscle map use the same rule.
          </Text>
        </Stack>
      )}
    </PanelCard>,
    data.plateaus.length > 0 && (
      <PanelCard key="check" title="Progress check" topic="progress_plateau" icon="pulse-outline" iconColor={c.warning} hint="Your last 3 sessions compared with the ones before.">
        <Group style={{ marginHorizontal: -space.lg, borderRadius: 0, borderWidth: 0, backgroundColor: 'transparent' }}>
          {data.plateaus.map((p) => (
            <ListRow
              key={p.exerciseId}
              title={p.name}
              subtitle={
                p.status === 'plateau'
                  ? 'Try adding a rep before adding weight, a lighter week, or a similar exercise.'
                  : p.changePct != null
                    ? `${p.changePct >= 0 ? '+' : ''}${trimNumber(p.changePct, 1)}% estimated 1-rep max`
                    : `${p.sessions} session${p.sessions === 1 ? '' : 's'} logged; needs 5 over 3+ weeks`
              }
              subtitleLines={4}
              right={<Badge label={STATUS[p.status].label} tone={STATUS[p.status].tone} />}
              onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: p.exerciseId } })}
            />
          ))}
        </Group>
      </PanelCard>
    ),
    bodyWeight,
    explore,
  ].filter(Boolean);

  return (
    <Screen back title="Progress" subtitle="Strength, volume and consistency over time" width="wide">
      {!noWorkouts && (
        <View style={wide ? { flexDirection: 'row', alignItems: 'flex-start', gap: space.lg, flexWrap: 'wrap' } : { gap: space.sm }}>
          <View style={wide ? { width: 420 } : undefined}>
            <Segmented options={PERIOD_OPTIONS} value={filters.period} onChange={pickPeriod} />
          </View>
          <View style={wide ? { flex: 1, minWidth: 320 } : undefined}>
            <FilterBar filters={filters} options={options} onChange={setFilters} />
          </View>
        </View>
      )}
      {!noWorkouts && (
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
        <Card padded={false}>
          <EmptyState
            icon="stats-chart-outline"
            title="Your progress shows up here"
            message="Finish a workout or log your weight and your charts start to fill in."
            action="Start a workout"
            onAction={() => router.push('/training')}
          />
        </Card>
      ) : options.families.length === 0 && data.cur.workouts === 0 ? (
        // Weigh-ins but no workouts yet: no empty charts and rows of zeros, just the next step.
        <>
          <Card padded={false}>
            <EmptyState
              icon="barbell-outline"
              title="No workouts yet"
              message="Finish your first workout and your volume, hard sets and strength trends show up here."
              action="Start a workout"
              onAction={() => router.push('/training')}
            />
          </Card>
          <Masonry max={2}>{[bodyWeight, explore]}</Masonry>
        </>
      ) : noMatch && (nFilters > 0 || filters.period !== DEFAULT_FILTERS.period) ? (
        <Card padded={false}>
          <EmptyState
            icon="funnel-outline"
            title={nFilters ? 'No workouts match these filters' : 'No workouts in this date range'}
            message={nFilters ? 'Try a longer period or remove a filter. Filters combine, so every one must match.' : 'Pick a longer period to see your history.'}
            action={nFilters ? 'Clear filters' : 'Show all time'}
            onAction={() => setFilters(nFilters ? clearDimensions(filters) : { ...filters, period: 'all' })}
          />
        </Card>
      ) : (
        <>
          <FadeIn>
            <HeroCard color={c.category.strength}>
              <Row justify="space-between" align="flex-start" gap={space.md}>
                <Row gap={space.sm} style={{ flexShrink: 1 }}>
                  <IconTile icon="calendar-outline" color={tileIconColor(c, c.category.strength)} size={36} iconSize={19} />
                  <Text variant="overline" tone="muted" style={{ flexShrink: 1 }}>
                    {periodTitle(filters.period, range.label)}
                  </Text>
                </Row>
                {hero.workoutsDelta && <DeltaBadge delta={hero.workoutsDelta} />}
              </Row>
              <View style={wide ? { flexDirection: 'row', alignItems: 'flex-end', gap: space.xxl } : { gap: space.md }}>
                <View
                  style={{ gap: 2, minWidth: 180 }}
                  accessible
                  accessibilityLabel={`${hero.workouts} workouts${hero.perWeek ? `, ${hero.perWeek.toLowerCase()}` : ''}${hero.workoutsDelta ? `, ${hero.workoutsDelta.text} compared with ${previousLabel(filters.period)}` : ''}`}
                >
                  <Row gap={8} align="flex-end">
                    <Text variant="metricLarge">{hero.workouts}</Text>
                    <Text variant="h3" tone="muted" style={{ marginBottom: 8 }}>
                      workout{hero.workouts === 1 ? '' : 's'}
                    </Text>
                  </Row>
                  {hero.perWeek && (
                    <Text variant="small" tone="muted">
                      {hero.perWeek}
                    </Text>
                  )}
                </View>
                <View style={{ flex: wide ? 1 : undefined, flexDirection: 'row', borderTopWidth: wide ? 0 : 1, borderTopColor: c.border, paddingTop: wide ? 0 : space.md }}>
                  {hero.stats.map((s, i) => (
                    <View
                      key={s.key}
                      style={{ flex: 1, gap: 2, paddingLeft: i ? space.md : 0, borderLeftWidth: i ? 1 : 0, borderLeftColor: c.border }}
                      accessible
                      accessibilityLabel={`${s.label} ${s.value}${s.delta ? `, ${s.delta.text} compared with ${previousLabel(filters.period)}` : ''}`}
                    >
                      <Text variant="h2" tabular numberOfLines={1}>
                        {s.value}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {s.label}
                      </Text>
                      {s.delta ? (
                        <DeltaText delta={s.delta} />
                      ) : (
                        <Text variant="caption" tone="faint">
                          {' '}
                        </Text>
                      )}
                    </View>
                  ))}
                </View>
              </View>
              {data.prev && (hero.workoutsDelta || hero.stats.some((s) => s.delta)) && (
                <Text variant="caption" tone="faint">
                  Changes compare with {previousLabel(filters.period)}.
                </Text>
              )}
            </HeroCard>
          </FadeIn>
          {data.cur.bodyweightMissingSets > 0 && (
            <Text variant="caption" tone="warning">
              {trimNumber(data.cur.bodyweightMissingSets, 1)} bodyweight set{data.cur.bodyweightMissingSets === 1 ? '' : 's'} not counted in volume: there is no body weight on record for those days. Log your weight to
              include them.
            </Text>
          )}
          {coach && coach.count > 0 && (
            <Card onPress={() => router.push('/progress/coach')} accessibilityLabel="Open coach">
              <Row gap={space.md}>
                <IconTile icon="bulb-outline" color={tileIconColor(c, c.info)} size={36} iconSize={19} />
                <Stack gap={2} style={{ flex: 1 }}>
                  <Text variant="smallStrong">{coach.headline}</Text>
                  <Text variant="caption" tone="muted">
                    {coach.count} suggestion{coach.count > 1 ? 's' : ''} from your logs · works offline
                  </Text>
                </Stack>
                <Icon name="chevron-forward" size={18} color={c.textFaint} />
              </Row>
            </Card>
          )}
          <Masonry max={bp === 'desktop' ? 3 : 2}>{cards}</Masonry>
        </>
      )}
    </Screen>
  );
}

function DeltaText({ delta }: { delta: Delta }) {
  const { c } = useTheme();
  const icon = delta.direction === 'up' ? 'arrow-up' : delta.direction === 'down' ? 'arrow-down' : 'remove';
  return (
    <Row gap={2}>
      <Icon name={icon} size={12} color={delta.direction === 'up' ? c.success : c.textMuted} />
      <Text variant="caption" tone={delta.direction === 'up' ? 'success' : 'muted'} tabular>
        {delta.text}
      </Text>
    </Row>
  );
}

function DeltaBadge({ delta }: { delta: Delta }) {
  return <Badge label={`${delta.direction === 'up' ? '↑ ' : delta.direction === 'down' ? '↓ ' : ''}${delta.text}`} tone={delta.direction === 'up' ? 'success' : 'muted'} />;
}
