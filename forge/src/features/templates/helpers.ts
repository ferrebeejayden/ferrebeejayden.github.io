/** Pure helpers for the template editor (reordering, supersets, sets). */
import { uuid } from '@/core/ids';
import type { SetType } from '@/core/types';
import type { TemplateExercise, TemplateSet } from '@/db/repos/templates';

export function moveItem<T>(list: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/**
 * Superset groups must be runs of two or more adjacent exercises. Removing or moving an
 * exercise can leave a group with one member, or split one group in two: fix both and number
 * the groups 1, 2, 3… in order.
 */
export function normalizeSupersets(list: TemplateExercise[]): TemplateExercise[] {
  // Split groups into contiguous runs.
  const runs: { group: number | null; idx: number[] }[] = [];
  list.forEach((e, i) => {
    const last = runs[runs.length - 1];
    if (e.supersetGroup != null && last && last.group === e.supersetGroup && last.idx[last.idx.length - 1] === i - 1) last.idx.push(i);
    else runs.push({ group: e.supersetGroup, idx: [i] });
  });
  const out = [...list];
  let n = 0;
  for (const r of runs) {
    const g = r.group != null && r.idx.length >= 2 ? ++n : null;
    for (const i of r.idx) if (out[i].supersetGroup !== g) out[i] = { ...out[i], supersetGroup: g };
  }
  return out;
}

/** Links exercise `i` with the next one (joining the next one's superset if it has one), or unlinks it. */
export function toggleSupersetWithNext(list: TemplateExercise[], i: number): TemplateExercise[] {
  const cur = list[i];
  const next = list[i + 1];
  if (!cur) return list;
  if (cur.supersetGroup != null) return normalizeSupersets(list.map((e, k) => (k === i ? { ...e, supersetGroup: null } : e)));
  if (!next) return list;
  const g = next.supersetGroup ?? Math.max(0, ...list.map((e) => e.supersetGroup ?? 0)) + 1;
  return normalizeSupersets(list.map((e, k) => (k === i || k === i + 1 ? { ...e, supersetGroup: g } : e)));
}

export const newTemplateSet = (setType: SetType = 'normal', targetReps: number | null = null, targetWeightKg: number | null = null): TemplateSet => ({
  id: uuid(),
  setType,
  targetReps,
  targetWeightKg,
  targetRir: null,
  targetDurationSec: null,
  targetDistanceM: null,
});

/** Copy of a set placed right after it (new id). */
export function duplicateSet(sets: TemplateSet[], setId: string): TemplateSet[] {
  const i = sets.findIndex((s) => s.id === setId);
  if (i < 0) return sets;
  return [...sets.slice(0, i + 1), { ...sets[i], id: uuid() }, ...sets.slice(i + 1)];
}

/** "3 sets · 6–8 reps" style summary; warm-ups are counted separately. */
export function setSummary(e: Pick<TemplateExercise, 'sets' | 'repMin' | 'repMax' | 'targetRir' | 'restSec'>): string {
  const warm = e.sets.filter((s) => s.setType === 'warmup').length;
  const work = e.sets.length - warm;
  const reps = e.repMin != null && e.repMax != null ? (e.repMin === e.repMax ? `${e.repMin} reps` : `${e.repMin}–${e.repMax} reps`) : e.repMin != null || e.repMax != null ? `${e.repMin ?? e.repMax} reps` : null;
  const rest = e.restSec ? `${Math.floor(e.restSec / 60)}:${String(e.restSec % 60).padStart(2, '0')} rest` : null;
  return [`${warm ? `${warm} warm-up + ` : ''}${work} set${work === 1 ? '' : 's'}`, reps, e.targetRir != null ? `${e.targetRir} RIR` : null, rest].filter(Boolean).join(' · ');
}
