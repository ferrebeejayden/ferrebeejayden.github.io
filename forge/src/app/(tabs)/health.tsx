import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { addDays, formatDay, today } from '@/core/dates';
import { fromKg } from '@/core/units';
import { weightTrendThrough } from '@/db/repos/body';
import { habitsForDay, HEALTH_TABLES, supplementsForDay, todaySummary } from '@/db/repos/health';
import { WeightSheet } from '@/features/body/WeightSheet';
import { MetricCard, useMetricColors } from '@/features/health/dashboard';
import { formatDelta } from '@/features/health/format';
import { HabitRow, HabitSheet } from '@/features/health/HabitParts';
import { HEALTH_METRIC_META, type HealthMetric } from '@/features/health/metrics';
import { ReadinessCard } from '@/features/health/ReadinessCard';
import { healthTiles, loggedTodayText } from '@/features/health/summary';
import { SupplementRow } from '@/features/health/SupplementParts';
import { Note } from '@/features/health/ui';
import { WaterQuickAdd } from '@/features/health/WaterQuickAdd';
import { InfoSection, ResponsiveSplit, RowGrid, TileRow } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { maybeAutoSync } from '@/services/health';
import { Sparkline } from '@/ui/charts';
import { FadeIn, IconTile } from '@/ui/components';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Card, IconButton, Row, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { space } from '@/ui/tokens';

/** Where each "Today" card goes. Weight with nothing logged opens the weigh-in sheet instead. */
const TILE_HREF: Partial<Record<HealthMetric, Href>> = {
  steps: '/health/activity',
  sleep: '/health/sleep',
  water: '/health/water',
  weight: '/body/weight',
  heart: '/health/recovery',
  habits: '/health/habits',
};

const EXPLORE: { metric: HealthMetric; title?: string; subtitle: string; href: Href }[] = [
  { metric: 'sleep', subtitle: 'Nights, naps and bedtime consistency', href: '/health/sleep' },
  { metric: 'steps', title: 'Steps & activity', subtitle: 'Daily steps, active energy and sources', href: '/health/activity' },
  { metric: 'cardio', subtitle: 'Runs, rides, walks and more', href: '/health/cardio' },
  { metric: 'recovery', title: 'Recovery check-in', subtitle: 'Soreness, stress, energy and heart rate', href: '/health/recovery' },
  { metric: 'water', subtitle: 'Drinks and electrolytes', href: '/health/water' },
  { metric: 'habits', subtitle: 'Daily habits and streaks', href: '/health/habits' },
  { metric: 'supplements', subtitle: 'What you take and when', href: '/health/supplements' },
  { metric: 'body', title: 'Body & measurements', subtitle: 'Weight, body fat and tape measurements', href: '/body' },
  { metric: 'photos', subtitle: 'Private photos to compare over time', href: '/body/photos' },
];

const DATA_LINKS: { metric: HealthMetric; subtitle: string; href: Href }[] = [
  { metric: 'connections', subtitle: 'Apple Health and Health Connect', href: '/health/connections' },
  { metric: 'import', subtitle: 'Weight, sleep and steps from a CSV', href: '/health/import' },
];

export default function HealthTab() {
  const prefs = usePrefs();
  const colors = useMetricColors();
  const { bp } = useBreakpoint();
  const t = today();
  const [weightOpen, setWeightOpen] = useState(false);
  const [habitOpen, setHabitOpen] = useState(false);
  const s = useLive(() => todaySummary(t), [t], HEALTH_TABLES);
  const habits = useLive(() => habitsForDay(t), [t], ['habits', 'habit_logs']);
  const supps = useLive(() => supplementsForDay(t).filter((x) => x.scheduled), [t], ['supplements', 'supplement_logs']);
  const spark = useLive(
    () => {
      const tr = weightTrendThrough(t).filter((p) => p.date >= addDays(t, -29));
      return { values: tr.map((p) => p.trend), change: tr.length > 7 ? tr[tr.length - 1].trend - tr[0].trend : null };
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
  const tiles = healthTiles(s, prefs, { scheduled: scheduledHabits.length, done: doneHabits, total: habits.length });
  const changeText = formatDelta(spark.change == null ? null : fromKg(spark.change, u), u);

  const openTile = (key: HealthMetric, empty: boolean) => {
    if (key === 'weight' && empty) return setWeightOpen(true);
    const href = TILE_HREF[key];
    if (href) router.push(href);
  };

  const main = (
    <>
      <FadeIn>
        <ReadinessCard hero />
      </FadeIn>

      <InfoSection title="Today" hint={loggedTodayText(tiles)}>
        <RowGrid cols={bp === 'desktop' ? 3 : 2}>
          {tiles.map((tile) => (
            <MetricCard
              key={tile.key}
              metric={tile.key}
              label={tile.label}
              value={tile.value}
              unit={tile.unit}
              progress={tile.progress}
              caption={tile.caption}
              emptyText={tile.key === 'weight' ? 'Log weight' : 'Not logged'}
              accessibilityLabel={tile.accessibilityLabel}
              onPress={() => openTile(tile.key, tile.empty)}
            />
          ))}
        </RowGrid>
      </InfoSection>

      <InfoSection
        title="Today's habits"
        action={habits.length ? 'All habits' : undefined}
        onAction={() => router.push('/health/habits')}
        hint={scheduledHabits.length ? `${doneHabits} of ${scheduledHabits.length} done` : undefined}
      >
        {habits.length ? (
          <Group>
            {scheduledHabits.slice(0, 6).map((h) => (
              <HabitRow key={h.habit.id} item={h} date={t} />
            ))}
            {!scheduledHabits.length && <ListRow title="Nothing scheduled today" subtitle="Enjoy the day off" />}
          </Group>
        ) : (
          <Card padded={false}>
            <EmptyState
              compact
              icon="checkmark-done-outline"
              title="Build a habit"
              message="Track anything daily, like a walk, stretching or reading, and keep a streak going."
              action="New habit"
              onAction={() => setHabitOpen(true)}
            />
          </Card>
        )}
      </InfoSection>

      {supps.length > 0 && (
        <InfoSection title="Supplements" action="Manage" onAction={() => router.push('/health/supplements')}>
          <Group>
            {supps.map((x) => (
              <SupplementRow key={x.supplement.id} item={x} date={t} />
            ))}
          </Group>
        </InfoSection>
      )}
    </>
  );

  const side = [
    <WaterQuickAdd key="water" onCustom={() => router.push('/health/water')} />,
    <Card key="trend" onPress={() => router.push('/body/weight')} accessibilityLabel={spark.values.length > 1 ? `Weight trend, last 30 days, change ${changeText}` : 'Weight trend. Open weight'} style={{ gap: space.sm }}>
      <Row justify="space-between">
        <Row gap={space.sm} style={{ flexShrink: 1 }}>
          <IconTile icon="trending-up-outline" color={colors.weight} size={32} iconSize={17} />
          <Text variant="smallStrong" tone="muted" style={{ flexShrink: 1 }}>
            Weight trend · 30 days
          </Text>
        </Row>
      </Row>
      {spark.values.length > 1 ? (
        <Row justify="space-between" align="flex-end">
          <Text variant="h2" tabular>
            {changeText}
          </Text>
          <Sparkline values={spark.values} width={140} height={40} color={colors.weight} />
        </Row>
      ) : (
        <Text variant="small" tone="muted">
          Weigh in on a few mornings and a smoothed trend appears here.
        </Text>
      )}
    </Card>,
    <InfoSection key="explore" title="Explore" style={{ marginTop: 0 }}>
      <Group>
        {EXPLORE.map((l) => (
          <TileRow key={l.metric} icon={HEALTH_METRIC_META[l.metric].icon} color={colors[l.metric]} title={l.title ?? HEALTH_METRIC_META[l.metric].label} subtitle={l.subtitle} onPress={() => router.push(l.href)} />
        ))}
      </Group>
    </InfoSection>,
    <InfoSection key="data" title="Your data" style={{ marginTop: 0 }}>
      <Group>
        {DATA_LINKS.map((l) => (
          <TileRow key={l.metric} icon={HEALTH_METRIC_META[l.metric].icon} color={colors[l.metric]} title={HEALTH_METRIC_META[l.metric].label} subtitle={l.subtitle} onPress={() => router.push(l.href)} />
        ))}
      </Group>
      <View style={{ paddingTop: space.xs }}>
        <Note icon="lock-closed-outline">Your health data stays on this device unless you turn on account sync. Forge never sells or shares it. Estimates are for guidance only and are not medical advice.</Note>
      </View>
    </InfoSection>,
  ];

  return (
    <Screen
      title="Health"
      subtitle={formatDay(t, 'long')}
      tabBar
      width="wide"
      right={<IconButton name="sync-outline" label="Health connections" onPress={() => router.push('/health/connections')} />}
    >
      <ResponsiveSplit main={main} side={side} />

      <WeightSheet visible={weightOpen} onClose={() => setWeightOpen(false)} />
      <HabitSheet visible={habitOpen} onClose={() => setHabitOpen(false)} />
    </Screen>
  );
}
