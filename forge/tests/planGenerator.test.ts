import { describe, expect, it } from 'vitest';

import { appendDay, moveExercise, removeDay, renameSession, setDay, setScheduleMode, setSets, swapDays, swapExercise, usedSessions } from '@/core/training/planEdit';
import {
  chooseSplit,
  DAYS_RANGE,
  generatePlan,
  isRecoverySession,
  MAX_HARD_DAYS,
  pickWeekdays,
  rotationCycle,
  SESSION_SET_CAP,
  sessionsFor,
  splitOptions,
  volumeTargets,
  type GeneratorInput,
} from '@/core/training/planGenerator';
import { allowedIn, areaVolume, contextForPlan, isLightWork, sessionStats, slotCandidates, weeklyVolume } from '@/core/training/planResolve';
import { FOCUS_AREA_INFO, type ExerciseInfo, type PlanDraft, type PlanSession } from '@/core/training/planTypes';
import type { EquipmentType, FocusArea } from '@/core/types';
import { exerciseLibrary } from '@/data/exercises';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const base: GeneratorInput = { daysPerWeek: 4, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar' };
const gen = (patch: Partial<GeneratorInput> = {}) => generatePlan({ ...base, ...patch }, lookup);
const hard = (d: PlanDraft) => d.sessions.filter((s) => !isRecoverySession(s));
/** Hard sessions in the calendar week. */
const hardDays = (d: PlanDraft) => d.cycle.filter((k) => k && !isRecoverySession(d.sessions.find((s) => s.key === k)!)).length;
const lifts = (s: PlanSession) => s.exercises.filter((e) => !isLightWork(e, lookup));
const workingSets = (s: PlanSession) => lifts(s).reduce((n, e) => n + e.sets, 0);
const trains = (e: { exerciseId: string }, a: FocusArea) => {
  const x = lookup(e.exerciseId)!;
  const info = FOCUS_AREA_INFO[a];
  return x.primary.some((m) => info.muscles.includes(m)) && (!info.patterns || info.patterns.includes(x.pattern));
};
/** Weekly direct sets for an area (primary muscle; upper chest counts incline pressing only). */
const areaSets = (d: PlanDraft, a: FocusArea) =>
  d.cycle.reduce((n, k) => n + (k ? lifts(d.sessions.find((s) => s.key === k)!).reduce((m, e) => m + (trains(e, a) ? e.sets : 0), 0) : 0), 0);
/** Sessions a week with direct work for an area. */
const areaDays = (d: PlanDraft, a: FocusArea) => d.cycle.filter((k) => k && lifts(d.sessions.find((s) => s.key === k)!).some((e) => trains(e, a))).length;

describe('plan generator', () => {
  it('is deterministic', () => {
    for (const patch of [{}, { daysPerWeek: 6, scheduleMode: 'rotation' as const }, { equipment: 'home_dumbbell' as const, priorities: ['arms' as const] }]) {
      expect(JSON.stringify(gen(patch))).toBe(JSON.stringify(gen(patch)));
    }
  });

  it('plans the requested days on fixed weekdays and in rotations', () => {
    for (let days = DAYS_RANGE.min; days <= DAYS_RANGE.max; days++) {
      const cal = gen({ daysPerWeek: days });
      expect(cal.cycle, `${days} days`).toHaveLength(7);
      expect(cal.cycle.filter(Boolean), `${days} days`).toHaveLength(days);
      expect(cal.daysPerWeek).toBe(days);

      const rot = gen({ daysPerWeek: days, scheduleMode: 'rotation' });
      expect(rot.scheduleMode).toBe('rotation');
      const n = rot.cycle.filter(Boolean).length;
      expect(Math.abs((n * 7) / rot.cycle.length - days), `${days} days rotation`).toBeLessThanOrEqual(0.75);
      // A rotation never ends on two rest days in a row then starts with rest.
      expect(rot.cycle[0]).not.toBeNull();
      // Never more than six hard sessions a week.
      expect(hardDays(cal), `${days} days`).toBeLessThanOrEqual(MAX_HARD_DAYS);
    }
  });

  it('uses the chosen weekdays and keeps rest days free', () => {
    const d = gen({ daysPerWeek: 3, weekdays: [1, 3, 5] });
    expect(d.cycle.map((k, i) => (k ? i : -1)).filter((i) => i >= 0)).toEqual([1, 3, 5]);
    // The wrong number of weekdays falls back to a good spread that avoids rest days.
    const r = gen({ daysPerWeek: 3, weekdays: [0], restDays: [0, 6] });
    const trained = r.cycle.map((k, i) => (k ? i : -1)).filter((i) => i >= 0);
    expect(trained).toHaveLength(3);
    expect(trained).not.toContain(0);
    expect(trained).not.toContain(6);
  });

  it('fits every session into the time available', () => {
    for (const minutes of [30, 45, 60, 75, 90])
      for (let days = 1; days <= 7; days++)
        for (const goal of ['hypertrophy', 'strength', 'general'] as const) {
          const d = gen({ daysPerWeek: days, sessionMinutes: minutes, goal });
          for (const s of d.sessions) {
            const m = sessionStats(s, lookup).minutes;
            // Estimates round to 5 minutes.
            expect(m, `${s.name} (${days}d, ${minutes} min, ${goal})`).toBeLessThanOrEqual(minutes + 5);
            expect(s.exercises.length).toBeGreaterThanOrEqual(2);
          }
        }
    // Longer sessions get more work.
    const total = (d: PlanDraft) => d.sessions.reduce((n, s) => n + s.exercises.reduce((m, e) => m + e.sets, 0), 0);
    expect(total(gen({ sessionMinutes: 90 }))).toBeGreaterThan(total(gen({ sessionMinutes: 30 })));
  });

  it('never repeats an exercise in a session and only uses real exercises', () => {
    for (const equipment of ['gym', 'machines', 'home_dumbbell', 'minimal', 'bodyweight'] as const)
      for (let days = 1; days <= 7; days++) {
        const d = gen({ daysPerWeek: days, equipment, priorities: ['chest', 'arms'] });
        for (const s of d.sessions) {
          const ids = s.exercises.map((e) => e.exerciseId);
          expect(new Set(ids).size, `${equipment} ${s.name}`).toBe(ids.length);
          for (const id of ids) expect(byId.has(id), id).toBe(true);
        }
      }
  });

  it('respects equipment', () => {
    const allowed: Record<string, ReadonlySet<EquipmentType>> = {
      bodyweight: new Set(['bodyweight', 'suspension', 'band']),
      home_dumbbell: new Set(['dumbbell', 'bodyweight', 'band', 'kettlebell']),
    };
    for (const equipment of ['bodyweight', 'home_dumbbell'] as const)
      for (const days of [2, 3, 4, 6]) {
        const d = gen({ daysPerWeek: days, equipment });
        for (const s of d.sessions) for (const e of s.exercises) expect(allowed[equipment]!.has(lookup(e.exerciseId)!.equipment), `${equipment}: ${e.exerciseId}`).toBe(true);
      }
    const machines = gen({ equipment: 'machines' });
    const ctx = contextForPlan('machines');
    for (const s of machines.sessions) for (const e of s.exercises) expect(allowedIn(e.exerciseId, ctx, lookup), e.exerciseId).toBe(true);
    // The user's own kit narrows a gym plan further.
    const kit = new Set<EquipmentType>(['dumbbell', 'bodyweight', 'cable']);
    const own = gen({ available: kit });
    for (const s of own.sessions) for (const e of s.exercises) expect(kit.has(lookup(e.exerciseId)!.equipment), e.exerciseId).toBe(true);
  });

  it('prefers the chosen gym style', () => {
    const share = (d: PlanDraft, types: string[]) => {
      const all = d.sessions.flatMap((s) => s.exercises.map((e) => lookup(e.exerciseId)!.equipment));
      return all.filter((t) => types.includes(t)).length / all.length;
    };
    const machineTypes = ['machine_selectorized', 'machine_plate', 'hammer_strength', 'mts', 'cable', 'smith_machine', 'assisted_machine'];
    const freeTypes = ['barbell', 'dumbbell', 'ez_bar', 'trap_bar', 'kettlebell', 'landmine', 'bodyweight'];
    expect(share(gen({ style: 'machines' }), machineTypes)).toBeGreaterThan(share(gen({ style: 'free_weights' }), machineTypes));
    expect(share(gen({ style: 'free_weights' }), freeTypes)).toBeGreaterThan(share(gen({ style: 'machines' }), freeTypes));
  });

  it('gives priority muscles more weekly sets', () => {
    for (const days of [3, 4, 6]) {
      const plain = areaVolume(weeklyVolume(gen({ daysPerWeek: days }), lookup).muscles);
      const arms = areaVolume(weeklyVolume(gen({ daysPerWeek: days, priorities: ['arms'] }), lookup).muscles);
      expect(arms.biceps + arms.triceps, `${days} days`).toBeGreaterThan(plain.biceps + plain.triceps);
      const glutes = areaVolume(weeklyVolume(gen({ daysPerWeek: days, priorities: ['glutes'] }), lookup).muscles);
      expect(glutes.glutes, `${days} days`).toBeGreaterThanOrEqual(plain.glutes);
    }
    const sideDelts = (d: PlanDraft) => weeklyVolume(d, lookup).muscles.side_delts ?? 0;
    expect(sideDelts(gen({ priorities: ['shoulders'] }))).toBeGreaterThan(sideDelts(gen()));
  });

  it('keeps muscle-building volume in range when time allows', () => {
    for (const days of [4, 5, 6])
      for (const level of ['beginner', 'intermediate', 'advanced'] as const) {
        const a = areaVolume(weeklyVolume(gen({ daysPerWeek: days, level, sessionMinutes: 90 }), lookup).muscles);
        const [lo, hi] = { beginner: [6, 14], intermediate: [10, 20], advanced: [12, 24] }[level];
        for (const k of ['chest', 'back', 'quads', 'hamstrings'] as const) {
          expect(a[k], `${days}d ${level} ${k}`).toBeGreaterThanOrEqual(lo! - 1);
          expect(a[k], `${days}d ${level} ${k}`).toBeLessThanOrEqual(hi!);
        }
      }
  });

  it('honours working sets and rep range preferences', () => {
    const d = gen({ workingSets: 4, repRange: [10, 15] });
    const all = d.sessions.flatMap((s) => s.exercises);
    expect(all.filter((e) => e.sets === 4).length / all.length).toBeGreaterThan(0.4);
    expect(all.some((e) => e.repMin === 10 && e.repMax === 15)).toBe(true);
    const strength = gen({ goal: 'strength' });
    const main = strength.sessions.map((s) => s.exercises[0]!);
    for (const e of main) expect(e.repMax ?? 99).toBeLessThanOrEqual(6);
  });

  it('chooses sensible splits and explains them', () => {
    expect(chooseSplit({ ...base, daysPerWeek: 2 }).split).toBe('full_body');
    expect(chooseSplit({ ...base, daysPerWeek: 3, level: 'beginner' }).split).toBe('full_body');
    expect(chooseSplit({ ...base, daysPerWeek: 1 }).split).toBe('full_body');
    // Revised in 1.6: three long sessions used to suggest push/pull/legs. With the shared
    // contribution model squats no longer count as hamstring work, and one leg day a week can't
    // hold an intermediate's minimum for both quads and hamstrings in one session's budget, so
    // upper/lower/full body (legs twice a week) is suggested; push/pull/legs can still be picked.
    expect(chooseSplit({ ...base, daysPerWeek: 3, sessionMinutes: 75 }).split).toBe('ulf');
    // 1.6 (TR-2): one upper-body focus area keeps upper/lower.
    expect(chooseSplit({ ...base, daysPerWeek: 4, focus: { side_delts: 'priority' } }).split).toBe('upper_lower');
    // Revised in 1.6: an advanced lifter with long sessions used to get the body-part split (legs
    // once a week); for the same reason as above upper/lower is suggested instead.
    expect(chooseSplit({ ...base, daysPerWeek: 4, level: 'advanced', sessionMinutes: 90 }).split).toBe('upper_lower');
    expect(chooseSplit({ ...base, daysPerWeek: 3 }).split).toBe('ulf');
    expect(chooseSplit({ ...base, daysPerWeek: 4 }).split).toBe('upper_lower');
    expect(chooseSplit({ ...base, daysPerWeek: 4, focus: { side_delts: 'emphasis', chest: 'priority' } }).split).toBe('ppl_upper');
    expect(chooseSplit({ ...base, daysPerWeek: 5 }).split).toBe('ul_ppl');
    expect(chooseSplit({ ...base, daysPerWeek: 5, focus: { glutes: 'emphasis' } }).split).toBe('priority');
    expect(chooseSplit({ ...base, daysPerWeek: 5, lagging: ['biceps'] }).split).toBe('priority');
    expect(chooseSplit({ ...base, daysPerWeek: 5, scheduleMode: 'rotation' }).split).toBe('ppl');
    expect(chooseSplit({ ...base, daysPerWeek: 6 }).split).toBe('ppl');
    expect(chooseSplit({ ...base, daysPerWeek: 6, level: 'beginner' }).split).toBe('upper_lower');
    expect(chooseSplit({ ...base, daysPerWeek: 7 }).split).toBe('ul_ppl');
    expect(chooseSplit({ ...base, daysPerWeek: 7, level: 'beginner' }).split).toBe('full_body');
    expect(chooseSplit({ ...base, daysPerWeek: 7 }).reason).toMatch(/no time to recover/);
    // A chosen split is used when it fits the days, ignored otherwise.
    expect(chooseSplit({ ...base, daysPerWeek: 4, split: 'full_body' }).split).toBe('full_body');
    expect(chooseSplit({ ...base, daysPerWeek: 4, split: 'ul_ppl' }).split).toBe('upper_lower');
    for (let days = 1; days <= 7; days++) {
      expect(splitOptions(days).length, `${days}`).toBeGreaterThan(0);
      for (const s of splitOptions(days)) expect(sessionsFor(s, days)).not.toBeNull();
    }
    const d = gen();
    expect(d.reasons?.length).toBeGreaterThanOrEqual(3);
    expect(d.sourceId).toBe('custom');
  });

  it('spaces rotations and weekdays well', () => {
    // Push/pull/legs A and B at five a week: 6 sessions and 2 rest days over 8 days.
    const ppl = rotationCycle(6, 5);
    expect(ppl).toHaveLength(8);
    expect(ppl.filter((x) => x == null)).toHaveLength(2);
    expect(ppl.filter((x) => x != null)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(rotationCycle(3, 3)).toEqual([0, null, 1, null, 2, null, null]);
    expect(rotationCycle(4, 7)).toEqual([0, 1, 2, 3]);
    expect(pickWeekdays(3)).toEqual([0, 2, 4]);
    expect(pickWeekdays(2, { preferred: [1, 4] })).toEqual([1, 4]);
    expect(pickWeekdays(3, { restDays: [0, 2] })).not.toContain(0);
  });

  it('switching between rotation and weekdays keeps every workout', () => {
    const cal = gen({ daysPerWeek: 5, scheduleMode: 'rotation', level: 'advanced' });
    const back = setScheduleMode(cal, 'calendar');
    expect(back.cycle).toHaveLength(7);
    expect(back.scheduleMode).toBe('calendar');
    const rot = setScheduleMode(gen(), 'rotation');
    expect(rot.cycle).toEqual(gen().cycle);
    expect(rot.scheduleMode).toBe('rotation');
  });
});

describe('every split, one to seven days', () => {
  const inputs: Partial<GeneratorInput>[] = [{}, { level: 'beginner', goal: 'strength', sessionMinutes: 45 }, { equipment: 'home_dumbbell', sessionMinutes: 75 }];

  it('builds a valid plan for each split option', () => {
    for (let days = 1; days <= 7; days++)
      for (const scheduleMode of ['calendar', 'rotation'] as const)
        for (const split of splitOptions(days, scheduleMode))
          for (const patch of inputs) {
            const minutes = patch.sessionMinutes ?? base.sessionMinutes;
            const d = gen({ ...patch, daysPerWeek: days, scheduleMode, split });
            const label = `${days}d ${scheduleMode} ${split} ${JSON.stringify(patch)}`;
            expect(d.split, label).toBe(split);
            expect(d.sessions.length, label).toBeGreaterThan(0);
            if (scheduleMode === 'calendar') {
              expect(d.cycle, label).toHaveLength(7);
              expect(d.cycle.filter(Boolean), label).toHaveLength(days);
            }
            // Every session is on the schedule and every scheduled key is a session.
            const keys = new Set(d.sessions.map((s) => s.key));
            for (const k of d.cycle) if (k) expect(keys.has(k), `${label} ${k}`).toBe(true);
            for (const s of d.sessions) expect(d.cycle, `${label} ${s.key}`).toContain(s.key);
            expect(hardDays(d), label).toBeLessThanOrEqual(MAX_HARD_DAYS);
            for (const s of d.sessions) {
              const l = `${label} ${s.name}`;
              expect(s.exercises.length, l).toBeGreaterThanOrEqual(2);
              const ids = s.exercises.map((e) => e.exerciseId);
              expect(new Set(ids).size, l).toBe(ids.length);
              for (const id of ids) expect(byId.has(id), `${l} ${id}`).toBe(true);
              expect(sessionStats(s, lookup).minutes, l).toBeLessThanOrEqual(minutes + 5);
              if (!isRecoverySession(s)) expect(workingSets(s), l).toBeLessThanOrEqual(SESSION_SET_CAP);
            }
          }
  });

  it('builds the sessions each split promises', () => {
    const groups = (d: PlanDraft) => d.cycle.filter(Boolean).map((k) => d.sessions.find((s) => s.key === k)!.group);
    expect(groups(gen({ daysPerWeek: 1 }))).toEqual(['full-body']);
    expect(gen({ daysPerWeek: 2 }).sessions.map((s) => s.name)).toEqual(['Full Body A', 'Full Body B']);
    expect(groups(gen({ daysPerWeek: 2, split: 'upper_lower' }))).toEqual(['upper', 'lower']);
    expect(gen({ daysPerWeek: 3, split: 'full_body' }).sessions.map((s) => s.name)).toEqual(['Full Body A', 'Full Body B', 'Full Body C']);
    expect(groups(gen({ daysPerWeek: 3, split: 'ulf' }))).toEqual(['upper', 'lower', 'full-body']);
    expect(groups(gen({ daysPerWeek: 4, split: 'ppl_upper' }))).toEqual(['push', 'pull', 'legs', 'upper']);
    expect(groups(gen({ daysPerWeek: 4, split: 'bro' }))).toEqual(['chest_back', 'shoulders_arms', 'legs', 'upper']);
    expect(groups(gen({ daysPerWeek: 5, split: 'ul_ppl' }))).toEqual(['upper', 'lower', 'push', 'pull', 'legs']);
    expect(groups(gen({ daysPerWeek: 5, split: 'pairs_ul' }))).toEqual(['chest_back', 'shoulders_arms', 'legs', 'upper', 'lower']);
    expect(groups(gen({ daysPerWeek: 5, split: 'bro' }))).toEqual(['chest', 'back', 'shoulders', 'legs', 'arms']);
    expect(groups(gen({ daysPerWeek: 5, split: 'priority' }))).toEqual(['upper', 'lower', 'focus', 'upper', 'lower']);
    expect(groups(gen({ daysPerWeek: 6, split: 'arnold' }))).toEqual(['chest_back', 'shoulders_arms', 'legs', 'chest_back', 'shoulders_arms', 'legs']);
    // Upper/lower three times a week has three different versions of each day.
    const ul6 = gen({ daysPerWeek: 6, split: 'upper_lower' });
    expect(ul6.sessions.map((s) => s.name)).toEqual(['Upper A', 'Lower A', 'Upper B', 'Lower B', 'Upper C', 'Lower C']);
    const uppers = ul6.sessions.filter((s) => s.group === 'upper').map((s) => s.exercises.map((e) => e.exerciseId).join());
    expect(new Set(uppers).size).toBe(3);
  });

  it('turns seven days into hard sessions plus active recovery, never seven hard days', () => {
    for (const split of splitOptions(7))
      for (const scheduleMode of ['calendar', 'rotation'] as const) {
        const d = gen({ daysPerWeek: 7, split, scheduleMode });
        const label = `${split} ${scheduleMode}`;
        expect(d.cycle.filter(Boolean), label).toHaveLength(7);
        expect(hardDays(d), label).toBeLessThanOrEqual(MAX_HARD_DAYS);
        const rec = d.sessions.filter(isRecoverySession);
        expect(rec, label).toHaveLength(1);
        const s = rec[0]!;
        expect(s.category).toBe('recovery');
        expect(s.group).toBe('active_recovery');
        expect(s.name).toBe('Active Recovery');
        const minutes = sessionStats(s, lookup).minutes;
        expect(minutes, label).toBeGreaterThanOrEqual(25);
        expect(minutes, label).toBeLessThanOrEqual(35);
        // Easy cardio, mobility and stretching only: nothing taken close to failure.
        for (const e of s.exercises) {
          expect(isLightWork(e, lookup), `${label} ${e.exerciseId}`).toBe(true);
          expect(e.rir, `${label} ${e.exerciseId}`).toBeNull();
        }
        expect(s.exercises.some((e) => e.slot === 'cardio')).toBe(true);
        expect(s.exercises.some((e) => e.slot === 'mobility')).toBe(true);
        expect(s.exercises.some((e) => e.slot === 'stretch')).toBe(true);
        expect(d.reasons!.join(' '), label).toMatch(/active-recovery/);
      }
    // Active recovery is never counted as training volume.
    const seven = gen({ daysPerWeek: 7, split: 'ppl' });
    const six = gen({ daysPerWeek: 6, split: 'ppl' });
    expect(weeklyVolume(seven, lookup).muscles).toEqual(weeklyVolume(six, lookup).muscles);
  });
});

describe('focus areas', () => {
  it('trains priority areas before other accessories', () => {
    // Revised in 1.6: a priority may now gain a day, with an exercise on a day that doesn't
    // usually train the area (side delts on a pull day). Like extra emphasis on such a day it
    // goes last, so the order rule applies to the sessions that host the area anyway.
    const hosts: Record<string, readonly string[]> = { biceps: ['upper', 'pull', 'full_body'], rear_delts: ['upper', 'pull', 'full_body'], calves: ['lower', 'legs', 'full_body'], side_delts: ['upper', 'push', 'full_body'] };
    for (const [a, days] of [['biceps', 4], ['rear_delts', 4], ['calves', 4], ['side_delts', 6]] as [FocusArea, number][]) {
      const d = gen({ daysPerWeek: days, focus: { [a]: 'priority' } });
      let checked = 0;
      for (const s of hard(d)) {
        if (!hosts[a]!.includes(s.group ?? '')) continue;
        const list = lifts(s);
        const first = list.findIndex((e) => trains(e, a));
        if (first < 0) continue;
        checked++;
        // Every isolation exercise for another, non-focus area comes after it.
        list.forEach((e, i) => {
          if (lookup(e.exerciseId)!.mechanic === 'isolation' && !trains(e, a)) expect(i, `${a}: ${s.name} ${e.exerciseId}`).toBeGreaterThan(first);
        });
      }
      expect(checked, a).toBeGreaterThan(0);
    }
  });

  it('leads chest days with incline pressing for an upper-chest focus', () => {
    for (const [days, split] of [[4, 'upper_lower'], [6, 'ppl'], [5, 'bro']] as const) {
      const d = gen({ daysPerWeek: days, split, focus: { upper_chest: 'priority' } });
      const chestDays = hard(d).filter((s) => ['push', 'chest', 'upper'].includes(s.group ?? ''));
      expect(chestDays.length).toBeGreaterThan(0);
      for (const s of chestDays) {
        const firstPress = lifts(s).find((e) => ['chest_press', 'upper_chest_press'].includes(e.slot));
        if (firstPress) expect(firstPress.slot, `${split} ${s.name}`).toBe('upper_chest_press');
      }
      expect(areaSets(d, 'upper_chest'), split).toBeGreaterThan(areaSets(gen({ daysPerWeek: days, split }), 'upper_chest'));
    }
  });

  it('gives extra emphasis more sets and days than priority, and every area can be a focus', () => {
    for (const a of ['side_delts', 'biceps', 'rear_delts', 'glutes', 'calves', 'triceps'] as FocusArea[]) {
      const plain = gen({ daysPerWeek: 6, split: 'ppl' });
      const pri = gen({ daysPerWeek: 6, split: 'ppl', focus: { [a]: 'priority' } });
      const emph = gen({ daysPerWeek: 6, split: 'ppl', focus: { [a]: 'emphasis' } });
      expect(areaSets(pri, a), a).toBeGreaterThan(areaSets(plain, a));
      expect(areaSets(emph, a), a).toBeGreaterThan(areaSets(pri, a));
      expect(areaDays(emph, a), a).toBeGreaterThanOrEqual(areaDays(pri, a));
    }
    // Side delts: a pull or legs day picks up an extra exercise, so they are trained more often.
    expect(areaDays(gen({ daysPerWeek: 6, split: 'ppl', focus: { side_delts: 'emphasis' } }), 'side_delts')).toBeGreaterThan(areaDays(gen({ daysPerWeek: 6, split: 'ppl' }), 'side_delts'));
    // Every focus area works at either level and gets more than without a focus.
    const plain = gen({ daysPerWeek: 4 });
    for (const a of Object.keys(FOCUS_AREA_INFO) as FocusArea[])
      for (const level of ['priority', 'emphasis'] as const) {
        const d = gen({ daysPerWeek: 4, focus: { [a]: level } });
        expect(areaSets(d, a), `${a} ${level}`).toBeGreaterThan(areaSets(plain, a));
        expect(d.reasons!.join(' '), `${a} ${level}`).toContain(FOCUS_AREA_INFO[a].label.toLowerCase());
      }
  });

  it('keeps every other major muscle at its minimum weekly work', () => {
    const T = volumeTargets('hypertrophy', 'intermediate');
    for (const focus of [{ side_delts: 'emphasis' }, { biceps: 'emphasis', triceps: 'emphasis' }, { glutes: 'emphasis', hamstrings: 'priority' }, { upper_chest: 'emphasis', rear_delts: 'emphasis' }] as GeneratorInput['focus'][])
      for (const days of [4, 5, 6]) {
        const v = areaVolume(weeklyVolume(gen({ daysPerWeek: days, sessionMinutes: 90, focus }), lookup).muscles);
        for (const k of ['chest', 'back', 'quads', 'hamstrings'] as const) expect(v[k], `${days}d ${JSON.stringify(focus)} ${k}`).toBeGreaterThanOrEqual(T.lo - 1);
        for (const k of ['shoulders', 'biceps', 'triceps', 'glutes'] as const) expect(v[k], `${days}d ${JSON.stringify(focus)} ${k}`).toBeGreaterThanOrEqual(T.minor - 1);
      }
  });

  it('treats lagging muscles at least as a priority and names them', () => {
    const plain = gen();
    const lag = gen({ lagging: ['rear_delts'] });
    expect(areaSets(lag, 'rear_delts')).toBeGreaterThan(areaSets(plain, 'rear_delts'));
    expect(lag.reasons!.join(' ')).toMatch(/lagging.*rear delts/i);
    // Lagging never lowers a muscle already marked for extra emphasis.
    expect(areaSets(gen({ focus: { rear_delts: 'emphasis' }, lagging: ['rear_delts'] }), 'rear_delts')).toBe(areaSets(gen({ focus: { rear_delts: 'emphasis' } }), 'rear_delts'));
  });

  it('still reads 1.4 priority areas', () => {
    expect(JSON.stringify(gen({ priorities: ['arms'] }))).toBe(JSON.stringify(gen({ focus: { biceps: 'priority', triceps: 'priority' } })));
    expect(JSON.stringify(gen({ priorities: ['back', 'shoulders'] }))).toBe(JSON.stringify(gen({ focus: { lats: 'priority', upper_back: 'priority', side_delts: 'priority', rear_delts: 'priority' } })));
  });
});

describe('avoided exercises', () => {
  const ctx = contextForPlan('gym');

  it('never uses an avoided exercise and says what replaced it', () => {
    const plain = gen();
    const avoid = new Set(hard(plain).map((s) => lifts(s)[0]!.exerciseId));
    const d = gen({ avoid });
    for (const s of d.sessions) for (const e of s.exercises) expect(avoid.has(e.exerciseId), `${s.name} ${e.exerciseId}`).toBe(false);
    expect(d.reasons!.join(' ')).toMatch(/avoid/);
  });

  it('fills a slot whose every option is avoided with a similar movement', () => {
    const avoid = new Set(slotCandidates('squat', ctx, lookup));
    const d = gen({ avoid });
    for (const s of d.sessions) for (const e of s.exercises) expect(avoid.has(e.exerciseId), e.exerciseId).toBe(false);
    for (const s of hard(d).filter((x) => x.group === 'lower')) expect(lifts(s).length, s.name).toBeGreaterThanOrEqual(4);
    expect(d.reasons!.join(' ')).toMatch(/squat pattern .*avoid list/);
    // An optional slot with nothing left is simply left out.
    const flies = new Set(slotCandidates('chest_isolation', ctx, lookup));
    const noFly = gen({ daysPerWeek: 5, split: 'bro', avoid: flies });
    for (const s of noFly.sessions) for (const e of s.exercises) expect(flies.has(e.exerciseId), e.exerciseId).toBe(false);
    for (const s of noFly.sessions) expect(s.exercises.length, s.name).toBeGreaterThanOrEqual(2);
  });
});

describe('volume style', () => {
  const barbellLike = new Set(['barbell', 'trap_bar', 'smith_machine', 'ez_bar', 'landmine']);

  it('low volume, high effort: few sets close to failure, never on heavy barbell lifts', () => {
    for (const days of [3, 4, 6]) {
      const d = gen({ daysPerWeek: days, volumeStyle: 'lvhe' });
      for (const s of hard(d))
        for (const e of lifts(s)) {
          const x = lookup(e.exerciseId)!;
          const label = `${days}d ${s.name} ${e.exerciseId}`;
          expect(e.sets, label).toBeLessThanOrEqual(3);
          expect(e.sets, label).toBeGreaterThanOrEqual(1);
          if (e.durationSec) continue;
          if (x.mechanic === 'isolation') expect(e.rir, label).toBeLessThanOrEqual(1);
          // No planned failure on squats, deadlifts and presses with a bar.
          if (x.mechanic !== 'isolation' && barbellLike.has(x.equipment)) expect(e.rir, label).toBeGreaterThanOrEqual(1);
          else if (x.mechanic !== 'isolation') expect(e.rir, label).toBeLessThanOrEqual(1);
        }
      const mains = hard(d).map((s) => lifts(s)[0]!);
      for (const e of mains) if (barbellLike.has(lookup(e.exerciseId)!.equipment)) expect(e.rir, e.exerciseId).toBeGreaterThanOrEqual(2);
      // Lower weekly volume than standard, at the low end of the usual range.
      const lv = areaVolume(weeklyVolume(d, lookup).muscles);
      const std = areaVolume(weeklyVolume(gen({ daysPerWeek: days }), lookup).muscles);
      expect(lv.chest + lv.back + lv.quads, `${days}d`).toBeLessThan(std.chest + std.back + std.quads);
      expect(d.reasons!.join(' ')).toMatch(/Low volume, high effort/);
    }
  });

  it('higher volume: more sets within the per-session cap and the time', () => {
    const total = (d: PlanDraft) => hard(d).reduce((n, s) => n + workingSets(s), 0);
    for (const days of [3, 4, 5]) {
      const high = gen({ daysPerWeek: days, volumeStyle: 'high', sessionMinutes: 90 });
      expect(total(high), `${days}d`).toBeGreaterThan(total(gen({ daysPerWeek: days, sessionMinutes: 90 })));
      for (const s of hard(high)) {
        expect(workingSets(s), s.name).toBeLessThanOrEqual(SESSION_SET_CAP);
        expect(sessionStats(s, lookup).minutes, s.name).toBeLessThanOrEqual(95);
      }
    }
  });
});

describe('extras', () => {
  it('adds mobility first, conditioning and cardio last, all within the time', () => {
    for (const minutes of [30, 60])
      for (const days of [2, 4, 6]) {
        const d = gen({ daysPerWeek: days, sessionMinutes: minutes, extras: { cardio: true, mobility: true, conditioning: true } });
        const label = `${days}d ${minutes} min`;
        const week = d.cycle.filter(Boolean).map((k) => d.sessions.find((s) => s.key === k)!);
        let conditioning = 0;
        let cardio = 0;
        for (const s of week) {
          expect(sessionStats(s, lookup).minutes, `${label} ${s.name}`).toBeLessThanOrEqual(minutes + 5);
          expect(s.exercises[0]!.slot, `${label} ${s.name}`).toBe('mobility');
          const tail = s.exercises.findIndex((e) => e.slot === 'conditioning' || e.slot === 'cardio');
          if (tail >= 0) for (const e of s.exercises.slice(tail)) expect(['conditioning', 'cardio']).toContain(e.slot);
          if (s.exercises.some((e) => e.slot === 'conditioning')) conditioning++;
          const c = s.exercises.find((e) => e.slot === 'cardio');
          if (c) {
            cardio++;
            expect(c.durationSec, label).toBeGreaterThanOrEqual(600);
            expect(c.durationSec, label).toBeLessThanOrEqual(1200);
          }
        }
        expect(conditioning, label).toBeGreaterThanOrEqual(1);
        expect(conditioning, label).toBeLessThanOrEqual(2);
        expect(cardio, label).toBeGreaterThanOrEqual(1);
        expect(d.reasons!.join(' '), label).toMatch(/Mobility/);
      }
    // Without extras, none are added.
    for (const s of gen().sessions) for (const e of s.exercises) expect(['mobility', 'conditioning', 'cardio']).not.toContain(e.slot);
  });

  it('is deterministic with every option set', () => {
    const patch: Partial<GeneratorInput> = {
      daysPerWeek: 5,
      focus: { side_delts: 'emphasis', upper_chest: 'priority' },
      lagging: ['calves'],
      avoid: new Set(['bench-press-barbell']),
      volumeStyle: 'high',
      extras: { cardio: true, mobility: true },
    };
    expect(JSON.stringify(gen(patch))).toBe(JSON.stringify(gen(patch)));
  });
});

describe('customising a plan', () => {
  const d = gen();
  const key = d.sessions[0]!.key;

  it('renames, swaps within the slot, changes sets and moves exercises', () => {
    const s = d.sessions[0]!;
    expect(renameSession(d, key, 'Heavy upper').sessions[0]!.name).toBe('Heavy upper');
    const slot = s.exercises[0]!.slot;
    const alt = slotCandidates(slot, contextForPlan('gym'), lookup).find((id) => !s.exercises.some((e) => e.exerciseId === id))!;
    const swapped = swapExercise(d, key, 0, alt);
    expect(swapped.sessions[0]!.exercises[0]!.exerciseId).toBe(alt);
    expect(swapped.sessions[0]!.exercises[0]!.slot).toBe(slot);
    expect(swapped.sessions[0]!.exercises[0]!.sets).toBe(s.exercises[0]!.sets);
    // A duplicate in the same session is refused.
    expect(swapExercise(d, key, 0, s.exercises[1]!.exerciseId)).toBe(d);
    expect(setSets(d, key, 0, 12).sessions[0]!.exercises[0]!.sets).toBe(10);
    expect(setSets(d, key, 0, 0).sessions[0]!.exercises[0]!.sets).toBe(1);
    const moved = moveExercise(d, key, 0, 1);
    expect(moved.sessions[0]!.exercises[1]!.exerciseId).toBe(s.exercises[0]!.exerciseId);
    // The original draft is never changed.
    expect(d.sessions[0]!.exercises[0]!.exerciseId).toBe(s.exercises[0]!.exerciseId);
  });

  it('moves days and edits rotations', () => {
    const first = d.cycle.findIndex(Boolean);
    const rest = d.cycle.findIndex((x) => !x);
    const swapped = swapDays(d, first, rest);
    expect(swapped.cycle[rest]).toBe(d.cycle[first]);
    expect(swapped.cycle[first]).toBeNull();
    const cleared = setDay(d, first, null);
    expect(cleared.daysPerWeek).toBe(d.daysPerWeek - 1);
    expect(appendDay(d).cycle).toHaveLength(7); // weekly plans keep 7 days
    const rot = setScheduleMode(d, 'rotation');
    expect(appendDay(rot).cycle).toHaveLength(8);
    expect(removeDay(rot, rest).cycle).toHaveLength(6);
    expect(usedSessions(setDay(d, first, null)).length).toBeLessThanOrEqual(usedSessions(d).length);
  });
});
