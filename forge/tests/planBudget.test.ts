/**
 * 1.5.1 generation quality: the workload budget, beginner-safe choices, effort separate from
 * volume, focus areas that redistribute rather than inflate, and one duration estimate that the
 * generator builds against. Each block says what it checks and why the bound is what it is.
 */
import { describe, expect, it } from 'vitest';

import { setRir } from '@/core/training/planEdit';
import { generatePlan, hardForBeginners, heavyUnsupported, isRecoverySession, rirFloor, volumeTargets, workloadBudget, type GeneratorInput } from '@/core/training/planGenerator';
import { areaVolume, isLightWork, sessionEstimate, sessionMinutes, sessionSeconds, weeklyAreaSets, weeklyVolume } from '@/core/training/planResolve';
import type { ExerciseInfo, PlanDraft, PlanLevel, PlanSession } from '@/core/training/planTypes';
import { durationFromSeconds, estimateDuration, estimateLabel, estimateSeconds, estimateSpoken, templateStats, type StatsExercise } from '@/core/training/templateStats';
import type { VolumeStyle } from '@/core/types';
import { exerciseLibrary } from '@/data/exercises';
import { toTemplateExercises } from '@/db/repos/premade';
import { exerciseLine } from '@/features/plans/format';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const base: GeneratorInput = { daysPerWeek: 4, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar' };
const gen = (patch: Partial<GeneratorInput> = {}) => generatePlan({ ...base, ...patch }, lookup);
const hardSessions = (d: PlanDraft) => d.sessions.filter((s) => !isRecoverySession(s));
const lifts = (s: PlanSession) => s.exercises.filter((e) => !isLightWork(e, lookup));
const sets = (s: PlanSession) => lifts(s).reduce((n, e) => n + e.sets, 0);
/** Hard sessions in the week, each counted as often as it is scheduled. */
const week = (d: PlanDraft) => d.cycle.flatMap((k) => (k ? [d.sessions.find((s) => s.key === k)!] : [])).filter((s) => !isRecoverySession(s));
const weekSets = (d: PlanDraft) => week(d).reduce((n, s) => n + sets(s), 0);
/** Exercises with the chest as a prime mover (upper-chest pressing included: it is chest work). */
const chestMoves = (s: PlanSession) => lifts(s).filter((e) => lookup(e.exerciseId)!.primary.includes('chest')).length;

const LEVELS: PlanLevel[] = ['beginner', 'intermediate', 'advanced'];
const STYLES: VolumeStyle[] = ['lvhe', 'standard', 'high'];
const MINUTES = [30, 45, 60, 75, 90];
const DAYS = [2, 3, 4, 5, 6];

describe('workload budget matrix (levels × 2–6 days × 30–90 min × three volume styles)', () => {
  // 225 plans. Every one must respect the budget it was built with, fit its time (the estimate
  // is what every screen shows, so "fits" means the same thing everywhere) and avoid redundant
  // pressing. The tolerance on time is 5 minutes: the estimate is rounded to 5.
  const cases = LEVELS.flatMap((level) => DAYS.flatMap((days) => MINUTES.flatMap((minutes) => STYLES.map((style) => ({ level, days, minutes, style })))));
  for (const { level, days, minutes, style } of cases) {
    it(`${level} ${days}d ${minutes} min ${style}`, () => {
      const d = gen({ level, daysPerWeek: days, sessionMinutes: minutes, volumeStyle: style });
      const B = workloadBudget({ level, sessionMinutes: minutes, volumeStyle: style, hardDays: week(d).length });
      const label = `${level} ${days}d ${minutes} ${style}`;
      for (const s of hardSessions(d)) {
        // Per-session budgets: working sets and exercises.
        expect(sets(s), `${label} ${s.name} sets`).toBeLessThanOrEqual(B.sessionSets);
        expect(lifts(s).length, `${label} ${s.name} exercises`).toBeLessThanOrEqual(B.sessionExercises);
        // Time: the shared estimate never runs more than 5 minutes past the time chosen.
        expect(sessionSeconds(s, lookup) / 60, `${label} ${s.name} minutes`).toBeLessThanOrEqual(minutes + 5);
        // …and so does the top of the range every screen shows ("70–85 min" for 75 was the bug).
        expect(sessionEstimate(s, lookup).high, `${label} ${s.name} range`).toBeLessThanOrEqual(minutes + 5);
        // Redundancy: at most 2 chest movements a session for beginners, 3 for others.
        expect(chestMoves(s), `${label} ${s.name} chest movements`).toBeLessThanOrEqual(level === 'beginner' ? 2 : 3);
        // Two sets is the least an exercise gets (one set is better left out).
        for (const e of lifts(s)) expect(e.sets, `${label} ${e.exerciseId}`).toBeGreaterThanOrEqual(2);
        if (level === 'beginner')
          for (const e of lifts(s)) {
            const x = lookup(e.exerciseId)!;
            // Beginners never get strict pull-ups, dips and similar body-weight lifts...
            expect(hardForBeginners(x), `${label} ${e.exerciseId}`).toBe(false);
            // ...or 0–1 reps in reserve on heavy free-weight compounds.
            if (heavyUnsupported(x) && e.rir != null) expect(e.rir, `${label} ${e.exerciseId} rir`).toBeGreaterThanOrEqual(2);
          }
      }
      // Weekly budget.
      expect(weekSets(d), `${label} week`).toBeLessThanOrEqual(B.weeklySets);
    });
  }
});

describe('weekly totals', () => {
  it('keep the main muscles in their range when time allows', () => {
    // With 75–90 minutes and 3–5 days there is room for every main muscle's minimum; nothing
    // runs past the top of the usual range (minimum minus one set of rounding slack).
    for (const level of LEVELS)
      for (const days of [3, 4, 5])
        for (const minutes of [75, 90]) {
          const T = volumeTargets('hypertrophy', level);
          const d = gen({ level, daysPerWeek: days, sessionMinutes: minutes });
          const a = areaVolume(weeklyVolume(d, lookup).muscles);
          for (const k of ['chest', 'back', 'quads', 'hamstrings'] as const) {
            // Short of the minimum only when the plan says so: an advanced lifter's range (12–24)
            // on a split that trains legs once a week does not fit one session's budget.
            if (a[k] < T.lo - 1) expect(d.reasons!.join(' '), `${level} ${days}d ${minutes} ${k}`).toMatch(new RegExp(`${k}[^.]*fewer than ${T.lo} sets a week`));
            expect(a[k], `${level} ${days}d ${minutes} ${k}`).toBeLessThanOrEqual(T.hi + 2);
            if (level !== 'advanced') expect(a[k], `${level} ${days}d ${minutes} ${k}`).toBeGreaterThanOrEqual(T.lo - 1);
          }
          // Smaller muscles keep their minimum too (an advanced lifter on three days trains each
          // muscle once a week with every session full, so a set or two short is the trade-off).
          for (const k of ['shoulders', 'biceps', 'triceps', 'glutes'] as const) expect(a[k], `${level} ${days}d ${minutes} ${k}`).toBeGreaterThanOrEqual(T.minor - (level === 'advanced' && days === 3 ? 2 : 1));
        }
  });

  it('give beginners a smaller week than intermediates, and intermediates than advanced lifters', () => {
    for (const days of [3, 4, 5]) {
      const [b, i, a] = LEVELS.map((level) => weekSets(gen({ level, daysPerWeek: days, sessionMinutes: 75 })));
      expect(b, `${days}d`).toBeLessThan(i!);
      expect(i, `${days}d`).toBeLessThanOrEqual(a!);
    }
  });

  it('keeps advanced high volume high', () => {
    // An experienced lifter can still choose a big week: high volume is no universal cap.
    const std = gen({ level: 'advanced', daysPerWeek: 6, sessionMinutes: 75, split: 'ppl' });
    const high = gen({ level: 'advanced', daysPerWeek: 6, sessionMinutes: 75, split: 'ppl', volumeStyle: 'high' });
    expect(weekSets(high)).toBeGreaterThan(weekSets(std) * 1.1);
    expect(weekSets(high)).toBeGreaterThanOrEqual(110);
    const T = volumeTargets('hypertrophy', 'advanced', 'high');
    const a = areaVolume(weeklyVolume(high, lookup).muscles);
    for (const k of ['chest', 'back', 'quads'] as const) expect(a[k], k).toBeGreaterThanOrEqual(T.lo - 1);
  });

  it('low volume is lower than standard and high effort by default', () => {
    for (const days of [3, 4, 5]) {
      const lv = gen({ daysPerWeek: days, volumeStyle: 'lvhe' });
      expect(weekSets(lv), `${days}d`).toBeLessThan(weekSets(gen({ daysPerWeek: days })));
      // Isolation work 0–1 reps in reserve when effort is left on automatic.
      for (const s of hardSessions(lv)) for (const e of lifts(s)) if (lookup(e.exerciseId)!.mechanic === 'isolation' && e.rir != null) expect(e.rir, e.exerciseId).toBeLessThanOrEqual(1);
    }
  });
});

describe('focus areas share the budget', () => {
  const total = (focus: GeneratorInput['focus'], patch: Partial<GeneratorInput> = {}) => weekSets(gen({ ...patch, focus }));

  it('redistribute rather than inflate the week', () => {
    for (const days of [3, 4, 5, 6]) {
      const plain = gen({ daysPerWeek: days });
      const B = workloadBudget({ level: 'intermediate', sessionMinutes: 60, hardDays: week(plain).length });
      for (const focus of [{ glutes: 'emphasis' }, { chest: 'priority', biceps: 'priority' }, { side_delts: 'emphasis', rear_delts: 'priority' }] as GeneratorInput['focus'][]) {
        const d = gen({ daysPerWeek: days, focus });
        // Never past the budget, and never much bigger than the same plan without a focus.
        expect(weekSets(d), `${days}d ${JSON.stringify(focus)}`).toBeLessThanOrEqual(B.weeklySets);
        expect(weekSets(d), `${days}d ${JSON.stringify(focus)}`).toBeLessThanOrEqual(Math.ceil(weekSets(plain) * 1.1));
      }
    }
    // Everything prioritised: the week is no bigger than with nothing prioritised (1.5.0 added 18 sets).
    const all = { chest: 'priority', upper_chest: 'emphasis', side_delts: 'emphasis', lats: 'priority', biceps: 'priority', triceps: 'priority', quads: 'priority', glutes: 'priority', calves: 'priority', abs: 'priority' } as GeneratorInput['focus'];
    expect(total(all)).toBeLessThanOrEqual(Math.ceil(total({}) * 1.1));
  });

  it('give the focus more sets, taken from muscles above their minimum, and say so', () => {
    const plain = gen({ daysPerWeek: 6, split: 'ppl' });
    const d = gen({ daysPerWeek: 6, split: 'ppl', focus: { glutes: 'emphasis' } });
    const v = (x: PlanDraft) => areaVolume(weeklyVolume(x, lookup).muscles);
    expect(v(d).glutes).toBeGreaterThan(v(plain).glutes + 3);
    const T = volumeTargets('hypertrophy', 'intermediate');
    for (const k of ['chest', 'back', 'quads', 'hamstrings'] as const) expect(v(d)[k], k).toBeGreaterThanOrEqual(T.lo - 1);
    expect(d.reasons!.join(' ')).toMatch(/moving them, not by making the week longer/);
  });

  it('count upper chest as part of the chest, not on top of it', () => {
    const chest = gen({ focus: { chest: 'priority' } });
    const both = gen({ focus: { chest: 'priority', upper_chest: 'priority' } });
    const c = (x: PlanDraft) => weeklyVolume(x, lookup).muscles.chest ?? 0;
    expect(c(both)).toBeLessThanOrEqual(c(chest) + 1);
  });

  it('warn that prioritising everything dilutes it, but still allow it', () => {
    const many = gen({ focus: { chest: 'priority', upper_chest: 'priority', lats: 'priority', side_delts: 'priority', biceps: 'priority', triceps: 'priority', quads: 'priority' } });
    // Chest and upper chest count once: six areas.
    expect(many.reasons!.join(' ')).toMatch(/You chose 6 focus areas/);
    expect(gen({ focus: { glutes: 'priority', calves: 'priority' } }).reasons!.join(' ')).not.toMatch(/focus areas\. The extra work is shared/);
  });

  it('describe focus areas with the direct sets the breakdown shows, and name any that gain none', () => {
    const direct = (d: PlanDraft, a: string) => weeklyAreaSets(d, lookup).find((x) => x.area === a)!.direct;
    const plain = gen();
    // One priority on 4 × 60 min: side delts gain direct sets (more lateral raises), and nothing is named as flat.
    const one = gen({ focus: { side_delts: 'priority' } });
    expect(direct(one, 'side_delts')).toBeGreaterThan(direct(plain, 'side_delts'));
    expect(one.reasons!.join(' ')).toMatch(new RegExp(`side delts ${Math.round(direct(one, 'side_delts'))} direct sets a week`));
    expect(one.reasons!.join(' ')).not.toMatch(/no more direct sets than without focus areas/);
    // Five areas, two of them extra emphasis, in four full 60-minute sessions: the arms take the room. Side delts
    // keep the plain plan's direct sets (they gain only through extra pressing), and the plan says so.
    const five = gen({ focus: { front_delts: 'priority', side_delts: 'priority', rear_delts: 'priority', biceps: 'emphasis', triceps: 'emphasis' } });
    const flat = (['front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps'] as const).filter((a) => direct(five, a) <= direct(plain, a));
    const text = five.reasons!.join(' ');
    for (const a of flat) expect(text).toMatch(new RegExp(`${a.replace('_', ' ')}[^.]*no more direct sets than without focus areas`, 'i'));
    expect(direct(five, 'biceps')).toBeGreaterThan(direct(plain, 'biceps'));
    expect(direct(five, 'triceps')).toBeGreaterThan(direct(plain, 'triceps'));
  });

  it('put focus work early in the session', () => {
    // On the days that train it anyway, the focus comes before other small-muscle work.
    const d = gen({ daysPerWeek: 6, split: 'ppl', focus: { side_delts: 'emphasis' } });
    for (const s of hardSessions(d).filter((x) => x.group === 'push')) {
      const i = lifts(s).findIndex((e) => lookup(e.exerciseId)!.primary.includes('side_delts'));
      const t = lifts(s).findIndex((e) => lookup(e.exerciseId)!.primary.includes('triceps'));
      expect(i, s.name).toBeGreaterThanOrEqual(0);
      if (t >= 0) expect(i, s.name).toBeLessThan(t);
    }
  });
});

describe('beginners', () => {
  it('get pulldowns or assisted versions instead of strict pull-ups, and are told why', () => {
    const d = gen({ level: 'beginner', daysPerWeek: 5 });
    const ids = hardSessions(d).flatMap((s) => lifts(s).map((e) => e.exerciseId));
    expect(ids.some((id) => /pulldown/.test(id))).toBe(true);
    expect(ids.filter((id) => /^pull-up|^chin-up|^dip/.test(id) && !/assisted|eccentric|band/.test(id))).toEqual([]);
    expect(d.reasons!.join(' ')).toMatch(/As a beginner you get pulldowns/);
    // At home with dumbbells: a band-assisted or lowering-only pull-up stands in.
    const home = gen({ level: 'beginner', daysPerWeek: 3, sessionMinutes: 45, equipment: 'home_dumbbell' });
    for (const s of hardSessions(home)) for (const e of lifts(s)) expect(hardForBeginners(lookup(e.exerciseId)), e.exerciseId).toBe(false);
  });

  it('keep 2 reps in reserve on heavy free-weight lifts even when 0 is chosen', () => {
    const d = gen({ level: 'beginner', prescription: { compoundRir: 0, isolationRir: 0 } });
    for (const s of hardSessions(d))
      for (const e of lifts(s)) {
        const x = lookup(e.exerciseId)!;
        if (e.rir == null) continue;
        expect(e.rir, e.exerciseId).toBeGreaterThanOrEqual(rirFloor(x, 'beginner'));
        if (!heavyUnsupported(x)) expect(e.rir, e.exerciseId).toBe(0);
      }
    expect(d.reasons!.join(' ')).toMatch(/at least 2 reps short of failure/);
  });
});

describe('training preferences (effort apart from volume)', () => {
  // The user's own example, as one choice among many (it is never a default).
  const custom: Partial<GeneratorInput> = {
    level: 'advanced',
    sessionMinutes: 75,
    workingSets: 2,
    prescription: { compoundReps: [6, 8], isolationReps: [8, 15], compoundRir: 1, isolationRir: 1, lastSetHarder: true, compoundRestSec: 180, isolationRestSec: 120, warmups: 'compounds' },
  };

  it('builds the two-hard-sets example exactly as chosen', () => {
    const d = gen(custom);
    for (const s of hardSessions(d))
      for (const e of lifts(s)) {
        const x = lookup(e.exerciseId)!;
        const timed = e.durationSec != null;
        expect(e.sets, e.exerciseId).toBe(2);
        if (timed) continue;
        const compound = x.mechanic === 'compound';
        if (e.repMin != null && x.metric !== 'reps_only') expect([e.repMin, e.repMax], e.exerciseId).toEqual(compound ? [6, 8] : [8, 15]);
        expect(e.rir, e.exerciseId).toBe(1);
        // The second set one rep closer, except heavy free-weight compounds (already at their limit).
        expect(e.lastSetRir ?? null, e.exerciseId).toBe(heavyUnsupported(x) ? null : 0);
      }
    // Warm-ups before every loaded compound, not just the first lift.
    expect(hardSessions(d).some((s) => lifts(s).filter((e) => (e.warmups ?? 0) > 0).length > 1)).toBe(true);
    expect(d.reasons!.join(' ')).toMatch(/Your training preferences: 2 working sets per exercise, compounds 6–8 reps at 1 rep in reserve/);
  });

  it('is not the default', () => {
    const d = gen({ level: 'advanced', sessionMinutes: 75 });
    const all = hardSessions(d).flatMap(lifts);
    expect(all.some((e) => e.sets > 2)).toBe(true);
    expect(all.every((e) => e.lastSetRir == null)).toBe(true);
  });

  it('keeps volume and effort apart: low volume with moderate effort', () => {
    const d = gen({ volumeStyle: 'lvhe', prescription: { compoundRir: 2, isolationRir: 2 } });
    for (const s of hardSessions(d)) for (const e of lifts(s)) if (e.rir != null) expect(e.rir, e.exerciseId).toBe(2);
    expect(weekSets(d)).toBe(weekSets(gen({ volumeStyle: 'lvhe' })));
  });

  it('clamps 0 RIR on heavy free-weight compounds to 1 and says why', () => {
    const d = gen({ prescription: { compoundRir: 0 } });
    const all = hardSessions(d).flatMap(lifts);
    for (const e of all) if (heavyUnsupported(lookup(e.exerciseId))) expect(e.rir, e.exerciseId).toBe(1);
    expect(all.some((e) => !heavyUnsupported(lookup(e.exerciseId)) && lookup(e.exerciseId)!.mechanic === 'compound' && e.rir === 0)).toBe(true);
    expect(d.reasons!.join(' ')).toMatch(/stays? at least 1 rep short of failure/);
  });

  it('shows and saves the harder last set per set; a hand-set effort replaces it', () => {
    const d = gen(custom);
    const s = hardSessions(d).find((x) => lifts(x).some((e) => e.lastSetRir != null))!;
    const i = s.exercises.findIndex((e) => e.lastSetRir != null);
    const e = s.exercises[i]!;
    expect(exerciseLine(e, lookup)).toContain('1 RIR, last set 0');
    const sets = toTemplateExercises({ exercises: [e] }, lookup)[0]!.sets.filter((x) => x.setType === 'normal');
    expect(sets.map((x) => x.targetRir)).toEqual([1, 0]);
    const edited = setRir(d, s.key, i, 2).sessions.find((x) => x.key === s.key)!.exercises[i]!;
    expect(edited.rir).toBe(2);
    expect(edited.lastSetRir).toBeNull();
  });
});

describe('duration estimate', () => {
  const ex = (patch: Partial<StatsExercise> = {}, n = 3): StatsExercise => ({ primary: ['chest'], secondary: [], restSec: 120, supersetGroup: null, sets: Array.from({ length: n }, () => ({ setType: 'normal' as const })), repMin: 8, repMax: 12, ...patch });

  it('counts reps, sides, timed sets, warm-ups, set-up and rest', () => {
    const plain = estimateSeconds([ex()], 120);
    // 60 s set-up + 3 × (15 s + 10 reps × 3.5 s) + 3 × 120 s rest.
    expect(plain).toBe(60 + 3 * (15 + 35) + 360);
    // More reps take longer.
    expect(estimateSeconds([ex({ repMin: 15, repMax: 20 })], 120)).toBeGreaterThan(plain);
    // One arm or leg at a time: each set twice, plus switching sides.
    expect(estimateSeconds([ex({ unilateral: true })], 120)).toBe(60 + 3 * (2 * 50 + 10) + 360);
    // A timed set lasts its planned length.
    expect(estimateSeconds([ex({ sets: [{ setType: 'normal', targetDurationSec: 45 }] })], 60)).toBe(60 + 45 + 120);
    // Warm-up sets: 30 s and a minute of rest and loading each.
    expect(estimateSeconds([ex({ sets: [{ setType: 'warmup' }, { setType: 'normal' }] })], 120) - estimateSeconds([ex({}, 1)], 120)).toBe(90);
    // Set-up by equipment: a barbell takes longer to load than a dumbbell.
    expect(estimateSeconds([ex({ equipment: 'barbell' })], 120)).toBeGreaterThan(estimateSeconds([ex({ equipment: 'dumbbell' })], 120));
  });

  it('rests once per superset round', () => {
    const a = ex({ supersetGroup: 1 });
    const b = ex({ supersetGroup: 1 });
    expect(estimateSeconds([a, b], 120)).toBe(estimateSeconds([ex(), ex()], 120) - 3 * 120);
  });

  it('gives a range around the point estimate', () => {
    const d = estimateDuration([ex(), ex(), ex(), ex(), ex()], 150);
    expect(d.low).toBeLessThanOrEqual(d.minutes);
    expect(d.high).toBeGreaterThanOrEqual(d.minutes);
    expect(d.high).toBeGreaterThan(d.low);
    expect(estimateLabel(d)).toBe(`${d.low}–${d.high} min`);
    expect(estimateSpoken(d)).toBe(`${d.low} to ${d.high} minutes`);
    expect(durationFromSeconds(0)).toEqual({ seconds: 0, minutes: 0, low: 0, high: 0 });
    expect(estimateLabel({ minutes: 0 })).toBe('—');
    // Template stats carry the same numbers.
    const st = templateStats([ex(), ex(), ex(), ex(), ex()], 150);
    expect([st.minutesLow, st.minutes, st.minutesHigh]).toEqual([d.low, d.minutes, d.high]);
  });

  it('is the one the generator plans with and every plan screen shows', () => {
    const d = gen({ sessionMinutes: 60 });
    const m = sessionMinutes(d, lookup);
    for (const s of hardSessions(d)) {
      const e = sessionEstimate(s, lookup);
      expect(e.seconds).toBe(sessionSeconds(s, lookup));
      expect(e.minutes).toBeLessThanOrEqual(60);
      expect(m.low).toBeLessThanOrEqual(e.low);
      expect(m.high).toBeGreaterThanOrEqual(e.high);
    }
    expect(d.reasons!.join(' ')).toMatch(/Sessions take about \d+–\d+ minutes with warm-ups and rests/);
  });
});

describe('weekly sets for every focus area', () => {
  it('lists every area, direct apart from estimated secondary sets', () => {
    const d = gen();
    const list = weeklyAreaSets(d, lookup);
    expect(list).toHaveLength(18);
    const by = new Map(list.map((a) => [a.area, a]));
    const v = weeklyVolume(d, lookup).muscles;
    // Chest: direct plus half of the sets where it helps equals the weekly volume count.
    expect(by.get('chest')!.direct + by.get('chest')!.secondary).toBeCloseTo(v.chest ?? 0, 0);
    // Triceps get estimated work from pressing.
    expect(by.get('triceps')!.secondary).toBeGreaterThan(0);
    // Upper chest: incline pressing only, no estimate, and never more than the chest.
    expect(by.get('upper_chest')!.secondary).toBe(0);
    expect(by.get('upper_chest')!.direct).toBeLessThanOrEqual(by.get('chest')!.direct);
  });
});
