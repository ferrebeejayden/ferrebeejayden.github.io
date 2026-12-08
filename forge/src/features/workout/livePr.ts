/**
 * The live record marker (pure, no React, no database): which completed sets of an exercise in
 * the workout in progress beat every earlier set, so the set row can show a small trophy as you
 * log. It is the same detection the saved workout's records use (core/training/prs detectPrs,
 * against the same history: db/repos/records priorRecordSets), limited to the kinds that need no
 * load context, so a marker never promises a record the summary won't show:
 *
 *  - heaviest weight, and most reps at a weight (what you typed; assisted: less assistance);
 *  - best estimated 1RM for loads typed as the total (barbell total, machine stack);
 *  - most reps (bodyweight and reps-only exercises), longest time, longest distance.
 *
 * Left out live (still detected when the workout is saved): set and session volume and the 1RM
 * of per-side, dumbbell and bodyweight loads (they depend on bar, bodyweight or side), and
 * exercises logged per side (L / R reps).
 */
import { detectPrs, PR_ORDER, PR_SHORT, type PrKind, type PrSet } from '@/core/training/prs';
import type { LoadType, TrackingMetric } from '@/core/types';
import type { DraftSet } from '@/core/workout';

/** The record kinds shown live for an exercise (empty: no marker for it). */
export function livePrKinds(metric: TrackingMetric, loadType: LoadType, splitSides = false): ReadonlySet<PrKind> {
  if (splitSides) return new Set();
  const kinds = new Set<PrKind>(['weight', 'reps_at_weight', 'reps', 'duration', 'distance']);
  if (loadType === 'total' || loadType === 'stack') kinds.add('e1rm');
  return kinds;
}

const toPrSet = (s: DraftSet): PrSet => ({
  id: s.id,
  setType: s.setType,
  weightKg: s.weightKg,
  reps: s.reps,
  rir: s.rir,
  rpe: s.rpe,
  durationSec: s.durationSec,
  distanceM: s.distanceM,
  completed: s.completed,
});

/**
 * What the marker depends on: the completed sets and their values. Unfinished sets (typing) do
 * not change it, so the detection only runs again when a set is ticked, unticked or edited after.
 */
export function livePrKey(sets: readonly DraftSet[]): string {
  let k = '';
  for (const s of sets) if (s.completed) k += `${s.id}:${s.setType}:${s.weightKg ?? ''}:${s.reps ?? ''}:${s.rir ?? ''}:${s.rpe ?? ''}:${s.durationSec ?? ''}:${s.distanceM ?? ''};`;
  return k;
}

/**
 * Record marks for the completed sets, by set id: the kinds each one holds, in display order.
 * One set per kind (the best), as the saved records. No marks without history (`prior` null:
 * not loaded yet; empty: the first time, which never sets a record).
 */
export function livePrs(sets: readonly DraftSet[], prior: readonly PrSet[] | null, metric: TrackingMetric, loadType: LoadType, splitSides = false): Map<string, PrKind[]> {
  const out = new Map<string, PrKind[]>();
  const kinds = livePrKinds(metric, loadType, splitSides);
  if (!prior?.length || !kinds.size) return out;
  const cur = sets.filter((s) => s.completed).map(toPrSet);
  if (!cur.length) return out;
  for (const h of detectPrs(cur, prior as PrSet[], metric, loadType)) {
    if (!h.setId || !kinds.has(h.kind)) continue;
    const list = out.get(h.setId) ?? [];
    list.push(h.kind);
    out.set(h.setId, list);
  }
  for (const list of out.values()) list.sort((a, b) => PR_ORDER.indexOf(a) - PR_ORDER.indexOf(b));
  return out;
}

/** The marker's words: the most important kind ("Weight PR"), and how many more. */
export function livePrLabel(kinds: readonly PrKind[]): string {
  if (!kinds.length) return '';
  const first = PR_SHORT[kinds[0]];
  return kinds.length > 1 ? `${first} +${kinds.length - 1}` : first;
}

/**
 * Sets that newly hold a record since the last marks and were completed in the last `withinMs`
 * (the tick that just happened): the haptic goes off for these only, never for marks that
 * appear when history finishes loading or a workout is reopened.
 */
export function freshPrSets(before: ReadonlyMap<string, readonly PrKind[]>, after: ReadonlyMap<string, readonly PrKind[]>, sets: readonly DraftSet[], now: number, withinMs = 5000): string[] {
  const out: string[] = [];
  for (const s of sets) {
    if (!after.has(s.id) || before.has(s.id)) continue;
    if (s.completedAt != null && now - s.completedAt <= withinMs) out.push(s.id);
  }
  return out;
}
