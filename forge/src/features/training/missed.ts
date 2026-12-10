/**
 * The choices offered for a missed workout, shared by the missed-workout card and the day
 * sheet: do it today, skip it and continue with the next, or shift the plan. Nothing runs until
 * the user taps; each choice returns an undo.
 */
import { relativeDay, type DayKey } from '@/core/dates';
import { doMissedToday, shiftDaysFor, shiftPlanFrom, skipMissed, type ScheduledWorkout } from '@/db/repos/programs';
import type { IconName } from '@/ui/primitives';

type MissedRow = Pick<ScheduledWorkout, 'id' | 'date' | 'program_id' | 'title' | 'template_name'>;

export type MissedChoiceKey = 'today' | 'skip' | 'shift';

export interface MissedChoice {
  key: MissedChoiceKey;
  title: string;
  /** What happens, in one line. */
  detail: string;
  icon: IconName;
  /** The toast after it is done (with Undo). */
  done: string;
  run: () => () => void;
}

/** The workout's name as the user knows it. */
export const missedName = (r: Pick<ScheduledWorkout, 'title' | 'template_name'>) => r.template_name ?? r.title ?? 'Workout';

/** "Planned yesterday" / "Planned 3 days ago" / "Planned Tue, Dec 1". */
export function missedWhen(r: Pick<ScheduledWorkout, 'date'>, today: DayKey): string {
  const when = relativeDay(r.date, today);
  return `Planned ${/^[A-Z][a-z]{2},/.test(when) ? when : when.toLowerCase()}`;
}

/** The newest missed workout the user hasn't dismissed. */
export function latestMissed<T extends { id: string }>(missed: readonly T[], dismissed: ReadonlySet<string>): T | null {
  return missed.find((m) => !dismissed.has(m.id)) ?? null;
}

/** The choices for a missed workout ("Shift my plan" only for a workout from a training plan). */
export function missedChoices(r: MissedRow, today: DayKey): MissedChoice[] {
  const name = missedName(r);
  const n = shiftDaysFor(r, today);
  const days = n === 1 ? '1 day' : `${n} days`;
  const out: MissedChoice[] = [
    { key: 'today', title: 'Do it today', detail: `${name} moves to today`, icon: 'today-outline', done: `${name} moved to today`, run: () => doMissedToday(r.id, today) },
    { key: 'skip', title: 'Skip it, continue with the next', detail: 'The rest of your plan stays as it is', icon: 'play-skip-forward-outline', done: `${name} skipped`, run: () => skipMissed(r.id) },
  ];
  if (n != null)
    out.push({
      key: 'shift',
      title: 'Shift my plan',
      detail: `${name} today, every later workout ${days} later`,
      icon: 'arrow-forward-circle-outline',
      done: `Training plan moved ${days} later`,
      run: () => shiftPlanFrom(r.id, today) ?? (() => {}),
    });
  return out;
}
