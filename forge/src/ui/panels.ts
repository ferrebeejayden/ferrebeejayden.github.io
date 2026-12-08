/**
 * Panel style, glow and display type (Appearance → Style). Pure (no React Native imports) so the
 * rules are unit tested (tests/systemLook.test.ts) and shared by Card, Group, Home widgets,
 * sheets, the tab bar and the progression components.
 *
 * - **Solid** panels are the 1.3 cards: `surface` fill, hairline border. Nothing here changes
 *   them, so existing looks draw exactly as before.
 * - **Glass** panels are layered and translucent: a semi-opaque fill over a faint backdrop
 *   gradient, a hairline edge tinted with the accent, a soft highlight on the top half and a
 *   luminous line along the top edge. No backdrop blur (it is slow on long lists in mobile
 *   Safari); readability comes from the fill, which is checked for AA on its real composite.
 * - **Glow** adds a soft accent halo to progress fills, primary buttons, emblems and emphasised
 *   panels (`subtle`), and to every card as well (`strong`). It is never needed to read anything.
 */
import { mixColor, parseColor, toHex, withAlpha } from './color';
import type { Palette, TypeVariant, UiMetrics } from './tokens';

type PanelPalette = Pick<Palette, 'mode' | 'bg' | 'surface' | 'surface2' | 'accent' | 'border' | 'borderStrong'>;
type PanelUi = Pick<UiMetrics, 'panels' | 'borderWidth' | 'borderTone'>;

/** Opacity of a glass panel's fill. */
export const GLASS_ALPHA = { dark: 0.7, light: 0.72 } as const;
/** Strength of the highlight over the top half of a glass panel (white, at most this alpha). */
export const GLASS_HIGHLIGHT = { dark: 0.035, light: 0.6 } as const;

const isLight = (c: Pick<Palette, 'mode'>) => c.mode === 'light';

/** The translucent fill of a glass panel (an rgba colour). */
export function glassFill(c: Pick<Palette, 'mode' | 'surface' | 'accent'>): string {
  if (isLight(c)) return withAlpha('#FFFFFF', GLASS_ALPHA.light);
  // A touch of the accent keeps the panels in the look's hue (navy on System, neutral on Graphite).
  return withAlpha(mixColor(c.surface, c.accent, 0.04), GLASS_ALPHA.dark);
}

/** `color` (any rgba) composited over the opaque colour `under`. */
export function composite(color: string, under: string): string {
  const m = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i.exec(color.trim());
  if (!m) {
    const rgb = parseColor(color);
    return rgb ? toHex(rgb) : under;
  }
  return mixColor(under, toHex([Number(m[1]), Number(m[2]), Number(m[3])]), Number(m[4]));
}

/**
 * Colours a glass panel can actually show text on: its fill composited over the screen
 * background and over the top of the backdrop gradient, then with the highlight on top.
 * tests/systemLook.test.ts checks every text tone on each of these.
 */
export function glassComposites(c: PanelPalette): string[] {
  const fill = glassFill(c);
  const unders = [c.bg, ...(screenBackdrop(c, { panels: 'glass' }) ?? [])];
  const hl = isLight(c) ? GLASS_HIGHLIGHT.light : GLASS_HIGHLIGHT.dark;
  const out: string[] = [];
  for (const u of unders) {
    const base = composite(fill, u);
    out.push(base, mixColor(base, '#FFFFFF', hl));
  }
  return out;
}

/** The hairline colour of glass panels: the accent lifted toward white (dark) or as is (light). */
export function edgeColor(c: Pick<Palette, 'mode' | 'accent'>): string {
  return isLight(c) ? c.accent : mixColor(c.accent, '#FFFFFF', 0.3);
}

/**
 * Background, border and decoration for a top-level panel. `solid` returns the 1.3 card
 * exactly (surface fill, the user's border); `glass` the layered translucent panel.
 */
export interface PanelSkin {
  backgroundColor: string;
  borderWidth: number;
  borderColor: string;
  /** Draw the highlight and the luminous top edge (`PanelSheen`). */
  sheen: boolean;
}

export function panelSkin(c: PanelPalette, ui: PanelUi): PanelSkin {
  if (ui.panels !== 'glass') return { backgroundColor: c.surface, borderWidth: ui.borderWidth, borderColor: c[ui.borderTone], sheen: false };
  const strong = ui.borderTone === 'borderStrong';
  const edge = edgeColor(c);
  return {
    backgroundColor: glassFill(c),
    borderWidth: ui.borderWidth,
    borderColor: withAlpha(edge, isLight(c) ? (strong ? 0.34 : 0.2) : strong ? 0.32 : 0.17),
    sheen: true,
  };
}

/**
 * The emphasised panel (HeroCard, SystemPanel with a tone): a faint tint of `tint` over the
 * panel. Solid is the 1.3 hero card exactly; glass is translucent with a brighter edge.
 */
export function heroSkin(c: PanelPalette, ui: Pick<UiMetrics, 'panels'>, tint: string): PanelSkin {
  const light = isLight(c);
  if (ui.panels !== 'glass') return { backgroundColor: mixColor(c.surface, tint, light ? 0.05 : 0.07), borderWidth: 1, borderColor: mixColor(c.border, tint, 0.35), sheen: false };
  return {
    backgroundColor: light ? withAlpha(mixColor('#FFFFFF', tint, 0.05), GLASS_ALPHA.light + 0.06) : withAlpha(mixColor(c.surface, tint, 0.04), GLASS_ALPHA.dark + 0.04),
    borderWidth: 1,
    borderColor: withAlpha(light ? tint : mixColor(tint, '#FFFFFF', 0.3), light ? 0.32 : 0.3),
    sheen: true,
  };
}

/** Colours of the decoration drawn inside a glass panel. */
export function sheenColors(c: Pick<Palette, 'mode' | 'accent'>): { highlight: [string, string]; edge: [string, string, string] } {
  const light = isLight(c);
  const e = edgeColor(c);
  return {
    highlight: [withAlpha('#FFFFFF', light ? GLASS_HIGHLIGHT.light : GLASS_HIGHLIGHT.dark), withAlpha('#FFFFFF', 0)],
    edge: [withAlpha(e, 0), withAlpha(e, light ? 0.5 : 0.75), withAlpha(e, 0)],
  };
}

/**
 * The faint gradient behind screens with glass panels, top to bottom (null for solid panels):
 * the background tinted with the accent fading to the plain background, so the translucent
 * panels read as layered. Static, one element per screen.
 */
export function screenBackdrop(c: Pick<Palette, 'mode' | 'bg' | 'accent'>, ui: Pick<UiMetrics, 'panels'>): [string, string] | null {
  if (ui.panels !== 'glass') return null;
  return [mixColor(c.bg, c.accent, isLight(c) ? 0.05 : 0.08), c.bg];
}

export type GlowKind = 'card' | 'panel' | 'button' | 'fill' | 'emblem' | 'tab';

/**
 * A soft accent halo as a CSS box-shadow (React Native 0.76+ and the web both take the
 * string), or undefined for none. `subtle` lights progress fills, primary buttons, emblems,
 * the selected tab and emphasised panels; `strong` is brighter and adds a halo to every card.
 * Light looks get half the strength (a coloured glow on white reads as a smudge).
 */
export function glow(color: string, level: UiMetrics['glow'], kind: GlowKind, mode: Palette['mode'] = 'dark'): string | undefined {
  if (level === 'off') return undefined;
  const strong = level === 'strong';
  if (kind === 'card' && !strong) return undefined;
  const k = mode === 'light' ? 0.5 : 1;
  const a = (x: number) => withAlpha(color, Math.min(1, x * k));
  switch (kind) {
    case 'card':
      return `0 0 0 1px ${a(0.04)}, 0 12px 30px -20px ${a(0.5)}`;
    case 'panel':
      return strong ? `0 0 0 1px ${a(0.1)}, 0 14px 36px -16px ${a(0.6)}` : `0 0 0 1px ${a(0.05)}, 0 10px 28px -18px ${a(0.45)}`;
    case 'button':
      return strong ? `0 0 0 1px ${a(0.3)}, 0 8px 24px -8px ${a(0.75)}` : `0 6px 18px -10px ${a(0.65)}`;
    case 'fill':
      return strong ? `0 0 12px ${a(0.75)}` : `0 0 7px ${a(0.5)}`;
    case 'emblem':
      return strong ? `0 0 22px ${a(0.5)}` : `0 0 14px ${a(0.32)}`;
    case 'tab':
      return strong ? `0 0 14px ${a(0.5)}` : `0 0 10px ${a(0.3)}`;
  }
}

// ───────────────────────── Display type ─────────────────────────

/** Font names the display face is loaded under (src/ui/fonts.ts). */
export const DISPLAY_FACES = { semibold: 'ForgeDisplay-SemiBold', bold: 'ForgeDisplay-Bold' } as const;

/** Type variants drawn in the display face: headings, levels and metrics. Body text never is. */
export const DISPLAY_VARIANTS: readonly TypeVariant[] = ['display', 'title', 'h1', 'h2', 'overline', 'metric', 'metricLarge'];

/** Default weights of the display variants (the type scale's; overlines use the semibold cut, cleaner at 11 pt). */
const DISPLAY_WEIGHT: Partial<Record<TypeVariant, number>> = { display: 800, title: 800, h1: 700, h2: 700, overline: 600, metric: 700, metricLarge: 800 };
/**
 * Tracking for the display face. The system scale's negative tracking suits SF Pro; the
 * squarer display face needs it opened up a little, and wider on uppercase overlines.
 */
const DISPLAY_TRACKING: Partial<Record<TypeVariant, number>> = { display: -0.3, title: -0.2, h1: 0, h2: 0.1, overline: 1.2, metric: 0, metricLarge: -0.4 };

/**
 * Style overrides for a variant in the display face, or null when the variant stays in the
 * system font. Each weight is its own font file, so the weight is chosen by family and
 * `fontWeight` is reset (a weight on top would be synthesised into a smeared faux bold).
 */
export function displayFace(variant: TypeVariant, weight?: string | number | null): { fontFamily: string; fontWeight: 'normal'; letterSpacing: number } | null {
  if (!DISPLAY_VARIANTS.includes(variant)) return null;
  const w = Number(weight ?? DISPLAY_WEIGHT[variant] ?? 700);
  return { fontFamily: w >= 700 ? DISPLAY_FACES.bold : DISPLAY_FACES.semibold, fontWeight: 'normal', letterSpacing: DISPLAY_TRACKING[variant] ?? 0 };
}
