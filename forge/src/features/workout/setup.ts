/**
 * Which machine-setup fields the Setup sheet shows first for an exercise (pure). A cable
 * pushdown needs the cable height and the handle, a chest press the seat and backrest, a bench
 * press the bench angle and the safety stops: those are shown as fields straight away, and the
 * rest stay one tap away as "+ …" chips. Fields that already have a value are always shown.
 */
import type { EquipmentType, LoadType } from '@/core/types';

/** Keys of `SETTING_FIELDS` (db/repos/gyms), most useful first, per kind of equipment. */
const BY_EQUIPMENT: Partial<Record<EquipmentType, string[]>> = {
  cable: ['cable_height', 'attachment', 'grip', 'start'],
  machine_selectorized: ['seat', 'backrest', 'chest_pad', 'pad', 'start'],
  machine_plate: ['seat', 'backrest', 'chest_pad', 'pad', 'start'],
  hammer_strength: ['seat', 'backrest', 'chest_pad', 'start'],
  mts: ['seat', 'backrest', 'chest_pad', 'start'],
  assisted_machine: ['pad', 'grip', 'start'],
  smith_machine: ['bench_angle', 'safety', 'start', 'feet'],
  sled: ['backrest', 'feet', 'safety', 'start'],
  barbell: ['bench_angle', 'safety', 'grip'],
  ez_bar: ['bench_angle', 'grip'],
  trap_bar: ['grip', 'feet'],
  dumbbell: ['bench_angle', 'seat'],
  landmine: ['attachment', 'feet'],
  band: ['attachment', 'start'],
  suspension: ['start', 'feet'],
  cardio_machine: ['seat', 'start'],
};

/** The original first six, for equipment with no better guess (and exercises without equipment). */
const DEFAULT_KEYS = ['seat', 'backrest', 'bench_angle', 'chest_pad', 'pad', 'safety'];

/**
 * Fields to show as inputs (in order) and the rest to offer as chips. `all` is every known key in
 * its usual order; `filled` are keys with a value already (kept, in the order given, custom keys too).
 */
export function setupFields(o: { equipment: EquipmentType | null | undefined; loadType: LoadType; filled: string[]; all: string[] }): { fields: string[]; more: string[] } {
  const known = new Set(o.all);
  const guess = (o.equipment && BY_EQUIPMENT[o.equipment]) || (o.loadType === 'stack' ? BY_EQUIPMENT.machine_selectorized! : DEFAULT_KEYS);
  const fields = [...new Set([...o.filled, ...guess.filter((k) => known.has(k))])];
  const more = o.all.filter((k) => !fields.includes(k));
  return { fields, more };
}

/** The setup as it is saved: trimmed values, empty ones left out. */
export function cleanSetup(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values)
      .map(([k, v]) => [k, (v ?? '').trim()] as const)
      .filter(([, v]) => v),
  );
}
