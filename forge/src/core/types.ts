/**
 * Shared domain vocabulary. Pure TypeScript — no React Native imports — so it can be
 * used by the database layer, domain logic, data generators and unit tests alike.
 *
 * Canonical storage units (everything in the database uses these):
 *   mass      → kilograms (REAL)
 *   length    → centimetres (body) / metres (distance)
 *   volume    → millilitres
 *   energy    → kilocalories
 *   duration  → seconds
 *   time      → epoch milliseconds (INTEGER)
 *   day       → local calendar date string 'YYYY-MM-DD'
 */

import type { AvatarFigure } from './avatar/figure';

export const MUSCLES = [
  'chest',
  'front_delts',
  'side_delts',
  'rear_delts',
  'biceps',
  'triceps',
  'forearms',
  'abs',
  'obliques',
  'lats',
  'upper_back',
  'traps',
  'lower_back',
  'glutes',
  'quads',
  'hamstrings',
  'adductors',
  'abductors',
  'calves',
  'hip_flexors',
  'neck',
] as const;
export type MuscleId = (typeof MUSCLES)[number];

export const MUSCLE_LABELS: Record<MuscleId, string> = {
  chest: 'Chest',
  front_delts: 'Front delts',
  side_delts: 'Side delts',
  rear_delts: 'Rear delts',
  biceps: 'Biceps',
  triceps: 'Triceps',
  forearms: 'Forearms',
  abs: 'Abs',
  obliques: 'Obliques',
  lats: 'Lats',
  upper_back: 'Upper back',
  traps: 'Traps',
  lower_back: 'Lower back',
  glutes: 'Glutes',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  adductors: 'Adductors',
  abductors: 'Abductors',
  calves: 'Calves',
  hip_flexors: 'Hip flexors',
  neck: 'Neck',
};

/** Coarse groups used for weekly-volume summaries. */
export const MUSCLE_GROUPS = {
  Chest: ['chest'],
  Back: ['lats', 'upper_back', 'traps', 'lower_back'],
  Shoulders: ['front_delts', 'side_delts', 'rear_delts'],
  Arms: ['biceps', 'triceps', 'forearms'],
  Legs: ['quads', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors', 'hip_flexors'],
  Core: ['abs', 'obliques'],
} as const satisfies Record<string, readonly MuscleId[]>;
export type MuscleGroup = keyof typeof MUSCLE_GROUPS;

export const EQUIPMENT = [
  'barbell',
  'dumbbell',
  'ez_bar',
  'trap_bar',
  'cable',
  'smith_machine',
  'machine_plate', // generic plate-loaded machine
  'machine_selectorized', // generic pin/stack machine
  'hammer_strength', // Hammer Strength plate-loaded line
  'mts', // Hammer Strength MTS line
  'kettlebell',
  'band',
  'bodyweight',
  'assisted_machine',
  'landmine',
  'sled',
  'medicine_ball',
  'suspension',
  'cardio_machine',
  'other',
] as const;
export type EquipmentType = (typeof EQUIPMENT)[number];

export const EQUIPMENT_LABELS: Record<EquipmentType, string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  ez_bar: 'EZ bar',
  trap_bar: 'Trap bar',
  cable: 'Cable',
  smith_machine: 'Smith machine',
  machine_plate: 'Plate-loaded machine',
  machine_selectorized: 'Selectorized machine',
  hammer_strength: 'Hammer Strength',
  mts: 'MTS',
  kettlebell: 'Kettlebell',
  band: 'Resistance band',
  bodyweight: 'Bodyweight',
  assisted_machine: 'Assisted machine',
  landmine: 'Landmine',
  sled: 'Sled',
  medicine_ball: 'Medicine ball',
  suspension: 'Suspension trainer',
  cardio_machine: 'Cardio machine',
  other: 'Other',
};

export const EXERCISE_CATEGORIES = [
  'strength',
  'olympic',
  'calisthenics',
  'plyometric',
  'strongman',
  'cardio',
  'mobility',
  'stretching',
  'rehab',
] as const;
export type ExerciseCategory = (typeof EXERCISE_CATEGORIES)[number];

export const MOVEMENT_PATTERNS = [
  'horizontal_push',
  'incline_push',
  'decline_push',
  'vertical_push',
  'chest_fly',
  'horizontal_pull',
  'vertical_pull',
  'pullover',
  'rear_delt_fly',
  'lateral_raise',
  'front_raise',
  'shrug',
  'elbow_flexion',
  'elbow_extension',
  'wrist',
  'squat',
  'lunge',
  'hinge',
  'hip_extension',
  'knee_extension',
  'knee_flexion',
  'hip_abduction',
  'hip_adduction',
  'calf_raise',
  'core_flexion',
  'core_anti_extension',
  'core_rotation',
  'core_anti_rotation',
  'core_lateral',
  'carry',
  'olympic',
  'plyometric',
  'cardio',
  'mobility',
  'stretch',
  'neck',
  'other',
] as const;
export type MovementPattern = (typeof MOVEMENT_PATTERNS)[number];

export type Difficulty = 'beginner' | 'intermediate' | 'advanced';
export type Mechanic = 'compound' | 'isolation';

/** Which fields a set records. */
export const TRACKING_METRICS = [
  'weight_reps',
  'reps_only',
  'duration',
  'weight_duration',
  'distance_duration',
  'weight_distance',
] as const;
export type TrackingMetric = (typeof TRACKING_METRICS)[number];

/**
 * How an entered weight relates to the load actually moved.
 *  total            → number entered is the total load (barbell incl. bar, cable stack...)
 *  per_side         → plates per side on a bar or each arm of a plate-loaded machine
 *  per_dumbbell     → weight of one dumbbell / kettlebell
 *  stack            → selectorized pin weight (not comparable across machine brands)
 *  bodyweight_added → extra load on a bodyweight movement (belt, vest)
 *  assisted         → counterweight assistance subtracted from bodyweight
 *  none             → no external load recorded
 */
export const LOAD_TYPES = [
  'total',
  'per_side',
  'per_dumbbell',
  'stack',
  'bodyweight_added',
  'assisted',
  'none',
] as const;
export type LoadType = (typeof LOAD_TYPES)[number];

export const LOAD_TYPE_LABELS: Record<LoadType, string> = {
  total: 'Total weight',
  per_side: 'Weight per side',
  per_dumbbell: 'Weight per dumbbell',
  stack: 'Machine stack',
  bodyweight_added: 'Added weight',
  assisted: 'Assistance',
  none: 'Bodyweight',
};

/** A built-in exercise definition (bundled data, seeded into SQLite). */
export interface ExerciseDef {
  /** Stable kebab-case slug, unique, never changes once shipped. e.g. 'incline-press-mts' */
  id: string;
  name: string;
  aliases: string[];
  primary: MuscleId[];
  secondary: MuscleId[];
  /** 1.6: muscles that only stabilise, grip or brace (count 0 for volume; see core/training/contribution.ts). */
  stabilisers?: MuscleId[];
  equipment: EquipmentType;
  category: ExerciseCategory;
  pattern: MovementPattern;
  mechanic: Mechanic;
  level: Difficulty;
  metric: TrackingMetric;
  loadType: LoadType;
  unilateral: boolean;
  instructions: string[];
  cues: string[];
  mistakes: string[];
  repRange: [number, number];
  restSec: number;
  /** Ids of other built-in exercises that are reasonable substitutes. */
  alternatives: string[];
  /** Base-movement family slug shared by equipment variants, e.g. 'incline-press'. */
  family: string;
  /**
   * Set on a built-in that turned out to duplicate another entry. The entry is kept (logged
   * sets, templates and PRs may reference its id) but hidden from search and pickers, and
   * history/PRs for it are shown together with the canonical exercise.
   */
  canonicalId?: string;
}

export const SET_TYPES = ['warmup', 'normal', 'failure', 'drop', 'amrap', 'rest_pause', 'myo'] as const;
export type SetType = (typeof SET_TYPES)[number];

export const SET_TYPE_LABELS: Record<SetType, { short: string; long: string }> = {
  warmup: { short: 'W', long: 'Warm-up' },
  normal: { short: '', long: 'Working' },
  failure: { short: 'F', long: 'Failure' },
  drop: { short: 'D', long: 'Drop set' },
  amrap: { short: 'A', long: 'AMRAP' },
  rest_pause: { short: 'RP', long: 'Rest-pause' },
  myo: { short: 'M', long: 'Myo-reps' },
};

export type Side = 'both' | 'left' | 'right';

export type Sex = 'male' | 'female';

export const FITNESS_GOALS = [
  'fat_loss',
  'muscle_building',
  'recomposition',
  'maintenance',
  'strength',
  'athletic',
  'general_health',
  'endurance',
  'cardio_fitness',
  'mobility',
  'recovery',
  'habits',
] as const;
export type FitnessGoal = (typeof FITNESS_GOALS)[number];

export const FITNESS_GOAL_LABELS: Record<FitnessGoal, string> = {
  fat_loss: 'Fat loss',
  muscle_building: 'Muscle building',
  recomposition: 'Body recomposition',
  maintenance: 'Weight maintenance',
  strength: 'Strength development',
  athletic: 'Athletic performance',
  general_health: 'General health & fitness',
  endurance: 'Endurance',
  cardio_fitness: 'Cardiovascular fitness',
  mobility: 'Mobility & flexibility',
  recovery: 'Better recovery',
  habits: 'Consistent habits',
};

/** One-line description shown under each goal in setup and settings. */
export const FITNESS_GOAL_HINTS: Record<FitnessGoal, string> = {
  fat_loss: 'Lose body fat while keeping muscle',
  muscle_building: 'Add muscle size with a small surplus',
  recomposition: 'Lose fat and build muscle at about the same weight',
  maintenance: 'Stay at your current weight',
  strength: 'Lift heavier on the main lifts',
  athletic: 'Speed, power and conditioning for sport',
  general_health: 'Feel better, move well, stay healthy',
  endurance: 'Go longer: running, cycling, rowing',
  cardio_fitness: 'A stronger heart and better stamina',
  mobility: 'Move freely with less stiffness',
  recovery: 'Sleep, stress and soreness under control',
  habits: 'Show up regularly and make it stick',
};

/** Goals that change body weight on purpose (the primary one sets the calorie strategy). */
export const WEIGHT_GOALS: readonly FitnessGoal[] = ['fat_loss', 'muscle_building', 'recomposition', 'maintenance'];

/** Most goals a person can pick (one primary plus two more). */
export const MAX_GOALS = 3;

export type TrainingStyle = 'hypertrophy' | 'strength' | 'powerbuilding' | 'general' | 'athletic' | 'endurance';
export type EquipmentPreference = 'machines' | 'free_weights' | 'cables' | 'mixed';

/** Training preferences from setup; every field is optional and editable later. */
/**
 * Muscle areas a user can pick on the builder's muscle diagram. Mostly muscle ids, plus
 * `upper_chest` (the clavicular chest, trained by incline pressing; not a separate MuscleId).
 */
export const FOCUS_AREAS = [
  'upper_chest',
  'chest',
  'front_delts',
  'side_delts',
  'rear_delts',
  'triceps',
  'biceps',
  'forearms',
  'lats',
  'upper_back',
  'traps',
  'lower_back',
  'abs',
  'obliques',
  'quads',
  'hamstrings',
  'glutes',
  'calves',
] as const;
export type FocusArea = (typeof FOCUS_AREAS)[number];
/** `priority`: comes earlier and gets a little more volume. `emphasis`: the most extra volume and frequency. */
export type FocusLevel = 'priority' | 'emphasis';
/**
 * How much work: low (`lvhe`, the 1.5 "low volume, high effort" value, kept so saved answers stay
 * readable), the usual, or more sets. Effort (reps in reserve) is a separate preference
 * (`PrescriptionPrefs`); left on automatic, low volume takes its fewer sets a little closer to failure.
 */
export type VolumeStyle = 'lvhe' | 'standard' | 'high';
/** Warm-up sets: automatic (before the first heavy lift), none, or before every compound lift. */
export type WarmupPref = 'auto' | 'none' | 'compounds';
/**
 * 1.5.1: how each exercise is prescribed, when the user wants to choose rather than leave it to
 * their goal and experience. Every field is optional (missing = automatic). Heavy free-weight
 * compound lifts never go below 1 rep in reserve (2 for beginners), whatever is chosen here.
 */
export interface PrescriptionPrefs {
  /** Rep range for compound lifts (presses, rows, squats, hinges). */
  compoundReps?: [number, number];
  /** Rep range for isolation work (raises, curls, extensions, flyes). */
  isolationReps?: [number, number];
  /** Reps in reserve on compound lifts. */
  compoundRir?: number;
  /** Reps in reserve on isolation work. */
  isolationRir?: number;
  /** Rest between sets, seconds. */
  compoundRestSec?: number;
  isolationRestSec?: number;
  warmups?: WarmupPref;
  /** Take the last working set of each exercise one rep closer to failure (within the safety limit). */
  lastSetHarder?: boolean;
}

export interface TrainingPrefs {
  style?: TrainingStyle;
  /** Preferred working sets per exercise (1–6). */
  workingSets?: number;
  /** Preferred rep range for most exercises. */
  repRange?: [number, number];
  equipmentPref?: EquipmentPreference;
  /** Muscles to give extra volume (kept for older saves; `focus` is the 1.5 form). */
  priorityMuscles?: MuscleId[];
  /** Fixed weekdays or a rotating sequence that moves on after each workout. */
  schedule?: 'weekdays' | 'rotation';
  /** Preferred rest weekdays (0 = Sunday). */
  restDays?: number[];
  /** 1.5: muscle areas picked on the diagram, each at normal priority or extra emphasis. */
  focus?: Partial<Record<FocusArea, FocusLevel>>;
  /** 1.5: areas the user feels are lagging (shown in explanations; treated as priority). */
  lagging?: FocusArea[];
  /** 1.5: exercise ids never to put in a generated plan. */
  avoidExercises?: string[];
  /**
   * 1.7: exercises locked into generated plans (in the named workout when there is one).
   * Rebuilding a plan always keeps them; unlocking or swapping one in the builder removes it.
   */
  lockedExercises?: { exerciseId: string; session?: string | null }[];
  /** 1.5: low, standard, or higher volume. */
  volumeStyle?: VolumeStyle;
  /** 1.5.1: reps, effort, rest and warm-ups chosen by the user (missing fields are automatic). */
  prescription?: PrescriptionPrefs;
  /** 1.5: add short cardio, mobility or conditioning pieces to sessions. */
  extras?: { cardio?: boolean; mobility?: boolean; conditioning?: boolean };
  /**
   * 1.5: plan builder answers that have no other home, offered again on the next visit.
   * Kept here (not in `session_minutes`/`training_days`) so building a plan never moves the
   * nutrition estimate.
   */
  planBuilder?: {
    days?: number;
    minutes?: number;
    goal?: 'hypertrophy' | 'strength' | 'powerlifting' | 'general';
    place?: 'gym' | 'machines' | 'home_dumbbell' | 'minimal' | 'bodyweight';
    /** Chosen training weekdays, Monday-first (0 = Monday). */
    weekdays?: number[];
    /** 1.5.1: equipment kinds and specific items (leg press, pec deck…) the user said they don't have. */
    missing?: string[];
    /** 1.6: a pull-up bar at home, ticked by the user (home places assume none until then). */
    homeBar?: boolean;
  };
}

export type Experience = 'beginner' | 'intermediate' | 'advanced';

/** Physical activity outside of training (occupation + lifestyle). */
export const ACTIVITY_LEVELS = ['sedentary', 'light', 'moderate', 'active', 'very_active'] as const;
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number];

/**
 * Conventional activity categories for the standard maintenance estimate (Mifflin–St Jeor ×
 * multiplier). They describe the whole day, exercise included, unlike ActivityLevel.
 */
export const STANDARD_ACTIVITY_LEVELS = ['sedentary', 'lightly', 'moderately', 'very', 'extremely'] as const;
export type StandardActivity = (typeof STANDARD_ACTIVITY_LEVELS)[number];

/** How maintenance is estimated: the standard multiplier (default) or the detailed breakdown. */
/**
 * Maintenance method. `forge` (1.6 default): the Forge estimate, a sum of parts from what the
 * person does now. `standard`: the classic multiplier (approximate). `advanced`: the 1.5
 * detailed method, kept for comparison and read as `forge` by the app.
 */
export type TdeeMethod = 'forge' | 'standard' | 'advanced';

/** Typical effort of the user's sessions. */
export type TrainingIntensity = 'light' | 'moderate' | 'hard';

/** Kind of work or study day (stored in `profile.occupation`). */
export const OCCUPATION_TYPES = ['desk', 'standing', 'physical', 'heavy'] as const;
export type OccupationType = (typeof OCCUPATION_TYPES)[number];

/**
 * Profile picture: initials on a colour, a small photo, a custom avatar (figure) or nothing.
 * Forge 1.3 knew only initials and photo and shows initials for the newer kinds.
 */
export interface AvatarConfig {
  kind: 'initials' | 'photo' | 'figure' | 'none';
  /** Accent key or `#rrggbb` behind the initials. */
  color?: string | null;
  /** Up to two characters; null = from the display name. */
  initials?: string | null;
  /** Local file URI (native) or a small data URI (web), when kind is `photo`. */
  photoUri?: string | null;
  /** The custom avatar, when kind is `figure` (kept when switching kinds so it isn't lost). */
  figure?: AvatarFigure | null;
}

export const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type DefaultMealSlot = (typeof MEAL_SLOTS)[number];

/** Nutrient fields tracked per food (values per 100 g in `foods`, absolute in entries). */
export interface Nutrients {
  kcal: number;
  protein: number; // g
  carbs: number; // g
  fat: number; // g
  fiber: number; // g
  sugar: number; // g
  sodium: number; // mg
  satFat: number; // g
}

export const EMPTY_NUTRIENTS: Nutrients = {
  kcal: 0,
  protein: 0,
  carbs: 0,
  fat: 0,
  fiber: 0,
  sugar: 0,
  sodium: 0,
  satFat: 0,
};

/** A bundled reference food (USDA SR Legacy), values per 100 g. */
export interface ReferenceFood {
  id: string; // 'usda-<n>' stable
  name: string;
  category: FoodCategory;
  per100g: Nutrients;
  /** Common household servings, grams per unit. */
  servings: { label: string; grams: number }[];
  state?: 'raw' | 'cooked';
}

export const FOOD_CATEGORIES = [
  'meat_poultry',
  'fish_seafood',
  'eggs',
  'dairy',
  'grains_pasta',
  'bread_bakery',
  'breakfast',
  'vegetables',
  'potatoes',
  'fruits',
  'legumes',
  'nuts_seeds',
  'fats_oils',
  'beverages',
  'snacks',
  'sweets_desserts',
  'sauces_condiments',
  'spices',
  'soups',
  'prepared_meals',
  'salads',
  'other',
] as const;
export type FoodCategory = (typeof FOOD_CATEGORIES)[number];
