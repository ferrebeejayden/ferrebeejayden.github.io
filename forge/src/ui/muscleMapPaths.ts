/**
 * Static path data for the front / back anatomical muscle map.
 *
 * Pure TypeScript — no React / React Native imports — so it can be unit tested and
 * rendered by Node preview scripts (`node scripts/preview-muscle-map.mjs`). Paths are
 * generated once at module load from hand-authored outline points (smoothed by `shape`)
 * and exported as plain SVG `d` strings.
 *
 * Coordinate system: one figure occupies `BODY_VIEWBOX` (0 0 FIGURE_WIDTH FIGURE_HEIGHT);
 * points are authored around a centre line at x = 100 and shifted into it. Only the
 * viewer's left half of every bilateral muscle is authored; the right half is mirrored
 * about the centre line, so the figure is exactly symmetric.
 */
import type { MuscleId } from '@/core/types';

export const FIGURE_WIDTH = 150;
export const FIGURE_HEIGHT = 440;
export const BODY_VIEWBOX = `0 0 ${FIGURE_WIDTH} ${FIGURE_HEIGHT}`;

export interface MusclePath {
  muscle: MuscleId;
  d: string;
}

export type MuscleMapSide = 'front' | 'back';

/** Rendering constants (viewBox units) shared by `MuscleMap` and the preview script. */
export const MUSCLE_MAP_STYLE = {
  /** Silhouette outline pass; half of it shows outside the body. */
  outlineWidth: 2,
  /** Stroke around every muscle; together with the authored gaps it forms the seams. */
  muscleStrokeWidth: 0.7,
  /** Silhouette (non-muscle) tint = mix(background, base, bodyMix). */
  bodyMix: 0.5,
  /** Extra height reserved under each figure for its caption. */
  labelHeight: 22,
  labelFontSize: 11,
  /** Baseline of the caption, measured from the top of the figure. */
  labelBaseline: FIGURE_HEIGHT + 15,
} as const;

/** Smallest on-screen caption size (px): a map drawn small scales its "Front" / "Back" up to it. */
export const MIN_LABEL_PX = 11;

export interface MuscleLabelMetrics {
  /** Caption font size, band height and baseline, all in viewBox units. */
  fontSize: number;
  height: number;
  baseline: number;
}

/** Caption metrics for `figures` figures drawn `width` px wide in total. */
export function muscleLabelMetrics(width: number, figures: number): MuscleLabelMetrics {
  const s = MUSCLE_MAP_STYLE;
  const px = width > 0 && figures > 0 ? width / (FIGURE_WIDTH * figures) : 1;
  const k = Math.max(1, MIN_LABEL_PX / (s.labelFontSize * px));
  return { fontSize: s.labelFontSize * k, height: s.labelHeight * k, baseline: FIGURE_HEIGHT + (s.labelBaseline - FIGURE_HEIGHT) * k };
}

// ---------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------

/** [x, y, smoothness?]. Smoothness: 0 = sharp corner … 1 = fully smooth (default). */
type Pt = readonly [number, number] | readonly [number, number, number];

/** Points are authored around a centre line at x = 100 and shifted into the viewBox. */
const AUTHOR_CX = 100;
const SHIFT = FIGURE_WIDTH / 2 - AUTHOR_CX;

function num(v: number): string {
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
}

/**
 * Closed smooth outline through the given points (centripetal Catmull-Rom, emitted as
 * cubic Béziers, so the curve never loops or wildly overshoots). A point's smoothness
 * scales its tangent: 1 = round, 0 = hard corner/tip.
 */
function shape(points: readonly Pt[]): string {
  const p = points.map((pt) => ({ x: pt[0] + SHIFT, y: pt[1], s: pt[2] ?? 1 }));
  const n = p.length;
  const len = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(1e-3, Math.sqrt(Math.hypot(a.x - b.x, a.y - b.y)));
  let d = `M${num(p[0].x)} ${num(p[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n];
    const p1 = p[i];
    const p2 = p[(i + 1) % n];
    const p3 = p[(i + 2) % n];
    const d1 = len(p0, p1);
    const d2 = len(p1, p2);
    const d3 = len(p2, p3);
    const k1 = 3 * d1 * (d1 + d2);
    const k2 = 3 * d3 * (d3 + d2);
    const c1x = (d1 * d1 * p2.x - d2 * d2 * p0.x + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * p1.x) / k1;
    const c1y = (d1 * d1 * p2.y - d2 * d2 * p0.y + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * p1.y) / k1;
    const c2x = (d3 * d3 * p1.x - d2 * d2 * p3.x + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * p2.x) / k2;
    const c2y = (d3 * d3 * p1.y - d2 * d2 * p3.y + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * p2.y) / k2;
    d += `C${num(p1.x + (c1x - p1.x) * p1.s)} ${num(p1.y + (c1y - p1.y) * p1.s)} ` + `${num(p2.x + (c2x - p2.x) * p2.s)} ${num(p2.y + (c2y - p2.y) * p2.s)} ${num(p2.x)} ${num(p2.y)}`;
  }
  return `${d}Z`;
}

/** Mirror authored points about the figure's centre line. */
function mirror(points: readonly Pt[]): Pt[] {
  return points.map((pt) => (pt.length === 3 ? [2 * AUTHOR_CX - pt[0], pt[1], pt[2]] : [2 * AUTHOR_CX - pt[0], pt[1]]));
}

/**
 * A shape that straddles the centre line: `half` runs from a point on the centre line
 * (x = 100), down the viewer's left side, to another point on the centre line.
 */
function symmetric(half: readonly Pt[]): string {
  return shape([...half, ...mirror(half.slice(1, -1)).reverse()]);
}

/** Left + mirrored right copy of a bilateral outline piece. */
function both(points: readonly Pt[]): string[] {
  return [shape(points), shape(mirror(points))];
}

/** Left + mirrored right copy of a bilateral muscle. */
function pair(muscle: MuscleId, ...polys: (readonly Pt[])[]): MusclePath[] {
  return polys.flatMap((pts) => [
    { muscle, d: shape(pts) },
    { muscle, d: shape(mirror(pts)) },
  ]);
}

// ---------------------------------------------------------------------------------
// Silhouette (drawn as a neutral base layer under the muscles)
// ---------------------------------------------------------------------------------

const HEAD_FRONT: Pt[] = [
  [100, 9],
  [91, 10.5],
  [85, 16],
  [82.5, 25],
  [82.5, 36],
  [84, 46],
  [88, 54],
  [94, 59.5],
  [100, 61],
];

/** From behind the jaw is hidden and the neck shows below the skull. */
const HEAD_BACK: Pt[] = [
  [100, 9],
  [91, 10.5],
  [85, 16],
  [82.5, 25],
  [82.5, 36],
  [84, 45],
  [87.5, 51.5],
  [93, 55],
  [100, 56],
];

const EAR: Pt[] = [
  [81.5, 33],
  [83.5, 32.5],
  [84, 44],
  [82.5, 45.5],
  [80.5, 40],
];

const NECK: Pt[] = [
  [100, 50],
  [90.5, 52],
  [90, 62],
  [89, 70],
  [86, 78],
  [100, 80],
];

const TORSO: Pt[] = [
  [100, 62],
  [90.5, 62],
  [84, 66.5],
  [74, 72],
  [63, 77],
  [59, 88],
  [60, 104],
  [62, 116],
  [65, 134],
  [68.5, 152],
  [70, 166],
  [69, 180],
  [67, 194],
  [65.5, 210],
  [67, 222],
  [76, 229],
  [88, 232.5],
  [100, 234],
];

const ARM: Pt[] = [
  [64, 75.5],
  [56, 76.5],
  [49, 80.5],
  [44.5, 89],
  [43, 100],
  [43, 114],
  [42.5, 130],
  [41.5, 147],
  [40.5, 161],
  [39, 173],
  [38.5, 188.4],
  [40, 203.8],
  [42.5, 217],
  [44, 225.8, 0.5],
  [55, 226.9, 0.5],
  [56.5, 210.4],
  [58.5, 192.8],
  [60.5, 177.4],
  [62, 164.2],
  [62.5, 150],
  [63, 134],
  [63.5, 118],
  [64.5, 104],
  [66.5, 88],
];

/** Relaxed hand, palm forward: thumb on the outside. */
const HAND: Pt[] = [
  [44.8, 223],
  [42.4, 229],
  [40.8, 235.5],
  [40.6, 241.5],
  [42, 245.5, 0.6],
  [43.4, 246, 0.6],
  [44, 252],
  [46.6, 258],
  [50, 260.4],
  [53.4, 258.4],
  [55.4, 252],
  [56.4, 243],
  [56.6, 233],
  [55.8, 225],
];

const LEG: Pt[] = [
  [82, 196],
  [70, 199],
  [64, 207],
  [62.5, 220],
  [63, 236],
  [64.5, 254],
  [67, 272],
  [69.5, 290],
  [71, 304],
  [71.5, 316],
  [69.8, 330],
  [69.2, 343],
  [71.2, 360],
  [74, 378],
  [76.5, 394],
  [77.5, 406],
  [83.5, 409],
  [90, 406],
  [90.5, 394],
  [91, 378],
  [93.4, 362],
  [96, 346],
  [96.6, 333],
  [95.4, 320],
  [94.5, 308],
  [95.5, 292],
  [97, 274],
  [98.5, 256],
  [99.5, 242],
  [100.5, 232],
  [100.5, 200],
];

const FOOT_FRONT: Pt[] = [
  [78, 402],
  [75.5, 412],
  [74, 422],
  [74.5, 430],
  [79, 434],
  [86, 435],
  [93, 434],
  [96, 430],
  [95, 421],
  [93, 411],
  [91, 402],
];

const FOOT_BACK: Pt[] = [
  [78, 402],
  [76, 412],
  [76.4, 424],
  [80, 431],
  [86, 433],
  [91.6, 430],
  [93.4, 420],
  [92.4, 410],
  [90.6, 402],
];

function silhouette(head: readonly Pt[], foot: readonly Pt[]): string[] {
  return [...both(LEG), ...both(foot), ...both(ARM), ...both(HAND), symmetric(TORSO), symmetric(NECK), ...both(EAR), symmetric(head)];
}

export const FRONT_OUTLINE: string[] = silhouette(HEAD_FRONT, FOOT_FRONT);
export const BACK_OUTLINE: string[] = silhouette(HEAD_BACK, FOOT_BACK);

// ---------------------------------------------------------------------------------
// Pieces shared by both views
// ---------------------------------------------------------------------------------

const SIDE_DELT: Pt[] = [
  [55, 77.2],
  [59.4, 78.4],
  [55.2, 89.5],
  [53.2, 101],
  [52.4, 112],
  [53.4, 122.6, 0.2],
  [48.6, 117.4],
  [45.2, 109],
  [44.2, 99],
  [45.6, 89],
  [50, 80.8],
];

// ---------------------------------------------------------------------------------
// Front view
// ---------------------------------------------------------------------------------

export const FRONT_MUSCLES: MusclePath[] = [
  // Sternocleidomastoid
  ...pair('neck', [
    [89, 57],
    [92.5, 58.5],
    [96.5, 69],
    [98.5, 78, 0.3],
    [93, 79, 0.3],
    [90, 68],
  ]),
  // Upper trapezius above the collarbone
  ...pair('traps', [
    [89.4, 62.4, 0.4],
    [89.6, 70.4],
    [88, 76.8, 0.4],
    [79, 77.4],
    [70.4, 76.4, 0.2],
    [75, 72.6],
    [81.4, 68.8],
    [86.2, 65.6],
  ]),
  ...pair('front_delts', [
    [64.8, 77.4],
    [71.2, 79.8, 0.5],
    [68.4, 89],
    [65.4, 98],
    [62, 107],
    [58.4, 115.5],
    [55, 123, 0.2],
    [54, 113],
    [54.8, 100],
    [56.6, 89.5],
    [60.6, 79.6],
  ]),
  ...pair('side_delts', SIDE_DELT),
  // Pectoralis major
  ...pair('chest', [
    [99, 83, 0.3],
    [90, 81.5],
    [80, 82],
    [73.5, 83.5],
    [69.5, 91.5],
    [66.5, 100.5],
    [63.5, 108, 0.4],
    [67, 114.4],
    [73.6, 120.2],
    [82.4, 124.2],
    [91.4, 124.8],
    [97, 122.6],
    [99, 120, 0.3],
  ]),
  ...pair('biceps', [
    [53.6, 126, 0.3],
    [58.4, 118.4],
    [62.2, 111.4, 0.5],
    [63.2, 122],
    [62.8, 136],
    [61.5, 149],
    [59, 157.5],
    [55.5, 163.5, 0.5],
    [51.5, 163],
    [48, 155],
    [46, 144],
    [45.2, 131],
    [45.6, 120, 0.5],
  ]),
  ...pair(
    'forearms',
    // Brachioradialis / wrist extensors (thumb side)
    [
      [44.5, 150, 0.5],
      [47, 160],
      [48.5, 173],
      [48.5, 190.6],
      [47.5, 208.2],
      [46, 221.4, 0.2],
      [43.5, 210.4],
      [40.5, 195],
      [39.5, 179.6],
      [40.5, 166.4],
      [42.5, 156],
    ],
    // Wrist flexors
    [
      [56.5, 165.8, 0.5],
      [61, 165.3],
      [61.2, 175.2],
      [59.8, 188.4],
      [57.5, 203.8],
      [55, 218.1],
      [52.5, 222.5, 0.3],
      [50.5, 210.4],
      [50, 192.8],
      [50, 177.4],
      [52.5, 168.6],
    ],
  ),
  // Rectus abdominis: three blocks above the navel + the lower portion
  ...pair(
    'abs',
    [
      [98.9, 126.5, 0.3],
      [90.5, 125.8, 0.35],
      [86.8, 129.5, 0.35],
      [86.4, 143.2, 0.35],
      [98.9, 144, 0.3],
    ],
    [
      [98.9, 146.3, 0.3],
      [86.4, 145.6, 0.35],
      [86.4, 161.4, 0.35],
      [98.9, 162, 0.3],
    ],
    [
      [98.9, 164.3, 0.3],
      [86.4, 163.7, 0.35],
      [86.6, 179.4, 0.35],
      [98.9, 180, 0.3],
    ],
    [
      [98.9, 182.3, 0.3],
      [86.6, 181.7, 0.35],
      [87.6, 197],
      [91, 208],
      [95.5, 214, 0.5],
      [98.9, 215.5, 0.3],
    ],
  ),
  // External obliques
  ...pair('obliques', [
    [85.3, 128],
    [85.2, 150],
    [85.4, 172],
    [86.4, 192],
    [89.5, 205.5, 0.3],
    [82, 202],
    [74, 196.5],
    [69.5, 188],
    [68.6, 176],
    [69, 164],
    [68, 152],
    [67.4, 142.6],
    [70.6, 136.4],
    [74.6, 131.4],
    [78.8, 127.2],
    [82.6, 125.8],
  ]),
  // Tensor fasciae latae (outer hip)
  ...pair('abductors', [
    [68.5, 199.5],
    [72.2, 202.5],
    [73.2, 211],
    [71.6, 224],
    [69, 236],
    [66.5, 246, 0.3],
    [64, 236],
    [63.3, 222],
    [64.2, 208],
  ]),
  // Iliopsoas / pectineus below the inguinal ligament
  ...pair('hip_flexors', [
    [77.8, 203.6, 0.4],
    [86, 211],
    [94.6, 218.6, 0.4],
    [92.4, 225],
    [88.6, 233],
    [85.6, 239.6, 0.2],
    [83.6, 230],
    [80.4, 216],
  ]),
  ...pair(
    'quads',
    // Vastus lateralis
    [
      [73, 225, 0.3],
      [72.1, 234],
      [71.3, 250],
      [71.7, 268],
      [73.1, 284],
      [75.4, 297],
      [76.2, 302, 0.3],
      [73.2, 305.5, 0.4],
      [70.8, 299],
      [68.6, 287],
      [66.4, 270],
      [64.6, 256],
      [65.2, 250.5, 0.5],
      [68, 247.4],
      [70.4, 238.5],
    ],
    // Rectus femoris
    [
      [75.6, 207.5, 0.4],
      [78.8, 218],
      [82, 231],
      [84.6, 243],
      [86.6, 255],
      [87.4, 267],
      [86.4, 280],
      [83.6, 293],
      [80.4, 301.5, 0.3],
      [77.4, 296],
      [75, 284],
      [73.4, 268],
      [73, 250],
      [73.6, 232],
      [74.4, 218],
    ],
    // Vastus medialis (teardrop above the knee)
    [
      [88.8, 266.2, 0.3],
      [92.2, 274.4],
      [94.8, 281],
      [95.2, 290],
      [93.8, 300],
      [90.2, 306.6],
      [85.6, 307.8],
      [82.6, 303.6],
      [85, 294],
      [87.6, 282],
      [88.6, 273],
    ],
  ),
  ...pair('adductors', [
    [96.8, 220.4, 0.4],
    [99.2, 226],
    [99.8, 236],
    [99.4, 248],
    [98.4, 259],
    [97.4, 269],
    [96.2, 277, 0.2],
    [93.8, 271.4],
    [90.6, 265],
    [88.4, 256.4],
    [86.6, 246],
    [87.2, 240.8],
    [90.4, 234],
    [93.8, 227.4],
  ]),
  // Medial gastrocnemius / soleus + lateral calf, the parts visible from the front
  ...pair(
    'calves',
    [
      [90.6, 321, 0.4],
      [94.8, 327],
      [96.2, 337],
      [95.6, 349],
      [93.2, 361],
      [91, 372],
      [89.6, 383, 0.5],
      [87.8, 373],
      [87, 358],
      [87.2, 342],
      [88.2, 329],
    ],
    [
      [71.8, 321, 0.4],
      [74.8, 327],
      [75.8, 343],
      [76.4, 360],
      [77.8, 376],
      [78, 387, 0.5],
      [75.4, 380],
      [72.4, 368],
      [70.2, 354],
      [69.8, 338],
    ],
  ),
];

/** Muscles drawn for anatomical completeness only; always rendered in the base colour. */
export const FRONT_UNTRACKED: string[] = [
  // Serratus anterior
  ...both([
    [64.4, 117.6, 0.6],
    [70.6, 120.4],
    [76.6, 123.4, 0.3],
    [70.4, 125],
    [65, 123.8],
  ]),
  ...both([
    [65.2, 126.4, 0.6],
    [70.2, 127.6],
    [74.4, 129.4, 0.3],
    [69.4, 132.6],
    [66, 132.6],
  ]),
  // Tibialis anterior
  ...both([
    [77.4, 321, 0.4],
    [81.4, 324],
    [83.2, 337],
    [82.6, 354],
    [81.4, 368],
    [80.4, 382, 0.5],
    [79, 373],
    [77.8, 360],
    [77.2, 344],
    [76.8, 331],
  ]),
];

// ---------------------------------------------------------------------------------
// Back view
// ---------------------------------------------------------------------------------

export const BACK_MUSCLES: MusclePath[] = [
  // Splenius, beside the upper trapezius
  ...pair('neck', [
    [91, 55.4, 0.4],
    [94.4, 56.4],
    [92.2, 61],
    [90.6, 64.8, 0.2],
    [90.2, 60.4],
  ]),
  // Upper trapezius
  ...pair('traps', [
    [98.9, 57.4, 0.3],
    [95.6, 58],
    [93.6, 62.2],
    [91.8, 66.2],
    [88, 66.8],
    [82, 69.4],
    [74.6, 73.4],
    [68.6, 76.4],
    [65.6, 80.4, 0.3],
    [72.4, 86.4],
    [80.6, 91.6],
    [88.4, 96.6],
    [94.4, 99.8],
    [98.9, 101.2, 0.3],
  ]),
  ...pair('rear_delts', [
    [60.8, 79.6],
    [64.6, 83.8, 0.5],
    [67.4, 88.4],
    [65.6, 96.4],
    [62.4, 105],
    [58.8, 113.6],
    [55, 123, 0.2],
    [54, 113],
    [54.8, 100],
    [56.6, 89.5],
    [58.9, 83.4],
  ]),
  ...pair('side_delts', SIDE_DELT),
  ...pair(
    'upper_back',
    // Middle / lower trapezius over the rhomboids
    [
      [98.9, 102.8, 0.3],
      [94, 101.4],
      [88, 98.4],
      [81.6, 94.8, 0.3],
      [84.6, 104],
      [87.6, 116],
      [91.2, 130],
      [95, 143],
      [98.9, 154, 0.2],
    ],
    // Infraspinatus / teres minor over the shoulder blade
    [
      [79.6, 94, 0.4],
      [82.8, 104],
      [85.6, 115],
      [86, 124, 0.4],
      [80.4, 125.4],
      [74, 122.4],
      [68.4, 116.6],
      [64.8, 110.4],
      [66.8, 100.4],
      [69.2, 91.4],
      [74, 90.2],
    ],
    // Teres major
    [
      [63.6, 113.2, 0.4],
      [68, 119.2],
      [74, 125],
      [80.6, 127.8],
      [86, 126.8, 0.4],
      [84.8, 132.6],
      [79.6, 134.4],
      [72.8, 131.6],
      [67.2, 126],
      [63.6, 119.4],
    ],
  ),
  ...pair('lats', [
    [64, 121.6, 0.5],
    [67.8, 128.4],
    [73, 134],
    [80, 136.6],
    [86, 135.6],
    [93, 143.5],
    [94.8, 151],
    [91.6, 160],
    [89, 170],
    [88, 182],
    [88.4, 193, 0.2],
    [82, 185],
    [76, 175.6],
    [71.8, 165],
    [69.2, 152],
    [66.6, 138],
  ]),
  // External oblique, flank
  ...pair('obliques', [
    [70.4, 166.4, 0.4],
    [74.6, 177],
    [80.6, 186.2],
    [86, 192.6, 0.3],
    [79, 193.4],
    [72.4, 192.4],
    [68.2, 189.6],
    [68.4, 180],
    [69.4, 172],
  ]),
  // Erector spinae
  ...pair('lower_back', [
    [98.9, 157, 0.3],
    [95.4, 156.6],
    [92.6, 160.6],
    [90.4, 170],
    [89.6, 182],
    [90.4, 194],
    [93, 204],
    [96.4, 209.6],
    [98.9, 210.4, 0.3],
  ]),
  ...pair(
    'triceps',
    // Lateral head
    [
      [45, 117.4, 0.4],
      [49.4, 121.4],
      [53.6, 126.4],
      [54.4, 138],
      [53.4, 150],
      [50.8, 158, 0.2],
      [47.2, 151],
      [45, 141],
      [44.2, 128],
    ],
    // Long head
    [
      [62.4, 111.4, 0.4],
      [63.4, 122],
      [63.2, 135],
      [62.2, 147],
      [60, 156],
      [56.6, 161.5, 0.2],
      [55.6, 150],
      [55.6, 137],
      [56.2, 128],
      [59, 118.6],
    ],
  ),
  ...pair(
    'forearms',
    [
      [44.6, 156, 0.4],
      [47.6, 164.2],
      [49, 177.4],
      [48.8, 192.8],
      [47.6, 208.2],
      [46, 221.4, 0.2],
      [43.4, 210.4],
      [40.4, 195],
      [39.4, 179.6],
      [40.4, 166.4],
    ],
    [
      [53, 164.6, 0.4],
      [58.8, 164.2],
      [61.2, 170.8],
      [60.6, 184],
      [58.6, 199.4],
      [55.6, 214.8],
      [52.6, 222.5, 0.2],
      [50.8, 210.4],
      [50.4, 192.8],
      [50.6, 177.4],
    ],
  ),
  // Gluteus medius (outer hip)
  ...pair('abductors', [
    [67.6, 193.4, 0.4],
    [74, 195.4],
    [80.6, 196.2],
    [85.4, 197.6, 0.3],
    [81.6, 201.4],
    [76.4, 205.4],
    [71.2, 210.8],
    [66.8, 217.6, 0.3],
    [65.6, 208],
    [66, 199.6],
  ]),
  // Gluteus maximus
  ...pair('glutes', [
    [98.9, 214, 0.3],
    [95.6, 212],
    [91.4, 207],
    [85.6, 203.4],
    [79.4, 206.4],
    [73.4, 211.6],
    [68.4, 218.6],
    [66.2, 228.4],
    [66.8, 238.4],
    [70.4, 246.8],
    [76.6, 252.4],
    [84.4, 255.4],
    [92, 256],
    [98.9, 254.4, 0.3],
  ]),
  // Adductor magnus (inner thigh)
  ...pair('adductors', [
    [94.6, 258.4, 0.4],
    [99.2, 258.4, 0.4],
    [98.4, 265],
    [97.2, 274],
    [95.8, 284, 0.2],
    [94.4, 278],
    [93.6, 268],
  ]),
  ...pair(
    'hamstrings',
    // Biceps femoris
    [
      [66.4, 251.4, 0.6],
      [70.8, 251],
      [76, 255.2],
      [80.4, 258.8, 0.6],
      [81, 270],
      [81, 284],
      [79.8, 298],
      [77, 310],
      [74.6, 316, 0.2],
      [71.6, 306],
      [69.4, 292],
      [67, 276],
      [65.2, 262],
    ],
    // Semitendinosus / semimembranosus
    [
      [82.4, 260.6, 0.6],
      [87.4, 258.4],
      [92.4, 258.8, 0.6],
      [91.8, 268],
      [92.6, 280],
      [94.4, 290],
      [94, 300],
      [91.6, 310],
      [89, 318, 0.2],
      [85.6, 310],
      [83, 298],
      [82, 284],
      [82.2, 270],
    ],
  ),
  ...pair(
    'calves',
    // Gastrocnemius, lateral head
    [
      [72.6, 322, 0.4],
      [77.4, 318.6],
      [81.4, 320],
      [82.6, 330],
      [82.2, 344],
      [80.4, 358],
      [78.4, 366, 0.2],
      [74.6, 356],
      [71.2, 344],
      [70.4, 332],
    ],
    // Gastrocnemius, medial head
    [
      [84.2, 320.4],
      [89.4, 318.6],
      [93.4, 322, 0.4],
      [95.8, 332],
      [95.4, 346],
      [92.8, 360],
      [89.8, 372, 0.2],
      [86.6, 362],
      [84.4, 348],
      [83.8, 332],
    ],
    // Soleus, lateral
    [
      [71, 348.6, 0.4],
      [74.2, 358.4],
      [78.2, 368.6, 0.4],
      [79.6, 378],
      [79.2, 390, 0.2],
      [76.4, 382],
      [73, 368],
      [70.8, 356],
    ],
    // Soleus, medial
    [
      [95.6, 350, 0.4],
      [94, 361],
      [91.8, 374],
      [90.6, 386, 0.2],
      [89.8, 378],
      [90.8, 366],
    ],
  ),
];

/** Muscles drawn for anatomical completeness only; always rendered in the base colour. */
export const BACK_UNTRACKED: string[] = [];

// ---------------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------------

/** Which view(s) each muscle is drawn in, e.g. to pick the best view for an exercise. */
export const MUSCLE_VIEWS: Partial<Record<MuscleId, MuscleMapSide[]>> = {};
for (const [side, list] of [
  ['front', FRONT_MUSCLES],
  ['back', BACK_MUSCLES],
] as const) {
  for (const { muscle } of list) {
    const sides = (MUSCLE_VIEWS[muscle] ??= []);
    if (!sides.includes(side)) sides.push(side);
  }
}

// ---------------------------------------------------------------------------------
// Static SVG markup (share images): the same layers `MuscleMap` draws
// ---------------------------------------------------------------------------------

export interface FigureMarkupColors {
  /** Untrained muscle fill. */
  base: string;
  /** Seams and outline (usually the colour the figure sits on). */
  outline: string;
  /** Silhouette fill (head, hands, joints). */
  body: string;
}

/**
 * One figure as an SVG `<g>` string in viewBox units (FIGURE_WIDTH × FIGURE_HEIGHT), each
 * muscle filled with `fills[muscle]` or `colors.base`. Colours must be plain hex or rgb().
 */
export function figureMarkup(side: MuscleMapSide, fills: Partial<Record<MuscleId, string>>, colors: FigureMarkupColors): string {
  const outline = side === 'front' ? FRONT_OUTLINE : BACK_OUTLINE;
  const muscles = side === 'front' ? FRONT_MUSCLES : BACK_MUSCLES;
  const untracked = side === 'front' ? FRONT_UNTRACKED : BACK_UNTRACKED;
  const paths = (list: readonly string[]) => list.map((d) => `<path d="${d}"/>`).join('');
  const byFill = new Map<string, string[]>();
  for (const m of muscles) {
    const f = fills[m.muscle] ?? colors.base;
    const list = byFill.get(f);
    if (list) list.push(m.d);
    else byFill.set(f, [m.d]);
  }
  const s = MUSCLE_MAP_STYLE;
  return [
    `<g fill="none" stroke="${colors.outline}" stroke-width="${s.outlineWidth}" stroke-linejoin="round">${paths(outline)}</g>`,
    `<g fill="${colors.body}">${paths(outline)}</g>`,
    `<g stroke="${colors.outline}" stroke-width="${s.muscleStrokeWidth}" stroke-linejoin="round">`,
    untracked.length ? `<g fill="${colors.base}">${paths(untracked)}</g>` : '',
    ...[...byFill].map(([fill, ds]) => `<g fill="${fill}">${paths(ds)}</g>`),
    '</g>',
  ].join('');
}
