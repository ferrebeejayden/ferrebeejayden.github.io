/**
 * Tiny pure colour helpers (no React / React Native imports) so they can be shared by
 * UI components, chart code and unit tests.
 */

export type RGB = [r: number, g: number, b: number];

const HEX_RE = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_RE = /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/i;

/**
 * Parses `#rgb` / `#rrggbb` (also `#rgba` / `#rrggbbaa` and `rgb()` / `rgba()`; alpha is
 * ignored). Returns `null` for anything else.
 */
export function parseColor(input: string): RGB | null {
  const str = input.trim();
  const hex = HEX_RE.exec(str);
  if (hex) {
    let h = hex[1];
    if (h.length <= 4) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h.slice(0, 6), 16);
    return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  }
  const rgb = RGB_RE.exec(str);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

/** Strict variant of `parseColor` for hex input: throws on anything that is not `#rgb` / `#rrggbb`. */
export function parseHex(hex: string): RGB {
  const s = hex.trim();
  if (!/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s)) throw new Error(`Invalid hex colour: ${hex}`);
  return parseColor(s) as RGB;
}

/** Formats an RGB triple as lowercase `#rrggbb` (channels are rounded and clamped). */
export function toHex([r, g, b]: RGB): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/**
 * Linear interpolation between two colours in sRGB space, `t` clamped to 0..1
 * (0 → `colorA`, 1 → `colorB`). Accepts `#rgb` / `#rrggbb` (see `parseColor`) and returns
 * `#rrggbb`. If either colour cannot be parsed the nearer endpoint is returned unchanged
 * rather than throwing, so a bad theme value never crashes a render.
 */
export function mixColor(colorA: string, colorB: string, t: number): string {
  const k = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
  const a = parseColor(colorA);
  const b = parseColor(colorB);
  if (!a || !b) return k < 0.5 ? colorA : colorB;
  return toHex([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]);
}

/** Colour + alpha (0..1) → `rgba(r,g,b,a)` string. Unparseable input is returned as is. */
export function withAlpha(color: string, alpha: number): string {
  const rgb = parseColor(color);
  if (!rgb) return color;
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.round(a * 1000) / 1000})`;
}

/** WCAG 2.x relative luminance of a colour (0 = black, 1 = white). Unparseable input counts as black. */
export function luminance(color: string): number {
  const rgb = parseColor(color) ?? [0, 0, 0];
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio between two colours (1 … 21). */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/**
 * `fg` adjusted until it reaches `min` contrast against `bg`: mixed towards black on light
 * backgrounds and towards white on dark ones, in small steps, so it keeps as much of its hue as
 * possible. Used for coloured icons on a tint of their own colour (3:1 is the WCAG minimum for
 * meaningful graphics; text needs 4.5:1).
 */
export function readableOn(fg: string, bg: string, min = 3): string {
  if (contrastRatio(fg, bg) >= min) return fg;
  const toward = luminance(bg) > 0.18 ? '#000000' : '#ffffff';
  for (let t = 0.05; t < 1; t += 0.05) {
    const c = mixColor(fg, toward, t);
    if (contrastRatio(c, bg) >= min) return c;
  }
  return toward;
}

/** Whether a string is a 3- or 6-digit hex colour (`#` optional). */
export function isHexColor(s: string): boolean {
  return /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s.trim());
}

/** Normalises a 3- or 6-digit hex colour to lowercase `#rrggbb` (null if invalid). */
export function normalizeHex(s: string): string | null {
  return isHexColor(s) ? toHex(parseHex(s.trim().startsWith('#') ? s.trim() : `#${s.trim()}`)) : null;
}
