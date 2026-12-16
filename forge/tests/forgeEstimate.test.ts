/**
 * Forge estimate (1.6, audit NC-1 to NC-5, NC-17 to NC-19). Every expected number here was worked
 * out by hand / with an independent script from the formulas in docs/nutrition-calculations.md,
 * never by calling the code under test:
 *
 *   RMR   = 10·kg + 6.25·cm − 5·age + 5 (male) / −161 (female); Katch 370 + 21.6·LBM (5–50 % fat)
 *   Base  = RMR × (36.7 − 3.2 + 1.4) / 24 for a desk day
 *   Steps = (steps − 2,500) × (3.5·3.5·kg/200 − 1.4·RMR/1440) / 100 / 0.9
 *   Exercise = sessions/wk × minutes × (MET·3.5·kg/200 − 1.4·RMR/1440) / 0.9 / 7
 *   80 % range = ± 1.2816 × √((0.08·base)² + (0.06·base)² + (0.15·steps)² + lifting band²)
 */
import { describe, expect, it } from 'vitest';

import { forgeEstimate, legacyCurrentActivity, normalizeCurrentActivity, totalSessions, type CurrentActivity, type ForgeInput } from '@/core/nutrition/forgeEstimate';

const LB = 0.45359237;
const OWNER_KG = 195 * LB; // 88.4505
const OWNER_CM = 70 * 2.54; // 177.8

const owner = (current: CurrentActivity | null, extra: Partial<ForgeInput> = {}): ForgeInput => ({
  sex: 'male',
  weightKg: OWNER_KG,
  heightCm: OWNER_CM,
  age: 21,
  occupation: 'desk',
  avgSteps: 7000,
  current,
  ...extra,
});
const lifts = (n: number): CurrentActivity => ({ sessions: n ? [{ type: 'resistance', perWeek: n, minutes: 60 }] : [], stepsIncludeWorkouts: false, source: 'answer' });

describe('Forge estimate: the owner example (male, 21, 5′10″, 195 lb, desk, 7,000 steps)', () => {
  it('builds maintenance from resting energy, a desk base and steps above 2,500', () => {
    const f = forgeEstimate(owner(lifts(0)))!;
    expect(f.rmr).toBeCloseTo(1895.755, 2);
    expect(f.rmrMethod).toBe('mifflin_st_jeor');
    expect(f.basePal).toBeCloseTo(34.9 / 24, 6);
    expect(f.base).toBeCloseTo(2756.744, 2);
    expect(f.kcalPerStep).toBeCloseTo(0.0397167, 6);
    expect(f.steps).toBeCloseTo(178.725, 2);
    expect(f.exercise).toBe(0);
    expect(f.tdee).toBeCloseTo(2935.469, 2);
    // About 2,940 (likely 2,580–3,290), the audit's expected result with no current sessions.
    expect(Math.round(f.tdee / 10) * 10).toBe(2940);
    expect(f.range.low).toBeCloseTo(2580.5, 0);
    expect(f.range.high).toBeCloseTo(3290.4, 0);
  });

  it('adds weight training per session from a 3.5–5.0 MET band, never a whole activity tier', () => {
    const three = forgeEstimate(owner(lifts(3)))!;
    const six = forgeEstimate(owner(lifts(6)))!;
    const s = six.sessions[0];
    expect(s.perSessionLow).toBeCloseTo(238.3, 1);
    expect(s.perSession).toBeCloseTo(315.694, 2);
    expect(s.perSessionHigh).toBeCloseTo(393.088, 2);
    expect(three.tdee).toBeCloseTo(3070.77, 1);
    expect(six.tdee).toBeCloseTo(3206.06, 1);
    // The audit's bands: 3,040–3,100 with three sessions now, 3,140–3,270 with six.
    expect(three.tdee).toBeGreaterThanOrEqual(3040);
    expect(three.tdee).toBeLessThanOrEqual(3100);
    expect(six.tdee).toBeGreaterThanOrEqual(3140);
    expect(six.tdee).toBeLessThanOrEqual(3270);
    // Self-reported training widens the range by 3 % of maintenance.
    expect(six.widenedBy).toContain('training_self_reported');
  });

  it('never reads planned training: unknown current training counts as none and says so', () => {
    const f = forgeEstimate(owner(null))!;
    expect(f.trainingUnknown).toBe(true);
    expect(f.exercise).toBe(0);
    expect(f.tdee).toBeCloseTo(2935.469, 2);
    expect(f.widenedBy).toContain('training_unknown');
  });

  it('effort only changes cardio: "hard" weights cost the same as weights', () => {
    const plain = forgeEstimate(owner({ sessions: [{ type: 'resistance', perWeek: 4, minutes: 60 }] }))!;
    const hard = forgeEstimate(owner({ sessions: [{ type: 'resistance', perWeek: 4, minutes: 60, effort: 'hard' }] }))!;
    expect(hard.tdee).toBeCloseTo(plain.tdee, 6);
    expect(hard.sessions[0].effort).toBeNull();
  });
});

describe('Forge estimate: session types and step overlap (NC-4)', () => {
  it('costs a run by its own MET (9.8 moderate), not as lifting', () => {
    const f = forgeEstimate(owner({ sessions: [{ type: 'run', perWeek: 3, minutes: 45, effort: 'moderate' }], stepsIncludeWorkouts: false }))!;
    expect(f.sessions[0].perSession).toBeCloseTo(666.308, 2);
    expect(f.exercise).toBeCloseTo(285.561, 2);
    expect(f.tdee).toBeCloseTo(2935.469 + 285.561, 1);
  });

  it('counts walks and runs only through steps when the steps include workouts', () => {
    const f = forgeEstimate(
      owner({
        sessions: [
          { type: 'run', perWeek: 3, minutes: 45, effort: 'moderate' },
          { type: 'resistance', perWeek: 2, minutes: 60 },
        ],
        stepsIncludeWorkouts: true,
      }),
    )!;
    const run = f.sessions.find((s) => s.type === 'run')!;
    expect(run.inSteps).toBe(true);
    expect(run.perDay).toBe(0);
    // Weights are still counted: 2 × 315.694 / 7.
    expect(f.exercise).toBeCloseTo(90.198, 2);
  });

  it('works for a different person (female, 30, 165 cm, 60 kg, 8,000 steps, 2 × 30 min easy cycling)', () => {
    const f = forgeEstimate({ sex: 'female', weightKg: 60, heightCm: 165, age: 30, occupation: 'desk', avgSteps: 8000, current: { sessions: [{ type: 'cycle', perWeek: 2, minutes: 30, effort: 'easy' }] } })!;
    expect(f.rmr).toBeCloseTo(1320.25, 2);
    expect(f.base).toBeCloseTo(1919.864, 2);
    expect(f.steps).toBeCloseTo(146.143, 2);
    expect(f.exercise).toBeCloseTo(45.775, 2);
    expect(f.tdee).toBeCloseTo(2111.782, 2);
  });
});

describe('Forge estimate: body fat, assumptions and plausibility (NC-17)', () => {
  it('uses Katch–McArdle only for body fat 5–50 % and says it is an estimate', () => {
    const k = forgeEstimate(owner(lifts(0), { bodyFatPct: 15 }))!;
    expect(k.rmrMethod).toBe('katch_mcardle');
    expect(k.rmr).toBeCloseTo(1993.951, 2);
    expect(k.warnings.map((w) => w.code)).toContain('body_fat_estimate');
    for (const bf of [3, 60]) {
      const m = forgeEstimate(owner(lifts(0), { bodyFatPct: bf }))!;
      expect(m.rmrMethod).toBe('mifflin_st_jeor');
      expect(m.rmr).toBeCloseTo(1895.755, 2);
      expect(m.warnings.map((w) => w.code)).toContain('body_fat_ignored');
    }
  });

  it('refuses impossible measurements', () => {
    expect(forgeEstimate(owner(null, { weightKg: 0 }))).toBeNull();
    expect(forgeEstimate(owner(null, { weightKg: -5 }))).toBeNull();
    expect(forgeEstimate(owner(null, { heightCm: 0 }))).toBeNull();
  });

  it('warns above PAL 2.4 and above 20 hours of exercise a week', () => {
    const f = forgeEstimate(owner({ sessions: [{ type: 'run', perWeek: 14, minutes: 120, effort: 'hard' }] }))!;
    expect(f.tdee).toBeCloseTo(6984.4, 0);
    expect(f.pal).toBeCloseTo(3.684, 2);
    const codes = f.warnings.map((w) => w.code);
    expect(codes).toContain('pal_high');
    expect(codes).toContain('exercise_hours_high');
  });

  it('uses typical steps for the work day when steps are unknown and widens the range', () => {
    const f = forgeEstimate(owner(lifts(0), { avgSteps: null }))!;
    expect(f.stepsSource).toBe('typical');
    expect(f.stepsUsed).toBe(6000);
    expect(f.steps).toBeCloseTo(139.008, 2);
    expect(f.widenedBy).toContain('steps_unknown');
  });

  it('applies edited assumptions inside their bounds only', () => {
    const f = forgeEstimate(owner(lifts(0), { overrides: { basePal: 1.6 } }))!;
    expect(f.adjusted).toBe(true);
    expect(f.base).toBeCloseTo(3033.208, 2);
    const ignored = forgeEstimate(owner(lifts(0), { overrides: { basePal: 3 } }))!;
    expect(ignored.adjusted).toBe(false);
    expect(ignored.base).toBeCloseTo(2756.744, 2);
  });
});

describe('current activity storage', () => {
  it('keeps only valid sessions and drops effort for weights', () => {
    const a = normalizeCurrentActivity({
      sessions: [
        { type: 'resistance', perWeek: 3, minutes: 60, effort: 'hard' },
        { type: 'run', perWeek: 2, minutes: 30, effort: 'easy' },
        { type: 'yoga', perWeek: 2, minutes: 30 },
        { type: 'swim', perWeek: 0, minutes: 30 },
      ],
      stepsIncludeWorkouts: true,
    })!;
    expect(a.sessions).toEqual([
      { type: 'resistance', perWeek: 3, minutes: 60, effort: null },
      { type: 'run', perWeek: 2, minutes: 30, effort: 'easy' },
    ]);
    expect(totalSessions(a)).toBe(5);
    expect(normalizeCurrentActivity('nonsense')).toBeNull();
  });

  it('reads a 1.5 count as weight training and an unknown count as unknown', () => {
    expect(legacyCurrentActivity(4, 45)?.sessions).toEqual([{ type: 'resistance', perWeek: 4, minutes: 45 }]);
    expect(legacyCurrentActivity(0, 45)?.sessions).toEqual([]);
    expect(legacyCurrentActivity(null, 45)).toBeNull();
  });
});
