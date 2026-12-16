/**
 * Adaptive expenditure (1.6, audit NC-6 to NC-8): synthetic people with a KNOWN true maintenance.
 * The simulator below is written for the test (it does not use the code under test): weight
 * follows energy balance at 7,700 kcal/kg plus seeded day-to-day water noise, logging can be
 * partial or missing, and a diet start can add a water/glycogen drop. Weekly check-ins then run
 * the filter forward, each one starting from the last state, as the app does.
 *
 * Stated tolerances (each checked over 25 seeds; the numbers seen when this was written are in
 * brackets, so the margins are visible):
 * - Converges: from day 55 on, within ± 150 kcal of the truth (worst seen 122), with the 80 %
 *   interval holding the truth in at least 80 % of check-ins (seen 96–100 %). Covers maintenance,
 *   gain, partial logging and missing days.
 * - Calibration (days 1–38 after a diet start): the estimate never moves the way water and
 *   glycogen would push it. In the audit's scenario A (NC-6: start 2,900, truth 2,600 then 2,400
 *   from day 35, 1.5 kg water drop, ± 0.58 kg scale noise) it never rises above 2,900 (1.5 rose
 *   to 3,108) and its error never grows while calibrating; after the truth drops it is within
 *   ± 175 by day 69 (seen 157; mean absolute error ≤ 100, seen 87) and ± 150 by day 90 (seen 114).
 * - Refuses (keeps the estimate and says what is missing) with under 14 complete days, under
 *   60 % complete days or under 8 weigh-ins.
 */
import { describe, expect, it } from 'vitest';

import { addDays, type DayKey } from '@/core/dates';
import type { LoggedDay } from '@/core/nutrition/days';
import { adaptiveEstimate, calibrationStarts, confidenceFromHalfWidth, kalmanStep, theilSen, type AdaptiveEstimate, type KalmanState, type WeighIn } from '@/core/nutrition/expenditure';

const START: DayKey = '2026-01-05';
const SEEDS = Array.from({ length: 25 }, (_, i) => i + 1);

/** mulberry32: small seeded PRNG. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => {
    const u = Math.max(1e-12, next());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  };
  return { next, normal };
}

interface Person {
  days: number;
  truth: (day: number) => number;
  intake: (day: number) => number;
  startKg?: number;
  /** Water/glycogen drop after a diet start on day 0 (kg, reached with a 3-day time constant). */
  waterDropKg?: number;
  waterSd?: number;
  intakeSd?: number;
  /** Share of days logged partly (60 % of food, 2 meals) and not marked. */
  partialShare?: number;
  /** Share of days with nothing logged. */
  missingShare?: number;
  /** Weigh in only on these days of the week (0 = START's weekday); default every day. */
  weighDays?: number[];
}

function simulate(p: Person, seed: number): { days: LoggedDay[]; weighIns: WeighIn[] } {
  const r = rng(seed);
  const days: LoggedDay[] = [];
  const weighIns: WeighIn[] = [];
  let fatKg = p.startKg ?? 85;
  for (let d = 0; d < p.days; d++) {
    const date = addDays(START, d);
    const eaten = p.intake(d) + (p.intakeSd ?? 150) * r.normal();
    fatKg += (eaten - p.truth(d)) / 7700;
    const water = p.waterDropKg ? -p.waterDropKg * (1 - Math.exp(-(d + 1) / 3)) : 0;
    if (!p.weighDays || p.weighDays.includes(d % 7)) weighIns.push({ date, kg: fatKg + water + (p.waterSd ?? 0.35) * r.normal() });
    const roll = r.next();
    if (roll < (p.missingShare ?? 0)) days.push({ date, kcal: 0, entries: 0, meals: 0, status: null });
    else if (roll < (p.missingShare ?? 0) + (p.partialShare ?? 0)) days.push({ date, kcal: eaten * 0.6, entries: 3, meals: 2, status: null });
    else days.push({ date, kcal: eaten, entries: 8, meals: 4, status: null });
  }
  return { days, weighIns };
}

/** Weekly check-ins from day `first`, each continuing from the last state. */
function run(p: Person, seed: number, o: { formula: number; starts?: DayKey[]; first?: number; rmr?: number }) {
  const { days, weighIns } = simulate(p, seed);
  const out: { day: number; e: AdaptiveEstimate }[] = [];
  let state: KalmanState | null = null;
  for (let d = o.first ?? 13; d < p.days; d += 7) {
    const to = addDays(START, d);
    const e = adaptiveEstimate({ to, days: days.filter((x) => x.date <= to), weighIns: weighIns.filter((w) => w.date <= to), starts: o.starts ?? [], formula: o.formula, state, rmr: o.rmr ?? 1850 });
    state = e.state;
    out.push({ day: d, e });
  }
  return out;
}

/** From `fromDay` on: every estimate within `tol` of the truth; the 80 % interval holds it in ≥ 80 % of check-ins. */
function converged(p: Person, o: Parameters<typeof run>[2], truth: (day: number) => number, fromDay = 55, tol = 150) {
  let checks = 0;
  let covered = 0;
  for (const seed of SEEDS) {
    for (const { day, e } of run(p, seed, o)) {
      if (day < fromDay) continue;
      expect(Math.abs(e.estimate - truth(day)), `seed ${seed} day ${day}: ${Math.round(e.estimate)} vs ${truth(day)}`).toBeLessThanOrEqual(tol);
      checks++;
      if (e.interval80.low <= truth(day) && e.interval80.high >= truth(day)) covered++;
    }
  }
  expect(covered / checks).toBeGreaterThanOrEqual(0.8);
}

/** Check-ins inside calibration (before day 38 after a start on day 0). */
const calibrating = (rs: { day: number; e: AdaptiveEstimate }[]) => rs.filter((r) => r.day < 38);

describe('statistics building blocks (hand-checked)', () => {
  it('Theil–Sen ignores one outlier', () => {
    // y = 2x except one wild point; pairwise slope median stays 2.
    expect(theilSen([0, 1, 2, 3, 4], [0, 2, 4, 30, 8])).toBe(2);
  });

  it('a Kalman step weighs by certainty', () => {
    // prior 2,500 ± 200 (var 40,000), observation 2,800 ± 200 → halfway, variance halves.
    const k = kalmanStep({ mean: 2500, variance: 40000 }, { value: 2800, variance: 40000 });
    expect(k.gain).toBe(0.5);
    expect(k.mean).toBe(2650);
    expect(k.variance).toBe(20000);
  });

  it('confidence follows the 80 % half-width', () => {
    expect(confidenceFromHalfWidth(149)).toBe('high');
    expect(confidenceFromHalfWidth(150)).toBe('moderate');
    expect(confidenceFromHalfWidth(299)).toBe('moderate');
    expect(confidenceFromHalfWidth(300)).toBe('low');
  });

  it('calibration starts at the diet start, the first target and changes of 300 kcal or more', () => {
    const t = [
      { effective_from: '2026-01-01', kcal: 2500 },
      { effective_from: '2026-02-01', kcal: 2350 },
      { effective_from: '2026-03-01', kcal: 2000 },
    ];
    expect(calibrationStarts(t, '2026-01-10')).toEqual(['2026-01-01', '2026-01-10', '2026-03-01']);
  });
});

describe('scenarios with a known true maintenance', () => {
  it('maintenance: a formula 300 kcal low converges to the truth (2,800)', () => {
    converged({ days: 112, truth: () => 2800, intake: () => 2800 }, { formula: 2500 }, () => 2800);
  });

  it('gain: eating 3,000 with a true 2,700 and a formula of 2,900', () => {
    converged({ days: 112, truth: () => 2700, intake: () => 3000 }, { formula: 2900 }, () => 2700);
  });

  it('partial logging: 30 % of days logged at 60 % are left out instead of read as low intake', () => {
    const p: Person = { days: 112, truth: () => 2600, intake: () => 2600, partialShare: 0.3 };
    converged(p, { formula: 2300 }, () => 2600);
    for (const seed of SEEDS) {
      const rs = run(p, seed, { formula: 2300 });
      // The share of complete days is reported (shown next to the estimate).
      const last = rs[rs.length - 1].e;
      expect(last.completeShare).toBeGreaterThan(0.4);
      expect(last.completeShare).toBeLessThan(1);
      // Counting every logged day would average 0.7 × 2,600 + 0.3 × 1,560 = 2,288.
      for (const { e } of rs) if (e.avgIntake != null) expect(e.avgIntake).toBeGreaterThan(2500);
    }
  });

  it('missing days: a third of days with nothing logged still converges', () => {
    converged({ days: 112, truth: () => 2900, intake: () => 2600, missingShare: 0.33 }, { formula: 2700 }, () => 2900);
  });

  it('water drop (audit NC-6 scenario A): never moves the wrong way while calibrating', () => {
    const truth = (d: number) => (d < 35 ? 2600 : 2400);
    const p: Person = { days: 112, truth, intake: () => 2400, waterDropKg: 1.5, waterSd: 0.58 };
    const errs69: number[] = [];
    for (const seed of SEEDS) {
      const rs = run(p, seed, { formula: 2900, starts: [START] });
      let lastErr = Infinity;
      for (const { day, e } of calibrating(rs)) {
        expect(e.estimate, `seed ${seed} day ${day}`).toBeLessThanOrEqual(2900 + 1e-9);
        const err = Math.abs(e.estimate - truth(day));
        expect(err, `seed ${seed} day ${day}`).toBeLessThanOrEqual(lastErr + 1e-9);
        lastErr = err;
      }
      // The first check-in can't use data yet: days 1–10 are left out, so 4 usable days remain.
      expect(rs[0].e.used).toBe(false);
      expect(rs[0].e.explanation.join(' ')).toMatch(/water and glycogen/);
      for (const { day, e } of rs) {
        if (day >= 69) expect(Math.abs(e.estimate - truth(day)), `seed ${seed} day ${day}`).toBeLessThanOrEqual(day >= 90 ? 150 : 175);
        if (day === 69) errs69.push(Math.abs(e.estimate - truth(day)));
      }
    }
    expect(errs69.reduce((a, b) => a + b, 0) / errs69.length).toBeLessThanOrEqual(100);
  });

  it('water drop with an exact formula: the estimate is not pushed up during a cut', () => {
    const p: Person = { days: 112, truth: () => 2800, intake: () => 2300, waterDropKg: 1.5 };
    for (const seed of SEEDS) for (const { e } of calibrating(run(p, seed, { formula: 2800, starts: [START] }))) expect(e.estimate).toBeLessThanOrEqual(2800 + 1e-9);
    converged(p, { formula: 2800, starts: [START] }, () => 2800);
  });

  it('a formula that is too low during a cut waits for clean data, then catches up', () => {
    const p: Person = { days: 112, truth: () => 2800, intake: () => 2300, waterDropKg: 1.5 };
    for (const seed of SEEDS) {
      const rs = run(p, seed, { formula: 2500, starts: [START] });
      for (const { e } of calibrating(rs)) {
        expect(e.estimate).toBe(2500);
        if (e.observation) expect(e.rejected).toBe('calibration_direction');
      }
    }
    converged(p, { formula: 2500, starts: [START] }, () => 2800);
  });

  it('a surplus start with water gain: the estimate is not pushed down', () => {
    const p: Person = { days: 112, truth: () => 2700, intake: () => 3000, waterDropKg: -1 };
    for (const seed of SEEDS) for (const { e } of calibrating(run(p, seed, { formula: 2700, starts: [START] }))) expect(e.estimate).toBeGreaterThanOrEqual(2700 - 1e-9);
    converged(p, { formula: 2700, starts: [START] }, () => 2700);
  });

  it('sparse weigh-ins: once a week is not enough; twice a week is', () => {
    const weekly = run({ days: 56, truth: () => 2800, intake: () => 2800, weighDays: [0] }, 1, { formula: 2500 });
    for (const { e } of weekly) {
      expect(e.used).toBe(false);
      expect(e.estimate).toBe(2500);
      expect(e.missing.join(' ')).toMatch(/weigh-in/);
    }
    // 2 a week → 8 in 28 days.
    const twice = run({ days: 56, truth: () => 2800, intake: () => 2800, weighDays: [0, 3] }, 1, { formula: 2500, first: 27 });
    expect(twice[0].e.used).toBe(true);
    expect(twice[twice.length - 1].e.estimate).toBeGreaterThan(2500);
  });

  it('half-logged weeks: under 60 % complete days refuses and says why', () => {
    // 28 days: 16 complete (4 meals, 2,600) and 12 half-logged (2 meals, 1,500); 16 ÷ 28 = 57 %.
    const days: LoggedDay[] = Array.from({ length: 28 }, (_, d) =>
      d < 16 ? { date: addDays(START, d), kcal: 2600, entries: 8, meals: 4, status: null } : { date: addDays(START, d), kcal: 1500, entries: 3, meals: 2, status: null },
    );
    const complete = days.filter((d) => d.meals === 4).length;
    expect(complete).toBe(16);
    const weighIns = days.map((d, i) => ({ date: d.date, kg: 85 - 0.01 * i }));
    const e = adaptiveEstimate({ to: addDays(START, 27), days, weighIns, starts: [], formula: 2600, state: null, rmr: 1700 });
    expect(e.used).toBe(false);
    expect(e.estimate).toBe(2600);
    expect(e.missing.join(' ')).toMatch(/at least 60% of days \(57% of the last 28 days/);
  });
});

describe('refusals and limits', () => {
  it('refuses with too little data and keeps the formula', () => {
    const { days, weighIns } = simulate({ days: 10, truth: () => 2800, intake: () => 2800, weighDays: [0, 2, 4] }, 1);
    const e = adaptiveEstimate({ to: addDays(START, 9), days, weighIns, starts: [], formula: 2600, state: null, rmr: 1850 });
    expect(e.used).toBe(false);
    expect(e.estimate).toBe(2600);
    expect(e.missing.join(' ')).toMatch(/4 more complete days/);
    expect(e.missing.join(' ')).toMatch(/weigh-in/);
    // Formula ± 9 %: 80 % half-width = 1.2816 × 0.09 × 2,600 = 299.9.
    expect(e.halfWidth80).toBeCloseTo(299.89, 1);
    // 299.9 is just under 300, so "moderate".
    expect(e.confidence).toBe('moderate');
  });

  it('rejects an observation outside what bodies burn (under 1.1 × resting energy)', () => {
    // Logs 1,200 complete kcal a day at stable weight: 1,200 < 1.1 × 1,850 = 2,035.
    const { days, weighIns } = simulate({ days: 28, truth: () => 1200, intake: () => 1200, intakeSd: 0, waterSd: 0.1 }, 3);
    const e = adaptiveEstimate({ to: addDays(START, 27), days, weighIns, starts: [], formula: 2600, state: null, rmr: 1850 });
    expect(e.rejected).toBe('implausible');
    expect(e.used).toBe(false);
    expect(e.estimate).toBe(2600);
  });

  it('rejects an observation more than 25 % away while calibrating', () => {
    // Truth 2,000 but formula 3,000: 1,000 away (33 %) during the first 38 days after a start.
    const { days, weighIns } = simulate({ days: 30, truth: () => 2000, intake: () => 2000, waterSd: 0.1 }, 4);
    const e = adaptiveEstimate({ to: addDays(START, 29), days, weighIns, starts: [addDays(START, -5)], formula: 3000, state: null, rmr: 1500 });
    expect(e.rejected).toBe('calibration_gate');
    expect(e.estimate).toBe(3000);
  });
});
