/**
 * Health widgets: steps, sleep, water and weight (a compact tile, or expanded with the last
 * seven days), the daily snapshot, readiness, habits and supplements. Only logged values are
 * shown; a missing one says so, with the action that adds it.
 */
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { addDays, formatMinutes, type DayKey } from '@/core/dates';
import { goalPercent, goalProgress, hasGoal } from '@/core/health/goals';
import { containerSize } from '@/core/health/prefs';
import { formatFluid, fromKg, trimNumber } from '@/core/units';
import { weighIns, weightTrendThrough } from '@/db/repos/body';
import { effectiveMetric, habitsForDay, HEALTH_TABLES, logSupplement, sleepNights, supplementsForDay, todaySummary, waterTotals } from '@/db/repos/health';
import type { WidgetId, WidgetSize } from '@/db/repos/settings';
import { WeightSheet } from '@/features/body/WeightSheet';
import { HabitRow } from '@/features/health/HabitParts';
import { ReadinessCard, readinessBand, useReadiness } from '@/features/health/ReadinessCard';
import { SupplementRow } from '@/features/health/SupplementParts';
import { useQuickWater, useWaterContainers } from '@/features/health/healthPrefs';
import { withSource } from '@/features/health/ui';
import { addWater } from '@/features/health/WaterQuickAdd';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { Sparkline } from '@/ui/charts';
import { IconTile } from '@/ui/components';
import { Button, IconButton, ProgressBar, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { lastDays, loggedDays, valuesFor } from '../history';
import { CompactTile, TILE_ACTION_BOX, useWidgetTint, WidgetCard, WidgetEmpty } from '../WidgetCard';
import { WeekBars } from './WeekBars';

function useSummary(date: DayKey) {
  return useLive(() => todaySummary(date), [date], HEALTH_TABLES);
}

type MetricProps = { date: DayKey; size: WidgetSize; style?: StyleProp<ViewStyle> };

/** The + glass button on the water widgets (a 44 pt target around a 30 pt icon). */
function AddGlass({ date }: { date: DayKey }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const glass = useQuickWater().ml;
  return <IconButton name="add-circle" color={c.info} size={26} box={TILE_ACTION_BOX} label={`Add ${formatFluid(glass, prefs.unit_fluid)} of water`} onPress={() => addWater({ amountMl: glass, beverage: 'water', date }, prefs.unit_fluid)} />;
}

/**
 * The person's saved cups and bottles as one-tap buttons (Health › Water sets them; Glass and
 * Bottle until then), each with the same Undo toast as the water screen. `max` of them. On the
 * half-width tile (`short`) the unit is left off the buttons ("+250"): the amount above shows it,
 * and each button's label says it in full.
 */
function ContainerButtons({ date, max, short }: { date: DayKey; max: number; short?: boolean }) {
  const prefs = usePrefs();
  const u = prefs.unit_fluid;
  const list = useWaterContainers().slice(0, max);
  if (!list.length) return null;
  return (
    <Row gap={6} wrap>
      {list.map((c) => {
        const size = containerSize(c.ml, u);
        return (
          <Button
            key={c.id}
            title={`+${short ? size.replace(/ (ml|oz)$/, '') : size}`}
            size="sm"
            variant="tonal"
            style={{ flexGrow: 1, flexBasis: list.length > 2 ? '30%' : '40%' }}
            accessibilityLabel={`Add ${c.name.toLowerCase()}, ${size} of water`}
            onPress={() => addWater({ amountMl: c.ml, beverage: 'water', date }, u)}
          />
        );
      })}
    </Row>
  );
}

// ───────────────────────── Expanded metric card ─────────────────────────

function MetricCard({
  id,
  label,
  value,
  unit,
  sub,
  progress,
  onPress,
  accessibilityLabel,
  action,
  empty,
  footer,
  style,
}: {
  id: WidgetId;
  label: string;
  value: string;
  unit?: string;
  sub?: string;
  progress?: number | null;
  onPress: () => void;
  accessibilityLabel: string;
  action?: ReactNode;
  empty?: ReactNode;
  footer?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const color = useWidgetTint(id);
  return (
    <WidgetCard id={id} title={label} right={action} onPress={onPress} accessibilityLabel={accessibilityLabel} gap={space.sm} style={style}>
      {empty ?? (
        <>
          <Text variant="metric" tabular numberOfLines={1}>
            {value}
            {unit ? (
              <Text variant="small" tone="muted">
                {' '}
                {unit}
              </Text>
            ) : null}
          </Text>
          {progress != null && <ProgressBar value={progress} color={color} height={5} />}
          {sub && (
            <Text variant="caption" tone="muted" numberOfLines={2}>
              {sub}
            </Text>
          )}
        </>
      )}
      {footer}
    </WidgetCard>
  );
}

// ───────────────────────── Steps ─────────────────────────

export function StepsWidget({ date, size, style }: MetricProps) {
  const prefs = usePrefs();
  const color = useWidgetTint('steps');
  const s = useSummary(date);
  const days = lastDays(date, 7);
  const week = useLive(() => (size === 'full' ? valuesFor(days, new Map([...effectiveMetric(days[0], date, 'steps', prefs.health_priority)].map(([d, v]) => [d, v.value]))) : []), [date, size, prefs.health_priority], HEALTH_TABLES);
  // The goal is optional (core/health/goals): without one the tile shows the count only.
  const goal = hasGoal(prefs.step_goal) ? prefs.step_goal : null;
  const pct = goalProgress(s.steps, goal);
  const pctText = goal != null && s.steps != null ? `${goalPercent(s.steps, goal)}% of ${goal.toLocaleString()}` : null;
  const value = s.steps == null ? '—' : Math.round(s.steps).toLocaleString();
  const open = () => router.push('/health/activity');
  const a11y = s.steps == null ? 'Steps: none recorded today. Open activity' : `Steps today ${value}${goal != null ? `, goal ${goal.toLocaleString()}` : ''}`;
  if (size === 'compact')
    return (
      <CompactTile
        id="steps"
        title="Steps"
        style={style}
        value={value}
        progress={pct}
        sub={pctText ?? (s.steps != null ? withSource([s.stepsSource], 'Today') : undefined)}
        onPress={open}
        accessibilityLabel={a11y}
        empty={s.steps == null ? { message: 'No steps logged yet', action: 'Add', onAction: () => router.push({ pathname: '/health/activity', params: { enter: '1' } }) } : undefined}
      />
    );
  return (
    <MetricCard
      id="steps"
      style={style}
      label="Steps"
      value={value}
      progress={pct}
      sub={s.steps == null ? undefined : withSource([s.stepsSource], pctText ?? 'Today · no goal set')}
      onPress={open}
      accessibilityLabel={a11y}
      empty={s.steps == null ? <WidgetEmpty title="No steps today yet" message="Log them, or connect Apple Health or Health Connect." action="Connect steps" onAction={() => router.push('/health/connections')} /> : undefined}
      footer={loggedDays(week) > 0 ? <WeekBars days={days} values={week} goal={goal} color={color} today={date} label="Steps" format={(v) => Math.round(v).toLocaleString()} /> : null}
    />
  );
}

// ───────────────────────── Water ─────────────────────────

export function WaterWidget({ date, size, style }: MetricProps) {
  const prefs = usePrefs();
  const color = useWidgetTint('water');
  const s = useSummary(date);
  const days = lastDays(date, 7);
  const week = useLive(() => (size === 'full' ? valuesFor(days, waterTotals(days[0], date)) : []), [date, size], HEALTH_TABLES);
  const fmt = (ml: number) => formatFluid(ml, prefs.unit_fluid);
  // The goal is optional (core/health/goals): without one the tile shows the amount only.
  const goal = hasGoal(prefs.water_goal_ml) ? prefs.water_goal_ml : null;
  const progress = goalProgress(s.waterMl, goal);
  const a11y = `Water today ${fmt(s.waterMl)}${goal != null ? `, goal ${fmt(goal)}` : ', no goal set'}`;
  const open = () => router.push('/health/water');
  if (size === 'compact')
    return (
      <CompactTile
        id="water"
        title="Water"
        style={style}
        value={fmt(s.waterMl)}
        progress={progress}
        sub={goal != null ? `of ${fmt(goal)}` : 'No daily goal'}
        onPress={open}
        accessibilityLabel={a11y}
        footer={<ContainerButtons date={date} max={2} short />}
      />
    );
  return (
    <MetricCard
      id="water"
      style={style}
      label="Water"
      value={fmt(s.waterMl)}
      progress={progress}
      sub={withSource(s.waterSources, goal != null ? `Goal ${fmt(goal)}` : 'No daily goal')}
      onPress={open}
      accessibilityLabel={a11y}
      footer={
        <>
          <ContainerButtons date={date} max={4} />
          {loggedDays(week) > 0 ? <WeekBars days={days} values={week} goal={goal} color={color} today={date} label="Water" format={fmt} /> : null}
        </>
      }
    />
  );
}

// ───────────────────────── Sleep ─────────────────────────

export function SleepWidget({ date, size, style }: MetricProps) {
  const prefs = usePrefs();
  const color = useWidgetTint('sleep');
  const s = useSummary(date);
  const days = lastDays(date, 7);
  const week = useLive(() => (size === 'full' ? valuesFor(days, new Map(sleepNights(days[0], date, prefs.health_priority).map((n) => [n.date, n.durationMin]))) : []), [date, size, prefs.health_priority], HEALTH_TABLES);
  const progress = s.sleepMin != null && prefs.sleep_goal_min ? s.sleepMin / prefs.sleep_goal_min : null;
  const value = s.sleepMin == null ? '—' : formatMinutes(s.sleepMin);
  const open = () => router.push('/health/sleep');
  const a11y = s.sleepMin == null ? 'Sleep: not logged for last night. Open sleep' : `Sleep last night ${value}, goal ${formatMinutes(prefs.sleep_goal_min)}`;
  if (size === 'compact')
    return (
      <CompactTile
        id="sleep"
        title="Sleep"
        style={style}
        value={value}
        progress={progress}
        sub={`Goal ${formatMinutes(prefs.sleep_goal_min)}`}
        onPress={open}
        accessibilityLabel={a11y}
        empty={s.sleepMin == null ? { message: 'No sleep logged yet', action: 'Add', onAction: open } : undefined}
      />
    );
  return (
    <MetricCard
      id="sleep"
      style={style}
      label="Sleep"
      value={value}
      progress={progress}
      sub={s.sleepMin == null ? undefined : withSource(s.sleepSources, `Goal ${formatMinutes(prefs.sleep_goal_min)}`)}
      onPress={open}
      accessibilityLabel={a11y}
      empty={s.sleepMin == null ? <WidgetEmpty title="Last night isn’t logged" message="Add bedtime and wake time, or import from a tracker." action="Log sleep" onAction={open} /> : undefined}
      footer={loggedDays(week) > 0 ? <WeekBars days={days} values={week} goal={prefs.sleep_goal_min} color={color} today={date} label="Sleep" format={formatMinutes} /> : null}
    />
  );
}

// ───────────────────────── Body weight ─────────────────────────

/** A sparkline as wide as its tile (measured), for the compact weight tile. */
function FitSparkline({ values, color }: { values: number[]; color: string }) {
  const [w, setW] = useState(0);
  return (
    <View onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))} style={{ height: 32 }} accessible={false} importantForAccessibility="no-hide-descendants">
      {w > 0 && <Sparkline values={values} width={w} height={32} color={color} />}
    </View>
  );
}

/**
 * Body weight: the latest weigh-in and the trend. The "+" logs today's weigh-in in one tap (the
 * weigh-in sheet, set to today); the rest of the tile opens the Weight screen.
 */
export function BodyWeightWidget({ date, size, style }: MetricProps) {
  const prefs = usePrefs();
  const color = useWidgetTint('body_weight');
  const s = useSummary(date);
  const [log, setLog] = useState(false);
  const u = prefs.unit_weight;
  const add = <IconButton name="add-circle" color={color} size={26} box={TILE_ACTION_BOX} label="Log today’s weight" onPress={() => setLog(true)} />;
  const month = useLive(() => weighIns(addDays(date, -29), date).map((w) => w.kg), [date], ['body_measurements']);
  // The line is the smoothed trend (the "Trend 84.8 kg" figure), not the raw day-to-day swings.
  const trendLine = useLive(() => weightTrendThrough(date).filter((p) => p.date >= addDays(date, -29)).map((p) => p.trend), [date], ['body_measurements']);
  const value = s.weightKg == null ? '—' : trimNumber(fromKg(s.weightKg, u), 1);
  const trend = s.trendKg != null ? `Trend ${trimNumber(fromKg(s.trendKg, u), 1)} ${u} (est.)` : 'Latest weigh-in';
  const open = () => router.push('/body/weight');
  const a11y = s.weightKg == null ? 'Body weight: no weigh-ins yet. Open weight' : `Body weight ${value} ${u}. ${trend}`;
  const sheet = <WeightSheet visible={log} onClose={() => setLog(false)} date={date} />;
  if (size === 'compact')
    return (
      <>
        <CompactTile
          id="body_weight"
          title="Weight"
          style={style}
          value={value}
          unit={s.weightKg == null ? undefined : u}
          sub={trend}
          onPress={open}
          accessibilityLabel={`${a11y}. Opens the weight screen`}
          action={s.weightKg == null ? undefined : add}
          empty={s.weightKg == null ? { message: 'No weigh-ins yet', action: 'Add', onAction: () => setLog(true) } : undefined}
        >
          {month.length > 2 && trendLine.length > 2 ? <FitSparkline values={trendLine} color={color} /> : null}
        </CompactTile>
        {sheet}
      </>
    );
  return (
    <>
      <MetricCard
        id="body_weight"
        style={style}
        label="Body weight"
        value={value}
        unit={s.weightKg == null ? undefined : u}
        sub={s.weightKg == null ? undefined : withSource([s.weightSource], trend)}
        onPress={open}
        accessibilityLabel={`${a11y}. Opens the weight screen`}
        action={s.weightKg == null ? undefined : add}
        empty={s.weightKg == null ? <WidgetEmpty title="No weigh-ins yet" message="Weigh in a few times a week; the trend smooths out daily swings." action="Log weight" onAction={() => setLog(true)} /> : undefined}
        footer={
          month.length > 1 ? (
            <Stack gap={2}>
              <Sparkline values={trendLine.length > 1 ? trendLine : month} width={260} height={40} color={color} />
              <Text variant="caption" tone="faint">
                {month.length} weigh-ins in the last 30 days
              </Text>
            </Stack>
          ) : null
        }
      />
      {sheet}
    </>
  );
}

// ───────────────────────── Daily snapshot ─────────────────────────

function Tile({ icon, color, label, value, sub, progress, onPress, action }: { icon: IconName; color: string; label: string; value: string; sub?: string; progress?: number | null; onPress?: () => void; action?: ReactNode }) {
  const { c, ui } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${value}${sub ? `, ${sub}` : ''}`}
      style={({ pressed }) => ({ flex: 1, minWidth: 0, backgroundColor: c.surface2, borderRadius: Math.max(4, ui.cardRadius - 4), padding: space.md, gap: 6, opacity: pressed ? 0.85 : 1 })}
      {...insetFocus}
    >
      <Row justify="space-between" style={{ minHeight: 28 }}>
        <Row gap={8} style={{ flexShrink: 1, minWidth: 0 }}>
          <IconTile icon={icon} color={color} size={28} iconSize={16} />
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {label}
          </Text>
        </Row>
        {action}
      </Row>
      <Text variant="h2" tabular numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {progress != null ? <ProgressBar value={progress} height={4} color={color} /> : null}
      {sub ? (
        <Text variant="caption" tone="faint" numberOfLines={2}>
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function QuickStatsWidget({ date, style }: { date: DayKey; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const s = useSummary(date);
  const u = prefs.unit_weight;
  return (
    <WidgetCard id="quick_stats" title="Today" style={style}>
      <Stack gap={space.sm}>
        <Row gap={space.sm} align="stretch">
          <Tile
            icon="footsteps-outline"
            color={c.category.cardio}
            label="Steps"
            value={s.steps == null ? '—' : Math.round(s.steps).toLocaleString()}
            progress={goalProgress(s.steps, prefs.step_goal)}
            sub={s.steps == null ? 'Not logged yet' : withSource([s.stepsSource], hasGoal(prefs.step_goal) ? `Goal ${prefs.step_goal.toLocaleString()}` : 'No goal set')}
            onPress={() => router.push('/health/activity')}
          />
          <Tile
            icon="moon-outline"
            color={c.category.mobility}
            label="Sleep"
            value={s.sleepMin == null ? '—' : formatMinutes(s.sleepMin)}
            progress={s.sleepMin != null && prefs.sleep_goal_min ? s.sleepMin / prefs.sleep_goal_min : null}
            sub={s.sleepMin == null ? 'Not logged yet' : withSource(s.sleepSources, `Goal ${formatMinutes(prefs.sleep_goal_min)}`)}
            onPress={() => router.push('/health/sleep')}
          />
        </Row>
        <Row gap={space.sm} align="stretch">
          <Tile
            icon="water-outline"
            color={c.info}
            label="Water"
            value={formatFluid(s.waterMl, prefs.unit_fluid)}
            progress={goalProgress(s.waterMl, prefs.water_goal_ml)}
            sub={withSource(s.waterSources, hasGoal(prefs.water_goal_ml) ? `Goal ${formatFluid(prefs.water_goal_ml, prefs.unit_fluid)}` : 'No goal set')}
            onPress={() => router.push('/health/water')}
            action={<AddGlass date={date} />}
          />
          <Tile
            icon="scale-outline"
            color={c.category.hypertrophy}
            label="Weight"
            value={s.weightKg == null ? '—' : `${trimNumber(fromKg(s.weightKg, u), 1)} ${u}`}
            sub={s.weightKg == null ? 'No weigh-ins yet' : withSource([s.weightSource], s.trendKg != null ? `Trend ${trimNumber(fromKg(s.trendKg, u), 1)} ${u} (est.)` : 'Latest')}
            onPress={() => router.push('/body/weight')}
          />
        </Row>
      </Stack>
    </WidgetCard>
  );
}

// ───────────────────────── Readiness ─────────────────────────

/** Expanded: the full readiness card. Compact: the score and what it means. */
export function ReadinessWidget({ date, size, style }: { date: DayKey; size: WidgetSize; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const r = useReadiness(date);
  if (size === 'full') return <ReadinessCard date={date} maxReasons={4} showCta />;
  const open = () => router.push('/health/recovery');
  if (r.score == null) return <CompactTile id="readiness" title="Readiness" style={style} onPress={open} accessibilityLabel="Readiness: no estimate yet. Open recovery to check in" empty={{ message: 'No estimate yet', action: 'Check in', onAction: open, icon: 'pulse-outline' }} />;
  const band = readinessBand(r.score, c);
  const conf = r.confidence === 'high' ? 'high confidence' : r.confidence === 'medium' ? 'medium confidence' : r.confidence === 'low' ? 'low confidence' : null;
  return (
    <CompactTile
      id="readiness"
      title="Readiness"
      style={style}
      value={String(r.score)}
      unit="/ 100"
      progress={r.score / 100}
      progressColor={band.color}
      sub={[band.label, conf].filter(Boolean).join(' · ')}
      onPress={open}
      accessibilityLabel={`Readiness ${r.score} out of 100, ${band.label}${conf ? `, ${conf}` : ''}. An estimate, not medical advice. Open recovery details`}
    />
  );
}

// ───────────────────────── Habits ─────────────────────────

export function HabitsWidget({ date, size, style }: { date: DayKey; size: WidgetSize; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const all = useLive(() => habitsForDay(date), [date], ['habits', 'habit_logs']);
  const items = all.filter((h) => h.scheduled);
  const done = items.filter((h) => h.done).length;
  const open = () => router.push('/health/habits');
  if (size === 'compact') {
    if (!all.length) return <CompactTile id="habits" style={style} onPress={open} accessibilityLabel="Habits: none yet. Add a habit" empty={{ message: 'No habits yet', action: 'Add', onAction: open }} />;
    if (!items.length) return <CompactTile id="habits" style={style} onPress={open} accessibilityLabel="Habits: none due today" empty={{ message: 'None due today' }} />;
    const next = items.find((h) => !h.done);
    return (
      <CompactTile
        id="habits"
        style={style}
        value={`${done}/${items.length}`}
        unit="done"
        progress={done / items.length}
        sub={next ? `Next: ${next.habit.name}` : 'All done today'}
        onPress={open}
        accessibilityLabel={`Habits: ${done} of ${items.length} done today${next ? `. Next: ${next.habit.name}` : ''}. Open habits`}
      />
    );
  }
  if (!all.length)
    return (
      <WidgetCard id="habits" style={style}>
        <WidgetEmpty title="No habits yet" message="Track small daily actions, like stretching or reading, and build streaks." action="Add a habit" onAction={open} />
      </WidgetCard>
    );
  if (!items.length)
    return (
      <WidgetCard id="habits" action="All" onAction={open} style={style}>
        <WidgetEmpty title="No habits due today" message="Your habits are scheduled for other days." />
      </WidgetCard>
    );
  return (
    <WidgetCard
      id="habits"
      title={`Habits · ${done}/${items.length}`}
      action="All"
      onAction={open}
      right={done === items.length ? <IconTile icon="checkmark" color={c.success} size={22} iconSize={14} /> : undefined}
      flush
      style={style}
    >
      {items.slice(0, 6).map((h, i) => (
        <View key={h.habit.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
          <HabitRow item={h} date={date} />
        </View>
      ))}
    </WidgetCard>
  );
}

// ───────────────────────── Supplements ─────────────────────────

export function SupplementsWidget({ date, size, style }: { date: DayKey; size: WidgetSize; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const all = useLive(() => supplementsForDay(date), [date], ['supplements', 'supplement_logs']);
  const due = all.filter((s) => s.scheduled);
  const open = () => router.push('/health/supplements');
  const taken = due.reduce((a, s) => a + Math.min(s.taken, s.due), 0);
  const total = due.reduce((a, s) => a + s.due, 0);
  const nextUp = due.find((s) => s.taken < s.due);
  if (size === 'compact') {
    if (!all.length) return <CompactTile id="supplements" style={style} onPress={open} accessibilityLabel="Supplements: none added. Add supplements" empty={{ message: 'None added yet', action: 'Add', onAction: open }} />;
    if (!due.length) return <CompactTile id="supplements" style={style} onPress={open} accessibilityLabel="Supplements: nothing due today" empty={{ message: 'Nothing due today' }} />;
    return (
      <CompactTile
        id="supplements"
        style={style}
        value={`${taken}/${total}`}
        unit="taken"
        progress={total ? taken / total : 0}
        sub={nextUp ? `Next: ${nextUp.supplement.name}` : 'All doses taken'}
        onPress={open}
        accessibilityLabel={`Supplements: ${taken} of ${total} doses taken today${nextUp ? `. Next: ${nextUp.supplement.name}` : ''}. Open supplements`}
        action={
          nextUp ? (
            <IconButton
              name="checkmark-circle"
              color={c.category.mobility}
              size={26}
              box={TILE_ACTION_BOX}
              label={`Log a ${nextUp.supplement.name} dose`}
              onPress={() => {
                logSupplement(nextUp.supplement.id, date);
                haptic('success');
              }}
            />
          ) : undefined
        }
      />
    );
  }
  if (!all.length)
    return (
      <WidgetCard id="supplements" style={style}>
        <WidgetEmpty title="No supplements added" message="Add what you take and check doses off each day." action="Add supplements" onAction={open} />
      </WidgetCard>
    );
  if (!due.length)
    return (
      <WidgetCard id="supplements" action="All" onAction={open} style={style}>
        <WidgetEmpty title="Nothing due today" message="None of your supplements are scheduled for today." />
      </WidgetCard>
    );
  return (
    <WidgetCard id="supplements" title={`Supplements · ${taken}/${total}`} action="All" onAction={open} flush style={style}>
      {due.map((s, i) => (
        <View key={s.supplement.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
          <SupplementRow item={s} date={date} />
        </View>
      ))}
    </WidgetCard>
  );
}
