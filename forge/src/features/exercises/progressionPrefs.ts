/**
 * The per-exercise progression settings (exercise_prefs.progression, increment_kg, target_rir)
 * in plain words, for the guide's "Progression" card and the preferences editor. Pure.
 * Empty settings mean "Forge's default": double progression (or the method that fits how the
 * exercise is tracked), the equipment's usual weight step and the effort the workout or plan sets.
 * The workout applies a saved method through `methodFor`, so the summary shows what it will use.
 */
import { methodFor, type ProgressionMethod } from '@/core/training/progression';
import type { LoadType, TrackingMetric } from '@/core/types';
import { fromKg, trimNumber, type WeightUnit } from '@/core/units';

export const PROGRESSION_METHODS: ProgressionMethod[] = ['double', 'linear', 'percentage', 'reps', 'bodyweight', 'time', 'distance', 'manual'];

export const PROGRESSION_LABELS: Record<ProgressionMethod, string> = {
  double: 'Double progression',
  linear: 'Linear',
  percentage: 'Percentage',
  reps: 'Reps',
  bodyweight: 'Bodyweight',
  time: 'Time',
  distance: 'Distance',
  manual: 'Manual',
};

export const PROGRESSION_HELP: Record<ProgressionMethod, string> = {
  double: 'Add reps until you reach the top of the range, then add weight and start again at the bottom.',
  linear: 'Add a small step of weight each session while your reps hold.',
  percentage: 'Suggested weights follow a percentage of your estimated max.',
  reps: 'Add one rep at a time until you reach the top of the range.',
  bodyweight: 'Add reps until you reach the top of the range, then make it harder.',
  time: 'Hold or keep going a little longer each time.',
  distance: 'Go a little further each time.',
  manual: 'No suggestions: you choose the weight and reps each time.',
};

/** How the exercise is tracked; decides which methods apply. */
export interface ProgressionTrack {
  metric?: TrackingMetric | null;
  loadType?: LoadType | null;
}

/** The methods that make sense for how an exercise is tracked (the others would be replaced). */
export function progressionMethodsFor(track: ProgressionTrack = {}): ProgressionMethod[] {
  const metric = track.metric ?? 'weight_reps';
  const loadType = track.loadType ?? 'total';
  return PROGRESSION_METHODS.filter((m) => methodFor(m, metric, loadType) === m);
}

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

export function progressionPrefsSummary(p: ProgressionPrefs | null | undefined, unit: WeightUnit, track: ProgressionTrack = {}): ProgressionSummary {
  const saved = isMethod(p?.progression) ? p.progression : null;
  const used = methodFor(saved ?? 'double', track.metric ?? 'weight_reps', track.loadType ?? 'total');
  const step = p?.increment_kg != null && p.increment_kg > 0 ? p.increment_kg : null;
  const rir = p?.target_rir != null && p.target_rir >= 0 ? p.target_rir : null;
  return {
    method: saved ? PROGRESSION_LABELS[used] : `${PROGRESSION_LABELS[used]} (default)`,
    step: step != null ? `${trimNumber(fromKg(step, unit), 2)} ${unit} steps` : 'Usual step for the equipment',
    effort: rir != null ? `${trimNumber(rir, 1)} ${rir === 1 ? 'rep' : 'reps'} in reserve` : 'Set by the workout or plan',
    custom: saved != null || step != null || rir != null,
  };
}
