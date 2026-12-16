/**
 * Step, sleep and water goals over time (table goal_history, migration v12).
 *
 * A past day is judged against the goal that applied on that day, so lowering a goal today
 * never rewrites how earlier days count (experience, streaks, adherence). The current goal
 * still lives in `preferences`; every change made through `updatePreferences` also lands here,
 * effective from the day it was made. Before any change is recorded, the goal in
 * `preferences` applies to every day.
 */
import { today, type DayKey } from '@/core/dates';

import { GOAL_HISTORY_START, GOAL_METRICS, type GoalMetric } from '../migrations';
import { db } from '../driver';
import { ALIVE, upsert } from '../helpers';

export { GOAL_METRICS, GOAL_HISTORY_START, type GoalMetric };

/** One goal value and the first day it applied (ascending by `from`). */
export interface GoalSpan {
  from: string;
  value: number | null;
}

const goalId = (metric: GoalMetric, from: string) => `goal:${metric}:${from}`;

/** The recorded spans for a metric, oldest first. Empty when the goal was never changed. */
export function goalTimeline(metric: GoalMetric): GoalSpan[] {
  return db().all<GoalSpan>(`SELECT effective_from AS "from", value FROM goal_history WHERE metric = ? AND ${ALIVE} ORDER BY effective_from`, [metric]);
}

/**
 * The goal in force on `date` from a timeline (pure). Falls back to `current` when the timeline
 * is empty or starts after the date (history kept from a later day than the one asked about).
 */
export function goalAt(timeline: readonly GoalSpan[], date: string, current: number | null): number | null {
  let found: GoalSpan | undefined;
  for (const span of timeline) {
    if (span.from > date) break;
    found = span;
  }
  return found ? found.value : current;
}

/** The goal in force on `date`, reading the database. */
export function goalOn(metric: GoalMetric, date: DayKey | string): number | null {
  const row = db().get<{ value: number | null }>(
    `SELECT value FROM goal_history WHERE metric = ? AND effective_from <= ? AND ${ALIVE} ORDER BY effective_from DESC LIMIT 1`,
    [metric, date],
  );
  if (row) return row.value;
  const cur = db().get<Record<string, number | null>>(`SELECT ${metric} FROM preferences ORDER BY created_at LIMIT 1`);
  return cur ? (cur[metric] ?? null) : null;
}

/**
 * Records a goal change effective from `from` (default today). When nothing has been recorded
 * for the metric yet, the previous value is first kept as the goal for every earlier day, so
 * those days keep counting as they did. Several changes on one day leave the last one.
 */
export function recordGoalChange(metric: GoalMetric, value: number | null, previous: number | null, from: string = today()): void {
  const any = db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM goal_history WHERE metric = ? AND ${ALIVE}`, [metric]);
  if (!any?.n && previous != null && from > GOAL_HISTORY_START)
    upsert('goal_history', { id: goalId(metric, GOAL_HISTORY_START), metric, value: previous, effective_from: GOAL_HISTORY_START }, { emit: false });
  upsert('goal_history', { id: goalId(metric, from), metric, value, effective_from: from });
}
