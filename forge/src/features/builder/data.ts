/**
 * Database reads the workout builder needs: library lookups for movement slots, new exercises
 * prescribed from the workout defaults, the user's machines and their saved setup, and the last
 * time each exercise was done (shown next to the targets, never mixed with them).
 */
import { newExercise, prescriptionFor, topPastSet, type BuilderDefaults, type PastSet } from '@/core/training/builder';
import { exerciseForSlot } from '@/core/training/builderSlots';
import { getSlot, slotForExercise, type MovementSlot } from '@/core/training/slots';
import type { EquipmentType } from '@/core/types';
import { exerciseIndex, getEffectiveExercise, getExercises } from '@/db/repos/exercises';
import { getEquipment, listEquipment, listGyms, machineSettings, saveEquipmentSettings, settingLabel, type Equipment } from '@/db/repos/gyms';
import { previousPerformance } from '@/db/repos/sessions';
import type { TemplateExercise } from '@/db/repos/templates';
import { exerciseSetup } from '@/features/workout/build';
import { cleanSetup } from '@/features/workout/setup';

/** Equipment of a visible library or custom exercise (null for archived or unknown IDs). */
export function equipmentLookup(): (id: string) => EquipmentType | null {
  const map = new Map(exerciseIndex().map((i) => [i.id, i.equipment]));
  return (id) => map.get(id) ?? null;
}

/** The movement slot an exercise most naturally fills. */
export function slotOfExercise(exerciseId: string): string | null {
  const e = getExercises([exerciseId]).get(exerciseId);
  return e ? slotForExercise(e) : null;
}

/** A new exercise for the workout, prescribed from the workout defaults, its slot and the library. */
export function exerciseFromLibrary(exerciseId: string, defaults: BuilderDefaults | null | undefined, slotId?: string | null): TemplateExercise | null {
  const e = getEffectiveExercise(exerciseId);
  if (!e) return null;
  const slot = getSlot(slotId ?? slotForExercise(e));
  const p = prescriptionFor(defaults, slot, {
    repMin: e.prefs?.rep_min ?? e.repMin,
    repMax: e.prefs?.rep_max ?? e.repMax,
    restSec: e.prefs?.rest_sec ?? null,
    compound: e.mechanic === 'compound',
  });
  if (e.prefs?.target_rir != null && defaults?.targetRir == null) p.targetRir = e.prefs.target_rir;
  return newExercise({ exerciseId, name: e.name, unilateral: e.unilateral, slot: slot?.id ?? null, progression: e.prefs?.progression ?? 'double' }, p);
}

/** A new exercise for a movement category, shaped like the category's first exercise when there is one. */
export function exerciseForSlotPick(exerciseId: string, slot: MovementSlot, like: TemplateExercise | null, defaults: BuilderDefaults | null | undefined): TemplateExercise | null {
  const e = getEffectiveExercise(exerciseId);
  if (!e) return null;
  if (like) return exerciseForSlot(exerciseId, e.name, slot, like, { unilateral: e.unilateral });
  return exerciseFromLibrary(exerciseId, defaults, slot.id);
}

export interface LastPerformance {
  sets: (PastSet & { rir: number | null })[];
  top: PastSet | null;
  at: number;
  /** Same machine, same gym, or another machine/gym than the one planned. */
  match: string;
}

/** The last completed sets of an exercise (on the planned machine when there is one). */
export function lastPerformance(exerciseId: string, equipmentId: string | null | undefined, gymId: string | null): LastPerformance | null {
  const p = previousPerformance(exerciseId, gymId, undefined, equipmentId ?? null);
  if (!p) return null;
  const sets = p.sets.map((s) => ({ setType: s.set_type, weightKg: s.weight_kg, reps: s.reps, rir: s.rir }));
  return { sets, top: topPastSet(sets), at: p.performedAt, match: p.match };
}

export interface Machine extends Equipment {
  gymName: string | null;
}

/** The user's machines, grouped by gym (the active gym first). */
export function listMachines(activeGymId: string | null): Machine[] {
  const gyms = new Map(listGyms().map((g) => [g.id, g.name]));
  return listEquipment()
    .map((e) => ({ ...e, gymName: e.gym_id ? (gyms.get(e.gym_id) ?? null) : null }))
    .sort((a, b) => Number(b.gym_id === activeGymId) - Number(a.gym_id === activeGymId) || (a.gymName ?? '').localeCompare(b.gymName ?? '') || a.name.localeCompare(b.name));
}

/** A machine that still exists (deleted machines are shown as missing). */
export function machineById(id: string | null | undefined): Machine | null {
  if (!id) return null;
  const e = getEquipment(id) as (Equipment & { deleted_at?: number | null }) | null;
  if (!e || e.deleted_at) return null;
  const gym = e.gym_id ? listGyms().find((g) => g.id === e.gym_id) : null;
  return { ...e, gymName: gym?.name ?? null };
}

/** The machine's last saved setup for this exercise, as "Seat height 4 · Backrest 3". */
export function machineSetup(exerciseId: string, m: Machine): { label: string; value: string }[] {
  const values = machineSettings(exerciseId, m.id, m.gym_id) ?? {};
  return Object.entries(values)
    .filter(([, v]) => v != null && String(v).trim() !== '')
    .map(([k, v]) => ({ label: settingLabel(k), value: String(v) }));
}

/** The Setup tab's machine setup for an exercise at a gym (see builderSetup). */
export interface BuilderSetup {
  /** The machine a workout at this gym uses for it (the planned one when it is there). */
  equipmentId: string | null;
  equipmentName: string | null;
  values: Record<string, string>;
  notes: string | null;
}

/**
 * The machine setup the builder's Setup tab shows for an exercise at a gym: exactly what a
 * workout there starts with (features/workout/build exerciseSetup), so what is typed in the
 * builder is what the workout shows. `planned` is the machine chosen in the saved workout.
 */
export function builderSetup(exerciseId: string, gymId: string | null, planned: string | null | undefined): BuilderSetup {
  const s = exerciseSetup(exerciseId, gymId, planned);
  return { equipmentId: s.equipment?.id ?? null, equipmentName: s.equipment?.name ?? null, values: { ...s.values }, notes: s.notes };
}

/**
 * Saves the Setup tab into the per-gym setup the active workout reads and writes
 * (equipment_settings), for the machine a workout at that gym would use. Each gym keeps its own.
 */
export function saveBuilderSetup(exerciseId: string, gymId: string | null, planned: string | null | undefined, setup: { values: Record<string, string>; notes: string | null }): void {
  const s = exerciseSetup(exerciseId, gymId, planned);
  saveEquipmentSettings(exerciseId, gymId, { values: cleanSetup(setup.values), notes: setup.notes?.trim() || null, equipmentId: s.equipment?.id ?? null });
}
