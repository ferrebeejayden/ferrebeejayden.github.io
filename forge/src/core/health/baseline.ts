/** Personal baselines and training-load ratio used as readiness inputs. */

export function median(values: number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Median of past values, or null until there are at least `minCount` of them. */
export function baseline(values: number[], minCount = 5): number | null {
  return values.filter((x) => Number.isFinite(x)).length >= minCount ? median(values) : null;
}

/**
 * Recent hard sets relative to the typical amount for the same number of days.
 * 1 = normal, > 1 = more than usual. Null when there's too little history to compare
 * (fewer than `minBaseline` hard sets per window on average).
 */
export function loadRatio(recentHardSets: number, baselineHardSets: number, recentDays = 3, baselineDays = 28, minBaseline = 3): number | null {
  const typical = (baselineHardSets / baselineDays) * recentDays;
  if (!Number.isFinite(typical) || typical < minBaseline) return null;
  return recentHardSets / typical;
}
