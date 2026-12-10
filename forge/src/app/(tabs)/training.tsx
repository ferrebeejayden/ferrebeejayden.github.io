/**
 * Training hub. Order of importance: today's workout (start it), the start/build actions, this
 * week (calendar, numbers, plan and what's next), the first saved workouts, then one list of
 * library destinations (plans, exercises, history, records, progress, gyms).
 * Phones stack one column; tablets put the week beside workouts and the library; desktop keeps
 * today, workouts and the library in the main column, and the actions and the month at the side.
 */
import { router } from 'expo-router';
import { View } from 'react-native';

import { sessionTotals } from '@/db/repos/sessions';
import { listTemplates } from '@/db/repos/templates';
import { ActionBar, HubHeader, InfoSection, TileRow, type BarAction } from '@/features/settings/ui';
import { BUILD_PLAN_HREF } from '@/features/training/PlanCard';
import { newWorkout, SavedWorkouts } from '@/features/training/SavedWorkouts';
import { TodayWorkoutCard } from '@/features/training/TodayWorkoutCard';
import { WeekSection } from '@/features/training/WeekSection';
import { TutorialAnchor, tutorialAnchor } from '@/features/tutorial/anchors';
import { startEmptyFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { Group, Screen, Split } from '@/ui/layout';
import { Row } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const SIDE_WIDTH = 340;

function Library() {
  const { c } = useTheme();
  const count = useLive(() => sessionTotals().count, [], ['workout_sessions']);
  return (
    <InfoSection title="Library">
      <Group>
        <TileRow dense icon="map-outline" color={c.category.mobility} title="Training plans" subtitle="Ready-made and your own" onPress={() => router.push('/plans')} />
        <TileRow dense icon="library-outline" color={c.accent} title="Exercise library" subtitle="How-to, muscles and your history" onPress={() => router.push('/exercises')} />
        <TileRow
          dense
          icon="time-outline"
          color={c.category.cardio}
          title="Workout history"
          subtitle={count ? `${count.toLocaleString()} workout${count === 1 ? '' : 's'} logged` : 'Every workout you log'}
          onPress={() => router.push('/history')}
        />
        <TileRow dense icon="trophy-outline" color={c.gold} title="Personal records" subtitle="Best weights, reps and volume" onPress={() => router.push('/progress/records')} />
        <TileRow dense icon="body-outline" color={c.category.cardio} title="Muscle map" subtitle="Sets and records per muscle" onPress={() => router.push('/progress/muscles')} />
        <TileRow dense icon="stats-chart-outline" color={c.category.hypertrophy} title="Progress" subtitle="Strength, volume and recovery" onPress={() => router.push('/progress')} />
        <TileRow dense icon="business-outline" color={c.category.strength} title="Gyms & equipment" subtitle="Machine settings, plates and bars" onPress={() => router.push('/gyms')} />
      </Group>
    </InfoSection>
  );
}

export default function Training() {
  const { c } = useTheme();
  const { bp } = useBreakpoint();
  const templates = useLive(listTemplates, [], ['workout_templates']);
  const phone = bp === 'phone';
  const desktop = bp === 'desktop';

  const actions: BarAction[] = [
    { key: 'free', label: 'Freestyle workout', icon: 'flash-outline', color: c.accent, onPress: startEmptyFlow, accessibilityHint: 'Start now and add exercises as you go' },
    { key: 'build', label: 'Build a workout', icon: 'construct-outline', color: c.category.strength, onPress: newWorkout, accessibilityHint: 'Pick exercises, sets and rest, and save it' },
    { key: 'plan', label: 'Build a plan', icon: 'git-network-outline', color: c.category.mobility, onPress: () => router.push(BUILD_PLAN_HREF), accessibilityHint: 'Schedule workouts across the weeks', anchor: tutorialAnchor('training.createPlan') },
  ];
  const header = <TutorialAnchor id="training.main"><HubHeader title="Training" /></TutorialAnchor>;
  const today = <TodayWorkoutCard hideShortcuts detail={desktop} />;
  const bar = <ActionBar actions={actions} />;
  const week = <WeekSection collapsible={phone} templates={templates} />;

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
              <SavedWorkouts />
              <Library />
            </>
          }
          side={
            <>
              {bar}
              {week}
            </>
          }
        />
      ) : phone ? (
        <>
          {today}
          {bar}
          {week}
          <SavedWorkouts />
          <Library />
        </>
      ) : (
        <>
          {today}
          {bar}
          <Row gap={space.lg} align="flex-start">
            <View style={{ flex: 1, minWidth: 0 }}>{week}</View>
            <View style={{ flex: 1, minWidth: 0, gap: space.md }}>
              <SavedWorkouts />
              <Library />
            </View>
          </Row>
        </>
      )}
    </Screen>
  );
}
