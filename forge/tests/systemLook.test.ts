/**
 * The System look and the Style options (Appearance → Style): stored JSON, defaults, the
 * System bundle, metrics mapping, panel skins, glow and display type. Contrast of the glass
 * composites is in tests/contrast.test.ts.
 */
import { describe, expect, it } from 'vitest';

import {
  applyPatch,
  familyOf,
  familyPatch,
  isDefaultStyle,
  isSystemStyle,
  modePatch,
  presetPatch,
  PRESET_ORDER,
  resetAllPatch,
  resetStylePatch,
  seedCustomPatch,
  styleOf,
  SYSTEM_LOOK,
  type LookState,
} from '@/features/settings/appearance/model';
import { mixColor } from '@/ui/color';
import { DISPLAY_FACES, DISPLAY_VARIANTS, displayFace, glassFill, glow, heroSkin, panelSkin, screenBackdrop, type GlowKind } from '@/ui/panels';
import { accentName, ACCENTS, DEFAULT_APPEARANCE, DEFAULT_UI, effectsMode, palette, parseAppearance, SYSTEM_STYLE, THEME_IDS, type, uiMetrics, widgetFrame, type Appearance, type TypeVariant } from '@/ui/tokens';

const base: LookState = { theme: 'graphite', accent: 'theme', custom_accent: null, appearance: DEFAULT_APPEARANCE };
const DEFAULT_STYLE = { panels: 'solid', glow: 'off', typography: 'system', effects: 'off' } as const;
const KINDS: GlowKind[] = ['card', 'panel', 'button', 'fill', 'emblem', 'tab'];

describe('stored appearance and defaults', () => {
  it('JSON saved before the Style options draws exactly as before (solid, no glow, system type, no effects)', () => {
    const old = {
      density: 'compact',
      radius: 'round',
      borders: 'strong',
      motion: 'reduced',
      navLabels: 'selected',
      navStyle: 'translucent',
      widgets: 'outlined',
      icons: 'colour',
      systemDark: 'royal',
      systemLight: 'paper',
    };
    const a = parseAppearance(old);
    expect(styleOf(a)).toEqual(DEFAULT_STYLE);
    expect(a).toMatchObject(old);
    expect(parseAppearance({})).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(isDefaultStyle(DEFAULT_APPEARANCE)).toBe(true);
  });

  it('reads valid values and falls back on anything else', () => {
    expect(styleOf(parseAppearance({ panels: 'glass', glow: 'strong', typography: 'display', effects: 'on' }))).toEqual({ panels: 'glass', glow: 'strong', typography: 'display', effects: 'on' });
    expect(styleOf(parseAppearance({ panels: 'frosted', glow: 2, typography: 'Comic', effects: true }))).toEqual(DEFAULT_STYLE);
  });

  it('the default metrics add only the off states', () => {
    expect(DEFAULT_UI).toMatchObject({ panels: 'solid', glow: 'off', typography: 'system', fx: 'off', displayFont: false });
  });

  it('System is offered right after Graphite and is a dark look named System', () => {
    expect(THEME_IDS).toContain('hud');
    expect(SYSTEM_LOOK).toBe('hud');
    expect(PRESET_ORDER.slice(0, 2)).toEqual(['graphite', 'hud']);
    expect(PRESET_ORDER).toHaveLength(THEME_IDS.length);
  });

  it('System names its own colours; other looks keep the shared names', () => {
    expect(accentName('hud', 'blue')).toBe('Electric blue');
    expect(accentName('hud', 'teal', 'secondary')).toBe('Ice blue');
    expect(accentName('hud', 'teal')).toBe(ACCENTS.teal.name);
    expect(accentName('midnight', 'blue')).toBe(ACCENTS.blue.name);
    expect(accentName('custom', 'blue')).toBe(ACCENTS.blue.name);
  });
});

describe('choosing System applies its style bundle', () => {
  it('the System preset turns on glass, subtle glow, display type and effects', () => {
    const s = applyPatch(base, presetPatch(base, 'hud'));
    expect(s.theme).toBe('hud');
    expect(styleOf(s.appearance)).toEqual(SYSTEM_STYLE);
    expect(isSystemStyle(s.appearance)).toBe(true);
  });

  it('keeps layout and other options when System is chosen', () => {
    const shaped: LookState = { ...base, appearance: { ...DEFAULT_APPEARANCE, density: 'compact', radius: 'sharp', motion: 'off', widgets: 'minimal' } };
    const s = applyPatch(shaped, presetPatch(shaped, 'hud'));
    expect(s.appearance).toMatchObject({ density: 'compact', radius: 'sharp', motion: 'off', widgets: 'minimal', ...SYSTEM_STYLE });
  });

  it('with Match device, System becomes the dark look and still brings its style', () => {
    const sys: LookState = { ...base, theme: 'system' };
    const s = applyPatch(sys, presetPatch(sys, 'hud'));
    expect(s.theme).toBe('system');
    expect(s.appearance.systemDark).toBe('hud');
    expect(styleOf(s.appearance)).toEqual(SYSTEM_STYLE);
  });

  it('every other look leaves the style options as they are', () => {
    const glassy: LookState = { ...base, appearance: { ...DEFAULT_APPEARANCE, panels: 'glass', glow: 'strong' } };
    for (const id of THEME_IDS.filter((t) => t !== 'hud')) {
      expect(styleOf(applyPatch(base, presetPatch(base, id)).appearance)).toEqual(DEFAULT_STYLE);
      expect(styleOf(applyPatch(glassy, presetPatch(glassy, id)).appearance)).toEqual(styleOf(glassy.appearance));
    }
  });

  it('the onboarding System family applies the bundle in dark, light and Match device', () => {
    for (const mode of ['dark', 'light', 'system'] as const) {
      const s = applyPatch(base, familyPatch(base, 'system', mode));
      expect(styleOf(s.appearance), mode).toEqual(SYSTEM_STYLE);
      expect(familyOf(s, 'dark'), mode).toBe('system');
      expect(familyOf(s, 'light'), mode).toBe('system');
    }
    expect(applyPatch(base, familyPatch(base, 'system', 'dark')).theme).toBe('hud');
    expect(applyPatch(base, familyPatch(base, 'system', 'light'))).toMatchObject({ theme: 'light', accent: 'blue' });
  });

  it('other families keep the style options and stay told apart from System', () => {
    const s = applyPatch(base, familyPatch(base, 'blue', 'dark'));
    expect(s.theme).toBe('midnight');
    expect(styleOf(s.appearance)).toEqual(DEFAULT_STYLE);
    expect(familyOf(s, 'dark')).toBe('blue');
    const light = applyPatch(base, familyPatch(base, 'blue', 'light'));
    expect(familyOf(light, 'light')).toBe('blue');
  });

  it('switching System to light and back returns to System, not Midnight Blue', () => {
    const hud = applyPatch(base, presetPatch(base, 'hud'));
    const light = applyPatch(hud, modePatch(hud, 'light', 'dark'));
    expect(light.theme).toBe('light');
    expect(applyPatch(light, modePatch(light, 'dark', 'dark')).theme).toBe('hud');
  });

  it('a custom look started from System keeps its blues and style', () => {
    const hud = applyPatch(base, presetPatch(base, 'hud'));
    const p = seedCustomPatch(hud, 'dark');
    expect(p).toMatchObject({ theme: 'custom', accent: 'custom', custom_accent: '#3E9BFF' });
    expect(p.appearance).toMatchObject({ mode: 'dark', secondary: '#7FDBFF', ...SYSTEM_STYLE });
  });

  it('Reset style and Reset all return to the 1.3 look', () => {
    const hud = applyPatch(base, presetPatch(base, 'hud'));
    const r = applyPatch(hud, resetStylePatch(hud));
    expect(styleOf(r.appearance)).toEqual(DEFAULT_STYLE);
    expect(r.theme).toBe('hud');
    expect(isDefaultStyle(r.appearance)).toBe(true);
    expect(isSystemStyle(r.appearance)).toBe(false);
    expect(styleOf(resetAllPatch().appearance!)).toEqual(DEFAULT_STYLE);
  });
});

describe('metrics mapping', () => {
  const with_ = (o: Partial<Appearance>) => uiMetrics({ ...DEFAULT_APPEARANCE, ...o });

  it('maps every style option through UiMetrics', () => {
    expect(with_(SYSTEM_STYLE)).toMatchObject({ panels: 'glass', glow: 'subtle', typography: 'display', fx: 'animated', displayFont: false });
    expect(with_({ glow: 'strong' }).glow).toBe('strong');
  });

  it('progression effects never animate with reduced or no motion', () => {
    expect(effectsMode('on', 'full')).toBe('animated');
    expect(effectsMode('on', 'reduced')).toBe('static');
    expect(effectsMode('on', 'off')).toBe('static');
    for (const m of ['full', 'reduced', 'off'] as const) expect(effectsMode('off', m)).toBe('off');
    expect(with_({ effects: 'on', motion: 'reduced' }).fx).toBe('static');
  });
});

describe('panel skins', () => {
  const ui = DEFAULT_UI;
  const glassUi = { ...ui, panels: 'glass' as const };

  it('solid panels and hero cards are the 1.3 colours exactly', () => {
    for (const id of THEME_IDS) {
      const c = palette(id);
      expect(panelSkin(c, ui)).toEqual({ backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, sheen: false });
      expect(panelSkin(c, { ...ui, borderWidth: 0, borderTone: 'borderStrong' })).toEqual({ backgroundColor: c.surface, borderWidth: 0, borderColor: c.borderStrong, sheen: false });
      const light = c.mode === 'light';
      expect(heroSkin(c, ui, c.accent)).toEqual({ backgroundColor: mixColor(c.surface, c.accent, light ? 0.05 : 0.07), borderWidth: 1, borderColor: mixColor(c.border, c.accent, 0.35), sheen: false });
      expect(screenBackdrop(c, ui)).toBeNull();
    }
  });

  it('glass panels are translucent, keep the border width and draw the sheen', () => {
    for (const id of THEME_IDS) {
      const c = palette(id);
      const s = panelSkin(c, glassUi);
      expect(s.backgroundColor).toBe(glassFill(c));
      expect(s.backgroundColor).toMatch(/^rgba\(/);
      expect(s.sheen).toBe(true);
      expect(panelSkin(c, { ...glassUi, borderWidth: 0 }).borderWidth).toBe(0);
      expect(heroSkin(c, glassUi, c.accent).sheen).toBe(true);
      expect(screenBackdrop(c, glassUi)?.[1]).toBe(c.bg);
    }
  });

  it('Home widgets follow the panel style; solid widgets are unchanged', () => {
    const c = palette('hud');
    const solid = widgetFrame(c, ui);
    expect(solid).toEqual({ backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: ui.cardRadius, padding: ui.cardPad, gap: ui.gap });
    const glass = widgetFrame(c, glassUi);
    expect(glass).toMatchObject({ backgroundColor: glassFill(c), sheen: true });
    expect(glass.boxShadow).toBeUndefined();
    const outlined = widgetFrame(c, { ...glassUi, widgets: 'outlined' });
    expect(outlined.backgroundColor).toBe('transparent');
    expect(outlined.borderColor).not.toBe(c.borderStrong);
    expect(widgetFrame(c, { ...glassUi, widgets: 'minimal' })).toEqual(widgetFrame(c, { ...ui, widgets: 'minimal' }));
    // A palette without the glass fields (older callers) draws as 1.3.
    expect(widgetFrame({ surface: c.surface, border: c.border, borderStrong: c.borderStrong }, glassUi)).toEqual(solid);
  });

  it('strong glow adds a halo to widgets; subtle and off do not', () => {
    const c = palette('hud');
    expect(widgetFrame(c, { ...DEFAULT_UI, glow: 'strong' }).boxShadow).toMatch(/px/);
    expect(widgetFrame(c, { ...DEFAULT_UI, glow: 'subtle' }).boxShadow).toBeUndefined();
    expect(widgetFrame(c, { ...DEFAULT_UI, glow: 'strong', widgets: 'minimal' }).boxShadow).toBeUndefined();
  });
});

describe('glow', () => {
  it('off draws nothing anywhere; subtle skips plain cards', () => {
    for (const k of KINDS) expect(glow('#3E9BFF', 'off', k)).toBeUndefined();
    expect(glow('#3E9BFF', 'subtle', 'card')).toBeUndefined();
    for (const k of KINDS.filter((x) => x !== 'card')) expect(glow('#3E9BFF', 'subtle', k)).toMatch(/rgba\(/);
    for (const k of KINDS) expect(glow('#3E9BFF', 'strong', k)).toMatch(/rgba\(/);
  });

  it('is softer in light looks', () => {
    const alpha = (s: string | undefined) => Math.max(...[...(s ?? '').matchAll(/rgba\([^)]*,\s*([\d.]+)\)/g)].map((m) => Number(m[1])));
    for (const k of KINDS) expect(alpha(glow('#3E9BFF', 'strong', k, 'light'))).toBeLessThan(alpha(glow('#3E9BFF', 'strong', k, 'dark')));
  });
});

describe('display type', () => {
  it('only headings, levels and metrics use the display face', () => {
    for (const v of Object.keys(type) as TypeVariant[]) {
      const f = displayFace(v);
      if (DISPLAY_VARIANTS.includes(v)) expect(f, v).not.toBeNull();
      else expect(f, v).toBeNull();
    }
    expect(displayFace('body')).toBeNull();
    expect(displayFace('caption')).toBeNull();
  });

  it('picks the cut by weight and resets fontWeight (no faux bold)', () => {
    expect(displayFace('h1')).toMatchObject({ fontFamily: DISPLAY_FACES.bold, fontWeight: 'normal' });
    expect(displayFace('metricLarge')?.fontFamily).toBe(DISPLAY_FACES.bold);
    expect(displayFace('overline')?.fontFamily).toBe(DISPLAY_FACES.semibold);
    expect(displayFace('h2', '600')?.fontFamily).toBe(DISPLAY_FACES.semibold);
    expect(displayFace('h2', 800)?.fontFamily).toBe(DISPLAY_FACES.bold);
  });

  it('keeps the type scale line heights (the font swap never changes heights)', () => {
    for (const v of DISPLAY_VARIANTS) expect(Object.keys(displayFace(v)!)).not.toContain('lineHeight');
  });
});
