/** Which component draws each Home widget, with a per-widget error boundary. */
import { Component, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import type { DayKey } from '@/core/dates';
import type { WidgetConfig, WidgetId } from '@/db/repos/settings';
import { TodayWorkoutCard } from '@/features/training/TodayWorkoutCard';

import { WidgetCard, WidgetEmpty } from './WidgetCard';
import { BodyWeightWidget, HabitsWidget, QuickStatsWidget, ReadinessWidget, SleepWidget, StepsWidget, SupplementsWidget, WaterWidget } from './widgets/HealthWidgets';
import { NutritionWidget } from './widgets/NutritionWidget';
import { AssistantWidget, CoachWidget, GoalProgressWidget, WeekSummaryWidget, WeightTrendWidget, YesterdayWidget } from './widgets/ProgressWidgets';
import { PlanProgressWidget, PrsWidget, UpcomingWidget, WeekWidget } from './widgets/TrainingWidgets';

export interface WidgetContext {
  date: DayKey;
  /** Readiness advice to show on today's workout (lighter session, rest…). */
  readinessHint?: string | null;
  /** Desktop hero row: today's workout shows its exercise list. */
  hero?: boolean;
  /** Fill the height of the slot (hero row). */
  style?: StyleProp<ViewStyle>;
}

export function renderWidget(w: Pick<WidgetConfig, 'id' | 'size'>, ctx: WidgetContext): ReactNode {
  const compact = w.size === 'compact';
  const { date } = ctx;
  switch (w.id) {
    case 'today_workout':
      return <TodayWorkoutCard readinessHint={ctx.readinessHint} showDate={false} compact={compact} detail={ctx.hero && !compact} style={ctx.style} />;
    case 'nutrition':
      return <NutritionWidget date={date} compact={compact} style={ctx.style} />;
    case 'quick_stats':
      return <QuickStatsWidget date={date} compact={compact} />;
    case 'steps':
      return <StepsWidget date={date} style={ctx.style} />;
    case 'water':
      return <WaterWidget date={date} style={ctx.style} />;
    case 'sleep':
      return <SleepWidget date={date} style={ctx.style} />;
    case 'body_weight':
      return <BodyWeightWidget date={date} style={ctx.style} />;
    case 'readiness':
      return <ReadinessWidget date={date} compact={compact} />;
    case 'habits':
      return <HabitsWidget date={date} compact={compact} />;
    case 'supplements':
      return <SupplementsWidget date={date} compact={compact} />;
    case 'consistency':
      return <WeekWidget date={date} compact={compact} />;
    case 'plan_progress':
      return <PlanProgressWidget date={date} compact={compact} />;
    case 'upcoming':
      return <UpcomingWidget date={date} compact={compact} />;
    case 'prs':
      return <PrsWidget date={date} compact={compact} />;
    case 'weight_trend':
      return <WeightTrendWidget date={date} compact={compact} />;
    case 'goal_progress':
      return <GoalProgressWidget date={date} compact={compact} />;
    case 'week_summary':
      return <WeekSummaryWidget date={date} compact={compact} />;
    case 'yesterday':
      return <YesterdayWidget date={date} compact={compact} />;
    case 'coach':
      return <CoachWidget />;
    case 'insight':
      return <AssistantWidget />;
    default:
      return null;
  }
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
        <WidgetEmpty title="This widget couldn’t load" message="The rest of Home is fine. Try again later, or hide it in Customize." />
      </WidgetCard>
    );
  }
}
