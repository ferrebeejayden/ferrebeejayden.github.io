/**
 * Builds what a friend sees when you post a workout or a PR. Only training facts go out: name,
 * date, duration, exercises, set/rep counts and lifted volume. Never body weight (volume and PRs
 * are computed from the weight on the bar only, so bodyweight exercises can't leak it), and never
 * notes, ratings, gyms, nutrition, sleep, photos or health data.
 */
import { summarizeSets } from '@/core/training/load';
import type { LoadType } from '@/core/types';
import { db } from '@/db/driver';
import { getSession, type PrRow } from '@/db/repos/sessions';

import type { ExerciseSummary, NewPost, PrKindShared } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round1 = (v: number) => Math.round(v * 10) / 10;
const clean = (s: string, max: number) =>
  s
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, max) || 'Workout';

/** Load types whose e1RM/volume do not depend on the lifter's body weight. */
const EXTERNAL_LOAD: readonly LoadType[] = ['total', 'stack', 'per_side', 'per_dumbbell'];

export function workoutPost(sessionId: string): Extract<NewPost, { kind: 'workout' }> | null {
  const d = getSession(sessionId);
  if (!d || d.session.ended_at == null) return null;
  let sets = 0;
  let volume = 0;
  const exercises: ExerciseSummary[] = [];
  for (const l of d.logs) {
    const working = l.sets.filter((s) => s.completed && s.set_type !== 'warmup');
    if (!working.length) continue;
    // No body weight in the context: bodyweight exercises count only added load.
    const v = summarizeSets(
      working.map((s) => ({ setType: s.set_type, weightKg: s.weight_kg, reps: s.reps, rir: s.rir, rpe: s.rpe, completed: true })),
      l.load_type,
      {},
    );
    sets += v.workingSets;
    volume += v.workingVolumeKg;
    const same = exercises.find((e) => e.name === clean(l.exercise_name, 80));
    if (same) {
      same.sets += v.workingSets;
      same.reps += v.reps;
    } else if (exercises.length < 40) exercises.push({ name: clean(l.exercise_name, 80), sets: v.workingSets, reps: v.reps });
  }
  if (!sets) return null;
  return {
    kind: 'workout',
    source_id: d.session.id,
    title: clean(d.session.name, 80),
    performed_on: d.session.date,
    duration_sec: clamp(Math.round(d.session.duration_sec ?? 0), 0, 86400),
    exercise_count: clamp(exercises.length, 0, 100),
    set_count: clamp(sets, 0, 2000),
    volume_kg: clamp(round1(volume), 0, 2_000_000),
    exercises: exercises.map((e) => ({ name: e.name, sets: clamp(e.sets, 0, 100), reps: clamp(e.reps, 0, 10000) })),
  };
}

/** Whether a PR can be shared without revealing body weight. */
export function prShareable(kind: string, loadType: LoadType | null): boolean {
  if (['weight', 'reps_at_weight', 'reps', 'duration', 'distance'].includes(kind)) return true;
  return loadType != null && EXTERNAL_LOAD.includes(loadType);
}

/**
 * Stable id for a PR post: PR rows get new ids whenever history is recomputed (after an edit or
 * import), so posts are keyed by session + exercise + kind (+ weight for reps-at-weight).
 */
export function prSourceId(pr: Pick<PrRow, 'session_id' | 'exercise_id' | 'kind' | 'weight_kg'>): string {
  const key = `${pr.exercise_id}|${pr.kind}|${pr.weight_kg ?? ''}`;
  let h = 5381;
  for (let i = 0; i < key.length; i++) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0;
  return `${pr.session_id.slice(0, 64)}:${h.toString(36)}`;
}

export function prPost(pr: PrRow, exerciseName: string): Extract<NewPost, { kind: 'pr' }> | null {
  if (!prShareable(pr.kind, pr.load_type)) return null;
  const date = db().get<{ date: string }>('SELECT date FROM workout_sessions WHERE id = ?', [pr.session_id])?.date;
  if (!date) return null;
  return {
    kind: 'pr',
    source_id: prSourceId(pr),
    title: clean(exerciseName, 80),
    performed_on: date,
    pr_kind: pr.kind as PrKindShared,
    pr_value: clamp(Math.round(pr.value * 100) / 100, 0, 10_000_000),
    pr_weight_kg: pr.weight_kg == null ? null : clamp(Math.round(pr.weight_kg * 100) / 100, 0, 2000),
    pr_reps: pr.reps == null ? null : clamp(Math.round(pr.reps), 0, 10000),
  };
}

/** PRs (shareable ones only) for a session, newest first, with exercise names. */
export function sessionPrs(sessionId: string): (PrRow & { exercise_name: string })[] {
  return db()
    .all<PrRow & { exercise_name: string }>(
      `SELECT p.*, COALESCE((SELECT exercise_name FROM exercise_logs l WHERE l.session_id = p.session_id AND l.exercise_id = p.exercise_id LIMIT 1), e.name, 'Exercise') AS exercise_name
       FROM personal_records p LEFT JOIN exercises e ON e.id = p.exercise_id WHERE p.session_id = ? AND p.deleted_at IS NULL ORDER BY p.achieved_at DESC`,
      [sessionId],
    )
    .filter((p) => prShareable(p.kind, p.load_type));
}
