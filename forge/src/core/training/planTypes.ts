/**
 * Vocabulary shared by premade training plans, the guided plan builder and the screens that
 * preview them. Pure types and small constants (no database, no React), so the plan engine,
 * the premade data and the tests all agree on one shape.
 *
 * A plan is described as a `PlanDraft`: named sessions (each a list of exercises filling
 * movement slots) and a cycle that places them on days. Premade plans and generated plans both
 * resolve to a draft; saving a draft creates the user's own saved workouts and a training plan.
 */
import type { DayEquipment } from './dayEquipment';
import type { ProgressionMethod } from './progression';
import type { EquipmentType, ExerciseCategory, Experience, FocusArea, Mechanic, MovementPattern, MuscleGroup, MuscleId, TrackingMetric } from '../types';

export type PlanLevel = Experience;
export type PlanGoal = 'hypertrophy' | 'strength' | 'powerlifting' | 'general';
/** Where the plan is meant to be trained. */
export type PlanEquipment = 'gym' | 'machines' | 'home_dumbbell' | 'minimal' | 'bodyweight';
/**
 * How muscles are divided across sessions.
 *  full_body     Full body (1–3 days; A/B/C variations)
 *  upper_lower   Upper / Lower (2, 4 or 6 days)
 *  ulf           Upper / Lower / Full body (3 days)
 *  ppl           Push / Pull / Legs (3 or 6 days)
 *  ppl_upper     Push / Pull / Legs + Upper (4 days)
 *  ul_ppl        Push / Pull / Legs + Upper / Lower (5 days)
 *  pairs_ul      Chest & back, Shoulders & arms, Legs, Upper, Lower (5 days)
 *  arnold        Chest & back, Shoulders & arms, Legs (3 or 6 days)
 *  bro           One or two muscle groups a day (4 days paired, 5 days one each)
 *  powerlifting  Squat, bench and deadlift days
 *  custom        The user's own days (no generated sessions)
 *  priority      Upper / Lower twice + a focus day for the user's chosen muscles (5 days)
 */
export type PlanSplit = 'full_body' | 'upper_lower' | 'ulf' | 'ppl' | 'ppl_upper' | 'ul_ppl' | 'pairs_ul' | 'arnold' | 'bro' | 'powerlifting' | 'custom' | 'priority';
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
  ulf: 'Upper / Lower / Full',
  ppl_upper: 'Push / Pull / Legs + Upper',
  pairs_ul: 'Chest & back, Arms & shoulders, Legs + Upper / Lower',
  custom: 'Custom',
  priority: 'Muscle priority',
};

/**
 * What a session trains, so any session of the same kind can fill a plan's slot ("Push A" can be
 * any push variation). `active_recovery` is a light day (walk, mobility), never a hard session.
 */
export type SessionKind =
  | 'full_body'
  | 'upper'
  | 'lower'
  | 'push'
  | 'pull'
  | 'legs'
  | 'chest_back'
  | 'shoulders_arms'
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'arms'
  | 'core'
  | 'strength'
  | 'conditioning'
  | 'mobility'
  | 'active_recovery';

export const SESSION_KIND_LABELS: Record<SessionKind, string> = {
  full_body: 'Full body',
  upper: 'Upper',
  lower: 'Lower',
  push: 'Push',
  pull: 'Pull',
  legs: 'Legs',
  chest_back: 'Chest & back',
  shoulders_arms: 'Shoulders & arms',
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  arms: 'Arms',
  core: 'Core',
  strength: 'Strength',
  conditioning: 'Conditioning',
  mobility: 'Mobility',
  active_recovery: 'Active recovery',
};

/**
 * Filterable facts about a premade session. Equipment tags describe what it needs as written
 * (`machine` = mostly machines and cables; `free_weight` = mostly barbells and dumbbells;
 * `home` = dumbbells and a bench; `bodyweight` = no equipment; `limited` = a few common pieces).
 * `lvhe` = low volume, high effort: few working sets taken close to failure (RIR 0–1).
 */
export type SessionTag =
  | 'balanced'
  | 'machine'
  | 'free_weight'
  | 'home'
  | 'dumbbell'
  | 'bodyweight'
  | 'limited'
  | 'beginner'
  | 'lvhe'
  | 'short'
  | 'strength'
  | 'hypertrophy'
  | 'athletic';

export const SESSION_TAG_LABELS: Record<SessionTag, string> = {
  balanced: 'Balanced',
  machine: 'Machines',
  free_weight: 'Free weights',
  home: 'Home gym',
  dumbbell: 'Dumbbells only',
  bodyweight: 'Bodyweight',
  limited: 'Limited equipment',
  beginner: 'Beginner friendly',
  lvhe: 'Low volume, high effort',
  short: 'Short',
  strength: 'Strength',
  hypertrophy: 'Muscle building',
  athletic: 'Athletic',
};

/** One option the split recommender offers for the user's answers (see recommendSplits). */
export interface SplitRecommendation {
  split: PlanSplit;
  daysPerWeek: number;
  /** "Push / Pull / Legs ×2". */
  name: string;
  /** Session names in order, rest days excluded ("Push A", "Pull A", …). */
  sessions: string[];
  /** The best fit for these answers (exactly one option is). */
  recommended: boolean;
  /** Why it suits this user, in plain words, from their answers. */
  why: string[];
  /** Times a week each muscle group is trained directly. */
  frequency: Partial<Record<MuscleGroup, number>>;
  /** Estimated minutes for a typical session. */
  sessionMinutes: number;
  /** Likely range of a session's length, shortest to longest session (from the same estimator). */
  sessionRange: [number, number];
  /** Estimated weekly working sets per muscle group (direct = 1, secondary = 0.5). Not additive: one bench press set counts for chest, shoulders and arms. */
  weeklySets: Partial<Record<MuscleGroup, number>>;
  /** Working sets actually done in a week (each set once; warm-ups, mobility and recovery work left out). */
  workingSets: number;
  /** How recovery works between sessions ("each muscle gets at least 48 h…"). */
  recovery: string;
  advantages: string[];
  tradeoffs: string[];
}

/** Where a focus area sits on the diagram and which muscles and movements train it. */
export interface FocusAreaInfo {
  label: string;
  group: MuscleGroup;
  /** Diagram side(s) the area is drawn on. */
  side: 'front' | 'back';
  /** Muscle ids that count as training this area. */
  muscles: readonly MuscleId[];
  /** For areas narrower than a muscle id: the movement patterns that train it (upper chest → incline press). */
  patterns?: readonly MovementPattern[];
}

export const FOCUS_AREA_INFO: Record<FocusArea, FocusAreaInfo> = {
  upper_chest: { label: 'Upper chest', group: 'Chest', side: 'front', muscles: ['chest'], patterns: ['incline_push'] },
  chest: { label: 'Chest', group: 'Chest', side: 'front', muscles: ['chest'] },
  front_delts: { label: 'Front delts', group: 'Shoulders', side: 'front', muscles: ['front_delts'] },
  side_delts: { label: 'Side delts', group: 'Shoulders', side: 'front', muscles: ['side_delts'] },
  rear_delts: { label: 'Rear delts', group: 'Shoulders', side: 'back', muscles: ['rear_delts'] },
  triceps: { label: 'Triceps', group: 'Arms', side: 'back', muscles: ['triceps'] },
  biceps: { label: 'Biceps', group: 'Arms', side: 'front', muscles: ['biceps'] },
  forearms: { label: 'Forearms', group: 'Arms', side: 'front', muscles: ['forearms'] },
  lats: { label: 'Lats', group: 'Back', side: 'back', muscles: ['lats'] },
  upper_back: { label: 'Upper back', group: 'Back', side: 'back', muscles: ['upper_back'] },
  traps: { label: 'Traps', group: 'Back', side: 'back', muscles: ['traps'] },
  lower_back: { label: 'Lower back', group: 'Back', side: 'back', muscles: ['lower_back'] },
  abs: { label: 'Abs', group: 'Core', side: 'front', muscles: ['abs'] },
  obliques: { label: 'Obliques', group: 'Core', side: 'front', muscles: ['obliques'] },
  quads: { label: 'Quads', group: 'Legs', side: 'front', muscles: ['quads'] },
  hamstrings: { label: 'Hamstrings', group: 'Legs', side: 'back', muscles: ['hamstrings'] },
  glutes: { label: 'Glutes', group: 'Legs', side: 'back', muscles: ['glutes'] },
  calves: { label: 'Calves', group: 'Legs', side: 'back', muscles: ['calves'] },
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
  /**
   * 1.5.1: reps in reserve on the last working set when it differs from `rir` (a harder last
   * set). Saved workouts keep a target per set, so the last set carries it.
   */
  lastSetRir?: number | null;
  restSec: number;
  /** Timed sets (planks, cardio), seconds per set. */
  durationSec?: number | null;
  /** Warm-up sets before the working sets (main lifts). */
  warmups?: number;
  notes?: string | null;
  /**
   * 1.6 (TR-10): how the lift progresses once saved (core/training/progression.ts). Missing =
   * the usual default: double progression for weight × reps, reps for reps-only work.
   */
  progression?: ProgressionMethod | null;
  /**
   * 1.7: why the generator chose this exercise, as short plain sentences ("Why this exercise?").
   * Only generated plans carry it; it is not saved with a workout.
   */
  why?: readonly string[] | null;
  /** 1.7: an exercise the user locked: rebuilding the plan keeps it. */
  locked?: boolean;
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
  /** 1.5: which plan slots it can fill (defaults from `group` when missing). */
  kind?: SessionKind;
  /** 1.5: filterable facts (equipment, level, style). */
  tags?: SessionTag[];
  /** 1.5: the areas this variation stresses most ("upper chest", "rear delts"). */
  emphasis?: FocusArea[];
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
  /** 1.5.1: where this workout is trained when that differs from the plan ("Home dumbbells" on Saturday). Optional. */
  equipment?: DayEquipment | null;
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
  /**
   * 1.7: the movement family its equipment versions share ('biceps-curl', 'leg-curl'), so a
   * workout doesn't hold two versions of one movement when a different one would complement it.
   */
  family?: string | null;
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
