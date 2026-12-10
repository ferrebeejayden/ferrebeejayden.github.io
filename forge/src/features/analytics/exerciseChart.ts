/**
 * What one exercise's strength chart may draw (pure), for Progress and the exercise Charts tab.
 *
 * Numbers only compare within one load type: 20 kg per dumbbell is not 20 kg total, and a stack
 * number is not a plate weight. So a chart shows one load type at a time (the latest by default),
 * says when it changed, and lets the user pick the other. Machine weights also differ between
 * machines and gyms; the chart keeps them but warns. One exercise per chart, never several.
 */
import { formatDay, type DayKey } from '@/core/dates';
import { isMachineLoad } from '@/core/training/prs';
import { LOAD_TYPE_LABELS, type EquipmentType, type LoadType } from '@/core/types';
import type { ExercisePoint } from '@/db/repos/analytics';

export interface LoadTypeChange {
  /** First session logged with the new load type. */
  date: DayKey;
  from: LoadType;
  to: LoadType;
}

export interface ComparableSeries<P extends Pick<ExercisePoint, 'loadType' | 'date' | 'gymId' | 'equipmentId'> = ExercisePoint> {
  /** Points with the chosen load type only, oldest first. */
  points: P[];
  loadType: LoadType | null;
  /** Load types in the data, most recently used first (more than one → let the user pick). */
  loadTypes: LoadType[];
  /** Sessions left out because they were logged with another load type. */
  hidden: number;
  /** Every switch between load types, oldest first. */
  changes: LoadTypeChange[];
  /** The shown points mix machines (or, for machine work, gyms): their weights may not compare. */
  mixed: 'machines' | 'gyms' | null;
}

export function comparableSeries<P extends Pick<ExercisePoint, 'loadType' | 'date' | 'gymId' | 'equipmentId'>>(
  points: readonly P[],
  o: { equipment?: EquipmentType | null; loadType?: LoadType | null } = {},
): ComparableSeries<P> {
  if (!points.length) return { points: [], loadType: null, loadTypes: [], hidden: 0, changes: [], mixed: null };
  const changes: LoadTypeChange[] = [];
  for (let i = 1; i < points.length; i++) if (points[i].loadType !== points[i - 1].loadType) changes.push({ date: points[i].date, from: points[i - 1].loadType, to: points[i].loadType });
  const loadTypes: LoadType[] = [];
  for (let i = points.length - 1; i >= 0; i--) if (!loadTypes.includes(points[i].loadType)) loadTypes.push(points[i].loadType);
  const loadType = o.loadType && loadTypes.includes(o.loadType) ? o.loadType : loadTypes[0];
  const shown = points.filter((p) => p.loadType === loadType);
  const machines = new Set(shown.map((p) => p.equipmentId).filter(Boolean)).size;
  const gyms = new Set(shown.map((p) => p.gymId ?? '')).size;
  const mixed = machines > 1 ? 'machines' : isMachineLoad(loadType, o.equipment) && gyms > 1 ? 'gyms' : null;
  return { points: shown, loadType, loadTypes, hidden: points.length - shown.length, changes, mixed };
}

const lower = (t: LoadType) => LOAD_TYPE_LABELS[t].toLowerCase();

/** Short label for a load-type picker ("Per dumbbell", "Total"). */
export const loadTypeChoice = (t: LoadType) => LOAD_TYPE_LABELS[t].replace(/^Weight /, '').replace(/^per /, 'Per ');

/** "Logged as weight per dumbbell until 12 Mar, then total weight. Showing total weight only (4 sessions left out) so the numbers compare." */
export function loadTypeNote(s: Pick<ComparableSeries, 'changes' | 'loadType' | 'hidden'>): string | null {
  if (!s.changes.length || !s.loadType || !s.hidden) return null;
  const last = s.changes[s.changes.length - 1];
  const head = s.changes.length === 1 ? `Logged as ${lower(last.from)} until ${formatDay(last.date)}, then ${lower(last.to)}.` : `The load type changed ${s.changes.length} times (last on ${formatDay(last.date)}).`;
  return `${head} Showing ${lower(s.loadType)} only (${s.hidden} session${s.hidden === 1 ? '' : 's'} left out) so the numbers compare.`;
}

/** Warning when machine weights in the chart may not compare. */
export function mixedNote(mixed: ComparableSeries['mixed'], o: { canFilterGym?: boolean } = {}): string | null {
  if (!mixed) return null;
  const fix = o.canFilterGym === false ? '' : ' Filter by gym for like-for-like.';
  return mixed === 'machines' ? `Includes different machines, so the weights may not compare.${fix}` : `Includes more than one gym: machine weights differ between gyms.${fix}`;
}
