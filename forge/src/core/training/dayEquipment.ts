/**
 * Where one workout of a plan is trained (1.5.1): "Saturday at home with dumbbells, the rest at
 * the gym". A workout can follow the plan's equipment (no entry) or name a place: one of the
 * builder's place categories, or one of the user's saved gyms with what that gym lacks.
 *
 * The plan builder resolves that workout's exercises in this context, saved workouts keep it in
 * their defaults (`TemplateDefaults.equipment`), and swaps for that workout respect it.
 * Pure: no database, no React.
 */
import { EQUIPMENT, type EquipmentType } from '../types';
import { cleanKeys, splitKeys, type EquipmentKey } from './equipmentItems';
import { allowedIn, contextForPlan, FOCUS_EQUIPMENT, MACHINE_EQUIPMENT, slotCandidates, type EquipmentContext } from './planResolve';
import { EQUIPMENT_PLAN_LABELS, type ExerciseLookup, type PlanEquipment, type PlanSession } from './planTypes';
import type { EquipmentFocus } from './slots';

export interface DayEquipment {
  /** A place category ("Home dumbbells") or, with `gymId`, a saved gym ("gym"). */
  place: PlanEquipment;
  /** A saved gym (its equipment as it was when chosen is in `missing`). */
  gymId?: string | null;
  /** What it is called on screen: "Home dumbbells", "Hotel gym". */
  label: string;
  /** Equipment kinds and specific items not there (bodyweight is always there). */
  missing?: EquipmentKey[];
}

const PLACES: readonly PlanEquipment[] = ['gym', 'machines', 'home_dumbbell', 'minimal', 'bodyweight'];

/** A stored value as a DayEquipment (null for anything unusable: old data, hand edits). */
export function cleanDayEquipment(raw: unknown): DayEquipment | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const place = PLACES.includes(r.place as PlanEquipment) ? (r.place as PlanEquipment) : null;
  if (!place) return null;
  const missing = cleanKeys(r.missing);
  const gymId = typeof r.gymId === 'string' && r.gymId ? r.gymId : null;
  const label = typeof r.label === 'string' && r.label.trim() ? r.label.trim() : EQUIPMENT_PLAN_LABELS[place];
  return { place, label, ...(gymId ? { gymId } : null), ...(missing.length ? { missing } : null) };
}

/** A place category as a day's equipment. */
export const placeEquipment = (place: PlanEquipment): DayEquipment => ({ place, label: EQUIPMENT_PLAN_LABELS[place] });

/** A saved gym as a day's equipment. */
export const gymDayEquipment = (gym: { id: string; name: string }, missing: readonly EquipmentKey[]): DayEquipment => ({
  place: 'gym',
  gymId: gym.id,
  label: gym.name,
  ...(missing.length ? { missing: cleanKeys(missing) } : null),
});

/** Same place and the same equipment (for "in use" marks and to skip no-op changes). */
export function sameDayEquipment(a: DayEquipment | null | undefined, b: DayEquipment | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.place === b.place && (a.gymId ?? null) === (b.gymId ?? null) && (a.missing ?? []).join() === (b.missing ?? []).join();
}

/** Strict places: only their own equipment (the others are a full gym or machines). */
const STRICT_PLACE: Partial<Record<PlanEquipment, EquipmentFocus>> = { home_dumbbell: 'home_dumbbell', minimal: 'minimal', bodyweight: 'bodyweight' };

/**
 * Equipment kinds that can be used at a place, minus the missing kinds (null = everything).
 * Bodyweight is always allowed by the engines.
 */
export function placeAvailable(place: PlanEquipment, missing: readonly string[] = []): Set<EquipmentType> | null {
  const { kinds } = splitKeys(missing);
  const strict = STRICT_PLACE[place];
  const base: readonly EquipmentType[] | null = strict ? FOCUS_EQUIPMENT[strict] : place === 'machines' ? [...MACHINE_EQUIPMENT] : null;
  if (!base && !kinds.length) return null;
  return new Set((base ?? EQUIPMENT).filter((k) => !kinds.includes(k)));
}

/**
 * The context a workout is resolved in at this place. `user` carries the plan's machine or free
 * weight preference (kept for a gym) and `exclude`, the exercises that need a missing item
 * (computed by the caller from the library).
 */
export function contextForDay(eq: DayEquipment, user: { focus?: EquipmentFocus | null; exclude?: ReadonlySet<string> | null } = {}): EquipmentContext {
  const { kinds } = splitKeys(eq.missing ?? []);
  const available = kinds.length ? new Set(EQUIPMENT.filter((k) => !kinds.includes(k))) : null;
  const exclude = user.exclude?.size ? user.exclude : null;
  if (eq.place === 'gym') return { focus: user.focus ?? null, available, ...(exclude ? { exclude } : null) };
  return contextForPlan(eq.place, { available, exclude });
}

/**
 * A workout fitted to a context: exercises that can be done there stay as they are; each other
 * one becomes the best fit for the same movement slot (never an avoided exercise or one already
 * in the workout), keeping its sets, reps, effort and rest. When nothing fits, it is left out.
 */
export function fitSession(s: PlanSession, ctx: EquipmentContext, lookup: ExerciseLookup, avoid: ReadonlySet<string> = new Set()): PlanSession {
  if (s.exercises.every((e) => allowedIn(e.exerciseId, ctx, lookup) && !avoid.has(e.exerciseId))) return s;
  const used = new Set(s.exercises.map((e) => e.exerciseId));
  const exercises: PlanSession['exercises'] = [];
  for (const e of s.exercises) {
    if (allowedIn(e.exerciseId, ctx, lookup) && !avoid.has(e.exerciseId)) {
      exercises.push(e);
      continue;
    }
    const next = slotCandidates(e.slot, ctx, lookup, { exclude: new Set([...avoid, ...used]) })[0];
    if (!next) continue;
    used.add(next);
    const timed = (id: string) => {
      const m = lookup(id)?.metric;
      return m === 'duration' || m === 'distance_duration' || m === 'weight_duration';
    };
    // A rep exercise swapped for a timed hold (or back) takes the other way of counting.
    const swapKind = timed(next) !== timed(e.exerciseId);
    exercises.push({
      ...e,
      exerciseId: next,
      ...(swapKind && timed(next) ? { repMin: null, repMax: null, rir: null, durationSec: e.durationSec ?? 45 } : null),
      ...(swapKind && !timed(next) ? { repMin: e.repMin ?? 8, repMax: e.repMax ?? 12, durationSec: null } : null),
    });
  }
  return { ...s, exercises };
}
