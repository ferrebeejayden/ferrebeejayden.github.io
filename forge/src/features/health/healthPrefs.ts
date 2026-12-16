/** Health settings as live hooks (see db/repos/health/prefs and core/health/prefs). */
import { containersFor, type WaterContainer } from '@/core/health/prefs';
import { getHealthPrefs, type HealthPrefs } from '@/db/repos/health';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';

export function useHealthPrefs(): HealthPrefs {
  return useLive(getHealthPrefs, [], ['preferences']);
}

/** The water quick-add containers for the user's fluid unit (their own, else Glass and Bottle). */
export function useWaterContainers(): WaterContainer[] {
  const u = usePrefs().unit_fluid;
  return containersFor(useHealthPrefs().waterContainers, u);
}

/**
 * What a one-tap water button adds: the user's first container (Health › Water lets them set
 * these), else a glass in their unit. Home's water buttons and Quick log all use it, so "+" adds
 * the same amount everywhere.
 */
export function useQuickWater(): { ml: number; name: string } {
  const first = useWaterContainers()[0];
  const u = usePrefs().unit_fluid;
  return first ? { ml: first.ml, name: first.name } : { ml: u === 'oz' ? 236.6 : 250, name: 'Glass' };
}
