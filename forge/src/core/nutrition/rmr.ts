import type { Sex } from '../types';

/**
 * Resting energy equations, shared by every maintenance method (energy.ts re-exports them).
 * Kept in their own module so the Forge estimate and the classic methods use one copy.
 */

/** Mifflin–St Jeor (1990) resting energy, kcal/day. */
export function mifflinStJeor(sex: Sex, weightKg: number, heightCm: number, age: number): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);
}

/** Katch–McArdle, kcal/day, from lean body mass. Used when body fat % is known. */
export function katchMcArdle(weightKg: number, bodyFatPct: number): number {
  const lbm = weightKg * (1 - bodyFatPct / 100);
  return 370 + 21.6 * lbm;
}

export type BmrMethod = 'mifflin_st_jeor' | 'katch_mcardle';
