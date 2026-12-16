/**
 * Strength progress on the Training tab (pure): for each lift, the latest top set as entered,
 * the estimated 1-rep max where an estimate means something, a short trend, the heaviest set on
 * record and whether the latest session set a record.
 *
 * The rules are the analytics ones (features/analytics/exerciseChart): numbers only compare
 * within one load type, so each lift shows its most recent load type and says when sessions
 * were left out or machines mix. An estimate always says "est.". Ranks come from exercise
 * mastery and are only looked up when mastery is on (game features on): `liftRanks`.
 */
import { relativeDay, type DayKey } from '@/core/dates';
import type { Rank } from '@/core/progression/rules';
import type { ProgressionState } from '@/core/progression/types';
import { loadUnitLabel } from '@/core/training/load';
import { LOAD_TYPE_LABELS, type LoadType } from '@/core/types';
import { fromKg, trimNumber, type WeightUnit } from '@/core/units';
import type { ExercisePoint } from '@/db/repos/analytics';
import type { LiftInfo, LiftRecord, StrengthData } from '@/db/repos/trainingTab';
import { comparableSeries } from '@/features/analytics/exerciseChart';
import { MIN_TREND_POINTS, seriesKey } from '@/features/analytics/strengthSeries';

/** Sessions drawn in a lift's trend line. */
export const TREND_POINTS = 10;

export interface LiftSummary {
  id: string;
  name: string;
  /** Comparable sessions in the last six months (same load type). */
  sessions: number;
  lastDate: DayKey | null;
  /** "Today", "Yesterday", "3 days ago", "Tue, Dec 1". */
  lastWhen: string | null;
  /** Latest top set as entered: "80 kg × 6", "30 kg each × 10", "BW + 10 kg × 8". */
  top: string | null;
  /** "est. 1RM 96 kg" (with "total", "each" or "per side" where it matters); null when an estimate wouldn't compare. */
  e1rm: string | null;
  /** Heaviest set on record with this load type: "85 kg × 3" (null when it is the latest top set). */
  best: string | null;
  /** The latest session set a weight or est. 1RM record. */
  prLatest: boolean;
  /** Values for the trend line, oldest first (est. 1RM, else weight, else reps), from the latest session's machine; empty below MIN_TREND_POINTS sessions (two points are not a trend). */
  trend: number[];
  /** What the trend line shows, for its label. */
  trendOf: 'est. 1RM' | 'weight' | 'reps' | null;
  /** Load type note: other load types left out, or machines that may not compare. */
  note: string | null;
}

const w = (kg: number, unit: WeightUnit) => trimNumber(fromKg(kg, unit), 1);

/** One set as entered: "80 kg × 6", "20 kg / side × 5", "BW + 10 kg × 8", "BW − 20 kg × 6", "BW × 12". */
export function setText(weightKg: number | null, reps: number | null, loadType: LoadType, unit: WeightUnit, unilateral = false): string | null {
  const r = reps ? ` × ${reps}` : '';
  switch (loadType) {
    case 'none':
      return reps ? `BW × ${reps}` : null;
    case 'bodyweight_added':
      return weightKg ? `BW + ${w(weightKg, unit)} ${unit}${r}` : reps ? `BW × ${reps}` : null;
    case 'assisted':
      return weightKg ? `BW − ${w(weightKg, unit)} ${unit}${r}` : reps ? `BW × ${reps}` : null;
    default:
      return weightKg == null ? null : `${w(weightKg, unit)} ${loadUnitLabel(loadType, unit, { unilateral })}${r}`;
  }
}

/**
 * The est. 1RM to show for a load type, in kg, with its qualifier; null where an estimate
 * wouldn't mean much (body-weight work, one-arm dumbbell work). Analytics estimates from the
 * load per rep: the whole bar for plates per side, both dumbbells for two-handed dumbbell work.
 */
export function e1rmShown(kg: number, loadType: LoadType, unilateral: boolean): { kg: number; qualifier: string } | null {
  if (!(kg > 0)) return null;
  switch (loadType) {
    case 'total':
    case 'stack':
      return { kg, qualifier: unilateral ? 'per side' : '' };
    case 'per_side':
      return unilateral ? null : { kg, qualifier: 'total' };
    case 'per_dumbbell':
      return unilateral ? null : { kg: kg / 2, qualifier: 'each' };
    default:
      return null;
  }
}

const trendValue = (p: ExercisePoint, kind: LiftSummary['trendOf']): number | null =>
  kind === 'est. 1RM' ? (p.bestE1rm > 0 ? p.bestE1rm : null) : kind === 'weight' ? (p.topWeightKg != null && p.topWeightKg > 0 ? p.topWeightKg : null) : p.topReps;

export function summarizeLift(info: LiftInfo, points: readonly ExercisePoint[], records: readonly LiftRecord[], unit: WeightUnit, today: DayKey): LiftSummary {
  const s = comparableSeries(points, { equipment: info.equipment });
  const latest = s.points[s.points.length - 1];
  const loadType = s.loadType ?? 'total';
  const est = latest ? e1rmShown(latest.bestE1rm, loadType, info.unilateral) : null;
  const trendOf: LiftSummary['trendOf'] = !latest
    ? null
    : est
      ? 'est. 1RM'
      : loadType === 'none' || loadType === 'assisted' || !s.points.some((p) => (p.topWeightKg ?? 0) > 0)
        ? 'reps'
        : 'weight';
  // The trend follows the machine (or gym, for machine loads) of the latest session: weights on
  // another machine are not the same weights, so they are not one line (the records rule).
  const key = latest ? seriesKey(latest, info.equipment) : null;
  const same = key ? s.points.filter((p) => seriesKey(p, info.equipment) === key) : s.points;
  const trend = same
    .map((p) => trendValue(p, trendOf))
    .filter((v): v is number => v != null)
    .slice(-TREND_POINTS);
  if (trend.length < MIN_TREND_POINTS) trend.length = 0;
  const weightRecord = [...records].reverse().find((r) => r.kind === 'weight' && (r.loadType ?? 'total') === loadType && r.weightKg != null);
  const top = latest ? setText(latest.topWeightKg, latest.topReps, loadType, unit, info.unilateral) : null;
  const heaviest = loadType === 'assisted' || loadType === 'none' || !weightRecord ? null : setText(weightRecord.weightKg, weightRecord.reps, loadType, unit, info.unilateral);
  const note =
    same.length < s.points.length
      ? `Trend: ${s.mixed === 'gyms' ? 'latest gym' : 'latest machine'} only (${s.points.length - same.length} session${s.points.length - same.length === 1 ? '' : 's'} elsewhere).`
      : s.hidden
        ? `${LOAD_TYPE_LABELS[loadType]} only (${s.hidden} session${s.hidden === 1 ? '' : 's'} logged another way).`
        : null;
  const lastDate = latest?.date ?? null;
  return {
    id: info.id,
    name: info.name,
    sessions: s.points.length,
    lastDate,
    lastWhen: lastDate ? relativeDay(lastDate, today) : null,
    top,
    // An estimate to the whole unit: a decimal would be false precision.
    e1rm: est ? `est. 1RM ${Math.round(fromKg(est.kg, unit))} ${unit}${est.qualifier ? ` ${est.qualifier}` : ''}` : null,
    // Not repeated when the latest top set is the heaviest.
    best: heaviest === top ? null : heaviest,
    prLatest: !!latest && records.some((r) => r.sessionId === latest.sessionId),
    trend,
    trendOf,
    note,
  };
}

export function summarizeLifts(d: StrengthData, unit: WeightUnit, today: DayKey): LiftSummary[] {
  return d.ids.map((id) => summarizeLift(d.info.get(id) ?? { id, name: 'Exercise', equipment: null, unilateral: false }, d.series.get(id) ?? [], d.records.get(id) ?? [], unit, today));
}

/**
 * Each lift's mastery rank, or null with exercise mastery off (game features off turns it off):
 * then `getState` is never called, so nothing about ranks is computed.
 */
export function liftRanks(mastery: boolean, getState: () => ProgressionState | null, ids: readonly string[]): Map<string, Rank> | null {
  if (!mastery) return null;
  const state = getState();
  if (!state) return null;
  const want = new Set(ids);
  const out = new Map<string, Rank>();
  for (const m of state.mastery) if (want.has(m.exerciseId)) out.set(m.exerciseId, m.rank);
  return out;
}
