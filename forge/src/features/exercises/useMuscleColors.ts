import type { MuscleMapColors } from '@/ui/MuscleMap';
import { useTheme } from '@/ui/theme';

/** Muscle map colours for the current theme; `surface` is the card the map sits on. */
export function useMuscleColors(surface?: string): MuscleMapColors {
  const { c } = useTheme();
  const bg = surface ?? c.surface;
  return { base: c.surface3, outline: bg, accent: c.accent, background: bg, label: c.textMuted };
}
