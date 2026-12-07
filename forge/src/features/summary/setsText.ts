/** Compact "weight × reps" lines for the comparison (pure). */
import type { LoadType } from '@/core/types';
import { fromKg, trimNumber, type WeightUnit } from '@/core/units';

export interface SimpleSet {
  weightKg: number | null;
  reps: number | null;
}

const UNIT_SUFFIX: Partial<Record<LoadType, string>> = { per_side: '/side', per_dumbbell: ' each', assisted: ' assist' };

/**
 * "80 kg × 8, 8, 7" when every set used the same weight, otherwise "80 × 8, 82.5 × 6 kg";
 * reps only for bodyweight work ("12, 10, 9 reps"), "BW + 10 kg × 6, 6" for added weight.
 */
export function compactSets(sets: readonly SimpleSet[], loadType: LoadType, u: WeightUnit): string {
  if (!sets.length) return '—';
  const reps = (s: SimpleSet) => (s.reps != null ? String(s.reps) : '—');
  const hasWeight = loadType !== 'none' && sets.some((s) => (s.weightKg ?? 0) > 0);
  if (!hasWeight) return `${sets.map(reps).join(', ')} reps`;
  const w = (s: SimpleSet) => trimNumber(fromKg(s.weightKg ?? 0, u), 1);
  const suffix = UNIT_SUFFIX[loadType] ?? '';
  const prefix = loadType === 'bodyweight_added' ? 'BW + ' : '';
  const same = sets.every((s) => w(s) === w(sets[0]));
  if (same) return `${prefix}${w(sets[0])} ${u}${suffix} × ${sets.map(reps).join(', ')}`;
  return `${sets.map((s) => `${prefix}${w(s)} × ${reps(s)}`).join(', ')} (${u}${suffix})`;
}
