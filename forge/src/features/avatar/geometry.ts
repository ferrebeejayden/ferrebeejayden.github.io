/**
 * Path helpers for the avatar figure (pure, no React). Everything is plain SVG path data in
 * the figure's coordinate space; numbers are rounded to one decimal so strings stay short.
 */
export type Pt = readonly [number, number];

const r1 = (n: number) => {
  const v = Math.round(n * 10) / 10;
  return Object.is(v, -0) ? '0' : String(v);
};
const p = (pt: Pt) => `${r1(pt[0])} ${r1(pt[1])}`;

/** Small path builder: absolute commands only, plus smooth curves through points. */
export class Path {
  private parts: string[] = [];
  private cur: Pt = [0, 0];
  private start: Pt = [0, 0];

  M(pt: Pt) {
    this.parts.push(`M${p(pt)}`);
    this.cur = pt;
    this.start = pt;
    return this;
  }
  L(pt: Pt) {
    this.parts.push(`L${p(pt)}`);
    this.cur = pt;
    return this;
  }
  Q(c: Pt, pt: Pt) {
    this.parts.push(`Q${p(c)} ${p(pt)}`);
    this.cur = pt;
    return this;
  }
  C(c1: Pt, c2: Pt, pt: Pt) {
    this.parts.push(`C${p(c1)} ${p(c2)} ${p(pt)}`);
    this.cur = pt;
    return this;
  }
  A(rx: number, ry: number, large: 0 | 1, sweep: 0 | 1, pt: Pt) {
    this.parts.push(`A${r1(rx)} ${r1(ry)} 0 ${large} ${sweep} ${p(pt)}`);
    this.cur = pt;
    return this;
  }
  /** A smooth (Catmull-Rom) curve from the current point through `pts`. */
  through(pts: readonly Pt[], tension = 1) {
    const all = [this.cur, ...pts];
    for (let i = 0; i < all.length - 1; i++) {
      const p0 = all[i - 1] ?? all[i];
      const p1 = all[i];
      const p2 = all[i + 1];
      const p3 = all[i + 2] ?? p2;
      const k = tension / 6;
      this.C([p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k], [p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k], p2);
    }
    return this;
  }
  Z() {
    this.parts.push('Z');
    this.cur = this.start;
    return this;
  }
  /** Appends another path's commands (a separate sub-path). */
  add(d: string) {
    if (d) this.parts.push(d);
    return this;
  }
  toString() {
    return this.parts.join('');
  }
}

/** Closed smooth shape through every point (Catmull-Rom, wraps around). */
export function smoothClosed(pts: readonly Pt[], tension = 1): string {
  const n = pts.length;
  if (n < 3) return '';
  const out = new Path().M(pts[0]);
  const k = tension / 6;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    out.C([p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k], [p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k], p2);
  }
  return out.Z().toString();
}

/** Open smooth curve through the points (for strokes such as a mouth line or a brow). */
export function smoothOpen(pts: readonly Pt[], tension = 1): string {
  if (pts.length < 2) return '';
  return new Path().M(pts[0]).through(pts.slice(1), tension).toString();
}

export function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  return new Path()
    .M([cx - rx, cy])
    .A(rx, ry, 1, 0, [cx + rx, cy])
    .A(rx, ry, 1, 0, [cx - rx, cy])
    .Z()
    .toString();
}

export const circle = (cx: number, cy: number, r: number) => ellipse(cx, cy, r, r);

export function poly(pts: readonly Pt[], closed = true): string {
  if (!pts.length) return '';
  const out = new Path().M(pts[0]);
  for (const pt of pts.slice(1)) out.L(pt);
  return (closed ? out.Z() : out).toString();
}

export function rrect(x: number, y: number, w: number, h: number, rad: number): string {
  const r = Math.max(0, Math.min(rad, w / 2, h / 2));
  return new Path()
    .M([x + r, y])
    .L([x + w - r, y])
    .A(r, r, 0, 1, [x + w, y + r])
    .L([x + w, y + h - r])
    .A(r, r, 0, 1, [x + w - r, y + h])
    .L([x + r, y + h])
    .A(r, r, 0, 1, [x, y + h - r])
    .L([x, y + r])
    .A(r, r, 0, 1, [x + r, y])
    .Z()
    .toString();
}

/** Unit direction and left-hand normal of a → b. */
export function frame(a: Pt, b: Pt): { u: Pt; n: Pt; len: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const u: Pt = [dx / len, dy / len];
  return { u, n: [-u[1], u[0]], len };
}

export const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k];

/**
 * A limb segment: a tapered capsule from `a` (radius ra) to `b` (radius rb) with round ends,
 * so consecutive segments join smoothly at the joints.
 */
export function capsule(a: Pt, b: Pt, ra: number, rb: number): string {
  const { u, n } = frame(a, b);
  const a1 = add(a, n, ra);
  const a2 = add(a, n, -ra);
  const b1 = add(b, n, rb);
  const b2 = add(b, n, -rb);
  return new Path()
    .M(a1)
    .L(b1)
    .C(add(b1, u, rb * 1.33), add(b2, u, rb * 1.33), b2)
    .L(a2)
    .C(add(a2, u, -ra * 1.33), add(a1, u, -ra * 1.33), a1)
    .Z()
    .toString();
}

/**
 * The darker side of a capsule (cel shading): a thinner capsule touching the outline on the
 * side away from the light (light comes from the upper left).
 */
export function capsuleShade(a: Pt, b: Pt, ra: number, rb: number, amount = 0.38): string {
  const { n } = frame(a, b);
  // The normal pointing down/right is the shadow side.
  const s = n[0] + n[1] >= 0 ? 1 : -1;
  const sa = ra * amount;
  const sb = rb * amount;
  return capsule(add(a, n, s * (ra - sa)), add(b, n, s * (rb - sb)), sa, sb);
}

/** Moves and scales points about an origin (used for shading inner copies of a shape). */
export function shrink(pts: readonly Pt[], origin: Pt, k: number, dx = 0, dy = 0): Pt[] {
  return pts.map((q) => [origin[0] + (q[0] - origin[0]) * k + dx, origin[1] + (q[1] - origin[1]) * k + dy] as Pt);
}

export const mirrorX = (pts: readonly Pt[], cx: number): Pt[] => pts.map((q) => [2 * cx - q[0], q[1]] as Pt);

/** Left half of a symmetric shape (top → bottom) → the whole outline, right half reversed. */
export function symmetric(left: readonly Pt[], cx: number): Pt[] {
  const right = mirrorX(left, cx).reverse();
  // Skip duplicated points on the centre line.
  const onAxis = (q: Pt) => Math.abs(q[0] - cx) < 0.01;
  return [...left, ...right.filter((q, i) => !(onAxis(q) && (i === 0 || i === right.length - 1)))];
}

/** Whether a path string only contains finite numbers (used by tests and dev checks). */
export function pathIsValid(d: string): boolean {
  if (!d || !/^M/.test(d)) return false;
  if (/NaN|Infinity|undefined/.test(d)) return false;
  return /^[MLQCAZ0-9 .\-]+$/.test(d);
}
