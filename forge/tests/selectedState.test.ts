/**
 * Selected states in the UI kit (1.5.1 visual pass): what marks a selected control must reach
 * 3:1 against what is next to it (WCAG 1.4.11, non-text contrast) in every theme, accent and a
 * range of awkward custom accents, and never be colour alone.
 *
 * - Segmented: the selected segment's raised fill (surface3) on the track (surface2) is about
 *   1.1:1, so the selected segment is outlined in the accent (SEGMENT_BORDER).
 * - Chip: a selected chip is filled with the accent and an unselected one has a border.
 * - OptionList (radio cards) and weekday toggles: an accent border or fill plus a radio icon or
 *   filled shape.
 */
import { describe, expect, it } from 'vitest';

import { contrastRatio } from '@/ui/color';
import { ACCENTS, palette, SEGMENT_BORDER, THEME_IDS, type AccentChoice, type AccentKey } from '@/ui/tokens';

const ACCENT_KEYS: AccentChoice[] = ['theme', ...(Object.keys(ACCENTS) as AccentKey[])];
const CUSTOM = ['#000000', '#FFFFFF', '#808080', '#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#E0B0FF', '#123456', '#FEDCBA'];

function* palettes() {
  for (const theme of THEME_IDS) {
    for (const accent of ACCENT_KEYS) yield { name: `${theme}/${accent}`, c: palette(theme, accent) };
    for (const hex of CUSTOM) yield { name: `${theme}/custom ${hex}`, c: palette(theme, 'custom', hex) };
  }
}

describe('selected states reach 3:1 without relying on a faint fill', () => {
  it('the raised fill alone is too faint, which is why the segment is outlined', () => {
    for (const theme of THEME_IDS) {
      const c = palette(theme, 'theme');
      expect(contrastRatio(c.surface3, c.surface2)).toBeLessThan(3);
    }
    expect(SEGMENT_BORDER).toBeGreaterThanOrEqual(1.5);
  });

  it('Segmented: the accent outline is ≥ 3:1 on the track and on the selected fill', () => {
    const fails: string[] = [];
    for (const { name, c } of palettes()) {
      const track = contrastRatio(c.accent, c.surface2);
      const fill = contrastRatio(c.accent, c.surface3);
      if (track < 3 || fill < 3) fails.push(`${name}: ${track.toFixed(2)} on track, ${fill.toFixed(2)} on fill`);
    }
    expect(fails).toEqual([]);
  });

  it('Chip: a selected chip (accent fill) stands out ≥ 3:1 on screens and cards, its label ≥ 4.5:1', () => {
    const fails: string[] = [];
    for (const { name, c } of palettes()) {
      for (const [where, bg] of Object.entries({ bg: c.bg, surface: c.surface })) {
        const r = contrastRatio(c.accent, bg);
        if (r < 3) fails.push(`${name}: accent on ${where} ${r.toFixed(2)}`);
      }
      const label = contrastRatio(c.onAccent, c.accent);
      if (label < 4.5) fails.push(`${name}: label ${label.toFixed(2)}`);
    }
    expect(fails).toEqual([]);
  });
});
