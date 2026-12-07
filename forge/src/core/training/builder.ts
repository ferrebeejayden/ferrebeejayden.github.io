/**
 * Pure logic for the workout builder: workout-wide defaults and what each exercise inherits,
 * set counts, per-set targets ("70 lb per side × 6–8 at 1 RIR"), copying and bulk-editing sets,
 * effort scales (RIR / RPE), reordering and duplication.
 *
 * No database or React here. The shapes mirror the saved-workout types in
 * src/db/repos/templates.ts structurally, so those objects can be passed in directly.
 * Weights are always kilograms; the user's unit is only used to read and show them.
 */
import { uuid } from '../ids';
import type { LoadType, SetType } from '../types';
import { fromKg, trimNumber, type WeightUnit } from '../units';

// ── Shapes ─────────────────────────────────────────────────────────────────

export interface BuilderSet {
  id: string;
  setType: SetType;
  targetReps: number | null;
  targetWeightKg: number | null;
  targetRir: number | null;
  targetDurationSec: number | null;
  targetDistanceM: number | null;
  repMin?: number | null;
  repMax?: number | null;
  targetRpe?: number | null;
}

export interface BuilderExercise<S extends BuilderSet = BuilderSet> {
  id: string;
  exerciseId: string;
  name: string;
  supersetGroup: number | null;
  repMin: number | null;
  repMax: number | null;
  targetRir: number | null;
  restSec: number | null;
  loadType: LoadType | null;
  progression: string | null;
  notes: string | null;
  alternatives: string[];
  sets: S[];
  targetRpe?: number | null;
  tempo?: string | null;
  unilateral?: boolean;
  slot?: string | null;
  equipmentId?: string | null;
}

export interface BuilderDefaults {
  restSec?: number | null;
  repMin?: number | null;
  repMax?: number | null;
  targetRir?: number | null;
  workingSets?: number | null;
  warmupSets?: number | null;
}

/** Exercise fields a workout-wide default can set. */
export const INHERITABLE = ['repMin', 'repMax', 'targetRir', 'restSec'] as const;
export type InheritableField = (typeof INHERITABLE)[number];

export const isWarmup = (s: Pick<BuilderSet, 'setType'>) => s.setType === 'warmup';
export const workingCount = (sets: readonly Pick<BuilderSet, 'setType'>[]) => sets.filter((s) => !isWarmup(s)).length;
export const warmupCount = (sets: readonly Pick<BuilderSet, 'setType'>[]) => sets.filter(isWarmup).length;

export function blankSet<S extends BuilderSet = BuilderSet>(setType: SetType = 'normal'): S {
  return { id: uuid(), setType, targetReps: null, targetWeightKg: null, targetRir: null, targetDurationSec: null, targetDistanceM: null, repMin: null, repMax: null, targetRpe: null } as S;
}

const copySet = <S extends BuilderSet>(s: S): S => ({ ...s, id: uuid() });

// ── Defaults and inheritance ───────────────────────────────────────────────

/**
 * A field is inherited when the workout has a default for it and the exercise either leaves it
 * empty or holds the same value. Changing the default then updates every inheriting exercise,
 * while exercises with their own value keep it.
 */
export function isInherited(e: Pick<BuilderExercise, InheritableField | 'targetRpe'>, d: BuilderDefaults | null | undefined, field: InheritableField): boolean {
  const dv = d?.[field];
  if (dv == null) return false;
  // An exercise planned on the RPE scale has its own effort.
  if (field === 'targetRir' && e.targetRpe != null) return false;
  return e[field] == null || e[field] === dv;
}

/** The value an exercise uses for a field: its own, else the workout default, else `fallback`. */
export function effective<F extends InheritableField>(e: Pick<BuilderExercise, InheritableField>, d: BuilderDefaults | null | undefined, field: F, fallback: number | null = null): number | null {
  return e[field] ?? d?.[field] ?? fallback;
}

/** Same as `isInherited` for set counts: the exercise matches the workout's default count. */
export function countInherited(e: Pick<BuilderExercise, 'sets'>, d: BuilderDefaults | null | undefined, kind: 'working' | 'warmup'): boolean {
  const dv = kind === 'working' ? d?.workingSets : d?.warmupSets;
  if (dv == null) return false;
  return (kind === 'working' ? workingCount(e.sets) : warmupCount(e.sets)) === dv;
}

/** Sets the number of working sets: extra ones copy the last working set, removals come off the end. */
export function setWorkingSetCount<S extends BuilderSet>(sets: readonly S[], n: number): S[] {
  const target = Math.max(0, Math.round(n));
  const out = [...sets];
  let have = workingCount(out);
  while (have > target) {
    for (let i = out.length - 1; i >= 0; i--)
      if (!isWarmup(out[i]!)) {
        out.splice(i, 1);
        break;
      }
    have--;
  }
  while (have < target) {
    const last = [...out].reverse().find((s) => !isWarmup(s));
    // A copy of the last working set keeps its targets (a drop or failure set is copied as a normal set).
    out.push(last ? { ...copySet(last), setType: last.setType === 'drop' || last.setType === 'failure' ? 'normal' : last.setType } : blankSet<S>('normal'));
    have++;
  }
  return out;
}

/** Sets the number of warm-up sets. New ones go first (lightest); removals take the earliest. */
export function setWarmupCount<S extends BuilderSet>(sets: readonly S[], n: number): S[] {
  const target = Math.max(0, Math.round(n));
  const out = [...sets];
  let have = warmupCount(out);
  while (have > target) {
    const i = out.findIndex(isWarmup);
    out.splice(i, 1);
    have--;
  }
  while (have < target) {
    out.unshift(blankSet<S>('warmup'));
    have++;
  }
  // Warm-ups always come before working sets.
  return [...out.filter(isWarmup), ...out.filter((s) => !isWarmup(s))];
}

/**
 * Applies a change of workout defaults: exercises that inherited a field (empty, or equal to
 * the old default) take the new value; exercises with their own value keep it. Set counts that
 * matched the old default follow the new one. Clearing a default leaves exercises as they were.
 */
export function applyDefaultsChange<E extends BuilderExercise>(exercises: readonly E[], prev: BuilderDefaults | null | undefined, next: BuilderDefaults): E[] {
  return exercises.map((e) => {
    let out: E = e;
    for (const f of INHERITABLE) {
      const nv = next[f] ?? null;
      const pv = prev?.[f] ?? null;
      if (nv === pv || nv == null) continue;
      if (f === 'targetRir' && e.targetRpe != null) continue;
      if (e[f] == null || e[f] === pv) out = { ...out, [f]: nv };
    }
    // Keep a valid range when only one end was inherited.
    if (out.repMin != null && out.repMax != null && out.repMin > out.repMax) {
      if (out.repMin !== e.repMin) out = { ...out, repMax: out.repMin };
      else out = { ...out, repMin: out.repMax };
    }
    const pw = prev?.workingSets ?? null;
    const nw = next.workingSets ?? null;
    if (nw != null && nw !== pw && (pw == null ? false : workingCount(out.sets) === pw)) out = { ...out, sets: setWorkingSetCount(out.sets, nw) };
    const pu = prev?.warmupSets ?? null;
    const nu = next.warmupSets ?? null;
    if (nu != null && nu !== pu && (pu == null ? false : warmupCount(out.sets) === pu)) out = { ...out, sets: setWarmupCount(out.sets, nu) };
    return out;
  });
}

/** Resets one field to the workout default (or clears it when there is none). */
export function resetToDefault<E extends BuilderExercise>(e: E, d: BuilderDefaults | null | undefined, field: InheritableField): E {
  return { ...e, [field]: d?.[field] ?? null };
}

/**
 * Before saving: empty fields take the workout default so the workout screen, which reads each
 * exercise, sees the same numbers the builder showed. Fields with no default stay empty.
 */
export function materializeDefaults<E extends BuilderExercise>(exercises: readonly E[], d: BuilderDefaults | null | undefined): E[] {
  if (!d) return [...exercises];
  return exercises.map((e) => {
    let out = e;
    for (const f of INHERITABLE) if (e[f] == null && d[f] != null && !(f === 'targetRir' && e.targetRpe != null)) out = { ...out, [f]: d[f] };
    return out;
  });
}

/**
 * Prescription for an exercise being added: workout defaults first, then the exercise's own
 * (library range, the user's saved preferences), then the movement slot.
 */
export interface Prescription {
  repMin: number | null;
  repMax: number | null;
  targetRir: number | null;
  restSec: number | null;
  workingSets: number;
  warmupSets: number;
}

export function prescriptionFor(
  d: BuilderDefaults | null | undefined,
  slot: { sets: number; repMin: number; repMax: number; restSec: number } | null,
  lib: { repMin: number | null; repMax: number | null; restSec: number | null; compound: boolean },
): Prescription {
  const repMin = d?.repMin ?? lib.repMin ?? slot?.repMin ?? null;
  let repMax = d?.repMax ?? lib.repMax ?? slot?.repMax ?? null;
  if (repMin != null && repMax != null && repMax < repMin) repMax = d?.repMax != null && d?.repMin == null ? repMax : repMin;
  return {
    repMin: repMin != null && repMax != null && repMin > repMax ? repMax : repMin,
    repMax,
    targetRir: d?.targetRir ?? (lib.compound ? 2 : 1),
    // Rest stays empty when nothing chose it: the workout screen then recommends one.
    restSec: d?.restSec ?? lib.restSec,
    workingSets: d?.workingSets ?? slot?.sets ?? 3,
    warmupSets: d?.warmupSets ?? 0,
  };
}

export function newExercise(base: { exerciseId: string; name: string; unilateral?: boolean; slot?: string | null; progression?: string | null }, p: Prescription): BuilderExercise {
  const sets: BuilderSet[] = [...Array.from({ length: p.warmupSets }, () => blankSet('warmup')), ...Array.from({ length: p.workingSets }, () => blankSet('normal'))];
  return {
    id: uuid(),
    exerciseId: base.exerciseId,
    name: base.name,
    supersetGroup: null,
    repMin: p.repMin,
    repMax: p.repMax,
    targetRir: p.targetRir,
    restSec: p.restSec,
    loadType: null,
    progression: base.progression ?? 'double',
    notes: null,
    alternatives: [],
    sets,
    targetRpe: null,
    tempo: null,
    unilateral: !!base.unilateral,
    slot: base.slot ?? null,
    equipmentId: null,
  };
}

// ── Reps, effort and set targets ───────────────────────────────────────────

export interface RepTarget {
  targetReps: number | null;
  repMin: number | null;
  repMax: number | null;
}

/**
 * Reads what the user typed in a reps box: "6-8", "6–8" or "6 to 8" is a range, "10" is an
 * exact target, "" clears it (the set then follows the exercise). Returns null when unreadable.
 */
export function parseRepTarget(text: string): RepTarget | null {
  const t = text.trim().toLowerCase();
  if (!t) return { targetReps: null, repMin: null, repMax: null };
  const range = t.match(/^(\d{1,3})\s*(?:-|–|—|to)\s*(\d{1,3})$/);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (a < 1 || b < 1) return null;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    return lo === hi ? { targetReps: lo, repMin: null, repMax: null } : { targetReps: null, repMin: lo, repMax: hi };
  }
  if (/^\d{1,3}$/.test(t)) {
    const n = Number(t);
    return n >= 1 ? { targetReps: n, repMin: null, repMax: null } : null;
  }
  return null;
}

/**
 * What the reps box keeps while typing: digits and range separators. The number pad's decimal
 * key types the range dash, so "6.8" (or "6,8") becomes "6–8".
 */
export const cleanRepInput = (text: string): string => text.replace(/[.,]/g, '–').replace(/[^0-9\-–—to ]/g, '');

export const rangeText = (lo: number | null | undefined, hi: number | null | undefined): string =>
  lo != null && hi != null ? (lo === hi ? String(lo) : `${lo}–${hi}`) : lo != null ? String(lo) : hi != null ? String(hi) : '';

/** What the set's own reps box shows ("" when it follows the exercise). */
export const setRepText = (s: Pick<BuilderSet, 'targetReps' | 'repMin' | 'repMax'>): string => (s.targetReps != null ? String(s.targetReps) : rangeText(s.repMin, s.repMax));

/** Reps a set asks for: its own target, else (working sets only) the exercise's range. */
export function effectiveReps(s: BuilderSet, e: Pick<BuilderExercise, 'repMin' | 'repMax'>, d?: BuilderDefaults | null): { text: string; inherited: boolean } {
  const own = setRepText(s);
  if (own) return { text: own, inherited: false };
  if (isWarmup(s)) return { text: '', inherited: true };
  return { text: rangeText(e.repMin ?? d?.repMin, e.repMax ?? d?.repMax), inherited: true };
}

export type EffortScale = 'rir' | 'rpe';

/** The scale an exercise is planned on: RPE when it (or any set) has an RPE target. */
export function effortScale(e: Pick<BuilderExercise, 'targetRpe' | 'targetRir' | 'sets'>): EffortScale {
  if (e.targetRpe != null) return 'rpe';
  if (e.targetRir != null) return 'rir';
  return e.sets.some((s) => s.targetRpe != null) && !e.sets.some((s) => s.targetRir != null) ? 'rpe' : 'rir';
}

/** RPE 10 = 0 RIR, RPE 8 ≈ 2 RIR. */
export const rirToRpe = (rir: number) => Math.max(1, Math.min(10, 10 - rir));
export const rpeToRir = (rpe: number) => Math.max(0, Math.min(10, 10 - rpe));

/** Switches an exercise (and its sets) between RIR and RPE, converting every value. */
export function convertEffort<E extends BuilderExercise>(e: E, to: EffortScale): E {
  if (to === 'rpe')
    return {
      ...e,
      targetRpe: e.targetRpe ?? (e.targetRir != null ? rirToRpe(e.targetRir) : null),
      targetRir: null,
      sets: e.sets.map((s) => ({ ...s, targetRpe: s.targetRpe ?? (s.targetRir != null ? rirToRpe(s.targetRir) : null), targetRir: null })),
    };
  return {
    ...e,
    targetRir: e.targetRir ?? (e.targetRpe != null ? rpeToRir(e.targetRpe) : null),
    targetRpe: null,
    sets: e.sets.map((s) => ({ ...s, targetRir: s.targetRir ?? (s.targetRpe != null ? rpeToRir(s.targetRpe) : null), targetRpe: null })),
  };
}

/** A set's effort target: its own, else (working sets) the exercise's. */
export function effectiveEffort(s: BuilderSet, e: Pick<BuilderExercise, 'targetRir' | 'targetRpe'>, d?: BuilderDefaults | null): { scale: EffortScale; value: number; inherited: boolean } | null {
  if (s.targetRpe != null) return { scale: 'rpe', value: s.targetRpe, inherited: false };
  if (s.targetRir != null) return { scale: 'rir', value: s.targetRir, inherited: false };
  if (isWarmup(s)) return null;
  if (e.targetRpe != null) return { scale: 'rpe', value: e.targetRpe, inherited: true };
  const rir = e.targetRir ?? d?.targetRir;
  return rir != null ? { scale: 'rir', value: rir, inherited: true } : null;
}

export const effortText = (x: { scale: EffortScale; value: number }) => (x.scale === 'rpe' ? `RPE ${trimNumber(x.value, 1)}` : `${trimNumber(x.value, 1)} RIR`);

/** "70 lb per side", "30 kg per dumbbell", "+20 lb", "40 lb assistance", "Bodyweight". */
export function weightText(kg: number | null | undefined, loadType: LoadType, u: WeightUnit): string | null {
  if (loadType === 'none') return 'Bodyweight';
  if (kg == null) return null;
  const n = `${trimNumber(fromKg(kg, u), 2)} ${u}`;
  switch (loadType) {
    case 'per_side':
      return `${n} per side`;
    case 'per_dumbbell':
      return `${n} per dumbbell`;
    case 'bodyweight_added':
      return `+${n}`;
    case 'assisted':
      return `${n} assistance`;
    default:
      return n;
  }
}

/**
 * One set's targets as the user reads them: "40 lb per side × 10",
 * "70 lb per side × 6–8 at 1 RIR". Inherited reps and effort are included; empty when the set
 * has nothing planned.
 */
export function setTargetText(s: BuilderSet, e: Pick<BuilderExercise, 'repMin' | 'repMax' | 'targetRir' | 'targetRpe'>, loadType: LoadType, u: WeightUnit, d?: BuilderDefaults | null): string {
  const w = weightText(s.targetWeightKg, loadType, u);
  const reps = effectiveReps(s, e, d).text;
  const repsPart = reps ? `${reps} rep${reps === '1' ? '' : 's'}` : '';
  let main = w && reps ? `${w} × ${reps}` : (w ?? repsPart);
  if (s.targetDurationSec) main = [main, `${Math.round(s.targetDurationSec)} s`].filter(Boolean).join(' · ');
  const eff =
    s.setType === 'failure'
      ? 'to failure'
      : s.setType === 'amrap'
        ? 'as many reps as possible'
        : (() => {
            const x = effectiveEffort(s, e, d);
            return x ? `at ${effortText(x)}` : '';
          })();
  return [main, eff].filter(Boolean).join(' ').trim();
}

/** Short tag shown beside a set: W for warm-ups, then 1, 2, 3… (D for drop sets, F failure, A AMRAP). */
export function setTags(sets: readonly Pick<BuilderSet, 'setType'>[]): string[] {
  let n = 0;
  return sets.map((s) => {
    if (s.setType === 'warmup') return 'W';
    if (s.setType === 'drop') return 'D';
    n++;
    if (s.setType === 'failure') return `${n}F`;
    if (s.setType === 'amrap') return `${n}A`;
    return String(n);
  });
}

/** "Warm-up", "Set 1", "Drop set", "Set 2 · failure". */
export function setLabel(sets: readonly Pick<BuilderSet, 'setType'>[], i: number): string {
  const s = sets[i];
  if (!s) return '';
  if (s.setType === 'warmup') {
    const total = warmupCount(sets);
    if (total <= 1) return 'Warm-up';
    return `Warm-up ${sets.slice(0, i + 1).filter(isWarmup).length}`;
  }
  if (s.setType === 'drop') return 'Drop set';
  const n = sets.slice(0, i + 1).filter((x) => x.setType !== 'warmup' && x.setType !== 'drop').length;
  return s.setType === 'failure' ? `Set ${n} · failure` : s.setType === 'amrap' ? `Set ${n} · AMRAP` : `Set ${n}`;
}

/** Every set as "label · targets" lines, in order (the builder card and preview). */
export function setLines(e: BuilderExercise, loadType: LoadType, u: WeightUnit, d?: BuilderDefaults | null): { tag: string; label: string; text: string; warmup: boolean }[] {
  const tags = setTags(e.sets);
  return e.sets.map((s, i) => ({ tag: tags[i]!, label: setLabel(e.sets, i), text: setTargetText(s, e, loadType, u, d), warmup: isWarmup(s) }));
}

/**
 * Set lines with runs of identical sets folded together for compact cards:
 * "Sets 1–3 · 8–12 reps at 2 RIR". Sets that differ (1 RIR, then 0 RIR) stay separate.
 */
export function groupedSetLines(lines: readonly { tag: string; label: string; text: string; warmup: boolean }[]): { tag: string; label: string; text: string; warmup: boolean; count: number }[] {
  const out: { tag: string; label: string; text: string; warmup: boolean; count: number; first: string; last: string }[] = [];
  for (const l of lines) {
    const prev = out[out.length - 1];
    const plain = /^\d+$/.test(l.tag);
    if (prev && prev.text === l.text && prev.warmup === l.warmup && (l.warmup || (plain && /^\d+$/.test(prev.last)))) {
      prev.count++;
      prev.last = l.tag;
      continue;
    }
    out.push({ ...l, count: 1, first: l.tag, last: l.tag });
  }
  return out.map(({ first, last, ...g }) => {
    if (g.count === 1) return g;
    if (g.warmup) return { ...g, tag: `${g.count}W`, label: `${g.count} warm-ups` };
    return { ...g, tag: `${first}–${last}`, label: `Sets ${first}–${last}` };
  });
}

/** "3:00", "1:30", "None". */
export const restText = (sec: number | null | undefined) => (sec == null ? '' : sec === 0 ? 'None' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);

/** Accepts "3-1-1-0", "3110", "31X0" or "2-0-1"; returns the dashed form or null when unreadable. */
export function normalizeTempo(text: string): string | null {
  const t = text
    .trim()
    .toUpperCase()
    .replace(/[\s–—/.]+/g, '-');
  if (!t) return null;
  const parts = t.includes('-') ? t.split('-') : t.split('');
  if (parts.length < 3 || parts.length > 4) return null;
  if (!parts.every((p) => /^(\d{1,2}|X)$/.test(p))) return null;
  return parts.join('-');
}

// ── Copying and bulk edits ─────────────────────────────────────────────────

/** Target fields that copying and bulk edits carry between sets. */
const TARGET_KEYS = ['targetWeightKg', 'targetReps', 'repMin', 'repMax', 'targetRir', 'targetRpe', 'targetDurationSec', 'targetDistanceM'] as const;

/** Copy of a set placed right after it, with a new id. */
export function copySetAfter<S extends BuilderSet>(sets: readonly S[], setId: string): S[] {
  const i = sets.findIndex((s) => s.id === setId);
  if (i < 0) return [...sets];
  return [...sets.slice(0, i + 1), copySet(sets[i]!), ...sets.slice(i + 1)];
}

/** Copies one set's targets to every other working set (type and id stay). */
export function applySetToWorking<S extends BuilderSet>(sets: readonly S[], sourceId: string): S[] {
  const src = sets.find((s) => s.id === sourceId);
  if (!src) return [...sets];
  return sets.map((s) => {
    if (s.id === sourceId || isWarmup(s) || s.setType === 'drop') return s;
    const next = { ...s };
    for (const k of TARGET_KEYS) (next as BuilderSet)[k] = src[k] ?? null;
    return next;
  });
}

export type SetSelection = 'working' | 'warmup' | 'all' | readonly string[];

export function selectedIds(sets: readonly BuilderSet[], sel: SetSelection): Set<string> {
  if (sel === 'all') return new Set(sets.map((s) => s.id));
  if (sel === 'working') return new Set(sets.filter((s) => !isWarmup(s)).map((s) => s.id));
  if (sel === 'warmup') return new Set(sets.filter(isWarmup).map((s) => s.id));
  return new Set(sel);
}

/** Fields a bulk edit can set; leave a field out (undefined) to keep each set's value. */
export interface BulkPatch {
  weightKg?: number | null;
  reps?: RepTarget;
  rir?: number | null;
  rpe?: number | null;
  setType?: SetType;
}

/** Applies the same targets to the selected sets ("all working sets: 70 lb × 6–8 at 1 RIR"). */
export function bulkEditSets<S extends BuilderSet>(sets: readonly S[], sel: SetSelection, patch: BulkPatch): S[] {
  const ids = selectedIds(sets, sel);
  return sets.map((s) => {
    if (!ids.has(s.id)) return s;
    const next: S = { ...s };
    if (patch.weightKg !== undefined) next.targetWeightKg = patch.weightKg;
    if (patch.reps !== undefined) Object.assign(next, patch.reps);
    if (patch.rir !== undefined) {
      next.targetRir = patch.rir;
      if (patch.rir != null) next.targetRpe = null;
    }
    if (patch.rpe !== undefined) {
      next.targetRpe = patch.rpe;
      if (patch.rpe != null) next.targetRir = null;
    }
    if (patch.setType !== undefined) next.setType = patch.setType;
    return next;
  });
}

/** The value every selected set shares, `undefined` when they differ (shown as "Mixed"). */
export function commonValue<S extends BuilderSet, K extends keyof S>(sets: readonly S[], key: K, sel: SetSelection = 'working'): S[K] | null | undefined {
  const ids = selectedIds(sets, sel);
  const vals = sets.filter((s) => ids.has(s.id)).map((s) => (s[key] ?? null) as S[K] | null);
  if (!vals.length) return null;
  return vals.every((v) => v === vals[0]) ? vals[0] : undefined;
}

// ── Exercise list ──────────────────────────────────────────────────────────

/** Moves an item from one index to another (drag and drop). */
export function moveTo<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item!);
  return next;
}

/** A copy of an exercise placed right after it, with new ids for it and its sets (not in a superset). */
export function duplicateExerciseIn<E extends BuilderExercise>(list: readonly E[], id: string): E[] {
  const i = list.findIndex((e) => e.id === id);
  if (i < 0) return [...list];
  const src = list[i]!;
  const copy: E = { ...src, id: uuid(), supersetGroup: null, sets: src.sets.map(copySet), alternatives: [...src.alternatives] };
  return [...list.slice(0, i + 1), copy, ...list.slice(i + 1)];
}

/** New ids for every exercise and set (duplicating a whole workout). */
export function withNewIds<E extends BuilderExercise>(list: readonly E[]): E[] {
  return list.map((e) => ({ ...e, id: uuid(), sets: e.sets.map(copySet), alternatives: [...e.alternatives] }));
}

/**
 * Where a dragged row lands: rows are stacked with `gap` between them; the row at `from` has
 * been moved by `dy`. The row is placed where its centre now sits.
 */
export function dragTargetIndex(heights: readonly number[], from: number, dy: number, gap = 0): number {
  if (from < 0 || from >= heights.length) return from;
  const tops: number[] = [];
  let y = 0;
  for (const h of heights) {
    tops.push(y);
    y += h + gap;
  }
  const centre = tops[from]! + heights[from]! / 2 + dy;
  let to = from;
  if (dy > 0) {
    for (let i = from + 1; i < heights.length; i++) if (centre > tops[i]! + heights[i]! / 2) to = i;
  } else if (dy < 0) {
    for (let i = from - 1; i >= 0; i--) if (centre < tops[i]! + heights[i]! / 2) to = i;
  }
  return to;
}

/** How far each row shifts while one is dragged from `from` to `to` (rows in between make room). */
export function dragShift(index: number, from: number, to: number, draggedHeight: number, gap = 0): number {
  if (index === from || from === to) return 0;
  if (from < to && index > from && index <= to) return -(draggedHeight + gap);
  if (from > to && index < from && index >= to) return draggedHeight + gap;
  return 0;
}

// ── Previous performance ───────────────────────────────────────────────────

export interface PastSet {
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
}

/** "70 × 8" for one logged set (bodyweight sets show reps only). */
export function pastSetText(s: PastSet | null | undefined, u: WeightUnit): string {
  if (!s) return '';
  const w = s.weightKg != null && s.weightKg > 0 ? trimNumber(fromKg(s.weightKg, u), 2) : null;
  if (w && s.reps != null) return `${w} × ${s.reps}`;
  if (s.reps != null) return `${s.reps} reps`;
  return w ? `${w} ${u}` : '';
}

/** The best working set from the last session (heaviest, then most reps). */
export function topPastSet<T extends PastSet>(sets: readonly T[]): T | null {
  const work = sets.filter((s) => s.setType !== 'warmup');
  if (!work.length) return null;
  return work.reduce((b, s) => ((s.weightKg ?? 0) > (b.weightKg ?? 0) || ((s.weightKg ?? 0) === (b.weightKg ?? 0) && (s.reps ?? 0) > (b.reps ?? 0)) ? s : b));
}

// ── Weekly volume ──────────────────────────────────────────────────────────

/**
 * How often a workout comes up per week in a training plan: days in the repeating cycle that
 * use it, scaled to seven days. 0 when the plan doesn't use it.
 */
export function timesPerWeek(plan: { cycleDays: number; days: readonly { week: number | null; templateId: string | null; kind: string }[] } | null | undefined, templateId: string | null | undefined): number {
  if (!plan || !templateId || plan.cycleDays <= 0) return 0;
  const n = plan.days.filter((d) => d.week == null && d.kind === 'workout' && d.templateId === templateId).length;
  return Math.round(((n * 7) / plan.cycleDays) * 10) / 10;
}
