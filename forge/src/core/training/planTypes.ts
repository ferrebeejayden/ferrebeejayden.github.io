/**
 * Vocabulary shared by premade training plans, the guided plan builder and the screens that
 * preview them. Pure types and small constants (no database, no React), so the plan engine,
 * the premade data and the tests all agree on one shape.
 *
 * A plan is described as a `PlanDraft`: named sessions (each a list of exercises filling
 * movement slots) and a cycle that places them on days. Premade plans and generated plans both
 * resolve to a draft; saving a draft creates the user's own saved workouts and a training plan.
 */
import type { EquipmentType, ExerciseCategory, Experience, Mechanic, MovementPattern, MuscleGroup, MuscleId, TrackingMetric } from '../types';

export type PlanLevel = Experience;
export type PlanGoal = 'hypertrophy' | 'strength' | 'powerlifting' | 'general';
/** Where the plan is meant to be trained. */
export type PlanEquipment = 'gym' | 'machines' | 'home_dumbbell' | 'minimal' | 'bodyweight';
/** How muscles are divided across sessions. */
export type PlanSplit = 'full_body' | 'upper_lower' | 'ppl' | 'ul_ppl' | 'arnold' | 'bro' | 'powerlifting';
/** Mirrors the UI's training categories (colour of cards and tags). */
export type PlanCategory = 'strength' | 'hypertrophy' | 'cardio' | 'mobility' | 'recovery';
/** "calendar" = fixed weekdays; "rotation" = the sequence repeats whatever the weekday. */
export type PlanScheduleMode = 'calendar' | 'rotation';

export const LEVEL_LABELS: Record<PlanLevel, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
export const GOAL_LABELS: Record<PlanGoal, string> = { hypertrophy: 'Build muscle', strength: 'Get stronger', powerlifting: 'Powerlifting', general: 'General fitness' };
export const EQUIPMENT_PLAN_LABELS: Record<PlanEquipment, string> = {
  gym: 'Full gym',
  machines: 'Machines only',
  home_dumbbell: 'Home dumbbells',
  minimal: 'Minimal equipment',
  bodyweight: 'Bodyweight',
};
export const SPLIT_LABELS: Record<PlanSplit, string> = {
  full_body: 'Full body',
  upper_lower: 'Upper / Lower',
  ppl: 'Push / Pull / Legs',
  ul_ppl: 'Upper / Lower + PPL',
  arnold: 'Arnold split',
  bro: 'Body-part split',
  powerlifting: 'Powerlifting',
};

/** One exercise of a resolved session (what will be saved). */
export interface PlanExercise {
  /** Movement slot it fills (see slots.ts), so it can be swapped like-for-like. */
  slot: string;
  exerciseId: string;
  /** Working sets. */
  sets: number;
  repMin: number | null;
  repMax: number | null;
  /** Target reps in reserve on working sets. */
  rir: number | null;
  restSec: number;
  /** Timed sets (planks, cardio), seconds per set. */
  durationSec?: number | null;
  /** Warm-up sets before the working sets (main lifts). */
  warmups?: number;
  notes?: string | null;
}

/** A premade exercise: the preferred exercise is optional (the slot's best fit is used otherwise). */
export interface PremadeExercise extends Omit<PlanExercise, 'exerciseId'> {
  /** Preferred exercise (canonical library ID). */
  exerciseId?: string;
  /** Other good choices, tried before the slot's general picks. */
  alts?: string[];
  /** Keep this exact exercise whatever the equipment preference (competition lifts). */
  fixed?: boolean;
}

export interface PremadeSession {
  id: string;
  /** Name inside a plan ("Push A"). */
  name: string;
  /** Name when saved on its own ("Push"); defaults to `name`. */
  title?: string;
  /** Variations of the same session share a group and differ by `variant` ("A", "B"). */
  group: string;
  variant?: string;
  description: string;
  /** Short muscle focus ("Chest, shoulders & triceps"). */
  focus: string;
  category: PlanCategory;
  level: PlanLevel;
  equipment: PlanEquipment;
  /** Shown in the "Premade workouts" library. */
  featured?: boolean;
  warmupNotes?: string;
  exercises: PremadeExercise[];
}

export interface PremadePlan {
  id: string;
  name: string;
  description: string;
  /** Two or three short reasons to pick this plan. */
  highlights: string[];
  split: PlanSplit;
  daysPerWeek: number;
  level: PlanLevel;
  goal: PlanGoal;
  equipment: PlanEquipment;
  category: PlanCategory;
  /** Weeks of training including the deload week. */
  lengthWeeks: number;
  scheduleMode: PlanScheduleMode;
  /**
   * Session IDs (null = rest). Calendar plans list 7 days starting on Monday; rotation plans
   * list one cycle in order.
   */
  schedule: (string | null)[];
  /** The last week is a deload when set. */
  deload?: { note: string } | null;
  /** Plan-wide changes to the shared sessions (e.g. one more set on isolation work). */
  adjust?: PlanAdjust;
}

export interface PlanAdjust {
  setDelta?: number;
  rirDelta?: number;
  /** Which exercises the change applies to (default "all"). */
  scope?: 'all' | 'isolation';
}

/** A session ready to preview, edit and save. */
export interface PlanSession {
  /** Unique within the draft; the cycle refers to sessions by key. */
  key: string;
  name: string;
  group: string | null;
  variant: string | null;
  /** Premade session it came from (null when generated). */
  sourceId: string | null;
  focus: string;
  category: PlanCategory;
  notes: string | null;
  warmupNotes: string | null;
  exercises: PlanExercise[];
}

export interface PlanDraft {
  /** Premade plan ID, "custom" for a generated plan. */
  sourceId: string | null;
  name: string;
  description: string;
  goal: PlanGoal;
  level: PlanLevel;
  split: PlanSplit;
  equipment: PlanEquipment;
  category: PlanCategory;
  daysPerWeek: number;
  scheduleMode: PlanScheduleMode;
  /** Session keys per day (null = rest). Calendar: 7 days from Monday. Rotation: one cycle. */
  cycle: (string | null)[];
  /** Weeks of training including the deload week. */
  lengthWeeks: number;
  deload: { note: string } | null;
  sessions: PlanSession[];
  /** Why the plan looks the way it does (generated plans). */
  reasons?: string[];
}

/** What the plan engine needs to know about an exercise (library or the user's own). */
export interface ExerciseInfo {
  id: string;
  name: string;
  equipment: EquipmentType;
  primary: readonly MuscleId[];
  secondary: readonly MuscleId[];
  pattern: MovementPattern;
  mechanic: Mechanic;
  metric: TrackingMetric;
  category: ExerciseCategory;
  unilateral: boolean;
}

export type ExerciseLookup = (id: string) => ExerciseInfo | null;

/** Muscle areas a user can prioritise in the builder (and how they map to muscles). */
export const PRIORITY_AREAS = {
  chest: { label: 'Chest', group: 'Chest', muscles: ['chest'] },
  back: { label: 'Back', group: 'Back', muscles: ['lats', 'upper_back'] },
  shoulders: { label: 'Shoulders', group: 'Shoulders', muscles: ['side_delts', 'rear_delts'] },
  arms: { label: 'Arms', group: 'Arms', muscles: ['biceps', 'triceps'] },
  quads: { label: 'Quads', group: 'Legs', muscles: ['quads'] },
  hamstrings: { label: 'Hamstrings', group: 'Legs', muscles: ['hamstrings'] },
  glutes: { label: 'Glutes', group: 'Legs', muscles: ['glutes'] },
  calves: { label: 'Calves', group: 'Legs', muscles: ['calves'] },
  abs: { label: 'Abs', group: 'Core', muscles: ['abs', 'obliques'] },
} as const satisfies Record<string, { label: string; group: MuscleGroup; muscles: readonly MuscleId[] }>;
export type PriorityArea = keyof typeof PRIORITY_AREAS;
export const PRIORITY_AREA_IDS = Object.keys(PRIORITY_AREAS) as PriorityArea[];

/** Areas covered by a list of muscles (from saved training preferences). */
export function areasFromMuscles(muscles: readonly MuscleId[] | undefined): PriorityArea[] {
  if (!muscles?.length) return [];
  return PRIORITY_AREA_IDS.filter((a) => (PRIORITY_AREAS[a].muscles as readonly MuscleId[]).some((m) => muscles.includes(m)));
}

/** Muscles for a list of areas (to save back to training preferences). */
export function musclesFromAreas(areas: readonly PriorityArea[]): MuscleId[] {
  return [...new Set(areas.flatMap((a) => PRIORITY_AREAS[a].muscles as readonly MuscleId[]))];
}

/** "Push A" from a name and variant (the variant is only appended when missing). */
export function sessionDisplayName(name: string, variant: string | null | undefined): string {
  return variant && !name.endsWith(` ${variant}`) ? `${name} ${variant}` : name;
}
