import { describe, expect, it } from 'vitest';

import { REHAB_NOTE } from '@/data/exercises/builder';
import { EXERCISES } from '@/data/exercises';
import { builtinSetupSteps } from '@/data/exercises/library';
import { educationCoverage, splitInstructions } from '@/features/exercises/education';
import {
  BONES,
  dist,
  drawPose,
  HEAD_R,
  jointsOf,
  lerpAngle,
  MOVEMENT_FAMILIES,
  MOVEMENTS,
  movementDrawing,
  movementFor,
  offsetVector,
  poseAt,
  reach,
  REP_SECONDS,
  REP_TIMING,
  repProgress,
  resolvedFrames,
  spotOf,
  turn,
  VIEW,
  type MovementKey,
  type MovementSpec,
} from '@/features/exercises/movements';

const KEYS = Object.keys(MOVEMENTS) as MovementKey[];
const STEPS = Array.from({ length: 41 }, (_, i) => i / 40);
const spec = (k: MovementKey): MovementSpec => MOVEMENTS[k];
const near = (a: readonly [number, number], b: readonly [number, number], tol = 1e-6) => dist(a, b) <= tol;

describe('angle and reach maths', () => {
  it('turns the short way round', () => {
    expect(turn(170, -170)).toBe(20);
    expect(turn(-170, 170)).toBe(-20);
    expect(turn(0, 180)).toBe(180);
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(360, 9);
  });

  it('reaches a point within range exactly and straightens towards one out of range', () => {
    const r = reach([0, 0], [6, 8], 6.5, 6.2, 1);
    const elbow: [number, number] = [Math.cos((r.a * Math.PI) / 180) * 6.5, Math.sin((r.a * Math.PI) / 180) * 6.5];
    const hand: [number, number] = [elbow[0] + Math.cos((r.b * Math.PI) / 180) * 6.2, elbow[1] + Math.sin((r.b * Math.PI) / 180) * 6.2];
    expect(near(hand, [6, 8], 1e-6)).toBe(true);
    const far = reach([0, 0], [30, 0], 6.5, 6.2, 1);
    expect(Math.abs(far.a)).toBeLessThan(0.1);
    expect(Math.abs(far.b)).toBeLessThan(0.1);
  });
});

describe('movement keyframes', () => {
  it.each(KEYS)('%s: has a label, at least two key poses and words for both ends', (k) => {
    const s = spec(k);
    expect(s.label.trim()).not.toBe('');
    expect(s.frames.length).toBeGreaterThanOrEqual(2);
    expect(s.ends.every((e) => e.trim().length > 3)).toBe(true);
    // Every key pose has the same limbs, so poses can be interpolated.
    for (const f of s.frames) {
      expect(f.arms.length).toBe(s.frames[0].arms.length);
      expect(f.legs.length).toBe(s.frames[0].legs.length);
    }
    expect(s.frames[0].legs.length).toBeGreaterThan(0);
    expect(resolvedFrames(k)).toHaveLength(s.frames.length);
  });

  it.each(KEYS)('%s: stays inside the drawing area at every point of the movement', (k) => {
    const s = spec(k);
    const lo = VIEW.x + 0.5;
    const hi = VIEW.x + VIEW.size - 0.5;
    for (const t of STEPS) {
      const p = poseAt(k, t);
      const j = jointsOf(s, p);
      for (const [name, pt] of Object.entries(j)) {
        const r = name === 'head' ? HEAD_R : 1;
        expect(pt[0] - r, `${k} ${name} x at ${t}`).toBeGreaterThanOrEqual(lo);
        expect(pt[0] + r, `${k} ${name} x at ${t}`).toBeLessThanOrEqual(hi);
        expect(pt[1] - r, `${k} ${name} y at ${t}`).toBeGreaterThanOrEqual(lo);
        expect(pt[1] + r, `${k} ${name} y at ${t}`).toBeLessThanOrEqual(hi);
      }
      for (const prop of s.props ?? []) {
        if (prop.kind !== 'weight') continue;
        const c = spotOf(j, prop.at)!;
        expect(c[1] - prop.r).toBeGreaterThanOrEqual(lo);
        expect(c[0] - prop.r).toBeGreaterThanOrEqual(lo);
        expect(c[0] + prop.r).toBeLessThanOrEqual(hi);
      }
    }
  });

  it.each(KEYS)('%s: keeps every bone its length and the anchor where the pose puts it', (k) => {
    const s = spec(k);
    const L = { ...BONES, ...s.bones };
    for (const t of STEPS) {
      const p = poseAt(k, t);
      const j = jointsOf(s, p);
      expect(dist(j.hip!, j.shoulder!)).toBeCloseTo(L.torso, 6);
      expect(dist(j.shoulder!, j.head!)).toBeCloseTo(L.neck, 6);
      if (j.elbow0 && j.hand0) expect(dist(j.elbow0, j.hand0)).toBeCloseTo(L.forearm, 6);
      if (j.knee0 && j.ankle0) {
        expect(dist(j.knee0, j.ankle0)).toBeCloseTo(L.shin, 6);
        expect(dist(j.ankle0, j.toe0!)).toBeCloseTo(L.foot, 6);
      }
      expect(near(j[s.anchor]!, p.at, 1e-6), `${k} anchor at ${t}`).toBe(true);
    }
  });

  it.each(KEYS)('%s: hands and feet that hold a point stay on it between key poses', (k) => {
    const s = spec(k);
    const n = s.frames.length;
    for (const t of STEPS) {
      const seg = Math.min(n - 2, Math.floor(t * (n - 1)));
      const local = t * (n - 1) - seg;
      const A = s.frames[seg];
      const B = s.frames[seg + 1];
      const p = poseAt(k, t);
      const j = jointsOf(s, p);
      A.arms.forEach((la, i) => {
        const lb = B.arms[i];
        const hand = j[`hand${i}` as 'hand0']!;
        if ('reach' in la && 'reach' in lb) {
          const target: [number, number] = [la.reach[0] + (lb.reach[0] - la.reach[0]) * local, la.reach[1] + (lb.reach[1] - la.reach[1]) * local];
          // Within reach (every key pose is), the hand is on the target.
          expect(dist(hand, target), `${k} hand${i} at ${t}`).toBeLessThan(0.75);
        }
        if ('grab' in la && 'grab' in lb) {
          const o = la.offset ?? [0, 0];
          const target = spotOf(j, la.grab)!;
          const v = offsetVector(p.torso, o);
          expect(dist(hand, [target[0] + v[0], target[1] + v[1]]), `${k} hand${i} grab at ${t}`).toBeLessThan(0.75);
        }
      });
      A.legs.forEach((la, i) => {
        const lb = B.legs[i];
        if ('reach' in la && 'reach' in lb) {
          const target: [number, number] = [la.reach[0] + (lb.reach[0] - la.reach[0]) * local, la.reach[1] + (lb.reach[1] - la.reach[1]) * local];
          expect(dist(j[`ankle${i}` as 'ankle0']!, target), `${k} ankle${i} at ${t}`).toBeLessThan(0.75);
        }
      });
    }
  });

  it.each(KEYS)('%s: moves between its start and end, and the drawing has a figure', (k) => {
    const s = spec(k);
    const a = jointsOf(s, poseAt(k, 0));
    const b = jointsOf(s, poseAt(k, 1));
    const moved = Math.max(...(Object.keys(a) as (keyof typeof a)[]).map((n) => dist(a[n]!, b[n]!)));
    expect(moved).toBeGreaterThan(2);
    const d = movementDrawing(k, 0.5);
    expect(d.strokes.length).toBeGreaterThanOrEqual(3);
    expect(d.head).toMatch(/^M/);
    expect([...d.strokes, ...d.far, ...d.kit, ...d.weights, ...d.cables].every((x) => /^M[-\d.]+ [-\d.]+/.test(x) && !x.includes('NaN'))).toBe(true);
    // Key poses are the drawing's ends.
    expect(drawPose(s, resolvedFrames(k)[0])).toEqual(movementDrawing(k, 0));
  });
});

describe('which exercises are animated', () => {
  const families = new Set(EXERCISES.map((e) => e.family));

  it('maps only families that exist in the library, each to one animation', () => {
    const seen = new Set<string>();
    for (const [key, list] of Object.entries(MOVEMENT_FAMILIES)) {
      expect(list.length, key).toBeGreaterThan(0);
      for (const fam of list) {
        expect(families.has(fam), `${key}: family ${fam}`).toBe(true);
        expect(seen.has(fam), `${fam} listed twice`).toBe(false);
        seen.add(fam);
      }
    }
    expect(Object.keys(MOVEMENT_FAMILIES).sort()).toEqual([...KEYS].sort());
  });

  it('uses every animation for at least one built-in exercise', () => {
    const used = new Set(EXERCISES.map((e) => movementFor(e)).filter(Boolean));
    expect([...used].sort()).toEqual([...KEYS].sort());
  });

  it('animates by family and category, not by pattern alone', () => {
    expect(movementFor({ family: 'bench-press', category: 'strength', pattern: 'horizontal_push' })).toBe('press_lying');
    expect(movementFor({ family: 'push-up', category: 'calisthenics', pattern: 'horizontal_push' })).toBe('pushup');
    expect(movementFor({ family: 'push-up', category: 'plyometric', pattern: 'plyometric' })).toBeNull();
    expect(movementFor({ family: 'dip', category: 'calisthenics', pattern: 'vertical_push' })).toBeNull();
    expect(movementFor({ family: 'back-squat', category: 'mobility', pattern: 'squat' })).toBeNull();
    expect(movementFor({ family: null, category: 'strength', pattern: 'squat' })).toBeNull();
  });
});

describe('repetition timing', () => {
  it('rises, holds, comes back more slowly and rests', () => {
    expect(repProgress(0)).toBe(0);
    expect(repProgress(REP_TIMING.out)).toBe(1);
    expect(repProgress(REP_TIMING.out + REP_TIMING.hold / 2)).toBe(1);
    expect(repProgress(REP_TIMING.out + REP_TIMING.hold + REP_TIMING.back)).toBeCloseTo(0, 9);
    expect(repProgress(REP_SECONDS - 0.01)).toBe(0);
    expect(REP_TIMING.back).toBeGreaterThan(REP_TIMING.out);
    for (let s = 0; s < REP_SECONDS * 2; s += 0.05) {
      const v = repProgress(s);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      // Smooth: no jump larger than a frame's worth of movement.
      expect(Math.abs(repProgress(s + 0.033) - v)).toBeLessThan(0.06);
    }
  });
});

describe('written instructions of built-ins', () => {
  it('splits setup from steps for every built-in, keeping the rehab note apart', () => {
    for (const e of EXERCISES) {
      const n = builtinSetupSteps(e.id);
      expect(n, e.id).toBeDefined();
      const parts = splitInstructions({ id: e.id, isBuiltin: true, instructions: e.instructions });
      expect(parts.setup).toHaveLength(n!);
      expect(parts.steps.length, `${e.id} has movement steps`).toBeGreaterThan(0);
      expect([...parts.setup, ...parts.steps, ...(parts.note ? [parts.note] : [])]).toEqual(e.instructions);
      expect(parts.note === REHAB_NOTE, e.id).toBe(e.category === 'rehab');
      expect(parts.steps.includes(REHAB_NOTE)).toBe(false);
    }
  });

  it('treats every instruction of a custom exercise as a step', () => {
    expect(splitInstructions({ id: 'bench-press-barbell', isBuiltin: false, instructions: ['a', 'b'] })).toEqual({ setup: [], steps: ['a', 'b'], note: null });
    expect(splitInstructions({ id: 'custom-1', isBuiltin: true, instructions: ['a'] })).toEqual({ setup: [], steps: ['a'], note: null });
  });

  it('gives every built-in steps, mistakes, primary muscles and alternatives', () => {
    const cov = educationCoverage(EXERCISES);
    expect(cov.exercises).toBe(EXERCISES.length);
    expect(cov.withSteps).toBe(cov.exercises);
    expect(cov.withPrimary).toBe(cov.exercises);
    expect(cov.withMistakes).toBe(cov.exercises);
    expect(cov.withAlternatives).toBe(cov.exercises);
    expect(cov.animated + cov.pictogramOnly).toBe(cov.exercises);
    expect(cov.animations).toBe(KEYS.length);
  });
});
