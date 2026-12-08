/**
 * Settings › Appearance editor and the onboarding quick picker (src/features/settings/appearance/model.ts):
 * - looks change colours only, never layout; Match device chooses its dark and light looks;
 * - custom colours start from the current look, and every edit stays readable (adjusted and
 *   reported when needed);
 * - switching dark / light / true black keeps the colour family;
 * - the quick picker's families map to the right presets;
 * - colour helpers (HSL, ΔE, names, swatches) behave.
 */
import { describe, expect, it } from 'vitest';

import {
  accentAdjusted,
  accentKeyPatch,
  applyPatch,
  colourName,
  colourNotes,
  colourPatch,
  convertCustomMode,
  currentColour,
  customTilePatch,
  deltaE,
  FAMILIES,
  familyOf,
  familyPatch,
  hexToHsl,
  hslToHex,
  isDefaultLayout,
  matchDevicePatch,
  modeOf,
  modePatch,
  paletteOf,
  presetPatch,
  PRESET_ORDER,
  quickModeOf,
  resetAllPatch,
  resetColourPatch,
  resetLayoutPatch,
  seedCustomPatch,
  shownTheme,
  swatchesFor,
  type LookState,
} from '@/features/settings/appearance/model';
import { themeSummary } from '@/features/settings/themeSummary';
import { contrastRatio } from '@/ui/color';
import { customSurfaces, DEFAULT_APPEARANCE, palette, THEME_IDS, THEMES, widgetFrame, uiMetrics, type ThemeMode } from '@/ui/tokens';

const base: LookState = { theme: 'graphite', accent: 'theme', custom_accent: null, appearance: DEFAULT_APPEARANCE };
const shaped: LookState = { ...base, appearance: { ...DEFAULT_APPEARANCE, density: 'compact', radius: 'round', borders: 'none', navLabels: 'hidden', widgets: 'outlined', motion: 'reduced' } };
const MODES: ThemeMode[] = ['dark', 'light', 'oled'];

describe('preset looks', () => {
  it('offer every theme once, neutral first and the 1.x lime look last', () => {
    expect([...PRESET_ORDER].sort()).toEqual([...THEME_IDS].sort());
    expect(PRESET_ORDER[0]).toBe('graphite');
    expect(PRESET_ORDER.at(-1)).toBe('original');
  });

  it('set the theme with its own accent and secondary, and keep every layout setting', () => {
    const s = applyPatch({ ...shaped, accent: 'pink', appearance: { ...shaped.appearance, secondary: 'red' } }, presetPatch(shaped, 'royal'));
    expect(s.theme).toBe('royal');
    expect(s.accent).toBe('theme');
    expect(s.appearance.secondary).toBeNull();
    const { secondary: _a, ...layoutAfter } = s.appearance;
    const { secondary: _b, ...layoutBefore } = shaped.appearance;
    expect(layoutAfter).toEqual(layoutBefore);
  });

  it('with Match device on, choose the dark or light look instead of leaving it', () => {
    const sys: LookState = { ...base, theme: 'system' };
    expect(applyPatch(sys, presetPatch(sys, 'paper'))).toMatchObject({ theme: 'system', appearance: { systemLight: 'paper', systemDark: 'graphite' } });
    expect(applyPatch(sys, presetPatch(sys, 'ember'))).toMatchObject({ theme: 'system', appearance: { systemDark: 'ember', systemLight: 'light' } });
    expect(applyPatch(sys, presetPatch(sys, 'oled')).appearance.systemDark).toBe('oled');
  });
});

describe('Match device', () => {
  it('turning it on uses the current look for its mode; off keeps what is shown', () => {
    const on = applyPatch({ ...base, theme: 'midnight' }, matchDevicePatch({ ...base, theme: 'midnight' }, true, 'dark'));
    expect(on).toMatchObject({ theme: 'system', appearance: { systemDark: 'midnight', systemLight: 'light' } });
    const onLight = applyPatch({ ...base, theme: 'paper' }, matchDevicePatch({ ...base, theme: 'paper' }, true, 'dark'));
    expect(onLight.appearance.systemLight).toBe('paper');
    expect(applyPatch(on, matchDevicePatch(on, false, 'light')).theme).toBe('light');
    expect(applyPatch(on, matchDevicePatch(on, false, 'dark')).theme).toBe('midnight');
  });
});

describe('custom colours', () => {
  it('start from the current look, so nothing changes until a colour is edited', () => {
    for (const id of THEME_IDS) {
      const s: LookState = { ...base, theme: id };
      const custom = applyPatch(s, seedCustomPatch(s, 'dark'));
      expect(custom.theme).toBe('custom');
      const before = paletteOf(s, 'dark').c;
      const after = paletteOf(custom, 'dark');
      expect(after.adjusted, id).toEqual([]);
      expect(after.c.bg, id).toBe(before.bg.toLowerCase());
      expect(after.c.surface, id).toBe(before.surface.toLowerCase());
      expect(after.c.mode).toBe(before.mode);
      // Accent and secondary are the same colours (within rounding of the fitting).
      expect(deltaE(after.c.accent, before.accent), id).toBeLessThan(3);
      expect(deltaE(after.c.accent2, before.accent2), id).toBeLessThan(3);
    }
  });

  it('editing the background of a preset makes it custom; the Custom tile restores saved colours', () => {
    const p = colourPatch({ ...base, theme: 'ember' }, 'background', '#101820', 'dark');
    expect(p.theme).toBe('custom');
    expect(p.appearance).toMatchObject({ mode: 'dark', background: '#101820', surface: THEMES.ember.surfaces.surface });
    expect(p.accent).toBe('orange');
    const back: LookState = { ...base, theme: 'midnight', appearance: p.appearance! };
    expect(customTilePatch(back, 'dark')).toEqual({ theme: 'custom' });
    expect(customTilePatch({ ...base, theme: 'light' }, 'dark').appearance).toMatchObject({ mode: 'light', background: THEMES.light.surfaces.bg });
  });

  it('true black keeps a pure black background', () => {
    const s = applyPatch({ ...base, theme: 'oled' }, seedCustomPatch({ ...base, theme: 'oled' }, 'dark'));
    expect(s.appearance.background).toBeNull();
    expect(paletteOf(s, 'dark').c.bg).toBe('#000000');
    expect(colourPatch(s, 'background', '#202020', 'dark').appearance).toBeUndefined();
    expect(applyPatch(s, colourPatch(s, 'surface', '#101010', 'dark')).appearance.surface).toBe('#101010');
  });

  it('accent and secondary colours are saved as given and reset to the look’s own', () => {
    expect(colourPatch(base, 'accent', '#3a86ff', 'dark')).toEqual({ accent: 'custom', custom_accent: '#3a86ff' });
    expect(colourPatch(base, 'accent', 'nope', 'dark')).toEqual({});
    expect(colourPatch(base, 'secondary', '#F0A', 'dark').appearance?.secondary).toBe('#ff00aa');
    expect(resetColourPatch({ ...base, accent: 'custom' }, 'accent')).toEqual({ accent: 'theme' });
    const custom: LookState = { ...base, theme: 'custom', appearance: { ...DEFAULT_APPEARANCE, background: '#111111' } };
    expect(resetColourPatch(custom, 'background').appearance?.background).toBeNull();
    expect(resetColourPatch(base, 'background')).toEqual({});
  });

  it('preset accent and secondary keys are stored as “theme” / null when they are the look’s own', () => {
    expect(accentKeyPatch(base, 'accent', 'steel', 'dark')).toEqual({ accent: 'theme' });
    expect(accentKeyPatch(base, 'accent', 'violet', 'dark')).toEqual({ accent: 'violet' });
    expect(accentKeyPatch(base, 'secondary', 'teal', 'dark').appearance?.secondary).toBeNull();
    expect(accentKeyPatch(base, 'secondary', 'pink', 'dark').appearance?.secondary).toBe('pink');
  });

  it('the editor starts from the colours in use', () => {
    expect(currentColour(base, 'background', 'dark')).toBe(THEMES.graphite.surfaces.bg);
    expect(currentColour({ ...base, accent: 'custom', custom_accent: '#123456' }, 'accent', 'dark')).toBe('#123456');
    expect(currentColour(base, 'accent', 'dark')).toBe(palette('graphite').accent);
  });
});

describe('contrast feedback', () => {
  it('notes custom colours that had to change, with what was chosen and what is shown', () => {
    const s: LookState = { theme: 'custom', accent: 'custom', custom_accent: '#0000FF', appearance: { ...DEFAULT_APPEARANCE, mode: 'dark', background: '#C0C0C0', secondary: '#000080' } };
    const notes = colourNotes(s, 'dark');
    expect(notes.map((n) => n.role).sort()).toEqual(['accent', 'background', 'secondary']);
    const c = paletteOf(s, 'dark').c;
    for (const n of notes) {
      expect(n.chosen).not.toBe(n.shown);
      expect(contrastRatio(c.text, c.bg)).toBeGreaterThanOrEqual(7);
    }
    expect(notes.find((n) => n.role === 'background')).toMatchObject({ chosen: '#c0c0c0', shown: c.bg });
  });

  it('says nothing for colours that were fine or presets (already shown fitted)', () => {
    expect(colourNotes(base, 'dark')).toEqual([]);
    for (const id of THEME_IDS) expect(colourNotes({ ...base, theme: id, accent: 'pink', appearance: { ...DEFAULT_APPEARANCE, secondary: 'violet' } }, 'dark'), id).toEqual([]);
    expect(colourNotes({ ...base, accent: 'custom', custom_accent: palette('graphite').accent }, 'dark')).toEqual([]);
  });

  it('accentAdjusted ignores tiny fitting nudges and invalid input', () => {
    expect(accentAdjusted('#8AA9E3', '#8aa9e3')).toBe(false);
    expect(accentAdjusted('#8AA9E3', '#8DABE4')).toBe(false);
    expect(accentAdjusted('#0000FF', '#7070FF')).toBe(true);
    expect(accentAdjusted('blue', '#7070FF')).toBe(false);
  });

  it('every edit the editor can make stays readable: swatches, converted modes and odd colours', () => {
    const odd = ['#000000', '#FFFFFF', '#808080', '#FF0000', '#00FF00', '#FFFF00', '#5A2D82', '#F5E6C8'];
    const fails: string[] = [];
    for (const mode of MODES)
      for (const role of ['background', 'surface', 'accent', 'secondary'] as const)
        for (const hex of [...swatchesFor(role, mode), ...odd]) {
          const start: LookState = { ...base, theme: 'custom', appearance: { ...DEFAULT_APPEARANCE, mode } };
          const c = paletteOf(applyPatch(start, colourPatch(start, role, hex, 'dark')), 'dark').c;
          for (const [name, fg, min] of [
            ['text', c.text, 7],
            ['muted', c.textMuted, 4.5],
            ['accent', c.accent, 4.5],
            ['accent2', c.accent2, 4.5],
          ] as const)
            for (const bg of [c.bg, c.surface]) if (contrastRatio(fg, bg) < min) fails.push(`${mode} ${role} ${hex}: ${name} ${contrastRatio(fg, bg).toFixed(2)}`);
          if (contrastRatio(c.onAccent, c.accent) < 4.5) fails.push(`${mode} ${role} ${hex}: onAccent`);
        }
    expect(fails).toEqual([]);
  });
});

describe('dark, light and true black', () => {
  it('presets keep their colour family', () => {
    const royal: LookState = { ...base, theme: 'royal' };
    const light = applyPatch(royal, modePatch(royal, 'light', 'dark'));
    expect(light).toMatchObject({ theme: 'light', accent: 'violet' });
    const oled = applyPatch(light, modePatch(light, 'oled', 'dark'));
    expect(oled).toMatchObject({ theme: 'oled', accent: 'violet' });
    expect(applyPatch(oled, modePatch(oled, 'dark', 'dark'))).toMatchObject({ theme: 'royal', accent: 'theme' });
    expect(applyPatch({ ...base, theme: 'paper' }, modePatch({ ...base, theme: 'paper' }, 'dark', 'dark'))).toMatchObject({ theme: 'evergreen', accent: 'theme' });
    expect(applyPatch(base, modePatch(base, 'light', 'dark'))).toMatchObject({ theme: 'light', accent: 'theme' });
    expect(modePatch(base, 'dark', 'dark')).toEqual({});
    // A custom accent stays custom.
    const pinkish: LookState = { ...base, theme: 'ember', accent: 'custom', custom_accent: '#ff3388' };
    expect(applyPatch(pinkish, modePatch(pinkish, 'light', 'dark'))).toMatchObject({ theme: 'light', accent: 'custom' });
  });

  it('custom colours are converted to suit the new mode without adjustments', () => {
    const fails: string[] = [];
    for (const from of MODES)
      for (const to of MODES)
        for (const bg of [...swatchesFor('background', from), null])
          for (const card of [swatchesFor('surface', from)[4], null]) {
            const conv = convertCustomMode(from, to, bg, card);
            const r = customSurfaces(to, conv.background, conv.surface);
            if (r.adjusted.length) fails.push(`${from}→${to} ${bg}/${card}: ${r.adjusted.join(',')} (${conv.background}/${conv.surface})`);
          }
    expect(fails).toEqual([]);
    const s: LookState = { ...base, theme: 'custom', appearance: { ...DEFAULT_APPEARANCE, mode: 'dark', background: '#0A1430', surface: '#14204A' } };
    const light = applyPatch(s, modePatch(s, 'light', 'dark'));
    expect(light.appearance.mode).toBe('light');
    expect(Math.abs(hexToHsl(light.appearance.background!).h - hexToHsl('#0A1430').h)).toBeLessThan(4);
    expect(modeOf(light, 'dark')).toBe('light');
  });
});

describe('onboarding quick picker', () => {
  it('maps every family to its dark preset, Light with its accent, or both with Match device', () => {
    for (const f of FAMILIES) {
      const dark = applyPatch(shaped, familyPatch(shaped, f.key, 'dark'));
      expect(dark.theme).toBe(f.dark);
      expect(familyOf(dark, 'dark')).toBe(f.key);
      expect(quickModeOf(dark, 'dark')).toBe('dark');
      const light = applyPatch(shaped, familyPatch(shaped, f.key, 'light'));
      expect(light.theme).toBe('light');
      expect(paletteOf(light, 'dark').c.accent).toBe(palette('light', f.accent).accent);
      expect(familyOf(light, 'dark')).toBe(f.key);
      const sys = applyPatch(shaped, familyPatch(shaped, f.key, 'system'));
      expect(quickModeOf(sys, 'light')).toBe('system');
      expect(shownTheme(sys, 'dark')).toBe(f.dark);
      expect(shownTheme(sys, 'light')).toBe('light');
      expect(paletteOf(sys, 'dark').c.accent).toBe(palette(f.dark).accent);
      expect(paletteOf(sys, 'light').c.accent).toBe(palette('light', f.accent).accent);
      expect(familyOf(sys, 'light')).toBe(f.key);
      // Layout choices made before onboarding's picker are kept.
      expect(sys.appearance.density).toBe('compact');
    }
  });

  it('new installs start on Neutral, dark', () => {
    expect(familyOf(base, 'dark')).toBe('neutral');
    expect(quickModeOf(base, 'dark')).toBe('dark');
  });
});

describe('reset', () => {
  it('everything, or only the layout', () => {
    expect(resetAllPatch()).toEqual({ theme: 'graphite', accent: 'theme', appearance: DEFAULT_APPEARANCE, text_scale: 1 });
    const l = applyPatch(shaped, resetLayoutPatch(shaped));
    expect(isDefaultLayout(l.appearance)).toBe(true);
    expect(l.appearance.navLabels).toBe('hidden');
    expect(isDefaultLayout(shaped.appearance)).toBe(false);
  });
});

describe('colour helpers', () => {
  it('HSL round-trips', () => {
    for (const hex of ['#000000', '#ffffff', '#3a86ff', '#c0392b', '#0f1012', '#7f7f7f', '#00ffaa']) expect(hslToHex(hexToHsl(hex))).toBe(hex);
    expect(hexToHsl('#ff0000')).toEqual({ h: 0, s: 1, l: 0.5 });
    expect(hslToHex({ h: 120, s: 1, l: 0.25 })).toBe('#008000');
  });

  it('ΔE is zero for equal colours and large for opposites', () => {
    expect(deltaE('#123456', '#123456')).toBe(0);
    expect(deltaE('#000000', '#ffffff')).toBeGreaterThan(99);
  });

  it('names background colours in everyday words', () => {
    expect(colourName('#0F1012')).toBe('Charcoal');
    expect(colourName('#000000')).toBe('Black');
    expect(colourName('#070B14')).toBe('Navy');
    expect(colourName('#0C0914')).toBe('Indigo');
    expect(colourName('#F5F2EC')).toBe('Cream');
    expect(colourName('#FFFFFF')).toBe('White');
    expect(colourName('#0A0F0D')).toBe('Charcoal');
    expect(colourName('#0B2A1C')).toBe('Forest');
  });

  it('swatches are valid colours; background and card swatches never need adjusting', () => {
    for (const mode of MODES) {
      for (const role of ['accent', 'secondary', 'background', 'surface'] as const) for (const h of swatchesFor(role, mode)) expect(h).toMatch(/^#[0-9a-f]{6}$/i);
      for (const bg of swatchesFor('background', mode)) expect(customSurfaces(mode, bg, null).adjusted, `${mode} ${bg}`).toEqual([]);
      for (const card of swatchesFor('surface', mode)) expect(customSurfaces(mode, null, card).adjusted, `${mode} ${card}`).toEqual([]);
    }
  });
});

describe('widget styles', () => {
  it('filled is a card, outlined an outline on the background, minimal has no frame', () => {
    const c = palette('graphite');
    expect(widgetFrame(c, uiMetrics(DEFAULT_APPEARANCE)).backgroundColor).toBe(c.surface);
    expect(widgetFrame(c, uiMetrics({ ...DEFAULT_APPEARANCE, widgets: 'outlined' }))).toMatchObject({ backgroundColor: 'transparent', borderWidth: 1 });
    expect(widgetFrame(c, uiMetrics({ ...DEFAULT_APPEARANCE, widgets: 'minimal' }))).toMatchObject({ backgroundColor: 'transparent', borderWidth: 0 });
    expect(widgetFrame(c, uiMetrics({ ...DEFAULT_APPEARANCE, borders: 'none' })).borderWidth).toBe(0);
  });
});

describe('theme summary for custom looks', () => {
  it('names the background, the mode and a chosen accent', () => {
    const s = (a: Partial<typeof DEFAULT_APPEARANCE>, accent: LookState['accent'] = 'theme', custom: string | null = null) => themeSummary('custom', accent, custom, 'dark', { ...DEFAULT_APPEARANCE, ...a });
    expect(s({}).label).toBe('Custom');
    expect(s({ background: '#0A1430' }).label).toBe('Custom · Navy');
    expect(s({ mode: 'light' }).label).toBe('Custom · Light');
    expect(s({ mode: 'oled' }).label).toBe('Custom · True black');
    expect(s({ background: '#0A1430' }, 'violet').label).toBe('Custom · Navy · Violet accent');
    expect(s({ background: '#0A1430' }, 'custom', '#ff8800').label).toBe('Custom · Navy · Custom accent');
    expect(s({ background: '#0A1430', surface: '#14204A' }).description).toMatch(/navy background/i);
  });
});
