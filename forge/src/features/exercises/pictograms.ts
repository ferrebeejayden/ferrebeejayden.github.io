/**
 * Original line pictograms for exercises (pure data, no images): one simple figure per family of
 * movement patterns on a 48 × 48 grid, and small equipment glyphs on a 24 × 24 grid. Drawn as
 * round-capped strokes so they read at 40 px in a list and scale cleanly in a hero.
 */
import type { EquipmentType, MovementPattern } from '@/core/types';

/** Path of a full circle, for heads, plates and balls. */
export const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;

/** Arrow from (x, y1) to (x, y2), pointing at y2. */
const vArrow = (x: number, y1: number, y2: number) => {
  const d = y2 < y1 ? 2.5 : -2.5;
  return `M${x} ${y1}V${y2}M${x - 2.5} ${y2 + d}L${x} ${y2}L${x + 2.5} ${y2 + d}`;
};

export interface Pictogram {
  /** Stroked paths (the figure and its equipment). */
  strokes: string[];
  /** Filled shapes (heads, plates). */
  fills: string[];
  /** Thin dashed paths showing the direction of movement. */
  motion?: string[];
}

export type PictogramFamily =
  | 'bench'
  | 'overhead'
  | 'fly'
  | 'row'
  | 'pull'
  | 'pullover'
  | 'raise'
  | 'shrug'
  | 'curl'
  | 'pushdown'
  | 'squat'
  | 'lunge'
  | 'hinge'
  | 'bridge'
  | 'leg_extension'
  | 'leg_curl'
  | 'calf'
  | 'plank'
  | 'crunch'
  | 'rotation'
  | 'carry'
  | 'olympic'
  | 'jump'
  | 'run'
  | 'stretch'
  | 'neck'
  | 'stand';

export const PATTERN_FAMILY: Record<MovementPattern, PictogramFamily> = {
  horizontal_push: 'bench',
  incline_push: 'bench',
  decline_push: 'bench',
  vertical_push: 'overhead',
  chest_fly: 'fly',
  horizontal_pull: 'row',
  vertical_pull: 'pull',
  pullover: 'pullover',
  rear_delt_fly: 'raise',
  lateral_raise: 'raise',
  front_raise: 'raise',
  shrug: 'shrug',
  elbow_flexion: 'curl',
  elbow_extension: 'pushdown',
  wrist: 'curl',
  squat: 'squat',
  lunge: 'lunge',
  hinge: 'hinge',
  hip_extension: 'bridge',
  knee_extension: 'leg_extension',
  knee_flexion: 'leg_curl',
  hip_abduction: 'leg_extension',
  hip_adduction: 'leg_extension',
  calf_raise: 'calf',
  core_flexion: 'crunch',
  core_anti_extension: 'plank',
  core_rotation: 'rotation',
  core_anti_rotation: 'plank',
  core_lateral: 'rotation',
  carry: 'carry',
  olympic: 'olympic',
  plyometric: 'jump',
  cardio: 'run',
  mobility: 'stretch',
  stretch: 'stretch',
  neck: 'neck',
  other: 'stand',
};

/** Plain-language names of movement patterns (filters, detail screen). */
export const PATTERN_LABELS: Record<MovementPattern, string> = {
  horizontal_push: 'Horizontal press',
  incline_push: 'Incline press',
  decline_push: 'Decline press',
  vertical_push: 'Overhead press',
  chest_fly: 'Chest fly',
  horizontal_pull: 'Row',
  vertical_pull: 'Vertical pull',
  pullover: 'Pullover',
  rear_delt_fly: 'Rear delt fly',
  lateral_raise: 'Lateral raise',
  front_raise: 'Front raise',
  shrug: 'Shrug',
  elbow_flexion: 'Curl',
  elbow_extension: 'Triceps extension',
  wrist: 'Wrist and grip',
  squat: 'Squat',
  lunge: 'Lunge and split squat',
  hinge: 'Hip hinge',
  hip_extension: 'Hip extension',
  knee_extension: 'Knee extension',
  knee_flexion: 'Knee flexion',
  hip_abduction: 'Hip abduction',
  hip_adduction: 'Hip adduction',
  calf_raise: 'Calf raise',
  core_flexion: 'Core flexion',
  core_anti_extension: 'Core bracing',
  core_rotation: 'Core rotation',
  core_anti_rotation: 'Anti-rotation',
  core_lateral: 'Side bend',
  carry: 'Carry',
  olympic: 'Olympic lift',
  plyometric: 'Jump',
  cardio: 'Cardio',
  mobility: 'Mobility',
  stretch: 'Stretch',
  neck: 'Neck',
  other: 'Other',
};

// Shared standing figure (front view): head, torso, legs.
const STAND_HEAD = circle(24, 9, 3.6);
const STAND_BODY = 'M24 13.5V28M24 28L20 42M24 28L28 42';

export const PICTOGRAMS: Record<PictogramFamily, Pictogram> = {
  // Lying on a bench, pressing up (side view).
  bench: {
    strokes: ['M7 33H37M11 33V40M33 33V40', 'M14 29.5H28L34 29.5L38 40', 'M18 29.5V18'],
    fills: [circle(10, 28.5, 3.4), circle(18, 14, 4.2)],
    motion: [vArrow(25, 24, 15)],
  },
  // Standing, bar overhead (front view).
  overhead: {
    strokes: [STAND_BODY, 'M21 16L16 5M27 16L32 5', 'M9 5H39M11 2V8M37 2V8'],
    fills: [STAND_HEAD],
  },
  // Lying, arms opening wide (front view from above).
  fly: {
    strokes: ['M24 14V30M24 30L20 42M24 30L28 42', 'M21 17Q14 20 8 17M27 17Q34 20 40 17', 'M8 13V21M40 13V21'],
    fills: [circle(24, 9.5, 3.6)],
    motion: ['M11 10Q24 1 37 10'],
  },
  // Bent over, pulling a bar up (side view).
  row: {
    strokes: ['M16 19L31 24', 'M31 24L28 33L31 42', 'M18 20L19 31'],
    fills: [circle(12.5, 16.5, 3.4), circle(19, 34.5, 4.2)],
    motion: [vArrow(10, 37, 28)],
  },
  // Hanging from a bar, elbows bent (front view).
  pull: {
    strokes: ['M7 5H41', 'M21 18L14 15L14 5M27 18L34 15L34 5', 'M24 17V30M24 30L21 42M24 30L27 42'],
    fills: [circle(24, 12.5, 3.6)],
  },
  // Lying, weight travelling over the head (side view).
  pullover: {
    strokes: ['M7 33H37M11 33V40M33 33V40', 'M16 29.5H28L34 29.5L38 40', 'M16 29.5L7 22'],
    fills: [circle(12, 28.5, 3.4), circle(5.5, 20.5, 3)],
    motion: ['M8 16Q14 6 21 13'],
  },
  // Standing, arms out to the sides (front view).
  raise: {
    strokes: [STAND_BODY, 'M21 17H9M27 17H39', 'M9 14V20M39 14V20'],
    fills: [STAND_HEAD],
    motion: [vArrow(11, 31, 23), vArrow(37, 31, 23)],
  },
  // Standing, weights at the sides, shoulders up (front view).
  shrug: {
    strokes: [STAND_BODY, 'M21 16L18 29M27 16L30 29', 'M15 31H21M27 31H33'],
    fills: [STAND_HEAD],
    motion: [vArrow(16, 12, 4), vArrow(32, 12, 4)],
  },
  // Standing, curling a weight (side view).
  curl: {
    strokes: ['M24 13V28M24 28L21 42M24 28L27 42', 'M24 15V24L32 17'],
    fills: [circle(23.5, 8.5, 3.6), circle(33.5, 15.5, 3)],
    motion: ['M35 28Q40 23 38 15'],
  },
  // Standing, pushing a cable down (side view).
  pushdown: {
    strokes: ['M20 13V28M20 28L17 42M20 28L23 42', 'M20 15V23L28 30', 'M28 30L33 5'],
    fills: [circle(19.5, 8.5, 3.6), circle(33.5, 4, 2.2)],
    motion: [vArrow(35, 20, 32)],
  },
  // Bottom of a back squat (side view).
  squat: {
    strokes: ['M21 16L31 28', 'M31 28L20 31L23 42H17', 'M21 16L25 14'],
    fills: [circle(17.5, 11, 3.4), circle(26, 12.5, 4.2)],
  },
  // Split stance (side view).
  lunge: {
    strokes: ['M24 13V27', 'M24 27L16 31L16 41H12M24 27L31 37L37 40', 'M24 15L26 25'],
    fills: [circle(24, 8.5, 3.6), circle(26.5, 27.5, 2.6)],
  },
  // Hip hinge with a bar (side view).
  hinge: {
    strokes: ['M17 18L32 23', 'M32 23L29 32L31 42', 'M18 19L20 31'],
    fills: [circle(13.5, 15.5, 3.4), circle(20.5, 34, 4.6)],
  },
  // Glute bridge / hip thrust (side view).
  bridge: {
    strokes: ['M4 36H16', 'M10 31L26 22L35 25L35 36', 'M4 40H42'],
    fills: [circle(6, 30, 3.2), circle(26, 17, 4)],
    motion: [vArrow(19, 34, 26)],
  },
  // Seated, extending the knee (side view).
  leg_extension: {
    strokes: ['M12 8L14 31H30', 'M15 13L17 28H29L39 21', 'M14 31V40M28 31V40'],
    fills: [circle(16, 8, 3.4), circle(40, 20.5, 2.6)],
    motion: ['M34 33Q41 30 42 24'],
  },
  // Lying face down, bending the knee (side view).
  leg_curl: {
    strokes: ['M6 30H38M10 30V39M34 30V39', 'M12 26.5H30L39 16'],
    fills: [circle(8, 25.5, 3.2), circle(39.5, 14, 2.6)],
    motion: ['M43 26Q44 19 40 10'],
  },
  // On the toes on a step (side view).
  calf: {
    strokes: ['M24 13V28M24 28V38L28 42', 'M26 42H38V46', 'M24 15L24 26'],
    fills: [circle(24, 8.5, 3.6)],
    motion: [vArrow(17, 42, 33)],
  },
  // Forearm plank (side view).
  plank: {
    strokes: ['M11 25L38 31', 'M13 26V33H20', 'M38 31L41 33', 'M4 34H44'],
    fills: [circle(8, 23, 3.2)],
  },
  // Crunch (side view).
  crunch: {
    strokes: ['M4 38H44', 'M24 37L14 28', 'M24 37L31 26L38 37', 'M14 28L20 22'],
    fills: [circle(11, 24.5, 3.2)],
    motion: ['M9 34Q6 27 11 19'],
  },
  // Twisting with a weight (front view).
  rotation: {
    strokes: [STAND_BODY, 'M21 17L30 22M27 17L30 22'],
    fills: [STAND_HEAD, circle(32.5, 23, 3)],
    motion: ['M12 30Q9 22 15 15', 'M36 15Q40 22 37 30'],
  },
  // Walking with weights at the sides (front view).
  carry: {
    strokes: [STAND_BODY, 'M21 15L17 28M27 15L31 28'],
    fills: [STAND_HEAD, circle(16.5, 31.5, 3), circle(31.5, 31.5, 3)],
  },
  // Catching a bar at the shoulders (front view).
  olympic: {
    strokes: ['M24 13.5V26', 'M24 26L16 33L18 42M24 26L32 33L30 42', 'M21 15L16 18L18 13M27 15L32 18L30 13', 'M7 13H41M8 8V18M40 8V18'],
    fills: [circle(24, 8.5, 3.6)],
  },
  // Jumping, arms up (front view).
  jump: {
    strokes: ['M24 10V23', 'M24 12L16 4M24 12L32 4', 'M24 23L18 29L22 35M24 23L30 29L26 35', 'M14 43H34'],
    fills: [circle(24, 5.5, 3.2)],
    motion: [vArrow(9, 40, 30), vArrow(39, 40, 30)],
  },
  // Running (side view).
  run: {
    strokes: ['M27 11L23 25', 'M26 14L20 19L23 23M26 14L32 18L35 13', 'M23 25L30 31L27 40M23 25L19 33L12 34'],
    fills: [circle(28.5, 6.5, 3.4)],
    motion: ['M5 15H12M3 21H10'],
  },
  // Side bend stretch (front view).
  stretch: {
    strokes: ['M24 13Q21 20 24 28', 'M24 28L20 42M24 28L28 42', 'M23 15Q30 6 18 3', 'M24 16L31 24'],
    fills: [circle(21, 9, 3.6)],
  },
  // Head and neck with turning arrows (front view).
  neck: {
    strokes: ['M21 22V29M27 22V29', 'M21 29L10 33M27 29L38 33'],
    fills: [circle(24, 15, 6.5)],
    motion: ['M13 8Q10 15 13 22', 'M35 8Q38 15 35 22'],
  },
  stand: {
    strokes: [STAND_BODY, 'M21 16L17 27M27 16L31 27'],
    fills: [STAND_HEAD],
  },
};

export function pictogramFor(pattern: MovementPattern | null | undefined): Pictogram {
  return PICTOGRAMS[PATTERN_FAMILY[pattern ?? 'other'] ?? 'stand'];
}

/** Small equipment glyphs (24 × 24, stroked). */
export const EQUIPMENT_GLYPHS: Record<EquipmentType, string[]> = {
  barbell: ['M3 12H21', 'M6 7V17M8.5 8.5V15.5M15.5 8.5V15.5M18 7V17'],
  dumbbell: ['M8 12H16', 'M5 8V16M8 9V15M16 9V15M19 8V16'],
  ez_bar: ['M3 12H8L10 10L14 14L16 12H21', 'M5.5 8V16M18.5 8V16'],
  trap_bar: ['M8 7H16L20 12L16 17H8L4 12Z', 'M1.5 12H4M20 12H22.5'],
  cable: [circle(12, 5, 2.2), 'M12 7.2V17', 'M8 19H16M8 17V21M16 17V21'],
  smith_machine: ['M5 3V21M19 3V21', 'M3 11H21', 'M7 8V14M17 8V14'],
  machine_plate: ['M4 20H20', 'M7 20V6L17 9', circle(17, 13.5, 3.5)],
  machine_selectorized: ['M7 6H17V20H7Z', 'M7 10.5H17M7 15H17', 'M12 2V6'],
  hammer_strength: ['M4 20H20', 'M7 20V6L17 9', circle(17, 13.5, 3.5)],
  mts: ['M7 6H17V20H7Z', 'M7 10.5H17M7 15H17', 'M12 2V6'],
  kettlebell: ['M9 10V8a3 3 0 0 1 6 0V10', circle(12, 15, 5.5)],
  band: ['M3 12C6 6 9 18 12 12S18 6 21 12'],
  bodyweight: [circle(12, 4.5, 2.2), 'M12 7V14M12 14L9 21M12 14L15 21M7 10H17'],
  assisted_machine: ['M5 19H19', 'M12 16V5M9 8L12 5L15 8'],
  landmine: ['M4 20L19 7', 'M3 20H8', circle(19.5, 6.5, 2.5)],
  sled: ['M3 17H18L21 14', 'M6 17V11H15V17'],
  medicine_ball: [circle(12, 12, 7.5), 'M4.5 12H19.5', 'M12 4.5C9 9 9 15 12 19.5'],
  suspension: ['M12 2V8', 'M12 8L8 15M12 8L16 15', 'M6 15H10M14 15H18'],
  cardio_machine: ['M3 19H21', 'M5 19L7 15H18', 'M16 15L18 5H20'],
  other: [circle(12, 12, 7.5), 'M9 12H15M12 9V15'],
};
