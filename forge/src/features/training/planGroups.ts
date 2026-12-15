/**
 * My training plans (/programs): the user's plans grouped by where they stand, with a short line
 * saying where each one is. Pure; the screen renders it.
 */
import { formatDay, type DayKey } from '@/core/dates';
import { planWeekLabel, programEnd, programPosition, repeats, type ProgramSummary } from '@/db/repos/programs';

export type PlanGroupKey = 'active' | 'paused' | 'draft' | 'completed' | 'archived';

export interface PlanGroup<T> {
  key: PlanGroupKey;
  title: string;
  plans: T[];
}

const TITLES: Record<PlanGroupKey, string> = { active: 'Active', paused: 'Paused', draft: 'Drafts', completed: 'Completed', archived: 'Archived' };
const ORDER: PlanGroupKey[] = ['active', 'paused', 'draft', 'completed', 'archived'];

/** Plans by group (active, paused, drafts, completed, archived), empty groups left out, list order kept. */
export function groupPlans<T extends Pick<ProgramSummary, 'status' | 'archivedAt'>>(plans: T[]): PlanGroup<T>[] {
  const by = new Map<PlanGroupKey, T[]>();
  for (const p of plans) {
    const key: PlanGroupKey = p.archivedAt ? 'archived' : p.status;
    by.set(key, [...(by.get(key) ?? []), p]);
  }
  return ORDER.filter((k) => by.has(k)).map((key) => ({ key, title: TITLES[key], plans: by.get(key)! }));
}

/** "Week 3 of 8", "Starts Mon, Dec 14", "Finished", "8 weeks" or "Not started". */
export function planWhere(p: Pick<ProgramSummary, 'status' | 'startDate' | 'cycleDays' | 'lengthWeeks' | 'scheduleMode' | 'meta'>, today: DayKey): string {
  const unit = p.scheduleMode === 'rotation' || p.cycleDays !== 7 ? 'Cycle' : 'Week';
  const units = repeats(p) ? 'repeats' : `${p.lengthWeeks} ${unit.toLowerCase()}${p.lengthWeeks === 1 ? '' : 's'}`;
  if (p.status === 'draft') return `Not started · ${units}`;
  if (p.status === 'completed') return `Completed · ${units}`;
  const pos = programPosition(p, today);
  if (p.status === 'paused') return `Paused · ${units}`;
  if (pos) return planWeekLabel(p, pos.week, unit);
  if (p.startDate && today < p.startDate) return `Starts ${formatDay(p.startDate, 'short')}`;
  const end = programEnd(p);
  return end && today > end ? 'Finished · mark it complete' : units;
}
