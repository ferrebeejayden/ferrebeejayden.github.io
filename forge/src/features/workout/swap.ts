/**
 * Swapping an exercise during a workout: which exercises to offer first, "Also change <saved
 * workout>" (the saved workout's exercise in the same place, its settings kept, as the builder's
 * own swap does), and the record of which place each logged exercise filled, so "Update a saved
 * workout" on the summary puts a swap back in its place instead of adding one exercise and
 * skipping another.
 *
 * History is never moved: logged sets stay with the exercise they were done on, and records,
 * ranks and previous numbers stay per exercise.
 */
import { loadsComparable, swapExercise } from '@/core/training/builderSlots';
import type { DraftExercise, WorkoutDraft } from '@/core/workout';
import { hasDb } from '@/db/driver';
import { kvGet, kvSet } from '@/db/helpers';
import { getEffectiveExercise, getExercise } from '@/db/repos/exercises';
import { getTemplate, saveTemplate, type Template } from '@/db/repos/templates';
import { slotOfExercise } from '@/features/builder/data';

/** Exercises to offer first when swapping: the saved workout's own alternatives, then the one planned here. */
export function preferredSwaps(e: Pick<DraftExercise, 'exerciseId' | 'alternatives' | 'replaces'>): string[] {
  const ids = [...(e.alternatives ?? []), ...(e.replaces ? [e.replaces.exerciseId] : [])];
  return [...new Set(ids)].filter((id) => id !== e.exerciseId);
}

/** The saved workout a swap can also change, when the exercise came from one that still exists. */
export function savedWorkoutFor(d: Pick<WorkoutDraft, 'templateId'> | null | undefined, e: Pick<DraftExercise, 'templateExerciseId'>): { id: string; name: string } | null {
  if (!d?.templateId || !e.templateExerciseId || !hasDb()) return null;
  const t = getTemplate(d.templateId);
  if (!t || !t.exercises.some((x) => x.id === e.templateExerciseId)) return null;
  return { id: t.id, name: t.name };
}

export interface SavedWorkoutSwap {
  templateId: string;
  /** The saved workout's name ("Push A"). */
  name: string;
  /** The saved workout before the change, for undo. */
  before: Template;
}

/**
 * Changes the saved workout's exercise in this place to `exerciseId`: sets, rep ranges, effort,
 * rest, notes, tempo, superset and movement slot stay; the machine and weight method belonged to
 * the old exercise and clear, and so do planned weights unless the lift is comparable: the same
 * equipment and the same family, or the same movement done the same way (`loadsComparable`, the
 * same rule as the workout builder). The replaced exercise becomes one of the place's alternatives,
 * so swapping back later is one tap.
 */
export function swapInSavedWorkout(templateId: string, templateExerciseId: string, exerciseId: string): SavedWorkoutSwap | null {
  const t = getTemplate(templateId);
  const ex = getEffectiveExercise(exerciseId);
  const at = t?.exercises.findIndex((e) => e.id === templateExerciseId) ?? -1;
  if (!t || !ex || at < 0) return null;
  const te = t.exercises[at]!;
  if (te.exerciseId === exerciseId) return null;
  // Planned weights stay only for a like-for-like lift on the same equipment (not press → fly).
  const keepWeights = loadsComparable(getExercise(te.exerciseId), ex);
  const swapped = swapExercise(te, exerciseId, ex.name, { clearWeights: !keepWeights, unilateral: ex.unilateral });
  const next = {
    ...swapped,
    slot: swapped.slot ?? slotOfExercise(exerciseId),
    alternatives: [...new Set([...swapped.alternatives, te.exerciseId])].filter((a) => a !== exerciseId),
  };
  const exercises = [...t.exercises];
  exercises[at] = next;
  saveTemplate({ ...t, exercises });
  return { templateId: t.id, name: t.name, before: t };
}

/** Puts a saved workout back as it was before "Also change". */
export function restoreSavedWorkout(before: Template): void {
  if (getTemplate(before.id)) saveTemplate(before);
}

// ───────────── Places filled in a finished workout ─────────────

const slotsKey = (sessionId: string) => `workout.slots.${sessionId}`;

export interface SessionSlots {
  templateId: string;
  /** exercise_log id → the saved workout's exercise (template_exercises.id) it was done in place of or as. */
  slots: Record<string, string>;
}

/**
 * Remembers which place of the saved workout each logged exercise filled, for workouts with a
 * swap in them (nothing is stored otherwise: matching by exercise is enough then).
 */
export function recordSessionSlots(sessionId: string, d: WorkoutDraft): void {
  if (!hasDb() || !d.templateId || !d.exercises.some((e) => e.replaces)) return;
  const slots: Record<string, string> = {};
  for (const e of d.exercises) if (e.templateExerciseId && e.sets.some((s) => s.completed)) slots[e.id] = e.templateExerciseId;
  if (Object.keys(slots).length) kvSet(slotsKey(sessionId), { templateId: d.templateId, slots } satisfies SessionSlots);
}

/** The places recorded for a finished workout, if it had a swap in it. */
export function sessionSlots(sessionId: string): SessionSlots | null {
  if (!hasDb()) return null;
  const v = kvGet<SessionSlots | null>(slotsKey(sessionId), null);
  return v && typeof v === 'object' && v.slots && typeof v.slots === 'object' ? v : null;
}
