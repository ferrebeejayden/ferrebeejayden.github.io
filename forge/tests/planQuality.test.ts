/**
 * 1.6 plan quality, judged the way a coach would read the plan, across levels, days, session
 * lengths and volume styles. Counted from the plans' exercises and the exercise data. The budget
 * ceilings and time limits are in tests/planBudget.test.ts; this file adds what they leave out:
 *
 *   workload   at least 60% of the weekly budget, or the reasons say what holds it back;
 *   coverage   every major area's estimated weekly total (direct + half where it helps) reaches
 *              4 sets for beginners and 6 otherwise (x0.7 on low volume), or the shortfall is
 *              named in the reasons; muscle-building plans of 4+ days have a direct exercise for
 *              side delts, biceps and triceps, or say there was no room;
 *   order      no isolation exercise comes before a compound lift it helps (a lateral raise
 *              before the shoulder press, a pushdown before the bench); calves after squats;
 *   selection  at most two exercises a session for one muscle (three for an intermediate or
 *              advanced lifter's chest or back, which have more than one angle), focus areas apart;
 *              reps-only work in sensible ranges;
 *   time       each session within 10 minutes of the time chosen, or the reasons say why it is
 *              shorter.
 */
import { describe, expect, it } from 'vitest';

import { generatePlan, isRecoverySession, workloadBudget, type GeneratorInput } from '@/core/training/planGenerator';
import { isLightWork, sessionSeconds, weeklyAreaSets } from '@/core/training/planResolve';
import { FOCUS_AREA_INFO, type ExerciseInfo, type PlanDraft, type PlanLevel, type PlanSession } from '@/core/training/planTypes';
import type { FocusArea, VolumeStyle } from '@/core/types';
import { exerciseLibrary } from '@/data/exercises';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const base: GeneratorInput = { daysPerWeek: 4, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar' };
const week = (d: PlanDraft) => d.cycle.flatMap((k) => (k ? [d.sessions.find((s) => s.key === k)!] : [])).filter((s) => !isRecoverySession(s));
const lifts = (s: PlanSession) => s.exercises.filter((e) => !isLightWork(e, lookup) && e.sets > 0);
const weekSets = (d: PlanDraft) => week(d).reduce((n, s) => n + lifts(s).reduce((t, e) => t + e.sets, 0), 0);
const why = (d: PlanDraft) => (d.reasons ?? []).join(' ');
const MAJOR: readonly FocusArea[] = ['chest', 'lats', 'upper_back', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves'];
/** The generator names a shortfall with "fewer than", or for chest and back, "chest and back get…". */
const TIME_BOUND = /Longer sessions or another training day would|The higher volume setting would add more/;

const LEVELS: PlanLevel[] = ['beginner', 'intermediate', 'advanced'];
const STYLES: VolumeStyle[] = ['lvhe', 'standard', 'high'];
const CASES = LEVELS.flatMap((level) => [2, 3, 4, 5, 6].flatMap((days) => [45, 60, 75].flatMap((minutes) => STYLES.map((style) => ({ level, days, minutes, style })))));

describe('a plan a coach would accept', () => {
  for (const { level, days, minutes, style } of CASES)
    it(`${level} ${days}d ${minutes} min ${style}`, () => {
      const d = generatePlan({ ...base, level, daysPerWeek: days, sessionMinutes: minutes, volumeStyle: style }, lookup);
      const B = workloadBudget({ level, sessionMinutes: minutes, volumeStyle: style, hardDays: week(d).length });
      const tag = `${level} ${days}d ${minutes} ${style}`;

      // Workload: at least 60% of the budget, or a stated reason.
      if (weekSets(d) < 0.6 * B.weeklySets) expect(why(d), `${tag} workload ${weekSets(d)}/${B.weeklySets}`).toMatch(TIME_BOUND);

      // Coverage of the major areas.
      // Sets come whole or in halves, so the low-volume floor is rounded (4.2 → 4, 2.8 → 3).
      const floor = Math.round((level === 'beginner' ? 4 : 6) * (style === 'lvhe' ? 0.7 : 1));
      const areas = new Map(weeklyAreaSets(d, lookup).map((a) => [a.area, a]));
      const short = MAJOR.filter((a) => areas.get(a)!.total < floor - 1e-9);
      for (const a of short) expect(why(d), `${tag} ${a} ${areas.get(a)!.total} < ${floor}`).toMatch(new RegExp(`${FOCUS_AREA_INFO[a].label.toLowerCase()}[^.]*(fewer than|no session has room)|${a === 'lats' || a === 'upper_back' ? 'back' : '\\$'}[^.]*fewer than`, 'i'));
      if (days >= 4)
        for (const a of ['side_delts', 'biceps', 'triceps'] as const)
          if (!areas.get(a)!.direct) expect(why(d), `${tag} no direct ${a}`).toMatch(new RegExp(`No session has room for a direct [^.]*${FOCUS_AREA_INFO[a].label.toLowerCase()}`));

      for (const s of week(d)) {
        const L = lifts(s).map((e) => ({ e, x: lookup(e.exerciseId)! }));
        // Order: an isolation exercise never comes before a compound lift it helps.
        L.forEach(({ x }, i) => {
          if (x.mechanic !== 'isolation') return;
          for (const { x: later } of L.slice(i + 1))
            if (later.mechanic === 'compound') expect(x.primary.filter((m) => later.secondary.includes(m)), `${tag} ${s.name}: ${x.id} before ${later.id}`).toEqual([]);
        });
        // Calves after squats and lunges.
        const calf = L.findIndex(({ x }) => x.primary.includes('calves'));
        const squat = L.findLastIndex(({ x }) => x.pattern === 'squat' || x.pattern === 'lunge');
        if (calf >= 0 && squat >= 0) expect(calf, `${tag} ${s.name}: calves before squats`).toBeGreaterThan(squat);

        // Selection: exercises per muscle in a session.
        const per = new Map<string, number>();
        for (const { x } of L) for (const m of x.primary) per.set(m, (per.get(m) ?? 0) + 1);
        for (const [m, n] of per) expect(n, `${tag} ${s.name}: ${n} exercises for ${m}`).toBeLessThanOrEqual(level !== 'beginner' && ['chest', 'lats', 'upper_back', 'quads', 'hamstrings'].includes(m) ? 3 : 2);
        // Reps-only work: never past 15 reps, hard body-weight lifts at most 12, slow negatives 3–6.
        for (const { e, x } of L)
          if (x.metric === 'reps_only' && e.repMax != null) {
            expect(e.repMax, `${tag} ${x.id}`).toBeLessThanOrEqual(15);
            if (/eccentric|negative/.test(x.id)) expect([e.repMin, e.repMax], `${tag} ${x.id}`).toEqual([3, 6]);
            if (['vertical_pull', 'decline_push', 'vertical_push'].includes(x.pattern)) expect(e.repMax, `${tag} ${x.id}`).toBeLessThanOrEqual(12);
          }

        // Time: within 10 minutes of the time chosen (never more than 5 over: planBudget), or the
        // plan says the budget for the level is what keeps it shorter.
        const m = sessionSeconds(s, lookup) / 60;
        // Shorter is fine when a budget is what stops it: the session's sets or exercises, or the
        // week's sets (the reasons state the workload against the budget).
        const full = lifts(s).reduce((t, e) => t + e.sets, 0) >= B.sessionSets - 2 || lifts(s).length >= B.sessionExercises || weekSets(d) >= B.weeklySets - 4;
        const said = new RegExp(`(^|[ ,])${s.name}( and|,)?[^.]*(is|are) shorter, about|less than your ${minutes}:`).test(why(d));
        if (m < minutes - 10) expect(full || said, `${tag} ${s.name}: ${Math.round(m)} min, ${lifts(s).reduce((t, e) => t + e.sets, 0)}/${B.sessionSets} sets, ${lifts(s).length}/${B.sessionExercises} exercises`).toBe(true);
      }
    });
});
