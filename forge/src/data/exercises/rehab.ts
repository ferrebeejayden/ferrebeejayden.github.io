/**
 * General rehabilitation-style and "prehab" exercises. These are common general exercises,
 * not treatment plans; every rehab entry carries a reminder to that effect (see REHAB_NOTE).
 */
import { family, HOLD, v, type FamilySpec } from './builder';

const LIGHT = { repRange: [12, 20] as [number, number], restSec: 45 };
const CONTROL = { repRange: [8, 12] as [number, number], restSec: 45 };
const TIMED = { ...HOLD, restSec: 45 };

const GENTLE_CUES = ['Move slowly and smoothly', 'Use light resistance', 'Stay in a pain-free range'];

export const REHAB: FamilySpec[] = [
  // ------------------------------------------------------------------ shoulder
  family({
    family: 'shoulder-external-rotation',
    primary: ['rear_delts'],
    secondary: ['upper_back'],
    pattern: 'other',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    aliases: ['External rotation', 'Rotator cuff external rotation'],
    steps: [
      'Keep your elbow bent to 90 degrees and close to the position shown in the setup.',
      'Rotate your forearm outward, away from your body, as far as is comfortable without moving your elbow.',
      'Return slowly to the start and finish the reps before switching sides.',
    ],
    cues: ['Keep your shoulder down and back', ...GENTLE_CUES],
    mistakes: ['Letting the elbow drift away from its position', 'Using a weight or band that is too heavy', 'Shrugging the shoulder'],
    related: ['shoulder-internal-rotation', 'face-pull', 'band-pull-apart'],
    variants: [
      v('band', 'Band External Rotation', 'band', 'Anchor a light band at elbow height, stand side-on to it and hold it in your far hand with a small towel between your elbow and side.', {
        aliases: ['Band ER', 'Banded shoulder external rotation'],
      }),
      v('cable', 'Cable External Rotation', 'cable', 'Set a pulley at elbow height, stand side-on to it and hold the handle in your far hand with your elbow at your side.', {
        aliases: ['Cable ER'],
      }),
      v('side-lying-dumbbell', 'Side-Lying Dumbbell External Rotation', 'dumbbell', 'Lie on your side with a light dumbbell in your top hand, elbow bent to 90 degrees and resting on your side with a towel under it.', {
        aliases: ['Side-lying ER'],
      }),
      v('band-90-90', 'Band 90/90 External Rotation', 'band', 'Anchor a light band in front of you at shoulder height and raise your upper arm out to the side at shoulder height, elbow bent to 90 degrees.', {
        level: 'intermediate',
        aliases: ['90-90 external rotation'],
        steps: [
          'Keep your upper arm level with your shoulder.',
          'Rotate your forearm up and back until it points to the ceiling, or as far as is comfortable.',
          'Lower slowly to the start and finish the reps before switching sides.',
        ],
      }),
      v('isometric', 'Isometric Shoulder External Rotation', 'bodyweight', 'Stand side-on to a door frame or wall with your elbow bent to 90 degrees and the back of your wrist against it.', {
        aliases: ['Isometric external rotation', 'Wall external rotation hold'],
        metric: 'duration',
        ...TIMED,
        steps: [
          'Keep your elbow at your side.',
          'Press the back of your wrist gently into the wall without letting your arm move.',
          'Hold steadily for the planned time, then switch sides.',
        ],
      }),
    ],
  }),

  family({
    family: 'shoulder-internal-rotation',
    primary: ['front_delts'],
    secondary: ['chest', 'lats'],
    pattern: 'other',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    aliases: ['Internal rotation'],
    steps: [
      'Keep your elbow bent to 90 degrees and tucked at your side.',
      'Rotate your forearm in across your stomach as far as is comfortable.',
      'Return slowly to the start and finish the reps before switching sides.',
    ],
    cues: ['Keep your elbow pinned', ...GENTLE_CUES],
    mistakes: ['Turning the torso to move the hand', 'Letting the elbow drift'],
    related: ['shoulder-external-rotation', 'band-pull-apart'],
    variants: [
      v('band', 'Band Internal Rotation', 'band', 'Anchor a light band at elbow height, stand side-on to it and hold it in your near hand with your elbow at your side.', {
        aliases: ['Band IR'],
      }),
      v('cable', 'Cable Internal Rotation', 'cable', 'Set a pulley at elbow height, stand side-on to it and hold the handle in your near hand with your elbow at your side.', {
        aliases: ['Cable IR'],
      }),
    ],
  }),

  family({
    family: 'band-pull-apart',
    primary: ['rear_delts', 'upper_back'],
    secondary: ['traps'],
    pattern: 'rear_delt_fly',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    ...LIGHT,
    steps: [
      'Hold your arms straight out in front of your chest.',
      'Pull the band apart by moving your hands out to the sides until it touches your chest or your arms are in line with your body.',
      'Return slowly to the start.',
    ],
    cues: ['Keep your arms straight', 'Keep your ribs down', 'Squeeze your shoulder blades together at the end'],
    mistakes: ['Shrugging the shoulders', 'Arching the lower back to finish the rep'],
    related: ['face-pull', 'rear-delt-fly', 'prone-ytw'],
    variants: [
      v('', 'Band Pull-Apart', 'band', 'Hold a light resistance band with both hands about shoulder-width apart, palms facing down.', {
        aliases: ['Pull-apart', 'Band pull apart'],
      }),
      v('underhand', 'Underhand Band Pull-Apart', 'band', 'Hold a light resistance band with both hands about shoulder-width apart, palms facing up.', {
        aliases: ['Supinated pull-apart'],
      }),
      v('diagonal', 'Diagonal Band Pull-Apart', 'band', 'Hold a light resistance band with both hands about shoulder-width apart in front of your chest.', {
        steps: [
          'Hold your arms straight out in front of your chest.',
          'Pull one hand up and out and the other down and out to create a diagonal line.',
          'Return slowly and alternate the direction each rep.',
        ],
      }),
    ],
  }),

  family({
    family: 'prone-ytw',
    primary: ['rear_delts', 'traps'],
    secondary: ['upper_back', 'side_delts'],
    pattern: 'rear_delt_fly',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    ...CONTROL,
    steps: [
      'Lift your arms a few inches off the support by squeezing your shoulder blades back and down.',
      'Hold for a second at the top without shrugging.',
      'Lower slowly and repeat.',
    ],
    cues: ['Thumbs point up toward the ceiling', 'Keep your neck long', 'Use no weight or very light weight'],
    mistakes: ['Lifting the chest to raise the arms higher', 'Shrugging toward the ears'],
    related: ['y-raise', 'band-pull-apart', 'rear-delt-fly'],
    variants: [
      v('y', 'Prone Y Raise', 'bodyweight', 'Lie face down on a mat or incline bench with your arms reaching overhead in a Y shape.', {
        pattern: 'lateral_raise',
        primary: ['traps', 'side_delts'],
        secondary: ['rear_delts', 'upper_back'],
        aliases: ['Y raise'],
      }),
      v('t', 'Prone T Raise', 'bodyweight', 'Lie face down on a mat or incline bench with your arms straight out to the sides in a T shape.', {
        primary: ['rear_delts', 'upper_back'],
        secondary: ['traps'],
        aliases: ['T raise'],
      }),
      v('w', 'Prone W Raise', 'bodyweight', 'Lie face down on a mat or incline bench with your elbows bent and tucked toward your ribs in a W shape.', {
        aliases: ['W raise'],
      }),
    ],
  }),

  family({
    family: 'scapular-control',
    primary: ['front_delts', 'chest'],
    secondary: ['upper_back', 'traps'],
    pattern: 'other',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    ...CONTROL,
    steps: [
      'Keep your arms in the start position with your elbows still.',
      'Move only your shoulder blades through the motion described.',
      'Return slowly and repeat with steady breathing.',
    ],
    cues: ['Keep your neck relaxed', 'Move slowly', 'Keep your ribs down'],
    mistakes: ['Bending the elbows to fake the movement', 'Shrugging the shoulders up'],
    related: ['wall-slide', 'band-pull-apart', 'push-up'],
    variants: [
      v('push-up', 'Scapular Push-Up', 'bodyweight', 'Set up in a high plank or on your knees with your hands under your shoulders and arms straight.', {
        aliases: ['Scap push-up', 'Plank protraction'],
        steps: [
          'Keep your arms locked straight.',
          'Let your chest sink slightly as your shoulder blades come together, then push the floor away so they spread apart.',
          'Repeat slowly for the planned reps.',
        ],
      }),
      v('serratus-punch', 'Band Serratus Punch', 'band', 'Anchor a light band behind you at chest height and hold the end in one hand with your arm straight out in front.', {
        unilateral: true,
        aliases: ['Serratus punch'],
        steps: [
          'Keep your arm straight and your elbow locked.',
          'Reach your hand forward a few inches by moving your shoulder blade around your ribs.',
          'Return slowly and finish the reps before switching sides.',
        ],
      }),
      v('cable-serratus-punch', 'Cable Serratus Punch', 'cable', 'Set a pulley at chest height, face away from it and hold the handle in one hand with your arm straight out in front.', {
        unilateral: true,
        steps: [
          'Keep your arm straight and your elbow locked.',
          'Reach your hand forward a few inches by moving your shoulder blade around your ribs.',
          'Return slowly and finish the reps before switching sides.',
        ],
      }),
    ],
  }),

  family({
    family: 'wall-slide',
    primary: ['traps', 'front_delts'],
    secondary: ['upper_back', 'side_delts'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'rehab',
    level: 'beginner',
    ...CONTROL,
    steps: [
      'Press your forearms or the backs of your arms lightly into the wall.',
      'Slide your arms up overhead as far as you can while keeping contact and your ribs down.',
      'Slide back down slowly, pulling your shoulder blades down as you go.',
    ],
    cues: ['Keep your lower back from arching', 'Keep your shoulders away from your ears', 'Move slowly'],
    mistakes: ['Arching the lower back to get the arms higher', 'Losing contact with the wall'],
    related: ['scapular-control', 'shoulder-pass-through', 'prone-ytw'],
    variants: [
      v('', 'Wall Slide', 'bodyweight', 'Stand facing a wall with your forearms on it, elbows at shoulder height.', {
        aliases: ['Forearm wall slide'],
      }),
      v('wall-angel', 'Wall Angel', 'bodyweight', 'Stand with your back, head and glutes against a wall and your arms in a goalpost shape against it.', {
        aliases: ['Wall angels', 'Back-to-wall slide'],
      }),
    ],
  }),

  family({
    family: 'shoulder-pendulum',
    primary: ['front_delts', 'rear_delts'],
    secondary: ['side_delts'],
    pattern: 'mobility',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    metric: 'duration',
    unilateral: true,
    ...TIMED,
    steps: [
      'Let your working arm hang straight down and relaxed.',
      'Shift your body weight gently so the arm swings in small circles or forward and back.',
      'Keep going for the planned time, then switch arms.',
    ],
    cues: ['Let the arm stay relaxed', 'Use your body to create the motion', 'Keep the circles small'],
    mistakes: ['Actively swinging the arm with the shoulder muscles', 'Making large circles too soon'],
    related: ['controlled-articular-rotation', 'arm-circle'],
    variants: [
      v('', 'Shoulder Pendulum', 'bodyweight', 'Lean forward and support yourself with one hand on a table or bench.', {
        aliases: ['Pendulum swing', 'Codman pendulum'],
      }),
    ],
  }),

  // ---------------------------------------------------------------------- knee
  family({
    family: 'terminal-knee-extension',
    primary: ['quads'],
    secondary: [],
    pattern: 'knee_extension',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    aliases: ['TKE'],
    steps: [
      'Start with your working knee slightly bent and the band pulling it forward.',
      'Straighten your knee fully by squeezing your thigh, pushing back against the band.',
      'Let the knee bend slowly to the start and finish the reps before switching sides.',
    ],
    cues: ['Squeeze the front of your thigh at the end', 'Keep your heel down', 'Hold for a second at full extension'],
    mistakes: ['Locking the knee back aggressively', 'Shifting the hips instead of straightening the knee'],
    related: ['leg-extension', 'spanish-squat', 'quad-activation'],
    variants: [
      v('band', 'Band Terminal Knee Extension', 'band', 'Anchor a band at knee height, loop it behind your working knee and step back until there is tension.', {
        aliases: ['Band TKE', 'Banded knee extension'],
      }),
      v('cable', 'Cable Terminal Knee Extension', 'cable', 'Attach a strap or ankle cuff to a low pulley at knee height, loop it behind your knee and step back facing the stack.', {
        aliases: ['Cable TKE'],
      }),
    ],
  }),

  family({
    family: 'straight-leg-raise',
    primary: ['quads', 'hip_flexors'],
    secondary: ['abs'],
    pattern: 'other',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    aliases: ['SLR'],
    steps: [
      'Tighten the thigh of your straight leg so the knee is fully locked.',
      'Lift the straight leg to about the height of your other knee.',
      'Lower slowly and finish the reps before switching sides.',
    ],
    cues: ['Keep the knee straight the whole time', 'Keep your lower back relaxed against the floor', 'Lower slowly'],
    mistakes: ['Letting the knee bend as the leg lifts', 'Lifting the leg too quickly'],
    related: ['quad-activation', 'terminal-knee-extension', 'leg-raise'],
    variants: [
      v('', 'Straight Leg Raise', 'bodyweight', 'Lie on your back with one knee bent and foot flat, the other leg straight.', {
        aliases: ['Supine straight leg raise'],
      }),
      v('ankle-weight', 'Weighted Straight Leg Raise', 'other', 'Strap a light ankle weight to one leg and lie on your back with the other knee bent.', {
        metric: 'weight_reps',
        aliases: ['Ankle weight leg raise'],
      }),
    ],
  }),

  family({
    family: 'quad-activation',
    primary: ['quads'],
    secondary: [],
    pattern: 'knee_extension',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...CONTROL,
    steps: [
      'Tighten the muscle on the front of your thigh to straighten the knee as fully as you comfortably can.',
      'Hold the squeeze for a few seconds.',
      'Relax slowly and repeat, then switch sides.',
    ],
    cues: ['Squeeze hard but without pain', 'Keep the rest of your body relaxed', 'Breathe steadily'],
    mistakes: ['Holding the breath', 'Rushing the squeeze'],
    related: ['straight-leg-raise', 'terminal-knee-extension'],
    variants: [
      v('quad-set', 'Quad Set', 'bodyweight', 'Sit or lie with your leg straight and a small rolled towel under your knee.', {
        aliases: ['Quadriceps set', 'Static quad contraction'],
      }),
      v('short-arc', 'Short-Arc Quad', 'bodyweight', 'Lie on your back with a foam roller or rolled towel under your working knee.', {
        aliases: ['Short arc quad set', 'SAQ'],
        steps: [
          'Keep the back of your knee on the roll.',
          'Lift your foot until your knee is straight and hold for a few seconds.',
          'Lower slowly and repeat, then switch sides.',
        ],
      }),
    ],
  }),

  family({
    family: 'spanish-squat',
    primary: ['quads'],
    secondary: ['glutes'],
    pattern: 'squat',
    mechanic: 'compound',
    category: 'rehab',
    level: 'beginner',
    ...CONTROL,
    steps: [
      'Sit back into the band with your shins vertical and your torso upright.',
      'Lower until your thighs are close to parallel or as low as is comfortable.',
      'Stand back up by driving through your heels.',
    ],
    cues: ['Keep your shins vertical', 'Let the band support you', 'Move slowly'],
    mistakes: ['Letting the knees drift forward', 'Using a band that is not securely anchored'],
    related: ['wall-sit', 'terminal-knee-extension', 'bodyweight-squat'],
    variants: [
      v('', 'Spanish Squat', 'band', 'Loop a heavy band around a secure post and behind both knees, then step back until it is taut.', {
        aliases: ['Banded Spanish squat'],
      }),
      v('hold', 'Spanish Squat Hold', 'band', 'Loop a heavy band around a secure post and behind both knees, then step back until it is taut.', {
        aliases: ['Isometric Spanish squat', 'Banded squat hold'],
        metric: 'duration',
        ...TIMED,
        steps: [
          'Sit back into the band with your shins vertical.',
          'Hold at a comfortable depth while breathing steadily.',
          'Stand up slowly when the time is up.',
        ],
      }),
    ],
  }),

  family({
    family: 'step-down',
    primary: ['quads', 'glutes'],
    secondary: ['abductors'],
    pattern: 'lunge',
    mechanic: 'compound',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...CONTROL,
    aliases: ['Eccentric step-down'],
    steps: [
      'Stand tall on your working leg with your hips level.',
      'Slowly bend the working knee to lower your free heel toward the floor, keeping your knee over your toes.',
      'Tap the floor lightly with your heel, then stand back up through the working leg.',
    ],
    cues: ['Keep your knee in line with your second toe', 'Keep your hips level', 'Lower slowly'],
    mistakes: ['Letting the knee cave inward', 'Dropping onto the free foot'],
    related: ['step-up', 'split-squat', 'single-leg-balance'],
    variants: [
      v('forward', 'Forward Step-Down', 'bodyweight', 'Stand on a low step with your working foot near the front edge and the other leg hanging in front.', {
        aliases: ['Front step-down'],
      }),
      v('lateral', 'Lateral Step-Down', 'bodyweight', 'Stand side-on on a low step with your working foot on it and the other leg hanging off the side.', {
        aliases: ['Side step-down'],
      }),
    ],
  }),

  family({
    family: 'heel-slide',
    primary: ['hamstrings'],
    secondary: ['quads'],
    pattern: 'knee_flexion',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...CONTROL,
    steps: [
      'Slide your heel slowly toward your glutes, bending your knee as far as is comfortable.',
      'Pause briefly at the end of the range.',
      'Slide your heel back out until your leg is straight, then repeat.',
    ],
    cues: GENTLE_CUES,
    mistakes: ['Forcing the knee past a comfortable bend', 'Lifting the heel off the floor'],
    related: ['quad-activation', 'leg-curl'],
    variants: [
      v('', 'Heel Slide', 'bodyweight', 'Lie on your back with both legs straight, a towel under your working heel if the floor is grippy.', {
        aliases: ['Supine heel slide'],
      }),
    ],
  }),

  // ----------------------------------------------------------------------- hip
  family({
    family: 'clamshell',
    primary: ['abductors', 'glutes'],
    secondary: [],
    pattern: 'hip_abduction',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    aliases: ['Clam'],
    steps: [
      'Keep your feet together and your hips stacked.',
      'Lift your top knee as far as you can without rolling your hips back.',
      'Lower slowly and finish the reps before switching sides.',
    ],
    cues: ['Keep your hips stacked vertically', 'Squeeze the side of your hip', 'Move slowly'],
    mistakes: ['Rolling the pelvis back to lift higher', 'Rushing the reps'],
    related: ['hip-abduction', 'fire-hydrant', 'lateral-band-walk'],
    variants: [
      v('', 'Clamshell', 'bodyweight', 'Lie on your side with your knees bent to about 45 degrees and your head resting on your arm.', {
        aliases: ['Clamshells'],
      }),
      v('band', 'Banded Clamshell', 'band', 'Lie on your side with a mini band just above your knees and your knees bent to about 45 degrees.', {
        aliases: ['Band clamshell'],
      }),
    ],
  }),

  family({
    family: 'fire-hydrant',
    primary: ['abductors', 'glutes'],
    secondary: ['abs'],
    pattern: 'hip_abduction',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    steps: [
      'Brace your midsection and keep your back flat.',
      'Lift one bent knee out to the side as high as you can without shifting your weight.',
      'Lower slowly and finish the reps before switching sides.',
    ],
    cues: ['Keep your hips level', 'Keep your arms straight', 'Move slowly'],
    mistakes: ['Leaning away from the working leg', 'Rotating the torso'],
    related: ['clamshell', 'hip-abduction', 'glute-kickback'],
    variants: [
      v('', 'Fire Hydrant', 'bodyweight', 'Start on your hands and knees with your hands under your shoulders and knees under your hips.', {
        aliases: ['Quadruped hip abduction'],
      }),
      v('band', 'Banded Fire Hydrant', 'band', 'Start on your hands and knees with a mini band just above your knees.'),
    ],
  }),

  family({
    family: 'lateral-band-walk',
    primary: ['abductors', 'glutes'],
    secondary: ['quads'],
    pattern: 'hip_abduction',
    mechanic: 'compound',
    category: 'rehab',
    level: 'beginner',
    ...LIGHT,
    aliases: ['Band walk'],
    steps: [
      'Sit into a quarter squat with your chest up and the band taut.',
      'Step out to the side with one foot, then follow with the other, keeping tension on the band.',
      'Take the planned number of steps, then return the other way.',
    ],
    cues: ['Keep your toes pointing forward', 'Stay low the whole time', 'Do not let your feet come together'],
    mistakes: ['Standing up tall between steps', 'Letting the knees cave in'],
    related: ['clamshell', 'hip-abduction', 'fire-hydrant'],
    variants: [
      v('', 'Lateral Band Walk', 'band', 'Place a mini band just above your knees or around your ankles and stand with your feet hip-width apart.', {
        aliases: ['Side band walk', 'Crab walk with band'],
      }),
      v('monster', 'Monster Walk', 'band', 'Place a mini band around your ankles or just above your knees and stand with your feet hip-width apart.', {
        aliases: ['Banded monster walk'],
        steps: [
          'Sit into a quarter squat with the band taut.',
          'Step forward and out diagonally with one foot, then the other, keeping tension on the band.',
          'Walk forward for the planned steps, then walk backward the same way.',
        ],
      }),
    ],
  }),

  family({
    family: 'hip-hike',
    primary: ['abductors'],
    secondary: ['obliques', 'glutes'],
    pattern: 'hip_abduction',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    aliases: ['Hip hitch', 'Pelvic drop'],
    steps: [
      'Keep your standing knee straight but not locked.',
      'Let the hip of your hanging leg drop slowly toward the floor.',
      'Lift it back up past level by squeezing the side of your standing hip, then repeat.',
    ],
    cues: ['Move only at the pelvis', 'Keep your shoulders level', 'Go slowly'],
    mistakes: ['Bending the standing knee', 'Leaning the torso sideways'],
    related: ['clamshell', 'lateral-band-walk', 'single-leg-balance'],
    variants: [
      v('', 'Hip Hike', 'bodyweight', 'Stand side-on on a low step with your working leg on it and the other leg hanging off the edge.'),
    ],
  }),

  family({
    family: 'copenhagen-plank',
    primary: ['adductors'],
    secondary: ['obliques', 'abs'],
    pattern: 'hip_adduction',
    mechanic: 'compound',
    category: 'rehab',
    unilateral: true,
    metric: 'duration',
    ...TIMED,
    aliases: ['Copenhagen'],
    steps: [
      'Lift your hips so your body forms a straight line, pressing your top leg down into the bench.',
      'Keep your bottom leg hanging free or lightly touching the floor.',
      'Hold for the planned time, then switch sides.',
    ],
    cues: ['Squeeze your top leg into the bench', 'Keep your hips high', 'Start with short holds'],
    mistakes: ['Letting the hips sag', 'Jumping to the long-lever version too soon'],
    related: ['side-plank', 'hip-adduction'],
    variants: [
      v('short-lever', 'Short-Lever Copenhagen Plank', 'bodyweight', 'Lie on your side next to a bench and rest the inside of your top knee on it, supporting yourself on your forearm.', {
        level: 'beginner',
        aliases: ['Bent-knee Copenhagen plank', 'Copenhagen plank (knee)'],
      }),
      v('long-lever', 'Long-Lever Copenhagen Plank', 'bodyweight', 'Lie on your side next to a bench and rest the inside of your top ankle or foot on it, supporting yourself on your forearm.', {
        level: 'advanced',
        aliases: ['Copenhagen plank', 'Straight-leg Copenhagen plank'],
      }),
      v('adduction', 'Copenhagen Adduction', 'bodyweight', 'Lie on your side next to a bench with your top knee or ankle on it and your forearm on the floor.', {
        level: 'intermediate',
        metric: 'reps_only',
        ...CONTROL,
        aliases: ['Copenhagen hip adduction', 'Copenhagen raise'],
        steps: [
          'Press your top leg into the bench to lift your hips and bring your bottom leg up to meet the bench.',
          'Lower your hips and bottom leg slowly toward the floor.',
          'Repeat for the planned reps, then switch sides.',
        ],
      }),
    ],
  }),

  // ---------------------------------------------------------------------- core
  family({
    family: 'dead-bug',
    primary: ['abs'],
    secondary: ['obliques', 'hip_flexors'],
    pattern: 'core_anti_extension',
    mechanic: 'compound',
    category: 'rehab',
    level: 'beginner',
    ...CONTROL,
    aliases: ['Deadbug'],
    steps: [
      'Press your lower back gently into the floor and keep it there.',
      'Slowly extend one arm overhead and the opposite leg out straight, stopping before your back arches.',
      'Return to the start and alternate sides.',
    ],
    cues: ['Exhale as you reach', 'Keep your lower back down', 'Move slowly'],
    mistakes: ['Letting the lower back arch off the floor', 'Rushing the reps'],
    related: ['bird-dog', 'plank', 'hollow-body'],
    variants: [
      v('', 'Dead Bug', 'bodyweight', 'Lie on your back with your arms pointing to the ceiling and your knees bent at 90 degrees over your hips.'),
      v('heel-tap', 'Dead Bug Heel Tap', 'bodyweight', 'Lie on your back with your knees bent at 90 degrees over your hips and your arms on the floor by your sides.', {
        aliases: ['Bent-knee dead bug'],
        steps: [
          'Press your lower back gently into the floor.',
          'Lower one heel slowly to tap the floor, keeping the knee bent.',
          'Return it to the start and alternate sides.',
        ],
      }),
      v('band', 'Band-Resisted Dead Bug', 'band', 'Anchor a band behind your head, lie on your back and hold it with straight arms over your chest, knees at 90 degrees.', {
        level: 'intermediate',
        aliases: ['Banded dead bug'],
        steps: [
          'Pull the band toward your hips slightly to brace and keep your lower back down.',
          'Extend one leg out straight while your arms stay still.',
          'Return it and alternate legs.',
        ],
      }),
      v('kettlebell', 'Kettlebell Dead Bug', 'kettlebell', 'Lie on your back holding a light kettlebell over your chest with both hands, knees at 90 degrees.', {
        level: 'intermediate',
        steps: [
          'Keep the kettlebell still over your chest and your lower back down.',
          'Extend one leg out straight, stopping before your back arches.',
          'Return it and alternate legs.',
        ],
      }),
    ],
  }),

  family({
    family: 'bird-dog',
    primary: ['lower_back', 'glutes', 'abs'],
    secondary: ['rear_delts', 'obliques'],
    pattern: 'core_anti_rotation',
    mechanic: 'compound',
    category: 'rehab',
    level: 'beginner',
    ...CONTROL,
    aliases: ['Birddog', 'Quadruped arm and leg raise'],
    steps: [
      'Brace your midsection and keep your back flat.',
      'Reach one arm forward and the opposite leg back until both are level with your body.',
      'Pause briefly, return slowly and alternate sides.',
    ],
    cues: ['Keep your hips level', 'Reach long rather than high', 'Imagine balancing a cup on your back'],
    mistakes: ['Arching the lower back as the leg lifts', 'Rotating the hips open'],
    related: ['dead-bug', 'plank', 'superman'],
    variants: [
      v('', 'Bird Dog', 'bodyweight', 'Start on your hands and knees with your hands under your shoulders and knees under your hips.'),
      v('hold', 'Bird Dog Hold', 'bodyweight', 'Start on your hands and knees with your hands under your shoulders and knees under your hips.', {
        aliases: ['Bird dog isometric', 'Quadruped hold'],
        metric: 'duration',
        unilateral: true,
        ...TIMED,
        steps: [
          'Brace and reach one arm forward and the opposite leg back.',
          'Hold the position still with your hips level.',
          'Hold for the planned time, then switch sides.',
        ],
      }),
    ],
  }),

  family({
    family: 'mcgill-curl-up',
    primary: ['abs'],
    secondary: ['obliques'],
    pattern: 'core_flexion',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    ...CONTROL,
    steps: [
      'Brace your midsection without flattening or arching your lower back.',
      'Lift your head and shoulders just an inch or two off the floor, keeping your neck still.',
      'Hold for a few seconds, then lower slowly and repeat.',
    ],
    cues: ['Think of lifting your chest as one unit', 'Keep your chin still', 'Breathe while you hold'],
    mistakes: ['Curling the neck forward', 'Lifting too high'],
    related: ['crunch', 'dead-bug'],
    variants: [
      v('', 'McGill Curl-Up', 'bodyweight', 'Lie on your back with one knee bent, the other leg straight and your hands under the small of your back.', {
        aliases: ['Modified curl-up', 'Curl-up'],
      }),
    ],
  }),

  family({
    family: 'pelvic-tilt',
    primary: ['abs'],
    secondary: ['glutes'],
    pattern: 'core_flexion',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    ...CONTROL,
    steps: [
      'Breathe out and gently flatten your lower back into the floor by tilting your pelvis back.',
      'Hold for a few seconds.',
      'Relax back to neutral and repeat.',
    ],
    cues: ['Use your abs, not your legs', 'Keep the movement small', 'Breathe steadily'],
    mistakes: ['Lifting the hips off the floor', 'Holding the breath'],
    related: ['dead-bug', 'glute-bridge'],
    variants: [
      v('', 'Posterior Pelvic Tilt', 'bodyweight', 'Lie on your back with your knees bent and feet flat on the floor.', {
        aliases: ['Pelvic tilt', 'Supine pelvic tilt'],
      }),
    ],
  }),

  family({
    family: 'prone-press-up',
    primary: ['lower_back'],
    secondary: ['abs'],
    pattern: 'mobility',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    ...CONTROL,
    steps: [
      'Keep your hips and legs relaxed on the floor.',
      'Press your upper body up slowly with your arms as far as is comfortable.',
      'Lower back down slowly and repeat.',
    ],
    cues: ['Let your lower back relax', 'Keep your hips down', 'Only go as high as is comfortable'],
    mistakes: ['Squeezing the glutes hard', 'Pushing into pain'],
    related: ['back-stretch', 'cat-cow'],
    variants: [
      v('', 'Prone Press-Up', 'bodyweight', 'Lie face down with your hands under your shoulders.', {
        aliases: ['Press-up extension', 'Prone back extension'],
      }),
    ],
  }),

  family({
    family: 'hip-hinge-drill',
    primary: ['hamstrings', 'glutes'],
    secondary: ['lower_back'],
    pattern: 'hinge',
    mechanic: 'compound',
    category: 'rehab',
    level: 'beginner',
    ...CONTROL,
    steps: [
      'Push your hips back with soft knees while keeping the dowel touching your head, upper back and tailbone.',
      'Stop when you feel a stretch in your hamstrings or the dowel loses contact.',
      'Drive your hips forward to stand tall and repeat.',
    ],
    cues: ['Three points of contact the whole time', 'Push your hips back, not down', 'Keep your shins nearly vertical'],
    mistakes: ['Rounding away from the dowel', 'Squatting down instead of hinging'],
    related: ['romanian-deadlift', 'good-morning', 'kettlebell-swing'],
    variants: [
      v('', 'Dowel Hip Hinge', 'other', 'Hold a dowel or broomstick along your back so it touches your head, upper back and tailbone.', {
        aliases: ['Hip hinge drill', 'PVC hip hinge'],
      }),
    ],
  }),

  // ---------------------------------------------------------------- ankle/foot
  family({
    family: 'ankle-band-exercise',
    primary: ['calves'],
    secondary: [],
    pattern: 'other',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    aliases: ['Banded ankle exercise'],
    steps: [
      'Keep your leg still so only your ankle moves.',
      'Move your foot slowly against the band through a comfortable range.',
      'Return slowly and finish the reps before switching sides.',
    ],
    cues: GENTLE_CUES,
    mistakes: ['Moving the whole leg instead of the ankle', 'Letting the band snap back'],
    related: ['tibialis-raise', 'standing-calf-raise', 'single-leg-balance'],
    variants: [
      v('dorsiflexion', 'Band Ankle Dorsiflexion', 'band', 'Sit with your leg straight and loop a light band around the top of your foot, anchored in front of you.', {
        aliases: ['Banded dorsiflexion'],
      }),
      v('plantarflexion', 'Band Ankle Plantarflexion', 'band', 'Sit with your leg straight and loop a light band around the ball of your foot, holding the ends.', {
        aliases: ['Banded calf press', 'Band ankle pump'],
      }),
      v('inversion', 'Band Ankle Inversion', 'band', 'Sit with your leg straight and loop a light band around the inside of your foot, anchored to the outside.', {
        aliases: ['Banded inversion'],
      }),
      v('eversion', 'Band Ankle Eversion', 'band', 'Sit with your leg straight and loop a light band around the outside of your foot, anchored to the inside.', {
        aliases: ['Banded eversion'],
      }),
    ],
  }),

  family({
    family: 'single-leg-balance',
    primary: ['calves', 'abductors'],
    secondary: ['glutes', 'abs', 'quads'],
    pattern: 'other',
    mechanic: 'compound',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    metric: 'duration',
    ...TIMED,
    aliases: ['Balance training'],
    steps: [
      'Lift one foot off the floor and balance on the other leg with a soft knee.',
      'Keep your hips level and your eyes on a fixed point.',
      'Hold for the planned time, then switch legs.',
    ],
    cues: ['Stand near a wall or rail you can touch if needed', 'Grip the floor lightly with your toes', 'Breathe steadily'],
    mistakes: ['Locking the standing knee', 'Letting the hip drop on the lifted side'],
    related: ['step-down', 'hip-hike', 'ankle-band-exercise'],
    variants: [
      v('', 'Single-Leg Balance', 'bodyweight', 'Stand on a flat floor next to a wall or sturdy support.', {
        aliases: ['Single-leg stand', 'One-leg balance'],
      }),
      v('unstable', 'Single-Leg Balance on Foam Pad', 'other', 'Stand on a balance pad or folded mat next to a wall or sturdy support.', {
        level: 'intermediate',
        aliases: ['Unstable surface balance'],
      }),
    ],
  }),

  family({
    family: 'eccentric-calf-raise',
    primary: ['calves'],
    secondary: [],
    pattern: 'calf_raise',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...CONTROL,
    aliases: ['Heel drop'],
    steps: [
      'Rise up onto the balls of both feet.',
      'Shift onto the working foot and lower your heel slowly below the step over about three seconds.',
      'Use both feet to rise again and repeat, then switch sides.',
    ],
    cues: ['Lower slowly', 'Hold a rail for balance', 'Keep the movement smooth'],
    mistakes: ['Dropping quickly into the bottom', 'Bouncing at the bottom'],
    related: ['standing-calf-raise', 'calf-stretch'],
    variants: [
      v('straight-knee', 'Eccentric Heel Drop', 'bodyweight', 'Stand on a step with the balls of your feet on the edge and your knees straight, holding a rail.', {
        aliases: ['Eccentric calf raise', 'Straight-knee heel drop'],
      }),
      v('bent-knee', 'Bent-Knee Eccentric Heel Drop', 'bodyweight', 'Stand on a step with the balls of your feet on the edge and your knees slightly bent, holding a rail.', {
        aliases: ['Soleus heel drop'],
      }),
    ],
  }),

  family({
    family: 'heel-toe-walk',
    primary: ['calves'],
    secondary: [],
    pattern: 'other',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    metric: 'duration',
    ...TIMED,
    steps: [
      'Stand tall and rise into the position described.',
      'Walk with small, steady steps, staying in that position.',
      'Walk for the planned time or distance, then rest.',
    ],
    cues: ['Stand tall', 'Take small steps', 'Use a wall nearby if your balance is shaky'],
    mistakes: ['Leaning forward or back', 'Rushing the steps'],
    related: ['tibialis-raise', 'single-leg-balance'],
    variants: [
      v('heel', 'Heel Walk', 'bodyweight', 'Stand on a clear, flat floor and lift your toes off the ground so you are on your heels.', {
        aliases: ['Heel walking'],
      }),
      v('toe', 'Toe Walk', 'bodyweight', 'Stand on a clear, flat floor and rise up onto the balls of your feet.', {
        aliases: ['Tiptoe walk'],
      }),
    ],
  }),

  family({
    family: 'toe-towel-scrunch',
    primary: ['calves'],
    secondary: [],
    pattern: 'other',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    steps: [
      'Keep your heel on the floor.',
      'Curl your toes to scrunch the towel toward you.',
      'Relax, spread your toes and repeat until the towel is gathered, then switch feet.',
    ],
    cues: ['Use only your toes', 'Keep your heel down', 'Spread your toes between scrunches'],
    mistakes: ['Lifting the heel', 'Moving the whole foot'],
    related: ['ankle-band-exercise', 'single-leg-balance'],
    variants: [
      v('', 'Towel Toe Scrunch', 'other', 'Sit on a chair with one bare foot resting on a towel laid flat on the floor.', {
        aliases: ['Toe curls', 'Towel scrunch'],
      }),
    ],
  }),

  // -------------------------------------------------------------- wrist/forearm
  family({
    family: 'forearm-rotation',
    primary: ['forearms'],
    secondary: [],
    pattern: 'wrist',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    aliases: ['Pronation and supination'],
    steps: [
      'Hold the handle upright with your forearm still and your elbow bent to 90 degrees.',
      'Rotate your palm slowly to face down, then rotate it back up to face the ceiling.',
      'Repeat for the planned reps, then switch sides.',
    ],
    cues: ['Keep your elbow still', 'Move slowly', 'Choke up on the handle to make it easier'],
    mistakes: ['Moving the shoulder to help', 'Letting the weight flop over'],
    related: ['wrist-deviation', 'wrist-curl'],
    variants: [
      v('dumbbell', 'Dumbbell Forearm Rotation', 'dumbbell', 'Sit with your forearm resting on your thigh or a bench, holding one end of a light dumbbell or hammer.', {
        aliases: ['Dumbbell pronation supination'],
      }),
    ],
  }),

  family({
    family: 'wrist-deviation',
    primary: ['forearms'],
    secondary: [],
    pattern: 'wrist',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    steps: [
      'Keep your forearm still on the support.',
      'Tilt your wrist slowly through the direction described, lifting the weighted end.',
      'Lower slowly and repeat, then switch sides.',
    ],
    cues: GENTLE_CUES,
    mistakes: ['Lifting the forearm off the support', 'Using a weight that is too heavy'],
    related: ['forearm-rotation', 'wrist-curl'],
    variants: [
      v('radial', 'Dumbbell Radial Deviation', 'dumbbell', 'Stand or sit with your arm by your side or forearm on a bench, holding one end of a light dumbbell with the weight in front, thumb up.', {
        aliases: ['Radial deviation'],
      }),
      v('ulnar', 'Dumbbell Ulnar Deviation', 'dumbbell', 'Stand with your arm by your side holding one end of a light dumbbell with the weight behind your hand.', {
        aliases: ['Ulnar deviation'],
      }),
    ],
  }),

  family({
    family: 'eccentric-wrist',
    primary: ['forearms'],
    secondary: [],
    pattern: 'wrist',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    steps: [
      'Use your other hand to help lift the weight to the top position.',
      'Let go with the helping hand and lower the weight slowly over three to five seconds.',
      'Repeat for the planned reps, then switch sides.',
    ],
    cues: ['Lower slowly', 'Keep your forearm on the support', 'Use a light weight'],
    mistakes: ['Lifting the weight with the working wrist', 'Lowering too quickly'],
    related: ['reverse-wrist-curl', 'wrist-curl', 'forearm-rotation'],
    variants: [
      v('extension', 'Eccentric Wrist Extension', 'dumbbell', 'Sit with your forearm resting on your thigh or a bench, palm facing down and wrist past the edge, holding a light dumbbell.', {
        aliases: ['Eccentric wrist extensor'],
      }),
      v('flexion', 'Eccentric Wrist Flexion', 'dumbbell', 'Sit with your forearm resting on your thigh or a bench, palm facing up and wrist past the edge, holding a light dumbbell.', {
        aliases: ['Eccentric wrist flexor'],
      }),
    ],
  }),

  family({
    family: 'finger-extension',
    primary: ['forearms'],
    secondary: [],
    pattern: 'other',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    ...LIGHT,
    steps: [
      'Bring your fingertips and thumb together inside the band.',
      'Spread your fingers apart against the band as far as you can.',
      'Return slowly and repeat, then switch hands.',
    ],
    cues: ['Spread all fingers evenly', 'Move slowly', 'Use a light band'],
    mistakes: ['Letting the band snap the fingers back', 'Bending the wrist'],
    related: ['grip-squeeze', 'hand-gripper', 'wrist-stretch'],
    variants: [
      v('', 'Band Finger Extension', 'band', 'Loop a small rubber band or finger band around the tips of your fingers and thumb.', {
        aliases: ['Finger extensor band', 'Rubber band finger spread'],
      }),
    ],
  }),

  family({
    family: 'grip-squeeze',
    primary: ['forearms'],
    secondary: [],
    pattern: 'other',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    unilateral: true,
    metric: 'reps_only',
    ...LIGHT,
    steps: [
      'Squeeze the ball or putty gently with your whole hand.',
      'Hold the squeeze for a second or two.',
      'Release slowly and repeat, then switch hands.',
    ],
    cues: ['Squeeze evenly with all fingers', 'Keep your wrist straight', 'Start soft and build up'],
    mistakes: ['Squeezing as hard as possible every rep', 'Bending the wrist'],
    related: ['finger-extension', 'hand-gripper', 'grip-hold'],
    variants: [
      v('', 'Grip Ball Squeeze', 'other', 'Hold a soft stress ball or therapy putty in one hand.', {
        aliases: ['Stress ball squeeze', 'Putty squeeze'],
      }),
    ],
  }),

  // ---------------------------------------------------------------------- neck
  family({
    family: 'chin-tuck',
    primary: ['neck'],
    secondary: ['upper_back'],
    pattern: 'neck',
    mechanic: 'isolation',
    category: 'rehab',
    level: 'beginner',
    ...CONTROL,
    aliases: ['Chin retraction'],
    steps: [
      'Look straight ahead with your shoulders relaxed.',
      'Glide your chin straight back as if making a double chin, without tilting your head.',
      'Hold for a few seconds, then relax and repeat.',
    ],
    cues: ['Keep your eyes level', 'Move straight back, not down', 'Keep the effort gentle'],
    mistakes: ['Tilting the head down', 'Clenching the jaw'],
    related: ['neck-isometric', 'neck-stretch'],
    variants: [
      v('', 'Chin Tuck', 'bodyweight', 'Sit or stand tall with your back against a wall or upright chair.', {
        aliases: ['Seated chin tuck'],
      }),
      v('supine', 'Supine Chin Tuck', 'bodyweight', 'Lie on your back with your knees bent and your head on the floor or a thin pillow.', {
        aliases: ['Lying chin tuck', 'Deep neck flexor nod'],
        steps: [
          'Nod your chin gently toward your throat, pressing the back of your head lightly into the floor.',
          'Hold for a few seconds without lifting your head.',
          'Relax and repeat.',
        ],
      }),
    ],
  }),
];
