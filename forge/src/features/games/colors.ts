/**
 * Game colours from the active theme, so every look (dark, light, custom, true black) gets
 * games in its own colours. Pure: tests/games.test.ts checks label contrast on every theme.
 */
import { contrastRatio, mixColor, readableOn } from '@/ui/color';
import type { Palette } from '@/ui/tokens';

import { GOAL_LEVEL } from './merge/logic';
import type { MemoryFace } from './memory/logic';

/** The text colour with the most contrast on `bg` (theme text, text on accent, black or white). */
export function labelOn(c: Pick<Palette, 'text' | 'onAccent'>, bg: string): string {
  const options = [c.text, c.onAccent, '#000000', '#FFFFFF'];
  return options.reduce((best, x) => (contrastRatio(x, bg) > contrastRatio(best, bg) + 0.01 ? x : best), options[0]);
}

/** Plate colours by level: from the raised surface towards the accent, then the secondary accent, gold for the goal. */
export function plateColors(c: Palette, level: number): { bg: string; fg: string; ring: string } {
  let bg: string;
  if (level >= GOAL_LEVEL) bg = c.gold;
  else if (level <= 5) bg = mixColor(c.surface3, c.accent, 0.2 + level * 0.16);
  else bg = mixColor(c.accent, c.accent2, (level - 5) / (GOAL_LEVEL - 5));
  const fg = labelOn(c, bg);
  return { bg, fg, ring: mixColor(bg, fg, 0.28) };
}

/** Opaque accent tint for matched memory cards (the palette's accentSoft is translucent, which contrast checks can't use). */
export function matchedCardBg(c: Palette): string {
  return mixColor(c.surface, c.accent, c.mode === 'light' ? 0.12 : 0.16);
}

/** Colour of each memory picture (meaningful graphics keep 3:1 on the card face). */
export function faceColor(c: Palette, face: MemoryFace, cardBg: string): string {
  const base: Record<MemoryFace, string> = {
    barbell: c.muscle.Chest,
    bicycle: c.muscle.Back,
    walk: c.muscle.Shoulders,
    water: c.info,
    heart: c.danger,
    stopwatch: c.muscle.Arms,
    trophy: c.gold,
    flame: c.warning,
    nutrition: c.success,
    bed: c.accent2,
    footsteps: c.muscle.Legs,
    medal: c.muscle.Core,
  };
  return readableOn(base[face], cardBg, 3);
}
