/**
 * Plausible ranges for the numbers people log (pure: no React, no database).
 *
 * Every measure has two ranges, in Forge's canonical units (kg, cm, ml, kcal, seconds, minutes,
 * metres):
 *
 * - `hard`: outside it the number is impossible (negative, NaN, infinite, or far beyond any
 *   human). Such values are refused when a backup is restored or a row is synced in, and the
 *   repositories refuse to write them.
 * - `soft`: outside it the number is unusual but possible (a 160 kg lifter, a 4 h session).
 *   Input fields show a gentle note; nothing is refused or changed.
 *
 * The hard limits are deliberately generous: they exist to stop corrupted or hostile data (a
 * weight of 1e308 kg, −50 reps), not to judge anyone's training or diet. They are not medical
 * thresholds and say nothing about what is healthy.
 */

export interface Bounds {
  min: number;
  max: number;
  /** The minimum itself is not allowed (e.g. a body weight must be more than 0). */
  minExclusive?: boolean;
}

export interface MeasureSpec {
  /** Lower-case noun for messages ("body weight"). */
  label: string;
  /** Canonical unit, for messages and docs. */
  unit: string;
  hard: Bounds;
  soft: Bounds;
}

export const MEASURES = {
  bodyWeightKg: { label: 'body weight', unit: 'kg', hard: { min: 0, max: 700, minExclusive: true }, soft: { min: 35, max: 250 } },
  bodyFatPct: { label: 'body fat', unit: '%', hard: { min: 0, max: 90, minExclusive: true }, soft: { min: 3, max: 60 } },
  circumferenceCm: { label: 'measurement', unit: 'cm', hard: { min: 0, max: 400, minExclusive: true }, soft: { min: 10, max: 200 } },
  heightCm: { label: 'height', unit: 'cm', hard: { min: 0, max: 300, minExclusive: true }, soft: { min: 120, max: 230 } },
  setWeightKg: { label: 'weight', unit: 'kg', hard: { min: 0, max: 2000 }, soft: { min: 0, max: 500 } },
  reps: { label: 'number of reps', unit: 'reps', hard: { min: 0, max: 10_000 }, soft: { min: 0, max: 100 } },
  rpe: { label: 'RPE', unit: '', hard: { min: 0, max: 10 }, soft: { min: 1, max: 10 } },
  rir: { label: 'RIR', unit: '', hard: { min: 0, max: 100 }, soft: { min: 0, max: 10 } },
  setDurationSec: { label: 'time', unit: 's', hard: { min: 0, max: 86_400 }, soft: { min: 0, max: 2 * 3600 } },
  restSec: { label: 'rest time', unit: 's', hard: { min: 0, max: 86_400 }, soft: { min: 0, max: 15 * 60 } },
  distanceM: { label: 'distance', unit: 'm', hard: { min: 0, max: 1_000_000 }, soft: { min: 0, max: 100_000 } },
  workoutDurationSec: { label: 'workout length', unit: 's', hard: { min: 0, max: 14 * 86_400 }, soft: { min: 0, max: 4 * 3600 } },
  foodQuantity: { label: 'amount', unit: '', hard: { min: 0, max: 100_000 }, soft: { min: 0, max: 5000 } },
  foodGrams: { label: 'amount', unit: 'g', hard: { min: 0, max: 100_000 }, soft: { min: 0, max: 3000 } },
  foodKcal: { label: 'calorie amount', unit: 'kcal', hard: { min: 0, max: 100_000 }, soft: { min: 0, max: 4000 } },
  foodNutrientG: { label: 'nutrient amount', unit: 'g', hard: { min: 0, max: 10_000 }, soft: { min: 0, max: 500 } },
  targetKcal: { label: 'calorie target', unit: 'kcal', hard: { min: 0, max: 20_000 }, soft: { min: 1200, max: 5000 } },
  targetNutrientG: { label: 'macro target', unit: 'g', hard: { min: 0, max: 5000 }, soft: { min: 0, max: 600 } },
  waterMl: { label: 'water amount', unit: 'ml', hard: { min: 0, max: 20_000 }, soft: { min: 0, max: 2000 } },
  waterGoalMl: { label: 'water goal', unit: 'ml', hard: { min: 0, max: 20_000 }, soft: { min: 1000, max: 6000 } },
  sleepMin: { label: 'sleep time', unit: 'min', hard: { min: 0, max: 1440 }, soft: { min: 180, max: 720 } },
  steps: { label: 'step count', unit: 'steps', hard: { min: 0, max: 300_000 }, soft: { min: 0, max: 50_000 } },
  heartRateBpm: { label: 'heart rate', unit: 'bpm', hard: { min: 0, max: 300, minExclusive: true }, soft: { min: 30, max: 220 } },
  activityKcal: { label: 'calorie amount', unit: 'kcal', hard: { min: 0, max: 50_000 }, soft: { min: 0, max: 3000 } },
} as const satisfies Record<string, MeasureSpec>;

export type Measure = keyof typeof MEASURES;

export type Plausibility = 'ok' | 'unusual' | 'impossible';

const inside = (v: number, b: Bounds) => (b.minExclusive ? v > b.min : v >= b.min) && v <= b.max;

/** Whether a value can't be right: not a finite number, or outside the hard range. */
export function isImpossible(measure: Measure, v: unknown): boolean {
  return typeof v !== 'number' || !Number.isFinite(v) || !inside(v, MEASURES[measure].hard);
}

/**
 * The data layer's check, looser than `isImpossible` at the bottom: not a finite number, below
 * zero, or above the hard maximum. (A zero heart rate or body weight is wrong but is how some
 * imports say "not recorded", so it is left to the screens.)
 */
export function isClearlyImpossible(measure: Measure, v: unknown): boolean {
  if (typeof v !== 'number' || !Number.isFinite(v)) return true;
  const h = MEASURES[measure].hard;
  return v < Math.min(0, h.min) || v > h.max;
}

export function plausibility(measure: Measure, v: unknown): Plausibility {
  if (isImpossible(measure, v)) return 'impossible';
  return inside(v as number, MEASURES[measure].soft) ? 'ok' : 'unusual';
}

/**
 * A short note for an input field, or null when the value is fine (or empty). The caller passes
 * the value in canonical units. Wording stays neutral: it asks to check, it never judges.
 */
export function plausibilityNote(measure: Measure, v: number | null | undefined): string | null {
  if (v == null) return null;
  const p = plausibility(measure, v);
  if (p === 'ok') return null;
  const label = MEASURES[measure].label;
  return p === 'impossible' ? `That ${label} isn’t possible. Check the number.` : `That’s an unusual ${label}. Check the number and unit.`;
}

/** Why a value was refused, for import reports and errors ("weight 1e+308 is outside 0–2000 kg"). */
export function impossibleReason(measure: Measure, v: unknown): string {
  const m = MEASURES[measure];
  const shown = typeof v === 'number' ? String(v) : JSON.stringify(v)?.slice(0, 40) ?? String(v);
  return `${m.label} ${shown} is outside ${m.hard.min}–${m.hard.max}${m.unit ? ` ${m.unit}` : ''}`;
}
