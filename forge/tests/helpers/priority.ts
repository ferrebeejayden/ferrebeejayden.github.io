/**
 * Independent checks for focus areas (priority and extra emphasis) against the plan made from the
 * same answers without focus areas (the "baseline"). The numbers are counted here from the plans'
 * exercises and the exercise data, not with the generator's own bookkeeping.
 *
 * - combined sets a week: 1 per set where the area is a primary muscle, 0.5 where it is a
 *   secondary muscle (upper chest: incline pressing only, primary chest);
 * - "+2 sets": two more combined sets a week, or two more direct sets (moving work from a lift
 *   where the area only helps to direct work is a gain, though the half sets drop);
 * - training days: sessions a week with at least one direct exercise for the area;
 * - exercises: direct exercises a week (each session it happens in counts);
 * - position: the place of the area's first direct exercise among a session's lifts (1 = first),
 *   compared session by session (same session key) with the baseline.
 */
import { isLightWork } from '@/core/training/planResolve';
import { FOCUS_AREA_INFO, type ExerciseInfo, type PlanDraft, type PlanSession } from '@/core/training/planTypes';
import type { FocusArea } from '@/core/types';

type Lookup = (id: string) => ExerciseInfo | null;

export function lifts(s: Pick<PlanSession, 'exercises'>, lookup: Lookup) {
  return s.exercises.filter((e) => !isLightWork(e, lookup) && e.sets > 0);
}

/** 1 when the exercise trains the area directly, 0.5 as a helper, else 0. */
export function weightFor(info: ExerciseInfo | null, area: FocusArea): number {
  if (!info) return 0;
  if (area === 'upper_chest') return info.pattern === 'incline_push' && info.primary.includes('chest') ? 1 : 0;
  const muscles = FOCUS_AREA_INFO[area].muscles;
  if (muscles.some((m) => info.primary.includes(m))) return 1;
  if (muscles.some((m) => info.secondary.includes(m))) return 0.5;
  return 0;
}

function hardSessions(d: PlanDraft) {
  return d.cycle.map((k) => (k ? d.sessions.find((s) => s.key === k) ?? null : null)).filter((s): s is PlanSession => !!s && s.category !== 'recovery');
}

export function combined(d: PlanDraft, area: FocusArea, lookup: Lookup): number {
  let n = 0;
  for (const s of hardSessions(d)) for (const e of lifts(s, lookup)) n += e.sets * weightFor(lookup(e.exerciseId), area);
  return n;
}

export function directSets(d: PlanDraft, area: FocusArea, lookup: Lookup): number {
  let n = 0;
  for (const s of hardSessions(d)) for (const e of lifts(s, lookup)) if (weightFor(lookup(e.exerciseId), area) === 1) n += e.sets;
  return n;
}

export function days(d: PlanDraft, area: FocusArea, lookup: Lookup): number {
  return hardSessions(d).filter((s) => lifts(s, lookup).some((e) => weightFor(lookup(e.exerciseId), area) === 1)).length;
}

export function exercises(d: PlanDraft, area: FocusArea, lookup: Lookup): number {
  return hardSessions(d).reduce((n, s) => n + lifts(s, lookup).filter((e) => weightFor(lookup(e.exerciseId), area) === 1).length, 0);
}

/** Session key → place of the area's first direct exercise (1 = first lift). */
export function firstPlaces(d: PlanDraft, area: FocusArea, lookup: Lookup): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of d.sessions) {
    const n = lifts(s, lookup).findIndex((e) => weightFor(lookup(e.exerciseId), area) === 1);
    if (n >= 0) out.set(s.key, n + 1);
  }
  return out;
}

export interface FocusGain {
  area: FocusArea;
  combined: number;
  baseCombined: number;
  days: number;
  baseDays: number;
  exercises: number;
  baseExercises: number;
  /** Sessions where the area's first exercise moved up. */
  earlierIn: string[];
  /** Sessions where it moved down (never allowed). */
  laterIn: string[];
  /** The gains met: '+2 sets', '+1 day', 'earlier', '+1 exercise'. */
  met: string[];
}

export function focusGain(plan: PlanDraft, base: PlanDraft, area: FocusArea, lookup: Lookup): FocusGain {
  const p = firstPlaces(plan, area, lookup);
  const q = firstPlaces(base, area, lookup);
  const earlierIn: string[] = [];
  const laterIn: string[] = [];
  for (const [k, n] of p) {
    const was = q.get(k);
    if (was == null) continue;
    if (n < was) earlierIn.push(k);
    if (n > was) laterIn.push(k);
  }
  const g = {
    area,
    combined: combined(plan, area, lookup),
    baseCombined: combined(base, area, lookup),
    days: days(plan, area, lookup),
    baseDays: days(base, area, lookup),
    exercises: exercises(plan, area, lookup),
    baseExercises: exercises(base, area, lookup),
    earlierIn,
    laterIn,
  };
  const met: string[] = [];
  if (g.combined - g.baseCombined >= 2 - 1e-9 || directSets(plan, area, lookup) - directSets(base, area, lookup) >= 2 - 1e-9) met.push('+2 sets');
  if (g.days >= g.baseDays + 1) met.push('+1 day');
  if (earlierIn.length) met.push('earlier');
  if (g.exercises >= g.baseExercises + 1) met.push('+1 exercise');
  return { ...g, met };
}

/** Areas (from `areas`) whose combined weekly sets drop by 2 or more against the baseline. */
export function losers(plan: PlanDraft, base: PlanDraft, areas: readonly FocusArea[], lookup: Lookup) {
  return areas
    .map((a) => ({ area: a, from: combined(base, a, lookup), to: combined(plan, a, lookup) }))
    .filter((x) => x.from - x.to >= 2 - 1e-9);
}
