/**
 * Health hub. One "Today" card with the rows the user chose to show, in their order (readiness,
 * steps, sleep, water with a quick add, weight with its 30-day trend, resting heart rate when
 * logged), then today's habits and supplements if shown, and one list of the other health
 * screens (hidden items' screens move there, so nothing becomes unreachable). "Customise" sits on
 * the Today heading and health connections in the header. Desktop and tablets put the list beside
 * the day. Values you entered yourself carry no source label; imported ones are named.
 * What shows here is independent of Home (preferences.health_visible_json vs dashboard_json).
 */
import { router, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { addDays, today } from '@/core/dates';
import { isShown, visibleItems, type HealthTodayItem } from '@/core/health/prefs';
import { containerSize } from '@/core/health/prefs';
import { fromKg } from '@/core/units';
import { weightTrendThrough } from '@/db/repos/body';
import { habitsForDay, HEALTH_TABLES, sleepNights, stepsSeries, supplementsForDay, todaySummary, waterTotals } from '@/db/repos/health';
import { WeightSheet } from '@/features/body/WeightSheet';
import { HealthShortcut, MetricTile, TileGrid } from '@/features/health/MetricTile';
import { formatDelta } from '@/features/health/format';
import { HabitRow, HabitSheet } from '@/features/health/HabitParts';
import { DueNowSection } from '@/features/health/DueNow';
import { HealthDisplaySheet } from '@/features/health/HealthDisplaySheet';
import { useHealthPrefs, useWaterContainers } from '@/features/health/healthPrefs';
import { HEALTH_METRIC_META, type HealthMetric } from '@/features/health/metrics';
import { ReadinessRow } from '@/features/health/ReadinessCard';
import { healthTiles } from '@/features/health/summary';
import { SupplementRow } from '@/features/health/SupplementParts';
import { addWater } from '@/features/health/WaterQuickAdd';
import { HubHeader, InfoSection, ResponsiveSplit } from '@/features/settings/ui';
import { useBreakpoint } from '@/ui/responsive';
import { TutorialAnchor } from '@/features/tutorial/anchors';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { maybeAutoSync } from '@/services/health';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Card, IconButton, Text } from '@/ui/primitives';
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

/** A shown Today row opens these screens; a hidden one is listed under More health instead. */
const HIDDEN_LINKS: Partial<Record<HealthTodayItem, { metric: HealthMetric; title: string; short?: string; subtitle: string; href: Href }>> = {
  steps: { metric: 'steps', title: 'Steps & activity', short: 'Steps', subtitle: 'Hidden from Today · data kept', href: '/health/activity' },
  sleep: { metric: 'sleep', title: 'Sleep', subtitle: 'Hidden from Today · data kept', href: '/health/sleep' },
  water: { metric: 'water', title: 'Water', subtitle: 'Hidden from Today · data kept', href: '/health/water' },
  weight: { metric: 'weight', title: 'Weight', subtitle: 'Hidden from Today · data kept', href: '/body/weight' },
  readiness: { metric: 'recovery', title: 'Readiness', subtitle: 'Hidden from Today · data kept', href: '/health/recovery' },
};

/** Health screens not already opened from a Today row (steps, sleep, water, weight). */
const MORE: { metric: HealthMetric; title?: string; short?: string; subtitle: string; href: Href }[] = [
  { metric: 'cardio', subtitle: 'Runs, rides, walks and more', href: '/health/cardio' },
  { metric: 'mobility', subtitle: 'Stretching, yoga and mobility', href: '/health/mobility' },
  { metric: 'recovery', title: 'Recovery check-in', short: 'Check-in', subtitle: 'Soreness, stress, energy, heart rate', href: '/health/recovery' },
  { metric: 'body', title: 'Body & measurements', short: 'Body', subtitle: 'Weight trend, body fat, tape', href: '/body' },
  { metric: 'photos', short: 'Photos', subtitle: 'Private photos to compare', href: '/body/photos' },
  { metric: 'habits', subtitle: 'Daily habits and streaks', href: '/health/habits' },
  { metric: 'supplements', subtitle: 'What you take and when', href: '/health/supplements' },
  { metric: 'import', short: 'Import', subtitle: 'A CSV file or an Apple Health export', href: '/health/import' },
];

export default function HealthTab() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const { bp } = useBreakpoint();
  const t = today();
  const [weightOpen, setWeightOpen] = useState(false);
  const [habitOpen, setHabitOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const display = useHealthPrefs().display;
  const containers = useWaterContainers();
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

  // The last seven days for the tiles' bars (today last), and the weight trend for 30 days.
  const week = useLive(
    () => {
      const from = addDays(t, -6);
      const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
      const steps = new Map(stepsSeries(from, t).map((r) => [r.date, r.steps]));
      const sleep = new Map(sleepNights(from, t).map((n) => [n.date, n.durationMin || null]));
      const water = waterTotals(from, t);
      return { steps: days.map((d) => steps.get(d) ?? null), sleep: days.map((d) => sleep.get(d) ?? null), water: days.map((d) => water.get(d) || null) };
    },
    [t],
    HEALTH_TABLES,
  );
  const trend = useLive(() => weightTrendThrough(t).filter((p) => p.date >= addDays(t, -29)).map((p) => p.trend), [t], ['body_measurements']);

  useEffect(() => {
    void maybeAutoSync();
  }, []);

  const u = prefs.unit_weight;
  const scheduledHabits = habits.filter((h) => h.scheduled);
  const doneHabits = scheduledHabits.filter((h) => h.done).length;
  // Habits have their own section below, so the Today card shows the body metrics only, in the
  // user's order and without the ones they hid.
  const order = visibleItems(display);
  const tiles = healthTiles(s, prefs)
    .filter((x) => x.key !== 'habits' && order.includes(x.key as HealthTodayItem))
    .sort((a, b) => order.indexOf(a.key as HealthTodayItem) - order.indexOf(b.key as HealthTodayItem));
  const showReadiness = isShown(display, 'readiness');
  const hiddenLinks = display.hidden.map((h) => HIDDEN_LINKS[h]).filter((x): x is NonNullable<typeof x> => !!x);
  const change = spark == null ? null : formatDelta(fromKg(spark, u), u);
  const quick = containers[0] ?? null;

  const openTile = (key: HealthMetric, empty: boolean) => {
    if (key === 'weight' && empty) return setWeightOpen(true);
    // "Tap to add" means the entry, not a page with another button to find it.
    if (key === 'steps' && empty) return router.push({ pathname: '/health/activity', params: { enter: '1' } });
    if (key === 'sleep' && empty) return router.push({ pathname: '/health/sleep', params: { enter: '1' } });
    const href = TILE_HREF[key];
    if (href) router.push(href);
  };

  const goals: Partial<Record<HealthMetric, number | null>> = { steps: prefs.step_goal || null, sleep: prefs.sleep_goal_min || null, water: prefs.water_goal_ml || null };
  const tileViews = tiles.map((tile) => {
    const weightTrend = tile.key === 'weight' && !tile.empty && change;
    return (
      <MetricTile
        key={tile.key}
        metric={tile.key}
        label={tile.label}
        value={tile.value}
        unit={tile.unit}
        caption={weightTrend ? `${change} in 30 days` : tile.caption}
        emptyText={tile.key === 'weight' ? 'Log weight' : 'Not logged'}
        week={tile.key === 'steps' ? week.steps : tile.key === 'sleep' ? week.sleep : tile.key === 'water' ? week.water : undefined}
        goal={goals[tile.key] ?? null}
        line={tile.key === 'weight' ? trend : undefined}
        accessibilityLabel={weightTrend ? `${tile.accessibilityLabel}, ${change} in 30 days` : tile.accessibilityLabel}
        onPress={() => openTile(tile.key, tile.empty)}
        style={{ flex: 1, minWidth: 0 }}
        action={
          tile.key === 'water' && quick ? (
            <IconButton
              name="add"
              size={20}
              color={c.accent}
              bg={c.surface2}
              label={`Add ${quick.name.toLowerCase()}, ${containerSize(quick.ml, prefs.unit_fluid)} of water`}
              onPress={() => addWater({ amountMl: quick.ml, date: t }, prefs.unit_fluid)}
            />
          ) : undefined
        }
      />
    );
  });
  const todayCard = (
    <InfoSection title="Today" action="Customise" onAction={() => setEditOpen(true)}>
      {!tiles.length && !showReadiness ? (
        <Card padded={false}>
          <EmptyState compact icon="options-outline" title="Nothing shown here" message="You've hidden every Today item. Their screens are under More health." action="Customise" onAction={() => setEditOpen(true)} />
        </Card>
      ) : (
        <>
          {showReadiness && (
            <Card padded={false} style={{ overflow: 'hidden' }}>
              <ReadinessRow />
            </Card>
          )}
          {tileViews.length > 0 && <TileGrid cols={bp === 'desktop' ? 4 : 2}>{tileViews}</TileGrid>}
        </>
      )}
    </InfoSection>
  );

  const habitsBlock = isShown(display, 'habits') && (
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

  const suppsBlock = isShown(display, 'supplements') && supps.length > 0 && (
    <InfoSection title="Supplements">
      <Group>
        {supps.map((x) => (
          <SupplementRow key={x.supplement.id} item={x} date={t} dense />
        ))}
      </Group>
    </InfoSection>
  );

  const links = [...hiddenLinks, ...MORE];
  const more = (
    <InfoSection key="more" title="More health" style={{ marginTop: 0 }}>
      <TileGrid cols={4}>
        {links.map((l) => (
          <HealthShortcut key={l.href as string} metric={l.metric} title={l.short ?? l.title ?? HEALTH_METRIC_META[l.metric].label} onPress={() => router.push(l.href)} />
        ))}
      </TileGrid>
      <Text variant="caption" tone="faint" center style={{ paddingTop: 4 }}>
        Private to this device unless you sync. Not medical advice.
      </Text>
    </InfoSection>
  );

  return (
    <Screen tabBar width="wide">
      <TutorialAnchor id="health.main">
        <HubHeader title="Health" actions={<IconButton name="sync-outline" label="Health connections and imports" color={c.text} onPress={() => router.push('/health/connections')} />} />
      </TutorialAnchor>
      <ResponsiveSplit
        main={
          <>
            <DueNowSection />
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
      <HealthDisplaySheet visible={editOpen} onClose={() => setEditOpen(false)} />
    </Screen>
  );
}
