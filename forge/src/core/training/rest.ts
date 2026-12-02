import type { FitnessGoal, Mechanic, SetType } from '../types';

export interface RestInput {
  setType: SetType;
  mechanic: Mechanic;
  /** Upper end of the target rep range (heavier work → longer rest). */
  repMax: number;
  category?: string;
  rir?: number | null;
  rpe?: number | null;
  goal?: FitnessGoal | null;
  /** User's per-exercise rest, if set. */
  customSec?: number | null;
  /** Global defaults from preferences. */
  defaultSec: number;
  warmupSec: number;
  /** In a superset and not the last exercise in the group → minimal transition rest. */
  midSuperset?: boolean;
  strategy?: 'smart' | 'fixed';
}

export interface RestRecommendation {
  seconds: number;
  reason: string;
}

/** Rule-based rest recommendation (seconds), rounded to 15 s. */
export function recommendRest(i: RestInput): RestRecommendation {
  const r15 = (x: number) => Math.max(0, Math.round(x / 15) * 15);
  if (i.midSuperset) return { seconds: 15, reason: 'Superset — move straight to the next exercise.' };
  if (i.setType === 'warmup') return { seconds: i.warmupSec, reason: 'Warm-up set.' };
  if (i.setType === 'drop') return { seconds: 10, reason: 'Drop set — strip the weight and continue.' };
  if (i.setType === 'myo' || i.setType === 'rest_pause') return { seconds: 20, reason: 'Short pause between mini-sets (about 3–5 breaths).' };

  let base: number;
  let why: string;
  if (i.customSec != null) {
    base = i.customSec;
    why = 'Your rest setting for this exercise';
  } else if (i.category === 'cardio' || i.category === 'mobility' || i.category === 'stretching') {
    base = 30;
    why = 'Conditioning/mobility work';
  } else if (i.mechanic === 'compound') {
    base = i.repMax <= 6 ? 180 : i.repMax <= 10 ? 150 : 120;
    why = i.repMax <= 6 ? 'Heavy compound lift' : 'Compound lift';
  } else {
    base = i.repMax <= 10 ? 90 : 75;
    why = 'Isolation exercise';
  }
  if (i.strategy === 'fixed') return { seconds: i.customSec ?? i.defaultSec, reason: 'Fixed rest timer.' };

  let adj = 0;
  const notes: string[] = [];
  const rir = i.rir ?? (i.rpe != null ? 10 - i.rpe : null);
  if (i.setType === 'failure' || rir === 0) {
    adj += 30;
    notes.push('taken to failure');
  } else if (rir != null && rir <= 1) {
    adj += 15;
    notes.push('very hard set');
  } else if (rir != null && rir >= 4) {
    adj -= 15;
    notes.push('easier set');
  }
  if (i.goal === 'strength' && i.mechanic === 'compound') {
    adj += 30;
    notes.push('strength goal');
  } else if (i.goal === 'endurance') {
    adj -= 30;
    notes.push('endurance goal');
  }
  const seconds = r15(Math.min(420, Math.max(30, base + adj)));
  return { seconds, reason: notes.length ? `${why}; ${notes.join(', ')}.` : `${why}.` };
}
