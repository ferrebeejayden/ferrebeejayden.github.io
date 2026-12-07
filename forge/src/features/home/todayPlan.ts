/**
 * Today's training on Home: which state the card shows, and swapping today's planned workout
 * for another saved workout or a rest day. Only the calendar entry for that day changes; the
 * training plan definition, saved workouts and workout history are never touched.
 */
import type { DayKey } from '@/core/dates';
import { deleteScheduled, planFor, scheduleWorkout, type ScheduledWorkout } from '@/db/repos/programs';
import { update } from '@/db/helpers';

export type TodayKind = 'in_progress' | 'done' | 'planned' | 'cardio' | 'recovery' | 'rest' | 'none';

/** The state of today's card, most specific first. */
export function resolveToday(input: { hasDraft: boolean; plan: Pick<ScheduledWorkout, 'kind' | 'status' | 'template_id'> | null; sessionsToday: number }): TodayKind {
  const { hasDraft, plan, sessionsToday } = input;
  if (hasDraft) return 'in_progress';
  if (sessionsToday > 0 || plan?.status === 'completed') return 'done';
  if (!plan || plan.status === 'skipped') return 'none';
  if (plan.kind === 'workout') return plan.template_id ? 'planned' : 'none';
  if (plan.kind === 'rest') return 'rest';
  if (plan.kind === 'cardio') return 'cardio';
  return 'recovery';
}

export type TodayChoice = { kind: 'template'; templateId: string } | { kind: 'rest' };

type Snapshot = Pick<ScheduledWorkout, 'kind' | 'template_id' | 'title' | 'status'>;

/**
 * Replaces the plan for `date` with a saved workout or a rest day (creating a calendar entry
 * when nothing was planned). Returns an undo that restores exactly what was there.
 */
export function changeToday(date: DayKey, choice: TodayChoice): () => void {
  const plan = planFor(date);
  const next: Snapshot =
    choice.kind === 'rest' ? { kind: 'rest', template_id: null, title: null, status: 'planned' } : { kind: 'workout', template_id: choice.templateId, title: null, status: 'planned' };
  if (plan && plan.status !== 'completed') {
    const before: Snapshot = { kind: plan.kind, template_id: plan.template_id, title: plan.title, status: plan.status };
    update('scheduled_workouts', plan.id, { ...next });
    return () => update('scheduled_workouts', plan.id, { ...before });
  }
  const id = scheduleWorkout({ date, kind: next.kind, templateId: next.template_id });
  return () => deleteScheduled(id);
}
