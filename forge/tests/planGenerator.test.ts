import { describe, expect, it } from 'vitest';

import { appendDay, moveExercise, removeDay, renameSession, setDay, setScheduleMode, setSets, swapDays, swapExercise, usedSessions } from '@/core/training/planEdit';
import { chooseSplit, generatePlan, pickWeekdays, rotationCycle, sessionsFor, splitOptions, type GeneratorInput } from '@/core/training/planGenerator';
import { allowedIn, areaVolume, contextForPlan, sessionStats, slotCandidates, weeklyVolume } from '@/core/training/planResolve';
import type { ExerciseInfo, PlanDraft } from '@/core/training/planTypes';
import type { EquipmentType } from '@/core/types';
import { exerciseLibrary } from '@/data/exercises';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const base: GeneratorInput = { daysPerWeek: 4, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar' };
const gen = (patch: Partial<GeneratorInput> = {}) => generatePlan({ ...base, ...patch }, lookup);

describe('plan generator', () => {
  it('is deterministic', () => {
    for (const patch of [{}, { daysPerWeek: 6, scheduleMode: 'rotation' as const }, { equipment: 'home_dumbbell' as const, priorities: ['arms' as const] }]) {
      expect(JSON.stringify(gen(patch))).toBe(JSON.stringify(gen(patch)));
    }
  });

  it('plans the requested days on fixed weekdays and in rotations', () => {
    for (const days of [2, 3, 4, 5, 6]) {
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
      for (const days of [2, 3, 4, 5, 6])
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
      for (const days of [2, 3, 4, 5, 6]) {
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
    expect(chooseSplit({ ...base, daysPerWeek: 3, sessionMinutes: 75 }).split).toBe('ppl');
    expect(chooseSplit({ ...base, daysPerWeek: 4 }).split).toBe('upper_lower');
    expect(chooseSplit({ ...base, daysPerWeek: 5 }).split).toBe('ul_ppl');
    expect(chooseSplit({ ...base, daysPerWeek: 5, scheduleMode: 'rotation' }).split).toBe('ppl');
    expect(chooseSplit({ ...base, daysPerWeek: 6 }).split).toBe('ppl');
    // A chosen split is used when it fits the days, ignored otherwise.
    expect(chooseSplit({ ...base, daysPerWeek: 4, split: 'full_body' }).split).toBe('full_body');
    expect(chooseSplit({ ...base, daysPerWeek: 4, split: 'ul_ppl' }).split).toBe('upper_lower');
    for (const days of [2, 3, 4, 5, 6]) {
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
