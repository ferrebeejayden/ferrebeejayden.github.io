/**
 * Health widgets: the daily snapshot (steps, sleep, water, weight), single metric widgets,
 * readiness, habits and supplements. Missing values show "—" with the action that fills them.
 */
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { formatMinutes, type DayKey } from '@/core/dates';
import { formatFluid, fromKg, trimNumber } from '@/core/units';
import { habitsForDay, HEALTH_TABLES, logSupplement, supplementsForDay, todaySummary } from '@/db/repos/health';
import { WeightSheet } from '@/features/body/WeightSheet';
import { HabitRow } from '@/features/health/HabitParts';
import { ReadinessCard, readinessBand, readinessInputsUsed, useReadiness } from '@/features/health/ReadinessCard';
import { doseText, SupplementRow } from '@/features/health/SupplementParts';
import { withSource } from '@/features/health/ui';
import { addWater } from '@/features/health/WaterQuickAdd';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { Ring } from '@/ui/charts';
import { IconTile } from '@/ui/components';
import { Badge, Button, IconButton, ProgressBar, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { useWidgetTint, WidgetCard, WidgetEmpty } from '../WidgetCard';
import type { WidgetId } from '@/db/repos/settings';

const glassMl = (u: 'ml' | 'oz') => (u === 'oz' ? 236.6 : 250);

function useSummary(date: DayKey) {
  return useLive(() => todaySummary(date), [date], HEALTH_TABLES);
}

// ───────────────────────── Daily snapshot ─────────────────────────

function Tile({
  icon,
  color,
  label,
  value,
  sub,
  progress,
  onPress,
  action,
  compact,
}: {
  icon: IconName;
  color: string;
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
      {...insetFocus}
    >
      <Row justify="space-between" style={{ minHeight: compact ? 22 : 28 }}>
        <Row gap={8} style={{ flexShrink: 1, minWidth: 0 }}>
          <IconTile icon={icon} color={color} size={compact ? 22 : 28} iconSize={compact ? 13 : 16} />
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
      {progress != null ? <ProgressBar value={progress} height={4} color={color} /> : null}
      {sub && !compact ? (
        <Text variant="caption" tone="faint" numberOfLines={2}>
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function QuickStatsWidget({ date, compact }: { date: DayKey; compact?: boolean }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const s = useSummary(date);
  const u = prefs.unit_weight;
  const glass = glassMl(prefs.unit_fluid);
  const tiles = [
    <Tile
      key="steps"
      compact={compact}
      icon="footsteps-outline"
      color={c.category.cardio}
      label="Steps"
      value={s.steps == null ? '—' : Math.round(s.steps).toLocaleString()}
      progress={s.steps != null && prefs.step_goal ? s.steps / prefs.step_goal : null}
      sub={s.steps == null ? 'Log or connect steps' : withSource([s.stepsSource], `Goal ${prefs.step_goal.toLocaleString()}`)}
      onPress={() => router.push(s.steps == null ? '/health/activity' : '/health')}
    />,
    <Tile
      key="sleep"
      compact={compact}
      icon="moon-outline"
      color={c.category.mobility}
      label="Sleep"
      value={s.sleepMin == null ? '—' : formatMinutes(s.sleepMin)}
      progress={s.sleepMin != null && prefs.sleep_goal_min ? s.sleepMin / prefs.sleep_goal_min : null}
      sub={s.sleepMin == null ? 'Log last night' : withSource(s.sleepSources, `Goal ${formatMinutes(prefs.sleep_goal_min)}`)}
      onPress={() => router.push(s.sleepMin == null ? '/health/sleep' : '/health')}
    />,
    <Tile
      key="water"
      compact={compact}
      icon="water-outline"
      color={c.info}
      label="Water"
      value={formatFluid(s.waterMl, prefs.unit_fluid)}
      progress={prefs.water_goal_ml ? s.waterMl / prefs.water_goal_ml : null}
      sub={withSource(s.waterSources, `Goal ${formatFluid(prefs.water_goal_ml, prefs.unit_fluid)}`)}
      onPress={() => router.push('/health/water')}
      action={
        <IconButton
          name="add-circle"
          color={c.info}
          size={compact ? 20 : 24}
          box={compact ? 22 : 28}
          label={`Add ${formatFluid(glass, prefs.unit_fluid)} of water`}
          onPress={() => addWater({ amountMl: glass, beverage: 'water', date }, prefs.unit_fluid)}
        />
      }
    />,
    <Tile
      key="weight"
      compact={compact}
      icon="scale-outline"
      color={c.category.hypertrophy}
      label="Weight"
      value={s.weightKg == null ? '—' : `${trimNumber(fromKg(s.weightKg, u), 1)} ${u}`}
      sub={s.weightKg == null ? 'Log a weigh-in' : withSource([s.weightSource], s.trendKg != null ? `Trend ${trimNumber(fromKg(s.trendKg, u), 1)} ${u} (est.)` : 'Latest')}
      onPress={() => router.push('/body/weight')}
    />,
  ];
  if (compact)
    return (
      <Row gap={space.xs} align="stretch">
        {tiles}
      </Row>
    );
  return (
    <Stack gap={space.sm}>
      <Row gap={space.sm} align="stretch">
        {tiles[0]}
        {tiles[1]}
      </Row>
      <Row gap={space.sm} align="stretch">
        {tiles[2]}
        {tiles[3]}
      </Row>
    </Stack>
  );
}

// ───────────────────────── Single metrics ─────────────────────────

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
    </WidgetCard>
  );
}

type MetricProps = { date: DayKey; style?: StyleProp<ViewStyle> };

export function StepsWidget({ date, style }: MetricProps) {
  const prefs = usePrefs();
  const s = useSummary(date);
  const pct = s.steps != null && prefs.step_goal ? s.steps / prefs.step_goal : null;
  return (
    <MetricCard
      id="steps"
      style={style}
      label="Steps"
      value={s.steps == null ? '—' : Math.round(s.steps).toLocaleString()}
      progress={pct}
      sub={s.steps == null ? undefined : withSource([s.stepsSource], `${Math.round((pct ?? 0) * 100)}% of ${prefs.step_goal.toLocaleString()}`)}
      onPress={() => router.push('/health/activity')}
      accessibilityLabel={s.steps == null ? 'Steps: none recorded today. Open activity' : `Steps today ${Math.round(s.steps).toLocaleString()}, goal ${prefs.step_goal.toLocaleString()}`}
      empty={s.steps == null ? <WidgetEmpty title="No steps today yet" message="Log them, or connect Apple Health or Health Connect." action="Connect steps" onAction={() => router.push('/health/connections')} /> : undefined}
    />
  );
}

export function WaterWidget({ date, style }: MetricProps) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const s = useSummary(date);
  const glass = glassMl(prefs.unit_fluid);
  return (
    <MetricCard
      id="water"
      style={style}
      label="Water"
      value={formatFluid(s.waterMl, prefs.unit_fluid)}
      progress={prefs.water_goal_ml ? s.waterMl / prefs.water_goal_ml : null}
      sub={withSource(s.waterSources, `Goal ${formatFluid(prefs.water_goal_ml, prefs.unit_fluid)}`)}
      onPress={() => router.push('/health/water')}
      accessibilityLabel={`Water today ${formatFluid(s.waterMl, prefs.unit_fluid)}, goal ${formatFluid(prefs.water_goal_ml, prefs.unit_fluid)}`}
      action={
        <IconButton
          name="add-circle"
          color={c.info}
          size={26}
          box={30}
          label={`Add ${formatFluid(glass, prefs.unit_fluid)} of water`}
          onPress={() => addWater({ amountMl: glass, beverage: 'water', date }, prefs.unit_fluid)}
        />
      }
    />
  );
}

export function SleepWidget({ date, style }: MetricProps) {
  const prefs = usePrefs();
  const s = useSummary(date);
  return (
    <MetricCard
      id="sleep"
      style={style}
      label="Sleep"
      value={s.sleepMin == null ? '—' : formatMinutes(s.sleepMin)}
      progress={s.sleepMin != null && prefs.sleep_goal_min ? s.sleepMin / prefs.sleep_goal_min : null}
      sub={s.sleepMin == null ? undefined : withSource(s.sleepSources, `Goal ${formatMinutes(prefs.sleep_goal_min)}`)}
      onPress={() => router.push('/health/sleep')}
      accessibilityLabel={s.sleepMin == null ? 'Sleep: not logged for last night. Open sleep' : `Sleep last night ${formatMinutes(s.sleepMin)}`}
      empty={s.sleepMin == null ? <WidgetEmpty title="Last night isn’t logged" message="Add bedtime and wake time, or import from a tracker." action="Log sleep" onAction={() => router.push('/health/sleep')} /> : undefined}
    />
  );
}

export function BodyWeightWidget({ date, style }: MetricProps) {
  const prefs = usePrefs();
  const s = useSummary(date);
  const [log, setLog] = useState(false);
  const u = prefs.unit_weight;
  return (
    <>
      <MetricCard
        id="body_weight"
        style={style}
        label="Body weight"
        value={s.weightKg == null ? '—' : trimNumber(fromKg(s.weightKg, u), 1)}
        unit={s.weightKg == null ? undefined : u}
        sub={s.weightKg == null ? undefined : withSource([s.weightSource], s.trendKg != null ? `Trend ${trimNumber(fromKg(s.trendKg, u), 1)} ${u} (est.)` : 'Latest weigh-in')}
        onPress={() => router.push('/body/weight')}
        accessibilityLabel={s.weightKg == null ? 'Body weight: no weigh-ins yet. Open weight' : `Body weight ${trimNumber(fromKg(s.weightKg, u), 1)} ${u}`}
        empty={s.weightKg == null ? <WidgetEmpty title="No weigh-ins yet" message="Weigh in a few times a week; the trend smooths out daily swings." action="Log weight" onAction={() => setLog(true)} /> : undefined}
      />
      <WeightSheet visible={log} onClose={() => setLog(false)} />
    </>
  );
}

// ───────────────────────── Readiness ─────────────────────────

/** Expanded: the full readiness card. Compact: score, advice and what it's based on. */
export function ReadinessWidget({ date, compact }: { date: DayKey; compact?: boolean }) {
  if (!compact) return <ReadinessCard date={date} maxReasons={4} showCta />;
  return <ReadinessCompact date={date} />;
}

function ReadinessCompact({ date }: { date: DayKey }) {
  const { c } = useTheme();
  const r = useReadiness(date);
  const open = () => router.push('/health/recovery');
  if (r.score == null)
    return (
      <WidgetCard id="readiness" title="Readiness">
        <WidgetEmpty
          title={r.components.length ? 'Not enough data yet' : 'No readiness estimate yet'}
          message="A 20-second check-in (sleep, soreness, stress, energy) gives an estimate and a training suggestion."
          action="Check in"
          actionIcon="pulse-outline"
          onAction={open}
        />
      </WidgetCard>
    );
  const band = readinessBand(r.score, c);
  const used = readinessInputsUsed(r).map((u) => u.label.toLowerCase());
  const conf = r.confidence === 'high' ? 'High confidence' : r.confidence === 'medium' ? 'Medium confidence' : r.confidence === 'low' ? 'Low confidence' : null;
  return (
    <WidgetCard
      id="readiness"
      title="Readiness"
      onPress={open}
      accessibilityLabel={`Readiness ${r.score} out of 100, ${band.label}. ${r.adviceText ?? ''}. ${conf ?? ''}. Open recovery details.`}
    >
      <Row gap={space.md} align="center">
        <Ring value={r.score / 100} size={60} stroke={7} color={band.color} accessibilityLabel={`Readiness ${r.score} of 100`}>
          <Text variant="h3" tabular>
            {r.score}
          </Text>
        </Ring>
        <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
          <Text variant="overline" tone="muted">
            {band.label}
          </Text>
          <Text variant="bodyStrong" numberOfLines={2}>
            {r.adviceText}
          </Text>
          {conf && <Badge label={conf} tone={r.confidence === 'low' ? 'warning' : 'muted'} />}
        </View>
      </Row>
      {used.length > 0 && (
        <Text variant="caption" tone="muted">
          Based on {used.join(', ')} · an estimate, not medical advice
        </Text>
      )}
      {!r.signals.hasCheckin && <Button title="Check in" icon="pulse-outline" size="sm" variant="tonal" onPress={open} style={{ alignSelf: 'flex-start' }} />}
    </WidgetCard>
  );
}

// ───────────────────────── Habits ─────────────────────────

export function HabitsWidget({ date, compact }: { date: DayKey; compact?: boolean }) {
  const { c } = useTheme();
  const all = useLive(() => habitsForDay(date), [date], ['habits', 'habit_logs']);
  const items = all.filter((h) => h.scheduled);
  if (!all.length)
    return (
      <WidgetCard id="habits">
        <WidgetEmpty title="No habits yet" message="Track small daily actions, like stretching or reading, and build streaks." action="Add a habit" onAction={() => router.push('/health/habits')} />
      </WidgetCard>
    );
  if (!items.length)
    return (
      <WidgetCard id="habits" action="All" onAction={() => router.push('/health/habits')}>
        <WidgetEmpty title="No habits due today" message="Your habits are scheduled for other days." />
      </WidgetCard>
    );
  const done = items.filter((h) => h.done).length;
  return (
    <WidgetCard
      id="habits"
      title={`Habits · ${done}/${items.length}`}
      action="All"
      onAction={() => router.push('/health/habits')}
      right={done === items.length ? <IconTile icon="checkmark" color={c.success} size={22} iconSize={14} /> : undefined}
      flush
    >
      {items.slice(0, compact ? 3 : 6).map((h, i) => (
        <View key={h.habit.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
          <HabitRow item={h} date={date} />
        </View>
      ))}
    </WidgetCard>
  );
}

// ───────────────────────── Supplements ─────────────────────────

export function SupplementsWidget({ date, compact }: { date: DayKey; compact?: boolean }) {
  const { c } = useTheme();
  const all = useLive(() => supplementsForDay(date), [date], ['supplements', 'supplement_logs']);
  const due = all.filter((s) => s.scheduled);
  if (!all.length)
    return (
      <WidgetCard id="supplements">
        <WidgetEmpty title="No supplements added" message="Add what you take and check doses off each day." action="Add supplements" onAction={() => router.push('/health/supplements')} />
      </WidgetCard>
    );
  if (!due.length)
    return (
      <WidgetCard id="supplements" action="All" onAction={() => router.push('/health/supplements')}>
        <WidgetEmpty title="Nothing due today" message="None of your supplements are scheduled for today." />
      </WidgetCard>
    );
  const taken = due.reduce((a, s) => a + Math.min(s.taken, s.due), 0);
  const total = due.reduce((a, s) => a + s.due, 0);
  const nextUp = due.find((s) => s.taken < s.due);
  if (compact)
    return (
      <WidgetCard id="supplements" title={`Supplements · ${taken}/${total}`} action="All" onAction={() => router.push('/health/supplements')} gap={space.sm}>
        <ProgressBar value={total ? taken / total : 0} color={c.category.mobility} />
        {nextUp ? (
          <Row gap={space.sm}>
            <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
              <Text variant="smallStrong" numberOfLines={1}>
                Next: {nextUp.supplement.name}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {[doseText(nextUp.supplement), `${nextUp.taken}/${nextUp.due} taken`].filter(Boolean).join(' · ')}
              </Text>
            </Stack>
            <Button
              title="Take"
              icon="checkmark"
              size="sm"
              variant="tonal"
              accessibilityLabel={`Log a ${nextUp.supplement.name} dose`}
              onPress={() => {
                logSupplement(nextUp.supplement.id, date);
                haptic('success');
              }}
            />
          </Row>
        ) : (
          <Text variant="small" tone="muted">
            All doses taken today.
          </Text>
        )}
      </WidgetCard>
    );
  return (
    <WidgetCard id="supplements" title={`Supplements · ${taken}/${total}`} action="All" onAction={() => router.push('/health/supplements')} flush>
      {due.map((s, i) => (
        <View key={s.supplement.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
          <SupplementRow item={s} date={date} />
        </View>
      ))}
    </WidgetCard>
  );
}
