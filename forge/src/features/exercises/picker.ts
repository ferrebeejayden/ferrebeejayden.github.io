import { router } from 'expo-router';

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
    },
  });
}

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
