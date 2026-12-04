import { describe, expect, it } from 'vitest';

import { parseColor } from '@/ui/color';
import { ACCENTS, badgeColors, palette, type AccentKey, type ThemeMode } from '@/ui/tokens';

/** WCAG 2.x relative luminance / contrast ratio. */
function lum(hex: string): number {
  const rgb = parseColor(hex)!;
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const MODES: ThemeMode[] = ['dark', 'oled', 'light'];
const ACCENT_KEYS = Object.keys(ACCENTS) as AccentKey[];

describe('theme tokens meet WCAG AA contrast', () => {
  it('every text tone is ≥ 4.5:1 on the screen, card and input surfaces', () => {
    const fails: string[] = [];
    for (const mode of MODES)
      for (const accent of ACCENT_KEYS) {
        const c = palette(mode, accent);
        const tones = { text: c.text, textMuted: c.textMuted, textFaint: c.textFaint, accent: c.accent, success: c.success, warning: c.warning, danger: c.danger, info: c.info };
        for (const [tone, fg] of Object.entries(tones))
          for (const [sname, bg] of Object.entries({ bg: c.bg, surface: c.surface, surface2: c.surface2 })) {
            const r = contrast(fg, bg);
            if (r < 4.5) fails.push(`${mode}/${accent} ${tone} ${fg} on ${sname} ${bg}: ${r.toFixed(2)}`);
          }
      }
    expect(fails).toEqual([]);
  });

  it('secondary text stays readable on raised (surface3) chips and pressed rows', () => {
    const fails: string[] = [];
    for (const mode of MODES) {
      const c = palette(mode, 'lime');
      for (const [tone, fg] of Object.entries({ text: c.text, textMuted: c.textMuted })) {
        const r = contrast(fg, c.surface3);
        if (r < 4.5) fails.push(`${mode} ${tone} on surface3: ${r.toFixed(2)}`);
      }
    }
    expect(fails).toEqual([]);
  });

  it('text on accent buttons and accent text on tonal (accentDim) fills is ≥ 4.5:1', () => {
    const fails: string[] = [];
    for (const mode of MODES)
      for (const accent of ACCENT_KEYS) {
        const c = palette(mode, accent);
        const a = contrast(c.onAccent, c.accent);
        const t = contrast(c.accent, c.accentDim);
        if (a < 4.5) fails.push(`${mode}/${accent} onAccent on accent: ${a.toFixed(2)}`);
        if (t < 4.5) fails.push(`${mode}/${accent} accent on accentDim: ${t.toFixed(2)}`);
      }
    expect(fails).toEqual([]);
  });

  it('badge text is ≥ 4.5:1 on its tint for every tone', () => {
    const fails: string[] = [];
    for (const mode of MODES)
      for (const accent of ACCENT_KEYS)
        for (const [tone, [bg, fg]] of Object.entries(badgeColors(palette(mode, accent)))) {
          const r = contrast(fg, bg);
          if (r < 4.5) fails.push(`${mode}/${accent} ${tone} ${fg} on ${bg}: ${r.toFixed(2)}`);
        }
    expect(fails).toEqual([]);
  });

  it('keeps a visible hierarchy: faint text is lighter-weight than muted, muted than primary', () => {
    for (const mode of MODES) {
      const c = palette(mode, 'lime');
      expect(contrast(c.text, c.surface)).toBeGreaterThan(contrast(c.textMuted, c.surface));
      expect(contrast(c.textMuted, c.surface)).toBeGreaterThan(contrast(c.textFaint, c.surface) + 0.4);
    }
  });
});
