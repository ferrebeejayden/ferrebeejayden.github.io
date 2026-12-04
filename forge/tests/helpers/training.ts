import { startOfDayMs, type DayKey } from '@/core/dates';
import type { LoadType, SetType, Side } from '@/core/types';
import { emptyDraft, newSet, type DraftExercise } from '@/core/workout';
import { getEffectiveExercise } from '@/db/repos/exercises';
import { saveWorkout } from '@/db/repos/sessions';

export interface TestSet {
  w?: number | null;
  r?: number | null;
  rir?: number | null;
  rpe?: number | null;
  type?: SetType;
  side?: Side;
  rest?: number | null;
  /** Per-side detail (left/right reps and optional weights). */
  left?: number | null;
  right?: number | null;
  leftW?: number | null;
  rightW?: number | null;
}

export interface TestExercise {
  id: string;
  loadType?: LoadType;
  equipmentId?: string | null;
  sets: TestSet[];
}

/** Saves a finished workout through the real write path (saveWorkout), at 18:00 on `date`. */
export function logSession(o: { date: DayKey; name?: string; gymId?: string | null; programId?: string | null; templateId?: string | null; bodyweightKg?: number | null; minutes?: number; exercises: TestExercise[] }) {
  const start = startOfDayMs(o.date) + 18 * 3600000;
  const d = emptyDraft(o.name ?? 'Workout', start);
  d.gymId = o.gymId ?? null;
  d.programId = o.programId ?? null;
  d.templateId = o.templateId ?? null;
  d.bodyweightKg = o.bodyweightKg ?? null;
  let t = start;
  for (const e of o.exercises) {
    const ex = getEffectiveExercise(e.id);
    if (!ex) throw new Error(`unknown exercise ${e.id}`);
    const de: DraftExercise = {
      id: `${d.id}-${e.id}`,
      exerciseId: e.id,
      name: ex.name,
      loadType: e.loadType ?? ex.loadType,
      metric: ex.metric,
      unilateral: ex.unilateral,
      mechanic: ex.mechanic,
      category: ex.category,
      supersetGroup: null,
      restSec: ex.restSec,
      warmupRestSec: 60,
      customRest: false,
      repMin: ex.repMin,
      repMax: ex.repMax,
      targetRir: null,
      equipmentId: e.equipmentId ?? null,
      settings: {},
      notes: null,
      sets: e.sets.map((s) => {
        t += 120000;
        return newSet({
          setType: s.type ?? 'normal',
          weightKg: s.w ?? null,
          reps: s.r ?? null,
          rir: s.rir ?? null,
          rpe: s.rpe ?? null,
          side: s.side ?? 'both',
          completed: true,
          completedAt: t,
          restSec: s.rest ?? null,
          leftReps: s.left ?? null,
          rightReps: s.right ?? null,
          leftWeightKg: s.leftW ?? null,
          rightWeightKg: s.rightW ?? null,
        });
      }),
    };
    d.exercises.push(de);
  }
  return saveWorkout(d, { endedAt: start + (o.minutes ?? 60) * 60000 });
}
