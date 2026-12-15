/**
 * Specific equipment applied to the bundled exercise library (1.5.1): which exercises need a
 * missing item (a leg press, a pec deck, an adjustable bench…), and the context one workout is
 * resolved in at its own place. Pure: the bundled library only, no database, no React.
 */
import { contextForDay, gymDayEquipment, placeEquipment, type DayEquipment } from '@/core/training/dayEquipment';
import { exercisesNeedingItems, splitKeys, type EquipmentKey } from '@/core/training/equipmentItems';
import type { EquipmentContext } from '@/core/training/planResolve';
import { EQUIPMENT_PLAN_LABELS, type PlanEquipment } from '@/core/training/planTypes';
import type { EquipmentFocus } from '@/core/training/slots';
// The library itself, built on first use: not the '@/data/exercises' index, which builds all of
// it when imported. This module is on the start-up path (plan hooks → builder answers), and
// building the library there cost Home about 100 ms on a mid-range phone.
import { exerciseLibrary } from '@/data/exercises/library';

const cache = new Map<string, ReadonlySet<string>>();
const NONE: ReadonlySet<string> = new Set();

/** Library exercises that need one of the missing items (kinds are handled by `available`). */
export function itemExclusions(missing: readonly string[] | null | undefined): ReadonlySet<string> {
  const { items } = splitKeys(missing ?? []);
  if (!items.length) return NONE;
  const key = [...items].sort().join(',');
  let set = cache.get(key);
  if (!set) {
    set = exercisesNeedingItems(items, exerciseLibrary());
    cache.set(key, set);
  }
  return set;
}

/** The context one workout is resolved in at its own place (a gym keeps the plan's machine or free-weight preference). */
export function dayContext(eq: DayEquipment, focus: EquipmentFocus | null = null): EquipmentContext {
  return contextForDay(eq, { focus: eq.place === 'gym' ? focus : null, exclude: itemExclusions(eq.missing) });
}

/** A session's own context when it is trained somewhere else, else the plan's. */
export function sessionContext(s: { equipment?: DayEquipment | null }, planCtx: EquipmentContext): EquipmentContext {
  if (!s.equipment) return planCtx;
  const focus = planCtx.focus && ['machines', 'free_weights', 'cables'].includes(planCtx.focus) ? planCtx.focus : null;
  return dayContext(s.equipment, focus);
}

const PLACE_HINTS: Record<Exclude<PlanEquipment, 'gym'>, string> = {
  machines: 'Machines and cables only',
  home_dumbbell: 'Dumbbells and a bench',
  minimal: 'A pair of dumbbells, a kettlebell or bands',
  bodyweight: 'No equipment',
};
const PLACE_ICONS = { machines: 'construct-outline', home_dumbbell: 'home-outline', minimal: 'barbell-outline', bodyweight: 'body-outline' } as const;

/** "Where do you train this workout?" choices, as option values: "plan", "gym:<id>" or "place:<place>". */
export function dayEquipmentOptions(
  gyms: readonly { id: string; name: string; missing: readonly EquipmentKey[] }[],
  planPlace: PlanEquipment,
): { value: string; eq: DayEquipment | null; label: string; hint: string; icon: 'business-outline' | 'calendar-outline' | (typeof PLACE_ICONS)[keyof typeof PLACE_ICONS] }[] {
  const out: ReturnType<typeof dayEquipmentOptions> = [{ value: 'plan', eq: null, label: 'With the rest of the plan', hint: EQUIPMENT_PLAN_LABELS[planPlace], icon: 'calendar-outline' }];
  for (const g of gyms) {
    const eq = gymDayEquipment(g, g.missing);
    out.push({
      value: `gym:${g.id}`,
      eq,
      label: g.name,
      hint: g.missing.length ? `Your gym profile · ${g.missing.length} thing${g.missing.length === 1 ? '' : 's'} marked as not there` : 'Your gym profile',
      icon: 'business-outline',
    });
  }
  for (const p of ['home_dumbbell', 'minimal', 'bodyweight', 'machines'] as const) {
    if (p === planPlace) continue;
    out.push({ value: `place:${p}`, eq: placeEquipment(p), label: EQUIPMENT_PLAN_LABELS[p], hint: PLACE_HINTS[p], icon: PLACE_ICONS[p] });
  }
  return out;
}
