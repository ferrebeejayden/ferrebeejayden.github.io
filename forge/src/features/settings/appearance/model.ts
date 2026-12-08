/**
 * Appearance editor model (pure, unit tested in tests/appearanceEditor.test.ts).
 *
 * The stored look is four preferences: `theme` (a preset, `system` or `custom`), `accent`,
 * `custom_accent` and `appearance` (custom colours, secondary accent, shape and feel). Every
 * control on Settings › Appearance and in the onboarding quick picker turns a choice into a
 * patch of those four with the functions here, so the rules live in one tested place:
 *
 * - A preset ("look") sets the theme and its own accent and secondary. Layout (density, corners,
 *   borders, navigation, widgets, text size, motion) is never touched by a look: looks are
 *   colour schemes, and a colour tap that also reset someone's density would be surprising.
 * - The one exception is System, which is a design system as well as colours: choosing it also
 *   turns on its style (glass panels, subtle glow, display type, progression effects:
 *   `SYSTEM_STYLE`). Each can be changed afterwards, and choosing another look leaves the style
 *   options exactly as they are.
 * - Editing the background or cards of a preset turns it into a custom look that starts from
 *   that preset's colours and accent, so nothing jumps.
 * - Switching between dark, light and true black keeps the colour family (Royal Purple → Light
 *   with violet → True Black with violet), and converts custom colours to the new mode.
 * - Colours the user picks are always fitted for readable text by the tokens
 *   (`fitAccent`, `customSurfaces`); `colourNotes` says when that changed what they chose.
 */
import type { Preferences } from '@/db/repos/settings';
import { mixColor, normalizeHex, parseColor, toHex } from '@/ui/color';
import {
  ACCENTS,
  DEFAULT_APPEARANCE,
  DEFAULT_THEME,
  resolvePalette,
  resolveTheme,
  SYSTEM_STYLE,
  THEMES,
  type AccentChoice,
  type AccentKey,
  type Appearance,
  type ResolvedTheme,
  type ThemeId,
  type ThemeMode,
} from '@/ui/tokens';

/** The preferences that make up a look. */
export type LookState = Pick<Preferences, 'theme' | 'accent' | 'custom_accent' | 'appearance'>;
export type LookPatch = Partial<LookState>;
export type Scheme = 'light' | 'dark';
/** Colours the user can pick. */
export type ColourRole = 'accent' | 'secondary' | 'background' | 'surface';

/** Preset looks in gallery order: neutral first, System, then colours, light, true black, and the 1.x look. */
export const PRESET_ORDER: readonly ThemeId[] = ['graphite', 'hud', 'midnight', 'royal', 'crimson', 'ember', 'evergreen', 'mono', 'light', 'paper', 'oled', 'original'];

/** The look that brings its own style (panels, glow, type, effects) as well as colours. */
export const SYSTEM_LOOK: ThemeId = 'hud';

export const MODE_LABELS: Record<ThemeMode, string> = { dark: 'Dark', light: 'Light', oled: 'True black' };

/**
 * Colour families: one accent with the dark preset built around it. The onboarding quick picker
 * offers these with a dark / light / match-device choice, and switching modes keeps the family.
 * System comes second, as in the gallery (Graphite, System, Midnight Blue, …).
 */
export const FAMILIES = [
  { key: 'neutral', label: 'Neutral', accent: 'steel', dark: 'graphite' },
  { key: 'system', label: 'System', accent: 'blue', dark: 'hud' },
  { key: 'blue', label: 'Blue', accent: 'blue', dark: 'midnight' },
  { key: 'purple', label: 'Purple', accent: 'violet', dark: 'royal' },
  { key: 'red', label: 'Red', accent: 'red', dark: 'crimson' },
  { key: 'orange', label: 'Orange', accent: 'orange', dark: 'ember' },
  { key: 'green', label: 'Green', accent: 'teal', dark: 'evergreen' },
  { key: 'mono', label: 'Mono', accent: 'white', dark: 'mono' },
  { key: 'original', label: 'Original', accent: 'lime', dark: 'original' },
] as const satisfies readonly { key: string; label: string; accent: AccentKey; dark: ThemeId }[];
export type LookFamily = (typeof FAMILIES)[number]['key'];
export type QuickMode = 'dark' | 'light' | 'system';

const family = (key: LookFamily) => FAMILIES.find((f) => f.key === key) ?? FAMILIES[0];

/**
 * The family an accent belongs to. System shares the blue accent key with Midnight Blue; it is
 * told apart by its style, so Light with System's style switches back to System, not Midnight.
 */
function familyForAccent(key: AccentKey | 'custom', a: Appearance) {
  const sys = FAMILIES.find((f) => f.dark === SYSTEM_LOOK);
  if (sys && key === sys.accent && isSystemStyle(a)) return sys;
  return FAMILIES.find((f) => f !== sys && f.accent === key);
}

// ───────────────────────── Reading the current look ─────────────────────────

/** The look-related preferences of a preferences row. */
export function lookOf(p: LookState): LookState {
  return { theme: p.theme, accent: p.accent, custom_accent: p.custom_accent, appearance: p.appearance };
}

export function paletteOf(s: LookState, scheme: Scheme): ResolvedTheme {
  return resolvePalette({ pref: s.theme, accent: s.accent, customAccent: s.custom_accent, appearance: s.appearance, systemScheme: scheme });
}

/** Theme shown now: a preset id (Match device resolved with `scheme`) or `custom`. */
export function shownTheme(s: LookState, scheme: Scheme): ThemeId | 'custom' {
  if (s.theme === 'custom') return 'custom';
  return resolveTheme(s.theme, scheme, { dark: s.appearance.systemDark, light: s.appearance.systemLight });
}

export function modeOf(s: LookState, scheme: Scheme): ThemeMode {
  const id = shownTheme(s, scheme);
  return id === 'custom' ? s.appearance.mode : THEMES[id].mode;
}

/** The accent colour in use as a preset key (the theme's own when "theme"), or `custom`. */
export function accentKeyOf(s: LookState, scheme: Scheme): AccentKey | 'custom' {
  if (s.accent === 'custom' && normalizeHex(s.custom_accent ?? '')) return 'custom';
  if (s.accent in ACCENTS) return s.accent as AccentKey;
  const id = shownTheme(s, scheme);
  return id === 'custom' ? 'steel' : THEMES[id].accent;
}

/** The secondary accent in use as a preset key, or the custom `#rrggbb`. */
export function secondaryOf(s: LookState, scheme: Scheme): AccentKey | string {
  const sec = s.appearance.secondary;
  if (sec) return sec;
  const id = shownTheme(s, scheme);
  return id === 'custom' ? 'teal' : THEMES[id].secondary;
}

/** Stored accent for a key on a theme: "theme" when it is the theme's own (keeps data tidy). */
export function accentChoiceFor(theme: ThemeId | 'custom', key: AccentKey | 'custom'): AccentChoice {
  if (key === 'custom') return 'custom';
  const own: AccentKey = theme === 'custom' ? 'steel' : THEMES[theme].accent;
  return own === key ? 'theme' : key;
}

/** The colour currently used for a role (what the editor starts from). */
export function currentColour(s: LookState, role: ColourRole, scheme: Scheme): string {
  const { c } = paletteOf(s, scheme);
  const a = s.appearance;
  switch (role) {
    case 'accent':
      return s.accent === 'custom' ? (normalizeHex(s.custom_accent ?? '') ?? c.accent) : c.accent;
    case 'secondary':
      return a.secondary && normalizeHex(a.secondary) ? normalizeHex(a.secondary)! : c.accent2;
    case 'background':
      return s.theme === 'custom' ? (normalizeHex(a.background ?? '') ?? c.bg) : c.bg;
    case 'surface':
      return s.theme === 'custom' ? (normalizeHex(a.surface ?? '') ?? c.surface) : c.surface;
  }
}

export function applyPatch(s: LookState, p: LookPatch): LookState {
  return { ...s, ...p };
}

// ───────────────────────── Patches ─────────────────────────

/**
 * Choosing a preset look: the theme with its own accent and secondary. With Match device on,
 * it becomes the look used in dark or light mode (by the look's own mode) instead.
 */
export function presetPatch(s: LookState, id: ThemeId): LookPatch {
  // System also turns on its style; every other look leaves the style options alone.
  const a = { ...s.appearance, secondary: null, ...(id === SYSTEM_LOOK ? SYSTEM_STYLE : null) };
  if (s.theme === 'system') return { accent: 'theme', appearance: THEMES[id].mode === 'light' ? { ...a, systemLight: id } : { ...a, systemDark: id } };
  return { theme: id, accent: 'theme', appearance: a };
}

/** A custom look that starts exactly where the current preset is (colours, accent, secondary). */
export function seedCustomPatch(s: LookState, scheme: Scheme): LookPatch {
  const id = shownTheme(s, scheme);
  if (id === 'custom') return {};
  const def = THEMES[id];
  const key = accentKeyOf(s, scheme);
  // A look with its own hand-picked colours (System's blues) carries them over as custom colours.
  const ownAccent = def.own?.accent && key === def.accent ? def.own.accent : null;
  const sec = s.appearance.secondary ?? def.secondary;
  const ownSecondary = def.own?.secondary && sec === def.secondary ? def.own.secondary : null;
  return {
    theme: 'custom',
    accent: ownAccent ? 'custom' : accentChoiceFor('custom', key),
    ...(ownAccent ? { custom_accent: ownAccent } : null),
    appearance: {
      ...s.appearance,
      mode: def.mode,
      // True black keeps its pure black background (the custom default for that mode).
      background: def.mode === 'oled' ? null : def.surfaces.bg,
      surface: def.surfaces.surface,
      secondary: ownSecondary ?? sec,
    },
  };
}

/** Whether custom background or card colours have been saved before. */
export function hasCustomColours(s: LookState): boolean {
  return !!(s.appearance.background || s.appearance.surface);
}

/** The gallery's Custom tile: back to the saved custom colours, or a new custom look from the current one. */
export function customTilePatch(s: LookState, scheme: Scheme): LookPatch {
  if (s.theme === 'custom') return {};
  return hasCustomColours(s) ? { theme: 'custom' } : seedCustomPatch(s, scheme);
}

/** Saving a colour for a role. Background and card colours make the look custom first. */
export function colourPatch(s: LookState, role: ColourRole, hex: string, scheme: Scheme): LookPatch {
  const value = normalizeHex(hex);
  if (!value) return {};
  if (role === 'accent') return { accent: 'custom', custom_accent: value };
  if (role === 'secondary') return { appearance: { ...s.appearance, secondary: value } };
  const seed = s.theme === 'custom' ? {} : seedCustomPatch(s, scheme);
  const base = applyPatch(s, seed);
  // True black keeps a pure black background.
  if (role === 'background' && base.appearance.mode === 'oled') return seed;
  return { ...seed, appearance: { ...base.appearance, [role]: value } };
}

/** Choosing a preset accent or secondary colour. */
export function accentKeyPatch(s: LookState, role: 'accent' | 'secondary', key: AccentKey, scheme: Scheme): LookPatch {
  const id = shownTheme(s, scheme);
  if (role === 'accent') return { accent: s.theme === 'system' ? key : accentChoiceFor(id, key) };
  const own: AccentKey = id === 'custom' ? 'teal' : THEMES[id].secondary;
  return { appearance: { ...s.appearance, secondary: key === own && s.theme !== 'system' ? null : key } };
}

/** "Use the look's own" for accents, "Default" for custom background and card colours. */
export function resetColourPatch(s: LookState, role: ColourRole): LookPatch {
  if (role === 'accent') return { accent: 'theme' };
  if (role === 'secondary') return { appearance: { ...s.appearance, secondary: null } };
  if (s.theme !== 'custom') return {};
  return { appearance: { ...s.appearance, [role]: null } };
}

/**
 * Dark, light or true black. Presets keep their colour family (accent); custom colours are
 * converted so they suit the new mode instead of being pushed to the edge by the contrast rules.
 */
export function modePatch(s: LookState, target: ThemeMode, scheme: Scheme): LookPatch {
  if (s.theme === 'system') return {};
  const a = s.appearance;
  if (s.theme === 'custom') {
    if (a.mode === target) return {};
    return { appearance: { ...a, mode: target, ...convertCustomMode(a.mode, target, a.background, a.surface) } };
  }
  const id = shownTheme(s, scheme) as ThemeId;
  if (THEMES[id].mode === target) return {};
  const key = accentKeyOf(s, scheme);
  const theme: ThemeId = target === 'light' ? 'light' : target === 'oled' ? 'oled' : (familyForAccent(key, a)?.dark ?? DEFAULT_THEME);
  return { theme, accent: accentChoiceFor(theme, key) };
}

/** Match device on (dark and light looks from what is shown now) or off (keep what is shown). */
export function matchDevicePatch(s: LookState, on: boolean, scheme: Scheme): LookPatch {
  const id = shownTheme(s, scheme);
  if (!on) return s.theme === 'system' ? { theme: id as ThemeId } : {};
  if (s.theme === 'system') return {};
  const a = s.appearance;
  if (id === 'custom') return { theme: 'system' };
  const light = THEMES[id].mode === 'light';
  return { theme: 'system', appearance: { ...a, systemDark: light ? a.systemDark : id, systemLight: light ? id : a.systemLight } };
}

/** Everything on Settings › Appearance back to how a new install starts. */
export function resetAllPatch(): LookPatch & { text_scale: number } {
  return { theme: DEFAULT_THEME, accent: 'theme', appearance: { ...DEFAULT_APPEARANCE }, text_scale: 1 };
}

/** Layout only (density, corners, borders). */
export function resetLayoutPatch(s: LookState): LookPatch {
  const d = DEFAULT_APPEARANCE;
  return { appearance: { ...s.appearance, density: d.density, radius: d.radius, borders: d.borders } };
}

export function isDefaultLayout(a: Appearance): boolean {
  const d = DEFAULT_APPEARANCE;
  return a.density === d.density && a.radius === d.radius && a.borders === d.borders;
}

/** The style options (panels, glow, typography, progression effects). */
export type StyleOptions = Pick<Appearance, 'panels' | 'glow' | 'typography' | 'effects'>;

export function styleOf(a: Appearance): StyleOptions {
  return { panels: a.panels, glow: a.glow, typography: a.typography, effects: a.effects };
}

/** Style options back to the 1.3 look (solid panels, no glow, system type, no effects). */
export function resetStylePatch(s: LookState): LookPatch {
  const d = DEFAULT_APPEARANCE;
  return { appearance: { ...s.appearance, panels: d.panels, glow: d.glow, typography: d.typography, effects: d.effects } };
}

export function isDefaultStyle(a: Appearance): boolean {
  const d = DEFAULT_APPEARANCE;
  return a.panels === d.panels && a.glow === d.glow && a.typography === d.typography && a.effects === d.effects;
}

/** Whether the style options are exactly what choosing System turns on. */
export function isSystemStyle(a: Appearance): boolean {
  return a.panels === SYSTEM_STYLE.panels && a.glow === SYSTEM_STYLE.glow && a.typography === SYSTEM_STYLE.typography && a.effects === SYSTEM_STYLE.effects;
}

// ───────────────────────── Quick picker (onboarding) ─────────────────────────

export function quickModeOf(s: LookState, scheme: Scheme): QuickMode {
  if (s.theme === 'system') return 'system';
  return modeOf(s, scheme) === 'light' ? 'light' : 'dark';
}

/** The family the current look belongs to, if any (a custom pink accent belongs to none). */
export function familyOf(s: LookState, scheme: Scheme): LookFamily | null {
  const key = accentKeyOf(s, scheme);
  if (s.theme === 'system') return FAMILIES.find((f) => f.dark === s.appearance.systemDark)?.key ?? null;
  const id = shownTheme(s, scheme);
  if (id !== 'custom' && THEMES[id].mode !== 'light' && id !== 'oled') return FAMILIES.find((f) => f.dark === id && f.accent === key)?.key ?? null;
  return familyForAccent(key, s.appearance)?.key ?? null;
}

/**
 * A family in a mode: its dark preset, Light with its accent, or both with Match device.
 * System also turns on its style, in every mode (in light mode: Light with System's style).
 */
export function familyPatch(s: LookState, key: LookFamily, mode: QuickMode): LookPatch {
  const f = family(key);
  const a = { ...s.appearance, secondary: null, ...(f.dark === SYSTEM_LOOK ? SYSTEM_STYLE : null) };
  if (mode === 'dark') return { theme: f.dark, accent: 'theme', appearance: a };
  if (mode === 'light') return { theme: 'light', accent: accentChoiceFor('light', f.accent), appearance: a };
  const both = THEMES[f.dark].accent === f.accent && THEMES.light.accent === f.accent;
  return { theme: 'system', accent: both ? 'theme' : f.accent, appearance: { ...a, systemDark: f.dark, systemLight: 'light' } };
}

// ───────────────────────── Contrast feedback ─────────────────────────

export interface ColourNote {
  role: ColourRole;
  /** What the user picked. */
  chosen: string;
  /** What Forge shows so text stays readable. */
  shown: string;
}

/**
 * Colours the user picked that were changed for readable text: custom accents and secondary
 * colours that `fitAccent` moved noticeably, and custom backgrounds and cards that
 * `customSurfaces` adjusted. Preset accents are already shown as fitted, so they get no note.
 */
export function colourNotes(s: LookState, scheme: Scheme): ColourNote[] {
  const r = paletteOf(s, scheme);
  const out: ColourNote[] = [];
  const a = s.appearance;
  const custom = normalizeHex(s.custom_accent ?? '');
  if (s.accent === 'custom' && custom && accentAdjusted(custom, r.c.accent)) out.push({ role: 'accent', chosen: custom, shown: r.c.accent });
  const sec = a.secondary && !(a.secondary in ACCENTS) ? normalizeHex(a.secondary) : null;
  if (sec && accentAdjusted(sec, r.c.accent2)) out.push({ role: 'secondary', chosen: sec, shown: r.c.accent2 });
  if (r.adjusted.includes('background') && a.background) out.push({ role: 'background', chosen: normalizeHex(a.background)!, shown: r.c.bg });
  if (r.adjusted.includes('surface') && a.surface) out.push({ role: 'surface', chosen: normalizeHex(a.surface)!, shown: r.c.surface });
  return out;
}

/** Whether fitting changed a colour enough to notice (CIE76 ΔE above `threshold`). */
export function accentAdjusted(chosen: string, fitted: string, threshold = 5): boolean {
  const x = normalizeHex(chosen);
  const y = normalizeHex(fitted);
  if (!x || !y) return false;
  return deltaE(x, y) > threshold;
}

function toLab(hex: string): [number, number, number] {
  const [r, g, b] = (parseColor(hex) ?? [0, 0, 0]).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** Perceptual distance between two colours (CIE76 ΔE; about 2.3 is just noticeable). */
export function deltaE(a: string, b: string): number {
  const [l1, a1, b1] = toLab(a);
  const [l2, a2, b2] = toLab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

// ───────────────────────── Colour maths and swatches ─────────────────────────

export interface Hsl {
  /** 0–360 */
  h: number;
  /** 0–1 */
  s: number;
  /** 0–1 */
  l: number;
}

export function hexToHsl(hex: string): Hsl {
  const [r, g, b] = (parseColor(hex) ?? [0, 0, 0]).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: Math.min(1, s), l };
}

export function hslToHex({ h, s, l }: Hsl): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(1, s));
  const ll = Math.max(0, Math.min(1, l));
  const a = ss * Math.min(ll, 1 - ll);
  const f = (n: number) => {
    const k = (n + hh / 30) % 12;
    return ll - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return toHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}

const ACCENT_HUES = [0, 16, 32, 46, 88, 142, 168, 192, 212, 236, 262, 292, 326];
const TINT_HUES = [214, 236, 262, 292, 330, 4, 26, 150, 176];

/**
 * Quick picks for each colour in a mode. Accent swatches are vivid (they are fitted to the look
 * anyway); background and card swatches are tints that never need adjusting for readable text.
 */
export function swatchesFor(role: ColourRole, mode: ThemeMode): string[] {
  const light = mode === 'light';
  if (role === 'accent' || role === 'secondary') {
    return [...ACCENT_HUES.map((h) => hslToHex({ h, s: light ? 0.72 : 0.86, l: light ? 0.4 : 0.66 })), light ? '#1F2329' : '#E8EAED'];
  }
  if (role === 'background') {
    if (mode === 'oled') return ['#000000'];
    const neutral = light ? ['#F4F5F7', '#FFFFFF', '#F5F2EC'] : ['#0F1012', '#141414', '#0B0C0E'];
    return [...neutral, ...TINT_HUES.map((h) => hslToHex({ h, s: light ? 0.4 : 0.42, l: light ? 0.955 : 0.06 }))];
  }
  const neutral = light ? ['#FFFFFF', '#FBFBFC', '#FFFDF9'] : mode === 'oled' ? ['#0C0D0F', '#111111', '#16181B'] : ['#17181B', '#1C1C1E', '#16181C'];
  return [...neutral, ...TINT_HUES.map((h) => hslToHex({ h, s: light ? 0.5 : 0.3, l: light ? 0.99 : mode === 'oled' ? 0.06 : 0.1 }))];
}

/**
 * Custom background and card colours carried over to another mode: the hue (and a gentle share
 * of the saturation) is kept and the lightness moved to suit the mode. `null` stays the default.
 */
export function convertCustomMode(from: ThemeMode, to: ThemeMode, background: string | null, surface: string | null): Pick<Appearance, 'background' | 'surface'> {
  const lightTo = to === 'light';
  const lightFrom = from === 'light';
  const conv = (hex: string | null, l: number, sMax: number) => {
    const v = hex ? normalizeHex(hex) : null;
    if (!v) return null;
    const hsl = hexToHsl(v);
    return hslToHex({ h: hsl.h, s: Math.min(hsl.s, sMax), l });
  };
  if (to === 'oled') return { background: null, surface: lightFrom ? conv(surface ?? background, 0.06, 0.4) : surface };
  if (lightTo === lightFrom) {
    // True black → dark: a background a step below the cards, in their hue.
    if (from === 'oled') return { background: surface ? mixColor(normalizeHex(surface) ?? surface, '#000000', 0.4) : null, surface };
    return { background, surface };
  }
  // Dark/true black ↔ light. True black has no background of its own: use the card's hue.
  const bgSource = from === 'oled' ? surface : background;
  return lightTo ? { background: conv(bgSource, 0.955, 0.3), surface: conv(surface, 0.995, 0.35) } : { background: conv(bgSource, 0.055, 0.45), surface: conv(surface, 0.095, 0.4) };
}

/**
 * A short everyday name for a background colour ("Navy", "Charcoal", "Cream"), for summaries
 * such as "Custom · Navy".
 */
export function colourName(hex: string): string {
  const v = normalizeHex(hex);
  if (!v) return 'Custom';
  const [r, g, b] = (parseColor(v) ?? [0, 0, 0]).map((x) => x / 255);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  const { h, l } = hexToHsl(v);
  const pick = (names: [number, string][]) => names.find(([max]) => h < max)?.[1] ?? names[0][1];
  if (l < 0.5) {
    if (chroma < 0.03) return l < 0.025 ? 'Black' : 'Charcoal';
    return pick([
      [15, 'Wine'],
      [45, 'Brown'],
      [70, 'Olive'],
      [165, 'Forest'],
      [195, 'Teal'],
      [255, 'Navy'],
      [290, 'Indigo'],
      [345, 'Plum'],
      [361, 'Wine'],
    ]);
  }
  if (chroma < 0.03) return l > 0.97 ? 'White' : 'Grey';
  return pick([
    [15, 'Blush'],
    [70, 'Cream'],
    [165, 'Mint'],
    [195, 'Aqua'],
    [255, 'Sky'],
    [290, 'Lavender'],
    [345, 'Pink'],
    [361, 'Blush'],
  ]);
}
