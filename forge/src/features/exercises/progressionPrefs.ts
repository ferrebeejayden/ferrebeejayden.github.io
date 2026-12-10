/**
 * The per-exercise progression settings (exercise_prefs.progression, increment_kg, target_rir)
 * in plain words, for the guide's "Progression" card and the preferences editor. Pure.
 * Empty settings mean "Forge's default": double progression, the equipment's usual weight step
 * and the effort the workout or plan sets.
 */
import type { ProgressionMethod } from '@/core/training/progression';
import { fromKg, trimNumber, type WeightUnit } from '@/core/units';

export const PROGRESSION_METHODS: ProgressionMethod[] = ['double', 'linear', 'percentage', 'manual'];

export const PROGRESSION_LABELS: Record<ProgressionMethod, string> = {
  double: 'Double progression',
  linear: 'Linear',
  percentage: 'Percentage',
  manual: 'Manual',
};

export const PROGRESSION_HELP: Record<ProgressionMethod, string> = {
  double: 'Add reps until you reach the top of the range, then add weight and start again at the bottom.',
  linear: 'Add a small step of weight each session while your reps hold.',
  percentage: 'Suggested weights follow a percentage of your estimated max.',
  manual: 'No weight suggestions: you choose the weight each time.',
};

export interface ProgressionPrefs {
  progression?: ProgressionMethod | string | null;
  increment_kg?: number | null;
  target_rir?: number | null;
}

export interface ProgressionSummary {
  method: string;
  step: string;
  effort: string;
  /** True when any of the three is set for this exercise. */
  custom: boolean;
}

const isMethod = (m: unknown): m is ProgressionMethod => typeof m === 'string' && (PROGRESSION_METHODS as string[]).includes(m);

export function progressionPrefsSummary(p: ProgressionPrefs | null | undefined, unit: WeightUnit): ProgressionSummary {
  const method = isMethod(p?.progression) ? p.progression : null;
  const step = p?.increment_kg != null && p.increment_kg > 0 ? p.increment_kg : null;
  const rir = p?.target_rir != null && p.target_rir >= 0 ? p.target_rir : null;
  return {
    method: method ? PROGRESSION_LABELS[method] : `${PROGRESSION_LABELS.double} (default)`,
    step: step != null ? `${trimNumber(fromKg(step, unit), 2)} ${unit} steps` : 'Usual step for the equipment',
    effort: rir != null ? `${trimNumber(rir, 1)} ${rir === 1 ? 'rep' : 'reps'} in reserve` : 'Set by the workout or plan',
    custom: method != null || step != null || rir != null,
  };
}
