/**
 * What the plan builder reads from and writes to the database: the profile and training
 * preferences for the prefill, hidden exercises, the active gym's missing equipment, and saving
 * the finished plan (plus the answers, when the user keeps "Remember these answers" on).
 */
import type { PlanDraft, ExerciseLookup } from '@/core/training/planTypes';
import type { EquipmentType, FitnessGoal } from '@/core/types';
import { hiddenExerciseIds } from '@/db/repos/exercises';
import { getGym, gymUnavailableEquipment } from '@/db/repos/gyms';
import { savePlanCopy, type SavedPlan } from '@/db/repos/premade';
import { getActiveGoal, getPreferences, getProfile, updateProfile } from '@/db/repos/settings';

import { profilePatch, type BuilderAnswers, type ProfileFacts } from './answers';

export interface BuilderEnv {
  facts: ProfileFacts;
  goal: FitnessGoal | null;
  /** Exercises hidden in the library (never suggested). */
  hidden: Set<string>;
  /** Equipment marked unavailable at the active gym. */
  unavailable: EquipmentType[];
  gymName: string | null;
}

export function loadBuilderEnv(): BuilderEnv {
  const p = getProfile();
  const gymId = getPreferences().active_gym_id;
  const gym = gymId ? getGym(gymId) : null;
  return {
    facts: { training_days: p.training_days, session_minutes: p.session_minutes, experience: p.experience, equipment_access: p.equipment_access, training_prefs: p.training_prefs },
    goal: getActiveGoal()?.type ?? null,
    hidden: hiddenExerciseIds(),
    unavailable: gym ? gymUnavailableEquipment(gym.id) : [],
    gymName: gym?.name ?? null,
  };
}

/**
 * Saves the plan as new saved workouts and a draft training plan (premade data is only read),
 * then, when asked, the answers to the training preferences and experience. Nothing else in the
 * profile changes: session length and training days stay as they are.
 */
export function saveBuilderPlan(draft: PlanDraft, lookup: ExerciseLookup, opts: { weekStart: number; remember?: BuilderAnswers | null }): SavedPlan {
  const saved = savePlanCopy(draft, lookup, { weekStart: opts.weekStart });
  if (opts.remember) updateProfile(profilePatch(getProfile(), opts.remember));
  return saved;
}
