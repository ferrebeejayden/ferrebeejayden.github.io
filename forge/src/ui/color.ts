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
