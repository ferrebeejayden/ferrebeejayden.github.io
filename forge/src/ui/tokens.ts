/**
 * Design tokens. See docs/05-DESIGN-SYSTEM.md.
 *
 * Appearance has two layers:
 * - Colours: a theme (preset or "custom") sets the surfaces and text; an accent sets primary
 *   actions, selection and progress; a secondary accent marks supporting highlights. Every
 *   colour the user picks is fitted to the surfaces so text stays at WCAG AA (4.5:1)
 *   (`fitAccent`, `customSurfaces`, tests/contrast.test.ts, tests/appearance.test.ts).
 * - Shape and feel (`Appearance`): density, corner radius, borders, motion, navigation and
 *   widget style. `uiMetrics` turns them into the numbers the core components use.
 */
import { contrastRatio, mixColor, normalizeHex, withAlpha } from './color';
import { glow, panelSkin } from './panels';

/** Light or dark rendering family (status bar, charts, light-only borders). `oled` is dark on pure black. */
export type ThemeMode = 'dark' | 'light' | 'oled';

export const THEME_IDS = ['graphite', 'midnight', 'royal', 'crimson', 'ember', 'evergreen', 'mono', 'original', 'light', 'paper', 'oled', 'hud'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/** Theme new users start with (existing users keep the theme they had: see migration v9). */
export const DEFAULT_THEME: ThemeId = 'graphite';

/**
 * Stored preference. `system` follows the device (the dark and light themes chosen in
 * `Appearance.systemDark` / `systemLight`). `custom` builds surfaces from the custom colours in
 * `Appearance`. `dark` is the value saved by versions before 1.2 and means Forge Original.
 */
export type ThemePreference = ThemeId | 'system' | 'custom' | 'dark';

export const ACCENTS = {
  steel: { name: 'Steel blue', base: '#8AA9E3', dim: '#1E2635', on: '#0B0C0E' },
  lime: { name: 'Lime', base: '#C6F36B', dim: '#2B3820', on: '#0B0C0E' },
  blue: { name: 'Blue', base: '#7AA7FF', dim: '#1D2A44', on: '#0B0C0E' },
  orange: { name: 'Orange', base: '#FFB45C', dim: '#3B2A17', on: '#0B0C0E' },
  pink: { name: 'Pink', base: '#FF7EB6', dim: '#3D1E2E', on: '#0B0C0E' },
  violet: { name: 'Violet', base: '#B59BFF', dim: '#2B2342', on: '#0B0C0E' },
  teal: { name: 'Teal', base: '#5EE6C8', dim: '#163A33', on: '#0B0C0E' },
  red: { name: 'Red', base: '#FF6B7A', dim: '#3D1A20', on: '#0B0C0E' },
  white: { name: 'White', base: '#F2F2F2', dim: '#2E2E2E', on: '#0B0C0E' },
} as const;
export type AccentKey = keyof typeof ACCENTS;

/** Stored accent choice: the theme's own, a preset, or the custom colour in `custom_accent`. */
export type AccentChoice = AccentKey | 'theme' | 'custom';

/** Light-mode accents need deeper shades to pass contrast on white. */
const LIGHT_ACCENT: Record<AccentKey, { base: string; dim: string; on: string }> = {
  steel: { base: '#345BB0', dim: '#E3E9F6', on: '#FFFFFF' },
  lime: { base: '#477010', dim: '#E7F3D3', on: '#FFFFFF' },
  blue: { base: '#2F5FD0', dim: '#E1EAFC', on: '#FFFFFF' },
  orange: { base: '#9A5100', dim: '#FBEBD8', on: '#FFFFFF' },
  pink: { base: '#B02A64', dim: '#FADDEA', on: '#FFFFFF' },
  violet: { base: '#6A47D6', dim: '#ECE5FD', on: '#FFFFFF' },
  teal: { base: '#0A715D', dim: '#D9F4EE', on: '#FFFFFF' },
  red: { base: '#B4232F', dim: '#FBE3E5', on: '#FFFFFF' },
  white: { base: '#1F2329', dim: '#E5E7EB', on: '#FFFFFF' },
};

/** Muscle groups in display order (matches MUSCLE_GROUPS in core/types). */
export const MUSCLE_GROUP_KEYS = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'] as const;
export type MuscleGroupKey = (typeof MUSCLE_GROUP_KEYS)[number];

/**
 * Categorical colours for muscle groups, validated with the data-viz palette checker (lightness
 * band, chroma floor, colour-blind separation of neighbours ≥ 10 ΔE, normal vision ≥ 21 ΔE,
 * ≥ 3:1 on every dark surface). Light-mode steps are below 3:1 on white for some groups, so
 * groups are always named next to their colour (chips, legends), never colour alone.
 */
const MUSCLE_DARK: Record<MuscleGroupKey, string> = { Chest: '#338ced', Back: '#e76624', Shoulders: '#00a888', Arms: '#d28e05', Legs: '#e24d8b', Core: '#0aac23' };
const MUSCLE_LIGHT: Record<MuscleGroupKey, string> = { Chest: '#257de0', Back: '#f47230', Shoulders: '#00b894', Arms: '#f2a600', Legs: '#ee7fac', Core: '#008a17' };

/** Training categories (cards, plan tags, calendar chips). */
export type TrainingCategory = 'strength' | 'hypertrophy' | 'cardio' | 'mobility' | 'recovery';

export interface Palette {
  mode: ThemeMode;
  theme: ThemeId | 'custom';
  bg: string;
  surface: string;
  surface2: string;
  surface3: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textFaint: string;
  accent: string;
  accentDim: string;
  onAccent: string;
  /** Accent at low opacity: icon tiles, selected rows, hero tint. */
  accentSoft: string;
  /** Secondary accent: supporting highlights (second chart series, badges, streaks). Text-safe. */
  accent2: string;
  accent2Dim: string;
  onAccent2: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  protein: string;
  carbs: string;
  fat: string;
  fiber: string;
  /** Personal records and achievements (text-safe on every surface). */
  gold: string;
  goldDim: string;
  muscle: Record<MuscleGroupKey, string>;
  category: Record<TrainingCategory, string>;
  overlay: string;
  tabBar: string;
  chartGrid: string;
  /** Card shadow colour (light mode); transparent in dark themes, which use hairline borders. */
  shadow: string;
}

interface Surfaces {
  bg: string;
  surface: string;
  surface2: string;
  surface3: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textFaint: string;
  tabBar: string;
  chartGrid: string;
}

export interface ThemeDef {
  id: ThemeId;
  name: string;
  description: string;
  mode: ThemeMode;
  /** Accent used when the accent choice is "theme". */
  accent: AccentKey;
  /** Secondary accent used unless the user picks one. */
  secondary: AccentKey;
  surfaces: Surfaces;
  /** Swatch colours for the picker preview: background, card, accent. */
  preview: [string, string, string];
  /**
   * Hand-picked colours for the theme's own accent and secondary keys (System's electric and
   * icy blues), used instead of the shared preset colour whenever that key is shown on this
   * theme. Still fitted for contrast like every accent.
   */
  own?: { accent?: string; secondary?: string; accentName?: string; secondaryName?: string };
}

const DARK_TEXT = { text: '#F2F4F7', textMuted: '#A1A7B0', textFaint: '#8A909A' };

export const THEMES: Record<ThemeId, ThemeDef> = {
  graphite: {
    id: 'graphite',
    name: 'Graphite',
    description: 'Neutral dark, steel blue',
    mode: 'dark',
    accent: 'steel',
    secondary: 'teal',
    surfaces: {
      bg: '#0F1012',
      surface: '#17181B',
      surface2: '#1F2024',
      surface3: '#292B30',
      border: 'rgba(255,255,255,0.07)',
      borderStrong: 'rgba(255,255,255,0.13)',
      ...DARK_TEXT,
      tabBar: '#121316',
      chartGrid: 'rgba(255,255,255,0.07)',
    },
    preview: ['#0F1012', '#17181B', '#8AA9E3'],
  },
  evergreen: {
    id: 'evergreen',
    name: 'Evergreen',
    description: 'Dark green-grey, teal',
    mode: 'dark',
    accent: 'teal',
    secondary: 'orange',
    surfaces: {
      bg: '#0A0F0D',
      surface: '#121916',
      surface2: '#1A221F',
      surface3: '#232D29',
      border: 'rgba(170,230,200,0.07)',
      borderStrong: 'rgba(170,230,200,0.14)',
      text: '#EEF5F1',
      textMuted: '#A3B3AB',
      textFaint: '#8B9C94',
      tabBar: '#0D1311',
      chartGrid: 'rgba(170,230,200,0.08)',
    },
    preview: ['#0A0F0D', '#121916', '#5EE6C8'],
  },
  paper: {
    id: 'paper',
    name: 'Paper',
    description: 'Warm light, teal',
    mode: 'light',
    accent: 'teal',
    secondary: 'steel',
    surfaces: {
      bg: '#F5F2EC',
      surface: '#FFFDF9',
      surface2: '#F3F0EA',
      surface3: '#E4DED3',
      border: 'rgba(40,30,15,0.09)',
      borderStrong: 'rgba(40,30,15,0.17)',
      text: '#16130E',
      textMuted: '#5E574C',
      textFaint: '#655E53',
      tabBar: '#FFFDF9',
      chartGrid: 'rgba(40,30,15,0.08)',
    },
    preview: ['#F5F2EC', '#FFFDF9', '#0A715D'],
  },
  original: {
    id: 'original',
    name: 'Forge Original',
    description: 'Graphite with lime',
    mode: 'dark',
    accent: 'lime',
    secondary: 'blue',
    surfaces: {
      bg: '#0B0C0E',
      surface: '#16181C',
      surface2: '#1F2227',
      surface3: '#2A2E35',
      border: 'rgba(255,255,255,0.06)',
      borderStrong: 'rgba(255,255,255,0.12)',
      ...DARK_TEXT,
      tabBar: 'rgba(14,15,18,0.96)',
      chartGrid: 'rgba(255,255,255,0.07)',
    },
    preview: ['#0B0C0E', '#16181C', '#C6F36B'],
  },
  midnight: {
    id: 'midnight',
    name: 'Midnight Blue',
    description: 'Deep navy with blue',
    mode: 'dark',
    accent: 'blue',
    secondary: 'teal',
    surfaces: {
      bg: '#070B14',
      surface: '#0F1626',
      surface2: '#172036',
      surface3: '#212C45',
      border: 'rgba(150,175,255,0.08)',
      borderStrong: 'rgba(150,175,255,0.16)',
      text: '#EEF2FA',
      textMuted: '#A5B0C6',
      textFaint: '#8D98B0',
      tabBar: 'rgba(9,14,26,0.96)',
      chartGrid: 'rgba(150,175,255,0.08)',
    },
    preview: ['#070B14', '#0F1626', '#7AA7FF'],
  },
  ember: {
    id: 'ember',
    name: 'Ember',
    description: 'Warm charcoal with orange',
    mode: 'dark',
    accent: 'orange',
    secondary: 'red',
    surfaces: {
      bg: '#0D0A08',
      surface: '#19130F',
      surface2: '#231B15',
      surface3: '#2E241C',
      border: 'rgba(255,200,160,0.07)',
      borderStrong: 'rgba(255,200,160,0.14)',
      text: '#F7F1EC',
      textMuted: '#B8AA9F',
      textFaint: '#9E9086',
      tabBar: 'rgba(16,12,10,0.96)',
      chartGrid: 'rgba(255,200,160,0.08)',
    },
    preview: ['#0D0A08', '#19130F', '#FFB45C'],
  },
  mono: {
    id: 'mono',
    name: 'Monochrome',
    description: 'Black, greys and white',
    mode: 'dark',
    accent: 'white',
    secondary: 'steel',
    surfaces: {
      bg: '#0A0A0A',
      surface: '#161616',
      surface2: '#1F1F1F',
      surface3: '#2A2A2A',
      border: 'rgba(255,255,255,0.07)',
      borderStrong: 'rgba(255,255,255,0.14)',
      text: '#F5F5F5',
      textMuted: '#A8A8A8',
      textFaint: '#8E8E8E',
      tabBar: 'rgba(12,12,12,0.96)',
      chartGrid: 'rgba(255,255,255,0.08)',
    },
    preview: ['#0A0A0A', '#1F1F1F', '#F2F2F2'],
  },
  royal: {
    id: 'royal',
    name: 'Royal Purple',
    description: 'Deep plum with violet',
    mode: 'dark',
    accent: 'violet',
    secondary: 'pink',
    surfaces: {
      bg: '#0C0914',
      surface: '#161124',
      surface2: '#1F1832',
      surface3: '#2A2142',
      border: 'rgba(200,180,255,0.08)',
      borderStrong: 'rgba(200,180,255,0.16)',
      text: '#F3F0FA',
      textMuted: '#AEA6C3',
      textFaint: '#968EAC',
      tabBar: 'rgba(14,10,24,0.96)',
      chartGrid: 'rgba(200,180,255,0.08)',
    },
    preview: ['#0C0914', '#161124', '#B59BFF'],
  },
  crimson: {
    id: 'crimson',
    name: 'Crimson',
    description: 'Dark wine with red',
    mode: 'dark',
    accent: 'red',
    secondary: 'orange',
    surfaces: {
      bg: '#0D0809',
      surface: '#191012',
      surface2: '#23171A',
      surface3: '#2E1F23',
      border: 'rgba(255,170,180,0.07)',
      borderStrong: 'rgba(255,170,180,0.14)',
      text: '#F8F0F1',
      textMuted: '#BAA6A9',
      textFaint: '#A08C8F',
      tabBar: 'rgba(16,10,11,0.96)',
      chartGrid: 'rgba(255,170,180,0.08)',
    },
    preview: ['#0D0809', '#191012', '#FF6B7A'],
  },
  light: {
    id: 'light',
    name: 'Light',
    description: 'Bright neutral, steel blue',
    mode: 'light',
    accent: 'steel',
    secondary: 'teal',
    surfaces: {
      bg: '#F4F5F7',
      surface: '#FFFFFF',
      surface2: '#F0F1F4',
      surface3: '#E5E7EB',
      border: 'rgba(15,18,24,0.08)',
      borderStrong: 'rgba(15,18,24,0.16)',
      text: '#0E1116',
      textMuted: '#5A616C',
      textFaint: '#636A75',
      tabBar: 'rgba(255,255,255,0.96)',
      chartGrid: 'rgba(15,18,24,0.08)',
    },
    preview: ['#F4F5F7', '#FFFFFF', '#345BB0'],
  },
  oled: {
    id: 'oled',
    name: 'True Black',
    description: 'OLED black, steel blue',
    mode: 'oled',
    accent: 'steel',
    secondary: 'teal',
    surfaces: {
      bg: '#000000',
      surface: '#0C0D0F',
      surface2: '#16181B',
      surface3: '#202328',
      border: 'rgba(255,255,255,0.06)',
      borderStrong: 'rgba(255,255,255,0.12)',
      ...DARK_TEXT,
      tabBar: 'rgba(0,0,0,0.94)',
      chartGrid: 'rgba(255,255,255,0.07)',
    },
    preview: ['#000000', '#0C0D0F', '#8AA9E3'],
  },
  hud: {
    id: 'hud',
    name: 'System',
    description: 'Midnight panels, electric blue',
    mode: 'dark',
    accent: 'blue',
    secondary: 'teal',
    // Deep black-blue canvas, midnight panels, cool white text and luminous blue hairlines.
    surfaces: {
      bg: '#03060D',
      surface: '#0A1222',
      surface2: '#0F1A30',
      surface3: '#16233F',
      border: 'rgba(120,170,255,0.13)',
      borderStrong: 'rgba(130,185,255,0.26)',
      text: '#E8F1FF',
      textMuted: '#9BAECB',
      textFaint: '#8095B6',
      tabBar: 'rgba(4,8,16,0.94)',
      chartGrid: 'rgba(120,170,255,0.09)',
    },
    preview: ['#03060D', '#0A1222', '#3E9BFF'],
    own: { accent: '#3E9BFF', secondary: '#7FDBFF', accentName: 'Electric blue', secondaryName: 'Ice blue' },
  },
};

/**
 * Theme preference → theme actually shown. `system` needs the device's scheme and uses the dark
 * and light themes chosen for it. `custom` is not a preset: callers check for it first. Values
 * from before 1.2 (`dark`, empty) mean Forge Original, so nobody's look changes on update.
 */
export function resolveTheme(pref: ThemePreference | string | null | undefined, systemScheme: 'light' | 'dark' | null | undefined = 'dark', system: { dark?: ThemeId | null; light?: ThemeId | null } = {}): ThemeId {
  const valid = (v: unknown): v is ThemeId => typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v);
  if (pref === 'system') return systemScheme === 'light' ? (valid(system.light) ? system.light : 'light') : valid(system.dark) ? system.dark : DEFAULT_THEME;
  if (pref === 'dark' || !pref) return 'original';
  return valid(pref) ? pref : 'original';
}

const ON_DARK = '#0B0C0E';
const ON_LIGHT = '#FFFFFF';
const AA = 4.6; // a hair above 4.5 so rounding never lands under the line

/**
 * Fits any colour to a theme as its accent: adjusts lightness until accent text is ≥ 4.5:1 on
 * the background and both card surfaces, the label on a filled accent button is ≥ 4.5:1, and
 * the accent reads ≥ 4.5:1 on its own tint (`dim`). Dark themes lighten, the light theme darkens.
 */
export function fitAccent(color: string, s: Pick<Surfaces, 'bg' | 'surface' | 'surface2'>, mode: ThemeMode): { base: string; dim: string; on: string } {
  const hex = normalizeHex(color) ?? ACCENTS.steel.base;
  const light = mode === 'light';
  const toward = light ? '#000000' : '#FFFFFF';
  let base = hex;
  for (let t = 0; t <= 1.0001; t += 0.02) {
    base = mixColor(hex, toward, t);
    const onText = light ? ON_LIGHT : contrastRatio(ON_DARK, base) >= contrastRatio(ON_LIGHT, base) ? ON_DARK : ON_LIGHT;
    const ok = [s.bg, s.surface, s.surface2].every((bg) => contrastRatio(base, bg) >= AA) && contrastRatio(onText, base) >= AA;
    if (ok) break;
  }
  const on = light ? ON_LIGHT : contrastRatio(ON_DARK, base) >= contrastRatio(ON_LIGHT, base) ? ON_DARK : ON_LIGHT;
  let dim = light ? mixColor('#FFFFFF', base, 0.12) : mixColor(s.surface, base, 0.2);
  for (let k = light ? 0.12 : 0.2; k >= 0.04; k -= 0.02) {
    dim = light ? mixColor('#FFFFFF', base, k) : mixColor(s.surface, base, k);
    if (contrastRatio(base, dim) >= AA) break;
  }
  return { base, dim, on };
}

const STATUS_DARK = { success: '#7BE08A', warning: '#F5C15C', danger: '#FF6B6B', info: '#7AA7FF' };
const STATUS_LIGHT = { success: '#1C7D35', warning: '#935C00', danger: '#C93636', info: '#2F5FD0' };

const MACROS_DARK = { protein: '#82AC30', carbs: '#5B8EF0', fat: '#CC8A33', fiber: '#9DD67A' };
const MACROS_LIGHT = { protein: '#4E7A12', carbs: '#2F6FE0', fat: '#C07A1C', fiber: '#6B8E23' };

/** Accent for a theme and choice: hand-tuned where earlier versions had one, otherwise fitted. */
type DefLike = { id: ThemeId | 'custom'; mode: ThemeMode; accent: AccentKey; secondary: AccentKey; own?: ThemeDef['own'] };

function accentFor(def: DefLike, s: Surfaces, accent: AccentChoice, custom?: string | null): { base: string; dim: string; on: string } {
  const light = def.mode === 'light';
  const key: AccentKey = accent === 'theme' || accent === 'custom' || !(accent in ACCENTS) ? def.accent : accent;
  if (accent === 'custom' && custom && normalizeHex(custom)) return fitAccent(custom, s, def.mode);
  // A theme's own colour for its own accent key (System's electric blue).
  if (def.own?.accent && key === def.accent) return fitAccent(def.own.accent, s, def.mode);
  if (light && def.id === 'light') return LIGHT_ACCENT[key];
  if (light) return fitAccent(LIGHT_ACCENT[key].base, s, 'light');
  // Forge Original and True Black keep the hand-tuned accents of earlier versions exactly.
  if (def.id === 'original' || def.id === 'oled') return ACCENTS[key];
  return fitAccent(ACCENTS[key].base, s, def.mode);
}

/** Palette from a theme definition (preset or custom surfaces) and the chosen accents. */
function paletteFrom(def: DefLike, s: Surfaces, accent: AccentChoice, custom?: string | null, secondary?: string | null): Palette {
  const light = def.mode === 'light';
  const a = accentFor(def, s, accent, custom);
  const ownSec = def.own?.secondary && (!secondary || secondary === def.secondary) ? def.own.secondary : null;
  const secHex = ownSec
    ? ownSec
    : secondary && secondary in ACCENTS
      ? light
        ? LIGHT_ACCENT[secondary as AccentKey].base
        : ACCENTS[secondary as AccentKey].base
      : secondary && normalizeHex(secondary)
        ? secondary
        : light
          ? LIGHT_ACCENT[def.secondary].base
          : ACCENTS[def.secondary].base;
  const a2 = fitAccent(secHex, s, def.mode);
  const status = light ? STATUS_LIGHT : STATUS_DARK;
  const muscle = light ? MUSCLE_LIGHT : MUSCLE_DARK;
  return {
    mode: def.mode,
    theme: def.id,
    ...s,
    accent: a.base,
    accentDim: a.dim,
    onAccent: a.on,
    accentSoft: withAlpha(a.base, light ? 0.1 : 0.14),
    accent2: a2.base,
    accent2Dim: a2.dim,
    onAccent2: a2.on,
    ...status,
    // Categorical macro colours validated for CVD separation + lightness band (dataviz validator).
    ...(light ? MACROS_LIGHT : MACROS_DARK),
    gold: light ? '#8A6200' : '#F2C14E',
    goldDim: light ? mixColor(s.surface, '#F2C14E', 0.2) : mixColor(s.surface, '#F2C14E', 0.16),
    muscle,
    category: {
      strength: muscle.Chest,
      hypertrophy: muscle.Legs,
      cardio: muscle.Back,
      mobility: muscle.Shoulders,
      recovery: muscle.Core,
    },
    overlay: light ? 'rgba(10,12,16,0.35)' : 'rgba(0,0,0,0.6)',
    shadow: light ? 'rgba(16,24,40,0.08)' : 'transparent',
  };
}

/**
 * Builds the full palette for a preset. The first argument is a theme id or, as in versions
 * before 1.2, a mode (`dark` = Forge Original, `light`, `oled`). `accent` is a preset key,
 * `theme` for the theme's own accent, or `custom` (then `custom` is the colour).
 */
export function palette(theme: ThemeId | ThemeMode, accent: AccentChoice = 'theme', custom?: string | null, secondary?: string | null): Palette {
  const def = THEMES[theme === 'dark' ? 'original' : theme];
  return paletteFrom(def, def.surfaces, accent, custom, secondary);
}

/** Display name of an accent key on a theme: the theme's own name for its own colours ("Electric blue" on System). */
export function accentName(theme: ThemeId | 'custom', key: AccentKey, role: 'accent' | 'secondary' = 'accent'): string {
  const def = theme === 'custom' ? null : THEMES[theme];
  if (def?.own && role === 'accent' && key === def.accent && def.own.accentName) return def.own.accentName;
  if (def?.own && role === 'secondary' && key === def.secondary && def.own.secondaryName) return def.own.secondaryName;
  return ACCENTS[key].name;
}

// ───────────────────────── Custom colours ─────────────────────────

const DARK_TEXT_MIN = 7; // body text on the background
const AA_TEXT = 4.6;

/** Moves `color` toward black or white until `ok` passes (or the end is reached). */
function nudge(color: string, toward: string, ok: (c: string) => boolean): string {
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const c = mixColor(color, toward, t);
    if (ok(c)) return c;
  }
  return toward;
}

/**
 * Surfaces for the custom theme: the user's background and card colours, adjusted only as far as
 * needed for readable text. Dark and OLED keep backgrounds dark enough for light text at 7:1 and
 * cards for secondary text at AA; light keeps them light enough for dark text. `adjusted` says
 * which colours were changed, so the editor can tell the user.
 */
export function customSurfaces(mode: ThemeMode, background?: string | null, surface?: string | null): { surfaces: Surfaces; adjusted: ('background' | 'surface')[] } {
  const light = mode === 'light';
  const adjusted: ('background' | 'surface')[] = [];
  const text = light ? '#0E1116' : '#F2F4F7';
  const muted = light ? '#5A616C' : '#A1A7B0';
  const away = light ? '#FFFFFF' : '#000000';
  const base = THEMES[light ? 'light' : mode === 'oled' ? 'oled' : 'graphite'].surfaces;
  let bg = normalizeHex(background ?? '') ?? (mode === 'oled' ? '#000000' : base.bg);
  if (mode === 'oled' && !background) bg = '#000000';
  const bgOk = (c: string) => contrastRatio(text, c) >= DARK_TEXT_MIN && contrastRatio(muted, c) >= AA_TEXT;
  if (!bgOk(bg)) {
    bg = nudge(bg, away, bgOk);
    adjusted.push('background');
  }
  // Cards sit a step lighter than the background in dark modes and a step brighter in light mode.
  const lift = (k: number) => (light ? mixColor(bg, '#FFFFFF', k) : mixColor(bg, '#FFFFFF', k));
  let card = normalizeHex(surface ?? '') ?? (light ? mixColor(bg, '#FFFFFF', 0.75) : lift(mode === 'oled' ? 0.05 : 0.06));
  const cardOk = (c: string) => contrastRatio(text, c) >= AA_TEXT + 2 && contrastRatio(muted, c) >= AA_TEXT;
  if (!cardOk(card)) {
    card = nudge(card, away, cardOk);
    adjusted.push('surface');
  }
  const step = (k: number) => (light ? mixColor(card, '#000000', k) : mixColor(card, '#FFFFFF', k));
  let surface2 = step(light ? 0.04 : 0.05);
  let surface3 = step(light ? 0.09 : 0.1);
  // Secondary text must stay readable on the raised surfaces too.
  if (!cardOk(surface2)) surface2 = nudge(surface2, away, cardOk);
  if (contrastRatio(muted, surface3) < 3.5) surface3 = nudge(surface3, away, (c) => contrastRatio(muted, c) >= 3.5);
  const ink = light ? '15,18,24' : '255,255,255';
  const faint = light ? '#636A75' : '#8A909A';
  const faintOk = [bg, card, surface2].every((x) => contrastRatio(faint, x) >= AA_TEXT);
  return {
    surfaces: {
      bg,
      surface: card,
      surface2,
      surface3,
      border: `rgba(${ink},${light ? 0.09 : 0.07})`,
      borderStrong: `rgba(${ink},${light ? 0.17 : 0.13})`,
      text,
      textMuted: muted,
      textFaint: faintOk ? faint : muted,
      tabBar: light ? card : mixColor(bg, card, 0.5),
      chartGrid: `rgba(${ink},0.08)`,
    },
    adjusted,
  };
}

// ───────────────────────── Appearance (shape and feel) ─────────────────────────

export type Density = 'compact' | 'comfortable' | 'spacious';
export type RadiusStyle = 'sharp' | 'subtle' | 'default' | 'round';
export type BorderStyle = 'none' | 'subtle' | 'strong';
export type MotionLevel = 'full' | 'reduced' | 'off';
export type NavLabels = 'always' | 'selected' | 'hidden';
export type NavStyle = 'solid' | 'translucent';
export type WidgetStyle = 'filled' | 'outlined' | 'minimal';
/** Icon tiles: category colour on a tinted tile, category colour on a plain tile, or neutral. */
export type IconStyle = 'colour' | 'subtle' | 'mono';
/** Panels: opaque cards (default), or layered translucent panels with a luminous hairline edge. */
export type PanelStyle = 'solid' | 'glass';
/** Soft accent glow on progress fills, primary buttons and emphasised panels. */
export type GlowLevel = 'off' | 'subtle' | 'strong';
/** Headings, levels and metrics in the system font (default) or the display face. Body text is always the system font. */
export type TypeStyle = 'system' | 'display';
/** Holographic sheen and scan accents on progression elements (levels, ranks, XP bars). */
export type EffectsLevel = 'off' | 'on';

export interface Appearance {
  /** Custom theme only: light, dark or pure black. */
  mode: ThemeMode;
  /** Custom theme only: `#rrggbb` or null for the mode's default. */
  background: string | null;
  surface: string | null;
  /** Secondary accent: an accent key, `#rrggbb`, or null for the theme's own. */
  secondary: string | null;
  density: Density;
  radius: RadiusStyle;
  borders: BorderStyle;
  motion: MotionLevel;
  navLabels: NavLabels;
  navStyle: NavStyle;
  widgets: WidgetStyle;
  icons: IconStyle;
  /** Style (1.4): panel style, glow, typography and progression effects. Defaults draw exactly as 1.3. */
  panels: PanelStyle;
  glow: GlowLevel;
  typography: TypeStyle;
  effects: EffectsLevel;
  /** Themes used by "Match device". */
  systemDark: ThemeId;
  systemLight: ThemeId;
}

export const DEFAULT_APPEARANCE: Appearance = {
  mode: 'dark',
  background: null,
  surface: null,
  secondary: null,
  density: 'comfortable',
  radius: 'default',
  borders: 'subtle',
  motion: 'full',
  navLabels: 'always',
  navStyle: 'solid',
  widgets: 'filled',
  icons: 'subtle',
  panels: 'solid',
  glow: 'off',
  typography: 'system',
  effects: 'off',
  systemDark: DEFAULT_THEME,
  systemLight: 'light',
};

/** What choosing the System look turns on (each can be changed afterwards). */
export const SYSTEM_STYLE: Pick<Appearance, 'panels' | 'glow' | 'typography' | 'effects'> = { panels: 'glass', glow: 'subtle', typography: 'display', effects: 'on' };

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback);
const hexOrNull = (v: unknown): string | null => (typeof v === 'string' ? normalizeHex(v) : null);

/**
 * Stored appearance (JSON from `preferences.appearance_json`) with defaults for anything
 * missing or invalid. `reduceMotion` is the older on/off setting, used when no level is saved.
 * Pure; accepts anything JSON can hold.
 */
export function parseAppearance(raw: unknown, reduceMotion = false): Appearance {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_APPEARANCE;
  const secondary = typeof o.secondary === 'string' && o.secondary in ACCENTS ? o.secondary : hexOrNull(o.secondary);
  return {
    mode: oneOf(o.mode, ['dark', 'light', 'oled'] as const, d.mode),
    background: hexOrNull(o.background),
    surface: hexOrNull(o.surface),
    secondary,
    density: oneOf(o.density, ['compact', 'comfortable', 'spacious'] as const, d.density),
    radius: oneOf(o.radius, ['sharp', 'subtle', 'default', 'round'] as const, d.radius),
    borders: oneOf(o.borders, ['none', 'subtle', 'strong'] as const, d.borders),
    motion: oneOf(o.motion, ['full', 'reduced', 'off'] as const, reduceMotion ? 'off' : d.motion),
    navLabels: oneOf(o.navLabels, ['always', 'selected', 'hidden'] as const, d.navLabels),
    navStyle: oneOf(o.navStyle, ['solid', 'translucent'] as const, d.navStyle),
    widgets: oneOf(o.widgets, ['filled', 'outlined', 'minimal'] as const, d.widgets),
    icons: oneOf(o.icons, ['colour', 'subtle', 'mono'] as const, d.icons),
    panels: oneOf(o.panels, ['solid', 'glass'] as const, d.panels),
    glow: oneOf(o.glow, ['off', 'subtle', 'strong'] as const, d.glow),
    typography: oneOf(o.typography, ['system', 'display'] as const, d.typography),
    effects: oneOf(o.effects, ['off', 'on'] as const, d.effects),
    systemDark: oneOf(o.systemDark, THEME_IDS, d.systemDark),
    systemLight: oneOf(o.systemLight, THEME_IDS, d.systemLight),
  };
}

export interface ResolvedTheme {
  c: Palette;
  /** Theme shown (a preset id, or `custom`). */
  id: ThemeId | 'custom';
  /** Custom colours that were adjusted for readable text. */
  adjusted: ('background' | 'surface')[];
}

/** The palette for a stored preference, accent and appearance. */
export function resolvePalette(o: {
  pref: ThemePreference | string | null | undefined;
  accent: AccentChoice;
  customAccent?: string | null;
  appearance: Appearance;
  systemScheme?: 'light' | 'dark' | null;
}): ResolvedTheme {
  const a = o.appearance;
  let c: Palette;
  let adjusted: ResolvedTheme['adjusted'] = [];
  let id: ThemeId | 'custom';
  if (o.pref === 'custom') {
    const cs = customSurfaces(a.mode, a.background, a.surface);
    adjusted = cs.adjusted;
    id = 'custom';
    const def: DefLike = { id: 'custom', mode: a.mode, accent: 'steel', secondary: 'teal' };
    c = paletteFrom(def, cs.surfaces, o.accent, o.customAccent, a.secondary);
  } else {
    const tid = resolveTheme(o.pref, o.systemScheme ?? 'dark', { dark: a.systemDark, light: a.systemLight });
    id = tid;
    c = palette(tid, o.accent, o.customAccent, a.secondary);
  }
  // Solid navigation uses an opaque bar colour; translucent keeps the see-through bar with blur.
  if (a.navStyle === 'solid') c = { ...c, tabBar: opaque(c.tabBar, c.bg) };
  return { c, id, adjusted };
}

/** An rgba() colour composited over `under` (other colours pass through). */
function opaque(color: string, under: string): string {
  const m = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/i.exec(color);
  if (!m) return color;
  const [r, g, b, al] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return mixColor(under, hex, al);
}

/** Sizes the core components use, from the appearance. */
export interface UiMetrics {
  density: Density;
  /** Padding inside cards. */
  cardPad: number;
  /** Gap between cards and sections on a screen. */
  gap: number;
  /** Side padding of screens on phones. */
  screenPad: number;
  cardRadius: number;
  /** Buttons, inputs and list rows. */
  controlRadius: number;
  sheetRadius: number;
  /** Chips and badges: a pill, or a rounded rectangle with the sharper corner styles. */
  chipRadius: number;
  borderWidth: number;
  borderTone: 'border' | 'borderStrong';
  motion: MotionLevel;
  navLabels: NavLabels;
  navStyle: NavStyle;
  widgets: WidgetStyle;
  icons: IconStyle;
  panels: PanelStyle;
  glow: GlowLevel;
  typography: TypeStyle;
  /**
   * Progression effects after the motion level: `animated` (effects on, full motion: one
   * sheen sweep when a value changes), `static` (effects on, reduced or no motion: the
   * holographic tint without movement) or `off`.
   */
  fx: 'off' | 'static' | 'animated';
  /** The display face is chosen and loaded (set by the ThemeProvider; false until the font is ready). */
  displayFont: boolean;
}

/** Progression effects for an effects setting and a motion level (reduced or no motion never animates). */
export function effectsMode(effects: EffectsLevel, motionLevel: MotionLevel): UiMetrics['fx'] {
  if (effects !== 'on') return 'off';
  return motionLevel === 'full' ? 'animated' : 'static';
}

const DENSITY: Record<Density, { cardPad: number; gap: number; screenPad: number }> = {
  compact: { cardPad: 12, gap: 8, screenPad: 14 },
  comfortable: { cardPad: 14, gap: 12, screenPad: 16 },
  spacious: { cardPad: 18, gap: 16, screenPad: 20 },
};
const RADII: Record<RadiusStyle, { card: number; control: number; sheet: number; chip: number }> = {
  sharp: { card: 4, control: 4, sheet: 8, chip: 4 },
  subtle: { card: 10, control: 8, sheet: 14, chip: 8 },
  default: { card: 16, control: 12, sheet: 22, chip: 999 },
  round: { card: 22, control: 16, sheet: 28, chip: 999 },
};

export function uiMetrics(a: Appearance): UiMetrics {
  const d = DENSITY[a.density];
  const r = RADII[a.radius];
  return {
    density: a.density,
    ...d,
    cardRadius: r.card,
    controlRadius: r.control,
    sheetRadius: r.sheet,
    chipRadius: r.chip,
    borderWidth: a.borders === 'none' ? 0 : 1,
    borderTone: a.borders === 'strong' ? 'borderStrong' : 'border',
    motion: a.motion,
    navLabels: a.navLabels,
    navStyle: a.navStyle,
    widgets: a.widgets,
    icons: a.icons,
    panels: a.panels,
    glow: a.glow,
    typography: a.typography,
    fx: effectsMode(a.effects, a.motion),
    displayFont: false,
  };
}

export const DEFAULT_UI: UiMetrics = uiMetrics(DEFAULT_APPEARANCE);

/**
 * Frame of a Home widget for Appearance → Widgets: `filled` is a card on the surface colour (the
 * default), `outlined` a visible border on the screen background (the border is the card, so it
 * is always drawn, in the stronger tone), `minimal` no frame at all (content on the background,
 * with wider gaps between widgets). Corners, padding and borders follow Appearance → Layout.
 * With glass panels (Appearance → Style) a filled widget is a translucent panel with a luminous
 * edge (`panelSkin`), and an outlined one takes the luminous border; Glow → Strong adds a halo.
 * Text tones are readable on both the card and the background, so every style keeps AA contrast.
 * Home (features/home/chrome.ts) and the appearance previews both draw widgets with this.
 */
export interface WidgetFrame {
  backgroundColor: string;
  borderWidth: number;
  borderColor: string;
  borderRadius: number;
  /** Padding inside a widget. */
  padding: number;
  /** Space between widgets in the grid. */
  gap: number;
  /** Glass panels (Appearance → Style): draw the highlight and luminous top edge inside. */
  sheen?: boolean;
  /** Glow → Strong: a soft accent halo (CSS box-shadow). */
  boxShadow?: string;
}
type FramePalette = Pick<Palette, 'surface' | 'border' | 'borderStrong'> & Partial<Pick<Palette, 'mode' | 'bg' | 'surface2' | 'accent'>>;
type FrameUi = Pick<UiMetrics, 'widgets' | 'cardPad' | 'cardRadius' | 'borderWidth' | 'borderTone' | 'gap'> & Partial<Pick<UiMetrics, 'panels' | 'glow'>>;
export function widgetFrame(c: FramePalette, ui: FrameUi): WidgetFrame {
  // Glass panels (and the strong glow) need the full palette; without it widgets draw as in 1.3.
  const full = c.mode && c.bg && c.surface2 && c.accent ? (c as Palette) : null;
  const glass = ui.panels === 'glass' && full;
  const halo = full && ui.glow ? glow(full.accent, ui.glow, 'card', full.mode) : undefined;
  const extra = (f: WidgetFrame): WidgetFrame => (halo && f.backgroundColor !== 'transparent' ? { ...f, boxShadow: halo } : f);
  switch (ui.widgets) {
    case 'outlined': {
      const border = glass ? panelSkin(full, { panels: 'glass', borderWidth: 1, borderTone: 'borderStrong' }).borderColor : c.borderStrong;
      return { backgroundColor: 'transparent', borderWidth: Math.max(1, ui.borderWidth), borderColor: border, borderRadius: ui.cardRadius, padding: ui.cardPad, gap: ui.gap };
    }
    case 'minimal':
      return { backgroundColor: 'transparent', borderWidth: 0, borderColor: 'transparent', borderRadius: ui.cardRadius, padding: 4, gap: ui.gap + 12 };
    default: {
      if (glass) {
        const s = panelSkin(full, { panels: 'glass', borderWidth: ui.borderWidth, borderTone: ui.borderTone });
        return extra({ backgroundColor: s.backgroundColor, borderWidth: s.borderWidth, borderColor: s.borderColor, borderRadius: ui.cardRadius, padding: ui.cardPad, gap: ui.gap, sheen: true });
      }
      return extra({ backgroundColor: c.surface, borderWidth: ui.borderWidth, borderColor: c[ui.borderTone], borderRadius: ui.cardRadius, padding: ui.cardPad, gap: ui.gap });
    }
  }
}

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 22, xxl: 28, pill: 999 } as const;

/**
 * Type scale. System fonts (SF Pro on iPhone, Roboto on Android, the platform UI font on the
 * web): no font download, so the app starts fast and works offline from the first visit.
 * Hierarchy comes from weight, size and tracking; numbers are tabular so they don't jump.
 */
export const type = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '800' as const, letterSpacing: -0.8 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800' as const, letterSpacing: -0.6 },
  h1: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const, letterSpacing: -0.3 },
  h2: { fontSize: 18, lineHeight: 24, fontWeight: '700' as const, letterSpacing: -0.15 },
  h3: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' as const },
  bodyStrong: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  small: { fontSize: 14, lineHeight: 19, fontWeight: '400' as const },
  smallStrong: { fontSize: 14, lineHeight: 19, fontWeight: '600' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
  overline: { fontSize: 11, lineHeight: 14, fontWeight: '700' as const, letterSpacing: 0.9, textTransform: 'uppercase' as const },
  metric: { fontSize: 28, lineHeight: 32, fontWeight: '700' as const, fontVariant: ['tabular-nums' as const], letterSpacing: -0.4 },
  metricLarge: { fontSize: 48, lineHeight: 54, fontWeight: '800' as const, fontVariant: ['tabular-nums' as const], letterSpacing: -1.2 },
} as const;
export type TypeVariant = keyof typeof type;

export type BadgeTone = 'accent' | 'muted' | 'danger' | 'warning' | 'success' | 'info' | 'gold';

/** Badge [background, text] per tone; every pair is ≥ 4.5:1 (tests/contrast.test.ts). */
export function badgeColors(c: Palette): Record<BadgeTone, readonly [string, string]> {
  const light = c.mode === 'light';
  return {
    accent: [c.accentDim, c.accent],
    muted: [c.surface3, c.textMuted],
    danger: [light ? '#FDEEEE' : mixColor(c.surface, '#FF6B6B', 0.14), c.danger],
    warning: [light ? '#FBEFD8' : mixColor(c.surface, '#F5C15C', 0.12), c.warning],
    success: [light ? '#E4F6E8' : mixColor(c.surface, '#7BE08A', 0.12), c.success],
    info: [light ? '#E1EAFC' : mixColor(c.surface, '#7AA7FF', 0.14), c.info],
    gold: [c.goldDim, c.gold],
  };
}

/** Minimum touch target (pt). Workout controls use `large`. */
export const touch = { min: 44, large: 52 } as const;
/**
 * Outline of the selected segment in Segmented (accent; unselected segments keep a transparent
 * one, so nothing moves). The raised fill alone is about 1.1:1 on the track.
 */
export const SEGMENT_BORDER = 1.5;

/** Motion durations (ms). Everything is skipped when reduce motion is on. */
export const motion = { fast: 140, base: 220, slow: 320 } as const;

/**
 * Whether equal-width segments of a `Segmented` control `width` px wide fit every label (14 px
 * semibold, about 7.6 px a character at text size 1, plus 24 px per segment: 4 px of touch padding and
 * 6 px of inner padding each side, and the 1.5 px selected outline). When they don't, the
 * control sizes segments by their labels instead of truncating the longest.
 */
export function segmentsFit(width: number, labels: string[], textScale = 1): boolean {
  if (!labels.length) return true;
  const longest = Math.max(...labels.map((l) => l.length));
  return width / labels.length >= longest * 7.6 * textScale + 24;
}

/**
 * Style for a text link set among other text: a full 44 pt touch target (hitSlop does nothing on
 * the web) whose negative margins keep the layout as tight as the text alone.
 */
export function inlineTarget(lineHeight: number) {
  // Padding (not minHeight) so text that wraps to more lines still takes exactly its own height.
  const extra = Math.max(0, touch.min - lineHeight) / 2;
  return { paddingVertical: extra, marginVertical: -extra, alignSelf: 'flex-start' as const };
}
