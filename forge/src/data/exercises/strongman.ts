/**
 * Loaded carries, sled work and strongman implements.
 */
import { family, v, type FamilySpec } from './builder';

const CARRY = { repRange: [1, 1] as [number, number], restSec: 120 };
const EVENT = { repRange: [4, 8] as [number, number], restSec: 180 };

const CARRY_MISTAKES = ['Taking long, overreaching strides', 'Letting the torso lean or twist', 'Picking up a load you cannot set down safely'];

export const STRONGMAN: FamilySpec[] = [
  // -------------------------------------------------------------------- carries
  family({
    family: 'farmers-carry',
    primary: ['forearms', 'traps'],
    secondary: ['abs', 'obliques', 'glutes', 'quads'],
    pattern: 'carry',
    mechanic: 'compound',
    category: 'strongman',
    level: 'beginner',
    metric: 'weight_distance',
    ...CARRY,
    aliases: ["Farmer's walk", 'Farmer walk', 'Farmers carry'],
    steps: [
      'Stand up tall with your shoulders back and the loads at your sides.',
      'Walk forward with short, quick steps, keeping your torso upright and your grip tight.',
      'Stop under control and set the loads down by hinging at the hips.',
    ],
    cues: ['Stand tall and brace', 'Crush the handles', 'Short, quick steps'],
    mistakes: ['Shrugging the shoulders up', ...CARRY_MISTAKES],
    related: ['suitcase-carry', 'front-rack-carry', 'trap-bar-deadlift'],
    variants: [
      v('dumbbell', "Dumbbell Farmer's Carry", 'dumbbell', 'Set a pair of dumbbells beside your feet, hinge down and grip each one in the middle of the handle.'),
      v('kettlebell', "Kettlebell Farmer's Carry", 'kettlebell', 'Set a pair of kettlebells beside your feet, hinge down and grip each handle firmly.'),
      v('trap-bar', "Trap Bar Farmer's Carry", 'trap_bar', 'Load a trap bar on the floor, step inside it and grip the handles in the middle.', {
        aliases: ['Trap bar carry', 'Hex bar carry'],
      }),
      v('handles', "Farmer's Carry with Handles", 'other', 'Load the farmer handles evenly, stand between them and grip each one at its balance point.', {
        level: 'intermediate',
        loadType: 'per_side',
        aliases: ['Farmer handles', 'Strongman farmers walk'],
      }),
    ],
  }),

  family({
    family: 'suitcase-carry',
    primary: ['obliques', 'forearms'],
    secondary: ['abs', 'traps', 'abductors'],
    pattern: 'carry',
    mechanic: 'compound',
    category: 'strongman',
    level: 'beginner',
    metric: 'weight_distance',
    unilateral: true,
    ...CARRY,
    aliases: ['Single-arm carry', 'One-arm farmers carry'],
    steps: [
      'Stand up tall with the load at one side and your shoulders level.',
      'Walk forward with short steps without leaning toward or away from the load.',
      'Set the load down under control, then repeat with the other hand.',
    ],
    cues: ['Keep your shoulders level', 'Brace your midsection', 'Walk slowly and steadily'],
    mistakes: ['Leaning away from the load', ...CARRY_MISTAKES],
    related: ['farmers-carry', 'side-bend', 'side-plank'],
    variants: [
      v('dumbbell', 'Dumbbell Suitcase Carry', 'dumbbell', 'Set a dumbbell beside one foot, hinge down and grip it in the middle of the handle.'),
      v('kettlebell', 'Kettlebell Suitcase Carry', 'kettlebell', 'Set a kettlebell beside one foot, hinge down and grip the handle firmly.'),
    ],
  }),

  family({
    family: 'front-rack-carry',
    primary: ['abs', 'upper_back'],
    secondary: ['front_delts', 'biceps', 'quads', 'obliques'],
    pattern: 'carry',
    mechanic: 'compound',
    category: 'strongman',
    metric: 'weight_distance',
    ...CARRY,
    aliases: ['Rack walk', 'Front rack walk'],
    steps: [
      'Stand tall with the load held at your chest and your elbows tucked in front.',
      'Walk forward with short steps, keeping your ribs down and your breathing steady.',
      'Stop under control and lower the load safely.',
    ],
    cues: ['Keep your elbows up in front', 'Ribs down', 'Breathe behind the brace'],
    mistakes: ['Leaning back to balance the load', 'Letting the elbows drop', 'Holding the breath for the whole carry'],
    related: ['farmers-carry', 'zercher-carry', 'goblet-squat'],
    variants: [
      v('kettlebell', 'Kettlebell Front Rack Carry', 'kettlebell', 'Clean a pair of kettlebells into the front rack so they rest on the outside of your forearms.', {
        aliases: ['Double kettlebell rack carry'],
      }),
      v('dumbbell', 'Dumbbell Front Rack Carry', 'dumbbell', 'Lift a pair of dumbbells to your shoulders with one end of each resting lightly on them.'),
      v('barbell', 'Barbell Front Rack Carry', 'barbell', 'Unrack a barbell in the front rack position with the bar on your front delts and elbows high.', {
        level: 'advanced',
        aliases: ['Front rack barbell walk'],
      }),
    ],
  }),

  family({
    family: 'overhead-carry',
    primary: ['front_delts', 'side_delts', 'abs'],
    secondary: ['triceps', 'traps', 'obliques'],
    pattern: 'carry',
    mechanic: 'compound',
    category: 'strongman',
    metric: 'weight_distance',
    ...CARRY,
    aliases: ['Overhead walk', 'Waiter carry'],
    steps: [
      'Lock the load out overhead with your arm straight and your biceps near your ear.',
      'Walk forward with short steps, keeping your ribs down and the load stacked over your shoulder.',
      'Lower the load to your shoulder under control, then to the floor.',
    ],
    cues: ['Lock the elbow', 'Stack the load over your shoulder', 'Keep your ribs down'],
    mistakes: ['Arching the lower back', 'Letting the arm drift forward', 'Using a load you cannot lock out'],
    related: ['farmers-carry', 'shoulder-press', 'turkish-get-up'],
    variants: [
      v('kettlebell', 'Single-Arm Kettlebell Overhead Carry', 'kettlebell', 'Clean and press a kettlebell overhead with one arm so it rests on the back of your forearm.', {
        unilateral: true,
        aliases: ['Kettlebell waiter walk'],
      }),
      v('dumbbell', 'Single-Arm Dumbbell Overhead Carry', 'dumbbell', 'Press a dumbbell overhead with one arm and lock it out.', {
        unilateral: true,
        aliases: ['Dumbbell waiter walk'],
      }),
      v('barbell', 'Barbell Overhead Carry', 'barbell', 'Press or jerk a barbell overhead and lock it out with a shoulder-width or wider grip.', {
        level: 'advanced',
        aliases: ['Overhead barbell walk'],
      }),
    ],
  }),

  family({
    family: 'zercher-carry',
    primary: ['upper_back', 'abs'],
    secondary: ['biceps', 'quads', 'glutes'],
    pattern: 'carry',
    mechanic: 'compound',
    category: 'strongman',
    level: 'advanced',
    metric: 'weight_distance',
    ...CARRY,
    steps: [
      'Stand tall with the bar held in the crooks of your elbows and your hands together.',
      'Walk forward with short steps while keeping your upper back tight.',
      'Stop and return the bar to the rack or safety pins.',
    ],
    cues: ['Squeeze the bar into your body', 'Keep your chest up', 'Short steps'],
    mistakes: ['Rounding the upper back', 'Letting the bar slide toward the forearms'],
    related: ['zercher-squat', 'front-rack-carry', 'sandbag-carry'],
    variants: [
      v('', 'Zercher Carry', 'barbell', 'Set a barbell in a rack at about stomach height, wrap a pad around it and hook it in the crooks of your elbows.', {
        aliases: ['Zercher walk'],
      }),
    ],
  }),

  family({
    family: 'yoke-carry',
    primary: ['traps', 'upper_back', 'quads'],
    secondary: ['abs', 'glutes', 'calves'],
    pattern: 'carry',
    mechanic: 'compound',
    category: 'strongman',
    level: 'advanced',
    metric: 'weight_distance',
    ...CARRY,
    steps: [
      'Brace hard and stand up to lift the yoke off the floor.',
      'Walk forward with short, quick steps, keeping the yoke level.',
      'Stop under control and squat down to set the yoke on the floor.',
    ],
    cues: ['Brace before you lift', 'Keep your eyes forward', 'Quick, short steps'],
    mistakes: ['Letting the yoke swing side to side', 'Overstriding'],
    related: ['back-squat', 'farmers-carry', 'zercher-carry'],
    variants: [
      v('', 'Yoke Carry', 'other', 'Load the yoke evenly, step under the crossbar and set it across your upper back like a squat.', {
        aliases: ['Yoke walk', 'Super yoke'],
      }),
    ],
  }),

  family({
    family: 'sandbag-carry',
    primary: ['upper_back', 'abs'],
    secondary: ['biceps', 'forearms', 'quads', 'glutes'],
    pattern: 'carry',
    mechanic: 'compound',
    category: 'strongman',
    metric: 'weight_distance',
    ...CARRY,
    steps: [
      'Stand tall with the sandbag secured in the position described.',
      'Walk forward with short steps, keeping your torso upright and braced.',
      'Stop and lower the sandbag to the floor under control.',
    ],
    cues: ['Brace your midsection', 'Keep the bag tight to you', 'Short steps'],
    mistakes: ['Letting the bag slip down', 'Leaning back excessively'],
    related: ['zercher-carry', 'sandbag-lift', 'farmers-carry'],
    variants: [
      v('bear-hug', 'Sandbag Bear Hug Carry', 'other', 'Pick the sandbag up off the floor and hug it tightly against your chest with your arms wrapped around it.', {
        aliases: ['Bear hug carry'],
      }),
      v('shoulder', 'Sandbag Shoulder Carry', 'other', 'Lift the sandbag onto one shoulder and hold it in place with both hands.', {
        unilateral: true,
        aliases: ['Sandbag shouldered carry'],
      }),
    ],
  }),

  // -------------------------------------------------------------------- loading
  family({
    family: 'sandbag-lift',
    primary: ['glutes', 'hamstrings', 'upper_back'],
    secondary: ['lower_back', 'quads', 'biceps', 'traps'],
    pattern: 'hinge',
    mechanic: 'compound',
    category: 'strongman',
    ...EVENT,
    steps: [
      'Hinge down and wrap your arms around the sandbag, getting your hands underneath it.',
      'Lift it to your lap, then drive your hips forward explosively to bring it up as described.',
      'Lower the sandbag back to the floor under control or drop it safely if the floor allows.',
    ],
    cues: ['Get your hands under the bag', 'Use your hips, not your arms', 'Keep the bag close'],
    mistakes: ['Lifting with a rounded back from the floor', 'Pulling with the arms'],
    related: ['atlas-stone', 'sandbag-carry', 'clean'],
    variants: [
      v('to-shoulder', 'Sandbag to Shoulder', 'other', 'Stand over a sandbag with your feet a little wider than hip-width.', {
        aliases: ['Sandbag shouldering'],
      }),
      v('over-shoulder', 'Sandbag Over Shoulder', 'other', 'Stand over a sandbag with your feet a little wider than hip-width and clear space behind you.', {
        aliases: ['Sandbag toss over shoulder'],
      }),
    ],
  }),

  family({
    family: 'atlas-stone',
    primary: ['glutes', 'hamstrings', 'upper_back'],
    secondary: ['lower_back', 'biceps', 'quads', 'forearms'],
    pattern: 'hinge',
    mechanic: 'compound',
    category: 'strongman',
    level: 'advanced',
    ...EVENT,
    aliases: ['Stone lift'],
    steps: [
      'Hinge over the stone and wrap your arms around it, hands low on the far side.',
      'Roll the stone up onto your lap, then re-grip with your arms higher around it.',
      'Drive your hips forward explosively to bring the stone up as described.',
      'Release it onto the target or behind you safely.',
    ],
    cues: ['Squeeze the stone with your arms', 'Lap it before the final drive', 'Finish with your hips'],
    mistakes: ['Pulling the stone with a rounded back from the floor', 'Trying to lift it straight to the platform without lapping it first', 'Starting with a stone that is too heavy to lap'],
    related: ['sandbag-lift', 'deadlift', 'zercher-squat'],
    variants: [
      v('load', 'Atlas Stone Load', 'other', 'Place the stone between your feet a short step from a platform of the right height.', {
        aliases: ['Atlas stone to platform'],
      }),
      v('over-bar', 'Atlas Stone Over Bar', 'other', 'Place the stone between your feet in front of a bar or yoke set at chest height.', {
        aliases: ['Stone over yoke'],
      }),
      v('lap', 'Atlas Stone Lap', 'other', 'Place the stone between your feet with your stance a little wider than hip-width.', {
        level: 'intermediate',
        aliases: ['Stone to lap'],
        steps: [
          'Hinge over the stone and wrap your arms around it, hands low on the far side.',
          'Roll the stone up onto your lap by extending your hips partway.',
          'Lower it back to the floor under control.',
        ],
      }),
    ],
  }),

  family({
    family: 'keg-carry',
    primary: ['upper_back', 'abs'],
    secondary: ['biceps', 'forearms', 'quads'],
    pattern: 'carry',
    mechanic: 'compound',
    category: 'strongman',
    level: 'advanced',
    metric: 'weight_distance',
    ...CARRY,
    steps: [
      'Hinge down, grip the keg and lift it to your chest or shoulder.',
      'Walk forward with short steps, keeping it tight to your body.',
      'Stop and lower it to the floor under control.',
    ],
    cues: ['Keep the keg high and tight', 'Brace hard', 'Short steps'],
    mistakes: ['Letting the keg slip down the torso', 'Twisting while walking'],
    related: ['sandbag-carry', 'zercher-carry'],
    variants: [
      v('', 'Keg Carry', 'other', 'Stand over a filled keg with your feet about hip-width apart.', {
        aliases: ['Keg walk'],
      }),
    ],
  }),

  // ---------------------------------------------------------------- pressing
  family({
    family: 'log-press',
    primary: ['front_delts', 'triceps'],
    secondary: ['side_delts', 'upper_back', 'quads', 'abs'],
    pattern: 'vertical_push',
    mechanic: 'compound',
    category: 'strongman',
    level: 'advanced',
    ...EVENT,
    steps: [
      'Clean the log to the rack position on your chest with your elbows high.',
      'Dip at the knees and drive the log up, moving your head back so it travels straight.',
      'Lock it out overhead, then lower it back to your chest and to the floor with control.',
    ],
    cues: ['Elbows high in the rack', 'Drive with the legs', 'Push your head through at the top'],
    mistakes: ['Pressing the log forward instead of straight up', 'Leaning back excessively', 'Losing the brace in the dip'],
    related: ['axle-press', 'push-press', 'shoulder-press'],
    variants: [
      v('', 'Log Press', 'other', 'Load the log evenly, stand close to it and grip the neutral handles.', {
        aliases: ['Log clean and press', 'Strongman log'],
      }),
    ],
  }),

  family({
    family: 'axle-press',
    primary: ['front_delts', 'triceps'],
    secondary: ['side_delts', 'forearms', 'quads', 'abs'],
    pattern: 'vertical_push',
    mechanic: 'compound',
    category: 'strongman',
    level: 'advanced',
    ...EVENT,
    steps: [
      'Clean the axle to the rack position across your front delts.',
      'Dip at the knees and drive the axle overhead, moving your head out of the way.',
      'Lock out overhead, then lower the axle back to your shoulders under control.',
    ],
    cues: ['Squeeze the thick bar hard', 'Drive from the legs', 'Finish with the bar over your mid-foot'],
    mistakes: ['Pressing in front of the face', 'Losing grip on the clean'],
    related: ['log-press', 'push-press', 'shoulder-press'],
    variants: [
      v('', 'Axle Press', 'other', 'Load the axle evenly and grip it about shoulder-width apart with a full grip.', {
        aliases: ['Axle clean and press', 'Fat bar press'],
      }),
    ],
  }),

  family({
    family: 'circus-dumbbell-press',
    primary: ['front_delts', 'triceps'],
    secondary: ['side_delts', 'obliques', 'quads'],
    pattern: 'vertical_push',
    mechanic: 'compound',
    category: 'strongman',
    level: 'advanced',
    unilateral: true,
    ...EVENT,
    steps: [
      'Bring the dumbbell to your shoulder, resting one end on it.',
      'Dip and drive the dumbbell overhead with your legs and arm together.',
      'Lock it out, then lower it to the shoulder under control.',
    ],
    cues: ['Lean slightly away from the bell', 'Drive with the legs', 'Lock it out fully'],
    mistakes: ['Pressing with a soft lockout', 'Letting the bell drift forward'],
    related: ['shoulder-press', 'log-press', 'push-press'],
    variants: [
      v('', 'Circus Dumbbell Press', 'dumbbell', 'Stand over a circus dumbbell or thick-handled dumbbell and grip it in the middle.', {
        aliases: ['Circus DB', 'Circus dumbbell'],
      }),
    ],
  }),

  family({
    family: 'viking-press',
    primary: ['front_delts', 'triceps'],
    secondary: ['side_delts', 'upper_back', 'abs'],
    pattern: 'vertical_push',
    mechanic: 'compound',
    category: 'strongman',
    ...EVENT,
    steps: [
      'Stand facing the handles with them at shoulder height and your elbows under your hands.',
      'Press the handles up until your arms are straight overhead.',
      'Lower them back to shoulder height under control.',
    ],
    cues: ['Brace your midsection', 'Press straight up', 'Keep your elbows under the handles'],
    mistakes: ['Leaning back to finish the rep', 'Cutting the range short'],
    related: ['landmine-press', 'shoulder-press', 'log-press'],
    variants: [
      v('', 'Viking Press', 'landmine', 'Attach a viking press handle to a landmine or set up the viking press station, loading plates on the bar.', {
        aliases: ['Landmine viking press'],
      }),
    ],
  }),

  // ---------------------------------------------------------------- pulling
  family({
    family: 'axle-deadlift',
    primary: ['glutes', 'hamstrings', 'forearms'],
    secondary: ['lower_back', 'quads', 'traps', 'upper_back'],
    pattern: 'hinge',
    mechanic: 'compound',
    category: 'strongman',
    level: 'advanced',
    ...EVENT,
    steps: [
      'Hinge down and grip the axle just outside your legs with a double overhand or mixed grip.',
      'Brace, pull the slack out and push the floor away to stand up with the bar close.',
      'Lock out with your hips and knees, then lower the bar with control.',
    ],
    cues: ['Squeeze the thick bar', 'Keep the bar close', 'Push the floor away'],
    mistakes: ['Rounding the lower back', 'Jerking the bar off the floor'],
    related: ['deadlift', 'rack-pull', 'trap-bar-deadlift'],
    variants: [
      v('', 'Axle Deadlift', 'other', 'Load the axle evenly and stand with your mid-foot under it.', {
        aliases: ['Fat bar deadlift'],
      }),
    ],
  }),

  family({
    family: 'tire-flip',
    primary: ['glutes', 'hamstrings', 'quads'],
    secondary: ['lower_back', 'chest', 'triceps', 'upper_back'],
    pattern: 'hinge',
    mechanic: 'compound',
    category: 'strongman',
    level: 'advanced',
    ...EVENT,
    restSec: 150,
    steps: [
      'Squat down, place your chest against the tire and get your fingers under the edge.',
      'Drive forward and up with your legs and hips to lift the tire.',
      'Bring a knee up to push the tire, then switch your hands to push it over.',
      'Reset at the tire before the next flip.',
    ],
    cues: ['Drive forward into the tire, not straight up', 'Keep your chest on the tire', 'Use your legs'],
    mistakes: ['Pulling the tire like a deadlift with a rounded back', 'Curling the tire with the arms'],
    related: ['sandbag-lift', 'deadlift', 'sled-push'],
    variants: [
      v('', 'Tire Flip', 'other', 'Stand facing a large tire laid flat with your feet back and hip-width apart.', {
        aliases: ['Tyre flip'],
      }),
    ],
  }),

  // -------------------------------------------------------------------- sled
  family({
    family: 'sled-push',
    primary: ['quads', 'glutes'],
    secondary: ['calves', 'hamstrings', 'front_delts', 'triceps', 'abs'],
    pattern: 'carry',
    mechanic: 'compound',
    category: 'strongman',
    level: 'beginner',
    metric: 'weight_distance',
    ...CARRY,
    aliases: ['Prowler push'],
    steps: [
      'Lean into the sled with your arms locked and your body in a straight line.',
      'Drive the sled forward with powerful steps, pushing through the balls of your feet.',
      'Keep pushing for the planned distance, then stop under control.',
    ],
    cues: ['Stay low and lean in', 'Drive your knees forward', 'Keep your arms locked'],
    mistakes: ['Standing too upright', 'Taking short, choppy steps with no drive', 'Rounding the back'],
    related: ['sled-pull', 'farmers-carry', 'walking-lunge'],
    variants: [
      v('', 'Sled Push', 'sled', 'Load the sled and grip the high handles with your arms straight.', {
        aliases: ['High-handle sled push'],
      }),
      v('low-handle', 'Low-Handle Sled Push', 'sled', 'Load the sled and grip the low handles with your arms straight and your torso nearly parallel to the floor.', {
        level: 'intermediate',
        aliases: ['Low prowler push'],
      }),
    ],
  }),

  family({
    family: 'sled-pull',
    primary: ['quads', 'glutes', 'hamstrings'],
    secondary: ['calves', 'upper_back', 'forearms'],
    pattern: 'carry',
    mechanic: 'compound',
    category: 'strongman',
    level: 'beginner',
    metric: 'weight_distance',
    ...CARRY,
    aliases: ['Sled drag'],
    steps: [
      'Take up the slack in the strap or rope until you feel the sled.',
      'Move the sled with steady, powerful steps in the direction described.',
      'Continue for the planned distance, then stop under control.',
    ],
    cues: ['Keep tension on the strap', 'Stay braced', 'Steady steps'],
    mistakes: ['Jerking the strap', 'Leaning too far back or forward'],
    related: ['sled-push', 'farmers-carry', 'seated-cable-row'],
    variants: [
      v('forward', 'Forward Sled Drag', 'sled', 'Attach a harness or strap to the sled and face away from it with the strap behind you.', {
        aliases: ['Harness sled drag'],
      }),
      v('backward', 'Backward Sled Drag', 'sled', 'Attach straps with handles to the sled, face it and hold the handles at your waist with straight arms.', {
        primary: ['quads'],
        secondary: ['calves', 'glutes', 'forearms'],
        aliases: ['Reverse sled drag'],
      }),
      v('rope', 'Hand-Over-Hand Sled Pull', 'sled', 'Attach a long rope to the sled, walk it out to its full length and face the sled in an athletic stance.', {
        primary: ['lats', 'upper_back', 'biceps'],
        secondary: ['forearms', 'abs', 'glutes'],
        aliases: ['Rope sled pull', 'Sled rope pull'],
        steps: [
          'Brace in a half squat with the rope in both hands.',
          'Pull the rope toward you one hand over the other, bringing the sled in.',
          'Keep pulling until the sled reaches you.',
        ],
      }),
    ],
  }),

  // -------------------------------------------------------------- conditioning
  family({
    family: 'sledgehammer',
    primary: ['obliques', 'abs'],
    secondary: ['lats', 'forearms', 'front_delts', 'glutes'],
    pattern: 'core_rotation',
    mechanic: 'compound',
    category: 'strongman',
    level: 'beginner',
    metric: 'reps_only',
    ...EVENT,
    repRange: [10, 15],
    restSec: 90,
    steps: [
      'Slide your top hand down toward your bottom hand as you lift the hammer over your shoulder.',
      'Swing it down onto the tire by pulling with your arms and hinging at the hips.',
      'Let it rebound, switch your hand position and repeat on the other side.',
    ],
    cues: ['Use your hips and core, not just your arms', 'Keep your eyes on the target', 'Control the rebound'],
    mistakes: ['Swinging wildly without control', 'Standing too close to the tire'],
    related: ['woodchopper', 'medicine-ball'],
    variants: [
      v('', 'Sledgehammer Tire Strike', 'other', 'Stand facing a large tire laid flat with your feet about shoulder-width apart, holding a sledgehammer with one hand near the end and the other near the head.', {
        aliases: ['Sledgehammer swing', 'Hammer slam'],
      }),
    ],
  }),
];
