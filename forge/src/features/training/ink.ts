/**
 * Category and muscle colours are tuned for dots, bars and dark surfaces; some light-theme
 * shades are too pale for an icon on their own tint. `iconInk` deepens such a colour just
 * enough for 3:1 (the WCAG minimum for meaningful graphics) against its background.
 */
import { contrastRatio, mixColor } from '@/ui/color';
import type { Palette } from '@/ui/tokens';

/** IconTile's tint behind an icon of this colour (see src/ui/components.tsx). */
export const tileTint = (c: Pick<Palette, 'mode' | 'surface'>, color: string) => mixColor(c.surface, color, c.mode === 'light' ? 0.12 : 0.18);

/**
 * `color`, darkened towards the text colour until it reaches 3:1 on `bg` (default: the
 * IconTile tint it will sit on). Dark themes pass already, so they are returned unchanged.
 */
export function iconInk(c: Pick<Palette, 'mode' | 'surface' | 'text'>, color: string, bg?: string): string {
  let out = color;
  for (let i = 1; i <= 8 && contrastRatio(out, bg ?? tileTint(c, out)) < 3; i++) out = mixColor(color, c.text, i * 0.1);
  return out;
}
