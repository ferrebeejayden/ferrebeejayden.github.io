/**
 * Changes a user can make to a plan before saving it (rename, swap an exercise for another in
 * the same slot, change sets, move days). Pure functions returning a new draft, so the builder
 * can undo by keeping the previous value.
 */
import type { PlanDraft, PlanExercise, PlanSession } from './planTypes';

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
export function swapExercise(d: PlanDraft, key: string, index: number, exerciseId: string): PlanDraft {
  const s = d.sessions.find((x) => x.key === key);
  if (!s || s.exercises.some((e, i) => i !== index && e.exerciseId === exerciseId)) return d;
  return updateExercise(d, key, index, { exerciseId });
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
