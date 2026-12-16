/**
 * Nutrition preferences (`preferences.nutrition_json`, 1.6). Other keys in the JSON (written by
 * other screens) are kept as they are.
 */
import type { AssumptionOverrides } from '@/core/nutrition/forgeEstimate';

import { emit } from '../../bus';
import { db } from '../../driver';
import { json, parseJson } from '../../helpers';

export type NutritionMode = 'simple' | 'advanced';

export interface NutritionPrefs {
  /** simple: calories and protein only; advanced: every macro, formats and weekday targets. */
  mode: NutritionMode;
  /** Bounded auto-adjust after check-ins. Off unless the person turns it on. */
  autoAdjust: { enabled: boolean };
  /** Show the "check-in ready" prompts (the check-in itself stays available). */
  checkinPrompts: boolean;
  /** Nutrition suggestions in Coach and on Home. */
  coaching: boolean;
  /** The person's edited Forge assumptions ("Adjust assumptions"); null = defaults. */
  assumptions: AssumptionOverrides | null;
  /** The edited assumptions are in use (kept when switched off, so nothing typed is lost). */
  useAssumptions: boolean;
  /** "How do you train now?" was dismissed (older profiles); Forge stops asking. */
  currentActivityAskDismissed: boolean;
  /** Steps under "Not sure": the daily-life level picked. */
  notSureLevel: string | null;
  /** Fiber in the day summary, on Home and in the diary (audit NU-19). On unless turned off. */
  showFiber: boolean;
}

export const DEFAULT_NUTRITION_PREFS: NutritionPrefs = {
  mode: 'advanced',
  autoAdjust: { enabled: false },
  checkinPrompts: true,
  coaching: true,
  assumptions: null,
  useAssumptions: false,
  currentActivityAskDismissed: false,
  notSureLevel: null,
  showFiber: true,
};

const PREFS_ID = 'me';

function rawPrefs(): Record<string, unknown> {
  const r = db().get<{ nutrition_json: string | null }>('SELECT nutrition_json FROM preferences WHERE id = ?', [PREFS_ID]);
  const v = parseJson<unknown>(r?.nutrition_json ?? null, null);
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export function getNutritionPrefs(): NutritionPrefs {
  const r = rawPrefs();
  const auto = r.autoAdjust && typeof r.autoAdjust === 'object' ? (r.autoAdjust as { enabled?: unknown }) : {};
  return {
    mode: r.mode === 'simple' ? 'simple' : 'advanced',
    autoAdjust: { enabled: auto.enabled === true },
    checkinPrompts: r.checkinPrompts !== false,
    coaching: r.coaching !== false,
    assumptions: r.assumptions && typeof r.assumptions === 'object' ? (r.assumptions as AssumptionOverrides) : null,
    useAssumptions: r.useAssumptions === true,
    currentActivityAskDismissed: r.currentActivityAskDismissed === true,
    notSureLevel: typeof r.notSureLevel === 'string' ? r.notSureLevel : null,
    showFiber: r.showFiber !== false,
  };
}

export function updateNutritionPrefs(patch: Partial<NutritionPrefs>): void {
  const next = { ...rawPrefs(), ...patch };
  db().run('UPDATE preferences SET nutrition_json = ?, updated_at = ? WHERE id = ?', [json(next), Date.now(), PREFS_ID]);
  emit('preferences');
}
