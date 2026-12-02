import { roundTo } from '../units';

/**
 * Warm-up ramp for a working weight (all loads in the user's entry convention, kg).
 * Heavier work gets more steps. Returns [] for light working weights.
 */
export function warmupRamp(workingKg: number, opts: { barKg?: number; incrementKg?: number; heavy?: boolean } = {}): { weightKg: number; reps: number }[] {
  const inc = opts.incrementKg ?? 2.5;
  const bar = opts.barKg ?? 0;
  if (workingKg <= Math.max(bar, inc) * 1.5) return [];
  const steps = opts.heavy ? [[0.4, 8], [0.6, 5], [0.75, 3], [0.85, 1]] : [[0.5, 10], [0.7, 5]];
  const out: { weightKg: number; reps: number }[] = [];
  if (bar > 0 && workingKg > bar * 2) out.push({ weightKg: bar, reps: 10 });
  for (const [pct, reps] of steps) {
    const w = Math.max(bar, roundTo(workingKg * pct, inc));
    if (w >= workingKg) continue;
    if (out.length && Math.abs(out[out.length - 1].weightKg - w) < inc / 2) continue;
    out.push({ weightKg: w, reps });
  }
  return out;
}
