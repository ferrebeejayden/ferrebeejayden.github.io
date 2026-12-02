/** Active-workout document model (pure; shared by the store, repositories and AI logger). */
import { uuid } from './ids';
import type { LoadType, SetType, Side, TrackingMetric } from './types';

export interface DraftSet {
  id: string;
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
  rir: number | null;
  durationSec: number | null;
  distanceM: number | null;
  resistance: number | null;
  tempo: string | null;
  rom: string | null;
  side: Side;
  completed: boolean;
  completedAt: number | null;
  /** Actual rest taken after this set (seconds), recorded when the next set starts. */
  restSec: number | null;
  targetReps: number | null;
  targetWeightKg: number | null;
  notes: string | null;
}

export interface DraftExercise {
  /** exercise_log id */
  id: string;
  exerciseId: string;
  name: string;
  loadType: LoadType;
  metric: TrackingMetric;
  unilateral: boolean;
  mechanic: 'compound' | 'isolation';
  category: string;
  supersetGroup: number | null;
  restSec: number;
  warmupRestSec: number;
  /** Per-exercise rest set explicitly by the user (vs. recommended). */
  customRest: boolean;
  repMin: number;
  repMax: number;
  targetRir: number | null;
  equipmentId: string | null;
  settings: Record<string, string>;
  notes: string | null;
  sets: DraftSet[];
  /** Suggestion shown when the exercise was added (for reference/undo). */
  suggestion?: { weightKg: number | null; targetReps: number | null; reason: string; action: string } | null;
}

export interface WorkoutDraft {
  id: string;
  name: string;
  templateId: string | null;
  scheduledId: string | null;
  programId: string | null;
  gymId: string | null;
  startedAt: number;
  notes: string | null;
  bodyweightKg: number | null;
  isDeload: boolean;
  exercises: DraftExercise[];
  /** Exercise the user is currently working on (for conversational logging). */
  focusExerciseId: string | null;
}

export function newSet(partial: Partial<DraftSet> = {}): DraftSet {
  return {
    id: uuid(),
    setType: 'normal',
    weightKg: null,
    reps: null,
    rpe: null,
    rir: null,
    durationSec: null,
    distanceM: null,
    resistance: null,
    tempo: null,
    rom: null,
    side: 'both',
    completed: false,
    completedAt: null,
    restSec: null,
    targetReps: null,
    targetWeightKg: null,
    notes: null,
    ...partial,
  };
}

export function emptyDraft(name = 'Workout', at = Date.now()): WorkoutDraft {
  return { id: uuid(), name, templateId: null, scheduledId: null, programId: null, gymId: null, startedAt: at, notes: null, bodyweightKg: null, isDeload: false, exercises: [], focusExerciseId: null };
}

export function nextSupersetGroup(d: WorkoutDraft): number {
  return Math.max(0, ...d.exercises.map((e) => e.supersetGroup ?? 0)) + 1;
}

/** True if this exercise is in a superset and is not the last member of its group. */
export function isMidSuperset(d: WorkoutDraft, exIndex: number): boolean {
  const e = d.exercises[exIndex];
  if (e?.supersetGroup == null) return false;
  const next = d.exercises[exIndex + 1];
  return next?.supersetGroup === e.supersetGroup;
}

export function draftStats(d: WorkoutDraft) {
  let sets = 0;
  let done = 0;
  for (const e of d.exercises)
    for (const s of e.sets) {
      sets++;
      if (s.completed) done++;
    }
  return { sets, done, exercises: d.exercises.length };
}

/** Sets with values entered but not ticked complete (asked about on finish). */
export function incompleteFilledSets(d: WorkoutDraft): number {
  return d.exercises.reduce((n, e) => n + e.sets.filter((s) => !s.completed && (s.reps != null || s.weightKg != null || s.durationSec != null)).length, 0);
}

export function hasValues(s: DraftSet): boolean {
  return s.reps != null || s.weightKg != null || s.durationSec != null || s.distanceM != null;
}
