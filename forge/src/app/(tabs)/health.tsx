import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { addDays, today } from '@/core/dates';
import { trendWeight } from '@/core/nutrition/adaptive';
import { sourcesSummary } from '@/core/health/source';
import { formatFluid, fromKg } from '@/core/units';
import { weighIns } from '@/db/repos/body';
import { habitsForDay, HEALTH_TABLES, supplementsForDay, todaySummary } from '@/db/repos/health';
import { formatDelta, formatKg, formatSleep, formatSteps } from '@/features/health/format';
import { HabitRow, HabitSheet } from '@/features/health/HabitParts';
import { ReadinessCard } from '@/features/health/ReadinessCard';
import { SupplementRow } from '@/features/health/SupplementParts';
import { Note, withSource } from '@/features/health/ui';
import { WaterQuickAdd } from '@/features/health/WaterQuickAdd';
import { WeightSheet } from '@/features/body/WeightSheet';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { maybeAutoSync } from '@/services/health';
import { Sparkline } from '@/ui/charts';
import { Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { Card, IconButton, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const LINKS = [
  { title: 'Sleep', icon: 'moon-outline', href: '/health/sleep' },
  { title: 'Steps & activity', icon: 'footsteps-outline', href: '/health/activity' },
  { title: 'Cardio', icon: 'bicycle-outline', href: '/health/cardio' },
  { title: 'Recovery check-in', icon: 'pulse-outline', href: '/health/recovery' },
  { title: 'Water', icon: 'water-outline', href: '/health/water' },
  { title: 'Habits', icon: 'checkmark-done-outline', href: '/health/habits' },
  { title: 'Supplements', icon: 'medkit-outline', href: '/health/supplements' },
  { title: 'Body & measurements', icon: 'body-outline', href: '/body' },
  { title: 'Progress photos', icon: 'images-outline', href: '/body/photos' },
  { title: 'Health connections', icon: 'sync-outline', href: '/health/connections' },
  { title: 'Import from a file', icon: 'document-outline', href: '/health/import' },
] as const;

const compact = (n: number) => (n >= 1000 ? `${Number((n / 1000).toFixed(1))}k` : String(n));

export default function HealthTab() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const t = today();
  const [weightOpen, setWeightOpen] = useState(false);
  const [habitOpen, setHabitOpen] = useState(false);
  const s = useLive(() => todaySummary(t), [t], HEALTH_TABLES);
  const habits = useLive(() => habitsForDay(t), [t], ['habits', 'habit_logs']);
  const supps = useLive(() => supplementsForDay(t).filter((x) => x.scheduled), [t], ['supplements', 'supplement_logs']);
  const spark = useLive(
    () => {
      const w = weighIns(undefined, t);
      const tr = trendWeight(w, 0.1, t).filter((p) => p.date >= addDays(t, -29));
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
  const changeText = formatDelta(spark.change == null ? null : fromKg(spark.change, u), u);

  return (
    <Screen title="Health" tabBar right={<IconButton name="sync-outline" label="Health connections" onPress={() => router.push('/health/connections')} />}>
      <ReadinessCard />

      <Row gap={space.sm}>
        <StatTile
          subLines={2}
          label="Steps"
          value={formatSteps(s.steps)}
          sub={s.steps == null ? `Tap to add · goal ${compact(prefs.step_goal)}` : withSource([s.stepsSource], `goal ${compact(prefs.step_goal)}`)}
          onPress={() => router.push('/health/activity')}
        />
        <StatTile
          subLines={2}
          label="Sleep"
          value={formatSleep(s.sleepMin)}
          sub={s.sleepMin == null ? 'Log last night' : withSource(s.sleepSources, `goal ${formatSleep(prefs.sleep_goal_min)}`)}
          onPress={() => router.push('/health/sleep')}
        />
      </Row>
      <Row gap={space.sm}>
        <StatTile
          subLines={2}
          label="Water"
          value={formatFluid(s.waterMl, prefs.unit_fluid)}
          sub={withSource(s.waterSources, `goal ${formatFluid(prefs.water_goal_ml, prefs.unit_fluid)}`)}
          onPress={() => router.push('/health/water')}
        />
        <StatTile
          subLines={2}
          label="Weight"
          value={formatKg(s.weightKg, u)}
          sub={s.weightKg == null ? 'Tap to log' : withSource([s.weightSource], s.trendKg != null ? `trend ${formatKg(s.trendKg, u)} (est.)` : 'latest')}
          onPress={() => (s.weightKg == null ? setWeightOpen(true) : router.push('/body/weight'))}
        />
      </Row>

      {spark.values.length > 1 && (
        <Card onPress={() => router.push('/body/weight')} accessibilityLabel={`Weight trend, last 30 days, change ${changeText}`}>
          <Row justify="space-between">
            <View style={{ gap: 2 }}>
              <Text variant="overline" tone="muted">
                Weight trend · 30 days
              </Text>
              <Text variant="h3" tabular>
                {changeText}
              </Text>
            </View>
            <Sparkline values={spark.values} width={140} height={36} />
          </Row>
        </Card>
      )}

      <WaterQuickAdd onCustom={() => router.push('/health/water')} />

      {s.restingHr != null && (
        <Text variant="small" tone="muted" tabular style={{ paddingHorizontal: 2 }}>
          Resting heart rate {Math.round(s.restingHr)} bpm · {sourcesSummary([s.restingHrSource]).join('')}
        </Text>
      )}

      <Section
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
          <Card style={{ gap: space.sm }} onPress={() => setHabitOpen(true)} accessibilityLabel="Create a habit">
            <Text variant="bodyStrong">Build a habit</Text>
            <Text variant="small" tone="muted">
              Track anything daily — a walk, stretching, reading — and keep a streak going.
            </Text>
          </Card>
        )}
      </Section>

      {supps.length > 0 && (
        <Section title="Supplements" action="Manage" onAction={() => router.push('/health/supplements')}>
          <Group>
            {supps.map((x) => (
              <SupplementRow key={x.supplement.id} item={x} date={t} />
            ))}
          </Group>
        </Section>
      )}

      <Section title="More">
        <Group>
          {LINKS.map((l) => (
            <ListRow key={l.href} title={l.title} icon={l.icon} iconColor={c.accent} onPress={() => router.push(l.href)} />
          ))}
        </Group>
      </Section>

      <Note icon="lock-closed-outline">Your health data stays on this device unless you turn on account sync. Forge never sells or shares it. Estimates are for guidance only and are not medical advice.</Note>

      <WeightSheet visible={weightOpen} onClose={() => setWeightOpen(false)} />
      <HabitSheet visible={habitOpen} onClose={() => setHabitOpen(false)} />
    </Screen>
  );
}
