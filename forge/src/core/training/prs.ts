import { e1rm } from './e1rm';
import { effectiveLoadKg, resolvedRir, sideMultiplier, type LoadContext } from './load';
import type { LoadType, SetType, TrackingMetric } from '../types';

export type PrKind = 'weight' | 'e1rm' | 'reps_at_weight' | 'set_volume' | 'session_volume' | 'reps' | 'duration' | 'distance';

export const PR_LABELS: Record<PrKind, string> = {
  weight: 'Heaviest weight',
  e1rm: 'Best est. 1RM',
  reps_at_weight: 'Most reps at weight',
  set_volume: 'Best set volume',
  session_volume: 'Best session volume',
  reps: 'Most reps',
  duration: 'Longest duration',
  distance: 'Longest distance',
};

export interface PrSet {
  id: string;
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  rir?: number | null;
  rpe?: number | null;
  durationSec?: number | null;
  distanceM?: number | null;
  completed: boolean;
  /**
   * Per-set load context (bodyweight on that day, unilateral side, machine base weight).
   * Merged over the shared context, so prior sets are judged with their own bodyweight.
   */
  ctx?: LoadContext;
}

export interface PrHit {
  kind: PrKind;
  setId: string | null;
  value: number;
  weightKg: number | null;
  reps: number | null;
  previous: number | null;
}

const eligible = (s: PrSet) => s.completed && s.setType !== 'warmup';

/**
 * Detects PRs in `current` sets of one exercise against all `prior` sets of the same
 * exercise (and same load type — different measurement methods aren't comparable).
 * Returns at most one hit per kind (the best set). No PRs on the first-ever session.
 */
export function detectPrs(current: PrSet[], prior: PrSet[], metric: TrackingMetric, loadType: LoadType, ctx: LoadContext = {}): PrHit[] {
  const cur = current.filter(eligible);
  const old = prior.filter(eligible);
  if (!cur.length || !old.length) return [];
  const ctxOf = (s: PrSet): LoadContext => (s.ctx ? { ...ctx, ...s.ctx } : ctx);
  const loadOf = (s: PrSet) => effectiveLoadKg(s.weightKg, loadType, ctxOf(s));
  const hits: PrHit[] = [];
  const best = <T>(arr: T[], f: (x: T) => number) => arr.reduce<{ x: T | null; v: number }>((acc, x) => (f(x) > acc.v ? { x, v: f(x) } : acc), { x: null, v: -Infinity });

  if (metric === 'weight_reps' || metric === 'weight_duration' || metric === 'weight_distance') {
    const comparable = loadType !== 'none';
    if (comparable && metric === 'weight_reps') {
      const withReps = (s: PrSet) => (s.reps ?? 0) > 0;
      const wCur = cur.filter(withReps);
      const wOld = old.filter(withReps);
      // Assisted: less assistance = harder, so "weight" PR means lower entered weight.
      const sign = loadType === 'assisted' ? -1 : 1;
      const bw = best(wCur, (s) => sign * (s.weightKg ?? 0));
      const bwOld = best(wOld, (s) => sign * (s.weightKg ?? 0));
      if (bw.x && bwOld.x && bw.v > bwOld.v + 1e-6) {
        hits.push({ kind: 'weight', setId: bw.x.id, value: bw.x.weightKg ?? 0, weightKg: bw.x.weightKg, reps: bw.x.reps, previous: bwOld.x.weightKg });
      }
      // Unknown load (e.g. bodyweight movement with no bodyweight on record) never sets a record.
      const est = (s: PrSet) => e1rm(loadOf(s) ?? 0, s.reps ?? 0, resolvedRir(s));
      const be = best(wCur, est);
      const beOld = best(wOld, est);
      if (be.x && beOld.v > 0 && be.v > beOld.v * 1.0005) {
        hits.push({ kind: 'e1rm', setId: be.x.id, value: be.v, weightKg: be.x.weightKg, reps: be.x.reps, previous: beOld.v });
      }
      // Most reps at a weight: more reps than any prior set at >= this (comparable) weight.
      let repHit: PrHit | null = null;
      for (const s of wCur) {
        const w = sign * (s.weightKg ?? 0);
        const priorAtOrAbove = wOld.filter((p) => sign * (p.weightKg ?? 0) >= w - 1e-6);
        if (!priorAtOrAbove.length) continue;
        const maxPrior = Math.max(...priorAtOrAbove.map((p) => p.reps ?? 0));
        if ((s.reps ?? 0) > maxPrior && (!repHit || (s.reps ?? 0) - maxPrior > repHit.value - (repHit.previous ?? 0))) {
          repHit = { kind: 'reps_at_weight', setId: s.id, value: s.reps ?? 0, weightKg: s.weightKg, reps: s.reps, previous: maxPrior };
        }
      }
      if (repHit) hits.push(repHit);
      const vol = (s: PrSet) => (loadOf(s) ?? 0) * (s.reps ?? 0) * sideMultiplier(ctxOf(s));
      const bv = best(wCur, vol);
      const bvOld = best(wOld, vol);
      if (bv.x && bvOld.v > 0 && bv.v > bvOld.v + 1e-6) hits.push({ kind: 'set_volume', setId: bv.x.id, value: bv.v, weightKg: bv.x.weightKg, reps: bv.x.reps, previous: bvOld.v });
    }
  }
  if (metric === 'reps_only' || (metric === 'weight_reps' && loadType === 'none')) {
    const br = best(cur, (s) => s.reps ?? 0);
    const brOld = best(old, (s) => s.reps ?? 0);
    if (br.x && br.v > brOld.v) hits.push({ kind: 'reps', setId: br.x.id, value: br.v, weightKg: null, reps: br.x.reps, previous: brOld.v });
  }
  if (metric === 'duration' || metric === 'weight_duration' || metric === 'distance_duration') {
    const bd = best(cur, (s) => s.durationSec ?? 0);
    const bdOld = best(old, (s) => s.durationSec ?? 0);
    if (metric !== 'distance_duration' && bd.x && bd.v > 0 && bd.v > bdOld.v) hits.push({ kind: 'duration', setId: bd.x.id, value: bd.v, weightKg: bd.x.weightKg, reps: null, previous: bdOld.v });
  }
  if (metric === 'distance_duration' || metric === 'weight_distance') {
    const bd = best(cur, (s) => s.distanceM ?? 0);
    const bdOld = best(old, (s) => s.distanceM ?? 0);
    if (bd.x && bd.v > 0 && bd.v > bdOld.v) hits.push({ kind: 'distance', setId: bd.x.id, value: bd.v, weightKg: bd.x.weightKg, reps: null, previous: bdOld.v });
  }
  return hits;
}

/** Session-volume PR for one exercise given previous per-session volumes. */
export function detectSessionVolumePr(currentVolumeKg: number, previousSessionVolumes: number[]): PrHit | null {
  if (!previousSessionVolumes.length || currentVolumeKg <= 0) return null;
  const prev = Math.max(...previousSessionVolumes);
  return currentVolumeKg > prev + 1e-6 ? { kind: 'session_volume', setId: null, value: currentVolumeKg, weightKg: null, reps: null, previous: prev } : null;
}
