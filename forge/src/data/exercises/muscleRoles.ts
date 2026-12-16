/**
 * Graded muscle roles for the built-in exercises (1.6).
 *
 * The families list every muscle that does something during an exercise. For volume that is
 * too generous: a goblet squat lists the abs (they brace), a row lists the forearms (they grip)
 * and a leg curl lists the calves. Counted as half a set each, those made plans look as if
 * they trained muscles they don't. These rules sort each built-in's muscles into:
 *
 *   primary     main movers                                               1 set
 *   secondary   synergists that move under load through a real range     ½ set
 *   stabilisers bracing, grip and isometric holds                         0
 *
 * They follow the usual target / synergist / stabiliser distinction of exercise anatomy, and
 * are conservative: a muscle is only demoted when its job in that movement is to hold still.
 * The authored lists stay as written; the rules run when the library is built, so every
 * variant of a movement is graded the same way. Exercises the user made are never graded.
 * docs/training-volume.md explains each rule with examples.
 */
import type { ExerciseDef, MovementPattern, MuscleId } from '@/core/types';

/** Trunk patterns, where the abs, obliques and hip flexors are what is being trained. */
const TRUNK: ReadonlySet<MovementPattern> = new Set(['core_flexion', 'core_anti_extension', 'core_rotation', 'core_lateral', 'core_anti_rotation', 'carry']);
/** Knee-dominant patterns: squats (incl. leg presses, hack and belt squats) and lunges. */
const KNEE_DOMINANT: ReadonlySet<MovementPattern> = new Set(['squat', 'lunge']);

export interface MuscleRule {
  id: string;
  /** What the rule does, in one line (shown in the docs and test names). */
  summary: string;
  /** The reason, in plain words. */
  why: string;
}

/** Secondary muscles that become stabilisers (incidental, 0). */
interface DemoteRule extends MuscleRule {
  muscles: readonly MuscleId[];
  /** Whether the rule applies to this exercise. */
  applies: (e: Pick<ExerciseDef, 'id' | 'pattern'>) => boolean;
}

export const STABILISER_RULES: readonly DemoteRule[] = [
  {
    id: 'bracing',
    summary: 'Abs, obliques and hip flexors are stabilisers outside trunk exercises and carries.',
    why: 'In squats, presses, rows and pulls the trunk braces to hold the spine still; it does not move through a range under load.',
    muscles: ['abs', 'obliques', 'hip_flexors'],
    applies: (e) => !TRUNK.has(e.pattern),
  },
  {
    id: 'grip',
    summary: 'Forearms are stabilisers except in curls, wrist work and carries.',
    why: 'Holding a bar, handle or dumbbell is an isometric grip. In curls the forearm muscles help bend the elbow, and wrist work and carries train the grip itself.',
    muscles: ['forearms'],
    applies: (e) => e.pattern !== 'elbow_flexion' && e.pattern !== 'wrist' && e.pattern !== 'carry',
  },
  {
    id: 'spine',
    summary: 'The lower back is a stabiliser except in back and hip extensions.',
    why: 'In rows, squats and hinges the spinal erectors hold the back still under load. That is tiring but is not counted as training them through a range.',
    muscles: ['lower_back'],
    applies: (e) => e.pattern !== 'hip_extension',
  },
  {
    id: 'holding',
    summary: 'Upper back and traps are stabilisers in squats and hinges.',
    why: 'In front squats, goblet squats and deadlifts the upper back and traps hold the weight in place without moving.',
    muscles: ['upper_back', 'traps'],
    applies: (e) => e.pattern === 'squat' || e.pattern === 'hinge',
  },
  {
    id: 'biarticular',
    summary: 'Hamstrings are stabilisers in squats, leg presses and lunges.',
    why: 'The hamstrings cross both the hip and the knee: as the hip extends they shorten and as the knee extends they lengthen, so their length hardly changes in a squat or lunge.',
    muscles: ['hamstrings'],
    applies: (e) => KNEE_DOMINANT.has(e.pattern),
  },
  {
    id: 'ankle',
    summary: 'Calves are stabilisers in squats, lunges and leg curls.',
    why: 'They steady the ankle in squats and lunges. In a leg curl the calf only assists the bend at the knee; it is not trained the way a calf raise trains it.',
    muscles: ['calves'],
    applies: (e) => KNEE_DOMINANT.has(e.pattern) || e.pattern === 'knee_flexion',
  },
  {
    id: 'overhead_hold',
    summary: 'Shoulders are stabilisers in an overhead squat.',
    why: 'The arms only hold the weight overhead while the legs squat.',
    muscles: ['front_delts', 'side_delts'],
    applies: (e) => e.pattern === 'squat',
  },
];

/** Squats where stance or setup shifts the work toward the hips: glutes stay a main mover. */
const HIP_DOMINANT_SQUATS = /sumo|^back-squat-box$|^back-squat-low-bar$|^hack-squat-reverse$/;

export const ROLE_CHANGES: readonly MuscleRule[] = [
  {
    id: 'squat_glutes',
    summary: 'Glutes are secondary, not primary, in quad-dominant squats and leg presses.',
    why: 'The quads are the main movers in a squat and the glutes assist hip extension. Sumo, low-bar and box squats and the reverse hack squat keep the glutes as a main mover: the wider stance or forward lean shifts work to the hips.',
  },
  {
    id: 'incline_front_delts',
    summary: 'Front delts are a main mover in incline presses.',
    why: 'Raising the bench turns the press toward shoulder flexion, the front delt’s main action, so an incline press counts for the front delts as well as the upper chest.',
  },
];

export interface GradedMuscles {
  primary: MuscleId[];
  secondary: MuscleId[];
  stabilisers: MuscleId[];
  /** Ids of the rules that changed something (for tests and the docs). */
  applied: string[];
}

/** Grades one built-in's authored muscle lists. Strength-type entries only; others are returned as they are. */
export function gradeMuscles(e: Pick<ExerciseDef, 'id' | 'pattern' | 'category' | 'primary' | 'secondary'>): GradedMuscles {
  let primary = [...new Set(e.primary)];
  let secondary = [...new Set(e.secondary)].filter((m) => !primary.includes(m));
  const stabilisers: MuscleId[] = [];
  const applied: string[] = [];
  if (e.category === 'cardio' || e.category === 'mobility' || e.category === 'stretching') return { primary, secondary, stabilisers, applied };
  if (e.pattern === 'squat' && primary.includes('glutes') && primary.includes('quads') && !HIP_DOMINANT_SQUATS.test(e.id)) {
    primary = primary.filter((m) => m !== 'glutes');
    secondary = ['glutes', ...secondary];
    applied.push('squat_glutes');
  }
  if (e.pattern === 'incline_push' && primary.includes('chest') && secondary.includes('front_delts')) {
    primary = [...primary, 'front_delts'];
    secondary = secondary.filter((m) => m !== 'front_delts');
    applied.push('incline_front_delts');
  }
  for (const rule of STABILISER_RULES) {
    if (!rule.applies(e)) continue;
    const hit = secondary.filter((m) => rule.muscles.includes(m));
    if (!hit.length) continue;
    secondary = secondary.filter((m) => !hit.includes(m));
    for (const m of hit) if (!stabilisers.includes(m)) stabilisers.push(m);
    applied.push(rule.id);
  }
  return { primary, secondary, stabilisers, applied };
}
