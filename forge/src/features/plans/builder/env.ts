/**
 * What the plan builder reads from and writes to the database: the profile and training
 * preferences for the prefill, hidden exercises, the active gym's missing equipment, and saving
 * the finished plan (plus the answers, when the user keeps "Remember these answers" on).
 */
import type { DayKey } from '@/core/dates';
import type { LockedExercise } from '@/core/training/planGenerator';
import type { PlanDraft, ExerciseLookup } from '@/core/training/planTypes';
import type { ExerciseHistory } from '@/core/training/selection';
import { homeSlot } from '@/core/training/slots';
import type { EquipmentType, FitnessGoal } from '@/core/types';
import { favoriteExerciseIds, hiddenExerciseIds } from '@/db/repos/exercises';
import { exerciseHistory } from '@/db/repos/exerciseLog';
import { getGym, gymUnavailableEquipment } from '@/db/repos/gyms';
import { savePlanCopy, type PlanLength, type SavedPlan } from '@/db/repos/premade';
import { activatePlan, activeProgram, type OtherPlanChoice } from '@/db/repos/programs';
import { getTemplate } from '@/db/repos/templates';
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
  /** 1.7: starred exercises, preferred where they fit. */
  favorites: Set<string>;
  /** 1.7: the last 180 days of the log, per exercise. */
  history: Map<string, ExerciseHistory>;
  /** 1.7: exercises the user locked into generated plans. */
  locked: LockedExercise[];
  /** 1.7: the plan followed now, by workout name: its exercises are kept where they fit. */
  current: { name: string; sessions: Record<string, string[]> } | null;
}

/** A saved workout's name without the " (2)" added to keep names unique. */
const baseName = (n: string) => n.replace(/\s*\(\d+\)$/, '').trim();

/** The active plan's workouts and their exercises, by workout name (null without an active plan). */
function currentPlan(): BuilderEnv['current'] {
  const p = activeProgram();
  if (!p) return null;
  const sessions: Record<string, string[]> = {};
  for (const id of new Set(p.days.flatMap((d) => (d.templateId && d.kind !== 'rest' ? [d.templateId] : [])))) {
    const t = getTemplate(id);
    if (t && t.exercises.length) sessions[baseName(t.name)] = t.exercises.map((e) => e.exerciseId);
  }
  return Object.keys(sessions).length ? { name: p.name, sessions } : null;
}

/** 1.7: what the generator keeps, by workout name: each exercise with the slot it fills. */
export function keepOf(sessions: Record<string, readonly string[]>, lookup: ExerciseLookup): Record<string, { exerciseId: string; slot: string }[]> {
  const out: Record<string, { exerciseId: string; slot: string }[]> = {};
  for (const [name, ids] of Object.entries(sessions)) {
    const list = ids.flatMap((id) => {
      const info = lookup(id);
      const slot = info ? homeSlot(info) : null;
      return slot ? [{ exerciseId: id, slot }] : [];
    });
    if (list.length) out[name] = list;
  }
  return out;
}

/** The sessions of a draft as `keepOf` takes them (recovery days left out). */
export function draftSessions(d: Pick<PlanDraft, 'sessions'>): Record<string, string[]> {
  return Object.fromEntries(d.sessions.filter((s) => s.category !== 'recovery' && s.exercises.length).map((s) => [s.name, s.exercises.map((e) => e.exerciseId)]));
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
    favorites: favoriteExerciseIds(),
    history: exerciseHistory(),
    locked: (p.training_prefs?.lockedExercises ?? []).filter((x) => typeof x?.exerciseId === 'string' && x.exerciseId),
    current: currentPlan(),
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
  opts: { weekStart: number; remember?: BuilderAnswers | null; length?: PlanLength | null; activate?: Activation | null; locked?: LockedExercise[] | null },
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
  // 1.7: locks are the user's explicit choice: saved whether or not the answers are remembered.
  if (opts.locked) {
    const tp = getProfile().training_prefs ?? {};
    const lockedExercises = opts.locked.map((x) => ({ exerciseId: x.exerciseId, session: x.session ?? null }));
    if (JSON.stringify(tp.lockedExercises ?? []) !== JSON.stringify(lockedExercises)) updateProfile({ training_prefs: { ...tp, lockedExercises } });
  }
  return { ...saved, homeAdded };
}
