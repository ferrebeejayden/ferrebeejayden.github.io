import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { addDays, dayKey, formatDay, formatDuration, MONTHS_SHORT, parseDay, startOfDayMs, today } from '@/core/dates';
import { trendWeight } from '@/core/nutrition/adaptive';
import { detectPlateau, type TrendStatus } from '@/core/training/stats';
import { MUSCLE_LABELS, MUSCLES, type MuscleId } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import { weighIns } from '@/db/repos/body';
import { exerciseProgress, frequentExercises, muscleLastTrained, sessionTotals, setsPerMuscle, totalsForRange, weeklyTotals } from '@/db/repos/sessions';
import { useMuscleColors } from '@/features/exercises/useMuscleColors';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { BarChart, HBars, Legend, LineChart } from '@/ui/charts';
import { Segmented } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Badge, Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

type Period = 28 | 84 | 182 | 365;
const PERIODS: { value: Period; label: string }[] = [
  { value: 28, label: '4W' },
  { value: 84, label: '12W' },
  { value: 182, label: '6M' },
  { value: 365, label: '1Y' },
];
type StrengthMetric = 'e1rm' | 'top' | 'volume';

const MAJOR: MuscleId[] = ['chest', 'lats', 'upper_back', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'abs'];
/** General hypertrophy guideline (hard sets / muscle / week). Shown as a reference marker, never a requirement. */
const WEEKLY_SET_GUIDE = 10;

const STATUS: Record<TrendStatus, { label: string; tone: 'success' | 'warning' | 'danger' | 'muted' }> = {
  progressing: { label: 'Progressing', tone: 'success' },
  plateau: { label: 'Plateau', tone: 'warning' },
  regressing: { label: 'Down', tone: 'danger' },
  insufficient: { label: 'Not enough data', tone: 'muted' },
};

export default function Progress() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const { width } = useWindowDimensions();
  const muscleColors = useMuscleColors();
  const [period, setPeriod] = useState<Period>(84);
  const [showAll, setShowAll] = useState(false);
  const [metric, setMetric] = useState<StrengthMetric>('e1rm');
  const [picked, setPicked] = useState<string | null>(null);
  const t = today();
  const fromKey = addDays(t, -period + 1);
  const fromMs = startOfDayMs(fromKey);
  const prevFromMs = startOfDayMs(addDays(fromKey, -period));

  const data = useLive(
    () => {
      const now = Date.now();
      const cur = totalsForRange(fromMs, now);
      const prev = totalsForRange(prevFromMs, fromMs - 1);
      const time = sessionTotals(fromKey, t);
      const prevTime = sessionTotals(dayKey(prevFromMs), addDays(fromKey, -1));
      const weeks = weeklyTotals(t, Math.min(16, Math.ceil(period / 7)), prefs.week_start);
      const sets7 = setsPerMuscle(now - 7 * 86400000, now);
      const last = muscleLastTrained();
      const frequent = frequentExercises(fromMs, 8).filter((e) => e.metric === 'weight_reps');
      const plateaus = frequent.map((e) => {
        const pts = exerciseProgress(e.exercise_id, { fromMs: now - 120 * 86400000 });
        return { ...e, ...detectPlateau(pts.map((p) => ({ at: p.at, value: p.bestE1rm }))) };
      });
      return { cur, prev, time, prevTime, weeks, sets7, last, frequent, plateaus };
    },
    [period, prefs.week_start, t],
    ['sets', 'workout_sessions', 'exercise_logs'],
  );

  const exerciseId = picked ?? data.frequent[0]?.exercise_id ?? null;
  const points = useLive(() => (exerciseId ? exerciseProgress(exerciseId, { fromMs }) : []), [exerciseId, fromMs], ['sets', 'exercise_logs']);
  const weights = useLive(() => weighIns(addDays(fromKey, -30), t), [fromKey, t], ['body_measurements']);
  const trend = useMemo(() => trendWeight(weights).filter((p) => p.date >= fromKey), [weights, fromKey]);

  const delta = (a: number, b: number) => (b > 0 ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}% vs prior` : undefined);
  const showVol = (kg: number) => {
    const v = fromKg(kg, u);
    return v >= 10000 ? `${trimNumber(v / 1000, 1)}K` : Math.round(v).toLocaleString();
  };

  const muscleRows = (showAll ? [...MUSCLES] : MAJOR).map((m) => ({ label: MUSCLE_LABELS[m], value: data.sets7.get(m) ?? 0, target: WEEKLY_SET_GUIDE }));
  const intensities = Object.fromEntries(MUSCLES.map((m) => [m, Math.min(1, (data.sets7.get(m) ?? 0) / 12)])) as Partial<Record<MuscleId, number>>;
  const neglected = MUSCLES.filter((m) => m !== 'neck')
    .map((m) => ({ m, days: data.last.has(m) ? Math.floor((Date.now() - data.last.get(m)!) / 86400000) : null }))
    .filter((x) => x.days == null || x.days >= 10)
    .sort((a, b) => (b.days ?? 9999) - (a.days ?? 9999))
    .slice(0, 5);

  const strengthSeries = points.map((p) => ({
    x: p.at,
    y: metric === 'e1rm' ? fromKg(p.bestE1rm, u) : metric === 'top' ? (p.topWeightKg == null ? null : fromKg(p.topWeightKg, u)) : fromKg(p.volumeKg, u),
  }));
  const fmtMonth = (x: number) => {
    const d = new Date(x);
    return period <= 84 ? `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}` : MONTHS_SHORT[d.getMonth()];
  };
  const hasAny = data.cur.sets > 0 || data.prev.sets > 0 || weights.length > 0;

  return (
    <Screen back title="Progress">
      <Segmented options={PERIODS} value={period} onChange={setPeriod} />
      {!hasAny ? (
        <EmptyState icon="stats-chart-outline" title="Your progress shows up here" message="Finish a workout or log your weight and charts will start to fill in." />
      ) : (
        <>
          <Row gap={space.sm}>
            <StatTile style={{ flex: 1 }} label="Workouts" value={String(data.time.count)} sub={delta(data.time.count, data.prevTime.count)} />
            <StatTile style={{ flex: 1 }} label="Time" value={formatDuration(data.time.seconds)} sub={data.time.count ? `avg ${formatDuration(data.time.avgSeconds)}` : undefined} />
          </Row>
          <Row gap={space.sm}>
            <StatTile style={{ flex: 1 }} label={`Volume (${u})`} value={showVol(data.cur.volumeKg)} sub={delta(data.cur.volumeKg, data.prev.volumeKg)} />
            <StatTile style={{ flex: 1 }} label="Hard sets" value={String(data.cur.hardSets)} sub={delta(data.cur.hardSets, data.prev.hardSets)} />
          </Row>

          <Section title="Weekly hard sets" hint="Working sets within 4 reps of failure (or with no RIR logged).">
            <Card>
              <BarChart
                bars={data.weeks.map((w) => {
                  const d = parseDay(w.week);
                  return { label: data.weeks.length > 8 ? `${d.getDate()}` : `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`, value: w.hardSets };
                })}
                height={150}
              />
              <Text variant="caption" tone="faint">
                Weeks starting {formatDay(data.weeks[0]?.week ?? t)} → this week
              </Text>
            </Card>
          </Section>

          <Section
            title="Muscle volume · last 7 days"
            action={showAll ? 'Major only' : 'All muscles'}
            onAction={() => setShowAll(!showAll)}
            hint={`Primary mover = 1 set, secondary = ½. The marker shows ${WEEKLY_SET_GUIDE} sets, a common general guideline — not a requirement.`}
          >
            <Card>
              <HBars rows={muscleRows} max={Math.max(20, ...muscleRows.map((r) => r.value))} target formatValue={(v) => trimNumber(v, 1)} />
            </Card>
          </Section>

          <Section title="Muscle map · last 7 days">
            <Card style={{ alignItems: 'center' }}>
              <MuscleMap
                intensities={intensities}
                width={Math.min(320, width - 64)}
                colors={muscleColors}
                onPressMuscle={(m) => router.push({ pathname: '/exercises', params: { muscle: m } })}
                accessibilityLabel="Muscles trained in the last 7 days; brighter means more sets"
              />
              <Text variant="caption" tone="faint" center>
                Brighter = more sets. Tap a muscle to browse exercises.
              </Text>
            </Card>
            {neglected.length > 0 && (
              <Group>
                {neglected.map((n) => (
                  <ListRow key={n.m} dense title={MUSCLE_LABELS[n.m]} value={n.days == null ? 'Not trained yet' : `${n.days} days ago`} />
                ))}
              </Group>
            )}
          </Section>

          <Section title="Strength progression">
            {data.frequent.length ? (
              <Card>
                <Stack gap={space.md}>
                  <Row gap={space.xs} wrap>
                    {data.frequent.map((e) => (
                      <Chip key={e.exercise_id} label={e.name} selected={e.exercise_id === exerciseId} onPress={() => setPicked(e.exercise_id)} />
                    ))}
                  </Row>
                  <Segmented
                    size="sm"
                    options={[
                      { value: 'e1rm', label: 'Est. 1RM' },
                      { value: 'top', label: 'Top set' },
                      { value: 'volume', label: 'Volume' },
                    ]}
                    value={metric}
                    onChange={setMetric}
                  />
                  <LineChart series={[{ points: strengthSeries, color: c.accent, name: metric }]} height={170} formatX={fmtMonth} formatTooltip={(p) => `${trimNumber(p.y ?? 0, 1)} ${u} · ${formatDay(dayKey(p.x))}`} />
                  {metric === 'e1rm' && (
                    <Text variant="caption" tone="faint">
                      Estimated 1RM is calculated from your sets (Epley, adjusted for reps in reserve). It is an estimate, not a tested max.
                    </Text>
                  )}
                  {exerciseId && <ListRow dense title="Open exercise" onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: exerciseId } })} />}
                </Stack>
              </Card>
            ) : (
              <Text variant="small" tone="muted">
                Log the same exercise a few times to see a trend.
              </Text>
            )}
          </Section>

          {data.plateaus.length > 0 && (
            <Section title="Progress check" hint="Compares your best estimated 1RM in the last 3 sessions with the sessions before (last 4 months).">
              <Group>
                {data.plateaus.map((p) => (
                  <ListRow
                    key={p.exercise_id}
                    title={p.name}
                    subtitle={
                      p.status === 'plateau'
                        ? 'Options: add a rep before adding weight, adjust the rep range, take a deload, or try a variation.'
                        : p.changePct != null
                          ? `${p.changePct >= 0 ? '+' : ''}${trimNumber(p.changePct, 1)}%`
                          : `${p.sessions} sessions logged`
                    }
                    right={<Badge label={STATUS[p.status].label} tone={STATUS[p.status].tone} />}
                    onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: p.exercise_id } })}
                  />
                ))}
              </Group>
            </Section>
          )}

          <Section title="Body weight" action="Details" onAction={() => router.push('/body')}>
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

          <Group>
            <ListRow icon="trophy-outline" title="Personal records" onPress={() => router.push('/progress/records')} />
            <ListRow icon="document-text-outline" title="Weekly & monthly reports" onPress={() => router.push('/progress/report')} />
            <ListRow icon="time-outline" title="Workout history" onPress={() => router.push('/history')} />
          </Group>
        </>
      )}
    </Screen>
  );
}
