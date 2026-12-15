/**
 * What the plan builder reads from and writes to the database: the profile and training
 * preferences for the prefill, hidden exercises, the active gym's missing equipment, and saving
 * the finished plan (plus the answers, when the user keeps "Remember these answers" on).
 */
import type { DayKey } from '@/core/dates';
import type { PlanDraft, ExerciseLookup } from '@/core/training/planTypes';
import type { EquipmentType, FitnessGoal } from '@/core/types';
import { hiddenExerciseIds } from '@/db/repos/exercises';
import { getGym, gymUnavailableEquipment } from '@/db/repos/gyms';
import { savePlanCopy, type PlanLength, type SavedPlan } from '@/db/repos/premade';
import { activatePlan, type OtherPlanChoice } from '@/db/repos/programs';
import { getActiveGoal, getPreferences, getProfile, updatePreferences, updateProfile } from '@/db/repos/settings';
import { withTodayWorkout } from '@/features/home/layout';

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

/** Starting the plan as it is saved: its day 1, the first day to schedule, and what happens to the plan followed now. */
export interface Activation {
  startDate: DayKey;
  from: DayKey;
  other?: OtherPlanChoice;
}

/**
 * Saves the plan as new saved workouts and a training plan (premade data is only read). With
 * `activate` the plan starts at once and fills the calendar; otherwise it stays a draft. Then,
 * when asked, the answers go to the training preferences and experience. Nothing else in the
 * profile changes: session length and training days stay as they are. Returns `homeAdded` when
 * today's workout joined a Home still in its default layout (see withTodayWorkout).
 */
export function saveBuilderPlan(
  draft: PlanDraft,
  lookup: ExerciseLookup,
  opts: { weekStart: number; remember?: BuilderAnswers | null; length?: PlanLength | null; activate?: Activation | null },
): SavedPlan & { homeAdded: boolean } {
  const saved = savePlanCopy(draft, lookup, { weekStart: opts.weekStart, length: opts.length });
  let homeAdded = false;
  if (opts.activate) {
    activatePlan(saved.programId, opts.activate.startDate, { from: opts.activate.from, other: opts.activate.other });
    const home = withTodayWorkout(getPreferences().dashboard);
    if (home) {
      updatePreferences({ dashboard: home });
      homeAdded = true;
    }
  }
  if (opts.remember) updateProfile(profilePatch(getProfile(), opts.remember));
  return { ...saved, homeAdded };
}
