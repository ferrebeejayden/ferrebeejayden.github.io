/**
 * Training hub: what to do today, every day. Order of importance: the week (what's done, what's
 * next, rest days), today's workout (start, preview or edit it; a rest or recovery day says so),
 * a missed workout's choices, this week by name (1.5.1), the start/build actions, strength progress for the lifts the user
 * follows, recent workouts, and where to go next (plan, workouts, plans, exercises, history,
 * analytics; records, muscle map and gyms in one compact row).
 *
 * Phones stack one column with the week as a one-row strip (it expands to the month). Tablets
 * use two columns: today, the actions and the month on the left; progress, recent workouts and
 * the links on the right. Desktop keeps today (with its exercise list), progress, recent
 * workouts and the links (three across) in the main column, and the actions, a missed workout
 * and the month at the side.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { listTemplates } from '@/db/repos/templates';
import { ActionBar, HubHeader, type BarAction } from '@/features/settings/ui';
import { CalendarCard } from '@/features/training/CalendarCard';
import { MissedWorkoutCard } from '@/features/training/MissedWorkoutCard';
import { BUILD_PLAN_HREF } from '@/features/training/PlanCard';
import { RecentWorkouts } from '@/features/training/RecentWorkouts';
import { StrengthProgress } from '@/features/training/StrengthProgress';
import { TodayWorkoutCard } from '@/features/training/TodayWorkoutCard';
import { TrainingLinks } from '@/features/training/TrainingLinks';
import { useWeekProgress, WeekSection } from '@/features/training/WeekSection';
import { WeekSchedule } from '@/features/training/WeekSchedule';
import { useRollingPlan } from '@/features/training/useRollingPlan';
import { useToday } from '@/hooks/useToday';
import { TutorialAnchor, tutorialAnchor } from '@/features/tutorial/anchors';
import { startEmptyFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { Screen, Split } from '@/ui/layout';
import { Row } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const SIDE_WIDTH = 340;

const newWorkout = () => router.push({ pathname: '/templates/[id]', params: { id: 'new' } });

export default function Training() {
  const { c } = useTheme();
  const { bp } = useBreakpoint();
  const templates = useLive(listTemplates, [], ['workout_templates']);
  const progress = useWeekProgress();
  const phone = bp === 'phone';
  const desktop = bp === 'desktop';
  const [month, setMonth] = useState(false);
  // The week strip may not be on screen (phones with a plan), so roll the plan here as well.
  useRollingPlan(useToday());

  const actions: BarAction[] = [
    { key: 'free', label: 'Freestyle workout', icon: 'flash-outline', color: c.accent, onPress: startEmptyFlow, accessibilityHint: 'Start now and add exercises as you go' },
    { key: 'build', label: 'Build a workout', icon: 'construct-outline', color: c.category.strength, onPress: newWorkout, accessibilityHint: 'Pick exercises, sets and rest, and save it' },
    { key: 'plan', label: 'Build a plan', icon: 'git-network-outline', color: c.category.mobility, onPress: () => router.push(BUILD_PLAN_HREF), accessibilityHint: 'Schedule workouts across the weeks', anchor: tutorialAnchor('training.createPlan') },
  ];
  const header = (
    <TutorialAnchor id="training.main">
      <HubHeader title="Training" />
    </TutorialAnchor>
  );
  const today = <TodayWorkoutCard variant="training" hideShortcuts detail={desktop} progress={progress} />;
  const bar = <ActionBar actions={actions} />;
  const week = <WeekSection collapsible={phone} templates={templates} />;
  const missed = <MissedWorkoutCard />;
  const schedule = <WeekSchedule templates={templates} />;
  // Phones: one week, not two. With something planned, the week by name (Month shows the
  // calendar under it); with nothing planned, the week strip that opens the month.
  const phoneWeek = (
    <>
      <WeekSchedule templates={templates} fallback={week} calendarOpen={month} onCalendar={() => setMonth(!month)} />
      {month && <CalendarCard collapsible={false} templates={templates} />}
    </>
  );

  return (
    <Screen tabBar width="wide">
      {header}
      {desktop ? (
        <Split
          sideWidth={SIDE_WIDTH}
          gap={space.xl}
          main={
            <>
              {today}
              {schedule}
              <StrengthProgress />
              <RecentWorkouts />
              <TrainingLinks cols={3} />
            </>
          }
          side={
            <>
              {bar}
              {missed}
              {week}
            </>
          }
        />
      ) : phone ? (
        <>
          {today}
          {missed}
          {phoneWeek}
          {bar}
          <StrengthProgress />
          <RecentWorkouts />
          <TrainingLinks />
        </>
      ) : (
        <Row gap={space.lg} align="flex-start">
          <View style={{ flex: 1, minWidth: 0, gap: space.md }}>
            {today}
            {missed}
            {schedule}
            {bar}
            {week}
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: space.md }}>
            <StrengthProgress />
            <RecentWorkouts />
            <TrainingLinks />
          </View>
        </Row>
      )}
    </Screen>
  );
}
