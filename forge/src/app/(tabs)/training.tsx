/**
 * Training dashboard: today's training, quick actions, the active training plan's week, My
 * workouts (saved workouts by collection), a teaser of the plan library, the calendar and links.
 * Phones stack one column; tablets use two-column grids; desktop splits a main column (today,
 * plan, workouts) from a side column (quick actions, consistency, calendar).
 */
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import type { ExplanationKey } from '@/core/explanations';
import { listTemplates } from '@/db/repos/templates';
import { MyWorkouts } from '@/features/myworkouts/MyWorkouts';
import { CalendarCard } from '@/features/training/CalendarCard';
import { ExplorePlans } from '@/features/training/ExplorePlans';
import { PlanSection } from '@/features/training/PlanCard';
import { QuickActions } from '@/features/training/QuickActions';
import { TodayWorkoutCard } from '@/features/training/TodayWorkoutCard';
import { ConsistencyRow, MoreLinks } from '@/features/training/TrainingExtras';
import { useLive } from '@/hooks/useLive';
import { TitleWithInfo } from '@/ui/components';
import { Screen, Split, TextAction } from '@/ui/layout';
import { IconButton, Row, Stack } from '@/ui/primitives';
import { CONTENT_WIDTHS, useBreakpoint } from '@/ui/responsive';
import { space } from '@/ui/tokens';

const SIDE_WIDTH = 340;

/** A dashboard block: heading (with optional info and action) above its content. */
function Block({ title, topic, action, onAction, actionLabel, children }: { title?: string; topic?: ExplanationKey; action?: string; onAction?: () => void; actionLabel?: string; children: ReactNode }) {
  return (
    <Stack gap={space.sm} style={{ marginTop: space.sm }}>
      {title && (
        <Row justify="space-between" style={{ paddingHorizontal: 2 }}>
          <TitleWithInfo title={title} topic={topic} />
          {action && <TextAction label={action} onPress={onAction} accessibilityLabel={actionLabel ?? `${action} · ${title}`} />}
        </Row>
      )}
      {children}
    </Stack>
  );
}

export default function Training() {
  const { bp, contentWidth } = useBreakpoint();
  const templates = useLive(listTemplates, [], ['workout_templates']);
  const phone = bp === 'phone';
  const desktop = bp === 'desktop';
  // Width of the main column on desktop decides 1–3 workout columns.
  const inner = Math.min(contentWidth, CONTENT_WIDTHS.wide) - 2 * space.xl;
  const mainWidth = desktop ? inner - SIDE_WIDTH - space.xl : inner;
  const workoutCols = phone ? 1 : mainWidth >= 980 ? 3 : mainWidth >= 560 ? 2 : 1;

  const today = (
    <Block>
      <TodayWorkoutCard />
    </Block>
  );
  const quick = (
    <Block title={desktop ? 'Quick actions' : undefined}>
      <QuickActions cols={phone || desktop ? 2 : 4} compact={phone || desktop} />
    </Block>
  );
  const plan = (
    <Block title="My training plan" topic="workout" action="All plans" actionLabel="Explore training plans" onAction={() => router.push('/plans')}>
      <PlanSection showTitles={!phone} />
    </Block>
  );
  const workouts = (
    <View style={{ marginTop: space.sm }}>
      <MyWorkouts cols={workoutCols} wrapChips={!phone} />
    </View>
  );
  const explore = (
    <Block title="Explore training plans" action="See all" onAction={() => router.push('/plans')}>
      <ExplorePlans scroll={phone} cols={desktop && mainWidth < 640 ? 2 : 4} />
    </Block>
  );
  const consistency = (
    <Block title="Consistency">
      <ConsistencyRow />
    </Block>
  );
  const calendar = (
    <Block title="Calendar">
      <CalendarCard collapsible={phone} templates={templates} />
    </Block>
  );
  const more = (
    <Block title="More">
      <MoreLinks />
    </Block>
  );

  return (
    <Screen
      tabBar
      width="wide"
      title="Training"
      right={
        <>
          <IconButton name="time-outline" label="Workout history" onPress={() => router.push('/history')} />
          <IconButton name="stats-chart-outline" label="Progress" onPress={() => router.push('/progress')} />
          <IconButton name="library-outline" label="Exercise library" onPress={() => router.push('/exercises')} />
        </>
      }
    >
      {desktop ? (
        <Split
          sideWidth={SIDE_WIDTH}
          gap={space.xl}
          main={
            <>
              {today}
              {plan}
              {workouts}
              {explore}
            </>
          }
          side={
            <>
              {quick}
              {consistency}
              {calendar}
              {more}
            </>
          }
        />
      ) : phone ? (
        <>
          {today}
          {quick}
          {plan}
          {workouts}
          {explore}
          {consistency}
          {calendar}
          {more}
        </>
      ) : (
        <>
          {today}
          {quick}
          {plan}
          {workouts}
          {explore}
          <Row gap={space.lg} align="flex-start">
            <View style={{ flex: 1, minWidth: 0 }}>{calendar}</View>
            <View style={{ flex: 1, minWidth: 0, gap: space.md }}>
              {consistency}
              {more}
            </View>
          </Row>
        </>
      )}
    </Screen>
  );
}
