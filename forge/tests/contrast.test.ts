import { describe, expect, it } from 'vitest';

import { mixColor, parseColor, readableOn } from '@/ui/color';
import { composite, GLASS_HIGHLIGHT, glassComposites, heroSkin, screenBackdrop } from '@/ui/panels';
import { EMBLEM_SHEEN_ALPHA, emblemColors, rankColors, RANKS } from '@/ui/progression/model';
import {
  ACCENTS,
  badgeColors,
  DEFAULT_APPEARANCE,
  palette,
  resolvePalette,
  resolveTheme,
  SYSTEM_STYLE,
  THEME_IDS,
  THEMES,
  type AccentChoice,
  type AccentKey,
  type Palette,
  type ThemeId,
  type ThemeMode,
} from '@/ui/tokens';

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

/** Every theme, plus the pre-1.2 mode names (`dark` = Forge Original) that stored preferences may still hold. */
const MODES: (ThemeId | ThemeMode)[] = [...THEME_IDS, 'dark'];
const ACCENT_KEYS: AccentChoice[] = ['theme', ...(Object.keys(ACCENTS) as AccentKey[])];
/** Awkward custom accents: near-black, near-white, mid-grey, saturated primaries, pastel. */
const CUSTOM = ['#000000', '#FFFFFF', '#808080', '#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#3A86FF', '#E0B0FF', '#123456', '#FEDCBA'];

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
      const c = palette(mode, 'theme');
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
      const c = palette(mode, 'theme');
      expect(contrast(c.text, c.surface)).toBeGreaterThan(contrast(c.textMuted, c.surface));
      expect(contrast(c.textMuted, c.surface)).toBeGreaterThan(contrast(c.textFaint, c.surface) + 0.4);
    }
  });

  it('custom accents are fitted to every theme: accent text, button labels and tonal fills stay ≥ 4.5:1', () => {
    const fails: string[] = [];
    for (const theme of THEME_IDS)
      for (const hex of CUSTOM) {
        const c = palette(theme, 'custom', hex);
        for (const [sname, bg] of Object.entries({ bg: c.bg, surface: c.surface, surface2: c.surface2 })) {
          const r = contrast(c.accent, bg);
          if (r < 4.5) fails.push(`${theme}/${hex} accent ${c.accent} on ${sname}: ${r.toFixed(2)}`);
        }
        const on = contrast(c.onAccent, c.accent);
        if (on < 4.5) fails.push(`${theme}/${hex} onAccent on accent: ${on.toFixed(2)}`);
        const dim = contrast(c.accent, c.accentDim);
        if (dim < 4.5) fails.push(`${theme}/${hex} accent on accentDim: ${dim.toFixed(2)}`);
      }
    expect(fails).toEqual([]);
  });

  it('muscle-group, macro and achievement colours are visible against cards', () => {
    // Dark themes: ≥ 3:1 (WCAG non-text contrast). The light theme uses the validated
    // categorical chart steps, whose lightest members sit between 2:1 and 3:1 on white; the
    // data-viz rule for that case is that the colour never carries meaning alone, so every
    // use (muscle chips, legends, heat-map labels) shows the group's name next to it.
    const fails: string[] = [];
    for (const theme of THEME_IDS) {
      const c = palette(theme, 'theme');
      const min = c.mode === 'light' ? 2 : 3;
      const marks = { ...c.muscle, protein: c.protein, carbs: c.carbs, fat: c.fat, gold: c.gold };
      for (const [k, fg] of Object.entries(marks)) {
        const r = contrast(fg, c.surface);
        if (r < min) fails.push(`${theme} ${k} ${fg} on surface: ${r.toFixed(2)}`);
      }
    }
    expect(fails).toEqual([]);
  });

  it('Forge Original keeps the exact colours of earlier versions (existing users see no change)', () => {
    const before = { bg: '#0B0C0E', accent: '#C6F36B' };
    const c = palette('original', 'lime');
    expect(c.bg).toBe(before.bg);
    expect(c.accent).toBe(before.accent);
    expect(palette('dark', 'lime')).toEqual(palette('original', 'lime'));
  });

  it('resolves stored preferences from older versions and unknown values safely', () => {
    expect(resolveTheme('dark')).toBe('original');
    expect(resolveTheme('oled')).toBe('oled');
    expect(resolveTheme('light')).toBe('light');
    expect(resolveTheme('system', 'light')).toBe('light');
    expect(resolveTheme('system', 'dark')).toBe('graphite');
    expect(resolveTheme('system', 'dark', { dark: 'original', light: 'paper' })).toBe('original');
    expect(resolveTheme('system', 'light', { dark: 'original', light: 'paper' })).toBe('paper');
    expect(resolveTheme('nonsense')).toBe('original');
    expect(resolveTheme(null)).toBe('original');
    for (const id of THEME_IDS) expect(THEMES[id].id).toBe(id);
  });
});

describe('coloured icon tiles', () => {
  // IconTile draws a coloured icon on a tint of the same colour; light muscle and category
  // colours (teal, pink, orange) fell under 3:1 in light mode before readableOn adjusted them.
  it('every muscle, category, status and accent icon is ≥ 3:1 on its tile in every theme', () => {
    const fails: string[] = [];
    for (const mode of MODES)
      for (const accent of ACCENT_KEYS) {
        const c = palette(mode, accent);
        const colours = { ...c.muscle, ...c.category, accent: c.accent, success: c.success, warning: c.warning, danger: c.danger, info: c.info, gold: c.gold };
        for (const [name, fg] of Object.entries(colours)) {
          const bg = mixColor(c.surface, fg, c.mode === 'light' ? 0.12 : 0.18);
          const r = contrast(readableOn(fg, bg), bg);
          if (r < 3) fails.push(`${mode}/${accent} ${name} ${fg} on ${bg}: ${r.toFixed(2)}`);
        }
      }
    expect(fails).toEqual([]);
  });

  it('keeps a colour unchanged when it already has enough contrast', () => {
    expect(readableOn('#000000', '#FFFFFF')).toBe('#000000');
    expect(readableOn('#F47230', '#FEEEE6')).not.toBe('#F47230');
  });
});

describe('System look and glass panels (Appearance → Style)', () => {
  /** Every look, plus custom looks in each mode (default and awkward colours), with glass panels on. */
  function glassPalettes(): { name: string; c: Palette }[] {
    const out: { name: string; c: Palette }[] = [];
    for (const mode of MODES) for (const accent of ACCENT_KEYS) out.push({ name: `${mode}/${accent}`, c: palette(mode, accent) });
    const customs: [ThemeMode, string | null, string | null][] = [
      ['dark', null, null],
      ['dark', '#1A0F2E', '#2A1B47'],
      ['light', null, null],
      ['light', '#FFF4E0', '#FFFFFF'],
      ['oled', null, null],
    ];
    for (const [mode, background, surface] of customs)
      for (const accent of ['theme', 'custom'] as const) {
        const appearance = { ...DEFAULT_APPEARANCE, ...SYSTEM_STYLE, mode, background, surface };
        const { c } = resolvePalette({ pref: 'custom', accent, customAccent: '#FF3366', appearance });
        out.push({ name: `custom ${mode} ${background ?? 'default'}/${accent}`, c });
      }
    return out;
  }
  const textTones = (c: Palette) => ({
    text: c.text,
    textMuted: c.textMuted,
    textFaint: c.textFaint,
    accent: c.accent,
    accent2: c.accent2,
    gold: c.gold,
    success: c.success,
    warning: c.warning,
    danger: c.danger,
    info: c.info,
  });

  it('System has its own electric and ice blues, fitted to AA, and is a dark look', () => {
    const c = palette('hud', 'theme');
    expect(THEMES.hud.name).toBe('System');
    expect(c.mode).toBe('dark');
    expect(c.accent.toUpperCase()).toBe('#3E9BFF');
    expect(c.accent2.toUpperCase()).toBe('#7FDBFF');
    // The shared blue key elsewhere keeps its own colour (no other look changes).
    expect(palette('midnight', 'theme').accent).not.toBe(c.accent);
    for (const [tone, fg] of Object.entries(textTones(c))) for (const bg of [c.bg, c.surface, c.surface2, c.surface3]) expect(contrast(fg, bg), `${tone} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it('every text tone is ≥ 4.5:1 on a glass panel as drawn (fill over the background and the backdrop, with and without the highlight)', () => {
    const fails: string[] = [];
    for (const { name, c } of glassPalettes())
      for (const bg of glassComposites(c))
        for (const [tone, fg] of Object.entries(textTones(c))) {
          const r = contrast(fg, bg);
          if (r < 4.5) fails.push(`${name} ${tone} ${fg} on glass ${bg}: ${r.toFixed(2)}`);
        }
    expect(fails).toEqual([]);
  });

  it('every text tone is ≥ 4.5:1 on emphasised glass panels (hero cards, accent and gold system panels)', () => {
    const fails: string[] = [];
    const ui = { panels: 'glass' as const };
    for (const { name, c } of glassPalettes())
      for (const [tint, hex] of Object.entries({ accent: c.accent, gold: c.gold })) {
        const fill = heroSkin(c, ui, hex).backgroundColor;
        const unders = [c.bg, ...(screenBackdrop(c, ui) ?? [])];
        const hl = c.mode === 'light' ? GLASS_HIGHLIGHT.light : GLASS_HIGHLIGHT.dark;
        for (const u of unders) {
          const base = composite(fill, u);
          for (const bg of [base, mixColor(base, '#FFFFFF', hl)])
            for (const [tone, fg] of Object.entries(textTones(c))) {
              const r = contrast(fg, bg);
              if (r < 4.5) fails.push(`${name} ${tone} on ${tint} hero ${bg}: ${r.toFixed(2)}`);
            }
        }
      }
    expect(fails).toEqual([]);
  });

  it('sheets keep AA under the glass highlight', () => {
    const fails: string[] = [];
    for (const { name, c } of glassPalettes()) {
      const bg = mixColor(c.surface, '#FFFFFF', c.mode === 'light' ? GLASS_HIGHLIGHT.light : GLASS_HIGHLIGHT.dark);
      for (const [tone, fg] of Object.entries(textTones(c))) {
        const r = contrast(fg, bg);
        if (r < 4.5) fails.push(`${name} ${tone} on sheet ${bg}: ${r.toFixed(2)}`);
      }
    }
    expect(fails).toEqual([]);
  });

  it('System tab bar labels are readable', () => {
    const c = palette('hud', 'theme');
    const bar = composite(c.tabBar, c.bg);
    for (const fg of [c.text, c.textMuted, c.textFaint, c.accent]) expect(contrast(fg, bar)).toBeGreaterThanOrEqual(4.5);
  });

  it('rank and level emblems: letters ≥ 4.5:1 on the fill, outlines ≥ 3:1 on solid and glass panels, in every look', () => {
    const fails: string[] = [];
    for (const { name, c } of glassPalettes()) {
      const under = [c.surface, ...glassComposites(c)];
      const sets = { ...Object.fromEntries(RANKS.map((r) => [`rank ${r}`, rankColors(c, r)])), level: emblemColors(c, c.accent), gold: emblemColors(c, c.gold) };
      for (const [k, e] of Object.entries(sets)) {
        const ink = contrast(e.ink, e.fill);
        if (ink < 4.5) fails.push(`${name} ${k} ink ${e.ink} on ${e.fill}: ${ink.toFixed(2)}`);
        // The middle of the holographic sheen (progression effects, and always on rank S).
        const mid = mixColor(e.fill, e.sheen, c.mode === 'light' ? EMBLEM_SHEEN_ALPHA.light : EMBLEM_SHEEN_ALPHA.dark);
        const inkMid = contrast(e.ink, mid);
        if (inkMid < 4.5) fails.push(`${name} ${k} ink ${e.ink} on sheen ${mid}: ${inkMid.toFixed(2)}`);
        for (const bg of under) {
          const r = contrast(e.stroke, bg);
          if (r < 3) fails.push(`${name} ${k} outline ${e.stroke} on ${bg}: ${r.toFixed(2)}`);
        }
      }
    }
    expect(fails).toEqual([]);
  });
});
