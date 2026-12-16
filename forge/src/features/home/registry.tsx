/** Which component draws each Home widget at each size, with a per-widget error boundary. */
import { Component, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import type { DayKey } from '@/core/dates';
import type { WidgetConfig, WidgetId } from '@/db/repos/settings';
import { useProgressionPending } from '@/features/progression/useProgression';
import { TodayWorkoutCard } from '@/features/training/TodayWorkoutCard';

import { attributeOfWidget } from './progressionWidgets';
import { WidgetCard, WidgetEmpty } from './WidgetCard';
import { effectiveSize } from './widgetMeta';
import { BodyWeightWidget, HabitsWidget, QuickStatsWidget, ReadinessWidget, SleepWidget, StepsWidget, SupplementsWidget, WaterWidget } from './widgets/HealthWidgets';
import { NutritionWidget } from './widgets/NutritionWidget';
import { AchievementsWidget, AttributeWidget, AvatarWidget, ChallengesWidget, ExerciseRanksWidget, MuscleProgressWidget, NextMilestoneWidget, XpProgressWidget } from './widgets/ProgressionWidgets';
import { AssistantWidget, CoachWidget, GoalProgressWidget, WeekSummaryWidget, WeightTrendWidget, YesterdayWidget } from './widgets/ProgressWidgets';
import { QuestsWidget } from './widgets/QuestsWidget';
import { FriendsWidget } from './widgets/SocialWidget';
import { StatusWidget } from './widgets/StatusWidget';
import { CardioWidget, PlanProgressWidget, PrsWidget, TodayWorkoutTile, UpcomingWidget, WeekWidget } from './widgets/TrainingWidgets';

export interface WidgetContext {
  date: DayKey;
  /** Readiness advice to show on today's workout (lighter session, rest…). */
  readinessHint?: string | null;
  /** Wide screens: the expanded today's workout lists its exercises. */
  detail?: boolean;
  /** Fill the grid cell (widgets in a row share its height). */
  style?: StyleProp<ViewStyle>;
}

export function renderWidget(w: Pick<WidgetConfig, 'id' | 'size'>, ctx: WidgetContext): ReactNode {
  const size = effectiveSize(w);
  const { date, style } = ctx;
  const p = { date, size, style };
  switch (w.id) {
    case 'today_workout':
      return size === 'compact' ? <TodayWorkoutTile date={date} style={style} /> : <TodayWorkoutCard readinessHint={ctx.readinessHint} showDate={false} detail={ctx.detail} style={style} />;
    case 'nutrition':
      return <NutritionWidget date={date} compact={size === 'compact'} style={style} />;
    case 'quick_stats':
      return <QuickStatsWidget date={date} style={style} />;
    case 'steps':
      return <StepsWidget {...p} />;
    case 'water':
      return <WaterWidget {...p} />;
    case 'sleep':
      return <SleepWidget {...p} />;
    case 'body_weight':
      return <BodyWeightWidget {...p} />;
    case 'readiness':
      return <ReadinessWidget {...p} />;
    case 'habits':
      return <HabitsWidget {...p} />;
    case 'supplements':
      return <SupplementsWidget {...p} />;
    case 'consistency':
      return <WeekWidget {...p} />;
    case 'plan_progress':
      return <PlanProgressWidget {...p} />;
    case 'upcoming':
      return <UpcomingWidget {...p} />;
    case 'prs':
      return <PrsWidget {...p} />;
    case 'cardio':
      return <CardioWidget {...p} />;
    case 'weight_trend':
      return <WeightTrendWidget {...p} />;
    case 'goal_progress':
      return <GoalProgressWidget {...p} />;
    case 'week_summary':
      return <WeekSummaryWidget date={date} style={style} />;
    case 'yesterday':
      return <YesterdayWidget date={date} style={style} />;
    case 'coach':
      return <CoachWidget />;
    case 'insight':
      return <AssistantWidget style={style} />;
    case 'friends':
      return <FriendsWidget style={style} />;
    case 'status':
      return <StatusWidget style={style} />;
    case 'avatar':
      return (
        <AfterProgression id={w.id} {...p}>
          <AvatarWidget {...p} />
        </AfterProgression>
      );
    case 'attr_strength':
    case 'attr_endurance':
    case 'attr_consistency':
    case 'attr_mobility':
    case 'attr_recovery':
      return (
        <AfterProgression id={w.id} {...p}>
          <AttributeWidget attribute={attributeOfWidget(w.id)!} {...p} />
        </AfterProgression>
      );
    case 'exercise_ranks':
      return (
        <AfterProgression id={w.id} {...p}>
          <ExerciseRanksWidget {...p} />
        </AfterProgression>
      );
    case 'achievements':
      return (
        <AfterProgression id={w.id} {...p}>
          <AchievementsWidget {...p} />
        </AfterProgression>
      );
    case 'next_milestone':
      return (
        <AfterProgression id={w.id} {...p}>
          <NextMilestoneWidget {...p} />
        </AfterProgression>
      );
    case 'xp_progress':
      return (
        <AfterProgression id={w.id} {...p}>
          <XpProgressWidget {...p} />
        </AfterProgression>
      );
    case 'muscle_progress':
      return <MuscleProgressWidget {...p} />;
    case 'challenges':
      return <ChallengesWidget {...p} />;
    case 'quests':
      return <QuestsWidget date={date} style={style} />;
    default:
      return null;
  }
}

/**
 * A progression widget waits for the first computation (just after Home first paints) behind
 * its plain frame, so it never flashes its "nothing yet" state.
 */
function AfterProgression({ id, size, style, children }: { id: WidgetId; size: ReturnType<typeof effectiveSize>; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  if (!useProgressionPending()) return children;
  return (
    <WidgetCard id={id} small={size === 'compact'} style={style}>
      <View style={{ minHeight: size === 'compact' ? 36 : 64 }} />
    </WidgetCard>
  );
}

/** One widget failing (bad data, a bug) shows a quiet note instead of taking Home down. */
export class WidgetBoundary extends Component<{ id: WidgetId; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.warn(`Home widget ${this.props.id} failed`, e);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <WidgetCard id={this.props.id}>
        <WidgetEmpty title="This widget couldn’t load" message="The rest of Home is fine. Try again later, or remove it in Edit Home." />
      </WidgetCard>
    );
  }
}
