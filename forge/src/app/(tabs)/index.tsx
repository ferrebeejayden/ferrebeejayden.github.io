import { router } from 'expo-router';
import { useMemo, type ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';

import { addDays, dayKey, formatDay, formatMinutes, relativeDay, startOfDayMs, startOfWeek, WEEKDAY_LETTER, weekday } from '@/core/dates';
import { weeklyRate } from '@/core/health/weight';
import { PR_LABELS } from '@/core/training/prs';
import { weeklyStreaks } from '@/core/training/stats';
import { formatFluid, fromKg, trimNumber } from '@/core/units';
import { weighIns, weightTrendThrough } from '@/db/repos/body';
import { habitsForDay, HEALTH_TABLES, todayReadiness, todaySummary } from '@/db/repos/health';
import { dailyTotals, dayTotals } from '@/db/repos/nutrition';
import { calendarRange, listScheduled } from '@/db/repos/programs';
import { allWorkoutDates, listPrs, sessionTotals, totalsForRange } from '@/db/repos/sessions';
import type { WidgetId } from '@/db/repos/settings';
import { HomeNotices } from '@/features/app/HomeNotices';
import { CoachWidget } from '@/features/coach/CoachWidget';
import { HabitRow } from '@/features/health/HabitParts';
import { ReadinessCard } from '@/features/health/ReadinessCard';
import { withSource } from '@/features/health/ui';
import { addWater } from '@/features/health/WaterQuickAdd';
import { useDayTargets } from '@/features/nutrition/hooks';
import { nutritionNav } from '@/features/nutrition/nav';
import { TodayWorkoutCard } from '@/features/training/TodayWorkoutCard';
import { prValueText } from '@/features/workout/format';
import { startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { Ring, Sparkline } from '@/ui/charts';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Icon, IconButton, ProgressBar, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

const TRAINING_TABLES = ['workout_sessions', 'scheduled_workouts', 'programs', 'program_days', 'workout_templates', 'cardio_sessions', 'sets', 'personal_records'];

function greeting(name: string | null) {
  const h = new Date().getHours();
  const part = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  return name ? `${part}, ${name.split(' ')[0]}` : part;
}

export default function Home() {
  const prefs = usePrefs();
  const profile = useProfile();
  // Rolls over at midnight, so Home left open overnight shows the new day.
  const t = useToday();
  const widgets = prefs.dashboard.filter((w) => w.visible);
  const readiness = useLive(() => todayReadiness(t), [t], HEALTH_TABLES);
  const hint = readiness && (readiness.adviceKey === 'reduce_volume' || readiness.adviceKey === 'lighter_session' || readiness.adviceKey === 'rest_day') ? readiness.advice : null;

  // Each widget honours its "Compact / Full" size from Settings › Home dashboard.
  const render = (id: WidgetId, compact: boolean): ReactNode => {
    switch (id) {
      case 'today_workout':
        return <TodayWorkoutCard readinessHint={hint} showDate={false} compact={compact} />;
      case 'nutrition':
        return <NutritionWidget date={t} compact={compact} />;
      case 'quick_stats':
        return <QuickStats date={t} compact={compact} />;
      case 'readiness':
        return <ReadinessCard date={t} maxReasons={compact ? 2 : 4} showCta={!compact} />;
      case 'weight_trend':
        return <WeightWidget date={t} compact={compact} />;
      case 'consistency':
        return <ConsistencyWidget date={t} compact={compact} />;
      case 'upcoming':
        return <UpcomingWidget date={t} compact={compact} />;
      case 'habits':
        return <HabitsWidget date={t} compact={compact} />;
      case 'prs':
        return <PrsWidget date={t} compact={compact} />;
      case 'week_summary':
        return <WeekSummary date={t} compact={compact} />;
      case 'insight':
        return <InsightWidget />;
      case 'coach':
        return <CoachWidget />;
      default:
        return null;
    }
  };

  return (
    <Screen
      tabBar
      overline={formatDay(t, 'long')}
      title="Today"
      subtitle={greeting(profile.display_name)}
      right={
        <>
          <IconButton name="sparkles-outline" label="Assistant" onPress={() => router.push('/assistant')} />
          <IconButton name="options-outline" label="Customize dashboard" onPress={() => router.push('/settings/dashboard')} />
        </>
      }
    >
      <HomeNotices />
      {widgets.map((w) => (
        <View key={w.id}>{render(w.id, w.size === 'compact')}</View>
      ))}
    </Screen>
  );
}

// ───────────────────────── Nutrition ─────────────────────────

function NutritionWidget({ date, compact }: { date: string; compact?: boolean }) {
  const { c } = useTheme();
  const totals = useLive(() => dayTotals(date), [date], ['food_entries']);
  const { target, dayType, split } = useDayTargets(date);
  const narrow = useWindowDimensions().width < 375;
  const kcalTarget = target?.kcal ?? 0;
  const left = kcalTarget - totals.kcal;
  const macros = [
    { key: 'P', label: 'Protein', value: totals.protein, target: target?.protein ?? 0, color: c.protein },
    { key: 'C', label: 'Carbs', value: totals.carbs, target: target?.carbs ?? 0, color: c.carbs },
    { key: 'F', label: 'Fat', value: totals.fat, target: target?.fat ?? 0, color: c.fat },
  ];
  const leftText = kcalTarget ? (left >= 0 ? `${Math.round(left).toLocaleString()} left` : `${Math.round(-left).toLocaleString()} over`) : 'No target set';
  if (compact)
    return (
      <Card onPress={() => router.push('/nutrition')} accessibilityLabel={`Nutrition: ${Math.round(totals.kcal)} of ${kcalTarget} calories, ${leftText}`}>
        <Stack gap={space.sm}>
          <Row justify="space-between">
            <Text variant="overline" tone="muted">
              Nutrition
            </Text>
            <Text variant="caption" tone={left < 0 ? 'warning' : 'muted'} tabular>
              {leftText}
            </Text>
          </Row>
          <Row justify="space-between" align="flex-end">
            <Text variant="h2" tabular>
              {Math.round(totals.kcal).toLocaleString()}
              <Text variant="small" tone="muted">
                {' '}
                / {kcalTarget ? kcalTarget.toLocaleString() : '—'} kcal
              </Text>
            </Text>
            <Text variant="caption" tone="muted" tabular>
              {macros.map((m) => `${m.key} ${Math.round(m.value)}`).join(' · ')} g
            </Text>
          </Row>
          <ProgressBar value={kcalTarget ? totals.kcal / kcalTarget : 0} />
          <Row gap={space.sm}>
            <Button title="Log food" icon="add" size="sm" onPress={() => nutritionNav.search({ date })} style={{ flex: 1 }} />
            <Button title="Quick add" size="sm" variant="secondary" onPress={() => nutritionNav.quickAdd({ date })} />
          </Row>
        </Stack>
      </Card>
    );
  return (
    <Card onPress={() => router.push('/nutrition')} accessibilityLabel={`Nutrition: ${Math.round(totals.kcal)} of ${kcalTarget} calories`}>
      <Stack gap={space.md}>
        <Row justify="space-between">
          <Text variant="overline" tone="muted">
            Nutrition{split ? ` · ${dayType === 'training' ? 'Training day' : 'Rest day'}` : ''}
          </Text>
          <Text variant="caption" tone={left < 0 ? 'warning' : 'muted'} tabular>
            {leftText}
          </Text>
        </Row>
        <Row gap={space.lg} align="center">
          <Ring value={kcalTarget ? totals.kcal / kcalTarget : 0} size={118} stroke={11} accessibilityLabel={`${Math.round(totals.kcal)} of ${kcalTarget} kcal`}>
            <Text variant="h1" tabular>
              {Math.round(totals.kcal).toLocaleString()}
            </Text>
            <Text variant="caption" tone="muted" tabular>
              / {kcalTarget ? kcalTarget.toLocaleString() : '—'} kcal
            </Text>
          </Ring>
          <Stack gap={space.md} style={{ flex: 1 }}>
            {macros.map((m) => (
              <View key={m.key} style={{ gap: 4 }}>
                <Row justify="space-between">
                  <Text variant="small">{m.label}</Text>
                  <Text variant="small" tone="muted" tabular>
                    {Math.round(m.value)}
                    {m.target ? ` / ${Math.round(m.target)}` : ''} g
                  </Text>
                </Row>
                <ProgressBar value={m.target ? m.value / m.target : 0} color={m.color} />
              </View>
            ))}
          </Stack>
        </Row>
        <Row gap={space.sm}>
          <Button title="Log food" icon="add" size="sm" onPress={() => nutritionNav.search({ date })} style={{ flex: 1 }} />
          {/* On narrow phones (360 pt) Scan drops its word so "Log food" isn't cut off. */}
          <Button title={narrow ? undefined : 'Scan'} accessibilityLabel="Scan a barcode" icon="barcode-outline" size="sm" variant="secondary" onPress={() => nutritionNav.scan({ date })} />
          <Button title="Quick add" size="sm" variant="secondary" onPress={() => nutritionNav.quickAdd({ date })} />
        </Row>
      </Stack>
    </Card>
  );
}

// ───────────────────────── Steps / sleep / water / weight ─────────────────────────

function Tile({
  icon,
  label,
  value,
  sub,
  progress,
  onPress,
  action,
  compact,
}: {
  icon: IconName;
  label: string;
  value: string;
  sub?: string;
  progress?: number | null;
  onPress?: () => void;
  action?: ReactNode;
  compact?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${value}${sub ? `, ${sub}` : ''}`}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 0,
        backgroundColor: c.surface,
        borderRadius: radius.lg,
        padding: compact ? space.sm : space.md,
        gap: compact ? 4 : 6,
        opacity: pressed ? 0.85 : 1,
        borderWidth: 1,
        borderColor: c.border,
      })}
    >
      <Row justify="space-between" style={compact ? { minHeight: 20 } : undefined}>
        <Row gap={6} style={{ flexShrink: 1, minWidth: 0 }}>
          <Icon name={icon} size={16} color={c.textMuted} />
          {!compact && (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {label}
            </Text>
          )}
        </Row>
        {action}
      </Row>
      <Text variant={compact ? 'bodyStrong' : 'h2'} tabular numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {progress != null ? <ProgressBar value={progress} height={4} /> : null}
      {sub && !compact ? (
        <Text variant="caption" tone="faint" numberOfLines={2}>
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}

function QuickStats({ date, compact }: { date: string; compact?: boolean }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const s = useLive(() => todaySummary(date), [date], HEALTH_TABLES);
  const u = prefs.unit_weight;
  const glass = prefs.unit_fluid === 'oz' ? 236.6 : 250;
  const steps = (
    <Tile
      compact={compact}
      icon="footsteps-outline"
      label="Steps"
      value={s.steps == null ? '—' : Math.round(s.steps).toLocaleString()}
      progress={s.steps != null && prefs.step_goal ? s.steps / prefs.step_goal : null}
      sub={withSource([s.stepsSource], `Goal ${prefs.step_goal.toLocaleString()}`)}
      onPress={() => router.push('/health')}
    />
  );
  const sleep = (
    <Tile
      compact={compact}
      icon="moon-outline"
      label="Sleep"
      value={s.sleepMin == null ? '—' : formatMinutes(s.sleepMin)}
      progress={s.sleepMin != null && prefs.sleep_goal_min ? s.sleepMin / prefs.sleep_goal_min : null}
      sub={s.sleepMin == null ? 'Log last night' : withSource(s.sleepSources, `Goal ${formatMinutes(prefs.sleep_goal_min)}`)}
      onPress={() => router.push('/health')}
    />
  );
  const water = (
    <Tile
      compact={compact}
      icon="water-outline"
      label="Water"
      value={formatFluid(s.waterMl, prefs.unit_fluid)}
      progress={prefs.water_goal_ml ? s.waterMl / prefs.water_goal_ml : null}
      sub={withSource(s.waterSources, `Goal ${formatFluid(prefs.water_goal_ml, prefs.unit_fluid)}`)}
      onPress={() => router.push('/health')}
      action={
        <IconButton
          name="add-circle"
          color={c.accent}
          size={compact ? 20 : 24}
          box={compact ? 22 : 28}
          label={`Add ${formatFluid(glass, prefs.unit_fluid)} of water`}
          onPress={() => addWater({ amountMl: glass, beverage: 'water', date }, prefs.unit_fluid)}
        />
      }
    />
  );
  const weight = (
    <Tile
      compact={compact}
      icon="scale-outline"
      label="Weight"
      value={s.weightKg == null ? '—' : `${trimNumber(fromKg(s.weightKg, u), 1)} ${u}`}
      sub={s.weightKg == null ? 'Log a weigh-in' : withSource([s.weightSource], s.trendKg != null ? `Trend ${trimNumber(fromKg(s.trendKg, u), 1)} ${u} (est.)` : 'Latest')}
      onPress={() => router.push('/body')}
    />
  );
  if (compact)
    return (
      <Row gap={space.xs} align="stretch">
        {steps}
        {sleep}
        {water}
        {weight}
      </Row>
    );
  return (
    <Stack gap={space.sm}>
      <Row gap={space.sm} align="stretch">
        {steps}
        {sleep}
      </Row>
      <Row gap={space.sm} align="stretch">
        {water}
        {weight}
      </Row>
    </Stack>
  );
}

// ───────────────────────── Weight trend ─────────────────────────

function WeightWidget({ date, compact }: { date: string; compact?: boolean }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  // Full history, like Health and Weight, so the smoothed trend shows the same number everywhere.
  const { w, trend } = useLive(() => ({ w: weighIns(undefined, date), trend: weightTrendThrough(date) }), [date], ['body_measurements']);
  if (w.length < 2) return null;
  const rate = weeklyRate(trend);
  const last30 = trend.filter((p) => p.date >= addDays(date, -30));
  const change30 = last30.length > 1 ? last30[last30.length - 1].trend - last30[0].trend : null;
  return (
    <Card onPress={() => router.push('/body')} padded={compact ? space.md : true}>
      <Row gap={space.lg}>
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="overline" tone="muted">
            Weight trend
          </Text>
          <Text variant="h2" tabular>
            {trimNumber(fromKg(trend[trend.length - 1].trend, u), 1)} {u}
          </Text>
          <Text variant="caption" tone="faint">
            {rate == null ? 'Smoothed estimate' : `${rate >= 0 ? '+' : ''}${trimNumber(fromKg(rate, u), 2)} ${u}/week (est.)`}
          </Text>
          {!compact && change30 != null && (
            <Text variant="caption" tone="muted">
              {`${change30 >= 0 ? '+' : ''}${trimNumber(fromKg(change30, u), 1)} ${u} over 30 days`}
            </Text>
          )}
        </Stack>
        <Sparkline values={last30.map((p) => p.trend)} width={compact ? 96 : 120} height={compact ? 36 : 52} color={c.accent} />
      </Row>
    </Card>
  );
}

// ───────────────────────── Consistency ─────────────────────────

function ConsistencyWidget({ date, compact }: { date: string; compact?: boolean }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const from = startOfWeek(date, prefs.week_start);
  const week = useLive(() => calendarRange(from, addDays(from, 6)), [from], TRAINING_TABLES);
  const dates = useLive(allWorkoutDates, [], ['workout_sessions']);
  const streak = useMemo(() => weeklyStreaks(dates, date, prefs.week_start), [dates, date, prefs.week_start]);
  return (
    <Card onPress={() => router.push('/training')}>
      <Stack gap={space.md}>
        <Row justify="space-between">
          <Text variant="overline" tone="muted">
            This week
          </Text>
          <Text variant="caption" tone="muted">
            {streak.current > 0 ? `${streak.current}-week streak` : 'Start a streak'}
          </Text>
        </Row>
        {!compact && (
          <Text variant="small" tone="muted">
            {(() => {
              const done = week.filter((d) => d.status === 'completed' || d.status === 'unplanned_workout').length;
              const planned = week.filter((d) => d.status === 'completed' || d.status === 'planned' || d.status === 'missed').length;
              return `${done} workout${done === 1 ? '' : 's'} this week${planned ? ` · ${planned} planned` : ''}${streak.longest > 1 ? ` · Best streak ${streak.longest} weeks` : ''}`;
            })()}
          </Text>
        )}
        <Row justify="space-between">
          {week.map((d) => {
            const done = d.status === 'completed' || d.status === 'unplanned_workout';
            const planned = d.status === 'planned';
            const isToday = d.date === date;
            return (
              <Stack key={d.date} gap={4} style={{ alignItems: 'center' }}>
                <Text variant="caption" tone={isToday ? 'default' : 'faint'}>
                  {WEEKDAY_LETTER[weekday(d.date)]}
                </Text>
                <View
                  accessibilityLabel={`${formatDay(d.date, 'short')}: ${d.status.replace('_', ' ')}`}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 15,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: done ? c.accent : 'transparent',
                    borderWidth: done ? 0 : 1.5,
                    borderColor: planned ? c.accent : d.status === 'missed' ? c.danger : c.border,
                  }}
                >
                  {done ? (
                    <Icon name="checkmark" size={16} color={c.onAccent} />
                  ) : d.status === 'rest' ? (
                    <Text variant="caption" tone="faint">
                      –
                    </Text>
                  ) : d.status === 'cardio' ? (
                    <Icon name="walk-outline" size={14} color={c.info} />
                  ) : null}
                </View>
              </Stack>
            );
          })}
        </Row>
      </Stack>
    </Card>
  );
}

// ───────────────────────── Upcoming ─────────────────────────

function UpcomingWidget({ date, compact }: { date: string; compact?: boolean }) {
  const items = useLive(
    () =>
      listScheduled(addDays(date, 1), addDays(date, 7))
        .filter((s) => s.status === 'planned' && s.kind === 'workout')
        .slice(0, compact ? 1 : 3),
    [date, compact],
    TRAINING_TABLES,
  );
  if (!items.length) return null;
  return (
    <Stack gap={space.xs}>
      <Text variant="overline" tone="muted">
        Coming up
      </Text>
      <Group>
        {items.map((s) => (
          <ListRow
            key={s.id}
            icon="barbell-outline"
            title={s.template_name ?? s.title ?? 'Workout'}
            subtitle={`${relativeDay(s.date)}${s.is_deload ? ' · Deload' : ''}`}
            onPress={() => (s.template_id ? router.push({ pathname: '/templates/[id]', params: { id: s.template_id } }) : router.push('/training'))}
            right={
              s.template_id && s.date === addDays(date, 1) ? (
                <Button title="Start early" size="sm" variant="ghost" onPress={() => startTemplateFlow(s.template_id!, { scheduledId: s.id, programId: s.program_id, deload: !!s.is_deload })} />
              ) : undefined
            }
          />
        ))}
      </Group>
    </Stack>
  );
}

// ───────────────────────── Habits ─────────────────────────

function HabitsWidget({ date, compact }: { date: string; compact?: boolean }) {
  const items = useLive(() => habitsForDay(date).filter((h) => h.scheduled), [date], ['habits', 'habit_logs']);
  if (!items.length) return null;
  const done = items.filter((h) => h.done).length;
  return (
    <Stack gap={space.xs}>
      <Row justify="space-between">
        <Text variant="overline" tone="muted">
          Habits · {done}/{items.length}
        </Text>
        <Button title="All" size="sm" variant="ghost" onPress={() => router.push('/health/habits')} />
      </Row>
      <Group>
        {items.slice(0, compact ? 3 : 6).map((h) => (
          <HabitRow key={h.habit.id} item={h} date={date} />
        ))}
      </Group>
    </Stack>
  );
}

// ───────────────────────── Records ─────────────────────────

function PrsWidget({ date, compact }: { date: string; compact?: boolean }) {
  const prefs = usePrefs();
  const since = startOfDayMs(addDays(date, -14));
  const prs = useLive(
    () =>
      listPrs({ limit: 20 })
        .filter((p) => p.achieved_at >= since && p.kind !== 'session_volume')
        .slice(0, compact ? 3 : 6),
    [since, compact],
    ['personal_records'],
  );
  if (!prs.length) return null;
  return (
    <Stack gap={space.xs}>
      <Text variant="overline" tone="muted">
        Recent records
      </Text>
      <Group>
        {prs.map((p) => (
          <ListRow
            key={p.id}
            icon="trophy-outline"
            title={p.exercise_name}
            subtitle={`${PR_LABELS[p.kind]} · ${relativeDay(dayKey(p.achieved_at), date)}`}
            value={prValueText(p, prefs.unit_weight, prefs.unit_distance)}
            onPress={() => router.push('/progress/records')}
          />
        ))}
      </Group>
    </Stack>
  );
}

// ───────────────────────── Week summary ─────────────────────────

function WeekSummary({ date, compact }: { date: string; compact?: boolean }) {
  const prefs = usePrefs();
  const from = startOfWeek(date, prefs.week_start);
  const s = useLive(
    () => {
      const tr = totalsForRange(startOfDayMs(from), Date.now());
      const days = dailyTotals(from, date).filter((d) => d.entries > 0);
      const health = Array.from({ length: Math.max(1, Math.round((startOfDayMs(date) - startOfDayMs(from)) / 86400000) + 1) }, (_, i) => todaySummary(addDays(from, i)));
      const sleeps = health.map((h) => h.sleepMin).filter((v): v is number => v != null);
      const steps = health.map((h) => h.steps).filter((v): v is number => v != null);
      const water = health.map((h) => h.waterMl).filter((v) => v > 0);
      return {
        workouts: sessionTotals(from, date).count,
        water: water.length ? water.reduce((a, b) => a + b, 0) / water.length : null,
        hardSets: tr.hardSets,
        kcal: days.length ? days.reduce((a, d) => a + d.kcal, 0) / days.length : null,
        protein: days.length ? days.reduce((a, d) => a + d.protein, 0) / days.length : null,
        sleep: sleeps.length ? sleeps.reduce((a, b) => a + b, 0) / sleeps.length : null,
        steps: steps.length ? steps.reduce((a, b) => a + b, 0) / steps.length : null,
      };
    },
    [from, date],
    [...HEALTH_TABLES, 'food_entries', 'sets', 'workout_sessions'],
  );
  const cells = [
    { label: 'Hard sets', value: String(s.hardSets) },
    { label: 'Avg kcal', value: s.kcal == null ? '—' : Math.round(s.kcal).toLocaleString() },
    { label: 'Avg protein', value: s.protein == null ? '—' : `${Math.round(s.protein)} g` },
    { label: 'Avg sleep', value: s.sleep == null ? '—' : formatMinutes(s.sleep) },
    { label: 'Avg steps', value: s.steps == null ? '—' : Math.round(s.steps).toLocaleString() },
    ...(compact
      ? []
      : [
          { label: 'Workouts', value: String(s.workouts) },
          { label: 'Avg water', value: s.water == null ? '—' : formatFluid(s.water, prefs.unit_fluid) },
        ]),
  ];
  return (
    <Card onPress={() => router.push('/progress/report')} accessibilityLabel="Week so far. Open reports">
      <Stack gap={space.md}>
        <Text variant="overline" tone="muted">
          Week so far
        </Text>
        <Row wrap gap={space.lg}>
          {cells.map((x) => (
            <Stack key={x.label} gap={2} style={{ minWidth: 84 }}>
              <Text variant="h3" tabular>
                {x.value}
              </Text>
              <Text variant="caption" tone="faint">
                {x.label}
              </Text>
            </Stack>
          ))}
        </Row>
      </Stack>
    </Card>
  );
}

// ───────────────────────── AI insight (opt-in) ─────────────────────────

function InsightWidget() {
  return (
    <Card onPress={() => router.push('/assistant')}>
      <Row gap={space.md}>
        <Icon name="sparkles-outline" size={22} />
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="smallStrong">Ask your assistant</Text>
          <Text variant="caption" tone="muted">
            Optional. Answers use only data you allow, and the app works fully without it.
          </Text>
        </Stack>
      </Row>
    </Card>
  );
}
