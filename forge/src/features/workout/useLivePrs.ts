/**
 * Live record marks for one exercise card (see livePr.ts). Logging speed comes first:
 *
 *  - the earlier sets are read once per exercise, after the card has drawn and one exercise at
 *    a time when the app is idle (never during a tick, and a workout with many exercises does
 *    not read them all in one go), then kept in a small cache so reopening the workout or
 *    scrolling cards back in does not read them again;
 *  - detection runs again only when a set is ticked, unticked or edited after ticking (the key
 *    leaves out what is being typed), on the few sets of this exercise;
 *  - a new record after a tick gives one extra haptic shortly after the tick's own (the haptics
 *    switch in Settings applies; nothing on web), and nothing modal ever appears.
 */
import { useEffect, useMemo, useRef, useState } from 'react';

import type { PrKind, PrSet } from '@/core/training/prs';
import type { DraftExercise } from '@/core/workout';
import { hasDb } from '@/db/driver';
import { priorRecordSets } from '@/db/repos/records';
import { useTables } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';

import { freshPrSets, livePrKey, livePrKinds, livePrs } from './livePr';

const HISTORY_TABLES = ['sets', 'exercise_logs', 'workout_sessions'] as const;
const CACHE_MAX = 40;
const cache = new Map<string, PrSet[]>();
const EMPTY: ReadonlyMap<string, PrKind[]> = new Map();

function remember(key: string, sets: PrSet[]) {
  cache.set(key, sets);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
}

// One read per idle moment, in the order the cards asked.
const queue: (() => void)[] = [];
let pumping = false;
type IdleGlobal = { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
const later = (fn: () => void) => {
  const idle = (globalThis as IdleGlobal).requestIdleCallback;
  if (idle) idle(fn, { timeout: 500 });
  else setTimeout(fn, 16);
};
function pump() {
  if (pumping) return;
  pumping = true;
  later(() => {
    pumping = false;
    queue.shift()?.();
    if (queue.length) pump();
  });
}
function schedule(job: () => void): () => void {
  queue.push(job);
  pump();
  return () => {
    const i = queue.indexOf(job);
    if (i >= 0) queue.splice(i, 1);
  };
}

/** Drops the cached history (tests). */
export function resetLivePrCache(): void {
  cache.clear();
}

export function useLivePrs(ex: DraftExercise, before: number, gymId: string | null): ReadonlyMap<string, PrKind[]> {
  'use no memo';
  const enabled = livePrKinds(ex.metric, ex.loadType, !!ex.splitSides).size > 0;
  // A saved or deleted workout elsewhere changes the history: read it again.
  const version = useTables(HISTORY_TABLES);
  const key = `${ex.exerciseId}|${ex.loadType}|${before}|${gymId ?? ''}|${ex.equipmentId ?? ''}|${version}`;
  const [loaded, setLoaded] = useState<{ key: string; sets: PrSet[] } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const hit = cache.get(key);
    if (hit) {
      setLoaded({ key, sets: hit });
      return;
    }
    return schedule(() => {
      if (!hasDb()) return;
      const sets = cache.get(key) ?? priorRecordSets({ exerciseId: ex.exerciseId, loadType: ex.loadType, before, gymId, equipmentId: ex.equipmentId ?? null });
      remember(key, sets);
      setLoaded({ key, sets });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  const prior = enabled && loaded?.key === key ? loaded.sets : null;
  const setsKey = livePrKey(ex.sets);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const marks = useMemo(() => (prior ? livePrs(ex.sets, prior, ex.metric, ex.loadType, !!ex.splitSides) : EMPTY), [setsKey, prior, ex.metric, ex.loadType, ex.splitSides]);

  const last = useRef<{ prior: PrSet[] | null; marks: ReadonlyMap<string, PrKind[]> } | null>(null);
  useEffect(() => {
    const was = last.current;
    last.current = { prior, marks };
    // Only after a tick with the same history loaded: never when marks first appear on load.
    if (!was || !prior || was.prior !== prior) return;
    if (!freshPrSets(was.marks, marks, ex.sets, Date.now()).length) return;
    const t = setTimeout(() => haptic('heavy'), 180);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marks, prior]);

  return marks;
}
