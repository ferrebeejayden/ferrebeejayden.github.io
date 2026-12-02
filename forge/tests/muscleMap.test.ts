import { describe, expect, it } from 'vitest';
import { MUSCLES, type MuscleId } from '@/core/types';
import { mixColor, parseColor, parseHex, toHex, withAlpha } from '@/ui/color';
import {
  BACK_MUSCLES,
  BACK_OUTLINE,
  BACK_UNTRACKED,
  BODY_VIEWBOX,
  FIGURE_HEIGHT,
  FIGURE_WIDTH,
  FRONT_MUSCLES,
  FRONT_OUTLINE,
  FRONT_UNTRACKED,
  MUSCLE_VIEWS,
  type MusclePath,
} from '@/ui/muscleMapPaths';

const FRONT_REQUIRED: MuscleId[] = [
  'chest',
  'front_delts',
  'side_delts',
  'biceps',
  'forearms',
  'abs',
  'obliques',
  'quads',
  'adductors',
  'abductors',
  'calves',
  'hip_flexors',
  'neck',
  'traps',
];
const BACK_REQUIRED: MuscleId[] = [
  'traps',
  'rear_delts',
  'side_delts',
  'upper_back',
  'lats',
  'triceps',
  'forearms',
  'lower_back',
  'glutes',
  'hamstrings',
  'adductors',
  'abductors',
  'calves',
  'neck',
];

const muscleSet = (list: MusclePath[]) => new Set(list.map((m) => m.muscle));

/** Number of arguments each SVG path command consumes per repetition. */
const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const TOKEN = /([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|([\s,]+)|(.)/g;

/** Validates SVG path syntax and returns every absolute x/y coordinate pair (M/L/C/Q/S/T). */
function parsePath(d: string): { ok: boolean; error?: string; points: [number, number][] } {
  const tokens: (string | number)[] = [];
  for (const m of d.matchAll(TOKEN)) {
    if (m[4] !== undefined) return { ok: false, error: `unexpected "${m[4]}"`, points: [] };
    if (m[1]) tokens.push(m[1]);
    else if (m[2]) tokens.push(Number(m[2]));
  }
  if (typeof tokens[0] !== 'string' || tokens[0].toUpperCase() !== 'M') {
    return { ok: false, error: 'must start with M/m', points: [] };
  }
  const points: [number, number][] = [];
  let i = 0;
  while (i < tokens.length) {
    const cmd = tokens[i++] as string;
    if (typeof cmd !== 'string') return { ok: false, error: `number without command at ${i}`, points };
    const arity = ARITY[cmd.toUpperCase()];
    const args: number[] = [];
    while (i < tokens.length && typeof tokens[i] === 'number') args.push(tokens[i++] as number);
    if (arity === 0) {
      if (args.length) return { ok: false, error: 'Z takes no arguments', points };
      continue;
    }
    if (args.length === 0 || args.length % arity !== 0) {
      return { ok: false, error: `${cmd} expects multiples of ${arity} args, got ${args.length}`, points };
    }
    if (args.some((n) => !Number.isFinite(n))) return { ok: false, error: 'non-finite number', points };
    if (cmd === cmd.toUpperCase() && 'MLCQST'.includes(cmd)) {
      for (let k = 0; k < args.length; k += 2) points.push([args[k], args[k + 1]]);
    }
  }
  return { ok: true, points };
}

function bbox(d: string) {
  const { points } = parsePath(d);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

const ALL_PATHS: [string, string][] = [
  ...FRONT_OUTLINE.map((d, i): [string, string] => [`front outline #${i}`, d]),
  ...BACK_OUTLINE.map((d, i): [string, string] => [`back outline #${i}`, d]),
  ...FRONT_UNTRACKED.map((d, i): [string, string] => [`front untracked #${i}`, d]),
  ...BACK_UNTRACKED.map((d, i): [string, string] => [`back untracked #${i}`, d]),
  ...FRONT_MUSCLES.map((m, i): [string, string] => [`front ${m.muscle} #${i}`, m.d]),
  ...BACK_MUSCLES.map((m, i): [string, string] => [`back ${m.muscle} #${i}`, m.d]),
];

describe('muscle map path data', () => {
  it('exposes a 0-origin viewBox matching the figure size', () => {
    expect(BODY_VIEWBOX).toBe(`0 0 ${FIGURE_WIDTH} ${FIGURE_HEIGHT}`);
    expect(BODY_VIEWBOX).toMatch(/^0 0 \d+(\.\d+)? \d+(\.\d+)?$/);
  });

  it('has silhouettes for both views', () => {
    expect(FRONT_OUTLINE.length).toBeGreaterThan(0);
    expect(BACK_OUTLINE.length).toBeGreaterThan(0);
  });

  it('draws every required muscle in the front view', () => {
    const front = muscleSet(FRONT_MUSCLES);
    for (const m of FRONT_REQUIRED) expect(front, m).toContain(m);
  });

  it('draws every required muscle in the back view', () => {
    const back = muscleSet(BACK_MUSCLES);
    for (const m of BACK_REQUIRED) expect(back, m).toContain(m);
  });

  it('covers every MuscleId in at least one view and nothing outside the vocabulary', () => {
    const drawn = new Set([...muscleSet(FRONT_MUSCLES), ...muscleSet(BACK_MUSCLES)]);
    for (const m of MUSCLES) expect(drawn, m).toContain(m);
    for (const m of drawn) expect(MUSCLES).toContain(m);
  });

  it('maps every muscle to the views it is drawn in', () => {
    expect(MUSCLE_VIEWS.chest).toEqual(['front']);
    expect(MUSCLE_VIEWS.lats).toEqual(['back']);
    expect(MUSCLE_VIEWS.calves).toEqual(['front', 'back']);
    for (const m of MUSCLES) expect(MUSCLE_VIEWS[m]?.length, m).toBeGreaterThan(0);
  });

  it.each(ALL_PATHS)('%s is valid SVG path syntax', (_name, d) => {
    const res = parsePath(d);
    expect(res.error).toBeUndefined();
    expect(res.ok).toBe(true);
    expect(d.trimEnd().endsWith('Z')).toBe(true);
  });

  it('keeps all geometry inside the viewBox', () => {
    for (const [name, d] of ALL_PATHS) {
      const b = bbox(d);
      expect(b.minX, name).toBeGreaterThanOrEqual(0);
      expect(b.minY, name).toBeGreaterThanOrEqual(0);
      expect(b.maxX, name).toBeLessThanOrEqual(FIGURE_WIDTH);
      expect(b.maxY, name).toBeLessThanOrEqual(FIGURE_HEIGHT);
    }
  });

  it('is left/right symmetric: every muscle shape has a mirrored twin', () => {
    for (const list of [FRONT_MUSCLES, BACK_MUSCLES]) {
      const boxes = list.map((m) => ({ muscle: m.muscle, ...bbox(m.d) }));
      for (const b of boxes) {
        const twin = boxes.find(
          (o) =>
            o.muscle === b.muscle &&
            Math.abs(o.minX - (FIGURE_WIDTH - b.maxX)) < 0.2 &&
            Math.abs(o.maxX - (FIGURE_WIDTH - b.minX)) < 0.2 &&
            Math.abs(o.minY - b.minY) < 0.2 &&
            Math.abs(o.maxY - b.maxY) < 0.2,
        );
        expect(twin, `${b.muscle} @ ${b.minX},${b.minY}`).toBeDefined();
      }
    }
  });
});

describe('mixColor', () => {
  it('returns the endpoints at t = 0 and t = 1', () => {
    expect(mixColor('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mixColor('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(mixColor('#2A2E35', '#C6F36B', 0)).toBe('#2a2e35');
    expect(mixColor('#2A2E35', '#C6F36B', 1)).toBe('#c6f36b');
  });

  it('interpolates the midpoint per channel', () => {
    expect(mixColor('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixColor('#102030', '#305070', 0.5)).toBe('#203850');
  });

  it('supports #rgb shorthand and a missing #', () => {
    expect(mixColor('#000', '#fff', 0.5)).toBe('#808080');
    expect(mixColor('#f00', '00f', 0)).toBe('#ff0000');
    expect(mixColor('#f00', '#00f', 1)).toBe('#0000ff');
  });

  it('clamps t and treats non-finite t as 0', () => {
    expect(mixColor('#000000', '#ffffff', -1)).toBe('#000000');
    expect(mixColor('#000000', '#ffffff', 2)).toBe('#ffffff');
    expect(mixColor('#123456', '#ffffff', Number.NaN)).toBe('#123456');
  });

  it('falls back to the nearer endpoint for unparseable colours instead of throwing', () => {
    expect(mixColor('tomato', '#ffffff', 0.2)).toBe('tomato');
    expect(mixColor('#000000', 'tomato', 0.8)).toBe('tomato');
  });

  it('parses rgb()/rgba() and formats hex', () => {
    expect(parseColor('rgba(255, 128, 0, 0.5)')).toEqual([255, 128, 0]);
    expect(parseColor('#abc')).toEqual([0xaa, 0xbb, 0xcc]);
    expect(parseColor('nope')).toBeNull();
    expect(() => parseHex('#abcd')).toThrow();
    expect(toHex([255, 0, 300])).toBe('#ff00ff');
    expect(withAlpha('#ff0000', 0.25)).toBe('rgba(255,0,0,0.25)');
  });
});
