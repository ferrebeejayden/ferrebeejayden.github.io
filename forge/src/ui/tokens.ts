/**
 * Design tokens. See docs/05-DESIGN-SYSTEM.md.
 *
 * A theme sets the surfaces and text colours; an accent sets the colour of primary actions,
 * selection and progress. Every theme has a default accent ("theme"), the user can pick a preset
 * accent instead, or enter any colour ("custom"). Accents are fitted to each theme's surfaces so
 * text contrast stays at WCAG AA (4.5:1) whatever is chosen (`fitAccent`, tests/contrast.test.ts).
 */
import { contrastRatio, mixColor, normalizeHex, withAlpha } from './color';

/** Light or dark rendering family (status bar, charts, light-only borders). `oled` is dark on pure black. */
export type ThemeMode = 'dark' | 'light' | 'oled';

export const THEME_IDS = ['original', 'midnight', 'ember', 'mono', 'royal', 'crimson', 'light', 'oled'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/**
 * Stored preference. `system` follows the device (Light or Forge Original). `dark` is the value
 * saved by versions before 1.2 and means Forge Original.
 */
export type ThemePreference = ThemeId | 'system' | 'dark';

export const ACCENTS = {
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
  theme: ThemeId;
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
  surfaces: Surfaces;
  /** Swatch colours for the picker preview: background, card, accent. */
  preview: [string, string, string];
}

const DARK_TEXT = { text: '#F2F4F7', textMuted: '#A1A7B0', textFaint: '#8A909A' };

export const THEMES: Record<ThemeId, ThemeDef> = {
  original: {
    id: 'original',
    name: 'Forge Original',
    description: 'Graphite with lime',
    mode: 'dark',
    accent: 'lime',
    surfaces: { bg: '#0B0C0E', surface: '#16181C', surface2: '#1F2227', surface3: '#2A2E35', border: 'rgba(255,255,255,0.06)', borderStrong: 'rgba(255,255,255,0.12)', ...DARK_TEXT, tabBar: 'rgba(14,15,18,0.96)', chartGrid: 'rgba(255,255,255,0.07)' },
    preview: ['#0B0C0E', '#16181C', '#C6F36B'],
  },
  midnight: {
    id: 'midnight',
    name: 'Midnight Blue',
    description: 'Deep navy with blue',
    mode: 'dark',
    accent: 'blue',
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
    description: 'Bright, for daylight',
    mode: 'light',
    accent: 'lime',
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
    preview: ['#F4F5F7', '#FFFFFF', '#477010'],
  },
  oled: {
    id: 'oled',
    name: 'True Black',
    description: 'Pure black for OLED screens',
    mode: 'oled',
    accent: 'lime',
    surfaces: { bg: '#000000', surface: '#0C0D0F', surface2: '#16181B', surface3: '#202328', border: 'rgba(255,255,255,0.06)', borderStrong: 'rgba(255,255,255,0.12)', ...DARK_TEXT, tabBar: 'rgba(0,0,0,0.94)', chartGrid: 'rgba(255,255,255,0.07)' },
    preview: ['#000000', '#0C0D0F', '#C6F36B'],
  },
};

/** Theme preference → theme actually shown (`system` needs the device's scheme). */
export function resolveTheme(pref: ThemePreference | string | null | undefined, systemScheme: 'light' | 'dark' | null | undefined = 'dark'): ThemeId {
  if (pref === 'system') return systemScheme === 'light' ? 'light' : 'original';
  if (pref === 'dark' || !pref) return 'original';
  return (THEME_IDS as readonly string[]).includes(pref) ? (pref as ThemeId) : 'original';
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
  const hex = normalizeHex(color) ?? '#C6F36B';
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

/**
 * Builds the full palette. The first argument is a theme id or, as in versions before 1.2, a
 * mode (`dark` = Forge Original, `light`, `oled`). `accent` is a preset key, `theme` for the
 * theme's own accent, or `custom` (then `custom` is the colour).
 */
export function palette(theme: ThemeId | ThemeMode, accent: AccentChoice = 'theme', custom?: string | null): Palette {
  const def = THEMES[theme === 'dark' ? 'original' : theme];
  const s = def.surfaces;
  const light = def.mode === 'light';
  const key: AccentKey = accent === 'theme' || accent === 'custom' ? def.accent : accent;
  let a: { base: string; dim: string; on: string };
  if (accent === 'custom' && custom && normalizeHex(custom)) a = fitAccent(custom, s, def.mode);
  else if (light) a = LIGHT_ACCENT[key];
  // Forge Original and True Black keep the hand-tuned accents of earlier versions exactly.
  else if (def.id === 'original' || def.id === 'oled') a = ACCENTS[key];
  else a = fitAccent(ACCENTS[key].base, s, def.mode);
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
    ...status,
    // Categorical macro colours validated for CVD separation + lightness band (dataviz validator).
    protein: light ? '#4E7A12' : '#82AC30',
    carbs: light ? '#2F6FE0' : '#5B8EF0',
    fat: light ? '#C07A1C' : '#CC8A33',
    fiber: light ? '#6B8E23' : '#9DD67A',
    gold: light ? '#8A6200' : '#F2C14E',
    goldDim: light ? '#FBF0D6' : mixColor(s.surface, '#F2C14E', 0.16),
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

/** Motion durations (ms). Everything is skipped when reduce motion is on. */
export const motion = { fast: 140, base: 220, slow: 320 } as const;

/**
 * Whether equal-width segments of a `Segmented` control `width` px wide fit every label (14 px
 * semibold, about 7.6 px a character, plus 20 px of padding per segment). When they don't, the
 * control sizes segments by their labels instead of truncating the longest.
 */
export function segmentsFit(width: number, labels: string[]): boolean {
  if (!labels.length) return true;
  const longest = Math.max(...labels.map((l) => l.length));
  return width / labels.length >= longest * 7.6 + 20;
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
