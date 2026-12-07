/**
 * Progress filters: the model, its date-range maths and persistence. Filters combine (AND) and
 * are saved on the device (kv, not synced) so they survive navigating away and back.
 */
import { addDays, diffDays, formatDay, parseDay, type DayKey } from '@/core/dates';
import { EQUIPMENT, EQUIPMENT_LABELS, type EquipmentType } from '@/core/types';
import type { AnalyticsFilters, FilterOptions } from '@/db/repos/analytics';
import { kvGet, kvSet } from '@/db/helpers';

export type PeriodKey = '28' | '84' | '182' | '365' | 'all' | 'custom';

export interface ProgressFilters {
  period: PeriodKey;
  /** Custom range (inclusive); only used when period = 'custom'. */
  from: DayKey | null;
  to: DayKey | null;
  gymId: string | null;
  programId: string | null;
  equipment: EquipmentType | null;
  /** Exercise family (all variations)… */
  family: string | null;
  /** …or one specific variation (takes precedence over the family). */
  exerciseId: string | null;
}

export const DEFAULT_FILTERS: ProgressFilters = { period: '84', from: null, to: null, gymId: null, programId: null, equipment: null, family: null, exerciseId: null };

export const PERIOD_OPTIONS: { value: PeriodKey; label: string }[] = [
  { value: '28', label: '4W' },
  { value: '84', label: '12W' },
  { value: '182', label: '6M' },
  { value: '365', label: '1Y' },
  { value: 'all', label: 'All' },
  { value: 'custom', label: 'Dates' },
];

export const FILTERS_KEY = 'progress.filters';

export const isDayKey = (s: unknown): s is DayKey => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = parseDay(s);
  return !Number.isNaN(d.getTime()) && `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === s;
};

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);

/** Coerces anything (old/partial/corrupt saved state) into valid filters. */
export function sanitizeFilters(raw: unknown): ProgressFilters {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const period = PERIOD_OPTIONS.some((p) => p.value === r.period) ? (r.period as PeriodKey) : DEFAULT_FILTERS.period;
  return {
    period,
    from: isDayKey(r.from) ? r.from : null,
    to: isDayKey(r.to) ? r.to : null,
    gymId: str(r.gymId),
    programId: str(r.programId),
    equipment: (EQUIPMENT as readonly string[]).includes(r.equipment as string) ? (r.equipment as EquipmentType) : null,
    family: str(r.family),
    exerciseId: str(r.exerciseId),
  };
}

export const loadFilters = (): ProgressFilters => sanitizeFilters(kvGet<unknown>(FILTERS_KEY, null));
export const saveFilters = (f: ProgressFilters) => kvSet(FILTERS_KEY, f);

export interface ResolvedRange {
  from: DayKey;
  to: DayKey;
  days: number;
  /** Same-length range just before, for "vs prior" deltas (none for "All"). */
  prev: { from: DayKey; to: DayKey } | null;
  label: string;
}

/** "Wed, Jan 1" in the current year, "Wed, Jan 1, 2025" otherwise. */
export function dayLabel(key: DayKey, todayKey: DayKey): string {
  return key.slice(0, 4) === todayKey.slice(0, 4) ? formatDay(key) : `${formatDay(key)}, ${key.slice(0, 4)}`;
}

/** Concrete dates for the period. `firstDay` = first logged workout (for "All" / open-ended ranges). */
export function resolveRange(f: ProgressFilters, todayKey: DayKey, firstDay: DayKey | null): ResolvedRange {
  let from: DayKey;
  let to: DayKey = todayKey;
  if (f.period === 'all') {
    from = firstDay && firstDay < todayKey ? firstDay : todayKey;
  } else if (f.period === 'custom') {
    from = f.from ?? firstDay ?? todayKey;
    to = f.to ?? todayKey;
    if (from > to) [from, to] = [to, from];
  } else {
    from = addDays(todayKey, -Number(f.period) + 1);
  }
  const days = diffDays(from, to) + 1;
  const prev = f.period === 'all' ? null : { from: addDays(from, -days), to: addDays(from, -1) };
  const label = f.period === 'all' ? `All time (since ${dayLabel(from, todayKey)})` : f.period === 'custom' ? `${dayLabel(from, todayKey)} – ${dayLabel(to, todayKey)}` : `Last ${days} days`;
  return { from, to, days, prev, label };
}

/** Non-date filters for the analytics queries. A specific variation wins over its family. */
export function dimensionFilters(f: ProgressFilters): AnalyticsFilters {
  return {
    gymId: f.gymId,
    programId: f.programId,
    equipment: f.equipment,
    family: f.exerciseId ? null : f.family,
    exerciseId: f.exerciseId,
  };
}

export const toAnalytics = (f: ProgressFilters, r: { from: DayKey; to: DayKey }): AnalyticsFilters => ({ ...dimensionFilters(f), from: r.from, to: r.to });

/** Number of active non-date filters. */
export const activeFilterCount = (f: ProgressFilters) => [f.gymId, f.programId, f.equipment, f.exerciseId ?? f.family].filter(Boolean).length;

export const clearDimensions = (f: ProgressFilters): ProgressFilters => ({ ...f, gymId: null, programId: null, equipment: null, family: null, exerciseId: null });

export interface FilterChipText {
  key: 'gym' | 'program' | 'equipment' | 'exercise';
  label: string;
  value: string | null;
}

/** Human labels for each filter dimension (value null = "Any"). Unknown ids (deleted gym…) say so. */
export function filterChips(f: ProgressFilters, o: FilterOptions | null): FilterChipText[] {
  const gym = f.gymId ? (o?.gyms.find((g) => g.id === f.gymId)?.name ?? 'Removed gym') : null;
  const program = f.programId ? (o?.programs.find((p) => p.id === f.programId)?.name ?? 'Removed training plan') : null;
  const fam = f.family ? o?.families.find((x) => x.family === f.family) : null;
  const variant = f.exerciseId ? o?.families.flatMap((x) => x.exercises).find((e) => e.id === f.exerciseId) : null;
  const exercise = f.exerciseId ? (variant?.name ?? 'Exercise') : f.family ? `${fam?.label ?? f.family} (all variations)` : null;
  return [
    { key: 'gym', label: 'Gym', value: gym },
    { key: 'program', label: 'Training plan', value: program },
    { key: 'equipment', label: 'Equipment', value: f.equipment ? EQUIPMENT_LABELS[f.equipment] : null },
    { key: 'exercise', label: 'Exercise', value: exercise },
  ];
}
