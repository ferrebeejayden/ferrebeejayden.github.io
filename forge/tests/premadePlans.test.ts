import { describe, expect, it } from 'vitest';

import {
  allowedIn,
  areaVolume,
  contextForPlan,
  cyclesFor,
  dayIndexForWeekday,
  HYPERTROPHY_RANGES,
  resolvePlan,
  resolveSession,
  resolveStandalone,
  sessionStats,
  SLOT_FALLBACKS,
  weeklyVolume,
  type VolumeArea,
} from '@/core/training/planResolve';
import type { ExerciseInfo, PremadeSession } from '@/core/training/planTypes';
import { getSlot } from '@/core/training/slots';
import { exerciseLibrary } from '@/data/exercises';
import { CUSTOM_PLAN, FEATURED_SESSIONS, filtersForCategory, matchesFilters, PREMADE_PLAN_MAP, PREMADE_PLANS, PREMADE_SESSION_MAP, PREMADE_SESSIONS } from '@/data/premade';

const defs = exerciseLibrary();
const byId = new Map(defs.map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const idsOf = (s: PremadeSession) => s.exercises.flatMap((e) => [e.exerciseId, ...(e.alts ?? [])]).filter((x): x is string => !!x);

describe('premade workouts', () => {
  it('use real, canonical library exercises in real movement slots', () => {
    const problems: string[] = [];
    for (const s of PREMADE_SESSIONS) {
      for (const id of idsOf(s)) {
        const d = byId.get(id);
        if (!d) problems.push(`${s.id}: unknown exercise ${id}`);
        else if ((d as { canonicalId?: string }).canonicalId) problems.push(`${s.id}: ${id} is a hidden duplicate`);
      }
      for (const e of s.exercises) if (!getSlot(e.slot)) problems.push(`${s.id}: unknown slot ${e.slot}`);
    }
    expect(problems).toEqual([]);
  });

  it('never repeat an exercise within a workout', () => {
    for (const s of PREMADE_SESSIONS) {
      const preferred = s.exercises.map((e) => e.exerciseId).filter(Boolean);
      expect(new Set(preferred).size, s.id).toBe(preferred.length);
      // Resolved for every equipment setting the library uses, still no repeats.
      for (const eq of ['gym', 'machines', 'home_dumbbell', 'minimal', 'bodyweight'] as const) {
        const r = resolveSession(s, contextForPlan(eq), lookup);
        const ids = r.exercises.map((e) => e.exerciseId);
        expect(new Set(ids).size, `${s.id} (${eq})`).toBe(ids.length);
      }
    }
  });

  it('have unique IDs and realistic prescriptions', () => {
    expect(new Set(PREMADE_SESSIONS.map((s) => s.id)).size).toBe(PREMADE_SESSIONS.length);
    for (const s of PREMADE_SESSIONS) {
      expect(s.exercises.length, s.id).toBeGreaterThanOrEqual(3);
      expect(s.exercises.length, s.id).toBeLessThanOrEqual(9);
      for (const e of s.exercises) {
        expect(e.sets, `${s.id} ${e.slot}`).toBeGreaterThanOrEqual(1);
        expect(e.sets, `${s.id} ${e.slot}`).toBeLessThanOrEqual(6);
        // Stretches and mobility drills only need a breather; lifting rests at least 30 s.
        expect(e.restSec, `${s.id} ${e.slot}`).toBeGreaterThanOrEqual(e.slot === 'stretch' || e.slot === 'mobility' ? 15 : 30);
        expect(e.restSec, `${s.id} ${e.slot}`).toBeLessThanOrEqual(300);
        if (e.repMin != null && e.repMax != null) expect(e.repMin, `${s.id} ${e.slot}`).toBeLessThanOrEqual(e.repMax);
        if (e.rir != null) expect(e.rir).toBeGreaterThanOrEqual(0);
      }
      const r = resolveStandalone(s, contextForPlan(s.equipment), lookup);
      const minutes = sessionStats(r, lookup).minutes;
      // Short sessions (≤ 35 min) and the rest (30–90 min) are checked in premadeAudit.test.ts.
      expect(minutes, s.id).toBeGreaterThanOrEqual(15);
      expect(minutes, s.id).toBeLessThanOrEqual(90);
    }
  });

  it('use only the equipment their setting allows', () => {
    for (const s of PREMADE_SESSIONS) {
      const ctx = contextForPlan(s.equipment);
      const r = resolveSession(s, ctx, lookup);
      expect(r.exercises.length, s.id).toBe(s.exercises.length);
      for (const e of r.exercises) expect(allowedIn(e.exerciseId, ctx, lookup), `${s.id}: ${e.exerciseId}`).toBe(true);
    }
  });

  it('offer the featured library workouts', () => {
    const names = FEATURED_SESSIONS.map((s) => s.title ?? s.name);
    for (const n of ['Push', 'Pull', 'Leg day', 'Upper body', 'Lower body', 'Full body', 'Chest & triceps', 'Back & biceps', 'Shoulders & arms', 'Quad-focused legs', 'Hamstring-focused legs', 'Core', 'Cardio & conditioning'])
      expect(names, n).toContain(n);
  });

  it('home and bodyweight fallbacks are real exercises', () => {
    for (const [slot, ids] of Object.entries(SLOT_FALLBACKS)) {
      expect(getSlot(slot), slot).not.toBeNull();
      for (const id of ids) expect(byId.has(id), `${slot}: ${id}`).toBe(true);
    }
  });
});

describe('premade training plans', () => {
  it('cover the library with a Custom entry for the builder', () => {
    expect(PREMADE_PLANS).toHaveLength(25);
    expect(new Set(PREMADE_PLANS.map((p) => p.id)).size).toBe(25);
    // 1.4 ids stay forever (saved copies point back at them).
    for (const id of ['ppl-3', 'ppl-6', 'upper-lower-4', 'full-body-2', 'full-body-3', 'arnold', 'bro', 'ul-ppl', 'beginner-hypertrophy', 'intermediate-hypertrophy', 'advanced-hypertrophy', 'strength', 'powerlifting', 'home-dumbbell', 'machine-only', 'minimal', 'bodyweight'])
      expect(PREMADE_PLAN_MAP.has(id), id).toBe(true);
    // Every day count from 1 to 7 has a plan.
    for (let n = 1; n <= 7; n++) expect(PREMADE_PLANS.some((p) => p.daysPerWeek === n), `${n} days`).toBe(true);
    expect(PREMADE_PLAN_MAP.has(CUSTOM_PLAN.id)).toBe(false);
  });

  it('schedule existing workouts and match their days per week', () => {
    for (const p of PREMADE_PLANS) {
      for (const id of p.schedule) if (id) expect(PREMADE_SESSION_MAP.has(id), `${p.id}: ${id}`).toBe(true);
      const n = p.schedule.filter(Boolean).length;
      if (p.scheduleMode === 'calendar') {
        expect(p.schedule, p.id).toHaveLength(7);
        expect(n, p.id).toBe(p.daysPerWeek);
      } else {
        expect(p.schedule.length, p.id).toBeGreaterThan(p.daysPerWeek);
        // A rotation averages its sessions over 7 days ("every other day" is 3.5 a week).
        expect(Math.abs((n * 7) / p.schedule.length - p.daysPerWeek), p.id).toBeLessThanOrEqual(0.5);
      }
      expect(p.lengthWeeks, p.id).toBeGreaterThanOrEqual(4);
      expect(p.lengthWeeks, p.id).toBeLessThanOrEqual(12);
      expect(p.highlights.length, p.id).toBeGreaterThanOrEqual(2);
      // Every workout keeps all its exercises with the plan's equipment (shared gym workouts become machine-only, etc.).
      const ctx = contextForPlan(p.equipment);
      for (const id of new Set(p.schedule)) {
        if (!id) continue;
        const s = PREMADE_SESSION_MAP.get(id)!;
        const r = resolveSession(s, ctx, lookup);
        expect(r.exercises.length, `${p.id}: ${id}`).toBe(s.exercises.length);
        for (const e of r.exercises) expect(allowedIn(e.exerciseId, ctx, lookup), `${p.id}: ${id} ${e.exerciseId}`).toBe(true);
      }
    }
  });

  it('have realistic weekly volume for their goal and level', () => {
    const major: VolumeArea[] = ['chest', 'back', 'quads', 'hamstrings'];
    const minor: VolumeArea[] = ['shoulders', 'biceps', 'triceps'];
    const problems: string[] = [];
    for (const p of PREMADE_PLANS) {
      // Recovery days (walks, stretching) are not training volume.
      const hard = { ...p, schedule: p.schedule.map((id) => (id && PREMADE_SESSION_MAP.get(id)?.category === 'recovery' ? null : id)) };
      const d = resolvePlan(hard, PREMADE_SESSION_MAP, {}, lookup);
      const a = areaVolume(weeklyVolume(d, lookup).muscles);
      const check = (area: VolumeArea, lo: number, hi: number) => {
        if (a[area] < lo || a[area] > hi) problems.push(`${p.id} ${area} ${a[area]} not in ${lo}–${hi}`);
      };
      if (p.goal === 'hypertrophy') {
        const [lo, hi] = HYPERTROPHY_RANGES[p.level];
        for (const m of major) check(m, lo, hi);
        for (const m of minor) check(m, Math.max(0, lo - 4), hi + 2);
        check('glutes', lo, Infinity);
      } else if (p.goal === 'general') {
        for (const m of major) check(m, 4, 18);
        for (const m of minor) check(m, 2, 18);
      } else {
        for (const m of major) check(m, 4, 22);
        for (const m of minor) check(m, 0, 22);
      }
    }
    expect(problems).toEqual([]);
  });

  it('resolve into drafts that keep the plan facts', () => {
    for (const p of PREMADE_PLANS) {
      const d = resolvePlan(p, PREMADE_SESSION_MAP, {}, lookup);
      expect(d.sourceId).toBe(p.id);
      expect(d.scheduleMode).toBe(p.scheduleMode);
      expect(d.cycle).toHaveLength(p.schedule.length);
      expect(d.deload ? 'deload' : 'none', p.id).toBe(p.deload ? 'deload' : 'none');
      for (const k of d.cycle) if (k) expect(d.sessions.some((s) => s.key === k)).toBe(true);
    }
  });

  it('honour plan-wide adjustments (advanced volume)', () => {
    const p = PREMADE_PLAN_MAP.get('advanced-hypertrophy')!;
    expect(p.adjust).toBeTruthy();
    const plain = resolvePlan({ ...p, adjust: undefined }, PREMADE_SESSION_MAP, {}, lookup);
    const adjusted = resolvePlan(p, PREMADE_SESSION_MAP, {}, lookup);
    const sets = (d: typeof plain) => d.sessions.reduce((n, s) => n + s.exercises.reduce((m, e) => m + e.sets, 0), 0);
    expect(sets(adjusted)).toBeGreaterThan(sets(plain));
  });

  it('filter by category links, days, level, equipment and goal', () => {
    const ids = (cat: string) => PREMADE_PLANS.filter((p) => matchesFilters(p, filtersForCategory(cat))).map((p) => p.id);
    expect(ids('ppl')).toEqual(expect.arrayContaining(['ppl-3', 'ppl-6', 'ul-ppl']));
    expect(ids('upper_lower')).toEqual(expect.arrayContaining(['upper-lower-4', 'ul-ppl']));
    expect(ids('full_body')).toEqual(expect.arrayContaining(['full-body-2', 'full-body-3']));
    expect(ids('home_dumbbell')).toEqual(['home-dumbbell', 'dumbbell-only']);
    expect(ids('ulf')).toEqual(['ulf-3']);
    expect(ids('ppl')).toEqual(expect.arrayContaining(['ppl-upper-4', 'ppl-7']));
    expect(ids('arnold')).toEqual(['arnold', 'pairs-ul-5']);
    expect(ids('strength')).toEqual(expect.arrayContaining(['strength', 'powerlifting']));
    expect(ids('nonsense')).toHaveLength(PREMADE_PLANS.length);
    expect(PREMADE_PLANS.filter((p) => matchesFilters(p, { days: 4, level: 'beginner' })).every((p) => p.daysPerWeek === 4 && p.level === 'beginner')).toBe(true);
  });

  it('map weekdays and rotation lengths onto program cycles', () => {
    // Monday-first data on a Sunday-first week: Monday is day 1, Sunday day 0.
    expect(dayIndexForWeekday(0, 6)).toBe(1);
    expect(dayIndexForWeekday(6, 6)).toBe(0);
    expect(dayIndexForWeekday(3, 0)).toBe(3);
    expect(cyclesFor(8, 7, 'calendar')).toBe(8);
    expect(cyclesFor(7, 8, 'rotation')).toBe(6);
    expect(cyclesFor(1, 28, 'rotation')).toBe(1);
  });
});
