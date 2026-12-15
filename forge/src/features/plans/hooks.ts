/** Live data for the plan screens. */
import { useMemo } from 'react';

import type { EquipmentContext } from '@/core/training/planResolve';
import type { ExerciseLookup } from '@/core/training/planTypes';
import type { VariationPrefs } from '@/data/premade';
import { exerciseLookup, userEquipmentContext } from '@/db/repos/premade';
import { useLive } from '@/hooks/useLive';
import { useProfile } from '@/hooks/usePrefs';

import { prefillAnswers } from './builder/answers';
import { premadeMinutes, variationPrefs } from './builder/slots';

/** Exercise facts for the plan engine (refreshes when exercises change). */
export function usePlanLookup(): ExerciseLookup {
  return useLive(exerciseLookup, [], ['exercises', 'exercise_prefs']);
}

/** The user's equipment and machine/free-weight preference from their profile. */
export function useUserEquipment(): EquipmentContext {
  return useLive(userEquipmentContext, [], ['profile']);
}

/** What the user's settings say about workout versions (level, equipment, focus, goal), for ranking them. */
export function useVariationPrefs(): VariationPrefs {
  const lookup = usePlanLookup();
  const user = useUserEquipment();
  const p = useProfile();
  return useMemo(() => {
    const { answers } = prefillAnswers({ training_days: p.training_days, session_minutes: p.session_minutes, experience: p.experience, equipment_access: p.equipment_access, training_prefs: p.training_prefs });
    return variationPrefs(answers, premadeMinutes(user, lookup));
  }, [p, user, lookup]);
}
