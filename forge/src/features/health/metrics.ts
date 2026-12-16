/**
 * One colour, icon and name per health metric, used everywhere the metric appears (Health
 * dashboard cards, detail screen headers, list rows, chart bars), so "sleep" always looks like
 * sleep. Colours come from the theme palette and are adjusted, if needed, to at least 3:1
 * against the card surfaces (WCAG non-text contrast). They are only ever used for icons, bars,
 * rings and dots, never for text, and always sit next to the metric's name.
 *
 * Pure: no React or React Native imports, so it is unit tested (tests/redesignHelpers.test.ts).
 */
import { contrastRatio, mixColor } from '@/ui/color';
import type { IconName } from '@/ui/primitives';
import type { Palette } from '@/ui/tokens';

export const HEALTH_METRICS = ['steps', 'sleep', 'water', 'weight', 'heart', 'recovery', 'cardio', 'mobility', 'habits', 'supplements', 'body', 'measurements', 'bodyFat', 'photos', 'connections', 'import'] as const;
export type HealthMetric = (typeof HEALTH_METRICS)[number];

export interface HealthMetricMeta {
  label: string;
  icon: IconName;
}

export const HEALTH_METRIC_META: Record<HealthMetric, HealthMetricMeta> = {
  steps: { label: 'Steps', icon: 'footsteps-outline' },
  sleep: { label: 'Sleep', icon: 'moon-outline' },
  water: { label: 'Water', icon: 'water-outline' },
  weight: { label: 'Weight', icon: 'scale-outline' },
  heart: { label: 'Resting heart rate', icon: 'heart-outline' },
  recovery: { label: 'Recovery', icon: 'pulse-outline' },
  cardio: { label: 'Cardio', icon: 'bicycle-outline' },
  mobility: { label: 'Mobility', icon: 'leaf-outline' },
  habits: { label: 'Habits', icon: 'checkmark-done-outline' },
  supplements: { label: 'Supplements', icon: 'medkit-outline' },
  body: { label: 'Body', icon: 'body-outline' },
  measurements: { label: 'Measurements', icon: 'resize-outline' },
  bodyFat: { label: 'Body fat', icon: 'analytics-outline' },
  photos: { label: 'Progress photos', icon: 'images-outline' },
  connections: { label: 'Health connections', icon: 'sync-outline' },
  import: { label: 'Import from a file', icon: 'document-outline' },
};

/** The palette token behind each metric (before the contrast adjustment). */
function baseColor(c: Palette, m: HealthMetric): string {
  switch (m) {
    case 'sleep':
      return c.info;
    case 'water':
      return c.muscle.Shoulders;
    case 'steps':
      return c.success;
    case 'weight':
    case 'body':
      return c.muscle.Arms;
    case 'measurements':
    case 'bodyFat':
      return c.fat;
    case 'heart':
    case 'recovery':
      return c.muscle.Legs;
    case 'cardio':
      return c.category.cardio;
    case 'mobility':
      return c.category.mobility;
    case 'habits':
      return c.accent;
    case 'supplements':
    case 'photos':
      return c.muscle.Chest;
    case 'connections':
    case 'import':
      return c.textMuted;
  }
}

/**
 * `color`, moved toward `toward` in small steps until it reaches `min`:1 against every
 * background `against(candidate)` returns (unchanged when it already does). Backgrounds are a
 * function so a tint made from the colour itself can be checked too.
 */
export function ensureContrast(color: string, against: (candidate: string) => string[], toward: string, min = 3): string {
  const ok = (x: string) => against(x).every((bg) => contrastRatio(x, bg) >= min);
  if (ok(color)) return color;
  for (let t = 0.05; t <= 1.0001; t += 0.05) {
    const next = mixColor(color, toward, t);
    if (ok(next)) return next;
  }
  return toward;
}

/** Tint behind an icon tile (matches IconTile in src/ui/components). */
export function tileTint(c: Palette, color: string): string {
  return mixColor(c.surface, color, c.mode === 'light' ? 0.12 : 0.18);
}

/**
 * Colour for a health metric in this palette: ≥ 3:1 on the card surfaces and on its own icon
 * tile tint, in every theme (tests/redesignHelpers.test.ts checks all of them).
 */
export function healthMetricColor(c: Palette, m: HealthMetric): string {
  return ensureContrast(baseColor(c, m), (x) => [c.surface, c.surface2, tileTint(c, x)], c.text);
}

/** All metric colours for a palette (memoise per theme in components). */
export function healthMetricColors(c: Palette): Record<HealthMetric, string> {
  return Object.fromEntries(HEALTH_METRICS.map((m) => [m, healthMetricColor(c, m)])) as Record<HealthMetric, string>;
}
