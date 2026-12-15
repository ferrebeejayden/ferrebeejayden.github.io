/**
 * Specific equipment (1.5.1): the pieces of kit people actually check for ("is there a leg
 * press?", "do I have an adjustable bench?"), on top of the broad equipment kinds.
 *
 * A key is either an equipment kind that already is one piece of kit (barbell, dumbbells, Smith
 * machine, cable station, assisted pull-up machine) or an item finer than a kind (a leg press is
 * one of many plate-loaded machines). Gyms keep the keys they don't have in their existing
 * "not available here" list (`gyms.unavailable_json`), so there is one equipment system: older
 * versions read the kinds and ignore the item keys.
 *
 * Pure: no database, no React. `blocks` decides from an exercise's library facts whether it
 * needs a piece of kit; screens and engines pass the exercises in.
 */
import { EQUIPMENT, type EquipmentType, type MovementPattern, type MuscleId } from '../types';

/** Items finer than an equipment kind. */
export const EQUIPMENT_ITEMS = ['adjustable_bench', 'leg_press', 'hack_squat', 'pec_deck', 'leg_curl_machine', 'leg_extension_machine', 'plate_chest_press', 'pullup_bar'] as const;
export type EquipmentItem = (typeof EQUIPMENT_ITEMS)[number];

/** Something a place can have or lack: an equipment kind or a specific item. */
export type EquipmentKey = EquipmentType | EquipmentItem;

/**
 * The specific equipment offered in the plan builder, the gym page and per-day choices, in the
 * order people think of it: free weights first, then stations and machines.
 */
export const SPECIFIC_EQUIPMENT: readonly EquipmentKey[] = [
  'barbell',
  'dumbbell',
  'adjustable_bench',
  'cable',
  'smith_machine',
  'leg_press',
  'hack_squat',
  'leg_curl_machine',
  'leg_extension_machine',
  'pec_deck',
  'plate_chest_press',
  'assisted_machine',
];

export const SPECIFIC_EQUIPMENT_LABELS: Readonly<Record<string, string>> = {
  barbell: 'Barbells',
  dumbbell: 'Dumbbells',
  adjustable_bench: 'Adjustable bench',
  cable: 'Cable station',
  smith_machine: 'Smith machine',
  leg_press: 'Leg press',
  hack_squat: 'Hack squat',
  leg_curl_machine: 'Leg curl machine',
  leg_extension_machine: 'Leg extension machine',
  pec_deck: 'Pec deck',
  plate_chest_press: 'Plate-loaded chest press',
  assisted_machine: 'Assisted pull-up machine',
  pullup_bar: 'Pull-up bar',
};

/** A label for any key (specific equipment first, then the kind's own label). */
export function equipmentKeyLabel(k: string, kindLabels: Partial<Record<EquipmentType, string>> = {}): string {
  return SPECIFIC_EQUIPMENT_LABELS[k] ?? kindLabels[k as EquipmentType] ?? k.replace(/_/g, ' ');
}

const KINDS = new Set<string>(EQUIPMENT);
const ITEMS = new Set<string>(EQUIPMENT_ITEMS);

export const isEquipmentItem = (k: unknown): k is EquipmentItem => typeof k === 'string' && ITEMS.has(k);
export const isEquipmentKind = (k: unknown): k is EquipmentType => typeof k === 'string' && KINDS.has(k);
export const isEquipmentKey = (k: unknown): k is EquipmentKey => isEquipmentKind(k) || isEquipmentItem(k);

/** Only known keys, once each, in a stable order; bodyweight is always there so never "missing". */
export function cleanKeys(raw: unknown): EquipmentKey[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set(raw.filter((k): k is EquipmentKey => isEquipmentKey(k) && k !== 'bodyweight'));
  return [...EQUIPMENT.filter((k) => set.has(k)), ...EQUIPMENT_ITEMS.filter((k) => set.has(k))];
}

/** The kinds and the items of a list of keys. */
export function splitKeys(keys: Iterable<string>): { kinds: EquipmentType[]; items: EquipmentItem[] } {
  const kinds: EquipmentType[] = [];
  const items: EquipmentItem[] = [];
  for (const k of keys) {
    if (isEquipmentKind(k) && k !== 'bodyweight') kinds.push(k);
    else if (isEquipmentItem(k)) items.push(k);
  }
  return { kinds: [...new Set(kinds)], items: [...new Set(items)] };
}

/** What `blocks` needs to know about an exercise (a library entry or a custom exercise). */
export interface ItemFacts {
  id: string;
  equipment: EquipmentType;
  pattern: MovementPattern;
  primary?: readonly MuscleId[];
  /** Library family (custom exercises: the built-in they are based on, if any). */
  family?: string | null;
}

const MACHINES = new Set<EquipmentType>(['machine_selectorized', 'machine_plate', 'hammer_strength', 'mts']);
const FREE = new Set<EquipmentType>(['barbell', 'dumbbell', 'ez_bar', 'kettlebell']);
const PRESSES = new Set<MovementPattern>(['horizontal_push', 'incline_push', 'decline_push']);
const FLY_FAMILIES = new Set(['chest-fly', 'incline-fly', 'decline-fly', 'rear-delt-fly']);
/** Free-weight movements done lying, sitting or chest-down on a bench. */
const BENCH_FAMILIES = new Set([
  'bench-press',
  'incline-press',
  'decline-press',
  'close-grip-bench-press',
  'chest-fly',
  'incline-fly',
  'decline-fly',
  'pullover',
  'chest-supported-row',
  'seal-row',
  'incline-curl',
  'preacher-curl',
  'spider-curl',
  'skull-crusher',
  'jm-press',
  'tate-press',
  'hip-thrust',
]);
/** Seated or lying variants in families that are otherwise done standing. */
const BENCH_IDS = new Set(['shoulder-press-dumbbell', 'shoulder-press-dumbbell-neutral-grip', 'shoulder-press-barbell-seated', 'arnold-press', 'rear-delt-fly-dumbbell-chest-supported', 'lateral-raise-dumbbell-lying']);

/** Bodyweight and band movements done hanging from a bar (a home place may not have one). */
const BAR_FAMILIES = new Set(['pull-up', 'chin-up', 'muscle-up', 'front-lever', 'dead-hang', 'windshield-wiper', 'skin-the-cat']);

/** Whether an exercise needs this key (an item or a kind). */
export function blocks(key: EquipmentKey, e: ItemFacts): boolean {
  const family = e.family ?? null;
  switch (key) {
    case 'adjustable_bench':
      return FREE.has(e.equipment) && ((!!family && BENCH_FAMILIES.has(family)) || BENCH_IDS.has(e.id));
    case 'leg_press':
      return family === 'leg-press' || (family === 'leg-press-calf-raise' && !/hack-squat/.test(e.id));
    case 'hack_squat':
      return (family === 'hack-squat' && e.equipment !== 'barbell') || (family === 'leg-press-calf-raise' && /hack-squat/.test(e.id));
    case 'pec_deck':
      return MACHINES.has(e.equipment) && (e.pattern === 'chest_fly' || e.pattern === 'rear_delt_fly' || (!!family && FLY_FAMILIES.has(family)));
    case 'leg_curl_machine':
      return e.pattern === 'knee_flexion' && MACHINES.has(e.equipment);
    case 'leg_extension_machine':
      return e.pattern === 'knee_extension' && MACHINES.has(e.equipment);
    case 'pullup_bar':
      return (e.equipment === 'bodyweight' || e.equipment === 'band') && ((!!family && BAR_FAMILIES.has(family)) || /hanging|toes-to-bar/.test(e.id));
    case 'plate_chest_press':
      return PRESSES.has(e.pattern) && (e.equipment === 'machine_plate' || e.equipment === 'hammer_strength') && (!e.primary || e.primary.includes('chest'));
    default:
      return key !== 'bodyweight' && e.equipment === key;
  }
}

/** The missing keys an exercise needs (empty: it can be done here). */
export function missingFor(e: ItemFacts, missing: Iterable<EquipmentKey>): EquipmentKey[] {
  const out: EquipmentKey[] = [];
  for (const k of missing) if (blocks(k, e)) out.push(k);
  return out;
}

/** Whether an exercise can be done without any of the missing keys. */
export function canDoWithout(e: ItemFacts, missing: Iterable<EquipmentKey>): boolean {
  for (const k of missing) if (blocks(k, e)) return false;
  return true;
}

/** Ids of the exercises that need a missing item (kinds are left to the equipment filter). */
export function exercisesNeedingItems(missing: Iterable<string>, exercises: Iterable<ItemFacts>): Set<string> {
  const items = splitKeys(missing).items;
  const out = new Set<string>();
  if (!items.length) return out;
  for (const e of exercises) if (items.some((k) => blocks(k, e))) out.add(e.id);
  return out;
}
