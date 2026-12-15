import { router } from 'expo-router';

import type { DayEquipment } from '@/core/training/dayEquipment';

/**
 * Exercise picker bridge: callers register a callback, then open the picker route.
 * The picker calls back with the chosen ids (single or multi) and closes itself.
 */
export interface PickResult {
  ids: string[];
  superset: boolean;
}
export interface PickRequest {
  multi?: boolean;
  title?: string;
  /** Exercise being replaced (its substitutes are suggested first, by tier, with reasons). */
  replacing?: string | null;
  /** Exercises to show first ("From your workout"): the saved workout's own alternatives. */
  preferred?: readonly string[] | null;
  /** Gym whose unavailable equipment is left out of the suggestions (default: your active gym). */
  gymId?: string | null;
  /**
   * 1.5.1: the saved workout being swapped in, so its own place ("Home dumbbells" on Saturday)
   * decides what is suggested. From an active workout the picker finds it by itself.
   */
  templateId?: string | null;
  /** 1.5.1: a plan workout's place, when there is no saved workout yet (the plan builder). */
  equipment?: DayEquipment | null;
  onPick: (r: PickResult) => void;
}

let pending: PickRequest | null = null;

export function openExercisePicker(req: PickRequest) {
  pending = req;
  router.push({
    pathname: '/exercises/pick',
    params: {
      multi: req.multi ? '1' : '0',
      replacing: req.replacing ?? '',
      title: req.title ?? '',
      ...(req.preferred?.length ? { preferred: req.preferred.join(',') } : null),
      ...(req.gymId ? { gym: req.gymId } : null),
      ...(req.templateId ? { tpl: req.templateId } : null),
    },
  });
}

/** The open request's workout place (undefined: none given). */
export const pendingPickEquipment = (): DayEquipment | null | undefined => pending?.equipment;

export function resolvePick(r: PickResult) {
  const p = pending;
  pending = null;
  p?.onPick(r);
}

export const hasPendingPick = () => !!pending;

let created: string | null = null;

/** Called by the exercise editor when it was opened from the picker ("New") and saved. */
export function notifyExerciseCreated(id: string) {
  created = id;
}

/** The exercise created from the picker since the last call, if any (read once). */
export function takeCreatedExercise(): string | null {
  const id = created;
  created = null;
  return id;
}
