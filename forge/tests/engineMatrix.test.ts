/**
 * 1.7 engine matrix: every split the builder offers for 1–7 days, at 30, 45, 60, 75 and 90
 * minutes, for each experience level and every equipment place. Each plan is checked the same
 * way, from its own exercises and the exercise data:
 *
 *   content    no session under two lifts; no exercise twice in a session; every exercise exists
 *              and fits the equipment; at most three exercises led by one muscle in a session; a
 *              second exercise in a slot is a different movement when the equipment offers one
 *              (a preacher curl after a cable curl, a seated calf raise after a standing one);
 *   order      accessory work never comes before a compound lift that still needs its muscle (a
 *              compound lift is a compound exercise in a compound slot; a band face pull or a back
 *              extension done as accessory work may follow it);
 *   budget     weekly working sets within the budget for the level and time;
 *   time       each session within 10 minutes of the time chosen; the plan's header shows the
 *              same range as the plan screens; time is used for training, not left empty, unless
 *              the reasons say why the sessions are shorter;
 *   coverage   with 45+ minutes and 3+ days, chest, back, quads and hamstrings each get direct
 *              work in the week, or the reasons say why not;
 *   why        every lift says why it was chosen, starting with its job in the session, and a
 *              claim that it is the week's only direct work for a muscle is true;
 *   stable     the same answers always give the same plan.
 */
import { describe, expect, it } from 'vitest';

import { generatePlan, isRecoverySession, splitOptions, workloadBudget, type GeneratorInput } from '@/core/training/planGenerator';
import { allowedIn, contextForPlan, isLightWork, sessionEstimate, sessionMinutes, slotCandidates } from '@/core/training/planResolve';
import { movementKey } from '@/core/training/selection';
import type { ExerciseInfo, PlanDraft, PlanEquipment, PlanLevel, PlanSession } from '@/core/training/planTypes';
import { getSlot, type SlotId } from '@/core/training/slots';
import { estimateLabel } from '@/core/training/templateStats';
import { MUSCLE_LABELS, type MuscleId } from '@/core/types';
import { exerciseLibrary } from '@/data/exercises';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;

const EQUIPMENT: PlanEquipment[] = ['gym', 'machines', 'home_dumbbell', 'minimal', 'bodyweight'];
const LEVELS: PlanLevel[] = ['beginner', 'intermediate', 'advanced'];
const MINUTES = [30, 45, 60, 75, 90];
const ROLE_LINE = /^(Main lift for|Second (compound|exercise) for|Isolation work for|Extra compound work for)/;

const hard = (d: PlanDraft) => d.sessions.filter((s) => !isRecoverySession(s));
const lifts = (s: PlanSession) => s.exercises.filter((e) => !isLightWork(e, lookup) && e.sets > 0);
const weekSets = (d: PlanDraft) => d.cycle.reduce((n, k) => n + (k ? lifts(d.sessions.find((s) => s.key === k)!).reduce((t, e) => (isRecoverySession(d.sessions.find((s) => s.key === k)!) ? t : t + e.sets), 0) : 0), 0);
const hardDays = (d: PlanDraft) => d.cycle.filter((k) => k && !isRecoverySession(d.sessions.find((s) => s.key === k)!)).length;

/** Problems with one plan, as readable lines (an empty list passes). */
function problems(i: GeneratorInput, d: PlanDraft): string[] {
  const out: string[] = [];
  const tag = `${i.equipment} ${i.level} ${i.daysPerWeek}d ${i.split} ${i.sessionMinutes}m`;
  const why = (d.reasons ?? []).join(' ');
  const ctx = contextForPlan(i.equipment);
  for (const s of hard(d)) {
    const L = lifts(s);
    if (L.length < 2) out.push(`${tag} ${s.name}: ${L.length} lifts`);
    const ids = s.exercises.map((e) => e.exerciseId);
    if (new Set(ids).size !== ids.length) out.push(`${tag} ${s.name}: repeated exercise`);
    for (const e of s.exercises) {
      if (!lookup(e.exerciseId)) out.push(`${tag} ${s.name}: unknown ${e.exerciseId}`);
      else if (!allowedIn(e.exerciseId, ctx, lookup)) out.push(`${tag} ${s.name}: ${e.exerciseId} not in ${i.equipment}`);
    }
    // Muscle led by more than three exercises in one session.
    const lead = new Map<string, number>();
    for (const e of L) {
      const m = lookup(e.exerciseId)?.primary[0];
      if (m) lead.set(m, (lead.get(m) ?? 0) + 1);
    }
    for (const [m, n] of lead) if (n > 3) out.push(`${tag} ${s.name}: ${n} exercises for ${m}`);
    // Order.
    const compoundLift = (e: PlanSession['exercises'][number]) => lookup(e.exerciseId)?.mechanic === 'compound' && !!getSlot(e.slot as SlotId)?.compound;
    L.forEach((e, n) => {
      if (compoundLift(e)) return;
      const x = lookup(e.exerciseId)!;
      for (const later of L.slice(n + 1)) if (compoundLift(later) && x.primary.some((m) => lookup(later.exerciseId)!.secondary.includes(m))) out.push(`${tag} ${s.name}: ${x.id} before ${later.exerciseId}`);
    });
    // Why: every lift, starting with its role.
    for (const e of L) if (!e.why?.length || !ROLE_LINE.test(e.why[0]!)) out.push(`${tag} ${s.name}: ${e.exerciseId} has no role line (${e.why?.[0] ?? 'none'})`);
    // Redundancy: two versions of one movement fill a slot only when the slot's better-ranked
    // choices are all that movement (lateral raises; calf raises with body weight only).
    const bySlot = new Map<string, string[]>();
    for (const e of L) {
      const k = movementKey(lookup(e.exerciseId));
      if (k) bySlot.set(`${e.slot}|${k}`, [...(bySlot.get(`${e.slot}|${k}`) ?? []), e.exerciseId]);
    }
    for (const [sk, list] of bySlot) {
      if (list.length < 2) continue;
      const [slot, k] = sk.split('|') as [SlotId, string];
      const cands = slotCandidates(slot, ctx, lookup);
      const alt = cands.slice(0, Math.ceil(cands.length / 2)).filter((id) => movementKey(lookup(id)) !== k && !ids.includes(id));
      if (alt.length) out.push(`${tag} ${s.name}: ${list.join(' + ')} repeat one movement; ${alt[0]} would complement`);
    }
    // "The week's only direct X exercise" must be true of the week.
    for (const e of L)
      for (const line of e.why ?? []) {
        const m = /^The week's only direct (.+?) exercise/.exec(line)?.[1];
        const id = m && (Object.keys(MUSCLE_LABELS) as MuscleId[]).find((k) => MUSCLE_LABELS[k].toLowerCase() === m);
        const count = id ? hard(d).reduce((n, v) => n + lifts(v).filter((y) => lookup(y.exerciseId)?.primary.includes(id)).length, 0) : 1;
        if (m && count !== 1) out.push(`${tag} ${s.name}: ${e.exerciseId} says only direct ${m}, the week has ${count}`);
        if (m && (e.why ?? []).some((t) => t.startsWith(`${MUSCLE_LABELS[id as MuscleId]} work is spread`))) out.push(`${tag} ${s.name}: ${e.exerciseId} says only and spread`);
      }
    // Time.
    const est = sessionEstimate(s, lookup).minutes;
    if (est > i.sessionMinutes + 10) out.push(`${tag} ${s.name}: ${est} min for ${i.sessionMinutes}`);
  }
  // The header shows the plan screens' range.
  const m = sessionMinutes({ sessions: d.sessions }, lookup);
  const label = estimateLabel({ minutes: m.average, low: m.low, high: m.high });
  if (!d.description.includes(`${label} a session`)) out.push(`${tag}: header "${d.description}" vs "${label}"`);
  // Budget.
  const B = workloadBudget({ level: i.level, sessionMinutes: i.sessionMinutes, volumeStyle: i.volumeStyle, hardDays: hardDays(d) });
  if (weekSets(d) > B.weeklySets) out.push(`${tag}: ${weekSets(d)} sets a week over ${B.weeklySets}`);
  // Time is used for training: average session at least 70% of the time on loaded plans, or the reasons explain.
  if (i.equipment !== 'bodyweight' && i.equipment !== 'minimal' && i.level !== 'beginner' && i.sessionMinutes >= 45 && i.sessionMinutes <= 75 && i.daysPerWeek >= 3 && i.daysPerWeek <= 5) {
    const avg = hard(d).reduce((n, s) => n + sessionEstimate(s, lookup).minutes, 0) / Math.max(1, hard(d).length);
    if (avg < 0.7 * i.sessionMinutes && !/less than your|shorter/.test(why)) out.push(`${tag}: sessions average ${Math.round(avg)} min, unexplained`);
  }
  // Coverage.
  if (i.sessionMinutes >= 45 && hardDays(d) >= 3) {
    const direct = new Set(hard(d).flatMap((s) => lifts(s).flatMap((e) => lookup(e.exerciseId)?.primary ?? [])));
    const areas: [string, boolean][] = [
      ['chest', direct.has('chest')],
      ['back', direct.has('lats') || direct.has('upper_back')],
      ['quads', direct.has('quads')],
      ['hamstrings', direct.has('hamstrings')],
    ];
    for (const [a, ok] of areas) if (!ok && !new RegExp(a).test(why)) out.push(`${tag}: no direct ${a} work, unexplained`);
  }
  return out;
}

describe('every split, length, level and place', () => {
  for (const equipment of EQUIPMENT)
    for (const level of LEVELS)
      it(`${equipment}, ${level}`, () => {
        const found: string[] = [];
        let plans = 0;
        for (let days = 1; days <= 7; days++)
          for (const split of splitOptions(days))
            for (const sessionMinutes of MINUTES) {
              const i: GeneratorInput = { daysPerWeek: days, sessionMinutes, goal: 'hypertrophy', level, equipment, scheduleMode: 'calendar', split };
              const d = generatePlan(i, lookup);
              plans++;
              found.push(...problems(i, d));
              if (sessionMinutes === 60) expect(JSON.stringify(generatePlan(i, lookup)), `${equipment} ${level} ${days}d ${split}: not deterministic`).toBe(JSON.stringify(d));
            }
        expect(plans).toBeGreaterThan(50);
        expect(found).toEqual([]);
      });
});

describe('the other goals, same checks', () => {
  for (const goal of ['strength', 'powerlifting', 'general'] as const)
    for (const equipment of ['gym', 'home_dumbbell'] as PlanEquipment[])
      it(`${goal}, ${equipment}`, () => {
        const found: string[] = [];
        for (const level of LEVELS)
          for (let days = 2; days <= 6; days++)
            for (const split of splitOptions(days))
              for (const sessionMinutes of [45, 60, 90]) {
                const i: GeneratorInput = { daysPerWeek: days, sessionMinutes, goal, level, equipment, scheduleMode: 'calendar', split };
                // Padding is a hypertrophy check; strength plans rest longer between fewer sets.
                found.push(...problems(i, generatePlan(i, lookup)).filter((p) => !/unexplained$/.test(p) || /no direct/.test(p)));
              }
        expect(found).toEqual([]);
      });
});
