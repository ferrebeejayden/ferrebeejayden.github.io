/** Design tokens. See docs/05-DESIGN-SYSTEM.md. */
export type ThemeMode = 'dark' | 'light' | 'oled';
export type ThemePreference = ThemeMode | 'system';

export const ACCENTS = {
  lime: { name: 'Lime', base: '#C6F36B', dim: '#2B3820', on: '#0B0C0E' },
  blue: { name: 'Blue', base: '#7AA7FF', dim: '#1D2A44', on: '#0B0C0E' },
  orange: { name: 'Orange', base: '#FFB45C', dim: '#3B2A17', on: '#0B0C0E' },
  pink: { name: 'Pink', base: '#FF7EB6', dim: '#3D1E2E', on: '#0B0C0E' },
  violet: { name: 'Violet', base: '#B59BFF', dim: '#2B2342', on: '#0B0C0E' },
  teal: { name: 'Teal', base: '#5EE6C8', dim: '#163A33', on: '#0B0C0E' },
} as const;
export type AccentKey = keyof typeof ACCENTS;

/** Light-mode accents need deeper shades to pass contrast on white. */
const LIGHT_ACCENT: Record<AccentKey, { base: string; dim: string; on: string }> = {
  lime: { base: '#477010', dim: '#E7F3D3', on: '#FFFFFF' },
  blue: { base: '#2F5FD0', dim: '#E1EAFC', on: '#FFFFFF' },
  orange: { base: '#9A5100', dim: '#FBEBD8', on: '#FFFFFF' },
  pink: { base: '#B02A64', dim: '#FADDEA', on: '#FFFFFF' },
  violet: { base: '#6A47D6', dim: '#ECE5FD', on: '#FFFFFF' },
  teal: { base: '#0A715D', dim: '#D9F4EE', on: '#FFFFFF' },
};

export interface Palette {
  mode: ThemeMode;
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
  success: string;
  warning: string;
  danger: string;
  info: string;
  protein: string;
  carbs: string;
  fat: string;
  fiber: string;
  overlay: string;
  tabBar: string;
  chartGrid: string;
}

export function palette(mode: ThemeMode, accent: AccentKey): Palette {
  if (mode === 'light') {
    const a = LIGHT_ACCENT[accent];
    return {
      mode,
      bg: '#F4F5F7',
      surface: '#FFFFFF',
      surface2: '#F0F1F4',
      surface3: '#E5E7EB',
      border: 'rgba(15,18,24,0.08)',
      borderStrong: 'rgba(15,18,24,0.16)',
      text: '#0E1116',
      textMuted: '#5A616C',
      textFaint: '#636A75',
      accent: a.base,
      accentDim: a.dim,
      onAccent: a.on,
      success: '#1C7D35',
      warning: '#935C00',
      danger: '#C93636',
      info: '#2F5FD0',
      protein: '#4E7A12',
      carbs: '#2F6FE0',
      fat: '#C07A1C',
      fiber: '#6B8E23',
      overlay: 'rgba(10,12,16,0.35)',
      tabBar: 'rgba(255,255,255,0.96)',
      chartGrid: 'rgba(15,18,24,0.08)',
    };
  }
  const a = ACCENTS[accent];
  const oled = mode === 'oled';
  return {
    mode,
    bg: oled ? '#000000' : '#0B0C0E',
    surface: oled ? '#0C0D0F' : '#16181C',
    surface2: oled ? '#16181B' : '#1F2227',
    surface3: oled ? '#202328' : '#2A2E35',
    border: 'rgba(255,255,255,0.06)',
    borderStrong: 'rgba(255,255,255,0.12)',
    text: '#F2F4F7',
    textMuted: '#A1A7B0',
    textFaint: '#8A909A',
    accent: a.base,
    accentDim: a.dim,
    onAccent: a.on,
    success: '#7BE08A',
    warning: '#F5C15C',
    danger: '#FF6B6B',
    info: '#7AA7FF',
    // Categorical macro colours validated for CVD separation + lightness band (dataviz validator).
    protein: '#82AC30',
    carbs: '#5B8EF0',
    fat: '#CC8A33',
    fiber: '#9DD67A',
    overlay: 'rgba(0,0,0,0.6)',
    tabBar: oled ? 'rgba(0,0,0,0.94)' : 'rgba(14,15,18,0.96)',
    chartGrid: 'rgba(255,255,255,0.07)',
  };
}

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 22, xxl: 28, pill: 999 } as const;

export const type = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '700' as const, letterSpacing: -0.5 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700' as const, letterSpacing: -0.4 },
  h1: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const, letterSpacing: -0.2 },
  h2: { fontSize: 18, lineHeight: 24, fontWeight: '600' as const },
  h3: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' as const },
  bodyStrong: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  small: { fontSize: 14, lineHeight: 19, fontWeight: '400' as const },
  smallStrong: { fontSize: 14, lineHeight: 19, fontWeight: '600' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
  overline: { fontSize: 11, lineHeight: 14, fontWeight: '600' as const, letterSpacing: 0.8, textTransform: 'uppercase' as const },
  metric: { fontSize: 28, lineHeight: 32, fontWeight: '700' as const, fontVariant: ['tabular-nums' as const] },
  metricLarge: { fontSize: 48, lineHeight: 54, fontWeight: '700' as const, fontVariant: ['tabular-nums' as const], letterSpacing: -1 },
} as const;
export type TypeVariant = keyof typeof type;

export type BadgeTone = 'accent' | 'muted' | 'danger' | 'warning' | 'success' | 'info';

/** Badge [background, text] per tone; every pair is ≥ 4.5:1 (tests/contrast.test.ts). */
export function badgeColors(c: Palette): Record<BadgeTone, readonly [string, string]> {
  const light = c.mode === 'light';
  return {
    accent: [c.accentDim, c.accent],
    muted: [c.surface3, c.textMuted],
    danger: [light ? '#FDEEEE' : '#3A1E1E', c.danger],
    warning: [light ? '#FBEFD8' : '#3A311B', c.warning],
    success: [light ? '#E4F6E8' : '#1D3522', c.success],
    info: [light ? '#E1EAFC' : '#1D2A44', c.info],
  };
}

/** Minimum touch target (pt). Workout controls use `large`. */
export const touch = { min: 44, large: 52 } as const;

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
