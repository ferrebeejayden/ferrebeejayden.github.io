import { describe, expect, it } from 'vitest';
import { e1rm, loadForReps } from '@/core/training/e1rm';
import { effectiveLoadKg, isHardSet, summarizeSets } from '@/core/training/load';
import { alignPrevious } from '@/core/training/previous';
import { suggestProgression, type SessionSets } from '@/core/training/progression';
import { detectPrs, detectSessionVolumePr } from '@/core/training/prs';
import { recommendRest } from '@/core/training/rest';
import { detectPlateau, weeklyStreaks, plannedCompletion, dayStatus } from '@/core/training/stats';
import { toKg } from '@/core/units';

const lb = (x: number) => toKg(x, 'lb');
const S = (w: number | null, reps: number, extra: Partial<{ rir: number; setType: string; completed: boolean }> = {}) => ({
  setType: (extra.setType ?? 'normal') as never,
  weightKg: w == null ? null : lb(w),
  reps,
  rir: extra.rir ?? null,
  completed: extra.completed ?? true,
});

describe('effective load', () => {
  it('handles each load type', () => {
    expect(effectiveLoadKg(30, 'total')).toBe(30);
    expect(effectiveLoadKg(30, 'per_side')).toBe(60);
    expect(effectiveLoadKg(30, 'per_side', { baseWeightKg: 10 })).toBe(70);
    expect(effectiveLoadKg(20, 'per_dumbbell')).toBe(40);
    expect(effectiveLoadKg(20, 'per_dumbbell', { unilateral: true })).toBe(20);
    expect(effectiveLoadKg(40, 'stack')).toBe(40);
    expect(effectiveLoadKg(20, 'bodyweight_added', { bodyweightKg: 80 })).toBe(100);
    expect(effectiveLoadKg(30, 'assisted', { bodyweightKg: 80 })).toBe(50);
    expect(effectiveLoadKg(30, 'assisted')).toBeNull();
    expect(effectiveLoadKg(null, 'none', { bodyweightKg: 80 })).toBe(80);
  });
  it('per-side volume counts both sides', () => {
    const sets = [S(70, 7), S(70, 6), S(40, 10, { setType: 'warmup' })];
    const v = summarizeSets(sets, 'per_side');
    expect(v.workingSets).toBe(2);
    expect(v.workingVolumeKg).toBeCloseTo(lb(70) * 2 * 13, 6);
    expect(v.volumeKg).toBeCloseTo(lb(70) * 2 * 13 + lb(40) * 2 * 10, 6);
    expect(v.hardSets).toBe(2);
  });
  it('classifies hard sets', () => {
    expect(isHardSet({ setType: 'normal', weightKg: 1, reps: 5, rir: 5, completed: true })).toBe(false);
    expect(isHardSet({ setType: 'normal', weightKg: 1, reps: 5, rir: 2, completed: true })).toBe(true);
    expect(isHardSet({ setType: 'warmup', weightKg: 1, reps: 5, completed: true })).toBe(false);
    expect(isHardSet({ setType: 'normal', weightKg: 1, reps: 5, completed: false })).toBe(false);
  });
});

describe('e1rm', () => {
  it('epley', () => {
    expect(e1rm(100, 1)).toBe(100);
    expect(e1rm(100, 10)).toBeCloseTo(133.33, 1);
    expect(e1rm(100, 8, 2)).toBeCloseTo(133.33, 1);
    expect(loadForReps(e1rm(100, 5), 5)).toBeCloseTo(100, 6);
  });
});

describe('previous alignment', () => {
  it('matches warmups to warmups and working sets in order', () => {
    const prev = [S(40, 10, { setType: 'warmup' }), S(60, 11), S(70, 7), S(70, 6)];
    const cur = [{ setType: 'warmup' as const }, { setType: 'normal' as const }, { setType: 'normal' as const }, { setType: 'normal' as const }, { setType: 'normal' as const }];
    const a = alignPrevious(cur, prev);
    expect(a.map((x) => x?.reps ?? null)).toEqual([10, 11, 7, 6, null]);
  });
});

describe('double progression (6–8 example from brief)', () => {
  const run = (sets: ReturnType<typeof S>[], targetRir = 1) =>
    suggestProgression({ method: 'double', repMin: 6, repMax: 8, targetRir, incrementKg: lb(5), history: [{ at: 0, sets } as SessionSets] });
  it('70 × 6 → maintain weight', () => {
    const r = run([S(70, 6)]);
    expect(r.action).toBe('maintain');
    expect(r.weightKg).toBeCloseTo(lb(70));
  });
  it('70 × 7 → attempt another rep', () => {
    const r = run([S(70, 7)]);
    expect(r.action).toBe('add_reps');
    expect(r.targetReps).toBe(8);
  });
  it('70 × 8 across sets with sufficient RIR → consider increase', () => {
    const r = run([S(70, 8, { rir: 1 }), S(70, 8, { rir: 1 })]);
    expect(r.action).toBe('increase');
    expect(r.weightKg).toBeCloseTo(lb(75), 6);
    expect(r.targetReps).toBe(6);
  });
  it('8 reps but grinding below target RIR → hold', () => {
    const r = run([S(70, 8, { rir: 0 })], 2);
    expect(r.action).toBe('maintain');
  });
  it('not all sets at top → no increase', () => {
    const r = run([S(70, 8), S(70, 7)]);
    expect(r.action).not.toBe('increase');
  });
  it('low readiness holds increase', () => {
    const r = suggestProgression({ method: 'double', repMin: 6, repMax: 8, incrementKg: lb(5), readiness: 30, history: [{ at: 0, sets: [S(70, 8)] }] });
    expect(r.action).toBe('maintain');
  });
  it('no history → low confidence', () => {
    expect(suggestProgression({ method: 'double', repMin: 6, repMax: 8, incrementKg: 1, history: [] }).confidence).toBe('low');
  });
  it('rounds to equipment increments', () => {
    const r = suggestProgression({ method: 'linear', repMin: 5, repMax: 5, incrementKg: 2.5, history: [{ at: 0, sets: [{ setType: 'normal', weightKg: 100, reps: 5, completed: true }] }] });
    expect(r.weightKg).toBe(102.5);
  });
  it('deload reduces load', () => {
    const r = suggestProgression({ method: 'double', repMin: 6, repMax: 8, incrementKg: 2.5, deload: true, history: [{ at: 0, sets: [{ setType: 'normal', weightKg: 100, reps: 8, completed: true }] }] });
    expect(r.action).toBe('deload');
    expect(r.weightKg).toBe(90);
  });
});

describe('PR detection', () => {
  const P = (id: string, w: number, reps: number, setType = 'normal') => ({ id, setType: setType as never, weightKg: w, reps, completed: true });
  it('no PRs on first session', () => {
    expect(detectPrs([P('a', 100, 5)], [], 'weight_reps', 'total')).toEqual([]);
  });
  it('detects weight, e1rm and reps-at-weight PRs', () => {
    const prior = [P('p1', 100, 5), P('p2', 90, 8)];
    const hits = detectPrs([P('c1', 105, 3), P('c2', 90, 10)], prior, 'weight_reps', 'total');
    const kinds = hits.map((h) => h.kind).sort();
    expect(kinds).toContain('weight');
    expect(kinds).toContain('reps_at_weight');
    const rep = hits.find((h) => h.kind === 'reps_at_weight')!;
    expect(rep.setId).toBe('c2');
    expect(rep.previous).toBe(8);
  });
  it('ignores warm-ups', () => {
    expect(detectPrs([P('c', 200, 5, 'warmup')], [P('p', 100, 5)], 'weight_reps', 'total')).toEqual([]);
  });
  it('assisted: less assistance is a PR', () => {
    const hits = detectPrs([P('c', 20, 5)], [P('p', 30, 5)], 'weight_reps', 'assisted', { bodyweightKg: 80 });
    expect(hits.find((h) => h.kind === 'weight')?.value).toBe(20);
  });
  it('session volume PR', () => {
    expect(detectSessionVolumePr(1000, [900, 950])?.kind).toBe('session_volume');
    expect(detectSessionVolumePr(900, [950])).toBeNull();
  });
});

describe('rest recommendations', () => {
  const base = { mechanic: 'compound' as const, repMax: 8, defaultSec: 120, warmupSec: 60 };
  it('uses warmup default', () => expect(recommendRest({ ...base, setType: 'warmup' }).seconds).toBe(60));
  it('heavy compound longer', () => expect(recommendRest({ ...base, setType: 'normal', repMax: 5 }).seconds).toBe(180));
  it('failure adds time', () => expect(recommendRest({ ...base, setType: 'failure' }).seconds).toBe(180));
  it('isolation shorter', () => expect(recommendRest({ ...base, mechanic: 'isolation', repMax: 15, setType: 'normal' }).seconds).toBe(75));
  it('custom respected', () => expect(recommendRest({ ...base, setType: 'normal', customSec: 180, strategy: 'fixed' }).seconds).toBe(180));
  it('mid-superset short', () => expect(recommendRest({ ...base, setType: 'normal', midSuperset: true }).seconds).toBe(15));
});

describe('stats', () => {
  it('weekly streaks: current week in progress does not break streak', () => {
    // Weeks starting Mon 2026-11-09, 11-16, 11-23; today Wed 2026-12-02 (week of 11-30, no workout yet)
    const r = weeklyStreaks(['2026-11-10', '2026-11-17', '2026-11-25'], '2026-12-02');
    expect(r.current).toBe(3);
    expect(r.longest).toBe(3);
  });
  it('weekly streaks: gap breaks', () => {
    const r = weeklyStreaks(['2026-11-02', '2026-11-17', '2026-11-25', '2026-12-01'], '2026-12-02');
    expect(r.current).toBe(3);
    expect(r.longest).toBe(3);
  });
  it('planned rest days never count as missed', () => {
    const r = plannedCompletion(
      [
        { date: '2026-11-30', kind: 'workout', status: 'completed' },
        { date: '2026-12-01', kind: 'rest', status: 'planned' },
        { date: '2026-12-01', kind: 'workout', status: 'planned' },
        { date: '2026-12-02', kind: 'workout', status: 'planned' },
      ],
      '2026-12-02',
    );
    expect(r).toMatchObject({ planned: 2, completed: 1, missed: 1 });
    expect(dayStatus('2026-12-01', '2026-12-02', { date: '2026-12-01', kind: 'rest', status: 'planned' }, false, false)).toBe('rest');
  });
  it('plateau detection', () => {
    const d = 86400000;
    const flat = [100, 102, 104, 105, 105, 105, 104.5].map((v, i) => ({ at: i * 7 * d, value: v }));
    expect(detectPlateau(flat).status).toBe('plateau');
    const up = [100, 102, 104, 106, 108, 110, 112].map((v, i) => ({ at: i * 7 * d, value: v }));
    expect(detectPlateau(up).status).toBe('progressing');
    expect(detectPlateau(up.slice(0, 3)).status).toBe('insufficient');
  });
});
