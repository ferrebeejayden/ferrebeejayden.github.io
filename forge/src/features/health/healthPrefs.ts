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
