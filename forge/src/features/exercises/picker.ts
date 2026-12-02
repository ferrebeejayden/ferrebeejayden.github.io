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
  /** Exercise being replaced (alternatives are suggested first). */
  replacing?: string | null;
  onPick: (r: PickResult) => void;
}

let pending: PickRequest | null = null;

export function openExercisePicker(req: PickRequest) {
  pending = req;
  router.push({ pathname: '/exercises/pick', params: { multi: req.multi ? '1' : '0', replacing: req.replacing ?? '', title: req.title ?? '' } });
}

export function resolvePick(r: PickResult) {
  const p = pending;
  pending = null;
  p?.onPick(r);
}

export const hasPendingPick = () => !!pending;
