/** Live data for the plan screens. */
import type { EquipmentContext } from '@/core/training/planResolve';
import type { ExerciseLookup } from '@/core/training/planTypes';
import { exerciseLookup, userEquipmentContext } from '@/db/repos/premade';
import { useLive } from '@/hooks/useLive';

/** Exercise facts for the plan engine (refreshes when exercises change). */
export function usePlanLookup(): ExerciseLookup {
  return useLive(exerciseLookup, [], ['exercises', 'exercise_prefs']);
}

/** The user's equipment and machine/free-weight preference from their profile. */
export function useUserEquipment(): EquipmentContext {
  return useLive(userEquipmentContext, [], ['profile']);
}
