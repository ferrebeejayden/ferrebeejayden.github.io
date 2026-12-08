/**
 * Movement demonstrations: original, simple stick-figure animations of the main movement
 * patterns (pure data and maths; no React). Each animation is a few key poses of one figure on
 * the 48-unit grid of the static pictograms (drawn with a margin, `VIEW_BOX`). Poses are joint
 * angles, so every frame keeps the same bone lengths and the figure moves along arcs instead of
 * shrinking between poses. Hands or feet that hold a point (the floor, a bar) are solved with
 * two-bone reach at every frame, so they stay put while the body moves.
 *
 * Coverage is chosen per exercise family (`MOVEMENT_FAMILIES`), not per movement pattern: an
 * animation is only used where it matches how the exercise is actually done (a lying press for
 * bench presses, not for dips). Every other exercise keeps its static pictogram. The drawings
 * are deliberately simplified (one side of the body, no grip or foot detail) and are always
 * shown next to the written steps; they are not technique videos.
 *
 * Angles are in degrees in screen space: 0 points right, 90 down, -90 up. Side views face right.
 */

export type Pt = readonly [number, number];

/** Bone lengths on the 48-unit grid (shared by every animation unless overridden). */
export const BONES = {
  torso: 13,
  neck: 4.6,
  upperArm: 6.5,
  forearm: 6.2,
  thigh: 8.5,
  shin: 8.5,
  foot: 3.4,
} as const;
export type Bones = { -readonly [K in keyof typeof BONES]: number };

export const HEAD_R = 3.4;
/** Front views: shoulder and hip joints sit this far either side of the centre line. */
const SHOULDER_HALF = 3.2;
const HIP_HALF = 1.4;
const CENTRE = 24;

/** The drawing area: the 48 grid with a 4-unit margin, so arms overhead and jumps fit. */
export const VIEW = { x: -4, y: -4, size: 56 } as const;
export const VIEW_BOX = `${VIEW.x} ${VIEW.y} ${VIEW.size} ${VIEW.size}`;

export type JointName = 'hip' | 'shoulder' | 'head' | 'elbow0' | 'hand0' | 'elbow1' | 'hand1' | 'knee0' | 'ankle0' | 'toe0' | 'knee1' | 'ankle1' | 'toe1';

/** A point on the figure: a joint, or the midpoint of two joints. */
export type Spot = JointName | readonly [JointName, JointName];

/**
 * A shift from a point in the figure's own frame: `along` the torso towards the head (+) and
 * towards the `front` of the body (+). Used for things that move with the body, such as a bar
 * resting on the upper back.
 */
export type Offset = readonly [along: number, front: number];

/**
 * An arm by absolute segment angles, or a hand that reaches a fixed point (`reach`), or a hand
 * that holds something carried by the body (`grab`: a spot on the torso or legs plus an offset).
 * `bend` picks the side the elbow goes (1 = clockwise of the straight line, -1 = anticlockwise).
 */
export type Limb = { a: number; b: number } | { reach: Pt; bend: 1 | -1 } | { grab: Spot; offset?: Offset; bend: 1 | -1 };
/** A leg by absolute angles, or an ankle that stays on a fixed point. */
export type Leg = { thigh: number; shin: number; foot: number } | { reach: Pt; bend: 1 | -1; foot: number };

export interface Pose {
  /** Where the anchor joint is in this pose. */
  at: Pt;
  /** Hip → shoulder. */
  torso: number;
  /** Shoulder → head centre (default: the torso angle). */
  neck?: number;
  /** Side views: near arm first, then an optional far arm. Front views: the viewer's right arm (mirrored). */
  arms: Limb[];
  /** As `arms`, for legs. */
  legs: Leg[];
}

export type Prop =
  /** A ring: a plate, dumbbell or pad seen end-on. Drawn in the equipment colour. */
  | { kind: 'weight'; at: Spot; r: number; offset?: Offset }
  /** A bar between two joints (front views), drawn past the hands with plates at the ends. */
  | { kind: 'bar'; from: JointName; to: JointName; overhang: number }
  /** A cable from a point on the figure to a fixed pulley. */
  | { kind: 'cable'; from: Spot; to: Pt }
  /** A short line through a point at a fixed angle (a foot plate). */
  | { kind: 'plate'; at: Spot; angle: number; length: number; offset?: Offset };

export interface MovementSpec {
  /** Plain name of what is shown, e.g. "Lying press". */
  label: string;
  view: 'side' | 'front';
  /** The joint that stays where each pose's `at` says (feet on the floor, shoulders on a bench…). */
  anchor: JointName;
  /** Key poses in order: the start position first, the turning point last. At least two. */
  frames: Pose[];
  /** Fixed lines (floor, bench, machine) on the 48 grid. */
  scenery?: string[];
  props?: Prop[];
  /** Bone length overrides, e.g. foreshortened thighs in a seated front view. */
  bones?: Partial<Bones>;
  /** Words for the two ends of the movement, shown under the static frames. */
  ends: [start: string, end: string];
}

export interface ResolvedPose {
  at: Pt;
  torso: number;
  neck: number;
  arms: { a: number; b: number }[];
  legs: { thigh: number; shin: number; foot: number }[];
}

export type Joints = Partial<Record<JointName, Pt>>;

// ───────────────────────── maths ─────────────────────────

const rad = (deg: number) => (deg * Math.PI) / 180;
const dir = (deg: number, len: number): Pt => [Math.cos(rad(deg)) * len, Math.sin(rad(deg)) * len];
const add = (p: Pt, q: Pt): Pt => [p[0] + q[0], p[1] + q[1]];
const sub = (p: Pt, q: Pt): Pt => [p[0] - q[0], p[1] - q[1]];
const lerpPt = (p: Pt, q: Pt, t: number): Pt => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
const angleOf = (v: Pt) => (Math.atan2(v[1], v[0]) * 180) / Math.PI;
export const dist = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1]);
/** Mirror an angle about the vertical axis (front views: the other side of the body). */
const mirror = (deg: number) => 180 - deg;

/** Shortest signed turn from a to b, in (-180, 180]. */
export function turn(a: number, b: number): number {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return d === -180 ? 180 : d;
}

/** Interpolates angles along the shorter way round. */
export const lerpAngle = (a: number, b: number, t: number) => a + turn(a, b) * t;

/**
 * Two-bone reach: segment angles from `from` to `to` with lengths l1 and l2. `bend` picks which
 * side the middle joint goes (1 = clockwise of the straight line, -1 = anticlockwise). A target
 * out of reach straightens the limb towards it.
 */
export function reach(from: Pt, to: Pt, l1: number, l2: number, bend: 1 | -1): { a: number; b: number } {
  const d = Math.max(Math.abs(l1 - l2) + 1e-6, Math.min(dist(from, to), l1 + l2 - 1e-6));
  const base = angleOf(sub(to, from));
  const cosA = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const a = base + bend * ((Math.acos(cosA) * 180) / Math.PI);
  const mid = add(from, dir(a, l1));
  const target = add(from, dir(base, d));
  return { a, b: angleOf(sub(target, mid)) };
}

/** An offset in the figure's frame as a screen vector, for a torso angle. */
export function offsetVector(torso: number, o: Offset | undefined): Pt {
  return o ? add(dir(torso, o[0]), dir(torso + 90, o[1])) : [0, 0];
}

/** The position of a spot (a joint or the midpoint of two). */
export function spotOf(j: Joints, s: Spot): Pt | undefined {
  if (typeof s === 'string') return j[s];
  const a = j[s[0]];
  const b = j[s[1]];
  return a && b ? lerpPt(a, b, 0.5) : undefined;
}

function bonesOf(spec: MovementSpec): Bones {
  return { ...BONES, ...spec.bones };
}

/** Joint positions before the anchor is applied (hip at the origin). */
function chain(spec: MovementSpec, p: ResolvedPose): Record<JointName, Pt | undefined> {
  const L = bonesOf(spec);
  const hip: Pt = [0, 0];
  const shoulder = add(hip, dir(p.torso, L.torso));
  const head = add(shoulder, dir(p.neck, L.neck));
  const out: Record<string, Pt | undefined> = { hip, shoulder, head };
  const front = spec.view === 'front';
  const arms = front ? [p.arms[0], p.arms[0] && { a: mirror(p.arms[0].a), b: mirror(p.arms[0].b) }] : p.arms;
  const legs = front ? [p.legs[0], p.legs[0] && { thigh: mirror(p.legs[0].thigh), shin: mirror(p.legs[0].shin), foot: mirror(p.legs[0].foot) }] : p.legs;
  arms.forEach((arm, i) => {
    if (!arm) return;
    const root = front ? add(shoulder, [i === 0 ? SHOULDER_HALF : -SHOULDER_HALF, 0]) : shoulder;
    const elbow = add(root, dir(arm.a, L.upperArm));
    out[`elbow${i}`] = elbow;
    out[`hand${i}`] = add(elbow, dir(arm.b, L.forearm));
  });
  legs.forEach((leg, i) => {
    if (!leg) return;
    const root = front ? add(hip, [i === 0 ? HIP_HALF : -HIP_HALF, 0]) : hip;
    const knee = add(root, dir(leg.thigh, L.thigh));
    const ankle = add(knee, dir(leg.shin, L.shin));
    out[`knee${i}`] = knee;
    out[`ankle${i}`] = ankle;
    out[`toe${i}`] = add(ankle, dir(leg.foot, L.foot));
  });
  return out as Record<JointName, Pt | undefined>;
}

/** Every joint of a pose, placed so the anchor joint sits at `pose.at`. */
export function jointsOf(spec: MovementSpec, p: ResolvedPose): Joints {
  const raw = chain(spec, p);
  const anchor = raw[spec.anchor];
  if (!anchor) throw new Error(`anchor ${spec.anchor} is not part of the figure`);
  const shift = sub(p.at, anchor);
  const out: Joints = {};
  for (const [k, v] of Object.entries(raw)) if (v) out[k as JointName] = add(v, shift);
  return out;
}

/** Where an arm or leg starts (front views: either side of the centre line). */
export function limbRoot(spec: MovementSpec, j: Joints, limb: 'arm' | 'leg'): Pt {
  const front = spec.view === 'front';
  return limb === 'arm' ? (front ? add(j.shoulder!, [SHOULDER_HALF, 0]) : j.shoulder!) : front ? add(j.hip!, [HIP_HALF, 0]) : j.hip!;
}

const isAngles = (l: Limb): l is { a: number; b: number } => 'a' in l;
const isLegAngles = (l: Leg): l is { thigh: number; shin: number; foot: number } => 'thigh' in l;

/**
 * Turns a key pose into plain angles: hands and feet given as a point to reach or hold are
 * solved against the rest of the figure (placed by its anchor first). The anchor's own limb
 * must use angles, and a held spot must not be on an arm.
 */
export function resolvePose(spec: MovementSpec, pose: Pose): ResolvedPose {
  const L = bonesOf(spec);
  const base: ResolvedPose = {
    at: pose.at,
    torso: pose.torso,
    neck: pose.neck ?? pose.torso,
    arms: pose.arms.map((l) => (isAngles(l) ? l : { a: 90, b: 90 })),
    legs: pose.legs.map((l) => (isLegAngles(l) ? l : { thigh: 90, shin: 90, foot: l.foot })),
  };
  const anchorIndex = Number(spec.anchor.slice(-1));
  if (/^(elbow|hand)\d$/.test(spec.anchor) && pose.arms[anchorIndex] && !isAngles(pose.arms[anchorIndex])) throw new Error(`${spec.label}: the anchor arm needs angles`);
  if (/^(knee|ankle|toe)\d$/.test(spec.anchor) && pose.legs[anchorIndex] && !isLegAngles(pose.legs[anchorIndex])) throw new Error(`${spec.label}: the anchor leg needs angles`);
  // Place the figure with placeholder limbs, then solve each reaching limb from its root.
  const j = jointsOf(spec, base);
  pose.arms.forEach((l, i) => {
    if (isAngles(l)) return;
    let target: Pt;
    if ('reach' in l) target = l.reach;
    else {
      const spot = spotOf(j, l.grab);
      if (!spot || /elbow|hand/.test(String(l.grab))) throw new Error(`${spec.label}: a hand can only hold a spot on the torso or legs`);
      target = add(spot, offsetVector(pose.torso, l.offset));
    }
    base.arms[i] = reach(limbRoot(spec, j, 'arm'), target, L.upperArm, L.forearm, l.bend);
  });
  pose.legs.forEach((l, i) => {
    if (isLegAngles(l)) return;
    const r = reach(limbRoot(spec, j, 'leg'), l.reach, L.thigh, L.shin, l.bend);
    base.legs[i] = { thigh: r.a, shin: r.b, foot: l.foot };
  });
  return base;
}

export function lerpPose(a: ResolvedPose, b: ResolvedPose, t: number): ResolvedPose {
  return {
    at: lerpPt(a.at, b.at, t),
    torso: lerpAngle(a.torso, b.torso, t),
    neck: lerpAngle(a.neck, b.neck, t),
    arms: a.arms.map((x, i) => ({ a: lerpAngle(x.a, b.arms[i].a, t), b: lerpAngle(x.b, b.arms[i].b, t) })),
    legs: a.legs.map((x, i) => ({ thigh: lerpAngle(x.thigh, b.legs[i].thigh, t), shin: lerpAngle(x.shin, b.legs[i].shin, t), foot: lerpAngle(x.foot, b.legs[i].foot, t) })),
  };
}

/**
 * One repetition, in seconds: move from the start to the turning point, pause, come back, pause.
 * Returning is a little slower, as the written cues ask for a controlled lowering.
 */
export const REP_TIMING = { out: 1.1, hold: 0.35, back: 1.4, rest: 0.6 } as const;
export const REP_SECONDS = REP_TIMING.out + REP_TIMING.hold + REP_TIMING.back + REP_TIMING.rest;

const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, t)));

/** Progress (0..1, eased) through the movement `seconds` into a repetition. */
export function repProgress(seconds: number): number {
  const s = ((seconds % REP_SECONDS) + REP_SECONDS) % REP_SECONDS;
  const { out, hold, back } = REP_TIMING;
  if (s < out) return ease(s / out);
  if (s < out + hold) return 1;
  if (s < out + hold + back) return 1 - ease((s - out - hold) / back);
  return 0;
}

// ───────────────────────── drawing ─────────────────────────

const f = (n: number) => Math.round(n * 100) / 100;
const pathOf = (pts: (Pt | undefined)[]) =>
  pts
    .filter((p): p is Pt => !!p)
    .map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`)
    .join('');
const circlePath = (c: Pt, r: number) => `M${f(c[0] - r)} ${f(c[1])}a${r} ${r} 0 1 0 ${f(r * 2)} 0a${r} ${r} 0 1 0 ${f(-r * 2)} 0`;

export interface MovementDrawing {
  /** Fixed lines (floor, bench, machine). */
  scenery: string[];
  /** Cables (thin lines, drawn behind the figure). */
  cables: string[];
  /** Far-side limbs (drawn fainter, behind). */
  far: string[];
  /** Torso and near limbs. */
  strokes: string[];
  /** The head (filled). */
  head: string;
  /** Bars and foot plates (lines in the equipment colour). */
  kit: string[];
  /** Plates and dumbbells end-on (rings in the equipment colour). */
  weights: string[];
  /** Pulleys (small filled dots). */
  dots: string[];
}

/** SVG paths for one pose. */
export function drawPose(spec: MovementSpec, p: ResolvedPose): MovementDrawing {
  const j = jointsOf(spec, p);
  const front = spec.view === 'front';
  const shoulderR = limbRoot(spec, j, 'arm');
  const hipR = limbRoot(spec, j, 'leg');
  const shoulderL = front ? add(j.shoulder!, [-SHOULDER_HALF, 0]) : j.shoulder!;
  const hipL = front ? add(j.hip!, [-HIP_HALF, 0]) : j.hip!;
  const strokes: string[] = [front ? pathOf([j.hip, j.shoulder]) + pathOf([shoulderL, shoulderR]) + pathOf([hipL, hipR]) : pathOf([j.hip, j.shoulder])];
  const far: string[] = [];
  const limb = (root: Pt, a?: Pt, b?: Pt, c?: Pt) => pathOf([root, a, b, c]);
  if (j.hand0) strokes.push(limb(shoulderR, j.elbow0, j.hand0));
  if (j.ankle0) strokes.push(limb(hipR, j.knee0, j.ankle0, j.toe0));
  // Front views draw both sides alike; side views draw the far limbs fainter behind.
  if (j.hand1) (front ? strokes : far).push(limb(shoulderL, j.elbow1, j.hand1));
  if (j.ankle1) (front ? strokes : far).push(limb(hipL, j.knee1, j.ankle1, j.toe1));
  const out: MovementDrawing = { scenery: spec.scenery ?? [], cables: [], far, strokes, head: circlePath(j.head!, HEAD_R), kit: [], weights: [], dots: [] };
  for (const prop of spec.props ?? []) {
    if (prop.kind === 'weight') {
      const at = spotOf(j, prop.at);
      if (at) out.weights.push(circlePath(add(at, offsetVector(p.torso, prop.offset)), prop.r));
    } else if (prop.kind === 'bar') {
      const a = j[prop.from];
      const b = j[prop.to];
      if (!a || !b) continue;
      const ang = angleOf(sub(b, a));
      const a2 = add(a, dir(ang + 180, prop.overhang));
      const b2 = add(b, dir(ang, prop.overhang));
      const tick = (c: Pt) => pathOf([add(c, dir(ang - 90, 3)), add(c, dir(ang + 90, 3))]);
      out.kit.push(pathOf([a2, b2]), tick(add(a2, dir(ang, 1.5))), tick(add(b2, dir(ang + 180, 1.5))));
    } else if (prop.kind === 'cable') {
      const a = spotOf(j, prop.from);
      if (a) out.cables.push(pathOf([a, prop.to]));
      out.dots.push(circlePath(prop.to, 1.6));
    } else if (prop.kind === 'plate') {
      const at0 = spotOf(j, prop.at);
      if (!at0) continue;
      const at = add(at0, offsetVector(p.torso, prop.offset));
      out.kit.push(pathOf([add(at, dir(prop.angle, prop.length / 2)), add(at, dir(prop.angle + 180, prop.length / 2))]));
    }
  }
  return out;
}

// ───────────────────────── the animations ─────────────────────────

/** Standing figure facing right, feet planted (anchor: near ankle). */
const STAND_LEGS: Leg[] = [{ thigh: 92, shin: 88, foot: 0 }];
const FLOOR = 'M2 44.5H46';
/** A flat bench (side view) with the floor under it. */
const BENCH = (x1: number, x2: number) => [`M2 42H46`, `M${x1} 33H${x2}M${x1 + 4} 33V42M${x2 - 4} 33V42`];

export const MOVEMENTS = {
  // Lying on a bench, pressing a bar from the lower chest to over the shoulders (side view).
  press_lying: {
    label: 'Lying press',
    view: 'side',
    anchor: 'hip',
    scenery: BENCH(6, 36),
    props: [{ kind: 'weight', at: 'hand0', r: 2.8 }],
    frames: [
      { at: [27, 29.5], torso: 180, arms: [{ a: 22, b: -92 }], legs: [{ thigh: 14, shin: 84, foot: 0 }] },
      { at: [27, 29.5], torso: 180, arms: [{ a: -86, b: -90 }], legs: [{ thigh: 14, shin: 84, foot: 0 }] },
    ],
    ends: ['Bar lowered to the lower chest', 'Arms straight over the shoulders'],
  },
  // Push-up on the toes: body in one line, chest lowered towards the floor (side view).
  pushup: {
    label: 'Push-up',
    view: 'side',
    anchor: 'toe0',
    scenery: ['M2 42.5H46'],
    frames: [
      { at: [41, 41], torso: 198, arms: [{ reach: [12.5, 41], bend: -1 }], legs: [{ thigh: 18, shin: 18, foot: 80 }] },
      { at: [41, 41], torso: 186, arms: [{ reach: [12.5, 41], bend: -1 }], legs: [{ thigh: 6, shin: 6, foot: 72 }] },
    ],
    ends: ['Arms straight, body in one line', 'Chest just above the floor'],
  },
  // Standing, pressing a bar from the shoulders to overhead (front view).
  overhead_press: {
    label: 'Overhead press',
    view: 'front',
    anchor: 'ankle0',
    scenery: [FLOOR],
    props: [{ kind: 'bar', from: 'hand1', to: 'hand0', overhang: 6 }],
    frames: [
      { at: [27, 43], torso: -90, arms: [{ a: 50, b: -84 }], legs: [{ thigh: 82, shin: 90, foot: 0 }] },
      { at: [27, 43], torso: -90, arms: [{ a: -74, b: -88 }], legs: [{ thigh: 82, shin: 90, foot: 0 }] },
    ],
    ends: ['Bar at the front of the shoulders', 'Arms locked out overhead'],
  },
  // Bent over at the hips, rowing a bar from hanging arms to the lower ribs (side view).
  row_bent: {
    label: 'Bent-over row',
    view: 'side',
    anchor: 'ankle0',
    scenery: [FLOOR],
    props: [{ kind: 'weight', at: 'hand0', r: 2.8 }],
    frames: [
      { at: [22, 43], torso: -28, arms: [{ a: 92, b: 90 }], legs: [{ thigh: 72, shin: 100, foot: 0 }] },
      { at: [22, 43], torso: -28, arms: [{ a: 168, b: 72 }], legs: [{ thigh: 72, shin: 100, foot: 0 }] },
    ],
    ends: ['Arms hanging, back flat', 'Elbows back, bar at the lower ribs'],
  },
  // Seated cable row: arms reaching forward, then elbows back to the torso (side view).
  row_seated: {
    label: 'Seated row',
    view: 'side',
    anchor: 'hip',
    scenery: ['M2 36H46', 'M6 33.5H24', 'M41 22V36'],
    props: [{ kind: 'cable', from: 'hand0', to: [40.5, 25.5] }],
    frames: [
      { at: [15, 31], torso: -78, arms: [{ a: 6, b: 2 }], legs: [{ thigh: -8, shin: 18, foot: -80 }] },
      { at: [15, 31], torso: -92, arms: [{ a: 118, b: -8 }], legs: [{ thigh: -8, shin: 18, foot: -80 }] },
    ],
    ends: ['Arms long, chest up', 'Elbows back, handle to the waist'],
  },
  // Pull-up: hanging from a bar, pulling the chin over it (front view).
  pull_up: {
    label: 'Pull-up',
    view: 'front',
    anchor: 'shoulder',
    scenery: ['M4 5H44'],
    frames: [
      { at: [24, 16.6], torso: -90, arms: [{ reach: [32, 5], bend: 1 }], legs: [{ thigh: 90, shin: 90, foot: 60 }] },
      { at: [24, 5.6], torso: -90, arms: [{ reach: [32, 5], bend: 1 }], legs: [{ thigh: 90, shin: 90, foot: 60 }] },
    ],
    ends: ['Hanging with straight arms', 'Chin over the bar'],
  },
  // Seated lat pulldown: the bar comes down to the upper chest (front view).
  pulldown: {
    label: 'Pulldown',
    view: 'front',
    anchor: 'hip',
    bones: { thigh: 3.5, shin: 8.5 },
    scenery: ['M14 35H34', 'M2 44.5H46'],
    props: [
      { kind: 'bar', from: 'hand1', to: 'hand0', overhang: 4 },
      { kind: 'cable', from: ['hand0', 'hand1'], to: [24, -1.5] },
    ],
    frames: [
      { at: [24, 33], torso: -90, arms: [{ a: -74, b: -84 }], legs: [{ thigh: 60, shin: 92, foot: 0 }] },
      { at: [24, 33], torso: -90, arms: [{ a: 50, b: -70 }], legs: [{ thigh: 60, shin: 92, foot: 0 }] },
    ],
    ends: ['Arms straight up, holding the bar', 'Bar down to the upper chest'],
  },
  // Back squat: standing tall, sitting down until the thighs are about level (side view).
  squat: {
    label: 'Squat',
    view: 'side',
    anchor: 'ankle0',
    scenery: [FLOOR],
    props: [{ kind: 'weight', at: 'shoulder', r: 2.6, offset: [-0.8, -2.6] }],
    frames: [
      { at: [22, 43], torso: -86, arms: [{ grab: 'shoulder', offset: [-0.8, -2.6], bend: -1 }], legs: STAND_LEGS },
      { at: [22, 43], torso: -66, arms: [{ grab: 'shoulder', offset: [-0.8, -2.6], bend: -1 }], legs: [{ thigh: 40, shin: 112, foot: 0 }] },
      { at: [22, 43], torso: -52, arms: [{ grab: 'shoulder', offset: [-0.8, -2.6], bend: -1 }], legs: [{ thigh: 6, shin: 118, foot: 0 }] },
    ],
    ends: ['Standing tall, bar on the upper back', 'Thighs about level, knees over the toes'],
  },
  // Hip hinge (Romanian deadlift): hips back, bar sliding down the thighs (side view).
  hinge: {
    label: 'Hip hinge',
    view: 'side',
    anchor: 'ankle0',
    scenery: [FLOOR],
    props: [{ kind: 'weight', at: 'hand0', r: 3 }],
    frames: [
      { at: [22, 43], torso: -88, arms: [{ a: 92, b: 90 }], legs: STAND_LEGS },
      { at: [22, 43], torso: -30, arms: [{ a: 104, b: 104 }], legs: [{ thigh: 62, shin: 96, foot: 0 }] },
    ],
    ends: ['Standing tall, bar at the hips', 'Hips back, flat back, bar near the knees'],
  },
  // Split squat: both feet planted, the back knee lowers towards the floor (side view).
  lunge: {
    label: 'Split squat',
    view: 'side',
    anchor: 'ankle0',
    scenery: [FLOOR],
    frames: [
      { at: [30, 43], torso: -90, arms: [{ a: 92, b: 90 }], legs: [{ thigh: 56, shin: 68, foot: 0 }, { reach: [14, 42.5], bend: -1, foot: 20 }] },
      { at: [30, 43], torso: -90, arms: [{ a: 92, b: 90 }], legs: [{ thigh: 10, shin: 92, foot: 0 }, { reach: [14, 42.5], bend: -1, foot: 20 }] },
    ],
    ends: ['Tall split stance', 'Back knee just above the floor'],
  },
  // Glute bridge: lying on the back, knees bent, hips lifted into a straight line (side view).
  bridge: {
    label: 'Glute bridge',
    view: 'side',
    anchor: 'shoulder',
    scenery: ['M2 44H46'],
    frames: [
      { at: [11, 40.6], torso: 180, neck: 180, arms: [{ a: 2, b: 0 }], legs: [{ reach: [31, 42], bend: -1, foot: 0 }] },
      { at: [11, 40.6], torso: 160, neck: 180, arms: [{ a: 2, b: 0 }], legs: [{ reach: [31, 42], bend: -1, foot: 0 }] },
    ],
    ends: ['Lying down, knees bent', 'Hips up, knees to shoulders in one line'],
  },
  // Hip thrust: upper back on a bench, hips driven up to level (side view).
  hip_thrust: {
    label: 'Hip thrust',
    view: 'side',
    anchor: 'shoulder',
    scenery: ['M2 34H46', 'M1 25.6H10M5.5 25.6V34'],
    props: [{ kind: 'weight', at: 'hip', r: 2.6, offset: [0, 2.8] }],
    frames: [
      { at: [9, 23.5], torso: 220, neck: 240, arms: [{ grab: 'hip', offset: [0.6, 2.4], bend: -1 }], legs: [{ reach: [30.5, 32.2], bend: -1, foot: 0 }] },
      { at: [9, 23.5], torso: 180, neck: 215, arms: [{ grab: 'hip', offset: [0.6, 2.4], bend: -1 }], legs: [{ reach: [30.5, 32.2], bend: -1, foot: 0 }] },
    ],
    ends: ['Hips low, upper back on the bench', 'Hips up, level from shoulders to knees'],
  },
  // Seated leg extension: the knee straightens against a pad (side view).
  leg_extension: {
    label: 'Leg extension',
    view: 'side',
    anchor: 'hip',
    scenery: ['M2 44H46', 'M8 31.5H26M9 10L11 31.5M17 31.5V44'],
    props: [{ kind: 'weight', at: 'ankle0', r: 2 }],
    frames: [
      { at: [14, 29], torso: -100, arms: [{ a: 88, b: 40 }], legs: [{ thigh: 0, shin: 86, foot: 10 }] },
      { at: [14, 29], torso: -100, arms: [{ a: 88, b: 40 }], legs: [{ thigh: 0, shin: 6, foot: -70 }] },
    ],
    ends: ['Seated, knees bent', 'Legs straight, thighs on the seat'],
  },
  // Lying leg curl: the heels curl towards the glutes (side view).
  leg_curl: {
    label: 'Leg curl',
    view: 'side',
    anchor: 'hip',
    scenery: ['M2 40H46', 'M5 31H34M9 31V40M30 31V40'],
    props: [{ kind: 'weight', at: 'ankle0', r: 2 }],
    frames: [
      { at: [22, 27.5], torso: 180, neck: 186, arms: [{ a: 120, b: 180 }], legs: [{ thigh: 0, shin: 2, foot: 60 }] },
      { at: [22, 27.5], torso: 180, neck: 186, arms: [{ a: 120, b: 180 }], legs: [{ thigh: -2, shin: -98, foot: -10 }] },
    ],
    ends: ['Lying face down, legs straight', 'Heels curled towards the glutes'],
  },
  // 45° leg press: the sled travels from knees bent towards the chest to legs almost straight.
  leg_press: {
    label: 'Leg press',
    view: 'side',
    anchor: 'hip',
    scenery: ['M2 42H46', 'M18.5 37.4L6.5 27.3M18.5 37.4V42', 'M28 34L44 18'],
    props: [{ kind: 'plate', at: ['ankle0', 'toe0'], angle: 45, length: 10, offset: [0, 1.3] }],
    frames: [
      { at: [19, 35], torso: -140, arms: [{ a: 70, b: 10 }], legs: [{ reach: [26.78, 27.22], bend: -1, foot: -135 }] },
      { at: [19, 35], torso: -140, arms: [{ a: 70, b: 10 }], legs: [{ reach: [30.53, 23.47], bend: -1, foot: -135 }] },
    ],
    ends: ['Knees bent towards the chest', 'Legs almost straight, knees soft'],
  },
  // Standing calf raise on a step: heels from below the step to as high as possible (side view).
  calf_raise: {
    label: 'Calf raise',
    view: 'side',
    anchor: 'toe0',
    scenery: ['M27 42H46V46'],
    frames: [
      { at: [29.5, 41.2], torso: -90, arms: [{ a: 92, b: 90 }], legs: [{ thigh: 90, shin: 90, foot: -24 }] },
      { at: [29.5, 41.2], torso: -90, arms: [{ a: 92, b: 90 }], legs: [{ thigh: 90, shin: 90, foot: 48 }] },
    ],
    ends: ['Heels below the step', 'Up on the balls of the feet'],
  },
  // Standing biceps curl (side view).
  curl: {
    label: 'Curl',
    view: 'side',
    anchor: 'ankle0',
    scenery: [FLOOR],
    props: [{ kind: 'weight', at: 'hand0', r: 2.2 }],
    frames: [
      { at: [23, 43], torso: -90, arms: [{ a: 88, b: 86 }], legs: STAND_LEGS },
      { at: [23, 43], torso: -90, arms: [{ a: 92, b: 18 }], legs: STAND_LEGS },
      { at: [23, 43], torso: -90, arms: [{ a: 96, b: -58 }], legs: STAND_LEGS },
    ],
    ends: ['Arms straight, elbows at the sides', 'Weight curled up, elbows still'],
  },
  // Triceps pushdown at a high pulley (side view).
  pushdown: {
    label: 'Triceps pushdown',
    view: 'side',
    anchor: 'ankle0',
    scenery: [FLOOR, 'M38 2V44.5'],
    props: [{ kind: 'cable', from: 'hand0', to: [37, 4] }],
    frames: [
      { at: [22, 43], torso: -84, arms: [{ a: 96, b: -36 }], legs: STAND_LEGS },
      { at: [22, 43], torso: -84, arms: [{ a: 92, b: 24 }], legs: STAND_LEGS },
      { at: [22, 43], torso: -84, arms: [{ a: 90, b: 86 }], legs: STAND_LEGS },
    ],
    ends: ['Elbows bent, upper arms at the sides', 'Arms straight down'],
  },
  // Lying triceps extension (skull crusher): the bar lowers towards the forehead (side view).
  skull_crusher: {
    label: 'Lying triceps extension',
    view: 'side',
    anchor: 'hip',
    scenery: BENCH(6, 36),
    props: [{ kind: 'weight', at: 'hand0', r: 2.6 }],
    frames: [
      { at: [27, 29.5], torso: 180, arms: [{ a: -96, b: -90 }], legs: [{ thigh: 14, shin: 84, foot: 0 }] },
      { at: [27, 29.5], torso: 180, arms: [{ a: -104, b: -150 }], legs: [{ thigh: 14, shin: 84, foot: 0 }] },
      { at: [27, 29.5], torso: 180, arms: [{ a: -110, b: 156 }], legs: [{ thigh: 14, shin: 84, foot: 0 }] },
    ],
    ends: ['Arms straight over the shoulders', 'Elbows bent, bar near the forehead'],
  },
  // Lateral raise: arms from the sides up to shoulder height (front view).
  lateral_raise: {
    label: 'Lateral raise',
    view: 'front',
    anchor: 'ankle0',
    scenery: [FLOOR],
    props: [
      { kind: 'weight', at: 'hand0', r: 2 },
      { kind: 'weight', at: 'hand1', r: 2 },
    ],
    frames: [
      { at: [27, 43], torso: -90, arms: [{ a: 78, b: 82 }], legs: [{ thigh: 82, shin: 90, foot: 0 }] },
      { at: [27, 43], torso: -90, arms: [{ a: -4, b: 2 }], legs: [{ thigh: 82, shin: 90, foot: 0 }] },
    ],
    ends: ['Arms at the sides', 'Arms out to shoulder height'],
  },
  // Front raise: one straight arm lifts forward to shoulder height (side view).
  front_raise: {
    label: 'Front raise',
    view: 'side',
    anchor: 'ankle0',
    scenery: [FLOOR],
    props: [{ kind: 'weight', at: 'hand0', r: 2.2 }],
    frames: [
      { at: [22, 43], torso: -90, arms: [{ a: 84, b: 82 }], legs: STAND_LEGS },
      { at: [22, 43], torso: -90, arms: [{ a: -2, b: -4 }], legs: STAND_LEGS },
    ],
    ends: ['Arms down in front of the thighs', 'Arms forward at shoulder height'],
  },
  // Lying pullover: straight arms travel from over the chest to behind the head (side view).
  pullover: {
    label: 'Pullover',
    view: 'side',
    anchor: 'hip',
    scenery: BENCH(10, 38),
    props: [{ kind: 'weight', at: 'hand0', r: 2.6 }],
    frames: [
      { at: [31, 29.5], torso: 180, arms: [{ a: -88, b: -94 }], legs: [{ thigh: 14, shin: 84, foot: 0 }] },
      { at: [31, 29.5], torso: 180, arms: [{ a: -140, b: -146 }], legs: [{ thigh: 14, shin: 84, foot: 0 }] },
      { at: [31, 29.5], torso: 180, arms: [{ a: -178, b: 176 }], legs: [{ thigh: 14, shin: 84, foot: 0 }] },
    ],
    ends: ['Weight over the chest, arms almost straight', 'Weight behind the head, ribs down'],
  },
  // Crunch: shoulders curl up off the floor, lower back stays down (side view).
  crunch: {
    label: 'Crunch',
    view: 'side',
    anchor: 'hip',
    scenery: ['M2 42.5H46'],
    frames: [
      { at: [26, 39], torso: 180, neck: 182, arms: [{ a: 2, b: 0 }], legs: [{ thigh: -52, shin: 56, foot: 0 }] },
      { at: [26, 39], torso: 206, neck: 222, arms: [{ a: -8, b: -12 }], legs: [{ thigh: -52, shin: 56, foot: 0 }] },
    ],
    ends: ['Lying on the back, knees bent', 'Shoulders curled up off the floor'],
  },
  // Jump squat: a quarter-squat dip, then jumping straight up (side view).
  jump: {
    label: 'Jump squat',
    view: 'side',
    anchor: 'ankle0',
    scenery: [FLOOR],
    frames: [
      { at: [22, 43], torso: -86, arms: [{ a: 92, b: 90 }], legs: STAND_LEGS },
      { at: [22, 43], torso: -62, arms: [{ a: 130, b: 120 }], legs: [{ thigh: 34, shin: 116, foot: 0 }] },
      { at: [22, 40], torso: -88, arms: [{ a: -30, b: -40 }], legs: [{ thigh: 94, shin: 86, foot: 60 }] },
    ],
    ends: ['Standing', 'Dip, then jump straight up'],
  },
} satisfies Record<string, MovementSpec>;

export type MovementKey = keyof typeof MOVEMENTS;

/**
 * Exercise families that use each animation. Only families done the way the drawing shows
 * are listed; everything else keeps its static pictogram (e.g. dips, machines where the body
 * position differs, single-leg and Olympic lifts, carries, cardio and stretches).
 */
export const MOVEMENT_FAMILIES: Record<MovementKey, readonly string[]> = {
  press_lying: ['bench-press', 'incline-press', 'decline-press', 'close-grip-bench-press', 'floor-press', 'squeeze-press'],
  pushup: ['push-up'],
  overhead_press: ['shoulder-press', 'push-press', 'log-press', 'axle-press'],
  row_bent: ['bent-over-row', 'single-arm-row', 't-bar-row', 'rear-delt-row'],
  row_seated: ['seated-cable-row', 'low-row'],
  pull_up: ['pull-up', 'chin-up'],
  pulldown: ['lat-pulldown'],
  squat: ['back-squat', 'front-squat', 'goblet-squat', 'zercher-squat', 'bodyweight-squat', 'sumo-squat', 'landmine-squat', 'hack-squat', 'belt-squat'],
  hinge: ['deadlift', 'sumo-deadlift', 'trap-bar-deadlift', 'romanian-deadlift', 'stiff-leg-deadlift', 'rack-pull'],
  lunge: ['split-squat', 'walking-lunge', 'reverse-lunge', 'forward-lunge'],
  bridge: ['glute-bridge'],
  hip_thrust: ['hip-thrust'],
  leg_extension: ['leg-extension'],
  leg_curl: ['leg-curl'],
  leg_press: ['leg-press'],
  calf_raise: ['standing-calf-raise', 'eccentric-calf-raise'],
  curl: ['biceps-curl', 'hammer-curl', 'reverse-curl', 'zottman-curl'],
  pushdown: ['triceps-pushdown'],
  skull_crusher: ['skull-crusher'],
  lateral_raise: ['lateral-raise'],
  front_raise: ['front-raise'],
  pullover: ['pullover'],
  crunch: ['crunch'],
  jump: ['jump-squat', 'countermovement-jump'],
};

const BY_FAMILY = new Map<string, MovementKey>();
for (const [key, families] of Object.entries(MOVEMENT_FAMILIES) as [MovementKey, readonly string[]][]) for (const fam of families) BY_FAMILY.set(fam, key);

/** Categories whose entries can be animated (cardio, mobility, stretches and the like keep their pictogram). */
const ANIMATED_CATEGORIES = new Set(['strength', 'calisthenics', 'plyometric', 'strongman', 'rehab']);

/** The animation for an exercise, or null when it keeps its static pictogram. */
export function movementFor(ex: { family: string | null | undefined; category?: string | null; pattern?: string | null }): MovementKey | null {
  if (!ex.family) return null;
  const key = BY_FAMILY.get(ex.family);
  if (!key) return null;
  if (ex.category && !ANIMATED_CATEGORIES.has(ex.category)) return null;
  // A plyometric push-up (clap push-up) shares the family slug but is a different movement.
  if (key === 'pushup' && ex.pattern === 'plyometric') return null;
  return key;
}

const resolved = new Map<MovementKey, ResolvedPose[]>();

/** Key poses of an animation as plain angles (cached). */
export function resolvedFrames(key: MovementKey): ResolvedPose[] {
  let r = resolved.get(key);
  if (!r) {
    const spec: MovementSpec = MOVEMENTS[key];
    r = spec.frames.map((p) => resolvePose(spec, p));
    resolved.set(key, r);
  }
  return r;
}

/**
 * The pose at `progress` (0 = start position, 1 = turning point) along the key poses. Angles are
 * interpolated; hands and feet that reach or hold a point in both neighbouring key poses are
 * solved again, so they stay on the floor, the bar or the body between key poses.
 */
export function poseAt(key: MovementKey, progress: number): ResolvedPose {
  const spec: MovementSpec = MOVEMENTS[key];
  const res = resolvedFrames(key);
  const p = Math.max(0, Math.min(1, progress));
  const n = res.length;
  const seg = Math.min(n - 2, Math.floor(p * (n - 1)));
  const t = p * (n - 1) - seg;
  const mixed = lerpPose(res[seg], res[seg + 1], t);
  const A = spec.frames[seg];
  const B = spec.frames[seg + 1];
  let again = false;
  const arms: Limb[] = mixed.arms.map((x, i) => {
    const la = A.arms[i];
    const lb = B.arms[i];
    if ('reach' in la && 'reach' in lb) {
      again = true;
      return { reach: lerpPt(la.reach, lb.reach, t), bend: la.bend };
    }
    if ('grab' in la && 'grab' in lb && la.grab === lb.grab) {
      again = true;
      const oa = la.offset ?? [0, 0];
      const ob = lb.offset ?? [0, 0];
      return { grab: la.grab, offset: lerpPt(oa, ob, t), bend: la.bend };
    }
    return x;
  });
  const legs: Leg[] = mixed.legs.map((x, i) => {
    const la = A.legs[i];
    const lb = B.legs[i];
    if ('reach' in la && 'reach' in lb) {
      again = true;
      return { reach: lerpPt(la.reach, lb.reach, t), bend: la.bend, foot: x.foot };
    }
    return x;
  });
  return again ? resolvePose(spec, { at: mixed.at, torso: mixed.torso, neck: mixed.neck, arms, legs }) : mixed;
}

/** The drawing at `progress` (0 = start, 1 = turning point). */
export function movementDrawing(key: MovementKey, progress: number): MovementDrawing {
  return drawPose(MOVEMENTS[key], poseAt(key, progress));
}
