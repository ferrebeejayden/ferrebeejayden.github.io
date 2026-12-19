/**
 * Movement slots: the building blocks of a workout ("upper-chest press", "side delts",
 * "quad isolation"). Each slot names the muscles and movement it trains and lists recommended
 * exercises by their canonical library IDs, so swapping an exercise keeps the workout's
 * structure and never creates a duplicate exercise record. Any library or custom exercise can
 * fill a slot; the recommendations are only a starting point.
 *
 * Pure data and functions (no database): the builder, the plan generator and the premade
 * library all share it.
 */
import type { EquipmentPreference, EquipmentType, MovementPattern, MuscleGroup, MuscleId } from '../types';

export interface MovementSlot {
  id: string;
  label: string;
  /** One-line purpose shown under the label. */
  hint: string;
  group: MuscleGroup | 'Cardio' | 'Mobility';
  /** Muscles the slot is meant to train directly. */
  primary: MuscleId[];
  /** Library movement patterns that fit the slot (used to suggest more exercises). */
  patterns: MovementPattern[];
  /** Canonical exercise IDs, best general choice first. */
  recommended: string[];
  /** Default prescription for a new exercise in this slot. */
  sets: number;
  repMin: number;
  repMax: number;
  restSec: number;
  compound: boolean;
}

const s = (x: MovementSlot): MovementSlot => x;

export const SLOTS = {
  // ── Chest ────────────────────────────────────────────────────────────────
  chest_press: s({
    id: 'chest_press',
    label: 'Chest press',
    hint: 'Flat pressing for overall chest, front delts and triceps',
    group: 'Chest',
    primary: ['chest'],
    patterns: ['horizontal_push'],
    recommended: ['bench-press-barbell', 'bench-press-dumbbell', 'bench-press-selectorized', 'bench-press-hammer-strength', 'bench-press-plate-loaded', 'bench-press-mts', 'bench-press-smith', 'push-up'],
    sets: 3,
    repMin: 6,
    repMax: 10,
    restSec: 180,
    compound: true,
  }),
  upper_chest_press: s({
    id: 'upper_chest_press',
    label: 'Upper-chest press',
    hint: 'Incline pressing for the upper (clavicular) chest',
    group: 'Chest',
    primary: ['chest'],
    patterns: ['incline_push'],
    recommended: ['incline-press-dumbbell', 'incline-press-barbell', 'incline-press-mts', 'incline-press-hammer-strength', 'incline-press-selectorized', 'incline-press-plate-loaded', 'incline-press-smith', 'incline-press-dumbbell-low'],
    sets: 3,
    repMin: 6,
    repMax: 10,
    restSec: 180,
    compound: true,
  }),
  chest_isolation: s({
    id: 'chest_isolation',
    label: 'Chest isolation',
    hint: 'Flyes to train the chest through a long stretch',
    group: 'Chest',
    primary: ['chest'],
    patterns: ['chest_fly'],
    recommended: ['chest-fly-pec-deck', 'chest-fly-cable', 'chest-fly-cable-low-to-high', 'incline-fly-cable', 'chest-fly-dumbbell', 'incline-fly-dumbbell', 'chest-fly-plate-loaded', 'chest-fly-band'],
    sets: 3,
    repMin: 10,
    repMax: 15,
    restSec: 90,
    compound: false,
  }),
  dip: s({
    id: 'dip',
    label: 'Dip',
    hint: 'Lower-chest and triceps pressing',
    group: 'Chest',
    primary: ['chest', 'triceps'],
    patterns: ['decline_push'],
    recommended: ['dip-chest', 'dip', 'dip-assisted-machine', 'dip-selectorized', 'dip-plate-loaded', 'decline-press-hammer-strength'],
    sets: 3,
    repMin: 6,
    repMax: 12,
    restSec: 150,
    compound: true,
  }),
  // ── Shoulders ────────────────────────────────────────────────────────────
  shoulder_press: s({
    id: 'shoulder_press',
    label: 'Shoulder press',
    hint: 'Overhead pressing for the front delts and triceps',
    group: 'Shoulders',
    primary: ['front_delts'],
    patterns: ['vertical_push'],
    recommended: ['shoulder-press-dumbbell', 'shoulder-press-selectorized', 'shoulder-press-barbell', 'shoulder-press-mts', 'shoulder-press-hammer-strength', 'shoulder-press-plate-loaded', 'shoulder-press-smith', 'shoulder-press-barbell-seated'],
    sets: 3,
    repMin: 6,
    repMax: 10,
    restSec: 150,
    compound: true,
  }),
  side_delts: s({
    id: 'side_delts',
    label: 'Side delts',
    hint: 'Lateral raises for shoulder width',
    group: 'Shoulders',
    primary: ['side_delts'],
    patterns: ['lateral_raise'],
    recommended: ['lateral-raise-cable-single-arm', 'lateral-raise-dumbbell', 'lateral-raise-selectorized', 'lateral-raise-cable', 'lateral-raise-dumbbell-lean-away', 'lateral-raise-dumbbell-seated', 'lateral-raise-plate-loaded', 'lateral-raise-band'],
    sets: 3,
    repMin: 10,
    repMax: 20,
    restSec: 75,
    compound: false,
  }),
  rear_delts: s({
    id: 'rear_delts',
    label: 'Rear delts',
    hint: 'Reverse flyes and face pulls for the back of the shoulder',
    group: 'Shoulders',
    primary: ['rear_delts'],
    patterns: ['rear_delt_fly'],
    recommended: ['rear-delt-fly-reverse-pec-deck', 'rear-delt-fly-cable', 'face-pull-cable', 'rear-delt-fly-dumbbell-chest-supported', 'rear-delt-fly-dumbbell', 'rear-delt-fly-cable-single-arm', 'face-pull-band', 'band-pull-apart'],
    sets: 3,
    repMin: 10,
    repMax: 20,
    restSec: 75,
    compound: false,
  }),
  // ── Back ─────────────────────────────────────────────────────────────────
  vertical_pull: s({
    id: 'vertical_pull',
    label: 'Vertical pull',
    hint: 'Pulldowns and pull-ups for the lats',
    group: 'Back',
    primary: ['lats'],
    patterns: ['vertical_pull'],
    recommended: ['lat-pulldown-wide-grip', 'pull-up', 'lat-pulldown-neutral-grip', 'lat-pulldown-close-grip', 'chin-up', 'lat-pulldown-mts', 'lat-pulldown-hammer-strength', 'chin-up-assisted-machine'],
    sets: 3,
    repMin: 6,
    repMax: 12,
    restSec: 150,
    compound: true,
  }),
  horizontal_row: s({
    id: 'horizontal_row',
    label: 'Row',
    hint: 'Rowing for the upper back and lats',
    group: 'Back',
    primary: ['upper_back', 'lats'],
    patterns: ['horizontal_pull'],
    recommended: ['seated-cable-row', 'chest-supported-row-dumbbell', 'bent-over-row-barbell', 'chest-supported-row-hammer-strength', 'chest-supported-row-selectorized', 't-bar-row-chest-supported', 'single-arm-row-dumbbell', 'low-row-hammer-strength'],
    sets: 3,
    repMin: 8,
    repMax: 12,
    restSec: 150,
    compound: true,
  }),
  lat_isolation: s({
    id: 'lat_isolation',
    label: 'Lat isolation',
    hint: 'Pullovers and straight-arm pulldowns for the lats',
    group: 'Back',
    primary: ['lats'],
    patterns: ['pullover'],
    recommended: ['straight-arm-pulldown-cable', 'pullover-selectorized', 'pullover-cable', 'straight-arm-pulldown-rope', 'pullover-dumbbell', 'straight-arm-pulldown-band'],
    sets: 2,
    repMin: 10,
    repMax: 15,
    restSec: 90,
    compound: false,
  }),
  traps: s({
    id: 'traps',
    label: 'Traps',
    hint: 'Shrugs for the upper traps',
    group: 'Back',
    primary: ['traps'],
    patterns: ['shrug'],
    recommended: ['shrug-dumbbell', 'shrug-barbell', 'shrug-smith', 'shrug-trap-bar', 'shrug-cable', 'shrug-plate-loaded'],
    sets: 3,
    repMin: 10,
    repMax: 15,
    restSec: 90,
    compound: false,
  }),
  // ── Arms ─────────────────────────────────────────────────────────────────
  biceps: s({
    id: 'biceps',
    label: 'Biceps',
    hint: 'Curls for the biceps',
    group: 'Arms',
    primary: ['biceps'],
    patterns: ['elbow_flexion'],
    recommended: ['biceps-curl-dumbbell', 'biceps-curl-cable', 'preacher-curl-ez-bar', 'incline-curl-dumbbell', 'biceps-curl-ez-bar', 'preacher-curl-selectorized', 'hammer-curl-dumbbell', 'biceps-curl-band'],
    sets: 3,
    repMin: 8,
    repMax: 15,
    restSec: 90,
    compound: false,
  }),
  triceps: s({
    id: 'triceps',
    label: 'Triceps',
    hint: 'Pushdowns and overhead extensions for the triceps',
    group: 'Arms',
    primary: ['triceps'],
    patterns: ['elbow_extension'],
    recommended: ['triceps-pushdown-rope', 'overhead-triceps-extension-cable', 'triceps-pushdown-bar', 'skull-crusher-ez-bar', 'overhead-triceps-extension-dumbbell', 'triceps-pushdown-v-bar', 'close-grip-bench-press-barbell', 'triceps-pushdown-band'],
    sets: 3,
    repMin: 8,
    repMax: 15,
    restSec: 90,
    compound: false,
  }),
  forearms: s({
    id: 'forearms',
    label: 'Forearms',
    hint: 'Wrist curls and grip work',
    group: 'Arms',
    primary: ['forearms'],
    patterns: ['wrist'],
    recommended: ['wrist-curl-dumbbell', 'wrist-curl-barbell', 'wrist-curl-cable', 'hammer-curl-dumbbell'],
    sets: 2,
    repMin: 12,
    repMax: 20,
    restSec: 60,
    compound: false,
  }),
  // ── Legs ─────────────────────────────────────────────────────────────────
  squat: s({
    id: 'squat',
    label: 'Squat pattern',
    hint: 'Squats, hack squats and leg presses for quads and glutes',
    group: 'Legs',
    primary: ['quads', 'glutes'],
    patterns: ['squat'],
    recommended: ['back-squat-barbell', 'hack-squat-plate-loaded', 'leg-press-45-degree', 'pendulum-squat', 'back-squat-smith', 'front-squat-barbell', 'goblet-squat-dumbbell', 'belt-squat'],
    sets: 3,
    repMin: 6,
    repMax: 10,
    restSec: 180,
    compound: true,
  }),
  single_leg: s({
    id: 'single_leg',
    label: 'Single-leg',
    hint: 'Split squats, lunges and step-ups',
    group: 'Legs',
    primary: ['quads', 'glutes'],
    patterns: ['lunge'],
    recommended: ['bulgarian-split-squat-dumbbell', 'walking-lunge-dumbbell', 'split-squat-dumbbell', 'bulgarian-split-squat-smith', 'step-up-dumbbell', 'bulgarian-split-squat-bodyweight'],
    sets: 3,
    repMin: 8,
    repMax: 12,
    restSec: 120,
    compound: true,
  }),
  hinge: s({
    id: 'hinge',
    label: 'Hip hinge',
    hint: 'Deadlifts and Romanian deadlifts for hamstrings and glutes',
    group: 'Legs',
    primary: ['hamstrings', 'glutes'],
    patterns: ['hinge'],
    recommended: ['romanian-deadlift-barbell', 'romanian-deadlift-dumbbell', 'deadlift-barbell', 'trap-bar-deadlift', 'stiff-leg-deadlift-barbell', 'romanian-deadlift-smith', 'good-morning-barbell', 'kettlebell-swing'],
    sets: 3,
    repMin: 6,
    repMax: 10,
    restSec: 180,
    compound: true,
  }),
  quad_isolation: s({
    id: 'quad_isolation',
    label: 'Quad isolation',
    hint: 'Leg extensions for the quads',
    group: 'Legs',
    primary: ['quads'],
    patterns: ['knee_extension'],
    recommended: ['leg-extension', 'leg-extension-single-leg', 'leg-extension-plate-loaded', 'reverse-nordic', 'sissy-squat', 'leg-extension-band'],
    sets: 3,
    repMin: 10,
    repMax: 15,
    restSec: 90,
    compound: false,
  }),
  hamstring_curl: s({
    id: 'hamstring_curl',
    label: 'Hamstring curl',
    hint: 'Leg curls for the hamstrings',
    group: 'Legs',
    primary: ['hamstrings'],
    patterns: ['knee_flexion'],
    recommended: ['leg-curl-seated', 'leg-curl-lying', 'leg-curl-single-leg-seated', 'leg-curl-standing', 'nordic-curl', 'leg-curl-dumbbell', 'leg-curl-stability-ball', 'leg-curl-band'],
    sets: 3,
    repMin: 8,
    repMax: 15,
    restSec: 90,
    compound: false,
  }),
  glutes: s({
    id: 'glutes',
    label: 'Glutes',
    hint: 'Hip thrusts and bridges for the glutes',
    group: 'Legs',
    primary: ['glutes'],
    patterns: ['hip_extension'],
    recommended: ['hip-thrust-barbell', 'hip-thrust-machine', 'hip-thrust-smith', 'hip-thrust-dumbbell', 'glute-bridge-barbell', 'back-extension-glute-focused', 'glute-bridge'],
    sets: 3,
    repMin: 8,
    repMax: 12,
    restSec: 120,
    compound: true,
  }),
  abductors: s({
    id: 'abductors',
    label: 'Hip abduction',
    hint: 'Outer hip and glute medius',
    group: 'Legs',
    primary: ['abductors'],
    patterns: ['hip_abduction'],
    recommended: ['hip-abduction-selectorized', 'hip-abduction-cable', 'hip-abduction-band', 'hip-abduction-side-lying'],
    sets: 2,
    repMin: 12,
    repMax: 20,
    restSec: 60,
    compound: false,
  }),
  adductors: s({
    id: 'adductors',
    label: 'Hip adduction',
    hint: 'Inner thigh',
    group: 'Legs',
    primary: ['adductors'],
    patterns: ['hip_adduction'],
    recommended: ['hip-adduction-selectorized', 'hip-adduction-cable', 'hip-adduction-band', 'hip-adduction-side-lying'],
    sets: 2,
    repMin: 10,
    repMax: 15,
    restSec: 60,
    compound: false,
  }),
  calves: s({
    id: 'calves',
    label: 'Calves',
    hint: 'Standing and seated calf raises',
    group: 'Legs',
    primary: ['calves'],
    patterns: ['calf_raise'],
    // 1.6 (TR-8): with body weight only, the single-leg raise comes first (two legs is too easy to grow on).
    recommended: ['standing-calf-raise-selectorized', 'leg-press-calf-raise-45-degree', 'seated-calf-raise-plate-loaded', 'standing-calf-raise-smith', 'standing-calf-raise-dumbbell-single-leg', 'seated-calf-raise-selectorized', 'seated-calf-raise-dumbbell', 'standing-calf-raise-single-leg', 'standing-calf-raise-bodyweight'],
    sets: 3,
    repMin: 10,
    repMax: 15,
    restSec: 75,
    compound: false,
  }),
  // ── Core ─────────────────────────────────────────────────────────────────
  abs_flexion: s({
    id: 'abs_flexion',
    label: 'Abs',
    hint: 'Crunches and leg raises',
    group: 'Core',
    primary: ['abs'],
    patterns: ['core_flexion'],
    recommended: ['crunch-cable', 'leg-raise-hanging-knee', 'crunch-selectorized', 'leg-raise-captains-chair-knee', 'crunch', 'leg-raise-reverse-crunch', 'crunch-decline'],
    sets: 3,
    repMin: 10,
    repMax: 15,
    restSec: 60,
    compound: false,
  }),
  core_stability: s({
    id: 'core_stability',
    label: 'Core stability',
    hint: 'Planks, ab wheel and anti-rotation work',
    group: 'Core',
    primary: ['abs', 'obliques'],
    patterns: ['core_anti_extension', 'core_anti_rotation', 'core_lateral'],
    recommended: ['plank', 'ab-wheel-kneeling', 'pallof-press-cable', 'dead-bug', 'side-plank', 'hollow-body-hold', 'pallof-press-band'],
    sets: 3,
    repMin: 8,
    repMax: 12,
    restSec: 60,
    compound: false,
  }),
  obliques: s({
    id: 'obliques',
    label: 'Obliques',
    hint: 'Rotation and side bending',
    group: 'Core',
    primary: ['obliques'],
    patterns: ['core_rotation'],
    recommended: ['woodchopper-cable', 'russian-twist-dumbbell', 'landmine-rotation', 'leg-raise-hanging-oblique', 'woodchopper-band'],
    sets: 2,
    repMin: 10,
    repMax: 15,
    restSec: 60,
    compound: false,
  }),
  // ── Conditioning ─────────────────────────────────────────────────────────
  cardio: s({
    id: 'cardio',
    label: 'Cardio',
    hint: 'Steady or interval conditioning',
    group: 'Cardio',
    primary: [],
    patterns: ['cardio'],
    recommended: ['stationary-bike', 'treadmill-incline-walk', 'rowing-machine', 'elliptical', 'stair-climber', 'treadmill-run', 'jump-rope', 'stationary-bike-air-bike'],
    sets: 1,
    repMin: 1,
    repMax: 1,
    restSec: 60,
    compound: false,
  }),
  // ── 1.5: lower back, athletic work, conditioning and mobility ────────────
  lower_back: s({
    id: 'lower_back',
    label: 'Lower back',
    hint: 'Back extensions for the spinal erectors',
    group: 'Back',
    primary: ['lower_back'],
    patterns: ['hip_extension', 'hinge'],
    recommended: ['back-extension-45-degree', 'back-extension-45-degree-weighted', 'back-extension-selectorized', 'back-extension-90-degree', 'superman', 'bird-dog'],
    sets: 2,
    repMin: 10,
    repMax: 15,
    restSec: 90,
    compound: false,
  }),
  power: s({
    id: 'power',
    label: 'Jumps & throws',
    hint: 'Explosive jumps or medicine-ball throws, done fresh with full rest',
    group: 'Legs',
    primary: ['quads', 'glutes'],
    patterns: ['plyometric'],
    recommended: ['box-jump', 'countermovement-jump', 'broad-jump', 'jump-squat', 'medicine-ball-slam', 'medicine-ball-chest-pass', 'lateral-bound-skater'],
    sets: 3,
    repMin: 3,
    repMax: 5,
    restSec: 120,
    compound: true,
  }),
  carry: s({
    id: 'carry',
    label: 'Carry or sled',
    hint: 'Loaded carries or sled work for grip, trunk and conditioning',
    group: 'Core',
    primary: ['forearms', 'traps', 'abs'],
    patterns: ['carry'],
    recommended: ['farmers-carry-dumbbell', 'farmers-carry-kettlebell', 'farmers-carry-trap-bar', 'suitcase-carry-dumbbell', 'suitcase-carry-kettlebell', 'sled-push', 'sled-pull-forward'],
    sets: 3,
    repMin: 1,
    repMax: 1,
    restSec: 120,
    compound: true,
  }),
  conditioning: s({
    id: 'conditioning',
    label: 'Conditioning',
    hint: 'Short, hard intervals: rower, bike, sled or bodyweight circuits',
    group: 'Cardio',
    primary: [],
    patterns: ['cardio'],
    recommended: ['rowing-machine', 'stationary-bike-air-bike', 'hiit-battle-ropes', 'hiit-burpee', 'mountain-climber', 'jump-rope', 'hiit-jumping-jacks'],
    sets: 1,
    repMin: 1,
    repMax: 1,
    restSec: 60,
    compound: false,
  }),
  mobility: s({
    id: 'mobility',
    label: 'Mobility',
    hint: 'Controlled range-of-motion drills for hips, upper back and shoulders',
    group: 'Mobility',
    primary: [],
    patterns: ['mobility'],
    recommended: ['spiderman-lunge-worlds-greatest', 'hip-90-90-switch', 'thoracic-rotation-open-book', 'cat-cow', 'deep-squat-hold', 'shoulder-pass-through-band', 'ankle-mobility-knee-to-wall', 'inchworm'],
    sets: 2,
    repMin: 6,
    repMax: 10,
    restSec: 30,
    compound: false,
  }),
  stretch: s({
    id: 'stretch',
    label: 'Stretch',
    hint: 'Easy static stretches to finish or on a recovery day',
    group: 'Mobility',
    primary: [],
    patterns: ['stretch'],
    recommended: ['hip-flexor-stretch-half-kneeling', 'hamstring-stretch-lying-strap', 'glute-stretch-figure-four', 'chest-stretch-doorway', 'calf-stretch-wall', 'back-stretch-childs-pose', 'downward-dog'],
    sets: 1,
    repMin: 1,
    repMax: 1,
    restSec: 15,
    compound: false,
  }),
} as const satisfies Record<string, MovementSlot>;

export type SlotId = keyof typeof SLOTS;
export const SLOT_IDS = Object.keys(SLOTS) as SlotId[];

export const getSlot = (id: string | null | undefined): MovementSlot | null => (id && id in SLOTS ? SLOTS[id as SlotId] : null);

/** Equipment each preference favours, best first. Bodyweight is always acceptable. */
const PREFERRED_EQUIPMENT: Record<EquipmentPreference | 'home_dumbbell' | 'bodyweight' | 'minimal', EquipmentType[]> = {
  machines: ['machine_selectorized', 'machine_plate', 'hammer_strength', 'mts', 'cable', 'smith_machine', 'assisted_machine'],
  free_weights: ['barbell', 'dumbbell', 'ez_bar', 'trap_bar', 'kettlebell', 'landmine', 'bodyweight'],
  cables: ['cable', 'machine_selectorized', 'dumbbell'],
  mixed: [],
  home_dumbbell: ['dumbbell', 'bodyweight'],
  bodyweight: ['bodyweight', 'suspension', 'band'],
  minimal: ['dumbbell', 'band', 'bodyweight', 'kettlebell'],
};

export type EquipmentFocus = keyof typeof PREFERRED_EQUIPMENT;

/**
 * Picks exercises for a slot. `equipmentOf` returns an exercise's equipment (from the library)
 * or null when the ID is not in it (then it is skipped). With `available`, only exercises the
 * user can do are returned; with a focus, matching equipment is ordered first. Recommended
 * order is kept otherwise, so "mixed" gives the general best choice.
 */
export function pickForSlot(
  slot: MovementSlot,
  equipmentOf: (id: string) => EquipmentType | null,
  opts: { focus?: EquipmentFocus; available?: ReadonlySet<EquipmentType> | null; exclude?: ReadonlySet<string> } = {},
): string[] {
  const order = PREFERRED_EQUIPMENT[opts.focus ?? 'mixed'];
  const strict = opts.focus === 'home_dumbbell' || opts.focus === 'bodyweight' || opts.focus === 'minimal';
  const rank = (eq: EquipmentType) => {
    const i = order.indexOf(eq);
    return i === -1 ? order.length : i;
  };
  return slot.recommended
    .map((id, i) => ({ id, i, eq: equipmentOf(id) }))
    .filter((x): x is { id: string; i: number; eq: EquipmentType } => x.eq != null)
    .filter((x) => !opts.exclude?.has(x.id))
    .filter((x) => (opts.available ? opts.available.has(x.eq) || x.eq === 'bodyweight' : true))
    .filter((x) => (strict ? order.includes(x.eq) : true))
    .sort((a, b) => rank(a.eq) - rank(b.eq) || a.i - b.i)
    .map((x) => x.id);
}

/** The slot an exercise most naturally fills (by movement pattern, then primary muscle). */
export function slotForExercise(e: { pattern: MovementPattern; primary: readonly MuscleId[] }): SlotId | null {
  const byPattern = SLOT_IDS.filter((id) => (SLOTS[id].patterns as readonly MovementPattern[]).includes(e.pattern));
  if (byPattern.length === 1) return byPattern[0]!;
  if (byPattern.length > 1) return byPattern.find((id) => SLOTS[id].primary.some((m) => e.primary.includes(m))) ?? byPattern[0]!;
  return SLOT_IDS.find((id) => SLOTS[id].primary.some((m) => e.primary[0] === m)) ?? null;
}

/** 1.7: the slot an exercise belongs in: a slot that recommends it, else by pattern and muscles. */
export function homeSlot(e: { id: string; pattern: MovementPattern; primary: readonly MuscleId[] }): SlotId | null {
  return SLOT_IDS.find((id) => (SLOTS[id].recommended as readonly string[]).includes(e.id)) ?? slotForExercise(e);
}
