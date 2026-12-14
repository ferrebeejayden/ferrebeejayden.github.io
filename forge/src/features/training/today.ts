/**
 * Today's training, one model for Home and the Training tab: what is planned (every session of
 * the day, in order), which one comes next, what was logged today and the card state. Home's
 * compact tile and the shared today card both read this, so they agree on days with two
 * sessions: once the first is done, both show the second as next.
 */
import type { DayKey } from '@/core/dates';
import { listSessions, type SessionSummary } from '@/db/repos/sessions';
import { resolveToday, todayPlans, type TodayKind, type TodayPlans } from '@/features/home/todayPlan';

/** Tables today's training reads (for useLive). */
export const TODAY_TABLES = ['workout_sessions', 'scheduled_workouts', 'programs', 'program_days', 'workout_templates', 'template_exercises', 'template_sets'];

export interface TodayTraining extends TodayPlans {
  /** Workouts logged today, newest first (up to 5). */
  sessions: SessionSummary[];
  kind: TodayKind;
}

/** Today's plans, today's logged workouts and the card state. */
export function todayTraining(date: DayKey, hasDraft: boolean): TodayTraining {
  const plans = todayPlans(date);
  const sessions = listSessions({ from: date, to: date, limit: 5 });
  return { ...plans, sessions, kind: resolveToday({ hasDraft, plan: plans.current, sessionsToday: sessions.length, doneEarlier: plans.doneEarlier }) };
}

/** "+1 more today: Pull" (null when nothing else is left to do today). */
export function moreTodayText(more: TodayPlans['more']): string | null {
  return more.length ? `+${more.length} more today: ${more.map((s) => s.template_name ?? s.title ?? 'Workout').join(', ')}` : null;
}
