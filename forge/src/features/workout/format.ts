import { formatDuration } from '@/core/dates';
import type { PrKind } from '@/core/training/prs';
import type { TrackingMetric } from '@/core/types';
import { formatDistance, fromKg, fromM, toKg, toM, trimNumber, type DistanceUnit, type WeightUnit } from '@/core/units';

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

/**
 * "1:30", "90", "1:02:03" → seconds. Phone number pads have no colon, so "1.30" / "1,30"
 * (two digits after the separator) also mean 1:30, and "1.5" means 1.5 minutes.
 */
export function parseTime(text: string): number | null {
  let t = text.trim();
  if (!t) return null;
  const dec = t.match(/^(\d+)[.,](\d*)$/);
  if (dec) {
    if (dec[2].length === 2) t = `${dec[1]}:${dec[2]}`;
    else return Math.round(Number(`${dec[1]}.${dec[2] || 0}`) * 60);
  }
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

/** Display text for a personal record value (weights stored in kg, distance in m, duration in s). */
export function prValueText(r: { kind: PrKind; value: number; reps: number | null; weight_kg: number | null }, u: WeightUnit, du: DistanceUnit = u === 'lb' ? 'mi' : 'km'): string {
  const w = (kg: number) => `${trimNumber(fromKg(kg, u), 1)} ${u}`;
  switch (r.kind) {
    case 'reps':
    case 'reps_at_weight':
      return `${r.reps ?? r.value} reps${r.weight_kg ? ` @ ${w(r.weight_kg)}` : ''}`;
    case 'duration':
      return formatDuration(Math.round(r.value));
    case 'distance':
      return formatDistance(r.value, du);
    default:
      return w(r.value);
  }
}

const SET_TAG: Partial<Record<string, string>> = { warmup: 'warm-up', failure: 'failure', drop: 'drop', amrap: 'AMRAP', rest_pause: 'rest-pause', myo: 'myo' };

/** Plain-text summary of a finished workout for the share sheet. */
export function sessionText(
  d: {
    session: { name: string; date: string; duration_sec: number | null; notes: string | null };
    logs: {
      exercise_name: string;
      metric: TrackingMetric;
      notes: string | null;
      sets: { set_type: string; weight_kg: number | null; reps: number | null; duration_sec: number | null; distance_m: number | null; rir: number | null; completed: number }[];
    }[];
    prs: unknown[];
    volumeKg: number;
  },
  u: WeightUnit,
  du: DistanceUnit,
): string {
  const lines = [
    `${d.session.name} · ${d.session.date}`,
    [
      d.session.duration_sec ? formatDuration(d.session.duration_sec) : null,
      `${Math.round(fromKg(d.volumeKg, u)).toLocaleString()} ${u} volume`,
      d.prs.length ? `${d.prs.length} PR${d.prs.length === 1 ? '' : 's'}` : null,
    ]
      .filter(Boolean)
      .join(' · '),
  ];
  if (d.session.notes) lines.push(d.session.notes);
  for (const l of d.logs) {
    const done = l.sets.filter((s) => s.completed);
    if (!done.length) continue;
    lines.push('', l.exercise_name);
    done.forEach((s, i) => {
      const tag = SET_TAG[s.set_type];
      let body = prevText({ weightKg: s.weight_kg, reps: s.reps, durationSec: s.duration_sec, distanceM: s.distance_m }, l.metric, u, du);
      // The workout table shows the unit in its header; a shared message needs it inline.
      if (s.weight_kg != null && l.metric.startsWith('weight')) body = body.replace(/^([\d.,]+)/, `$1 ${u}`);
      lines.push(`  ${i + 1}. ${body}${s.rir != null ? ` @ ${s.rir} RIR` : ''}${tag ? ` (${tag})` : ''}`);
    });
    if (l.notes) lines.push(`  ${l.notes}`);
  }
  lines.push('', 'Logged with Forge');
  return lines.join('\n');
}
