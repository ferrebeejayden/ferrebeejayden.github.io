/**
 * Pure helpers for Workout history: month sections laid out in one or two columns, and the
 * duration, volume and set texts on a session card.
 */
import { MONTHS, type DayKey } from '@/core/dates';
import { loadUnitLabel } from '@/core/training/load';
import { templateStats, type StatsExercise } from '@/core/training/templateStats';
import { SET_TYPE_LABELS, type LoadType, type MuscleGroup, type MuscleId, type SetType, type TrackingMetric } from '@/core/types';
import { fromKg, trimNumber, type WeightUnit } from '@/core/units';
import { formatTimeInput } from '@/features/workout/format';

/** "November 2026" for a day key. */
export function monthLabel(day: DayKey): string {
  return `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
}

export interface HistoryItem<T> {
  key: string;
  /** Month heading shown above this row (first row of each month). */
  header: string | null;
  /** One session per row on phones; up to `cols` side by side on wider screens. */
  rows: T[];
}

/**
 * Splits sessions (newest first) into list rows: a month heading starts each month, and on
 * wide screens sessions of the same month sit `cols` to a row.
 */
export function historyItems<T extends { id: string; date: DayKey }>(sessions: readonly T[], cols = 1): HistoryItem<T>[] {
  const out: HistoryItem<T>[] = [];
  const n = Math.max(1, Math.floor(cols));
  let month = '';
  for (const s of sessions) {
    const m = s.date.slice(0, 7);
    const last = out[out.length - 1];
    if (m !== month) {
      month = m;
      out.push({ key: s.id, header: monthLabel(s.date), rows: [s] });
    } else if (last && last.rows.length < n) last.rows.push(s);
    else out.push({ key: s.id, header: null, rows: [s] });
  }
  return out;
}

/** "48 min", "1 h 12 min", "under 1 min"; null when not recorded. */
export function durationText(sec: number | null | undefined): string | null {
  if (sec == null || sec <= 0) return null;
  const min = Math.round(sec / 60);
  if (min < 1) return 'under 1 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Total volume in the user's unit ("12,340 lb"); null for workouts without loaded sets. */
export function volumeText(kg: number | null | undefined, unit: WeightUnit): string | null {
  if (!kg || kg <= 0) return null;
  return `${Math.round(fromKg(kg, unit)).toLocaleString()} ${unit}`;
}

/** Working-set count as a whole number (one-sided sets count as half). */
export function setCount(n: number | null | undefined): number {
  return Math.round(n ?? 0);
}

/** "18 sets" / "1 set". */
export function setsText(n: number): string {
  return `${n} set${n === 1 ? '' : 's'}`;
}

export interface LoggedExercise {
  primary: readonly MuscleId[];
  secondary: readonly MuscleId[];
  supersetGroup: number | null;
  sets: readonly { setType: SetType; completed: boolean }[];
}

/** Muscle groups a logged workout trained, by completed working sets (largest first). */
export function sessionMuscleGroups(logs: readonly LoggedExercise[]): { group: MuscleGroup; sets: number }[] {
  const ex: StatsExercise[] = logs.map((l) => ({
    primary: l.primary,
    secondary: l.secondary,
    restSec: 0,
    supersetGroup: l.supersetGroup,
    sets: l.sets.filter((s) => s.completed).map((s) => ({ setType: s.setType })),
  }));
  return templateStats(ex, 0).groups.filter((g) => g.sets > 0);
}

export interface SetLineInput {
  set_type: SetType;
  weight_kg: number | null;
  reps: number | null;
  rir: number | null;
  rpe: number | null;
  duration_sec: number | null;
  left_reps?: number | null;
  right_reps?: number | null;
}

/**
 * Label in the set column: normal sets show their place among the non-warm-up sets; other
 * kinds show their short tag (W, F, D…), as in the workout summary.
 */
export function setLabel(sets: readonly { set_type: SetType }[], i: number): string {
  const s = sets[i];
  if (s.set_type === 'normal') return String(i + 1 - sets.slice(0, i).filter((x) => x.set_type === 'warmup').length);
  return SET_TYPE_LABELS[s.set_type].short;
}

/** "135 lb × 8 reps", "L 8 / R 7 reps", "1:30" for timed sets; "—" when empty. */
export function setText(s: SetLineInput, log: { load_type: LoadType; metric: TrackingMetric }, unit: WeightUnit): string {
  const w = s.weight_kg != null ? `${trimNumber(fromKg(s.weight_kg, unit), 2)} ${loadUnitLabel(log.load_type, unit)}` : null;
  const sides = s.left_reps != null || s.right_reps != null;
  const reps = sides ? `L ${s.left_reps ?? '–'} / R ${s.right_reps ?? '–'} reps` : s.reps != null ? `${s.reps} reps` : null;
  const main = log.metric === 'duration' ? formatTimeInput(s.duration_sec) : [w, reps, s.duration_sec ? formatTimeInput(s.duration_sec) : null].filter(Boolean).join(' × ');
  return main || '—';
}

/** "@ 1 RIR" / "RPE 8" (non-breaking spaces keep it together), or ''. */
export function effortText(s: Pick<SetLineInput, 'rir' | 'rpe'>): string {
  return s.rir != null ? `@ ${s.rir} RIR` : s.rpe != null ? `RPE ${s.rpe}` : '';
}
