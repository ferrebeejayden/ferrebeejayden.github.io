/** Workout summary logic that needs no database: ratings, records, comparison, muscles, sharing, saved-workout merge. */
import { describe, expect, it } from 'vitest';

import type { LogStats } from '@/core/training/compare';
import { detectPrs, isMachineLoad, prBucket, type PrSet } from '@/core/training/prs';
import type { Template, TemplateExercise } from '@/db/repos/templates';
import { compareExercise, effortText, plannedLighter, signed, summarizeComparison, type ExerciseComparisonInput, type StatsWithEffort } from '@/features/summary/comparison';
import { summaryTotals } from '@/features/summary/data';
import { heatFills, heatLevel, muscleWork, setsText } from '@/features/summary/muscles';
import { normalizeRating, RATING_LABELS, ratingA11y, ratingLabel } from '@/features/summary/rating';
import { compactSets } from '@/features/summary/setsText';
import { DEFAULT_SHARE_OPTIONS, PRIVATE_SHARE_FIELDS, shareCardContent, shareCardSvg, shareCardText, wrapText, type ShareSource } from '@/features/summary/shareCard';
import { mergeSessionIntoTemplate, previewTemplateUpdate, templateFromLogs, type SessionLogLike } from '@/features/summary/templateUpdate';

// ─────────────────────────── Rating ───────────────────────────

describe('session rating labels', () => {
  it('maps the stored 1–5 integer to labels', () => {
    expect(RATING_LABELS).toEqual(['Very poor', 'Poor', 'Average', 'Good', 'Excellent']);
    expect([1, 2, 3, 4, 5].map(ratingLabel)).toEqual(['Very poor', 'Poor', 'Average', 'Good', 'Excellent']);
    expect(ratingA11y(4)).toBe('Good, 4 of 5');
  });
  it('tolerates stored values from older versions and rejects out-of-range ones', () => {
    expect(normalizeRating('3')).toBe(3);
    expect(normalizeRating(4.4)).toBe(4);
    expect(normalizeRating(null)).toBeNull();
    expect(normalizeRating(0)).toBeNull();
    expect(normalizeRating(6)).toBeNull();
    expect(normalizeRating('great')).toBeNull();
    expect(ratingLabel(undefined)).toBeNull();
  });
});

// ─────────────────────────── Records ───────────────────────────

const P = (w: number | null, reps: number, extra: Partial<PrSet> = {}): PrSet => ({ id: extra.id ?? `${w}x${reps}`, setType: 'normal', weightKg: w, reps, rir: null, completed: true, ...extra });

describe('personal record classification', () => {
  const prior = [P(100, 5), P(90, 8)];

  it('weight PR: heavier than ever (working sets)', () => {
    const hits = detectPrs([P(102.5, 3)], prior, 'weight_reps', 'total');
    expect(hits.find((h) => h.kind === 'weight')).toMatchObject({ value: 102.5, previous: 100 });
  });

  it('reps-at-weight PR: more reps at a weight lifted before', () => {
    const hits = detectPrs([P(90, 10)], prior, 'weight_reps', 'total');
    expect(hits.find((h) => h.kind === 'reps_at_weight')).toMatchObject({ value: 10, previous: 8 });
    expect(hits.some((h) => h.kind === 'weight')).toBe(false);
  });

  it('e1RM PR without a heavier weight', () => {
    // 100 × 5 ≈ 112.5 e1RM before; 95 × 9 is lighter but a better estimate.
    const hits = detectPrs([P(95, 9)], prior, 'weight_reps', 'total');
    expect(hits.some((h) => h.kind === 'e1rm')).toBe(true);
    expect(hits.some((h) => h.kind === 'weight')).toBe(false);
  });

  it('set volume PR', () => {
    const hits = detectPrs([P(80, 12)], [P(90, 8)], 'weight_reps', 'total');
    expect(hits.find((h) => h.kind === 'set_volume')).toMatchObject({ value: 960, previous: 720 });
  });

  it('warm-ups never set or block a record', () => {
    expect(detectPrs([P(120, 1, { setType: 'warmup' }), P(95, 5)], prior, 'weight_reps', 'total').some((h) => h.kind === 'weight')).toBe(false);
    // A heavy warm-up in history doesn't hide a real weight PR either.
    expect(detectPrs([P(105, 3)], [...prior, P(140, 1, { setType: 'warmup' })], 'weight_reps', 'total').some((h) => h.kind === 'weight')).toBe(true);
  });

  it('nothing to beat on the first time', () => {
    expect(detectPrs([P(100, 5)], [], 'weight_reps', 'total')).toEqual([]);
  });

  it('buckets: load types apart, machines per machine (or gym), free weights across gyms', () => {
    expect(prBucket({ loadType: 'total', equipment: 'barbell', gymId: 'a' })).toBe(prBucket({ loadType: 'total', equipment: 'barbell', gymId: 'b' }));
    expect(prBucket({ loadType: 'total', equipment: 'barbell' })).not.toBe(prBucket({ loadType: 'per_side', equipment: 'barbell' }));
    expect(prBucket({ loadType: 'per_dumbbell', equipment: 'dumbbell' })).not.toBe(prBucket({ loadType: 'total', equipment: 'dumbbell' }));
    expect(prBucket({ loadType: 'stack', equipment: 'cable', equipmentId: 'm1' })).not.toBe(prBucket({ loadType: 'stack', equipment: 'cable', equipmentId: 'm2' }));
    expect(prBucket({ loadType: 'stack', equipment: 'cable', gymId: 'a' })).not.toBe(prBucket({ loadType: 'stack', equipment: 'cable', gymId: 'b' }));
    // Plate-loaded machines entered per side are still machines.
    expect(prBucket({ loadType: 'per_side', equipment: 'machine_plate', equipmentId: 'sled1' })).not.toBe(prBucket({ loadType: 'per_side', equipment: 'machine_plate', equipmentId: 'sled2' }));
    expect(isMachineLoad('stack', null)).toBe(true);
    expect(isMachineLoad('total', 'smith_machine')).toBe(true);
    expect(isMachineLoad('per_dumbbell', 'dumbbell')).toBe(false);
  });
});

// ─────────────────────────── Comparison ───────────────────────────

const stats = (o: Partial<StatsWithEffort> = {}): StatsWithEffort => ({
  topWeightKg: 100,
  topReps: 5,
  topLoadKg: 100,
  bestE1rm: 112.5,
  reps: 15,
  volumeKg: 1500,
  sets: 3,
  loadType: 'total',
  avgRir: null,
  ...o,
});
const input = (cur: Partial<StatsWithEffort>, prev: Partial<StatsWithEffort> | null, extra: Partial<ExerciseComparisonInput> = {}): ExerciseComparisonInput => ({
  exerciseId: 'bench',
  name: 'Bench press',
  current: stats(cur),
  previous: prev ? stats(prev) : null,
  ...extra,
});

describe('comparison with last time', () => {
  it('heavier top set and more volume = improved, with the changes', () => {
    const r = compareExercise(input({ topWeightKg: 102.5, topLoadKg: 102.5, bestE1rm: 115.3, volumeKg: 1537.5, avgRir: 1 }, { avgRir: 2 }));
    expect(r.verdict).toBe('improved');
    expect(r.weightDiffKg).toBeCloseTo(2.5);
    expect(r.weightBetter).toBe(true);
    expect(r.volumePct).toBeCloseTo(0.025);
    expect(r.rirDiff).toBe(-1);
    expect(effortText(r.rirDiff)).toBe('closer to failure');
  });

  it('more reps at the same weight = improved', () => {
    const r = compareExercise(input({ topReps: 7, bestE1rm: 120, reps: 19, volumeKg: 1900 }, {}));
    expect(r.verdict).toBe('improved');
    expect(r.repsDiff).toBe(2);
  });

  it('same numbers = matched', () => {
    expect(compareExercise(input({}, {})).verdict).toBe('matched');
  });

  it('lighter without a reason = below last time', () => {
    expect(compareExercise(input({ topWeightKg: 90, topLoadKg: 90, bestE1rm: 101, volumeKg: 1350 }, {})).verdict).toBe('lower');
  });

  it('a deload is never labelled worse', () => {
    const rows = [
      compareExercise(input({ topWeightKg: 80, topLoadKg: 80, bestE1rm: 90, volumeKg: 1000 }, {}), { deload: true }),
      compareExercise({ ...input({ topWeightKg: 60, topLoadKg: 60, bestE1rm: 70, volumeKg: 600 }, {}), exerciseId: 'row', name: 'Row' }, { deload: true }),
    ];
    expect(rows.map((r) => r.verdict)).toEqual(['lighter_by_plan', 'lighter_by_plan']);
    const s = summarizeComparison(rows, { deload: true });
    expect(s.tone).toBe('neutral');
    expect(s.lower).toBe(0);
    expect(s.headline).not.toMatch(/below|worse|down/i);
  });

  it('a lighter planned target is "lighter by plan", not worse', () => {
    expect(plannedLighter(90, { topWeightKg: 100, loadType: 'total' })).toBe(true);
    expect(plannedLighter(100, { topWeightKg: 100, loadType: 'total' })).toBe(false);
    // Assisted: more assistance (a higher number) is the lighter session.
    expect(plannedLighter(35, { topWeightKg: 30, loadType: 'assisted' })).toBe(true);
    const r = compareExercise(input({ topWeightKg: 90, topLoadKg: 90, bestE1rm: 101, volumeKg: 1350 }, {}, { plannedTopKg: 90 }));
    expect(r.verdict).toBe('lighter_by_plan');
  });

  it('assisted: less assistance is the improvement', () => {
    const r = compareExercise(input({ loadType: 'assisted', topWeightKg: 25, topLoadKg: 55, bestE1rm: 70 }, { loadType: 'assisted', topWeightKg: 30, topLoadKg: 50, bestE1rm: 63 }));
    expect(r.verdict).toBe('improved');
    expect(r.weightBetter).toBe(true);
    expect(r.weightDiffKg).toBeCloseTo(-5);
  });

  it('first time, other load type or another machine are not judged', () => {
    expect(compareExercise(input({}, null)).verdict).toBe('first_time');
    expect(compareExercise(input({ loadType: 'per_side', topWeightKg: 60 }, {})).verdict).toBe('not_comparable');
    const m = compareExercise(input({ topWeightKg: 50 }, { topWeightKg: 70 }, { machineChanged: true }));
    expect(m.verdict).toBe('not_comparable');
    expect(m.weightDiffKg).toBeNull();
  });

  it('headline: progress, steady, and mostly lower', () => {
    const up = compareExercise(input({ topWeightKg: 105, topLoadKg: 105, bestE1rm: 118 }, {}));
    const same = compareExercise(input({}, {}));
    const down = compareExercise(input({ topWeightKg: 90, topLoadKg: 90, bestE1rm: 101, volumeKg: 1350 }, {}));
    expect(summarizeComparison([up, same]).tone).toBe('positive');
    expect(summarizeComparison([same, same]).headline).toMatch(/Matched/);
    expect(summarizeComparison([down, down, same]).tone).toBe('caution');
    expect(summarizeComparison([compareExercise(input({}, null))]).headline).toMatch(/First time/);
  });

  it('signed numbers and effort words', () => {
    expect(signed(2.5)).toBe('+2.5');
    expect(signed(-1, 0)).toBe('−1');
    expect(signed(0.01, 1)).toBe('±0');
    expect(effortText(0.1)).toBe('same effort');
    expect(effortText(1)).toBe('further from failure');
    expect(effortText(null)).toBeNull();
  });
});

describe('compact set lines', () => {
  it('formats by load type and unit', () => {
    expect(compactSets([{ weightKg: 80, reps: 8 }, { weightKg: 80, reps: 7 }], 'total', 'kg')).toBe('80 kg × 8, 7');
    expect(compactSets([{ weightKg: 80, reps: 8 }, { weightKg: 82.5, reps: 6 }], 'total', 'kg')).toBe('80 × 8, 82.5 × 6 (kg)');
    expect(compactSets([{ weightKg: 20, reps: 10 }], 'per_dumbbell', 'kg')).toBe('20 kg each × 10');
    expect(compactSets([{ weightKg: null, reps: 12 }, { weightKg: null, reps: 10 }], 'none', 'kg')).toBe('12, 10 reps');
    expect(compactSets([{ weightKg: 10, reps: 6 }], 'bodyweight_added', 'kg')).toBe('BW + 10 kg × 6');
    expect(compactSets([{ weightKg: 45.359237, reps: 5 }], 'total', 'lb')).toBe('100 lb × 5');
    expect(compactSets([], 'total', 'kg')).toBe('—');
  });
});

// ─────────────────────────── Totals and muscles ───────────────────────────

const set = (o: Partial<{ set_type: 'normal' | 'warmup'; completed: number; reps: number | null; left_reps: number | null; right_reps: number | null; side: string }> = {}) => ({
  set_type: 'normal' as const,
  completed: 1,
  reps: 8,
  left_reps: null,
  right_reps: null,
  side: 'both',
  ...o,
});

describe('summary totals', () => {
  it('separates warm-ups, counts both sides, ignores unfinished sets', () => {
    const t = summaryTotals([
      { sets: [set({ set_type: 'warmup', reps: 10 }), set(), set({ reps: 6 }), set({ completed: 0 })] } as never,
      { sets: [set({ reps: null, left_reps: 10, right_reps: 9 })] } as never,
      { sets: [set({ set_type: 'warmup' })] } as never,
      { sets: [set({ completed: 0 })] } as never,
    ]);
    expect(t).toEqual({ workingSets: 3, warmupSets: 2, reps: 8 + 6 + 19, exercisesCompleted: 2, exercisesLogged: 3 });
  });
});

describe('muscles trained', () => {
  const m = muscleWork([
    { primary: ['chest', 'front_delts'], secondary: ['triceps'], sets: 3, category: 'strength' },
    { primary: ['triceps'], secondary: [], sets: 2, category: 'strength' },
    { primary: ['lats'], secondary: ['biceps', 'lats'], sets: 1.5 },
    { primary: ['quads'], secondary: [], sets: 4, category: 'cardio' },
  ]);
  it('keeps direct and secondary sets apart', () => {
    const tri = m.muscles.find((x) => x.muscle === 'triceps')!;
    expect(tri).toMatchObject({ direct: 2, secondary: 3, group: 'Arms' });
    expect(m.muscles.find((x) => x.muscle === 'lats')).toMatchObject({ direct: 1.5, secondary: 0 });
    expect(m.muscles.find((x) => x.muscle === 'quads')).toBeUndefined(); // cardio isn't muscle work
    expect(setsText(tri)).toBe('2 direct · 3 secondary');
    expect(setsText({ direct: 1.5, secondary: 0 })).toBe('1.5 direct');
  });
  it('a group counts its busiest muscle, not the sum', () => {
    expect(m.groups.find((g) => g.group === 'Chest')).toMatchObject({ direct: 3 });
    expect(m.groups[0].direct).toBe(3);
    expect(m.maxDirect).toBe(3);
  });
  it('heat: direct work is always stronger than secondary-only', () => {
    expect(heatLevel({ direct: 0, secondary: 5 }, 3)).toBeLessThan(heatLevel({ direct: 1, secondary: 0 }, 10));
    expect(heatLevel({ direct: 3, secondary: 0 }, 3)).toBe(1);
    expect(heatLevel({ direct: 0, secondary: 0 }, 3)).toBe(0);
    const fills = heatFills(m, () => '#ff0000', '#000000');
    expect(fills.chest).toBe('#ff0000');
    expect(fills.biceps).toBeDefined();
    expect(fills.quads).toBeUndefined();
  });
});

// ─────────────────────────── Share card privacy ───────────────────────────

const source: ShareSource = {
  name: 'Push day',
  date: '2026-11-06',
  startedAt: new Date(2026, 10, 6, 6, 45).getTime(),
  durationSec: 3600,
  volumeKg: 5000,
  unit: 'kg',
  workingSets: 16,
  prs: [{ exercise: 'Bench press', label: 'Weight PR', value: '105 kg' }],
  exercises: [{ name: 'Bench press', detail: '100 kg × 5, 5, 5' }],
  muscleFills: { chest: '#ff6600' },
  muscleGroups: ['Chest'],
  bodyweightKg: 83.4,
  notes: 'Slept badly, knee sore',
  gymName: 'Riverside Fitness',
};
const colors = { bg: '#000000', surface: '#111111', border: '#222222', text: '#ffffff', textMuted: '#999999', accent: '#ff6600', gold: '#ffcc00', muscleBase: '#333333', muscleBody: '#222222' };

describe('share card privacy', () => {
  it('private details are off by default and the defaults cannot be changed', () => {
    for (const k of PRIVATE_SHARE_FIELDS) expect(DEFAULT_SHARE_OPTIONS[k]).toBe(false);
    expect(PRIVATE_SHARE_FIELDS).toEqual(expect.arrayContaining(['startTime', 'bodyweight', 'notes', 'gym']));
    expect(Object.isFrozen(DEFAULT_SHARE_OPTIONS)).toBe(true);
  });

  it('the default image and text leave out body weight, notes, gym and the exact time', () => {
    const c = shareCardContent(source);
    const svg = shareCardSvg(c, colors);
    const text = shareCardText(c);
    for (const out of [svg, text]) {
      expect(out).not.toContain('Slept');
      expect(out).not.toContain('Riverside');
      expect(out).not.toContain('Body weight');
      expect(out).not.toContain('06:45');
    }
    expect(text).toContain('Push day');
    expect(text).toContain('Bench press · Weight PR 105 kg');
    expect(svg).toContain('#ff6600'); // muscle map drawn
  });

  it('each private detail appears only when switched on', () => {
    const c = shareCardContent(source, { ...DEFAULT_SHARE_OPTIONS, notes: true, gym: true, startTime: true, bodyweight: true });
    const text = shareCardText(c);
    expect(text).toContain('Slept badly');
    expect(text).toContain('Riverside Fitness');
    expect(text).toContain('06:45');
    expect(text).toContain('83.4 kg');
    expect(shareCardSvg(c, colors)).toContain('Riverside Fitness');
  });

  it('content toggles remove sections', () => {
    const c = shareCardContent(source, { ...DEFAULT_SHARE_OPTIONS, prs: false, exercises: false, muscleMap: false, duration: false, volume: false });
    expect(c.prs).toEqual([]);
    expect(c.exercises).toEqual([]);
    expect(c.muscleFills).toBeNull();
    expect(c.stats.map((s) => s.label)).toEqual(['Working sets']);
  });

  it('escapes text so names cannot break the image', () => {
    const svg = shareCardSvg(shareCardContent({ ...source, name: 'Legs <& "glutes">' }), colors);
    expect(svg).toContain('Legs &lt;&amp; &quot;glutes&quot;&gt;');
  });

  it('wraps long titles to the line limit with an ellipsis', () => {
    const lines = wrapText('A very long workout name that will not fit on a single line of the card at all', 400, 68, 2, true);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith('…')).toBe(true);
  });
});

// ─────────────────────────── Saved workout merge ───────────────────────────

const log = (exercise_id: string, sets: { w: number; r: number; type?: 'warmup' | 'normal' }[], extra: Partial<SessionLogLike> = {}): SessionLogLike => ({
  exercise_id,
  exercise_name: exercise_id,
  superset_group: null,
  load_type: 'total',
  equipment_id: null,
  rest_sec: 90,
  rep_min: 6,
  rep_max: 10,
  target_rir: null,
  notes: 'session note',
  sets: sets.map((s) => ({ set_type: s.type ?? 'normal', weight_kg: s.w, reps: s.r, rir: null, duration_sec: null, distance_m: null, completed: 1 })),
  ...extra,
});
const tex = (id: string, exerciseId: string, n: number, w: number): TemplateExercise => ({
  id,
  exerciseId,
  name: exerciseId,
  supersetGroup: null,
  repMin: 8,
  repMax: 12,
  targetRir: 2,
  restSec: 150,
  loadType: 'total',
  progression: 'double',
  notes: 'keep elbows in',
  alternatives: ['alt'],
  sets: Array.from({ length: n }, (_, i) => ({ id: `${id}-s${i}`, setType: 'normal' as const, targetReps: 8, targetWeightKg: w, targetRir: 2, targetDurationSec: null, targetDistanceM: null, repMin: 8, repMax: 12 })),
});
const template: Template = {
  id: 't1',
  folderId: 'f1',
  name: 'Push A',
  notes: 'saved notes',
  warmupNotes: null,
  color: null,
  position: 0,
  lastUsedAt: null,
  archived: false,
  exercises: [tex('e1', 'bench', 3, 100), tex('e2', 'fly', 2, 20), tex('e3', 'dips', 2, 0)],
};

describe('saved workout from a session', () => {
  it('new saved workout: completed sets only, no session notes', () => {
    const d = templateFromLogs([log('bench', [{ w: 60, r: 10, type: 'warmup' }, { w: 100, r: 5 }]), { ...log('curl', []), sets: [] }], { name: ' Push ' });
    expect(d.name).toBe('Push');
    expect(d.notes).toBeNull();
    expect(d.exercises).toHaveLength(1);
    expect(d.exercises[0].notes).toBeNull();
    expect(d.exercises[0].sets.map((s) => [s.setType, s.targetWeightKg, s.targetReps])).toEqual([
      ['warmup', 60, 10],
      ['normal', 100, 5],
    ]);
  });

  it('update: new targets, settings kept, added and skipped exercises handled', () => {
    const logs = [log('bench', [{ w: 102.5, r: 5 }, { w: 102.5, r: 5 }, { w: 102.5, r: 4 }, { w: 95, r: 8 }]), log('pushdown', [{ w: 30, r: 12 }])];
    const m = mergeSessionIntoTemplate(template, logs);
    expect(m.id).toBe('t1');
    expect(m.name).toBe('Push A');
    expect(m.folderId).toBe('f1');
    expect(m.notes).toBe('saved notes');
    // Skipped exercises go back after the nearest earlier saved exercise; added ones follow.
    expect(m.exercises.map((e) => e.exerciseId)).toEqual(['bench', 'fly', 'dips', 'pushdown']);
    const bench = m.exercises[0];
    expect(bench).toMatchObject({ id: 'e1', restSec: 150, repMin: 8, repMax: 12, notes: 'keep elbows in', progression: 'double', alternatives: ['alt'] });
    expect(bench.sets.map((s) => s.targetWeightKg)).toEqual([102.5, 102.5, 102.5, 95]);
    expect(bench.sets.slice(0, 3).map((s) => s.id)).toEqual(['e1-s0', 'e1-s1', 'e1-s2']); // ids kept where sets line up
    expect(bench.sets[0].repMin).toBe(8);
    // Skipped exercises stay unchanged, after the nearest kept one.
    const fly = m.exercises.find((e) => e.exerciseId === 'fly')!;
    expect(fly.sets.map((s) => s.targetWeightKg)).toEqual([20, 20]);
  });

  it('update can drop skipped exercises, and the preview says what changes', () => {
    const logs = [log('bench', [{ w: 102.5, r: 5 }]), log('pushdown', [{ w: 30, r: 12 }])];
    expect(mergeSessionIntoTemplate(template, logs, { keepSkipped: false }).exercises.map((e) => e.exerciseId)).toEqual(['bench', 'pushdown']);
    const p = previewTemplateUpdate(template, logs, { keepSkipped: false });
    expect(p).toMatchObject({ updated: ['bench'], added: ['pushdown'], skipped: ['fly', 'dips'], removedSkipped: true, setsBefore: 7, setsAfter: 2 });
    expect(previewTemplateUpdate(template, logs).setsAfter).toBe(2 + 2 + 2);
  });
});
