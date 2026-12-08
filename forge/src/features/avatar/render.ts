/**
 * Draws the custom avatar as a flat list of SVG shapes (pure, no React), so the same drawing
 * serves the full-body view, the round head-and-shoulders avatar, the builder thumbnails and
 * the tests. All art is original, built from a handful of curves per part.
 *
 * Look: a friendly illustrated character (big head, warm colours), shaded with two or three
 * tones per part ("cel" shading: a darker rim on the side away from a light at the upper left,
 * a soft highlight, cast shadows under the hair and chin). No outlines, gradients or images.
 *
 * Cost: a drawing is built once per (figure, variant) and cached (LRU), and neighbouring
 * shapes with the same paint are merged into one path. A full body is roughly 60–90 paths;
 * the head-and-shoulders crop skips the legs, shoes and hands and is roughly 30–45.
 */
import type { AvatarFigure } from '@/core/avatar/figure';
import { mixColor } from '@/ui/color';

import {
  BACKGROUNDS,
  BOTTOMS,
  BUILDS,
  CLOTHING_COLORS,
  EYE_COLORS,
  HAIR_COLORS,
  HAIR_STYLES,
  normalizeFigure,
  optionOr,
  SKIN_TONES,
  TOPS,
  type AccessoryId,
  type BottomId,
  type BottomOption,
  type BrowsId,
  type BuildOption,
  type EyesId,
  type FaceShapeId,
  type FacialHairId,
  type HairId,
  type HairOption,
  type MouthId,
  type PoseId,
  type ShoesId,
  type Sleeve,
  type TopId,
  type TopOption,
} from './catalog';
import { add, capsule, capsuleShade, circle, ellipse, frame, lerp, Path, poly, rrect, shrink, smoothClosed, smoothOpen, symmetric, type Pt } from './geometry';

export interface Shape {
  d: string;
  fill?: string;
  stroke?: string;
  /** Stroke width. */
  sw?: number;
  opacity?: number;
  rule?: 'evenodd';
}

export type FigureVariant = 'full' | 'bust';

export interface FigureDrawing {
  /** [x, y, width, height] in figure units. */
  viewBox: readonly [number, number, number, number];
  shapes: Shape[];
  /** The backdrop colour (null = none: let the container's colour show). */
  backdrop: string | null;
}

export const VIEW_W = 200;
export const VIEW_H = 380;
const CX = 100;
const GROUND = 366;

// ───────────── Colour tones ─────────────

interface Tones {
  base: string;
  shade: string;
  deep: string;
  light: string;
}

const skinTones = (hex: string): Tones => ({ base: hex, shade: mixColor(hex, '#6a2a18', 0.2), deep: mixColor(hex, '#3c140a', 0.36), light: mixColor(hex, '#fff6ee', 0.3) });
const clothTones = (hex: string): Tones => ({ base: hex, shade: mixColor(hex, '#121624', 0.2), deep: mixColor(hex, '#121624', 0.38), light: mixColor(hex, '#ffffff', 0.24) });
const hairTones = (hex: string): Tones => ({ base: hex, shade: mixColor(hex, '#120805', 0.32), deep: mixColor(hex, '#120805', 0.52), light: mixColor(hex, '#ffffff', 0.26) });

// ───────────── Rig: where everything sits ─────────────

interface Rig {
  cx: number;
  ground: number;
  ankle: number;
  hip: number;
  shoulder: number;
  chin: number;
  /** Centre of the head. */
  head: number;
  waist: number;
  b: BuildOption;
  upper: number;
  fore: number;
}

function rigFor(f: AvatarFigure): Rig {
  const b = optionOr(BUILDS, f.build, 'average');
  const H = f.height;
  const legLen = 98 + (H - 0.5) * 32;
  const torsoLen = 82 + (H - 0.5) * 12;
  const ankle = GROUND - 11;
  const hip = ankle - legLen;
  const shoulder = hip - torsoLen;
  const chin = shoulder - 12;
  return { cx: CX, ground: GROUND, ankle, hip, shoulder, chin, head: chin - 41, waist: shoulder + torsoLen * 0.6, b, upper: 38 + (H - 0.5) * 6, fore: 34 + (H - 0.5) * 5 };
}

// ───────────── Drawing context ─────────────

interface Ctx {
  f: AvatarFigure;
  r: Rig;
  out: Shape[];
  skin: Tones;
  hair: Tones;
  top: Tones;
  bottom: Tones;
  shoes: Tones;
  accent: Tones;
  cover: Tones;
  bust: boolean;
  acc: Set<AccessoryId>;
}

function fill(c: Ctx, d: string, color: string, opacity?: number, rule?: 'evenodd') {
  if (!d) return;
  c.out.push(opacity == null || opacity >= 1 ? (rule ? { d, fill: color, rule } : { d, fill: color }) : rule ? { d, fill: color, opacity, rule } : { d, fill: color, opacity });
}
function line(c: Ctx, d: string, color: string, sw: number, opacity?: number) {
  if (!d) return;
  c.out.push(opacity == null || opacity >= 1 ? { d, stroke: color, sw } : { d, stroke: color, sw, opacity });
}

/** Head-local point (offset from the head centre) → figure point. */
const H = (c: Ctx) => (q: Pt): Pt => [c.r.cx + q[0], c.r.head + q[1]];
const hpts = (c: Ctx, pts: readonly Pt[]) => pts.map(H(c));

// ───────────── Face ─────────────

/** Left half of each face outline, top centre → chin centre (head-local). */
const FACES: Record<FaceShapeId, Pt[]> = {
  oval: [
    [0, -41],
    [-22, -37.5],
    [-32, -22],
    [-34, -3],
    [-31.5, 15],
    [-25, 29],
    [-14, 38.5],
    [0, 42],
  ],
  // Wider and shorter, full cheeks.
  round: [
    [0, -41],
    [-25, -36.5],
    [-36, -20],
    [-38, -1],
    [-36, 16],
    [-29.5, 29],
    [-17, 37],
    [0, 39.5],
  ],
  // A broad, flat jaw with corners.
  square: [
    [0, -41],
    [-26, -38],
    [-34.5, -24],
    [-35.5, -4],
    [-35.5, 14],
    [-34.5, 26.5],
    [-29.5, 34.5],
    [-16, 39],
    [0, 40],
  ],
  // A wide brow narrowing to a small chin.
  heart: [
    [0, -41],
    [-27, -36],
    [-36.5, -19],
    [-35.5, 0],
    [-28.5, 17],
    [-17.5, 30.5],
    [-7, 39.5],
    [0, 42.5],
  ],
  // Narrow and tall.
  long: [
    [0, -43],
    [-20, -39.5],
    [-29, -24],
    [-30, -3],
    [-28.5, 18],
    [-22.5, 34],
    [-12, 43.5],
    [0, 46.5],
  ],
  // Narrow brow, wide cheekbones, pointed chin.
  diamond: [
    [0, -41],
    [-15.5, -38],
    [-26.5, -23],
    [-36, -3],
    [-31, 15],
    [-20, 30.5],
    [-8, 40.5],
    [0, 43],
  ],
};

const faceOutline = (shape: FaceShapeId): Pt[] => symmetric(FACES[shape] ?? FACES.oval, 0);
const chinY = (shape: FaceShapeId) => (FACES[shape] ?? FACES.oval).at(-1)![1];

const EYE_X = 13;
const EYE_Y = 3;

function drawEars(c: Ctx) {
  const hair = optionOr(HAIR_STYLES, c.f.hair, 'crew') as HairOption;
  if (hair.covering && hair.id === 'hijab') return;
  for (const s of [-1, 1]) {
    const ex = s * 33;
    fill(c, ellipse(c.r.cx + ex, c.r.head + 6, 6.6, 9.4), s < 0 ? c.skin.base : c.skin.shade);
    fill(c, ellipse(c.r.cx + ex + s * 0.6, c.r.head + 7, 3.2, 5.6), c.skin.deep, 0.55);
  }
}

function drawFace(c: Ctx) {
  const shape = c.f.faceShape as FaceShapeId;
  const pts = faceOutline(shape);
  fill(c, smoothClosed(hpts(c, pts)), c.skin.shade);
  fill(c, smoothClosed(hpts(c, shrink(pts, [0, -6], 0.935, -1.8, -1.6))), c.skin.base);
  // Soft light on the forehead and the left cheek.
  fill(c, ellipse(c.r.cx - 13, c.r.head - 15, 11, 7), c.skin.light, 0.22);
  // Cheeks.
  const blush = mixColor(c.skin.base, '#ff5a5a', 0.55);
  fill(c, new Path().add(ellipse(c.r.cx - 20, c.r.head + 16, 6.4, 3.8)).add(ellipse(c.r.cx + 20, c.r.head + 16, 6.4, 3.8)).toString(), blush, 0.32);
  // Nose: a soft shadow and a nostril line.
  const ny = c.r.head + 14;
  fill(c, new Path().M([c.r.cx + 1.5, ny - 9]).Q([c.r.cx + 6.5, ny - 1], [c.r.cx + 3.5, ny + 2.5]).Q([c.r.cx + 1, ny + 3.2], [c.r.cx - 1.5, ny + 2.2]).Q([c.r.cx + 3.2, ny - 1], [c.r.cx + 1.5, ny - 9]).Z().toString(), c.skin.shade, 0.9);
  line(c, smoothOpen(hpts(c, [[-4.6, 15.6], [-2, 17.4], [2, 17.4], [4.6, 15.6]])), c.skin.deep, 1.5, 0.7);
}

function drawEyes(c: Ctx) {
  const style = c.f.eyes as EyesId;
  const iris = optionOr(EYE_COLORS, c.f.eyeColor, 'brown').hex;
  const lid = '#2a1a14';
  const y = c.r.head + EYE_Y;
  if (style === 'happy') {
    for (const s of [-1, 1]) line(c, smoothOpen([[c.r.cx + s * EYE_X - 6.5, y + 1.5], [c.r.cx + s * EYE_X, y - 4.5], [c.r.cx + s * EYE_X + 6.5, y + 1.5]]), lid, 2.6);
    return;
  }
  const dims: Record<Exclude<EyesId, 'happy'>, { rx: number; ry: number; ir: number; tilt: number }> = {
    round: { rx: 6.6, ry: 6.2, ir: 4.3, tilt: 0 },
    almond: { rx: 7.4, ry: 5, ir: 4.1, tilt: 1.4 },
    wide: { rx: 7.6, ry: 7.4, ir: 4.9, tilt: 0 },
    monolid: { rx: 7.2, ry: 4, ir: 3.7, tilt: 0.8 },
    hooded: { rx: 7, ry: 5.4, ir: 4.2, tilt: 0 },
    relaxed: { rx: 7, ry: 5.6, ir: 4.2, tilt: 0 },
    lashes: { rx: 7, ry: 6, ir: 4.3, tilt: 0.8 },
  };
  const e = dims[style] ?? dims.round;
  const sclera = new Path();
  const irises = new Path();
  const pupils = new Path();
  const shines = new Path();
  const lids = new Path();
  const covers = new Path();
  for (const s of [-1, 1]) {
    const ex = c.r.cx + s * EYE_X;
    // Almond-ish eye: pointed outer corner, tilted up when `tilt` > 0.
    const outer: Pt = [ex + s * e.rx, y - e.tilt];
    const inner: Pt = [ex - s * e.rx, y + 0.4];
    const topC: Pt = [ex, y - e.ry];
    const botC: Pt = [ex, y + e.ry * 0.92];
    sclera.M(inner).Q([inner[0] + s * 1.5, topC[1]], topC).Q([outer[0] - s * 1.2, topC[1] + 0.6], outer).Q([outer[0] - s * 1.5, botC[1]], botC).Q([inner[0] + s * 1.2, botC[1]], inner).Z();
    const ix = ex + s * 0.3;
    const iy = y + 0.4;
    irises.add(circle(ix, iy, e.ir));
    pupils.add(circle(ix, iy, e.ir * 0.5));
    shines.add(circle(ix - 1.4, iy - 1.6, e.ir * 0.3));
    // Upper lid: a thick line along the top of the eye.
    const lidPts: Pt[] = [
      [inner[0] - s * 0.6, inner[1] - 0.2],
      [ex - s * e.rx * 0.35, topC[1] - 0.2],
      [ex + s * e.rx * 0.45, topC[1] + 0.2],
      [outer[0] + s * 0.8, outer[1] - 0.4],
    ];
    lids.add(smoothOpen(lidPts));
    if (style === 'relaxed' || style === 'hooded') {
      // Skin over the top of the eye.
      const drop = style === 'relaxed' ? e.ry * 0.95 : e.ry * 0.55;
      covers.M([inner[0] - s * 1, inner[1] - 1]).Q([ex, y - e.ry - 4], [outer[0] + s * 1, outer[1] - 1]).L([outer[0] + s * 0.5, outer[1] + 0.2]).Q([ex, y - e.ry + drop * 1.6], [inner[0] - s * 0.5, inner[1] + 0.4]).Z();
    }
    if (style === 'lashes') {
      lids.M([outer[0] + s * 0.2, outer[1] - 0.8]).L([outer[0] + s * 2.6, outer[1] - 2.8]);
      lids.M([outer[0] - s * 2.2, outer[1] - 2.4]).L([outer[0] - s * 1, outer[1] - 4.6]);
    }
  }
  fill(c, sclera.toString(), '#FFFFFF');
  fill(c, irises.toString(), iris);
  fill(c, pupils.toString(), '#120c0a');
  fill(c, shines.toString(), '#FFFFFF', 0.9);
  if (covers.toString()) fill(c, covers.toString(), c.skin.shade);
  line(c, lids.toString(), lid, style === 'monolid' ? 2.6 : 2.1);
  // A soft crease under the eyes for depth.
  if (style !== 'monolid') {
    const under = new Path();
    for (const s of [-1, 1]) {
      const ex = c.r.cx + s * EYE_X;
      under.add(smoothOpen([[ex - s * 4, y + e.ry + 2.2], [ex + s * 1, y + e.ry + 3], [ex + s * 5, y + e.ry + 2]]));
    }
    line(c, under.toString(), c.skin.shade, 1.2, 0.7);
  }
}

function browColor(c: Ctx): string {
  const hair = optionOr(HAIR_STYLES, c.f.hair, 'crew') as HairOption;
  const base = hair.covering ? '#3a281e' : optionOr(HAIR_COLORS, c.f.hairColor, 'dark_brown').hex;
  return mixColor(base, '#20140e', 0.35);
}

function drawBrows(c: Ctx) {
  const style = c.f.brows as BrowsId;
  const y = c.r.head + EYE_Y - 10.5;
  const color = browColor(c);
  const out = new Path();
  for (const s of [-1, 1]) {
    const x0 = c.r.cx + s * 5.5;
    const x1 = c.r.cx + s * 20.5;
    // [inner thickness, outer thickness, arch height, inner drop]
    const spec: Record<BrowsId, [number, number, number, number]> = {
      natural: [3, 1.8, 2.6, 0],
      straight: [3, 2.2, 0.4, 0],
      arched: [2.6, 1.4, 4.6, 0],
      thick: [4.6, 3, 2.2, 0],
      thin: [1.7, 1, 2.2, 0],
      focused: [3.2, 2, 1.2, 3.2],
    };
    const [t0, t1, arch, drop] = spec[style] ?? spec.natural;
    const xm = c.r.cx + s * 14;
    out
      .M([x0, y + drop])
      .Q([xm, y - arch - t0 * 0.5], [x1, y + 1.2 - (style === 'focused' ? 1.5 : 0)])
      .L([x1 - s * 0.6, y + 1.2 + t1 - (style === 'focused' ? 1.5 : 0)])
      .Q([xm, y - arch + t0 * 0.7], [x0 + s * 0.4, y + drop + t0])
      .Z();
  }
  fill(c, out.toString(), color);
}

function drawMouth(c: Ctx) {
  const style = c.f.mouth as MouthId;
  const mx = c.r.cx;
  const my = c.r.head + 26;
  const lip = mixColor(c.skin.base, '#7a2424', 0.5);
  const inside = '#5a1d1d';
  switch (style) {
    case 'smile':
      line(c, smoothOpen([[mx - 9, my - 2], [mx - 4, my + 2.4], [mx + 4, my + 2.4], [mx + 9, my - 2]]), lip, 2.6);
      fill(c, ellipse(mx, my + 6.5, 3.6, 1.4), c.skin.shade, 0.6);
      return;
    case 'grin':
    case 'laugh': {
      const w = style === 'laugh' ? 11 : 10;
      const h = style === 'laugh' ? 11 : 7.5;
      const shape = new Path()
        .M([mx - w, my - 2.5])
        .Q([mx, my - 0.5], [mx + w, my - 2.5])
        .Q([mx + w * 0.8, my + h], [mx, my + h])
        .Q([mx - w * 0.8, my + h], [mx - w, my - 2.5])
        .Z()
        .toString();
      fill(c, shape, inside);
      fill(c, new Path().M([mx - w + 1.6, my - 1.8]).Q([mx, my - 0.2], [mx + w - 1.6, my - 1.8]).L([mx + w - 2.6, my + 1.8]).Q([mx, my + 3], [mx - w + 2.6, my + 1.8]).Z().toString(), '#FFFFFF');
      if (style === 'laugh') fill(c, ellipse(mx, my + h - 3, 5.5, 3), '#e06a6a');
      return;
    }
    case 'smirk':
      line(c, smoothOpen([[mx - 8, my + 0.5], [mx - 2, my + 1.6], [mx + 5, my + 0.4], [mx + 9.5, my - 3]]), lip, 2.6);
      return;
    case 'calm':
      line(c, smoothOpen([[mx - 7, my + 0.5], [mx, my + 1.3], [mx + 7, my + 0.5]]), lip, 2.6);
      fill(c, ellipse(mx, my + 5.5, 3.4, 1.3), c.skin.shade, 0.6);
      return;
    case 'focused':
      line(c, smoothOpen([[mx - 8, my + 1.5], [mx, my + 0.2], [mx + 8, my + 1.5]]), lip, 2.8);
      return;
    case 'surprised':
      fill(c, ellipse(mx, my + 2, 4.4, 5.4), inside);
      fill(c, ellipse(mx, my + 4.4, 2.6, 1.8), '#e06a6a');
      return;
  }
}

function drawFacialHair(c: Ctx) {
  const style = c.f.facialHair as FacialHairId;
  if (style === 'none') return;
  const shape = c.f.faceShape as FaceShapeId;
  const color = mixColor(optionOr(HAIR_COLORS, c.f.hairColor, 'dark_brown').hex, '#1a100b', 0.2);
  const jaw = FACES[shape] ?? FACES.oval;
  const cy = chinY(shape);
  // Outer edge of the beard area: the jaw from the sideburns down to the chin (left half).
  const lower = jaw.filter((q) => q[1] >= -6);
  /** Beard area: the jaw from sideburn to sideburn (dropping below the chin by `drop`), up to a cheek line. */
  const beard = (drop: number, low: number) => {
    const n = lower.length - 1;
    const left = lower.slice(0, -1).map((q, i) => [q[0] * 1.035, q[1] + 0.6 + drop * (i / n) ** 2] as Pt);
    const chin: Pt = [0, cy + 0.6 + drop];
    const right = left.map((q) => [-q[0], q[1]] as Pt).reverse();
    const x0 = Math.abs(left[0][0]) * 0.84;
    const cheek: Pt[] = [[x0, left[0][1] + 1.5 + low * 4], [24, 9.5 + low * 3], [16.5, 16.5 + low], [9.5, 19.4], [0, 18.8], [-9.5, 19.4], [-16.5, 16.5 + low], [-24, 9.5 + low * 3], [-x0, left[0][1] + 1.5 + low * 4]];
    return new Path().M(H(c)(left[0])).through(hpts(c, [...left.slice(1), chin, ...right])).L(H(c)(cheek[0])).through(hpts(c, cheek.slice(1)), 0.9).Z().toString();
  };
  const moustache = (op = 1) =>
    fill(
      c,
      smoothClosed(hpts(c, [[0, 20.4], [-6, 19.4], [-11, 21.6], [-12.5, 24.6], [-8, 23.2], [-3, 23.4], [0, 22.6], [3, 23.4], [8, 23.2], [12.5, 24.6], [11, 21.6], [6, 19.4]])),
      color,
      op,
    );
  switch (style) {
    case 'stubble':
      fill(c, beard(0, 0.6), color, 0.24);
      return;
    case 'moustache':
      moustache();
      return;
    case 'goatee':
      moustache();
      fill(c, smoothClosed(hpts(c, [[0, 30.5], [-7, 30], [-9.5, 34], [-7, cy - 0.5], [0, cy + 1.6], [7, cy - 0.5], [9.5, 34], [7, 30]])), color);
      return;
    case 'chin_strap': {
      const outer = lower.map((q) => [q[0] * 1.02, q[1] + 0.8] as Pt);
      const inner = lower.map((q) => [q[0] * 0.86, q[1] - 3.4] as Pt).reverse();
      const left = [...outer, ...inner];
      const ring = new Path().M(H(c)(left[0])).through(hpts(c, left.slice(1)));
      const right = left.map((q) => [-q[0], q[1]] as Pt);
      ring.Z().M(H(c)(right[0])).through(hpts(c, right.slice(1))).Z();
      fill(c, ring.toString(), color);
      return;
    }
    case 'short_beard':
    case 'full_beard': {
      const full = style === 'full_beard';
      fill(c, beard(full ? 10 : 2.5, 0), color);
      // Beard texture and the lips kept clear.
      line(c, new Path().add(smoothOpen(hpts(c, [[-22, 10], [-18, 20], [-12, 27]]))).add(smoothOpen(hpts(c, [[22, 10], [18, 20], [12, 27]]))).toString(), mixColor(color, '#ffffff', 0.18), 1.3, 0.45);
      fill(c, smoothClosed(hpts(c, [[-10.5, 22.4], [-7, 29.6], [0, 31], [7, 29.6], [10.5, 22.4], [0, 21.2]])), c.skin.base);
      moustache();
      if (full) line(c, smoothOpen(hpts(c, [[-9, cy + 2], [0, cy + 6.5], [9, cy + 2]])), mixColor(color, '#000000', 0.3), 1.4, 0.6);
      return;
    }
  }
}

// ───────────── Hair ─────────────

type Mapper = (q: Pt) => Pt;

/**
 * A hair mass with depth: drawn once in the shade tone, then a slightly smaller copy (pulled
 * towards the upper left) in the base tone, which leaves a darker rim on the right and along
 * the underside. `draw` builds the path through a point mapper.
 */
function mass(c: Ctx, draw: (m: Mapper) => string, t: Tones, anchor: Pt = [-6, -30], k = 0.93) {
  const g = H(c);
  fill(c, draw(g), t.shade);
  fill(c, draw((q) => g([anchor[0] + (q[0] - anchor[0]) * k - 1, anchor[1] + (q[1] - anchor[1]) * k - 0.6])), t.base);
}

/** Hair cap from an outer edge (left half, top centre → sideburn) and a hairline (sideburn → centre). */
function capPath(m: Mapper, outer: readonly Pt[], hairline: readonly Pt[]): string {
  const mo = (q: Pt): Pt => [-q[0], q[1]];
  const rightHair = hairline.slice(0, -1).map(mo).reverse();
  const rightOuter = outer.slice(0, -1).map(mo).reverse();
  return new Path()
    .M(m(outer[0]))
    .through(outer.slice(1).map(m))
    .L(m(hairline[0]))
    .through(hairline.slice(1).map(m), 0.9)
    .through(rightHair.map(m), 0.9)
    .L(m(mo(outer.at(-1)!)))
    .through(rightOuter.map(m))
    .Z()
    .toString();
}

/** Bumpy outline (curls): arcs that bulge outwards between consecutive points of a clockwise loop. */
function bumpy(pts: readonly Pt[], bulge = 0.62): string {
  const out = new Path().M(pts[0]);
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i % pts.length];
    const rad = Math.hypot(b[0] - a[0], b[1] - a[1]) * bulge;
    out.A(rad, rad, 0, 1, b);
  }
  return out.Z().toString();
}

function ellipsePts(cx: number, cy: number, rx: number, ry: number, n: number, from = 0, to = Math.PI * 2): Pt[] {
  const pts: Pt[] = [];
  const closed = Math.abs(to - from - Math.PI * 2) < 1e-6;
  const steps = closed ? n : n - 1;
  for (let i = 0; i < n; i++) {
    const t = from + ((to - from) * i) / steps;
    pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
  }
  return pts;
}

const STD_OUTER: Pt[] = [
  [0, -48],
  [-20, -46],
  [-33, -37],
  [-38.5, -22],
  [-38, -8],
  [-35.8, 1.5],
];
const STD_LINE: Pt[] = [
  [-32.4, 1.5],
  [-31.4, -11],
  [-27, -20.5],
  [-16, -24.5],
  [-6, -23.5],
  [0, -24],
];

/** Shadow the hair casts on the forehead, along a hairline (left half, sideburn → centre). */
function foreheadShadow(c: Ctx, hairline: readonly Pt[], depth = 3.2) {
  const left = hairline.slice(1);
  const right = left.slice(0, -1).map((q) => [-q[0], q[1]] as Pt).reverse();
  const top = [...left, ...right];
  const bottom = top.map((q) => [q[0] * 0.98, q[1] + depth] as Pt).reverse();
  fill(c, new Path().M(H(c)(top[0])).through(hpts(c, top.slice(1))).L(H(c)(bottom[0])).through(hpts(c, bottom.slice(1))).Z().toString(), c.skin.shade, 0.85);
}

function shine(c: Ctx, pts: readonly Pt[], width = 3.4, opacity = 0.5) {
  line(c, smoothOpen(hpts(c, pts)), c.hair.light, width, opacity);
}

interface HairLayers {
  back?: () => void;
  front: () => void;
}

function hairLayers(c: Ctx): HairLayers {
  const id = c.f.hair as HairId;
  const t = c.hair;
  const cap = (outer: Pt[], hairline: Pt[], shineAt?: Pt[]) => () => {
    foreheadShadow(c, hairline);
    mass(c, (m) => capPath(m, outer, hairline), t);
    if (shineAt) shine(c, shineAt);
  };
  const longBack = (len: number, width: number, wave = 0) => () => {
    const top = -44;
    const pts: Pt[] = [];
    const n = 9;
    // Left edge down, then the ends, then the right edge up.
    for (let i = 0; i <= n; i++) {
      const y = top + 14 + ((len - top - 14) * i) / n;
      pts.push([-(width - 6 + Math.min(6, i * 1.5)) + (wave ? Math.sin(i * 1.4) * wave : 0), y]);
    }
    const right = pts.map((q) => [-q[0], q[1]] as Pt).reverse();
    const outline: Pt[] = [[0, top - 4], [-width + 8, top + 2], ...pts, [-width + 12, len + 4], [0, len + 7], [width - 12, len + 4], ...right, [width - 8, top + 2]];
    mass(c, (m) => smoothClosed(outline.map(m)), t, [0, -10], 0.95);
  };
  switch (id) {
    case 'bald':
      return { front: () => fill(c, ellipse(c.r.cx - 11, c.r.head - 30, 12, 5.5), c.skin.light, 0.45) };
    case 'buzz': {
      const buzz: Tones = { base: mixColor(t.base, c.skin.base, 0.35), shade: mixColor(t.shade, c.skin.shade, 0.35), deep: t.deep, light: t.light };
      return {
        front: () => {
          const outer: Pt[] = [
            [0, -43.2],
            [-22, -39.6],
            [-33.2, -24],
            [-35, -8],
            [-34.2, 0.5],
          ];
          const hl: Pt[] = [
            [-32.6, 0.5],
            [-31.6, -11],
            [-27, -21],
            [-15, -25.6],
            [-5, -25],
            [0, -25.4],
          ];
          mass(c, (m) => capPath(m, outer, hl), buzz, [-6, -30], 0.96);
        },
      };
    }
    case 'crew':
      return {
        front: cap(
          STD_OUTER,
          [
            [-32.4, 1.5],
            [-31.4, -11],
            [-27, -20.5],
            [-20, -22.5],
            [-16, -21],
            [-11, -24.5],
            [-6, -22.2],
            [0, -24.5],
          ],
          [
            [-24, -38],
            [-12, -43],
            [-2, -44],
          ],
        ),
      };
    case 'side_part':
      return {
        front: () => {
          const outer: Pt[] = [[2, -53], [-18, -51], [-33, -41], [-39.5, -24], [-38.6, -8], [-36, 1.5]];
          const hl: Pt[] = [[-32.4, 1.5], [-31.6, -12], [-28, -23], [-20, -27.5], [-8, -24], [6, -23], [18, -27], [26, -24], [0, -26]];
          foreheadShadow(c, STD_LINE);
          mass(c, (m) => {
            const mo = (q: Pt): Pt => [-q[0], q[1]];
            return new Path()
              .M(m(outer[0]))
              .through(outer.slice(1).map(m))
              .L(m(hl[0]))
              .through(hl.slice(1, 4).map(m))
              .through([m([-6, -22]), m([8, -20]), m([20, -23.5]), m([28.4, -19]), m([31.6, -9]), m([32.4, 1.5])], 0.9)
              .L(m(mo(outer[5])))
              .through([m(mo(outer[4])), m(mo(outer[3])), m([33.4, -42]), m([20, -52.5]), m(outer[0])])
              .Z()
              .toString();
          }, t);
          line(c, smoothOpen(hpts(c, [[-12, -50], [-15, -42], [-19, -30]])), t.shade, 1.6, 0.8);
          shine(c, [[-2, -48], [10, -48], [22, -43]]);
        },
      };
    case 'quiff':
      return {
        front: () => {
          foreheadShadow(c, STD_LINE);
          mass(c, (m) =>
            new Path()
              .M(m([-4, -64]))
              .through([m([-20, -60]), m([-31, -48]), m([-36, -32]), m([-36.6, -14]), m([-35.4, 1.5])])
              .L(m([-32.4, 1.5]))
              .through([m([-31.4, -12]), m([-26.5, -22]), m([-17, -27]), m([-6, -30]), m([6, -29]), m([20, -27]), m([28.5, -20]), m([31.6, -10]), m([32.4, 1.5])], 0.9)
              .L(m([35.4, 1.5]))
              .through([m([36.6, -14]), m([36, -34]), m([30, -46]), m([22, -56]), m([10, -64]), m([-4, -64])])
              .Z()
              .toString(),
          t);
          shine(c, [[-14, -56], [-2, -60], [12, -58]], 3.6);
          line(c, smoothOpen(hpts(c, [[-4, -36], [4, -48], [16, -56]])), t.shade, 1.6, 0.7);
        },
      };
    case 'curly_short':
    case 'coily_short': {
      const coily = id === 'coily_short';
      return {
        front: () => {
          foreheadShadow(c, STD_LINE, 3.6);
          const rx = coily ? 39.5 : 40.5;
          const ry = coily ? 28 : 30;
          const top = ellipsePts(0, -24, rx, ry, coily ? 22 : 16, Math.PI * 0.94, Math.PI * 2.06);
          const fringe: Pt[] = coily
            ? [[35, 2], [32.5, -9], [26, -19], [14, -24], [0, -24.5], [-14, -24], [-26, -19], [-32.5, -9], [-35, 2]]
            : [[35.5, 2], [32, -10], [24, -18], [14, -22.5], [4, -20], [-6, -23.5], [-16, -21], [-25, -18.5], [-32, -10], [-35.5, 2]];
          const d = (m: Mapper) => {
            const pts = [...top.map(m)];
            const o = new Path().M(pts[0]);
            for (let i = 1; i < pts.length; i++) {
              const rad = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) * 0.62;
              o.A(rad, rad, 0, 1, pts[i]);
            }
            const f = fringe.map(m);
            o.L(f[0]);
            for (let i = 1; i < f.length; i++) {
              const rad = Math.hypot(f[i][0] - f[i - 1][0], f[i][1] - f[i - 1][1]) * (coily ? 0.6 : 0.56);
              o.A(rad, rad, 0, coily ? 0 : 1, f[i]);
            }
            return o.Z().toString();
          };
          mass(c, d, t, [-6, -30], 0.94);
          // Curl texture.
          const tex = new Path();
          const spots: Pt[] = coily
            ? [[-24, -38], [-12, -44], [2, -46], [16, -42], [27, -34], [-30, -22], [-18, -32], [-4, -36], [10, -34], [22, -26], [32, -18]]
            : [[-22, -38], [-6, -45], [12, -42], [26, -30], [-30, -20], [-12, -32], [6, -33], [20, -22]];
          for (const s of spots) tex.add(smoothOpen(hpts(c, [[s[0] - 2.6, s[1] + 1], [s[0], s[1] - 1.8], [s[0] + 2.6, s[1] + 1]])));
          line(c, tex.toString(), coily ? t.shade : t.light, coily ? 1.6 : 1.8, coily ? 0.75 : 0.55);
        },
      };
    }
    case 'afro':
      return {
        back: () => {
          const pts = ellipsePts(0, -28, 57, 50, 22, Math.PI * 0.62, Math.PI * 2.38);
          const outline = [...pts, [-44, 12] as Pt, [-36, 18] as Pt];
          const d = (m: Mapper) => bumpy([...outline.slice(0, -2).map(m), m([30, 18]), m([-30, 18])], 0.6);
          mass(c, d, t, [-10, -40], 0.95);
          const tex = new Path();
          for (const s of [[-38, -52], [-16, -66], [10, -66], [34, -54], [-48, -28], [46, -28], [-44, -4], [44, -4], [0, -60]] as Pt[]) tex.add(smoothOpen(hpts(c, [[s[0] - 3, s[1] + 1.2], [s[0], s[1] - 2], [s[0] + 3, s[1] + 1.2]])));
          line(c, tex.toString(), t.light, 1.8, 0.4);
        },
        front: () => {
          foreheadShadow(c, STD_LINE, 3.4);
          const f: Pt[] = [[38, -2], [34, -12], [27, -20], [16, -25], [4, -25.5], [-8, -25.5], [-20, -24], [-29, -18.5], [-34, -11], [-38, -2]];
          const d = (m: Mapper) => {
            const top = [m([-40, -2]), m([-44, -30]), m([-24, -50]), m([0, -54]), m([24, -50]), m([44, -30]), m([40, -2])];
            const o = new Path().M(top[0]).through(top.slice(1));
            const ff = f.map(m);
            o.L(ff[0]);
            for (let i = 1; i < ff.length; i++) {
              const rad = Math.hypot(ff[i][0] - ff[i - 1][0], ff[i][1] - ff[i - 1][1]) * 0.6;
              o.A(rad, rad, 0, 1, ff[i]);
            }
            return o.Z().toString();
          };
          fill(c, d(H(c)), t.base);
        },
      };
    case 'pixie':
      return {
        front: () => {
          foreheadShadow(c, STD_LINE);
          mass(c, (m) =>
            new Path()
              .M(m([0, -50]))
              .through([m([-21, -48]), m([-34, -38]), m([-38.6, -22]), m([-37.8, -6]), m([-34.5, 6])])
              .L(m([-32, 2]))
              .through([m([-31.6, -10]), m([-28, -19]), m([-24, -14.5]), m([-20, -22]), m([-8, -20]), m([6, -17]), m([18, -14.5]), m([26, -18]), m([30.4, -14]), m([32.2, -4]), m([33, 4])], 0.9)
              .L(m([36.2, 2]))
              .through([m([38.2, -10]), m([37.4, -26]), m([31, -40]), m([18, -48.5]), m([0, -50])])
              .Z()
              .toString(),
          t);
          shine(c, [[-22, -38], [-8, -44], [6, -44]]);
          line(c, smoothOpen(hpts(c, [[-10, -40], [2, -30], [18, -20]])), t.shade, 1.4, 0.7);
        },
      };
    case 'bob':
      return {
        back: () => {
          mass(c, (m) => smoothClosed([m([0, -50]), m([-30, -44]), m([-43, -22]), m([-44, 8]), m([-41, 30]), m([-32, 36]), m([-20, 34]), m([0, 32]), m([20, 34]), m([32, 36]), m([41, 30]), m([44, 8]), m([43, -22]), m([30, -44])]), t, [0, -10], 0.95);
        },
        front: () => {
          foreheadShadow(c, STD_LINE);
          const d = (m: Mapper) =>
            new Path()
              .M(m([2, -51]))
              .through([m([-22, -49]), m([-37, -36]), m([-42, -14]), m([-41, 10]), m([-38, 30]), m([-33.5, 35])])
              .L(m([-31, 26]))
              .through([m([-31.8, 4]), m([-30, -14]), m([-22, -22]), m([-6, -23]), m([10, -26]), m([24, -23]), m([30.5, -12]), m([31.6, 6]), m([31, 26])], 0.9)
              .L(m([33.5, 35]))
              .through([m([38, 30]), m([41, 10]), m([42, -14]), m([37, -36]), m([22, -49]), m([2, -51])])
              .Z()
              .toString();
          mass(c, d, t);
          shine(c, [[-26, -36], [-12, -44], [4, -45]]);
        },
      };
    case 'long_straight':
    case 'long_wavy':
      return {
        back: longBack(c.bust ? 90 : 104, 44, id === 'long_wavy' ? 2.4 : 0),
        front: () => {
          foreheadShadow(c, STD_LINE);
          const wv = id === 'long_wavy' ? 2.6 : 0;
          const d = (m: Mapper) =>
            new Path()
              .M(m([3, -50]))
              .through([m([-22, -48]), m([-37, -35]), m([-41.5, -12]), m([-41 + wv, 14]), m([-40 - wv, 40]), m([-37 + wv, 66]), m([-33, 82])])
              .L(m([-27.6, 78]))
              .through([m([-29 - wv, 52]), m([-30.6 + wv, 24]), m([-31.6, 2]), m([-29.4, -13]), m([-20, -21.5]), m([-4, -24.5])], 0.9)
              .through([m([12, -21.5]), m([25, -15]), m([30.6, 0]), m([30.6 - wv, 24]), m([29 + wv, 52]), m([27.6, 78])], 0.9)
              .L(m([33, 82]))
              .through([m([37 - wv, 66]), m([40 + wv, 40]), m([41 - wv, 14]), m([41.5, -12]), m([37, -35]), m([22, -48]), m([3, -50])])
              .Z()
              .toString();
          mass(c, d, t, [-4, -20], 0.95);
          line(c, smoothOpen(hpts(c, [[-4, -49], [-5, -38], [-4, -25]])), t.shade, 1.4, 0.7);
          shine(c, [[-30, -32], [-20, -42], [-10, -45]]);
          shine(c, [[33, 10], [35, 30], [34, 50]], 2.6, 0.35);
        },
      };
    case 'long_curly':
      return {
        back: () => {
          const pts = [...ellipsePts(0, -18, 52, 44, 14, Math.PI * 0.8, Math.PI * 2.2), [46, 20] as Pt, [44, 48] as Pt, [36, 72] as Pt, [18, 80] as Pt, [-18, 80] as Pt, [-36, 72] as Pt, [-44, 48] as Pt, [-46, 20] as Pt];
          mass(c, (m) => bumpy(pts.map(m), 0.62), t, [0, -10], 0.95);
          const tex = new Path();
          for (const s of [[-40, 30], [-38, 56], [40, 30], [38, 56], [-44, 0], [44, 0], [-26, 70], [26, 70]] as Pt[]) tex.add(smoothOpen(hpts(c, [[s[0] - 3, s[1] + 1.2], [s[0], s[1] - 2], [s[0] + 3, s[1] + 1.2]])));
          line(c, tex.toString(), t.light, 1.8, 0.4);
        },
        front: () => {
          foreheadShadow(c, STD_LINE, 3.4);
          const f: Pt[] = [[34, 6], [31.5, -10], [24, -19], [12, -22], [0, -20], [-12, -24], [-24, -20], [-31.5, -10], [-34, 6]];
          const d = (m: Mapper) => {
            const top = [m([-38, 6]), m([-44, -24]), m([-28, -46]), m([0, -54]), m([28, -46]), m([44, -24]), m([38, 6])];
            const o = new Path().M(top[0]);
            for (let i = 1; i < top.length; i++) {
              const rad = Math.hypot(top[i][0] - top[i - 1][0], top[i][1] - top[i - 1][1]) * 0.6;
              o.A(rad, rad, 0, 1, top[i]);
            }
            const ff = f.map(m);
            o.L(ff[0]);
            for (let i = 1; i < ff.length; i++) {
              const rad = Math.hypot(ff[i][0] - ff[i - 1][0], ff[i][1] - ff[i - 1][1]) * 0.58;
              o.A(rad, rad, 0, 1, ff[i]);
            }
            return o.Z().toString();
          };
          mass(c, d, t, [-6, -30], 0.94);
        },
      };
    case 'ponytail':
      return {
        back: () => {
          mass(c, (m) => smoothClosed([m([30, -40]), m([46, -34]), m([54, -12]), m([53, 18]), m([47, 44]), m([40, 56]), m([38, 36]), m([40, 10]), m([36, -16]), m([26, -30])]), t, [40, -20], 0.92);
        },
        front: () => {
          foreheadShadow(c, STD_LINE);
          mass(c, (m) => capPath(m, [[0, -48], [-21, -46], [-33.5, -36], [-37.6, -20], [-36.4, -6], [-34, 1.5]], [[-32.4, 1.5], [-31.6, -11], [-27.6, -19.5], [-17, -24.5], [-6, -26.5], [0, -26.5]]), t);
          line(c, smoothOpen(hpts(c, [[-26, -36], [-12, -32], [2, -27]])), t.shade, 1.4, 0.65);
          line(c, smoothOpen(hpts(c, [[26, -36], [12, -32], [2, -27]])), t.shade, 1.4, 0.65);
          shine(c, [[-20, -42], [-6, -45], [8, -44]]);
          fill(c, capsule(H(c)([31, -33]), H(c)([38, -29]), 4.4, 4.4), c.accent.base);
        },
      };
    case 'bun':
    case 'space_buns': {
      const buns: { at: Pt; r: number }[] = id === 'bun' ? [{ at: [0, -61], r: 16 }] : [{ at: [-27, -46], r: 12 }, { at: [27, -46], r: 12 }];
      return {
        back: () => {
          for (const b of buns) mass(c, (m) => smoothClosed(ellipsePts(b.at[0], b.at[1], b.r, b.r * 0.94, 10).map(m)), t, [b.at[0] - 4, b.at[1] - 4], 0.88);
          for (const b of buns) line(c, smoothOpen(hpts(c, [[b.at[0] - b.r * 0.5, b.at[1] - b.r * 0.2], [b.at[0], b.at[1] - b.r * 0.6], [b.at[0] + b.r * 0.5, b.at[1] - b.r * 0.2]])), t.light, 2.2, 0.5);
        },
        front: () => {
          foreheadShadow(c, STD_LINE);
          mass(c, (m) => capPath(m, [[0, -47.5], [-21, -45.5], [-33.5, -36], [-37.6, -20], [-36.4, -6], [-34, 1.5]], [[-32.4, 1.5], [-31.6, -11], [-27.6, -19.5], [-17, -24.5], [-6, -26.5], [0, -26.5]]), t);
          line(c, smoothOpen(hpts(c, [[-26, -36], [-10, -38], [0, -45]])), t.shade, 1.4, 0.6);
          line(c, smoothOpen(hpts(c, [[26, -36], [10, -38], [0, -45]])), t.shade, 1.4, 0.6);
          if (id === 'bun') fill(c, rrect(c.r.cx - 9.5, c.r.head - 49.5, 19, 5, 2.5), c.accent.base);
          shine(c, [[-22, -40], [-10, -44]]);
        },
      };
    }
    case 'braids':
    case 'locs': {
      const locs = id === 'locs';
      const len = locs ? 62 : c.bust ? 92 : 100;
      const xs = locs ? [-36, -29, 29, 36] : [-35, -29.5, 29.5, 35];
      const frontLen = locs ? 58 : c.bust ? 70 : 76;
      return {
        back: () => {
          // Strands hanging behind the shoulders.
          const back = new Path();
          for (const x of [-38, -30, -22, -12, 0, 12, 22, 30, 38]) back.add(capsule(H(c)([x * 1.04, -30]), H(c)([x * 1.18, len - 8 - Math.abs(x) * 0.15]), locs ? 6.4 : 4.6, locs ? 5.6 : 3.8));
          fill(c, back.toString(), t.shade);
        },
        front: () => {
          foreheadShadow(c, STD_LINE);
          mass(c, (m) => capPath(m, [[0, -47.5], [-21, -45.5], [-33.5, -36], [-38, -20], [-37.4, -6], [-36, 2]], [[-32.4, 2], [-31.6, -11], [-27.6, -19.5], [-17, -24], [-6, -25.5], [0, -25]]), t);
          // Parts on the scalp.
          const parts = new Path();
          for (const x of [-18, -6, 6, 18]) parts.add(smoothOpen(hpts(c, [[x * 0.9, -26], [x * 1.05, -36], [x * 1.1, -46]])));
          line(c, parts.toString(), t.deep, 1.2, 0.55);
          // Strands in front of the shoulders.
          const strands = new Path();
          const marks = new Path();
          for (const x of xs) {
            const a = H(c)([x, -4]);
            const b = H(c)([x * 1.02, frontLen]);
            strands.add(capsule(a, b, locs ? 5.4 : 4, locs ? 4.8 : 3.4));
            const steps = locs ? 6 : 9;
            for (let i = 1; i < steps; i++) {
              const p0 = lerp(a, b, i / steps);
              marks.M([p0[0] - (locs ? 4.4 : 3.4), p0[1] - 1.4]).Q([p0[0], p0[1] + 1.6], [p0[0] + (locs ? 4.4 : 3.4), p0[1] - 1.4]);
            }
          }
          fill(c, strands.toString(), t.base);
          line(c, marks.toString(), t.shade, 1.1, 0.85);
          if (!locs) {
            const cuffs = new Path();
            for (const x of xs) cuffs.add(rrect(c.r.cx + x * 1.02 - 3.6, c.r.head + frontLen - 6, 7.2, 3.2, 1.4));
            fill(c, cuffs.toString(), '#E8C46A');
          }
        },
      };
    }
    case 'cornrows':
      return {
        front: () => {
          foreheadShadow(c, STD_LINE);
          mass(c, (m) => capPath(m, [[0, -45], [-21, -42.5], [-33, -33], [-36.2, -18], [-35.6, -6], [-34.4, 1]], [[-32.6, 1], [-31.6, -11], [-27.4, -20.5], [-16, -25], [-6, -24.5], [0, -25]]), t, [-6, -30], 0.95);
          const rows = new Path();
          for (const x of [-26, -16, -5.5, 5.5, 16, 26]) rows.add(smoothOpen(hpts(c, [[x * 1.02, -22.5 - Math.abs(x) * 0.05], [x * 0.92, -34], [x * 0.7, -44]])));
          line(c, rows.toString(), t.deep, 1.6, 0.85);
          const shineRows = new Path();
          for (const x of [-21, -11, 0, 11, 21]) shineRows.add(smoothOpen(hpts(c, [[x, -26], [x * 0.9, -36], [x * 0.72, -42]])));
          line(c, shineRows.toString(), t.light, 1.6, 0.4);
        },
      };
    case 'hijab':
      return {
        front: () => {
          const cover = c.cover;
          const sh = c.r.shoulder - c.r.head;
          const sw = c.r.b.shoulder;
          const outer: Pt[] = [[0, -52], [-28, -48], [-42, -30], [-45, -2], [-43, 26], [-36, sh - 6], [-sw - 6, sh + 8], [-sw - 4, sh + 26], [-sw * 0.5, sh + 34], [0, sh + 38], [sw * 0.5, sh + 34], [sw + 4, sh + 26], [sw + 6, sh + 8], [36, sh - 6], [43, 26], [45, -2], [42, -30], [28, -48]];
          const shape = (c.f.faceShape as FaceShapeId) ?? 'oval';
          const facePts = faceOutline(shape).map((q) => [q[0] * 0.94, q[1] * 0.93 + 2.5] as Pt);
          const d = (m: Mapper) => new Path().add(smoothClosed(outer.map(m))).add(smoothClosed(facePts.map(m))).toString();
          fill(c, d(H(c)), cover.shade, 1, 'evenodd');
          fill(c, new Path().add(smoothClosed(shrink(outer, [-8, -10], 0.95, -1, -1).map(H(c)))).add(smoothClosed(facePts.map((q) => [q[0] * 1.06 - 0.6, q[1] * 1.03 - 0.4] as Pt).map(H(c)))).toString(), cover.base, 1, 'evenodd');
          const folds = new Path()
            .add(smoothOpen(hpts(c, [[-36, 30], [-24, 46], [-6, 52]])))
            .add(smoothOpen(hpts(c, [[36, 26], [26, 44], [12, 52]])))
            .add(smoothOpen(hpts(c, [[-sw * 0.6, sh + 14], [-sw * 0.2, sh + 26], [6, sh + 30]])));
          line(c, folds.toString(), cover.deep, 1.6, 0.6);
          line(c, smoothOpen(hpts(c, [[-30, -40], [-14, -47], [4, -48]])), cover.light, 3, 0.45);
        },
      };
    case 'turban':
      return {
        front: () => {
          const cover = c.cover;
          const outline: Pt[] = [[0, -66], [-24, -63], [-40, -48], [-42, -28], [-37, -14], [-30, -17], [-18, -24], [0, -29], [18, -24], [30, -17], [37, -14], [42, -28], [40, -48], [24, -63]];
          foreheadShadow(c, [[-32, -12], [-28, -17], [-16, -23], [-6, -26], [0, -27]], 3);
          mass(c, (m) => smoothClosed(outline.map(m)), cover, [-6, -40], 0.93);
          const folds = new Path()
            .add(smoothOpen(hpts(c, [[-38, -30], [-16, -40], [16, -54], [30, -58]])))
            .add(smoothOpen(hpts(c, [[-36, -44], [-12, -56], [10, -63]])))
            .add(smoothOpen(hpts(c, [[38, -30], [18, -36], [2, -30]])));
          line(c, folds.toString(), cover.deep, 1.7, 0.6);
          fill(c, new Path().M(H(c)([0, -29])).L(H(c)([-7, -40])).L(H(c)([0, -50])).L(H(c)([7, -40])).Z().toString(), cover.shade, 0.6);
          line(c, smoothOpen(hpts(c, [[-30, -52], [-16, -60], [-2, -62]])), cover.light, 3, 0.45);
        },
      };
  }
}

// ───────────── Body ─────────────

/** Left half of the torso outline (neck → hem). */
function torsoLeft(r: Rig, inflate: number, hemY: number): Pt[] {
  const { cx, shoulder: sy, b } = r;
  const s = b.shoulder + inflate;
  const ch = b.chest + inflate + b.bust * 1.2;
  const w = b.waist + inflate + b.belly * 4;
  const h = b.hip + inflate;
  const pts: Pt[] = [
    [cx - b.neck - 2, sy - 2.6],
    [cx - s + 9, sy + 0.6],
    [cx - s + 0.5, sy + 9],
    [cx - ch, sy + 30],
    [cx - w, r.waist],
  ];
  if (hemY > r.waist + 6) pts.push([cx - (w + h) / 2 - (b.belly ? 2 : 0), (r.waist + hemY) / 2], [cx - h, hemY]);
  else pts.push([cx - (b.chest + inflate) * 0.92, hemY]);
  return pts;
}

/** Closed torso shape with a straight hem and a neckline dipping to `neckDip`. */
function torsoPath(r: Rig, inflate: number, hemY: number, neckDip: number, scaleX = 1, dx = 0): string {
  const left = torsoLeft(r, inflate, hemY).map((q) => [r.cx + (q[0] - r.cx) * scaleX + dx, q[1]] as Pt);
  const right = left.map((q) => [2 * r.cx - q[0] + 2 * dx, q[1]] as Pt).reverse();
  const out = new Path().M(left[0]).through(left.slice(1, -1)).L(left.at(-1)!).L(right[0]).L(right[1]).through(right.slice(2));
  return out.Q([r.cx + dx, r.shoulder + neckDip], left[0]).Z().toString();
}

function drawNeck(c: Ctx) {
  const { cx, chin, shoulder, b } = c.r;
  const w = b.neck;
  fill(c, rrect(cx - w, chin - 18, w * 2, shoulder - chin + 22, w * 0.7), c.skin.base);
  fill(c, rrect(cx + w * 0.25, chin - 14, w * 0.75, shoulder - chin + 14, w * 0.35), c.skin.shade);
  // Shadow under the chin.
  const shape = c.f.faceShape as FaceShapeId;
  const cy = c.r.head + chinY(shape);
  fill(c, new Path().M([cx - w, chin - 10]).L([cx + w, chin - 10]).L([cx + w, cy + 1]).Q([cx, cy + 9], [cx - w, cy + 1]).Z().toString(), c.skin.deep, 0.85);
}

function drawTorsoSkin(c: Ctx) {
  const hem = c.r.hip - 6;
  fill(c, torsoPath(c.r, 0, hem, 4), c.skin.shade);
  fill(c, torsoPath(c.r, 0, hem, 4, 0.9, -3.2), c.skin.base);
  const b = c.r.b;
  // Collarbones and a little definition.
  const def = new Path()
    .add(smoothOpen([[c.r.cx - 4, c.r.shoulder + 5], [c.r.cx - b.shoulder * 0.45, c.r.shoulder + 3.4], [c.r.cx - b.shoulder * 0.7, c.r.shoulder + 4]]))
    .add(smoothOpen([[c.r.cx + 4, c.r.shoulder + 5], [c.r.cx + b.shoulder * 0.45, c.r.shoulder + 3.4], [c.r.cx + b.shoulder * 0.7, c.r.shoulder + 4]]));
  line(c, def.toString(), c.skin.shade, 1.4, 0.8);
  // Navel / midriff hint for crop tops and sports bras.
  line(c, smoothOpen([[c.r.cx - 1.5, c.r.waist + 6], [c.r.cx, c.r.waist + 8], [c.r.cx + 1.5, c.r.waist + 6]]), c.skin.deep, 1.3, 0.6);
}

function chestLines(c: Ctx, t: Tones, top: number) {
  const b = c.r.b;
  const y = c.r.shoulder + top;
  if (b.bust > 0.5) {
    line(c, new Path().add(smoothOpen([[c.r.cx - b.chest * 0.75, y + 2], [c.r.cx - b.chest * 0.42, y + 8], [c.r.cx - 3, y + 4]])).add(smoothOpen([[c.r.cx + 3, y + 4], [c.r.cx + b.chest * 0.42, y + 8], [c.r.cx + b.chest * 0.75, y + 2]])).toString(), t.shade, 1.5, 0.75);
  } else if (b.id === 'athletic' || b.id === 'broad') {
    line(c, new Path().add(smoothOpen([[c.r.cx - b.chest * 0.72, y], [c.r.cx - b.chest * 0.38, y + 5], [c.r.cx - 2, y + 3]])).add(smoothOpen([[c.r.cx + 2, y + 3], [c.r.cx + b.chest * 0.38, y + 5], [c.r.cx + b.chest * 0.72, y]])).toString(), t.shade, 1.4, 0.6);
  }
  if (b.belly > 0.5) line(c, smoothOpen([[c.r.cx - b.waist * 0.7, c.r.waist + 12], [c.r.cx, c.r.waist + 20], [c.r.cx + b.waist * 0.7, c.r.waist + 12]]), t.shade, 1.6, 0.6);
}

function drawTop(c: Ctx) {
  const top = optionOr(TOPS, c.f.top, 'tee') as TopOption;
  const t = c.top;
  const r = c.r;
  const { cx, shoulder: sy, b } = r;
  const hem = top.length === 'full' ? r.hip + 4 : top.length === 'crop' ? r.waist - 6 : sy + 44;
  const id = top.id as TopId;
  const neckDip = id === 'vneck' ? 4 : id === 'hoodie' || id === 'zip_jacket' || id === 'polo' ? 6 : 8;
  if (id === 'hoodie') {
    // Hood resting behind the neck.
    fill(c, smoothClosed([[cx - b.neck - 13, sy + 4], [cx - b.neck - 9, sy - 16], [cx, sy - 21], [cx + b.neck + 9, sy - 16], [cx + b.neck + 13, sy + 4]]), t.deep);
  }
  if (id === 'tank' || id === 'stringer' || id === 'sports_bra' || id === 'jersey') {
    // Armholes: the body of the top is narrower at the shoulders.
    const strap = id === 'stringer' ? 3.4 : id === 'sports_bra' ? 4.6 : id === 'jersey' ? 9 : 6;
    const inner = b.neck + (id === 'jersey' ? 3 : 1.5);
    const shape = (scaleX: number, dx: number) => {
      const L = (x: number) => cx + (x - cx) * scaleX + dx;
      const R = (x: number) => cx - (x - cx) * scaleX + dx;
      const chestW = b.chest + 1.4 + b.bust * 1.2;
      const waistW = b.waist + 1.4 + b.belly * 4;
      const hipW = b.hip + 1.4;
      const p = new Path()
        .M([L(cx - inner), sy - 2])
        .L([L(cx - inner - strap), sy - 1.4])
        .Q([L(cx - chestW + 2), sy + 12], [L(cx - chestW), sy + 30]);
      if (id === 'sports_bra') p.through([[L(cx - chestW + 1), hem - 4], [L(cx - chestW + 2), hem]]).L([R(cx - chestW + 2), hem]).through([[R(cx - chestW + 1), hem - 4], [R(cx - chestW), sy + 30]]);
      else p.through([[L(cx - waistW), r.waist], [L(cx - (waistW + hipW) / 2), (r.waist + hem) / 2], [L(cx - hipW), hem]]).L([R(cx - hipW), hem]).through([[R(cx - (waistW + hipW) / 2), (r.waist + hem) / 2], [R(cx - waistW), r.waist], [R(cx - chestW), sy + 30]]);
      p.Q([R(cx - chestW + 2), sy + 12], [R(cx - inner - strap), sy - 1.4])
        .L([R(cx - inner), sy - 2])
        .Q([cx + dx, sy + (id === 'stringer' ? 22 : id === 'sports_bra' ? 16 : id === 'jersey' ? 14 : 12)], [L(cx - inner), sy - 2])
        .Z();
      return p.toString();
    };
    fill(c, shape(1, 0), t.shade);
    fill(c, shape(0.9, -3), t.base);
    if (id === 'sports_bra') {
      fill(c, rrect(cx - b.chest - 0.6, hem - 6, (b.chest + 0.6) * 2, 6, 2.5), t.deep);
      line(c, smoothOpen([[cx - b.chest * 0.6, sy + 22], [cx, sy + 30], [cx + b.chest * 0.6, sy + 22]]), t.light, 1.4, 0.6);
    } else chestLines(c, t, 26);
    if (id === 'jersey') {
      const trim = new Path().add(smoothOpen([[cx - inner, sy - 1], [cx, sy + 13], [cx + inner, sy - 1]]));
      line(c, trim.toString(), c.accent.base === t.base ? '#FFFFFF' : c.accent.base, 2.6);
      const side = (k: -1 | 1) => smoothOpen([[cx + k * (b.chest + b.bust * 1.2 - 1.6), sy + 32], [cx + k * (b.waist + b.belly * 4 - 1.2), r.waist], [cx + k * (b.hip - 1), hem - 1]]);
      line(c, new Path().add(side(-1)).add(side(1)).toString(), '#FFFFFF', 3, 0.9);
    }
    if (id === 'stringer') line(c, smoothOpen([[cx - b.chest + 4, sy + 34], [cx - b.chest + 2, sy + 22], [cx - inner - strap - 1, sy]]), t.deep, 1.2, 0.6);
    return;
  }
  // Sleeved tops: a full torso shape.
  const inflate = id === 'compression' ? 0.8 : id === 'hoodie' || id === 'zip_jacket' ? 3.2 : 1.8;
  fill(c, torsoPath(r, inflate, hem, neckDip), t.shade);
  fill(c, torsoPath(r, inflate, hem, neckDip, 0.9, -3.6), t.base);
  chestLines(c, t, 26);
  switch (id) {
    case 'tee':
    case 'long_sleeve':
    case 'compression':
    case 'crop_top':
      line(c, smoothOpen([[cx - b.neck - 2, sy - 1.6], [cx, sy + neckDip - 0.6], [cx + b.neck + 2, sy - 1.6]]), t.deep, 2.2);
      if (id === 'compression') line(c, new Path().add(smoothOpen([[cx - b.chest + 6, sy + 12], [cx - b.chest * 0.4, sy + 34], [cx - b.waist * 0.5, hem - 4]]))
        .add(smoothOpen([[cx + b.chest - 6, sy + 12], [cx + b.chest * 0.4, sy + 34], [cx + b.waist * 0.5, hem - 4]])).toString(), t.deep, 1.3, 0.6);
      break;
    case 'vneck':
      fill(c, poly([[cx - b.neck - 1.5, sy - 2], [cx, sy + 15], [cx + b.neck + 1.5, sy - 2]]), c.skin.base);
      line(c, poly([[cx - b.neck - 2, sy - 2.4], [cx, sy + 15.5], [cx + b.neck + 2, sy - 2.4]], false), t.deep, 2.2);
      break;
    case 'polo': {
      fill(c, new Path().M([cx - b.neck - 3, sy - 4]).L([cx - 1, sy + 4]).L([cx - b.neck - 8, sy + 8]).Z().M([cx + b.neck + 3, sy - 4]).L([cx + 1, sy + 4]).L([cx + b.neck + 8, sy + 8]).Z().toString(), t.light);
      fill(c, rrect(cx - 2.6, sy + 3, 5.2, 18, 1.8), t.shade);
      fill(c, new Path().add(circle(cx, sy + 9, 1.1)).add(circle(cx, sy + 15, 1.1)).toString(), '#FFFFFF', 0.9);
      break;
    }
    case 'hoodie': {
      // Drawstrings, pocket, ribbed hem.
      line(c, new Path().M([cx - 5, sy + 4]).L([cx - 6, sy + 24]).M([cx + 5, sy + 4]).L([cx + 6, sy + 22]).toString(), '#F4F4F4', 1.8);
      fill(c, new Path().M([cx - b.waist * 0.62, r.waist + 4]).L([cx + b.waist * 0.62, r.waist + 4]).L([cx + b.waist * 0.75, hem - 8]).L([cx - b.waist * 0.75, hem - 8]).Z().toString(), t.shade, 0.8);
      fill(c, rrect(cx - b.hip - inflate + 2, hem - 6, (b.hip + inflate - 2) * 2, 6, 2.5), t.deep);
      break;
    }
    case 'zip_jacket': {
      fill(c, new Path().M([cx - b.neck - 4, sy - 4]).L([cx + b.neck + 4, sy - 4]).L([cx + b.neck + 2, sy + 3]).L([cx - b.neck - 2, sy + 3]).Z().toString(), t.deep);
      line(c, new Path().M([cx, sy + 1]).L([cx, hem - 1]).toString(), '#E6E8EC', 1.6);
      fill(c, rrect(cx - 1.8, sy + 8, 3.6, 6, 1), '#E6E8EC');
      // Side stripes on the body.
      line(c, new Path().add(smoothOpen([[cx - b.chest - inflate + 3, sy + 14], [cx - b.waist - inflate + 3, r.waist], [cx - b.hip - inflate + 3, hem - 2]])).add(smoothOpen([[cx + b.chest + inflate - 3, sy + 14], [cx + b.waist + inflate - 3, r.waist], [cx + b.hip + inflate - 3, hem - 2]])).toString(), '#FFFFFF', 2.2, 0.85);
      break;
    }
  }
}

function drawLegsSkin(c: Ctx) {
  const legs = legGeometry(c.r);
  const skin = new Path();
  const shade = new Path();
  for (const L of legs) {
    skin.add(capsule(L.hip, L.knee, L.rThigh, L.rKnee)).add(capsule(L.knee, L.ankle, L.rKnee, L.rAnkle));
    shade.add(capsuleShade(L.hip, L.knee, L.rThigh, L.rKnee, 0.34)).add(capsuleShade(L.knee, L.ankle, L.rKnee, L.rAnkle, 0.34));
  }
  fill(c, skin.toString(), c.skin.base);
  fill(c, shade.toString(), c.skin.shade);
  // Knees.
  const knees = new Path();
  for (const L of legs) knees.add(smoothOpen([[L.knee[0] - 3, L.knee[1] + 2], [L.knee[0], L.knee[1] + 3.4], [L.knee[0] + 3, L.knee[1] + 2]]));
  line(c, knees.toString(), c.skin.shade, 1.3, 0.8);
}

interface Leg {
  side: -1 | 1;
  hip: Pt;
  knee: Pt;
  ankle: Pt;
  rThigh: number;
  rKnee: number;
  rAnkle: number;
}

function legGeometry(r: Rig): Leg[] {
  const b = r.b;
  const hj = b.hip * 0.47 + 1.5;
  return ([-1, 1] as const).map((s) => {
    const hip: Pt = [r.cx + s * hj, r.hip + 2];
    const ankle: Pt = [r.cx + s * (hj + 1.5), r.ankle];
    return { side: s, hip, ankle, knee: lerp(hip, ankle, 0.5), rThigh: b.thigh, rKnee: b.calf * 0.84 + 0.8, rAnkle: b.calf * 0.56 + 0.4 };
  });
}

function drawBottom(c: Ctx) {
  const opt = optionOr(BOTTOMS, c.f.bottom, 'shorts') as BottomOption;
  const id = opt.id as BottomId;
  const t = c.bottom;
  const r = c.r;
  const b = r.b;
  const legs = legGeometry(r);
  const top = r.hip - 16;
  const e = opt.ease;
  if (id === 'skirt') {
    const w = b.hip + 2;
    const hem = r.hip + (r.ankle - r.hip) * opt.cover;
    const shape = new Path()
      .M([r.cx - b.waist - 1.5 - b.belly * 4, top])
      .L([r.cx + b.waist + 1.5 + b.belly * 4, top])
      .Q([r.cx + w + 2, r.hip - 4], [r.cx + w + 9, hem])
      .Q([r.cx, hem + 4], [r.cx - w - 9, hem])
      .Q([r.cx - w - 2, r.hip - 4], [r.cx - b.waist - 1.5 - b.belly * 4, top])
      .Z()
      .toString();
    fill(c, shape, t.base);
    const pleats = new Path();
    for (const k of [-0.6, -0.2, 0.2, 0.6]) pleats.M([r.cx + k * (b.hip + 2), r.hip - 2]).L([r.cx + k * (w + 12), hem + 1]);
    line(c, pleats.toString(), t.shade, 1.4, 0.8);
    fill(c, rrect(r.cx - b.waist - 2 - b.belly * 4, top - 1, (b.waist + 2 + b.belly * 4) * 2, 6, 2.5), t.deep);
    return;
  }
  // One outline: waistband → down the outer left leg → hem → crotch → … → waistband.
  const outline = (inflate: number, dx: number) => {
    const p = new Path();
    const wl = r.cx - b.hip - inflate - 1 - b.belly * 2 + dx;
    const wr = r.cx + b.hip + inflate + 1 + b.belly * 2 + dx;
    p.M([wl + 2, top]).L([wr - 2, top]);
    const legPts = legs.map((L) => {
      const end = lerp(L.hip, L.ankle, Math.max(0.12, opt.cover));
      const { n } = frame(L.hip, L.ankle);
      const rEnd = opt.cover >= 0.95 ? L.rAnkle + e + (id === 'jeans' ? 2.2 : id === 'track_pants' ? 1.6 : 0) : L.rThigh - (L.rThigh - L.rKnee) * Math.min(1, opt.cover * 2) + e;
      const rTop = L.rThigh + e;
      // n points to the right of travel (down): for the left leg the outer side is +n·x<0.
      const out = L.side;
      const outerTop: Pt = add(L.hip, [out * Math.abs(n[0]), 0], rTop + 1);
      const outerEnd: Pt = add(end, [out * Math.abs(n[0]), 0], rEnd);
      const innerEnd: Pt = add(end, [-out * Math.abs(n[0]), 0], rEnd);
      const knee: Pt = add(L.knee, [out * Math.abs(n[0]), 0], L.rKnee + e + (opt.cover >= 0.95 && id === 'joggers' ? 1 : 0));
      return { outerTop, outerEnd, innerEnd, knee, end };
    });
    const R = legPts[1];
    const Lf = legPts[0];
    const crotch: Pt = [r.cx + dx, r.hip + 10];
    p.Q([wr + 0.6, r.hip - 6], [R.outerTop[0] + dx, R.outerTop[1]]);
    if (opt.cover >= 0.95) p.through([[R.knee[0] + dx, R.knee[1]], [R.outerEnd[0] + dx, R.outerEnd[1]]]);
    else p.L([R.outerEnd[0] + dx, R.outerEnd[1]]);
    p.L([R.innerEnd[0] + dx, R.innerEnd[1] + (opt.cover < 0.95 ? 1.5 : 0)]);
    p.L(crotch);
    p.L([Lf.innerEnd[0] + dx, Lf.innerEnd[1] + (opt.cover < 0.95 ? 1.5 : 0)]);
    p.L([Lf.outerEnd[0] + dx, Lf.outerEnd[1]]);
    if (opt.cover >= 0.95) p.through([[Lf.knee[0] + dx, Lf.knee[1]], [Lf.outerTop[0] + dx, Lf.outerTop[1]]]);
    else p.L([Lf.outerTop[0] + dx, Lf.outerTop[1]]);
    p.Q([wl - 0.6, r.hip - 6], [wl + 2, top]);
    return p.Z().toString();
  };
  fill(c, outline(0, 0), t.shade);
  // Lighter front panel of each leg (rim shading on the outer right).
  const lit = new Path();
  for (const L of legs) {
    const end = lerp(L.hip, L.ankle, Math.max(0.12, opt.cover));
    const rr = opt.cover >= 0.95 ? L.rAnkle + e : L.rThigh - (L.rThigh - L.rKnee) * Math.min(1, opt.cover * 2) + e;
    lit.add(capsule([L.hip[0] - 2.2, L.hip[1] - 4], [end[0] - 2.2, end[1] - rr * 0.35], L.rThigh + e - 1.8, Math.max(2, rr - 2.6)));
  }
  fill(c, lit.toString(), t.base);
  fill(c, rrect(r.cx - b.hip - 2 - b.belly * 2, top - 1, (b.hip + 2 + b.belly * 2) * 2, 6.5, 2.5), id === 'jeans' ? t.base : t.deep);
  switch (id) {
    case 'jeans': {
      line(c, new Path().M([r.cx + 1, top + 5]).Q([r.cx + 3, r.hip + 2], [r.cx - 1, r.hip + 6]).toString(), t.deep, 1.4);
      line(c, new Path().add(smoothOpen([[r.cx - b.hip + 4, top + 7], [r.cx - b.hip * 0.55, top + 12], [r.cx - b.hip * 0.4, top + 5.5]])).add(smoothOpen([[r.cx + b.hip - 4, top + 7], [r.cx + b.hip * 0.55, top + 12], [r.cx + b.hip * 0.4, top + 5.5]])).toString(), t.light, 1.2, 0.7);
      fill(c, rrect(r.cx - 2.2, top + 0.5, 4.4, 4.4, 1.2), '#C9A25B');
      break;
    }
    case 'joggers':
    case 'track_pants': {
      if (id === 'joggers') {
        line(c, new Path().M([r.cx - 3, top + 4]).L([r.cx - 4, top + 13]).M([r.cx + 3, top + 4]).L([r.cx + 4, top + 12]).toString(), '#F2F2F2', 1.5);
        const cuffs = new Path();
        for (const L of legs) cuffs.add(rrect(L.ankle[0] - L.rAnkle - e, L.ankle[1] - 7, (L.rAnkle + e) * 2, 7, 2.6));
        fill(c, cuffs.toString(), t.deep);
      } else {
        const stripes = new Path();
        for (const L of legs) stripes.M([L.hip[0] + L.side * (L.rThigh + e - 1.4), r.hip - 6]).L([L.ankle[0] + L.side * (L.rAnkle + e + 0.2), L.ankle[1] - 2]);
        line(c, stripes.toString(), '#FFFFFF', 2.6, 0.9);
      }
      break;
    }
    case 'shorts':
    case 'running_shorts': {
      const hems = new Path();
      for (const L of legs) {
        const end = lerp(L.hip, L.ankle, opt.cover);
        const rr = L.rThigh - (L.rThigh - L.rKnee) * Math.min(1, opt.cover * 2) + e;
        hems.M([end[0] - rr, end[1] - 2]).L([end[0] + rr, end[1] - 2]);
        if (id === 'running_shorts') hems.M([end[0] + L.side * (rr - 0.5), end[1] - 1]).L([end[0] + L.side * (rr - 2.5), end[1] - 7]);
      }
      line(c, hems.toString(), id === 'running_shorts' ? '#FFFFFF' : t.deep, 1.6, 0.85);
      break;
    }
    case 'leggings':
    case 'bike_shorts': {
      const seams = new Path();
      for (const L of legs) seams.M([L.hip[0] + L.side * (L.rThigh - 1), r.hip]).L([lerp(L.hip, L.ankle, opt.cover)[0] + L.side * (opt.cover > 0.9 ? L.rAnkle : L.rKnee + 1), lerp(L.hip, L.ankle, opt.cover)[1] - 3]);
      line(c, seams.toString(), t.light, 1.3, 0.6);
      break;
    }
  }
}

function drawShoes(c: Ctx) {
  const id = c.f.shoes as ShoesId;
  const t = c.shoes;
  const r = c.r;
  const g = r.ground;
  const legs = legGeometry(r);
  const soleColor = id === 'lifters' || id === 'boots' ? mixColor(t.base, '#1a1a1a', 0.6) : t.base === '#F1F2F4' ? '#D9DCE2' : '#F4F5F7';
  const uppers = new Path();
  const uppersLit = new Path();
  const soles = new Path();
  const details = new Path();
  const toes = new Path();
  const collarUp = id === 'high_tops' ? 9 : id === 'boots' ? 11 : 0;
  const soleH = id === 'runners' ? 6.2 : id === 'lifters' || id === 'boots' ? 6 : id === 'slides' ? 4 : 5;
  for (const L of legs) {
    const s = L.side;
    // Front view, toes turned slightly out.
    const xa = L.ankle[0];
    const xt = xa + s * 2.6;
    const base = g - soleH;
    const top = r.ankle - 1 - collarUp;
    const half = 12.5;
    const upper = (k = 1, dx = 0, dy = 0) => {
      const X = (v: number) => xt + (v - xt) * k + dx;
      const Y = (v: number) => base + (v - base) * k + dy;
      return new Path()
        .M([X(xa - 6.6), Y(top)])
        .L([X(xa + 6.6), Y(top)])
        .C([X(xa + 8.4), Y(top + 4 + collarUp * 0.6)], [X(xt + half + 0.6), Y(base - 7)], [X(xt + half), Y(base)])
        .L([X(xt - half), Y(base)])
        .C([X(xt - half - 0.6), Y(base - 7)], [X(xa - 8.4), Y(top + 4 + collarUp * 0.6)], [X(xa - 6.6), Y(top)])
        .Z()
        .toString();
    };
    if (id === 'slides') {
      toes.add(upper(0.92, 0, 0.4));
      for (const dx of [-6.5, -2.2, 2, 6]) details.M([xt + dx - 1.4, base - 0.8]).Q([xt + dx, base - 3.2], [xt + dx + 1.4, base - 0.8]);
      uppers.add(rrect(xt - 12, base - 10.5, 24, 6.4, 3.2));
    } else {
      uppers.add(upper());
      uppersLit.add(upper(0.86, -1.6, -0.8));
    }
    soles.add(rrect(xt - half - 1.2, base - 0.6, (half + 1.2) * 2, soleH + 0.6, Math.min(3, soleH / 2)));
    if (id === 'trainers' || id === 'high_tops' || id === 'runners' || id === 'boots') {
      for (let i = 0; i < 3; i++) {
        const ly = top + 2.6 + i * (2.4 + collarUp * 0.25);
        details.M([xa - 3.2 + s * 0.4 * i, ly]).L([xa + 3.2 + s * 0.4 * i, ly]);
      }
    }
    if (id === 'runners') details.M([xt - s * 11.5, base - 2.2]).Q([xt - s * 2, base - 9], [xt + s * 9.5, base - 3]);
    if (id === 'high_tops') details.add(circle(xa + s * 6.4, top + 5, 2));
    if (id === 'lifters') details.M([xa - 7, top + 4.4]).L([xa + 7, top + 4.4]);
    if (id === 'boots') details.M([xt - half - 1, g - 1.4]).L([xt + half + 1, g - 1.4]);
  }
  if (id === 'slides') fill(c, toes.toString(), c.skin.base);
  fill(c, uppers.toString(), t.shade);
  if (uppersLit.toString()) fill(c, uppersLit.toString(), t.base);
  fill(c, soles.toString(), soleColor);
  const lace = t.base === '#F1F2F4' ? '#C9CED6' : mixColor(t.base, '#ffffff', 0.72);
  if (details.toString()) line(c, details.toString(), id === 'runners' || id === 'lifters' ? c.accent.base : id === 'boots' ? mixColor(soleColor, '#000000', 0.4) : id === 'slides' ? c.skin.deep : lace, id === 'runners' || id === 'lifters' ? 2.2 : 1.4, id === 'slides' ? 0.6 : 0.95);
}

// ───────────── Arms and poses ─────────────

type Hand = 'relaxed' | 'fist' | 'open' | 'thumb' | 'hip' | 'tucked';

/** [upper arm angle, forearm angle, hand] per side; 0° = straight down, 90° = out, 180° = up, negative = across the body. */
type ArmSpec = [upper: number, fore: number, hand: Hand, foreScale?: number];
const POSE_ARMS: Record<PoseId, { L: ArmSpec; R: ArmSpec; front?: 'L' | 'R' }> = {
  standing: { L: [10, 5, 'relaxed'], R: [10, 5, 'relaxed'] },
  flex: { L: [98, 190, 'fist', 0.9], R: [98, 190, 'fist', 0.9] },
  // Forearms look longer from the front when folded across the chest.
  arms_crossed: { L: [4, -84, 'fist', 1.42], R: [20, -96, 'tucked', 1.42], front: 'L' },
  wave: { L: [10, 5, 'relaxed'], R: [134, 170, 'open'] },
  thumbs_up: { L: [10, 5, 'relaxed'], R: [16, -132, 'thumb', 0.95] },
  hands_on_hips: { L: [44, -40, 'hip'], R: [44, -40, 'hip'] },
};

const dirFor = (side: -1 | 1, deg: number): Pt => {
  const a = (deg * Math.PI) / 180;
  return [side * Math.sin(a), Math.cos(a)];
};

interface Arm {
  side: -1 | 1;
  s: Pt;
  e: Pt;
  w: Pt;
  hand: Hand;
  rU: number;
  rF: number;
}

function armsFor(c: Ctx): Arm[] {
  const r = c.r;
  const b = r.b;
  const pose = c.bust ? POSE_ARMS.standing : (POSE_ARMS[c.f.pose as PoseId] ?? POSE_ARMS.standing);
  const make = (side: -1 | 1, spec: ArmSpec): Arm => {
    const s: Pt = [r.cx + side * (b.shoulder - b.upperArm * 0.7), r.shoulder + b.upperArm + 1.5];
    const e = add(s, dirFor(side, spec[0]), r.upper);
    const w = add(e, dirFor(side, spec[1]), r.fore * (spec[3] ?? 1));
    return { side, s, e, w, hand: spec[2], rU: b.upperArm, rF: b.forearm };
  };
  const L = make(-1, pose.L);
  const R = make(1, pose.R);
  // Draw order: the arm in front last.
  return pose.front === 'L' ? [R, L] : [L, R];
}

function sleeveFor(c: Ctx): { sleeve: Sleeve; t: Tones } {
  const top = optionOr(TOPS, c.f.top, 'tee') as TopOption;
  return { sleeve: top.sleeve, t: c.top };
}

function drawHand(c: Ctx, a: Arm) {
  const { u, n } = frame(a.e, a.w);
  const k = Math.max(0.9, Math.min(1.25, a.rF / 6.6));
  const skin = c.skin;
  const thumbSide = a.side; // thumbs face forward/out on the side of the body
  switch (a.hand) {
    case 'relaxed': {
      const tip = add(a.w, u, 10 * k);
      fill(c, capsule(add(a.w, u, 1), tip, 5.6 * k, 4.8 * k), skin.base);
      fill(c, capsuleShade(add(a.w, u, 1), tip, 5.6 * k, 4.8 * k, 0.36), skin.shade);
      const tb = add(add(a.w, u, 3), n, -thumbSide * 4.6 * k * Math.sign(n[1] || 1));
      fill(c, capsule(tb, add(tb, u, 5 * k), 2.4 * k, 2 * k), skin.base);
      return;
    }
    case 'tucked':
      return;
    case 'fist':
    case 'hip':
    case 'thumb': {
      const centre = add(a.w, u, 5.4 * k);
      const rf = 7 * k;
      fill(c, circle(centre[0], centre[1], rf), skin.shade);
      fill(c, circle(centre[0] - 0.9, centre[1] - 0.9, rf - 1.1), skin.base);
      if (a.hand === 'fist') {
        const kn = new Path();
        for (const t of [-0.45, 0, 0.45]) kn.add(smoothOpen([add(add(centre, n, t * rf * 1.1 - 1.6), u, rf * 0.45), add(add(centre, n, t * rf * 1.1), u, rf * 0.62), add(add(centre, n, t * rf * 1.1 + 1.6), u, rf * 0.45)]));
        line(c, kn.toString(), skin.deep, 1, 0.5);
      }
      if (a.hand === 'thumb') {
        const base: Pt = [centre[0] - a.side * 1.2, centre[1] - rf * 0.55];
        const tip: Pt = [base[0] - a.side * 1.4, base[1] - 8.5 * k];
        fill(c, capsule(base, tip, 3.4 * k, 3 * k), skin.shade);
        fill(c, capsule([base[0] - 0.6, base[1]], [tip[0] - 0.6, tip[1] + 0.2], 2.7 * k, 2.4 * k), skin.base);
        // Curled fingers.
        const fingers = new Path();
        for (const t of [0.15, 0.5, 0.85]) fingers.add(smoothOpen([[centre[0] - rf * 0.7, centre[1] - rf + t * rf * 1.6], [centre[0] + a.side * 0.5, centre[1] - rf + t * rf * 1.6 + 1.2], [centre[0] + rf * 0.7, centre[1] - rf + t * rf * 1.6]]));
        line(c, fingers.toString(), skin.deep, 1, 0.45);
      }
      return;
    }
    case 'open': {
      const palm = add(a.w, u, 6.4 * k);
      const fingers = new Path().add(circle(palm[0], palm[1], 6.8 * k));
      for (const [ang, len] of [[-34, 7.6], [-12, 9], [10, 9], [32, 7.6]] as [number, number][]) {
        const rad = (ang * Math.PI) / 180;
        const d: Pt = [u[0] * Math.cos(rad) - u[1] * Math.sin(rad), u[0] * Math.sin(rad) + u[1] * Math.cos(rad)];
        const from = add(palm, d, 4 * k);
        fingers.add(capsule(from, add(from, d, len * k), 2.4 * k, 2.1 * k));
      }
      const td: Pt = [-a.side * 0.92, 0.38];
      const tf = add(palm, td, 4.8 * k);
      fingers.add(capsule(tf, add(tf, td, 5.6 * k), 2.6 * k, 2.3 * k));
      fill(c, fingers.toString(), skin.base);
      fill(c, ellipse(palm[0] + 1.6, palm[1] + 1.8, 4 * k, 3 * k), skin.shade, 0.55);
      return;
    }
  }
}

function drawArm(c: Ctx, a: Arm, hands: boolean) {
  const skin = c.skin;
  const { sleeve, t } = sleeveFor(c);
  const flex = c.f.pose === 'flex' && !c.bust;
  // Skin.
  const sk = new Path().add(capsule(a.s, a.e, a.rU, a.rF + 0.6)).add(capsule(a.e, a.w, a.rF + 0.6, a.rF * 0.8));
  fill(c, sk.toString(), skin.base);
  const sh = new Path().add(capsuleShade(a.s, a.e, a.rU, a.rF + 0.6)).add(capsuleShade(a.e, a.w, a.rF + 0.6, a.rF * 0.8));
  fill(c, sh.toString(), skin.shade);
  if (flex) {
    // Biceps.
    const { n } = frame(a.s, a.e);
    const up: Pt = n[1] < 0 ? n : [-n[0], -n[1]];
    const p0 = add(lerp(a.s, a.e, 0.34), up, a.rU * 0.5);
    const p1 = add(lerp(a.s, a.e, 0.72), up, a.rU * 0.45);
    if (sleeve === 'none' || sleeve === 'cap') {
      fill(c, capsule(p0, p1, a.rU * 0.95, a.rU * 0.85), skin.base);
      fill(c, ellipse(lerp(p0, p1, 0.4)[0] - 1, lerp(p0, p1, 0.4)[1] - a.rU * 0.4, a.rU * 0.6, a.rU * 0.3), skin.light, 0.45);
    }
  }
  // Sleeves.
  if (sleeve !== 'none') {
    const ease = 2.2;
    const upTo = sleeve === 'cap' ? 0.28 : sleeve === 'short' ? 0.56 : 1;
    const end = lerp(a.s, a.e, upTo);
    const rEnd = a.rU + (a.rF + 0.6 - a.rU) * upTo + ease;
    const sl = new Path().add(capsule(add(a.s, [0, -1.5]), end, a.rU + ease + 0.8, rEnd));
    if (sleeve === 'long') sl.add(capsule(a.e, lerp(a.e, a.w, 0.88), a.rF + 0.6 + ease, a.rF * 0.8 + ease));
    fill(c, sl.toString(), t.base);
    const ss = new Path().add(capsuleShade(add(a.s, [0, -1.5]), end, a.rU + ease + 0.8, rEnd, 0.4));
    if (sleeve === 'long') ss.add(capsuleShade(a.e, lerp(a.e, a.w, 0.88), a.rF + 0.6 + ease, a.rF * 0.8 + ease, 0.4));
    fill(c, ss.toString(), t.shade);
    if (flex && sleeve === 'short') {
      const { n } = frame(a.s, a.e);
      const up: Pt = n[1] < 0 ? n : [-n[0], -n[1]];
      fill(c, capsule(add(lerp(a.s, a.e, 0.2), up, a.rU * 0.3), add(lerp(a.s, a.e, 0.5), up, a.rU * 0.3), a.rU + ease, a.rU + ease - 0.5), t.base);
    }
    // Cuff / hem.
    const { u, n } = frame(sleeve === 'long' ? a.e : a.s, sleeve === 'long' ? a.w : a.e);
    const cuffAt = sleeve === 'long' ? lerp(a.e, a.w, 0.84) : lerp(a.s, a.e, upTo - 0.04);
    const rc = sleeve === 'long' ? a.rF * 0.8 + ease : rEnd;
    line(c, new Path().M(add(cuffAt, n, rc - 0.4)).L(add(cuffAt, n, -rc + 0.4)).toString(), t.deep, sleeve === 'long' ? 3.2 : 1.8, 0.9);
    void u;
  }
  // Wrist accessories.
  const wristSlot: AccessoryId | null = c.acc.has('watch') ? (a.side === 1 ? 'watch' : null) : c.acc.has('fitness_band') ? (a.side === -1 ? 'fitness_band' : null) : c.acc.has('wristbands') ? 'wristbands' : null;
  if (wristSlot && !c.bust) {
    const a0 = lerp(a.e, a.w, wristSlot === 'wristbands' ? 0.74 : 0.8);
    const a1 = lerp(a.e, a.w, wristSlot === 'wristbands' ? 0.95 : 0.9);
    const rr = a.rF * 0.74 + 1.4;
    const color = wristSlot === 'watch' ? '#2B2D33' : c.accent.base;
    fill(c, capsule(a0, a1, rr, rr), color);
    if (wristSlot === 'watch') {
      const mid = lerp(a0, a1, 0.5);
      fill(c, circle(mid[0], mid[1], rr * 0.72), '#9CC7E8');
      fill(c, circle(mid[0] - 0.6, mid[1] - 0.6, rr * 0.3), '#FFFFFF', 0.6);
    }
    if (wristSlot === 'wristbands') {
      const mid = lerp(a0, a1, 0.5);
      const { n } = frame(a.e, a.w);
      line(c, new Path().M(add(mid, n, rr - 0.3)).L(add(mid, n, -rr + 0.3)).toString(), '#FFFFFF', 1.6, 0.85);
    }
  }
  if (hands) drawHand(c, a);
}

// ───────────── Accessories ─────────────

function drawBelt(c: Ctx) {
  if (!c.acc.has('lifting_belt') || c.bust) return;
  const r = c.r;
  const b = r.b;
  const y = r.waist + 6;
  const w = b.waist + 3.6 + b.belly * 4;
  fill(c, new Path().M([r.cx - w, y - 8]).Q([r.cx, y - 5], [r.cx + w, y - 8]).L([r.cx + w + 0.6, y + 8]).Q([r.cx, y + 11], [r.cx - w - 0.6, y + 8]).Z().toString(), c.accent.shade);
  fill(c, new Path().M([r.cx - w + 2, y - 6.5]).Q([r.cx, y - 3.5], [r.cx + w - 6, y - 6.5]).L([r.cx + w - 6, y + 6]).Q([r.cx, y + 9], [r.cx - w + 2, y + 6]).Z().toString(), c.accent.base);
  fill(c, rrect(r.cx - 6, y - 5, 12, 11, 2), '#D9DCE2');
  fill(c, rrect(r.cx - 3.4, y - 2.5, 6.8, 6, 1.4), c.accent.deep);
}

function drawNeckwear(c: Ctx) {
  const r = c.r;
  if (c.acc.has('necklace')) {
    const b = r.b;
    line(c, smoothOpen([[r.cx - b.neck - 1.5, r.shoulder - 2], [r.cx, r.shoulder + 12], [r.cx + b.neck + 1.5, r.shoulder - 2]]), '#E3BE5C', 1.4);
    fill(c, circle(r.cx, r.shoulder + 14, 2.6), '#E3BE5C');
  }
  if (c.acc.has('towel') && !c.bust) {
    const b = r.b;
    const x = r.cx + b.shoulder - 14;
    const shape: Pt[] = [[x - 8, r.shoulder - 2], [x + 4, r.shoulder - 5], [x + 13, r.shoulder + 2], [x + 10, r.shoulder + 40], [x + 3, r.shoulder + 62], [x - 7, r.shoulder + 60], [x - 4, r.shoulder + 30]];
    fill(c, smoothClosed(shape), c.accent.shade);
    fill(c, smoothClosed(shrink(shape, [x, r.shoulder + 30], 0.86, -1.4, -1)), c.accent.base);
    line(c, new Path().M([x - 6.4, r.shoulder + 50]).L([x + 5, r.shoulder + 52]).M([x - 6, r.shoulder + 55]).L([x + 4.4, r.shoulder + 57]).toString(), '#FFFFFF', 1.8, 0.85);
  }
}

function hairTop(c: Ctx): number {
  const hair = optionOr(HAIR_STYLES, c.f.hair, 'crew') as HairOption;
  return -41 - hair.lift - 3;
}

function drawHeadwear(c: Ctx) {
  const hair = optionOr(HAIR_STYLES, c.f.hair, 'crew') as HairOption;
  const g = H(c);
  const a = c.accent;
  const covering = !!hair.covering;
  // Earrings and earbuds sit under the hats; eyewear on top of everything on the face.
  if (c.acc.has('earrings') && hair.id !== 'hijab') {
    const e = new Path();
    for (const s of [-1, 1]) e.add(circle(c.r.cx + s * 34.5, c.r.head + 17.5, 2.2));
    fill(c, e.toString(), '#E3BE5C');
  }
  if (c.acc.has('earbuds') && hair.id !== 'hijab') {
    const e = new Path();
    for (const s of [-1, 1]) e.add(ellipse(c.r.cx + s * 32.8, c.r.head + 6, 3.2, 3.8)).add(rrect(c.r.cx + s * 32.8 - 1.2, c.r.head + 8, 2.4, 7, 1.2));
    fill(c, e.toString(), '#F5F6F8');
  }
  if (!covering) {
    if (c.acc.has('headband')) {
      const band = new Path().M(g([-37.5, -24])).Q(g([0, -36]), g([37.5, -24])).L(g([38.4, -15])).Q(g([0, -27]), g([-38.4, -15])).Z();
      fill(c, band.toString(), a.base);
      line(c, smoothOpen([g([-37.8, -19.6]), g([0, -31.4]), g([37.8, -19.6])]), '#FFFFFF', 1.6, 0.85);
    }
    if (c.acc.has('beanie')) {
      const lift = Math.min(10, (optionOr(HAIR_STYLES, c.f.hair, 'crew') as HairOption).lift * 0.4);
      mass(c, (m) => smoothClosed([m([-38.5, -18]), m([-40, -36]), m([-28, -54 - lift]), m([0, -60 - lift]), m([28, -54 - lift]), m([40, -36]), m([38.5, -18])]), a, [-8, -40], 0.93);
      fill(c, new Path().M(g([-40, -28])).Q(g([0, -36]), g([40, -28])).L(g([40.5, -14])).Q(g([0, -21]), g([-40.5, -14])).Z().toString(), a.shade);
      const ribs = new Path();
      for (let x = -34; x <= 34; x += 6.8) ribs.M(g([x, -27 - (1 - (x / 40) ** 2) * 7])).L(g([x * 1.01, -15.6 - (1 - (x / 40) ** 2) * 6]));
      line(c, ribs.toString(), a.deep, 1.3, 0.6);
    }
    if (c.acc.has('cap') || c.acc.has('cap_back')) {
      const back = c.acc.has('cap_back');
      const lift = Math.min(8, (optionOr(HAIR_STYLES, c.f.hair, 'crew') as HairOption).lift * 0.3);
      mass(c, (m) => smoothClosed([m([-39, -20]), m([-38, -38]), m([-26, -53 - lift]), m([0, -57 - lift]), m([26, -53 - lift]), m([38, -38]), m([39, -20]), m([0, -24])]), a, [-8, -40], 0.93);
      line(c, smoothOpen([g([0, -57 - lift]), g([-3, -40]), g([-2, -24])]), a.deep, 1.3, 0.55);
      fill(c, circle(g([0, -56 - lift])[0], g([0, -56 - lift])[1], 2.4), a.deep);
      if (back) {
        // Strap opening at the front.
        fill(c, new Path().M(g([-9, -22.4])).Q(g([0, -36]), g([9, -22.4])).Z().toString(), c.hair.base === '' ? a.deep : (hair.id === 'bald' ? c.skin.base : c.hair.base));
        line(c, new Path().M(g([-10, -24])).L(g([10, -24])).toString(), a.deep, 2.2);
      } else {
        const brim = new Path().M(g([-40, -22])).Q(g([0, -30]), g([40, -22])).Q(g([44, -15]), g([30, -12])).Q(g([0, -17]), g([-30, -12])).Q(g([-44, -15]), g([-40, -22])).Z();
        fill(c, brim.toString(), a.deep);
        fill(c, new Path().M(g([-34, -20])).Q(g([0, -27]), g([34, -20])).Q(g([0, -22]), g([-34, -20])).Z().toString(), a.light, 0.35);
      }
    }
  }
  if (c.acc.has('headphones')) {
    const top = hairTop(c);
    line(c, smoothOpen([g([-37, -6]), g([-41, -32]), g([-24, top + 2]), g([0, top - 1]), g([24, top + 2]), g([41, -32]), g([37, -6])]), mixColor(a.base, '#1c1d22', 0.35), 4.6);
    const cups = new Path();
    for (const s of [-1, 1]) cups.add(rrect(c.r.cx + s * 37 - 5.5, c.r.head - 8, 11, 22, 5));
    fill(c, cups.toString(), a.base);
    const pads = new Path();
    for (const s of [-1, 1]) pads.add(rrect(c.r.cx + s * 37 - (s > 0 ? 5.5 : -1.5) - (s > 0 ? 0 : 0), c.r.head - 6, 4, 18, 2));
    fill(c, pads.toString(), a.deep);
  }
  // Eyewear.
  const y = c.r.head + EYE_Y;
  if (c.acc.has('glasses') || c.acc.has('glasses_square')) {
    const round = c.acc.has('glasses');
    const frameCol = '#2B2D33';
    const lens = new Path();
    for (const s of [-1, 1]) lens.add(round ? circle(c.r.cx + s * EYE_X, y + 0.5, 9.2) : rrect(c.r.cx + s * EYE_X - 10, y - 7, 20, 15, 4.5));
    fill(c, lens.toString(), '#BFE3FF', 0.16);
    line(c, lens.toString(), frameCol, 2);
    line(c, new Path().M([c.r.cx - 3.6, y - 1]).Q([c.r.cx, y - 3.5], [c.r.cx + 3.6, y - 1]).M([c.r.cx - EYE_X - (round ? 9.2 : 10), y - 1]).L([c.r.cx - 33, y + 1]).M([c.r.cx + EYE_X + (round ? 9.2 : 10), y - 1]).L([c.r.cx + 33, y + 1]).toString(), frameCol, 2);
  }
  if (c.acc.has('sunglasses')) {
    const lens = new Path();
    for (const s of [-1, 1]) lens.add(new Path().M([c.r.cx + s * 2.5, y - 6]).L([c.r.cx + s * 23.5, y - 6.5]).Q([c.r.cx + s * 23, y + 7], [c.r.cx + s * 12.5, y + 7]).Q([c.r.cx + s * 3, y + 6], [c.r.cx + s * 2.5, y - 6]).Z().toString());
    fill(c, lens.toString(), '#1E2128');
    line(c, new Path().M([c.r.cx - 23, y - 5.5]).L([c.r.cx - 33, y - 1]).M([c.r.cx + 23, y - 5.5]).L([c.r.cx + 33, y - 1]).M([c.r.cx - 3, y - 5.5]).L([c.r.cx + 3, y - 5.5]).toString(), '#1E2128', 2.2);
    const glint = new Path();
    for (const s of [-1, 1]) glint.M([c.r.cx + s * 8, y - 3]).L([c.r.cx + s * 12, y - 3.4]);
    line(c, glint.toString(), '#FFFFFF', 1.8, 0.5);
  }
}

// ───────────── Backgrounds ─────────────

function drawBackdrop(c: Ctx, box: readonly [number, number, number, number]) {
  const bg = optionOr(BACKGROUNDS, c.f.background, 'sky');
  if (!bg.hex || !('scene' in bg)) return;
  const [x, y, w, h] = box;
  if (bg.scene === 'dots') {
    const dots = new Path();
    for (const [dx, dy, rr] of [[0.12, 0.14, 1.6], [0.82, 0.1, 1.2], [0.7, 0.3, 1.8], [0.2, 0.42, 1.1], [0.9, 0.55, 1.4], [0.08, 0.7, 1.6], [0.5, 0.06, 1.1], [0.36, 0.24, 0.9]] as [number, number, number][])
      dots.add(circle(x + w * dx, y + h * dy, rr * (w / 130)));
    fill(c, dots.toString(), '#FFFFFF', 0.6);
    fill(c, circle(x + w * 0.82, y + h * 0.2, w * 0.08), bg.hex2 ?? '#2E3760');
  }
  if (bg.scene === 'sunrise') {
    fill(c, circle(x + w * 0.5, y + h * 0.62, w * 0.42), bg.hex2 ?? '#F39A6B', 0.55);
    fill(c, circle(x + w * 0.5, y + h * 0.62, w * 0.28), bg.hex2 ?? '#F39A6B', 0.6);
  }
  if (bg.scene === 'gym') {
    if (!c.bust) {
      fill(c, rrect(x, c.r.ground - 18, w, y + h - (c.r.ground - 18), 0), bg.hex2 ?? '#8A93A3', 0.55);
      // Plates on a rack at the side.
      const plates = new Path();
      for (const [px, pr] of [[x + 17, 15], [x + 40, 11], [x + w - 20, 15]] as [number, number][]) plates.add(circle(px, c.r.ground - 18 - pr, pr));
      fill(c, plates.toString(), '#5D6573', 0.55);
      fill(c, new Path().add(circle(x + 17, c.r.ground - 33, 4)).add(circle(x + 40, c.r.ground - 29, 3)).add(circle(x + w - 20, c.r.ground - 33, 4)).toString(), '#D9DEE6', 0.8);
    } else {
      const bar = new Path().add(rrect(x + w * 0.04, y + h * 0.4, w * 0.92, h * 0.035, 2));
      fill(c, bar.toString(), '#5D6573', 0.45);
      fill(c, new Path().add(rrect(x + w * 0.06, y + h * 0.28, w * 0.07, h * 0.26, 3)).add(rrect(x + w * 0.87, y + h * 0.28, w * 0.07, h * 0.26, 3)).toString(), '#5D6573', 0.55);
    }
  }
}

// ───────────── Building a drawing ─────────────

function contextFor(f: AvatarFigure, variant: FigureVariant): Ctx {
  return {
    f,
    r: rigFor(f),
    out: [],
    skin: skinTones(optionOr(SKIN_TONES, f.skinTone, 'medium_warm').hex),
    hair: hairTones(optionOr(HAIR_COLORS, f.hairColor, 'dark_brown').hex),
    top: clothTones(optionOr(CLOTHING_COLORS, f.topColor, 'royal').hex),
    bottom: clothTones(optionOr(CLOTHING_COLORS, f.bottomColor, 'charcoal').hex),
    shoes: clothTones(optionOr(CLOTHING_COLORS, f.shoesColor, 'white').hex),
    accent: clothTones(optionOr(CLOTHING_COLORS, f.accentColor, 'red').hex),
    cover: clothTones(optionOr(CLOTHING_COLORS, f.coverColor, 'navy').hex),
    bust: variant === 'bust',
    acc: new Set(f.accessories as AccessoryId[]),
  };
}

/** The head-and-shoulders window for a figure (a square), in figure units. */
export function bustBox(f: AvatarFigure): [number, number, number, number] {
  const r = rigFor(f);
  const hair = optionOr(HAIR_STYLES, f.hair, 'crew') as HairOption;
  const top = r.head - 41 - hair.lift - 4;
  const bottom = r.head + 76;
  const y = Math.min(r.head - 60, top);
  const size = bottom - y;
  return [r.cx - size / 2, y, size, size];
}

/** Full-body window: fixed (so heights compare), widened only when tall hair would be cut off. */
export const FULL_TOP = 44;
export const FULL_ASPECT = VIEW_W / (VIEW_H - FULL_TOP);
export function fullBox(f: AvatarFigure): [number, number, number, number] {
  const r = rigFor(f);
  const hair = optionOr(HAIR_STYLES, f.hair, 'crew') as HairOption;
  const top = Math.min(FULL_TOP, r.head - 41 - hair.lift - 10);
  const h = VIEW_H - top;
  const w = h * FULL_ASPECT;
  return [CX - w / 2, top, w, h];
}

/** Parts of the figure the builder's thumbnails can zoom to. */
export type FocusRegion = 'head' | 'face' | 'eyes' | 'mouth' | 'torso' | 'upper' | 'waist' | 'legs' | 'feet' | 'body';

/** A window on part of the figure (builder thumbnails), in figure units. Square except 'body'. */
export function focusBox(f: AvatarFigure, region: FocusRegion): [number, number, number, number] {
  const fig = normalizeFigure(f);
  const r = rigFor(fig);
  const sq = (cx: number, cy: number, s: number): [number, number, number, number] => [cx - s / 2, cy - s / 2, s, s];
  switch (region) {
    case 'head':
      return bustBox(fig);
    case 'face':
      return sq(r.cx, r.head - 4, 104);
    case 'eyes':
      return sq(r.cx, r.head - 1, 54);
    case 'mouth':
      return sq(r.cx, r.head + 22, 50);
    case 'torso':
      return sq(r.cx, r.shoulder + 36, 120);
    case 'upper':
      // Head to hips with the arms' full reach (poses).
      return sq(r.cx, (r.head - 46 + r.hip) / 2 + 2, 196);
    case 'waist':
      return sq(r.cx, r.waist + 8, 96);
    case 'legs':
      return sq(r.cx, (r.hip + r.ankle) / 2 + 4, 150);
    case 'feet':
      return sq(r.cx, r.ground - 16, 84);
    case 'body': {
      // Head to toe, cropped close (a 1 : 1.3 tile) so builds are easy to tell apart.
      const hair = optionOr(HAIR_STYLES, fig.hair, 'crew') as HairOption;
      const top = r.head - 41 - hair.lift - 8;
      const h = r.ground + 10 - top;
      const w = h / 1.3;
      return [r.cx - w / 2, top, w, h];
    }
  }
}

function build(f: AvatarFigure, variant: FigureVariant): FigureDrawing {
  const c = contextFor(f, variant);
  const box = variant === 'bust' ? bustBox(f) : fullBox(f);
  const bg = optionOr(BACKGROUNDS, f.background, 'sky');
  drawBackdrop(c, box);
  if (!c.bust) fill(c, ellipse(c.r.cx, c.r.ground + 1, 52 + c.r.b.hip * 0.3, 6.5), '#000000', 0.12);
  const hair = hairLayers(c);
  hair.back?.();
  if (!c.bust) {
    drawLegsSkin(c);
    drawBottom(c);
    drawShoes(c);
  }
  drawNeck(c);
  const top = optionOr(TOPS, f.top, 'tee') as TopOption;
  if (top.sleeve === 'none' || top.length !== 'full') drawTorsoSkin(c);
  // Arms reaching behind or beside the body go first; crossed or raised arms after the top.
  const arms = armsFor(c);
  const pose = c.bust ? 'standing' : (f.pose as PoseId);
  const armsInFront = pose === 'arms_crossed' || pose === 'thumbs_up' || pose === 'hands_on_hips';
  if (!armsInFront) for (const a of arms) drawArm(c, a, !c.bust);
  drawTop(c);
  drawBelt(c);
  drawNeckwear(c);
  if (armsInFront) for (const a of arms) drawArm(c, a, true);
  drawEars(c);
  drawFace(c);
  drawEyes(c);
  drawBrows(c);
  drawFacialHair(c);
  drawMouth(c);
  hair.front();
  drawHeadwear(c);
  return { viewBox: box, shapes: merge(c.out), backdrop: bg.hex };
}

/** Joins neighbouring shapes that are painted the same way into one path. */
function merge(shapes: Shape[]): Shape[] {
  const out: Shape[] = [];
  for (const s of shapes) {
    const last = out.at(-1);
    if (last && last.fill === s.fill && last.stroke === s.stroke && last.sw === s.sw && last.opacity === s.opacity && last.rule === s.rule && !s.rule && (s.opacity == null || s.opacity >= 1)) last.d += s.d;
    else out.push({ ...s });
  }
  return out;
}

const cache = new Map<string, FigureDrawing>();
const CACHE_MAX = 160;

/**
 * The drawing for a figure (normalised first, so unknown ids from a newer version fall back
 * to defaults). Cached per figure and variant.
 */
export function drawFigure(figure: AvatarFigure | null | undefined, variant: FigureVariant = 'full'): FigureDrawing {
  const f = normalizeFigure(figure);
  const key = `${variant}|${JSON.stringify(f)}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const d = build(f, variant);
  cache.set(key, d);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return d;
}

let svgSeq = 0;

/** Drawing as a standalone SVG string (previews, docs and tests; the app uses react-native-svg). */
export function figureSvg(figure: AvatarFigure | null | undefined, variant: FigureVariant = 'full', opts: { size?: number; box?: readonly [number, number, number, number]; round?: boolean } = {}): string {
  const d = drawFigure(figure, variant);
  const box = opts.box ?? d.viewBox;
  const size = opts.size ?? 200;
  const w = variant === 'full' && !opts.box ? size * (box[2] / box[3]) : size;
  const bg = d.backdrop ? `<rect x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}" fill="${d.backdrop}"${opts.round ? ` rx="${box[2] / 2}"` : ''}/>` : '';
  const body = d.shapes
    .map((s) =>
      s.stroke
        ? `<path d="${s.d}" fill="none" stroke="${s.stroke}" stroke-width="${s.sw}" stroke-linecap="round" stroke-linejoin="round"${s.opacity != null ? ` opacity="${s.opacity}"` : ''}/>`
        : `<path d="${s.d}" fill="${s.fill}"${s.opacity != null ? ` opacity="${s.opacity}"` : ''}${s.rule ? ' fill-rule="evenodd"' : ''}/>`,
    )
    .join('');
  // A unique clip id: several of these SVGs can share one HTML page.
  const id = `fc${++svgSeq}`;
  const clip = opts.round ? `<clipPath id="${id}"><circle cx="${box[0] + box[2] / 2}" cy="${box[1] + box[3] / 2}" r="${box[2] / 2}"/></clipPath>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w)}" height="${size}" viewBox="${box.join(' ')}">${clip}<g${opts.round ? ` clip-path="url(#${id})"` : ''}>${bg}${body}</g></svg>`;
}
