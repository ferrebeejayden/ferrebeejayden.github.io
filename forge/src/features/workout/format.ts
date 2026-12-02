import type { TrackingMetric } from '@/core/types';
import { fromKg, fromM, toKg, toM, trimNumber, type DistanceUnit, type WeightUnit } from '@/core/units';

export type Field = 'weight' | 'reps' | 'time' | 'distance';

export function fieldsFor(metric: TrackingMetric, hasLoad: boolean): Field[] {
  switch (metric) {
    case 'weight_reps':
      return hasLoad ? ['weight', 'reps'] : ['reps'];
    case 'reps_only':
      return ['reps'];
    case 'duration':
      return ['time'];
    case 'weight_duration':
      return ['weight', 'time'];
    case 'distance_duration':
      return ['distance', 'time'];
    case 'weight_distance':
      return ['weight', 'distance'];
  }
}

/** "1:30", "90", "1:02:03" → seconds. */
export function parseTime(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const parts = t.split(':').map((p) => Number(p));
  if (parts.some((p) => !Number.isFinite(p) || p < 0)) return null;
  return Math.round(parts.reduce((acc, p) => acc * 60 + p, 0));
}

export function formatTimeInput(sec: number | null | undefined): string {
  if (sec == null) return '';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

export const showWeight = (kg: number | null | undefined, u: WeightUnit) => (kg == null ? '' : trimNumber(fromKg(kg, u), 2));
export const readWeight = (v: number | null, u: WeightUnit) => (v == null ? null : toKg(v, u));
export const showDistance = (m: number | null | undefined, u: DistanceUnit) => (m == null ? '' : trimNumber(fromM(m, u), 2));
export const readDistance = (v: number | null, u: DistanceUnit) => (v == null ? null : toM(v, u));

/** Compact "70 × 8" style text for a previous set. */
export function prevText(s: { weightKg: number | null; reps: number | null; durationSec?: number | null; distanceM?: number | null } | null, metric: TrackingMetric, u: WeightUnit, du: DistanceUnit): string {
  if (!s) return '—';
  switch (metric) {
    case 'weight_reps':
      return s.weightKg != null && s.reps != null ? `${showWeight(s.weightKg, u)} × ${s.reps}` : s.reps != null ? `${s.reps} reps` : '—';
    case 'reps_only':
      return s.reps != null ? `${s.reps} reps` : '—';
    case 'duration':
      return s.durationSec ? formatTimeInput(s.durationSec) : '—';
    case 'weight_duration':
      return `${showWeight(s.weightKg, u) || 'BW'} · ${formatTimeInput(s.durationSec ?? 0)}`;
    case 'distance_duration':
      return `${showDistance(s.distanceM, du)} ${du} · ${formatTimeInput(s.durationSec ?? 0)}`;
    case 'weight_distance':
      return `${showWeight(s.weightKg, u)} · ${showDistance(s.distanceM, du)}`;
  }
}
