/**
 * Health hub. One "Today" card: readiness on top, then a dense row per metric (steps, sleep,
 * water with a quick add, weight with its 30-day trend, resting heart rate when logged). Then
 * today's habits and supplements, and one list of the other health screens. Health
 * connections sit in the header. Desktop and tablets put the list beside the day.
 */
import { router, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { addDays, today } from '@/core/dates';
import { quickAddMl } from '@/core/health/hydration';
import { displayWeight, fromKg } from '@/core/units';
import { weightTrendThrough } from '@/db/repos/body';
import { habitsForDay, HEALTH_TABLES, supplementsForDay, todaySummary } from '@/db/repos/health';
import { WeightSheet } from '@/features/body/WeightSheet';
import { MetricRow, useMetricColors } from '@/features/health/dashboard';
import { formatDelta } from '@/features/health/format';
import { HabitRow, HabitSheet } from '@/features/health/HabitParts';
import { HEALTH_METRIC_META, type HealthMetric } from '@/features/health/metrics';
import { ReadinessRow } from '@/features/health/ReadinessCard';
import { healthTiles, loggedTodayText } from '@/features/health/summary';
import { SupplementRow } from '@/features/health/SupplementParts';
import { addWater } from '@/features/health/WaterQuickAdd';
import { HubHeader, InfoSection, ResponsiveSplit, TileRow } from '@/features/settings/ui';
import { TutorialAnchor } from '@/features/tutorial/anchors';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { maybeAutoSync } from '@/services/health';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, IconButton, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

/** Where each "Today" row goes. Weight with nothing logged opens the weigh-in sheet instead. */
const TILE_HREF: Partial<Record<HealthMetric, Href>> = {
  steps: '/health/activity',
  sleep: '/health/sleep',
  water: '/health/water',
  weight: '/body/weight',
  heart: '/health/recovery',
};

/** Health screens not already opened from a Today row (steps, sleep, water, weight). */
const MORE: { metric: HealthMetric; title?: string; subtitle: string; href: Href }[] = [
  { metric: 'cardio', subtitle: 'Runs, rides, walks and more', href: '/health/cardio' },
  { metric: 'recovery', title: 'Recovery check-in', subtitle: 'Soreness, stress, energy, heart rate', href: '/health/recovery' },
  { metric: 'body', title: 'Body & measurements', subtitle: 'Weight trend, body fat, tape', href: '/body' },
  { metric: 'photos', subtitle: 'Private photos to compare', href: '/body/photos' },
  { metric: 'habits', subtitle: 'Daily habits and streaks', href: '/health/habits' },
  { metric: 'supplements', subtitle: 'What you take and when', href: '/health/supplements' },
  { metric: 'import', subtitle: 'Weight, sleep, steps (CSV)', href: '/health/import' },
];

export default function HealthTab() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const colors = useMetricColors();
  const t = today();
  const [weightOpen, setWeightOpen] = useState(false);
  const [habitOpen, setHabitOpen] = useState(false);
  const s = useLive(() => todaySummary(t), [t], HEALTH_TABLES);
  const habits = useLive(() => habitsForDay(t), [t], ['habits', 'habit_logs']);
  const supps = useLive(() => supplementsForDay(t).filter((x) => x.scheduled), [t], ['supplements', 'supplement_logs']);
  const spark = useLive(
    () => {
      const tr = weightTrendThrough(t).filter((p) => p.date >= addDays(t, -29));
      return tr.length > 7 ? tr[tr.length - 1].trend - tr[0].trend : null;
    },
    [t],
    ['body_measurements'],
  );

  useEffect(() => {
    void maybeAutoSync();
  }, []);

  const u = prefs.unit_weight;
  const scheduledHabits = habits.filter((h) => h.scheduled);
  const doneHabits = scheduledHabits.filter((h) => h.done).length;
  // Habits have their own section below, so the Today card shows the body metrics only.
  const tiles = healthTiles(s, prefs).filter((x) => x.key !== 'habits');
  const change = spark == null ? null : formatDelta(fromKg(spark, u), u);
  const quick = quickAddMl(prefs.unit_fluid)[0];

  const openTile = (key: HealthMetric, empty: boolean) => {
    if (key === 'weight' && empty) return setWeightOpen(true);
    const href = TILE_HREF[key];
    if (href) router.push(href);
  };

  const todayCard = (
    <InfoSection title="Today" hint={loggedTodayText(tiles)}>
      <Card padded={false} style={{ overflow: 'hidden' }}>
        <ReadinessRow />
        {tiles.map((tile) => {
          const weightTrend = tile.key === 'weight' && !tile.empty && change;
          return (
            <MetricRowWithDivider key={tile.key}>
              <MetricRow
                metric={tile.key}
                label={tile.label}
                value={tile.value}
                unit={tile.unit}
                progress={tile.progress}
                caption={weightTrend && s.trendKg != null ? `${change} in 30 days · trend ${displayWeight(s.trendKg, u, 1)} ${u}` : tile.caption}
                emptyText={tile.key === 'weight' ? 'Log weight' : 'Not logged'}
                accessibilityLabel={weightTrend ? `${tile.accessibilityLabel}, ${change} in 30 days` : tile.accessibilityLabel}
                onPress={() => openTile(tile.key, tile.empty)}
                right={
                  tile.key === 'water' ? (
                    <Button title={`+ ${quick.label}`} size="sm" variant="tonal" accessibilityLabel={`Add ${quick.label} of water`} onPress={() => addWater({ amountMl: quick.ml, date: t }, prefs.unit_fluid)} />
                  ) : undefined
                }
              />
            </MetricRowWithDivider>
          );
        })}
      </Card>
    </InfoSection>
  );

  const habitsBlock = (
    <InfoSection title="Habits" action={habits.length ? 'All habits' : undefined} onAction={() => router.push('/health/habits')}>
      {habits.length ? (
        <Group>
          {scheduledHabits.slice(0, 6).map((h) => (
            <HabitRow key={h.habit.id} item={h} date={t} />
          ))}
          {!scheduledHabits.length && <ListRow dense title="Nothing scheduled today" subtitle="Enjoy the day off" />}
        </Group>
      ) : (
        <Card padded={false}>
          <EmptyState compact icon="checkmark-done-outline" title="Build a habit" message="A walk, stretching or reading, with a streak." action="New habit" onAction={() => setHabitOpen(true)} />
        </Card>
      )}
      {scheduledHabits.length > 0 && (
        <Text variant="caption" tone="muted" style={{ paddingHorizontal: 2 }}>
          {doneHabits} of {scheduledHabits.length} done today
        </Text>
      )}
    </InfoSection>
  );

  const suppsBlock = supps.length > 0 && (
    <InfoSection title="Supplements">
      <Group>
        {supps.map((x) => (
          <SupplementRow key={x.supplement.id} item={x} date={t} dense />
        ))}
      </Group>
    </InfoSection>
  );

  const more = (
    <InfoSection key="more" title="More health" style={{ marginTop: 0 }}>
      <Group>
        {MORE.map((l) => (
          <TileRow key={l.metric} dense icon={HEALTH_METRIC_META[l.metric].icon} color={colors[l.metric]} title={l.title ?? HEALTH_METRIC_META[l.metric].label} subtitle={l.subtitle} onPress={() => router.push(l.href)} />
        ))}
      </Group>
      <Text variant="caption" tone="faint" center style={{ paddingTop: 4 }}>
        Private to this device unless you sync. Not medical advice.
      </Text>
    </InfoSection>
  );

  return (
    <Screen tabBar width="wide">
      <TutorialAnchor id="health.main">
        <HubHeader title="Health" actions={<IconButton name="sync-outline" label="Health connections" color={c.text} onPress={() => router.push('/health/connections')} />} />
      </TutorialAnchor>
      <ResponsiveSplit
        main={
          <>
            {todayCard}
            {habitsBlock}
            {suppsBlock}
          </>
        }
        side={[more]}
        tabletColumns={1}
      />

      <WeightSheet visible={weightOpen} onClose={() => setWeightOpen(false)} />
      <HabitSheet visible={habitOpen} onClose={() => setHabitOpen(false)} />
    </Screen>
  );
}

/** Hairline above each metric row (the readiness row is first). */
function MetricRowWithDivider({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View>
      <View style={{ height: 1, backgroundColor: c.border, marginLeft: space.lg }} />
      {children}
    </View>
  );
}
