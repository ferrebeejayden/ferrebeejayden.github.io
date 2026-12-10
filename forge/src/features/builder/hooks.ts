/** Live data for the workout builder (exercise details, last performance, machines). */
import type { EquipmentType, LoadType, MuscleId } from '@/core/types';
import { exerciseIndex, getEffectiveExercise, type Exercise } from '@/db/repos/exercises';
import type { TemplateExercise } from '@/db/repos/templates';
import { useLive } from '@/hooks/useLive';

import { lastPerformance, listMachines, type LastPerformance, type Machine } from './data';

export interface ExerciseInfo {
  name: string;
  equipment: Exercise['equipment'];
  loadType: LoadType;
  metric: Exercise['metric'];
  primary: MuscleId[];
  secondary: MuscleId[];
  compound: boolean;
  unilateral: boolean;
}

/** Library details (with the user's preferences) for each exercise in the workout. */
export function useExerciseInfo(exerciseIds: readonly string[]): Map<string, ExerciseInfo> {
  const key = [...new Set(exerciseIds)].sort().join('|');
  return useLive(
    () => {
      const out = new Map<string, ExerciseInfo>();
      for (const id of key ? key.split('|') : []) {
        const e = getEffectiveExercise(id);
        if (e)
          out.set(id, {
            name: e.name,
            equipment: e.equipment,
            loadType: e.loadType,
            metric: e.metric,
            primary: e.primary,
            secondary: e.secondary,
            compound: e.mechanic === 'compound',
            unilateral: e.unilateral,
          });
      }
      return out;
    },
    [key],
    ['exercises', 'exercise_prefs'],
  );
}

/** The last time each exercise was done (on its planned machine when it has one), by builder exercise id. */
export function useLastPerformances(exercises: readonly Pick<TemplateExercise, 'id' | 'exerciseId' | 'equipmentId'>[], gymId: string | null): Map<string, LastPerformance | null> {
  const key = exercises.map((e) => `${e.id}:${e.exerciseId}:${e.equipmentId ?? ''}`).join('|');
  return useLive(
    () => {
      const out = new Map<string, LastPerformance | null>();
      const cache = new Map<string, LastPerformance | null>();
      for (const part of key ? key.split('|') : []) {
        const [id, exId, eq] = part.split(':') as [string, string, string];
        const k = `${exId}:${eq}`;
        if (!cache.has(k)) cache.set(k, lastPerformance(exId, eq || null, gymId));
        out.set(id, cache.get(k) ?? null);
      }
      return out;
    },
    [key, gymId],
    ['exercise_logs', 'sets', 'workout_sessions'],
  );
}

export function useMachines(activeGymId: string | null): Machine[] {
  return useLive(() => listMachines(activeGymId), [activeGymId], ['equipment', 'gyms']);
}

export interface LibraryLookup {
  equipmentOf: (id: string) => EquipmentType | null;
  nameOf: (id: string) => string | null;
  /** Like `equipmentOf`, but null for exercises the person hid: use it to suggest new exercises. */
  suggestOf: (id: string) => EquipmentType | null;
}

/** Equipment and name of every visible exercise (for movement suggestions and swaps). */
export function useLibrary(): LibraryLookup {
  return useLive(
    () => {
      const m = new Map(exerciseIndex().map((i) => [i.id, i]));
      return {
        equipmentOf: (id: string) => m.get(id)?.equipment ?? null,
        nameOf: (id: string) => m.get(id)?.name ?? null,
        suggestOf: (id: string) => {
          const i = m.get(id);
          return i && !i.hidden ? i.equipment : null;
        },
      };
    },
    [],
    ['exercises', 'exercise_prefs'],
  );
}
