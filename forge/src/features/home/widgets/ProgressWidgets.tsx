/**
 * Progress widgets: weight trend, goal progress, the week so far and yesterday's recap, plus the
 * coach and the optional assistant. Only logged numbers are shown; gaps say what to log.
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { addDays, formatMinutes, startOfDayMs, startOfWeek, type DayKey } from '@/core/dates';
import { goalProjection, weeklyRate } from '@/core/health/weight';
import { FITNESS_GOAL_HINTS, FITNESS_GOAL_LABELS, WEIGHT_GOALS } from '@/core/types';
import { formatFluid, fromKg, trimNumber } from '@/core/units';
import { weighIns, weightTrendThrough } from '@/db/repos/body';
import { habitsForDay, HEALTH_TABLES, todaySummary } from '@/db/repos/health';
import { dailyTotals, dayTotals } from '@/db/repos/nutrition';
import { planFor } from '@/db/repos/programs';
import { listSessions, sessionTotals, totalsForRange } from '@/db/repos/sessions';
import { getActiveGoal, type WidgetSize } from '@/db/repos/settings';
import { WeightSheet } from '@/features/body/WeightSheet';
import { CoachWidget as CoachCard } from '@/features/coach/CoachWidget';
import { useCoach } from '@/features/coach/useCoach';
import { formatDelta, formatKg, shortDate } from '@/features/health/format';
import { useDayTargets } from '@/features/nutrition/hooks';
import { nutritionNav } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { Sparkline } from '@/ui/charts';
import { ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { recapCells, recapIsEmpty, type SummaryCell } from '../summaries';
import { CompactTile, TILE_MIN_HEIGHT, WidgetCard, WidgetEmpty } from '../WidgetCard';

type Props = { date: DayKey; size: WidgetSize; style?: StyleProp<ViewStyle> };

function Cells({ cells }: { cells: SummaryCell[] }) {
  return (
    <Row wrap gap={space.lg} style={{ rowGap: space.md }}>
      {cells.map((x) => (
        <Stack key={x.key} gap={1} style={{ minWidth: 88, flexShrink: 1 }}>
          <Text variant="h3" tabular numberOfLines={1}>
            {x.value}
          </Text>
          <Text variant="caption" tone="faint" numberOfLines={1}>
            {x.label}
            {x.sub ? ` · ${x.sub}` : ''}
          </Text>
        </Stack>
      ))}
    </Row>
  );
}

// ───────────────────────── Weight trend ─────────────────────────

export function WeightTrendWidget({ date, size, style }: Props) {
  const compact = size === 'compact';
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const [log, setLog] = useState(false);
  // Full history, like Health and Weight, so the smoothed trend shows the same number everywhere.
  const { w, trend } = useLive(() => ({ w: weighIns(undefined, date), trend: weightTrendThrough(date) }), [date], ['body_measurements']);
  const sheet = <WeightSheet visible={log} onClose={() => setLog(false)} />;
  if (w.length < 2 || !trend.length)
    return compact ? (
      <>
        <CompactTile
          id="weight_trend"
          title="Weight trend"
          style={style}
          onPress={() => setLog(true)}
          accessibilityLabel={w.length ? 'Weight trend: one more weigh-in needed. Log weight' : 'Weight trend: no weigh-ins yet. Log weight'}
          empty={{ message: w.length ? 'One more weigh-in for a trend' : 'No weigh-ins yet', action: 'Add', onAction: () => setLog(true) }}
        />
        {sheet}
      </>
    ) : (
      <WidgetCard id="weight_trend" info="weight_trend" style={style}>
        <WidgetEmpty
          title={w.length ? 'One more weigh-in for a trend' : 'No weigh-ins yet'}
          message="The trend smooths out day-to-day swings from water and food, so it needs at least two weigh-ins."
          action="Log weight"
          actionIcon="add"
          onAction={() => setLog(true)}
        />
        {sheet}
      </WidgetCard>
    );
  const rate = weeklyRate(trend);
  const last30 = trend.filter((p) => p.date >= addDays(date, -30));
  const change30 = last30.length > 1 ? last30[last30.length - 1].trend - last30[0].trend : null;
  const current = trend[trend.length - 1].trend;
  const rateText = rate == null ? 'Smoothed estimate' : `${formatDelta(fromKg(rate, u), `${u}/week`, 2)} (est.)`;
  if (compact)
    return (
      <CompactTile
        id="weight_trend"
        title="Weight trend"
        style={style}
        value={trimNumber(fromKg(current, u), 1)}
        unit={u}
        sub={rateText}
        onPress={() => router.push('/body/weight')}
        accessibilityLabel={`Weight trend ${trimNumber(fromKg(current, u), 1)} ${u}, ${rateText}. Open weight`}
      >
        <Sparkline values={last30.map((p) => p.trend)} width={112} height={24} color={c.category.hypertrophy} />
      </CompactTile>
    );
  return (
    <WidgetCard id="weight_trend" info="weight_trend" style={style} onPress={() => router.push('/body/weight')} accessibilityLabel={`Weight trend ${trimNumber(fromKg(current, u), 1)} ${u}. Open weight`}>
      <Row gap={space.lg} align="flex-end">
        <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
          <Text variant="metric" tabular>
            {trimNumber(fromKg(current, u), 1)}
            <Text variant="small" tone="muted">
              {' '}
              {u}
            </Text>
          </Text>
          <Text variant="caption" tone="muted">
            {rateText}
          </Text>
          {change30 != null && (
            <Text variant="caption" tone="faint">
              {formatDelta(fromKg(change30, u), u)} over 30 days
            </Text>
          )}
        </Stack>
        <Sparkline values={last30.map((p) => p.trend)} width={128} height={52} color={c.category.hypertrophy} />
      </Row>
    </WidgetCard>
  );
}

// ───────────────────────── Goal progress ─────────────────────────

export function GoalProgressWidget({ date, size, style }: Props) {
  const compact = size === 'compact';
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const [log, setLog] = useState(false);
  const goal = useLive(getActiveGoal, [], ['goals']);
  const trend = useLive(() => weightTrendThrough(date), [date], ['body_measurements']);
  const target = goal?.target_weight_kg ?? null;
  const start = goal?.start_weight_kg ?? trend[0]?.trend ?? null;
  const p = useMemo(() => (target != null && start != null && trend.length ? goalProjection(trend, start, target, date) : null), [target, start, trend, date]);
  const open = () => router.push('/settings/goals');
  if (compact && (!goal || target == null || !p || p.currentKg == null))
    return (
      <>
        <CompactTile
          id="goal_progress"
          title="Goal"
          style={style}
          onPress={!goal || target == null ? open : () => setLog(true)}
          accessibilityLabel={!goal ? 'Goal: none set. Set a goal' : target == null ? 'Goal: no target weight yet' : 'Goal: log your weight to see progress'}
          empty={!goal ? { message: 'No goal set', action: 'Set', onAction: open } : target == null ? { message: 'No target weight', action: 'Set', onAction: open } : { message: 'Log weight to see progress', action: 'Add', onAction: () => setLog(true) }}
        />
        <WeightSheet visible={log} onClose={() => setLog(false)} />
      </>
    );
  if (!goal)
    return (
      <WidgetCard id="goal_progress" info="home_goal" style={style}>
        <WidgetEmpty title="No goal set" message="Choose a goal and Forge sets your targets and tracks your progress." action="Set a goal" onAction={open} />
      </WidgetCard>
    );
  const name = FITNESS_GOAL_LABELS[goal.type] ?? 'Goal';
  if (target == null)
    return (
      <WidgetCard id="goal_progress" title={name} info="home_goal" style={style}>
        <WidgetEmpty
          title={WEIGHT_GOALS.includes(goal.type) ? 'No target weight yet' : (FITNESS_GOAL_HINTS[goal.type] ?? name)}
          message={WEIGHT_GOALS.includes(goal.type) ? 'Add a target weight to see how far you’ve come and an estimated date.' : 'Add a target weight if you have one, and this card tracks it.'}
          action="Set target weight"
          onAction={open}
        />
      </WidgetCard>
    );
  if (!p || p.currentKg == null)
    return (
      <WidgetCard id="goal_progress" title={name} info="home_goal" style={style}>
        <WidgetEmpty title={`Target ${formatKg(target, u)}`} message="Log your weight to see your progress toward it." action="Log weight" actionIcon="add" onAction={() => setLog(true)} />
        <WeightSheet visible={log} onClose={() => setLog(false)} />
      </WidgetCard>
    );
  const eta =
    p.status === 'reached'
      ? 'Goal reached. Set a new one in Profile & goal.'
      : p.status === 'on_track' && p.etaFrom
        ? `Estimated ${shortDate(p.etaFrom)}${p.etaTo ? ` – ${shortDate(p.etaTo)}` : ' or later'} at your current trend.`
        : p.status === 'wrong_way'
          ? 'The trend is moving away from the target right now.'
          : p.status === 'not_moving'
            ? 'The trend is roughly flat, so there’s no estimate yet.'
            : 'A couple of weeks of weigh-ins give an estimated date.';
  const pct = Math.round(p.progress * 100);
  if (compact)
    return (
      <CompactTile
        id="goal_progress"
        title="Goal"
        style={style}
        value={`${pct}%`}
        progress={p.progress}
        sub={p.remainingKg > 0 ? `${formatKg(p.remainingKg, u)} to go` : 'Target reached'}
        onPress={() => router.push('/body/weight')}
        accessibilityLabel={`${name}: ${pct}% of the way to ${formatKg(target, u)}, ${formatKg(p.remainingKg, u)} to go. Open weight`}
      />
    );
  return (
    <WidgetCard
      id="goal_progress"
      title={name}
      info="home_goal"
      style={style}
      onPress={() => router.push('/body/weight')}
      accessibilityLabel={`${name}: ${Math.round(p.progress * 100)}% of the way to ${formatKg(target, u)}, ${formatKg(p.remainingKg, u)} to go. ${eta}`}
      gap={space.sm}
    >
      <Row justify="space-between" align="flex-end">
        <Text variant="h2" tabular>
          {formatKg(p.currentKg, u)}
        </Text>
        <Text variant="small" tone="muted" tabular>
          Target {formatKg(target, u)}
        </Text>
      </Row>
      <ProgressBar value={p.progress} height={8} />
      <Row justify="space-between">
        <Text variant="caption" tone="muted" tabular>
          {Math.round(p.progress * 100)}% · started {formatKg(p.startKg, u)}
        </Text>
        <Text variant="caption" tone="muted" tabular>
          {p.remainingKg > 0 ? `${formatKg(p.remainingKg, u)} to go` : 'Reached'}
        </Text>
      </Row>
      <Text variant="caption" tone="faint">
        {eta}
        {goal.target_date ? ` Your target date: ${shortDate(goal.target_date)}.` : ''}
      </Text>
    </WidgetCard>
  );
}

// ───────────────────────── Week so far ─────────────────────────

export function WeekSummaryWidget({ date, style }: { date: DayKey; style?: StyleProp<ViewStyle> }) {
  const prefs = usePrefs();
  const from = startOfWeek(date, prefs.week_start);
  const s = useLive(
    () => {
      const tr = totalsForRange(startOfDayMs(from), Date.now());
      const days = dailyTotals(from, date).filter((d) => d.entries > 0);
      const n = Math.max(1, Math.round((startOfDayMs(date) - startOfDayMs(from)) / 86400000) + 1);
      const health = Array.from({ length: n }, (_, i) => todaySummary(addDays(from, i)));
      const sleeps = health.map((h) => h.sleepMin).filter((v): v is number => v != null);
      const steps = health.map((h) => h.steps).filter((v): v is number => v != null);
      const water = health.map((h) => h.waterMl).filter((v) => v > 0);
      const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
      return {
        workouts: sessionTotals(from, date).count,
        hardSets: tr.hardSets,
        kcal: avg(days.map((d) => d.kcal)),
        protein: avg(days.map((d) => d.protein)),
        sleep: avg(sleeps),
        steps: avg(steps),
        water: avg(water),
      };
    },
    [from, date],
    [...HEALTH_TABLES, 'food_entries', 'sets', 'workout_sessions'],
  );
  const nothing = !s.workouts && s.kcal == null && s.sleep == null && s.steps == null && s.water == null;
  if (nothing)
    return (
      <WidgetCard id="week_summary" title="Week so far" style={style}>
        <WidgetEmpty title="Nothing logged this week yet" message="Workouts, food, sleep and steps add up here as you log them." action="Log food" onAction={() => nutritionNav.search({ date })} />
      </WidgetCard>
    );
  const cells: SummaryCell[] = [
    { key: 'sets', label: 'Hard sets', value: String(s.hardSets) },
    { key: 'kcal', label: 'Avg kcal', value: s.kcal == null ? '—' : Math.round(s.kcal).toLocaleString() },
    { key: 'protein', label: 'Avg protein', value: s.protein == null ? '—' : `${Math.round(s.protein)} g` },
    { key: 'sleep', label: 'Avg sleep', value: s.sleep == null ? '—' : formatMinutes(s.sleep) },
    { key: 'steps', label: 'Avg steps', value: s.steps == null ? '—' : Math.round(s.steps).toLocaleString() },
    { key: 'workouts', label: 'Workouts', value: String(s.workouts) },
    { key: 'water', label: 'Avg water', value: s.water == null ? '—' : formatFluid(s.water, prefs.unit_fluid) },
  ];
  return (
    <WidgetCard id="week_summary" title="Week so far" action="Report" onAction={() => router.push('/progress/report')} style={style}>
      <Cells cells={cells} />
    </WidgetCard>
  );
}

// ───────────────────────── Yesterday ─────────────────────────

export function YesterdayWidget({ date, style }: { date: DayKey; style?: StyleProp<ViewStyle> }) {
  const prefs = usePrefs();
  const y = addDays(date, -1);
  const { target } = useDayTargets(y);
  const recap = useLive(
    () => {
      const food = dayTotals(y);
      const h = todaySummary(y);
      const habits = habitsForDay(y).filter((x) => x.scheduled);
      return {
        sessions: listSessions({ from: y, to: y, limit: 5 }).map((s) => ({ name: s.name, duration_sec: s.duration_sec })),
        restDay: planFor(y)?.kind === 'rest',
        kcal: food.entries > 0 ? food.kcal : null,
        protein: food.entries > 0 ? food.protein : null,
        steps: h.steps,
        sleepMin: h.sleepMin,
        waterMl: h.waterMl,
        habitsDone: habits.filter((x) => x.done).length,
        habitsDue: habits.length,
      };
    },
    [y],
    [...HEALTH_TABLES, 'food_entries', 'scheduled_workouts'],
  );
  const full = { ...recap, kcalTarget: target?.kcal ?? null, proteinTarget: target?.protein ?? null, stepGoal: prefs.step_goal };
  if (recapIsEmpty(full))
    return (
      <WidgetCard id="yesterday" style={style}>
        <WidgetEmpty title="Nothing logged yesterday" message="Forgot a meal or a workout? You can still add it to yesterday." action="Log yesterday’s food" onAction={() => nutritionNav.search({ date: y })} />
      </WidgetCard>
    );
  return (
    <WidgetCard id="yesterday" action="History" onAction={() => router.push('/history')} style={style}>
      <Cells cells={recapCells(full, { full: true, formatWater: (ml) => formatFluid(ml, prefs.unit_fluid) })} />
    </WidgetCard>
  );
}

// ───────────────────────── Coach and assistant ─────────────────────────

export function CoachWidget() {
  const coach = useCoach();
  if (!coach)
    return (
      <WidgetCard id="coach" title="Coach">
        <WidgetEmpty title="No suggestions yet" message="Suggestions come from your own logs; a couple of weeks of workouts and food give the first ones." action="Open coach" onAction={() => router.push('/progress/coach')} />
      </WidgetCard>
    );
  return <CoachCard />;
}

export function AssistantWidget({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <WidgetCard id="insight" small gap={space.xs} style={[{ minHeight: TILE_MIN_HEIGHT }, style]} onPress={() => router.push('/assistant')} accessibilityLabel="Ask the assistant about your training, food or recovery. Optional">
      <View style={{ flex: 1, justifyContent: 'flex-end', gap: 2 }}>
        <Text variant="smallStrong">Ask about your training, food or recovery</Text>
        <Text variant="caption" tone="muted">
          Uses only the data you allow
        </Text>
      </View>
    </WidgetCard>
  );
}
