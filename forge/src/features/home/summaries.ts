/**
 * Small pure summaries for Home widgets. Every number shown comes from something logged:
 * a value that wasn't recorded is left out (or shown as "—"), never estimated to fill a gap.
 */
import { formatMinutes } from '@/core/dates';

export interface SummaryCell {
  key: string;
  label: string;
  value: string;
  /** Optional comparison ("of 2,300", "goal 8h"). */
  sub?: string;
}

export interface DayRecap {
  /** Workouts logged that day. */
  sessions: readonly { name: string; duration_sec: number | null }[];
  /** True when the day was a planned rest day. */
  restDay?: boolean;
  /** Calories and protein from the food log; null when no food was logged. */
  kcal: number | null;
  kcalTarget: number | null;
  protein: number | null;
  proteinTarget: number | null;
  steps: number | null;
  stepGoal?: number | null;
  sleepMin: number | null;
  waterMl: number;
  habitsDone: number;
  habitsDue: number;
}

const n = (v: number) => Math.round(v).toLocaleString('en-US');

/**
 * Cells for "Yesterday": training always (what was done, or that it was a rest day), then only
 * the measures that were actually logged. `full` adds water and habits.
 */
export function recapCells(d: DayRecap, opts: { full?: boolean; formatWater?: (ml: number) => string } = {}): SummaryCell[] {
  const cells: SummaryCell[] = [];
  const minutes = d.sessions.reduce((a, s) => a + (s.duration_sec ?? 0), 0) / 60;
  cells.push(
    d.sessions.length
      ? { key: 'training', label: d.sessions.length === 1 ? 'Workout' : 'Workouts', value: d.sessions.length === 1 ? d.sessions[0].name : `${d.sessions.length} workouts`, sub: minutes >= 1 ? formatMinutes(Math.round(minutes)) : undefined }
      : { key: 'training', label: 'Training', value: d.restDay ? 'Rest day' : 'No workout' },
  );
  if (d.kcal != null) cells.push({ key: 'kcal', label: 'Calories', value: n(d.kcal), sub: d.kcalTarget ? `of ${n(d.kcalTarget)}` : undefined });
  if (d.protein != null) cells.push({ key: 'protein', label: 'Protein', value: `${n(d.protein)} g`, sub: d.proteinTarget ? `of ${n(d.proteinTarget)} g` : undefined });
  if (d.sleepMin != null) cells.push({ key: 'sleep', label: 'Sleep', value: formatMinutes(d.sleepMin) });
  if (d.steps != null) cells.push({ key: 'steps', label: 'Steps', value: n(d.steps), sub: d.stepGoal ? `goal ${n(d.stepGoal)}` : undefined });
  if (opts.full) {
    if (d.waterMl > 0) cells.push({ key: 'water', label: 'Water', value: opts.formatWater ? opts.formatWater(d.waterMl) : `${n(d.waterMl)} ml` });
    if (d.habitsDue > 0) cells.push({ key: 'habits', label: 'Habits', value: `${d.habitsDone}/${d.habitsDue}` });
  }
  return cells;
}

/** True when nothing but the training line would show (nothing was logged at all). */
export function recapIsEmpty(d: DayRecap): boolean {
  return !d.sessions.length && d.kcal == null && d.sleepMin == null && d.steps == null && d.waterMl <= 0 && d.habitsDone === 0;
}

/** Saved workouts for picking: favourites first, then most recently used, then the user's own order. */
export function sortForPicking<T extends { favorite: number; last_used_at: number | null }>(list: readonly T[]): T[] {
  return list
    .map((t, i) => ({ t, i }))
    .sort((a, b) => Number(b.t.favorite) - Number(a.t.favorite) || (b.t.last_used_at ?? 0) - (a.t.last_used_at ?? 0) || a.i - b.i)
    .map((x) => x.t);
}

/** Planned-workout adherence as text: "9 of 12 planned workouts (75%)". */
export function adherenceText(a: { planned: number; completed: number }): string | null {
  if (!a.planned) return null;
  return `${a.completed} of ${a.planned} planned workout${a.planned === 1 ? '' : 's'} (${Math.round((a.completed / a.planned) * 100)}%)`;
}
