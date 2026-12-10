/**
 * Plan adherence and consistency for Progress, and the planned days the coach reads (pure).
 *
 *  - classifyPlanned: each planned workout day (rest, cardio and active-recovery days never reach
 *    it) → done (completed, or any workout logged that day), missed (its day has passed; marked
 *    skipped included, as the calendar shows it) or break (in a recovery break: never missed).
 *    A moved workout is judged on its new day only (its first day is no longer planned) and is
 *    flagged, as are workouts of a plan that is no longer active. Days still to come are left
 *    out; today counts only once it is done.
 *  - adherenceByWeek / bucketAdherence: planned vs done per week (month or quarter on long ranges).
 *  - consistency: weeks with at least one workout, and the longest and current runs of them.
 */
import { addDays, MONTHS_SHORT, parseDay, startOfWeek, type DayKey } from '@/core/dates';
import type { CoachPlannedDay } from '@/core/coach/types';
import type { PlannedWorkoutRow } from '@/db/repos/analytics';

import type { BarBucket } from './progressData';

/** Statuses a moved workout can have, now (original_date) and in later versions ('rescheduled'). */
const isMoved = (r: Pick<PlannedWorkoutRow, 'status' | 'date' | 'original_date'>) => r.status === 'rescheduled' || (r.original_date != null && r.original_date !== r.date);

const inBreak = (day: DayKey, breaks: readonly { from: DayKey; to: DayKey | null }[]) => breaks.some((b) => day >= b.from && (b.to == null || day <= b.to));

export function classifyPlanned(rows: readonly PlannedWorkoutRow[], today: DayKey, breaks: readonly { from: DayKey; to: DayKey | null }[] = []): CoachPlannedDay[] {
  const out: CoachPlannedDay[] = [];
  for (const r of rows) {
    const done = r.status === 'completed' || !!r.trained;
    if (r.date > today || (r.date === today && !done)) continue;
    const status: CoachPlannedDay['status'] = done ? 'done' : inBreak(r.date, breaks) ? 'break' : 'missed';
    const day: CoachPlannedDay = { date: r.date, status, programId: r.program_id, title: r.title ?? r.template_name ?? 'Workout' };
    if (isMoved(r)) day.moved = true;
    if (!done && r.status === 'skipped') day.skipped = true;
    if (r.plan_active === 0) day.inactive = true;
    out.push(day);
  }
  return out;
}

export interface AdherenceWeek {
  /** First day of the week (or the bucket's first week). */
  key: string;
  label: string;
  /** Planned workouts whose day has passed (done + missed; moved and break days left out). */
  planned: number;
  done: number;
}

export interface Adherence {
  weeks: AdherenceWeek[];
  planned: number;
  done: number;
  missed: number;
  /** Moved to another day: counted on the new day only. */
  moved: number;
  /** Marked skipped: counted as missed, as the calendar shows them. */
  skipped: number;
  /** In a recovery break: left out of the count. */
  excused: number;
  /** done / planned, null with nothing planned. */
  pct: number | null;
}

/** Planned vs done per week from `from` to `to` (every week present, 0 when nothing was planned). */
export function adherenceByWeek(days: readonly CoachPlannedDay[], from: DayKey, to: DayKey, weekStart = 0): Adherence {
  const weeks = new Map<string, AdherenceWeek>();
  for (let w = startOfWeek(from, weekStart); w <= startOfWeek(to, weekStart); w = addDays(w, 7)) {
    const d = parseDay(w);
    weeks.set(w, { key: w, label: `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`, planned: 0, done: 0 });
  }
  let moved = 0;
  let skipped = 0;
  let excused = 0;
  for (const d of days) {
    if (d.date < from || d.date > to) continue;
    if (d.status === 'break') {
      excused++;
      continue;
    }
    const w = weeks.get(startOfWeek(d.date, weekStart));
    if (!w) continue;
    w.planned++;
    if (d.status === 'done') w.done++;
    if (d.moved) moved++;
    if (d.skipped) skipped++;
  }
  const list = [...weeks.values()];
  const planned = list.reduce((n, w) => n + w.planned, 0);
  const done = list.reduce((n, w) => n + w.done, 0);
  return { weeks: list, planned, done, missed: planned - done, moved, skipped, excused, pct: planned ? done / planned : null };
}

/** Weeks grouped like the weekly trend (by month or quarter), counts summed. */
export function bucketAdherence(weeks: readonly AdherenceWeek[], bucket: BarBucket): AdherenceWeek[] {
  if (bucket === 'week') return [...weeks];
  const groups = new Map<string, AdherenceWeek>();
  for (const w of weeks) {
    const d = parseDay(w.key);
    const q = Math.floor(d.getMonth() / 3);
    const key = bucket === 'month' ? w.key.slice(0, 7) : `${d.getFullYear()}-Q${q + 1}`;
    const label = bucket === 'month' ? (d.getMonth() === 0 ? `${MONTHS_SHORT[0]} ’${String(d.getFullYear()).slice(2)}` : MONTHS_SHORT[d.getMonth()]) : `Q${q + 1} ’${String(d.getFullYear()).slice(2)}`;
    const g = groups.get(key) ?? { key, label, planned: 0, done: 0 };
    g.planned += w.planned;
    g.done += w.done;
    groups.set(key, g);
  }
  return [...groups.values()];
}

export interface Consistency {
  /** Weeks with at least one workout, of the weeks in the range. */
  trained: number;
  total: number;
  /** Longest run of consecutive weeks with a workout. */
  longestRun: number;
  /** The run ending with the latest week (or the week before, while the latest has none yet). */
  currentRun: number;
}

/** Weeks trained from a weekly series (oldest first). `inProgress`: the last week isn't over. */
export function consistency(weeks: readonly { workouts: number }[], inProgress = true): Consistency {
  let longest = 0;
  let run = 0;
  for (const w of weeks) {
    run = w.workouts > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  let current = 0;
  let i = weeks.length - 1;
  // A week still in progress without a workout yet doesn't end the run.
  if (inProgress && i >= 0 && weeks[i].workouts === 0) i--;
  for (; i >= 0 && weeks[i].workouts > 0; i--) current++;
  return { trained: weeks.filter((w) => w.workouts > 0).length, total: weeks.length, longestRun: longest, currentRun: current };
}

/** Average minutes per timed workout for each bar (null when none had a usable length). */
export function averageMinutes(weeks: readonly { timedWorkouts?: number; timedSeconds?: number }[]): number | null {
  const n = weeks.reduce((a, w) => a + (w.timedWorkouts ?? 0), 0);
  const s = weeks.reduce((a, w) => a + (w.timedSeconds ?? 0), 0);
  return n ? s / n / 60 : null;
}
