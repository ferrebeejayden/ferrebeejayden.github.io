/**
 * Changes a user can make to a plan before saving it (rename, swap an exercise for another in
 * the same slot, change sets, reps, effort, rest, warm-ups and notes, add, remove and reorder
 * exercises, put another version of a workout in a day's slot, move days). Pure functions
 * returning a new draft, so the builder can undo by keeping the previous value. The input is
 * never changed, so premade data passed in stays as it was.
 */
import type { ExerciseLookup, PlanDraft, PlanExercise, PlanSession } from './planTypes';
import { defaultProgression, progressionAfterSwap } from './planProgression';
import { getSlot, slotForExercise } from './slots';

const mapSession = (d: PlanDraft, key: string, fn: (s: PlanSession) => PlanSession): PlanDraft => ({ ...d, sessions: d.sessions.map((s) => (s.key === key ? fn(s) : s)) });

export function renamePlan(d: PlanDraft, name: string): PlanDraft {
  return { ...d, name };
}

export function renameSession(d: PlanDraft, key: string, name: string): PlanDraft {
  return mapSession(d, key, (s) => ({ ...s, name }));
}

export function updateExercise(d: PlanDraft, key: string, index: number, patch: Partial<PlanExercise>): PlanDraft {
  return mapSession(d, key, (s) => ({ ...s, exercises: s.exercises.map((e, i) => (i === index ? { ...e, ...patch } : e)) }));
}

/** Replaces an exercise, keeping its slot and prescription. Refuses a duplicate in the session. */
/**
 * Swaps the exercise in a place. The prescription stays; with a lookup, a progression method that
 * no longer fits the new lift (weight steps on a machine or a body-weight move) falls back to the
 * new lift's default (1.6, TR-10).
 */
export function swapExercise(d: PlanDraft, key: string, index: number, exerciseId: string, lookup?: ExerciseLookup): PlanDraft {
  const s = d.sessions.find((x) => x.key === key);
  if (!s || s.exercises.some((e, i) => i !== index && e.exerciseId === exerciseId)) return d;
  const old = s.exercises[index];
  // 1.7: the reasons and the lock belonged to the exercise swapped out.
  const fresh = { exerciseId, why: null, locked: false };
  if (lookup && old && old.progression != null) return updateExercise(d, key, index, { ...fresh, progression: progressionAfterSwap(old, lookup(exerciseId)) });
  return updateExercise(d, key, index, fresh);
}

/** 1.7: locks (or unlocks) an exercise: rebuilding the plan keeps a locked exercise. */
export function setLocked(d: PlanDraft, key: string, index: number, locked: boolean): PlanDraft {
  return updateExercise(d, key, index, { locked });
}

/** 1.7: the exercises locked in a draft, with the workout each is in. */
export function lockedIn(d: Pick<PlanDraft, 'sessions'>): { exerciseId: string; session: string }[] {
  return d.sessions.flatMap((s) => s.exercises.filter((e) => e.locked).map((e) => ({ exerciseId: e.exerciseId, session: s.name })));
}

export function setSets(d: PlanDraft, key: string, index: number, sets: number): PlanDraft {
  return updateExercise(d, key, index, { sets: Math.max(1, Math.min(10, Math.round(sets))) });
}

export function removeExercise(d: PlanDraft, key: string, index: number): PlanDraft {
  return mapSession(d, key, (s) => ({ ...s, exercises: s.exercises.filter((_, i) => i !== index) }));
}

export function moveExercise(d: PlanDraft, key: string, index: number, dir: -1 | 1): PlanDraft {
  return mapSession(d, key, (s) => {
    const j = index + dir;
    if (j < 0 || j >= s.exercises.length) return s;
    const next = [...s.exercises];
    [next[index], next[j]] = [next[j]!, next[index]!];
    return { ...s, exercises: next };
  });
}

export function addExercise(d: PlanDraft, key: string, e: PlanExercise): PlanDraft {
  return mapSession(d, key, (s) => (s.exercises.some((x) => x.exerciseId === e.exerciseId) ? s : { ...s, exercises: [...s.exercises, e] }));
}

/** Adds several exercises at the end, in order, skipping any already in the session. */
export function addExercises(d: PlanDraft, key: string, list: readonly PlanExercise[]): PlanDraft {
  return list.reduce((acc, e) => addExercise(acc, key, e), d);
}

/** Moves an exercise to another position (the others keep their order). */
export function moveExerciseTo(d: PlanDraft, key: string, from: number, to: number): PlanDraft {
  return mapSession(d, key, (s) => {
    if (from < 0 || from >= s.exercises.length) return s;
    const j = Math.max(0, Math.min(s.exercises.length - 1, Math.round(to)));
    if (j === from) return s;
    const next = [...s.exercises];
    const [e] = next.splice(from, 1);
    next.splice(j, 0, e!);
    return { ...s, exercises: next };
  });
}

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

/** Target reps (1–50 each; the lower end never above the upper). */
export function setRepRange(d: PlanDraft, key: string, index: number, min: number, max: number): PlanDraft {
  const lo = clampInt(min, 1, 50);
  const hi = clampInt(max, 1, 50);
  return updateExercise(d, key, index, { repMin: Math.min(lo, hi), repMax: Math.max(lo, hi) });
}

/** Reps in reserve on working sets (0–5; null = not set). */
export function setRir(d: PlanDraft, key: string, index: number, rir: number | null): PlanDraft {
  // A hand-set effort applies to every working set (a harder last set from the generator is dropped).
  return updateExercise(d, key, index, { rir: rir == null ? null : clampInt(rir, 0, 5), lastSetRir: null });
}

/** Rest between sets, 0–10 minutes in 5-second steps. */
export function setRest(d: PlanDraft, key: string, index: number, sec: number): PlanDraft {
  return updateExercise(d, key, index, { restSec: Math.max(0, Math.min(600, Math.round(sec / 5) * 5)) });
}

/** Warm-up sets before the working sets (0–5). */
export function setWarmups(d: PlanDraft, key: string, index: number, n: number): PlanDraft {
  return updateExercise(d, key, index, { warmups: clampInt(n, 0, 5) });
}

/** Time per set for timed exercises (planks, cardio): 5 s to 2 h, in 5-second steps. */
export function setDuration(d: PlanDraft, key: string, index: number, sec: number): PlanDraft {
  return updateExercise(d, key, index, { durationSec: Math.max(5, Math.min(7200, Math.round(sec / 5) * 5)) });
}

/** A note on one exercise ("Pause at the bottom"); blank clears it. */
export function setExerciseNotes(d: PlanDraft, key: string, index: number, notes: string): PlanDraft {
  const t = notes.trim();
  return updateExercise(d, key, index, { notes: t ? t.slice(0, 500) : null });
}

/**
 * Puts another session (a premade version, or one built for the user's answers) in a day's slot.
 * The slot keeps its key, so every day that uses it follows, and by default its name, group and
 * variant ("Push A" stays "Push A" and stays linked to "Push B"). Nothing else changes.
 */
export function replaceSession(d: PlanDraft, key: string, s: PlanSession, opts: { keepName?: boolean } = {}): PlanDraft {
  const keepName = opts.keepName ?? true;
  return mapSession(d, key, (old) => ({
    ...s,
    exercises: s.exercises.map((e) => ({ ...e })),
    key: old.key,
    name: keepName ? old.name : s.name,
    group: old.group ?? s.group,
    variant: old.variant ?? s.variant,
  }));
}

/**
 * A new exercise for a plan session, with its movement slot's usual prescription (sets, reps,
 * rest) and 2 reps in reserve; timed exercises (planks, cardio) get a time per set instead.
 */
export function newPlanExercise(exerciseId: string, lookup: ExerciseLookup): PlanExercise | null {
  const info = lookup(exerciseId);
  if (!info) return null;
  const slotId = slotForExercise(info);
  const slot = getSlot(slotId);
  const timed = info.metric === 'duration' || info.metric === 'distance_duration' || info.metric === 'weight_duration';
  const cardio = info.category === 'cardio';
  return {
    slot: cardio ? 'cardio' : (slotId ?? 'custom'),
    exerciseId,
    sets: cardio ? 1 : (slot?.sets ?? 3),
    repMin: timed ? null : (slot?.repMin ?? 8),
    repMax: timed ? null : (slot?.repMax ?? 12),
    rir: timed ? null : 2,
    restSec: cardio ? 0 : (slot?.restSec ?? 90),
    durationSec: timed ? (cardio ? 900 : 45) : null,
    warmups: 0,
    notes: null,
    progression: cardio ? null : defaultProgression(info, { goal: 'hypertrophy', level: 'intermediate', role: slot?.compound ? 'secondary' : 'accessory' }),
  };
}

/** Puts a session (or rest, null) on a day of the cycle. */
export function setDay(d: PlanDraft, day: number, key: string | null): PlanDraft {
  if (day < 0 || day >= d.cycle.length) return d;
  const cycle = [...d.cycle];
  cycle[day] = key;
  return withDays({ ...d, cycle });
}

/** Swaps two days of the cycle ("move Legs to Thursday"). */
export function swapDays(d: PlanDraft, a: number, b: number): PlanDraft {
  if (a === b || a < 0 || b < 0 || a >= d.cycle.length || b >= d.cycle.length) return d;
  const cycle = [...d.cycle];
  [cycle[a], cycle[b]] = [cycle[b] ?? null, cycle[a] ?? null];
  return { ...d, cycle };
}

/** Adds a rest day (or a session) at the end of a rotation. */
export function appendDay(d: PlanDraft, key: string | null = null): PlanDraft {
  if (d.scheduleMode !== 'rotation' || d.cycle.length >= 28) return d;
  return withDays({ ...d, cycle: [...d.cycle, key] });
}

/** Removes a day from a rotation (a rotation keeps at least one session). */
export function removeDay(d: PlanDraft, day: number): PlanDraft {
  if (d.scheduleMode !== 'rotation' || d.cycle.length <= 1) return d;
  const cycle = d.cycle.filter((_, i) => i !== day);
  if (!cycle.some(Boolean)) return d;
  return withDays({ ...d, cycle });
}

/**
 * Switches between fixed weekdays and a rotation. Weekdays → rotation keeps the 7-day order;
 * rotation → weekdays lays the sessions on the first days of a 7-day week, spread out.
 */
export function setScheduleMode(d: PlanDraft, mode: PlanDraft['scheduleMode']): PlanDraft {
  if (d.scheduleMode === mode) return d;
  if (mode === 'rotation') return { ...d, scheduleMode: mode };
  const sessions = d.cycle.filter((x): x is string => !!x);
  if (d.cycle.length === 7) return { ...d, scheduleMode: mode };
  const cycle: (string | null)[] = Array.from({ length: 7 }, () => null);
  const slots = sessions.length >= 7 ? [0, 1, 2, 3, 4, 5, 6] : spread(sessions.length);
  sessions.slice(0, 7).forEach((k, i) => (cycle[slots[i]!] = k));
  return withDays({ ...d, scheduleMode: mode, cycle });
}

/** Days spread over a week (0 = Monday). */
function spread(n: number): number[] {
  const presets: Record<number, number[]> = { 0: [], 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5] };
  return presets[n] ?? [0, 1, 2, 3, 4, 5, 6];
}

/** Keeps `daysPerWeek` in step with the cycle (sessions no day uses are kept but not saved). */
function withDays(d: PlanDraft): PlanDraft {
  const n = d.cycle.filter(Boolean).length;
  const daysPerWeek = d.scheduleMode === 'rotation' ? Math.max(1, Math.round((n * 7) / Math.max(1, d.cycle.length))) : n;
  return { ...d, daysPerWeek };
}

/** Sessions the cycle uses, in order of first use (unused sessions are not saved). */
export function usedSessions(d: PlanDraft): PlanSession[] {
  const keys = [...new Set(d.cycle.filter((x): x is string => !!x))];
  return keys.map((k) => d.sessions.find((s) => s.key === k)).filter((s): s is PlanSession => !!s);
}
