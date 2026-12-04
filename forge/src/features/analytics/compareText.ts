/** Plain-text pieces of the session comparison (pure, unit-tested). */
import type { LogStats, MetricDelta } from '@/core/training/compare';
import { fromKg, trimNumber, type WeightUnit } from '@/core/units';

const sideTag = (s: LogStats) => (s.topSide === 'left' ? ' (L)' : s.topSide === 'right' ? ' (R)' : '');

/** "100 kg × 5", "20 kg/side × 8", "BW + 10 kg × 6", "25 kg assist × 8", "12 reps". */
export function topSetText(s: LogStats, u: WeightUnit): string {
  if (s.topReps == null && s.topWeightKg == null) return '—';
  const reps = s.topReps != null ? `${s.topReps}` : '';
  const w = s.topWeightKg != null ? trimNumber(fromKg(s.topWeightKg, u), 2) : null;
  let main: string;
  switch (s.loadType) {
    case 'none':
      return `${reps} reps${sideTag(s)}`;
    case 'bodyweight_added':
      main = w && s.topWeightKg! > 0 ? `BW + ${w} ${u}` : 'BW';
      break;
    case 'assisted':
      main = w && s.topWeightKg! > 0 ? `${w} ${u} assist` : 'BW';
      break;
    case 'per_side':
      main = `${w ?? 0} ${u}/side`;
      break;
    case 'per_dumbbell':
      main = `${w ?? 0} ${u} each`;
      break;
    default:
      main = `${w ?? 0} ${u}`;
  }
  return `${main}${reps ? ` × ${reps}` : ''}${sideTag(s)}`;
}

/** " · est. 1RM 62.9 kg (both dumbbells)" — says what the estimate covers for each load type. */
export function e1rmText(s: LogStats, u: WeightUnit, withConfidence = true): string {
  if (!(s.bestE1rm > 0)) return '';
  const scope = s.loadType === 'per_dumbbell' && !s.topSide ? ' (both dumbbells)' : s.loadType === 'bodyweight_added' || s.loadType === 'assisted' || s.loadType === 'none' ? ' (incl. body weight)' : '';
  return ` · est. 1RM ${trimNumber(fromKg(s.bestE1rm, u), 1)} ${u}${scope}${withConfidence && s.e1rmLowConfidence ? ' (low confidence)' : ''}`;
}

const signed = (v: number, digits = 1) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${trimNumber(Math.abs(v), digits)}`;

/** Short change text for one metric ("+2.5 kg", "+3", "+4%"). */
export function deltaText(d: MetricDelta, u: WeightUnit): string {
  if (d.direction == null || d.diff == null) return '—';
  if (d.direction === 'same') return 'same';
  switch (d.key) {
    case 'top': {
      if (Math.abs(d.diff) >= 0.125) return `${signed(fromKg(d.diff, u))} ${u}`;
      return d.direction === 'up' ? 'more reps' : 'fewer reps';
    }
    case 'e1rm':
      return `${signed(fromKg(d.diff, u))} ${u}`;
    case 'volume':
      return d.pct != null ? `${signed(d.pct * 100, 0)}%` : `${signed(fromKg(d.diff, u), 0)} ${u}`;
    case 'duration':
      return `${signed(d.diff / 60, 0)} min`;
    default:
      return signed(d.diff, 1);
  }
}
