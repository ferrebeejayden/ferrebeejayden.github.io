import { family, HOLD, ISOLATION, v, type FamilySpec } from './builder';

const CORE_REST = 45;

export const CORE: FamilySpec[] = [
  family({
    family: 'crunch',
    primary: ['abs'],
    secondary: ['obliques'],
    pattern: 'core_flexion',
    mechanic: 'isolation',
    level: 'beginner',
    repRange: [12, 20],
    restSec: CORE_REST,
    aliases: ['Ab crunch'],
    steps: [
      'Brace lightly and tuck your chin a little, as if holding an orange under it.',
      'Curl your ribs toward your pelvis to lift your shoulder blades, rounding your upper back.',
      'Lower slowly back to the start without fully relaxing.',
    ],
    cues: ['Think ribs to hips', 'Exhale as you curl up', 'Keep your lower back in contact with the surface'],
    mistakes: ['Pulling on the neck with the hands', 'Using momentum to swing up', 'Lifting with the hip flexors instead of curling the spine'],
    related: ['sit-up', 'leg-raise', 'ab-wheel'],
    variants: [
      v('', 'Crunch', 'bodyweight', 'Lie on your back with your knees bent, feet flat and fingertips lightly behind your ears or arms crossed on your chest.', {
        aliases: ['Floor crunch', 'Abdominal crunch'],
      }),
      v('weighted', 'Crunch (Weighted)', 'other', 'Lie on your back with your knees bent and hold a plate or dumbbell on your chest.', {
        metric: 'weight_reps',
        repRange: [10, 15],
        aliases: ['Plate crunch'],
      }),
      v('decline', 'Decline Crunch', 'bodyweight', 'Lie on a decline bench with your feet hooked under the pads.', {
        level: 'intermediate',
        aliases: ['Decline bench crunch'],
      }),
      v('cable', 'Kneeling Crunch (Cable)', 'cable', 'Attach a rope to a high pulley, kneel facing the stack and hold the rope ends beside your head.', {
        ...ISOLATION,
        restSec: 60,
        aliases: ['Cable crunch', 'Rope crunch'],
        steps: [
          'Keep your hips still and high, holding the rope by your head.',
          'Crunch down by curling your ribs toward your pelvis until your elbows approach your thighs.',
          'Return slowly until your spine is long again.',
        ],
        cues: ['Do not sit back onto your heels'],
      }),
      v('selectorized', 'Crunch (Machine)', 'machine_selectorized', 'Adjust the seat of the ab crunch machine so the pads or handles sit at chest or shoulder height and set the pin.', {
        ...ISOLATION,
        restSec: 60,
        aliases: ['Ab crunch machine', 'Machine crunch'],
      }),
      v('stability-ball', 'Crunch (Stability Ball)', 'other', 'Sit on a stability ball and walk your feet forward until your lower back is supported by the ball.', {
        metric: 'reps_only',
        aliases: ['Swiss ball crunch', 'Exercise ball crunch'],
      }),
      v('band', 'Crunch (Band)', 'band', 'Anchor a resistance band high behind you, kneel facing away from it and hold the ends beside your head.'),
      v('cross-body', 'Cross-Body Crunch', 'bodyweight', 'Lie on your back with your knees bent and your fingertips behind your ears.', {
        aliases: ['Cross crunch', 'Elbow-to-knee crunch'],
        primary: ['abs', 'obliques'],
        secondary: [],
        unilateral: true,
        steps: ['Curl your upper body up and rotate so one elbow travels toward the opposite knee.', 'Lower slowly back to the start.', 'Alternate sides each rep or finish one side first.'],
      }),
      v('bicycle', 'Bicycle Crunch', 'bodyweight', 'Lie on your back with your hands lightly behind your head and your knees lifted over your hips.', {
        primary: ['abs', 'obliques'],
        secondary: ['hip_flexors'],
        aliases: ['Bicycle'],
        steps: ['Lift your shoulder blades off the floor and keep them up.', 'Extend one leg as you rotate your opposite elbow toward the bent knee.', 'Switch sides in a slow, controlled pedaling motion.'],
      }),
    ],
  }),

  family({
    family: 'sit-up',
    primary: ['abs'],
    secondary: ['hip_flexors', 'obliques'],
    pattern: 'core_flexion',
    mechanic: 'compound',
    level: 'beginner',
    repRange: [10, 20],
    restSec: CORE_REST,
    aliases: ['Situp'],
    steps: ['Brace and tuck your chin slightly.', 'Curl up one vertebra at a time until your torso is upright.', 'Lower back down slowly with the same rolling motion.'],
    cues: ['Lead with your chest, not your head', 'Exhale on the way up', 'Lower slowly'],
    mistakes: ['Yanking on the neck', 'Throwing the arms forward for momentum', 'Dropping back to the floor'],
    related: ['crunch', 'leg-raise'],
    variants: [
      v('', 'Sit-Up', 'bodyweight', 'Lie on your back with your knees bent, feet flat and anchored if needed, arms crossed on your chest.'),
      v('decline', 'Decline Sit-Up', 'bodyweight', 'Lie on a decline bench with your feet hooked under the pads and arms crossed on your chest.', {
        level: 'intermediate',
      }),
      v('weighted', 'Sit-Up (Weighted)', 'other', 'Lie on your back with your knees bent, feet anchored, and hold a plate against your chest.', {
        level: 'intermediate',
        metric: 'weight_reps',
        repRange: [8, 15],
      }),
      v('v-up', 'V-Up', 'bodyweight', 'Lie flat on your back with your legs straight and arms extended overhead.', {
        level: 'intermediate',
        aliases: ['Jackknife sit-up', 'Jackknife'],
        steps: ['Brace and lift your arms and legs at the same time.', 'Reach your hands toward your feet so your body forms a V.', 'Lower slowly to the start without letting your lower back arch.'],
      }),
      v('butterfly', 'Butterfly Sit-Up', 'bodyweight', 'Sit on a mat with the soles of your feet together and knees out, and lie back with your arms overhead.', {
        aliases: ['Butterfly situp'],
      }),
    ],
  }),

  family({
    family: 'leg-raise',
    primary: ['abs'],
    secondary: ['hip_flexors', 'obliques'],
    pattern: 'core_flexion',
    mechanic: 'compound',
    level: 'intermediate',
    repRange: [8, 15],
    restSec: 60,
    steps: [
      'Brace your midsection and set your shoulders.',
      'Raise your legs by curling your pelvis up toward your ribs, not just swinging from the hips.',
      'Lower your legs slowly without letting your lower back arch.',
    ],
    cues: ['Tilt your pelvis back at the top', 'Exhale as you lift', 'Control the lowering'],
    mistakes: ['Swinging the legs with momentum', 'Arching the lower back as the legs lower', 'Only lifting from the hip flexors'],
    related: ['crunch', 'hollow-body', 'ab-wheel'],
    variants: [
      v('lying', 'Lying Leg Raise', 'bodyweight', 'Lie on your back with your legs straight and hands under your hips or holding a bench behind your head.', {
        level: 'beginner',
        aliases: ['Floor leg raise'],
      }),
      v('reverse-crunch', 'Reverse Crunch', 'bodyweight', 'Lie on your back with your knees bent over your hips and arms by your sides.', {
        aliases: ['Lying knee tuck', 'Floor reverse crunch'],
        level: 'beginner',
        steps: ['Press your arms into the floor and brace.', 'Curl your hips off the floor, bringing your knees toward your chest.', 'Lower your hips slowly back down.'],
      }),
      v('hanging-knee', 'Hanging Knee Raise', 'bodyweight', 'Hang from a pull-up bar with an overhand grip and your shoulders gently engaged.', {
        aliases: ['Hanging knee tuck'],
      }),
      v('hanging', 'Hanging Leg Raise', 'bodyweight', 'Hang from a pull-up bar with an overhand grip and your legs straight.', {
        level: 'advanced',
        aliases: ['HLR'],
      }),
      v('toes-to-bar', 'Toes-to-Bar', 'bodyweight', 'Hang from a pull-up bar with an overhand grip slightly wider than shoulder width.', {
        level: 'advanced',
        secondary: ['hip_flexors', 'lats', 'forearms'],
        aliases: ['T2B', 'Toes to bar'],
        steps: ['Engage your lats by pressing the bar slightly toward your hips.', 'Raise your legs until your toes touch the bar.', 'Lower your legs under control to a still hang.'],
      }),
      v('captains-chair-knee', "Captain's Chair Knee Raise", 'other', "Stand in the captain's chair with your forearms on the pads, back against the rest and legs hanging.", {
        level: 'beginner',
        metric: 'reps_only',
        aliases: ['Vertical knee raise', 'Roman chair knee raise'],
      }),
      v('captains-chair-leg', "Captain's Chair Leg Raise", 'other', "Stand in the captain's chair with your forearms on the pads, back against the rest and legs straight.", {
        metric: 'reps_only',
        aliases: ['Vertical leg raise'],
      }),
      v('hanging-oblique', 'Hanging Oblique Knee Raise', 'bodyweight', 'Hang from a pull-up bar with an overhand grip.', {
        aliases: ['Hanging oblique raise', 'Twisting hanging knee raise'],
        primary: ['obliques', 'abs'],
        secondary: ['hip_flexors'],
        steps: ['Brace and keep your upper body still.', 'Raise your knees up and toward one side by curling your pelvis.', 'Lower slowly and alternate sides.'],
      }),
      v('weighted-hanging-knee', 'Hanging Knee Raise (Weighted)', 'bodyweight', 'Hang from a pull-up bar and hold a light dumbbell between your feet or wear ankle weights.', {
        level: 'advanced',
        metric: 'weight_reps',
        loadType: 'bodyweight_added',
      }),
    ],
  }),

  family({
    family: 'windshield-wiper',
    primary: ['obliques'],
    secondary: ['abs', 'hip_flexors'],
    pattern: 'core_rotation',
    mechanic: 'compound',
    level: 'advanced',
    repRange: [6, 12],
    restSec: 60,
    steps: [
      'Raise your legs so they point up, keeping them together.',
      'Lower your legs to one side under control, as far as you can without your shoulders lifting or twisting.',
      'Bring them back through the center and over to the other side.',
    ],
    cues: ['Move slowly', 'Keep your legs together', 'Keep your upper body still'],
    mistakes: ['Letting the legs drop quickly', 'Using a range you cannot control'],
    related: ['russian-twist', 'leg-raise', 'woodchopper'],
    variants: [
      v('lying', 'Lying Windshield Wiper', 'bodyweight', 'Lie on your back with your arms out to the sides, palms down, and your legs raised with knees bent or straight.', {
        aliases: ['Floor windshield wiper', 'Lying windshield wipers'],
        level: 'intermediate',
      }),
      v('hanging', 'Hanging Windshield Wiper', 'bodyweight', 'Hang from a pull-up bar and raise your legs until your toes are near the bar.', {
        aliases: ['Hanging windshield wipers'],
      }),
    ],
  }),

  family({
    family: 'ab-wheel',
    primary: ['abs'],
    secondary: ['lats', 'obliques', 'hip_flexors'],
    pattern: 'core_anti_extension',
    mechanic: 'compound',
    level: 'intermediate',
    metric: 'reps_only',
    repRange: [6, 12],
    restSec: 60,
    aliases: ['Rollout'],
    steps: [
      'Brace hard and tuck your pelvis slightly so your lower back is not arched.',
      'Roll forward slowly as far as you can while keeping that position.',
      'Pull back to the start by driving your hands toward your knees.',
    ],
    cues: ['Keep your ribs down', 'Only go as far as you can control', 'Breathe out on the way back'],
    mistakes: ['Letting the lower back sag', 'Pushing the hips back first on the return'],
    related: ['plank', 'leg-raise', 'hollow-body'],
    variants: [
      v('kneeling', 'Ab Wheel Rollout', 'other', 'Kneel on a pad holding an ab wheel on the floor under your shoulders.', {
        aliases: ['Ab wheel', 'Ab roller', 'Kneeling rollout'],
      }),
      v('standing', 'Standing Ab Wheel Rollout', 'other', 'Stand with your feet hip-width apart, hinge down and place the ab wheel on the floor in front of your feet.', {
        aliases: ['Standing rollout', 'Standing ab roller'],
        level: 'advanced',
      }),
      v('barbell', 'Rollout (Barbell)', 'barbell', 'Load a barbell with round plates and kneel behind it holding the bar with an overhand grip.', {
        aliases: ['Barbell ab rollout'],
      }),
      v('stability-ball', 'Rollout (Stability Ball)', 'other', 'Kneel in front of a stability ball and rest your forearms on it.', {
        level: 'beginner',
        aliases: ['Swiss ball rollout'],
      }),
      v('suspension', 'Fallout (Suspension)', 'suspension', 'Hold the handles of a suspension trainer with straight arms and lean forward from your feet or knees.', {
        aliases: ['TRX fallout', 'Ring fallout'],
      }),
    ],
  }),

  family({
    family: 'plank',
    primary: ['abs'],
    secondary: ['obliques', 'front_delts', 'glutes'],
    pattern: 'core_anti_extension',
    mechanic: 'compound',
    level: 'beginner',
    metric: 'duration',
    ...HOLD,
    restSec: CORE_REST,
    aliases: ['Front plank'],
    steps: [
      'Squeeze your glutes and brace your midsection so your body forms a straight line from head to heels.',
      'Push the floor away slightly so your upper back does not sag.',
      'Breathe steadily and hold for the planned time.',
    ],
    cues: ['Tuck your pelvis slightly', 'Keep your neck in line with your spine', 'Breathe behind the brace'],
    mistakes: ['Letting the hips sag toward the floor', 'Piking the hips up', 'Holding the breath'],
    related: ['side-plank', 'ab-wheel', 'dead-bug', 'hollow-body'],
    variants: [
      v('', 'Plank', 'bodyweight', 'Set your forearms on the floor under your shoulders and step your feet back.', {
        aliases: ['Forearm plank', 'Elbow plank'],
      }),
      v('high', 'High Plank', 'bodyweight', 'Set your hands on the floor under your shoulders and step your feet back into the top of a push-up.', {
        aliases: ['Straight-arm plank', 'Push-up hold'],
      }),
      v('rkc', 'RKC Plank', 'bodyweight', 'Set your forearms on the floor with your elbows slightly in front of your shoulders and step your feet back.', {
        level: 'intermediate',
        aliases: ['Hardstyle plank'],
        cues: ['Pull your elbows toward your toes and squeeze everything hard'],
      }),
      v('weighted', 'Plank (Weighted)', 'other', 'Set up in a forearm plank and have a partner place a plate on your upper back.', {
        level: 'intermediate',
        metric: 'weight_duration',
      }),
      v('shoulder-tap', 'Plank Shoulder Tap', 'bodyweight', 'Set up in a high plank with your feet a little wider than hip width.', {
        aliases: ['Shoulder tap plank', 'Shoulder taps'],
        metric: 'reps_only',
        pattern: 'core_anti_rotation',
        repRange: [10, 20],
        steps: ['Brace so your hips stay level.', 'Lift one hand and tap the opposite shoulder.', 'Place it back down and alternate sides without rocking.'],
      }),
      v('up-down', 'Plank Up-Down', 'bodyweight', 'Set up in a forearm plank with your feet hip-width apart.', {
        level: 'intermediate',
        metric: 'reps_only',
        repRange: [8, 16],
        secondary: ['triceps', 'front_delts', 'obliques'],
        aliases: ['Commando plank', 'Walking plank'],
        steps: ['Press up onto one hand, then the other, into a high plank.', 'Lower back down onto one forearm, then the other.', 'Alternate the leading arm each rep while keeping your hips level.'],
      }),
      v('body-saw', 'Body Saw', 'other', 'Set up in a forearm plank with your feet on sliders or a towel on a smooth floor.', {
        aliases: ['Plank body saw', 'Forearm plank saw'],
        level: 'advanced',
        metric: 'reps_only',
        repRange: [8, 12],
        steps: ['Brace hard in a straight line.', 'Push your body back a few inches by moving at the shoulders.', 'Pull back to the start without letting your hips sag.'],
      }),
      v('stir-the-pot', 'Stir-the-Pot', 'other', 'Set up in a forearm plank with your forearms on a stability ball.', {
        aliases: ['Stability ball stir the pot', 'Plank stir the pot'],
        level: 'advanced',
        metric: 'reps_only',
        repRange: [6, 10],
        steps: ['Brace so your body stays in a straight line.', 'Make small circles with your forearms to move the ball.', 'Complete the planned circles in one direction, then reverse.'],
      }),
    ],
  }),

  family({
    family: 'side-plank',
    primary: ['obliques'],
    secondary: ['abs', 'abductors', 'side_delts'],
    pattern: 'core_lateral',
    mechanic: 'compound',
    level: 'beginner',
    metric: 'duration',
    unilateral: true,
    ...HOLD,
    restSec: CORE_REST,
    steps: ['Lift your hips so your body forms a straight line from head to feet.', 'Push the floor away with your supporting arm and keep your hips stacked.', 'Hold for the planned time, then switch sides.'],
    cues: ['Keep your hips high', 'Stack your shoulder over your elbow', 'Breathe steadily'],
    mistakes: ['Letting the hips sag', 'Rolling forward or back', 'Shrugging into the supporting shoulder'],
    related: ['plank', 'copenhagen-plank', 'suitcase-carry'],
    variants: [
      v('', 'Side Plank', 'bodyweight', 'Lie on your side with your elbow under your shoulder and legs straight and stacked.', {
        aliases: ['Forearm side plank'],
      }),
      v('kneeling', 'Kneeling Side Plank', 'bodyweight', 'Lie on your side with your elbow under your shoulder and knees bent behind you.', {
        aliases: ['Modified side plank'],
      }),
      v('hip-dip', 'Side Plank Hip Dip', 'bodyweight', 'Set up in a side plank on your forearm with your legs stacked.', {
        aliases: ['Side plank dip', 'Hip dip'],
        metric: 'reps_only',
        repRange: [10, 15],
        steps: ['Lower your hip a few inches toward the floor.', 'Lift it back up past the start by squeezing your obliques.', 'Finish the reps, then switch sides.'],
      }),
      v('reach-through', 'Side Plank Reach-Through', 'bodyweight', 'Set up in a side plank on your forearm with your top arm reaching to the ceiling.', {
        aliases: ['Side plank thread the needle', 'Side plank rotation'],
        level: 'intermediate',
        metric: 'reps_only',
        pattern: 'core_rotation',
        repRange: [8, 12],
        steps: ['Keep your hips high and stacked.', 'Reach your top arm under your body, rotating your torso toward the floor.', 'Rotate back open and reach to the ceiling again.'],
      }),
      v('star', 'Star Side Plank', 'bodyweight', 'Set up in a straight-arm side plank with your hand under your shoulder.', {
        aliases: ['Star plank', 'Side star plank'],
        level: 'advanced',
        secondary: ['abs', 'abductors', 'side_delts', 'glutes'],
        steps: ['Lift your top arm and top leg so your body forms a star.', 'Keep your hips high and your body in one plane.', 'Hold, then switch sides.'],
      }),
    ],
  }),

  family({
    family: 'hollow-body',
    primary: ['abs'],
    secondary: ['hip_flexors', 'obliques'],
    pattern: 'core_anti_extension',
    mechanic: 'compound',
    category: 'calisthenics',
    metric: 'duration',
    ...HOLD,
    restSec: CORE_REST,
    steps: ['Press your lower back into the floor and lift your shoulders and legs off it.', 'Reach your arms and legs long while keeping your lower back down.', 'Hold for the planned time with steady breathing.'],
    cues: ['Lower back stays glued to the floor', 'Point your toes', 'Bend the knees or bring the arms in to make it easier'],
    mistakes: ['Letting the lower back arch off the floor', 'Holding the breath'],
    related: ['plank', 'dead-bug', 'l-sit'],
    variants: [
      v('hold', 'Hollow Body Hold', 'bodyweight', 'Lie on your back with your arms overhead and legs straight.', {
        aliases: ['Hollow hold', 'Hollow body'],
      }),
      v('tuck', 'Tuck Hollow Hold', 'bodyweight', 'Lie on your back with your knees bent toward your chest and arms reaching forward.', {
        aliases: ['Tucked hollow hold', 'Bent-knee hollow hold'],
        level: 'beginner',
      }),
      v('rock', 'Hollow Body Rock', 'bodyweight', 'Lie on your back and lift into a hollow body hold.', {
        level: 'advanced',
        metric: 'reps_only',
        repRange: [10, 20],
        aliases: ['Hollow rock'],
        steps: ['Keep the hollow shape fixed.', 'Rock back and forth from your upper back to your hips.', 'Keep the rocks small and controlled.'],
      }),
    ],
  }),

  family({
    family: 'pallof-press',
    primary: ['obliques', 'abs'],
    secondary: ['glutes'],
    pattern: 'core_anti_rotation',
    mechanic: 'compound',
    level: 'beginner',
    unilateral: true,
    repRange: [8, 12],
    restSec: CORE_REST,
    aliases: ['Anti-rotation press'],
    steps: [
      'Hold the handle at your chest with both hands and brace so your torso faces straight ahead.',
      'Press your hands straight out in front of your chest without letting the cable or band turn you.',
      'Bring your hands back to your chest under control and repeat, then switch sides.',
    ],
    cues: ['Squeeze your glutes', 'Keep your shoulders square', 'Move slowly'],
    mistakes: ['Letting the torso rotate toward the anchor', 'Standing too close so there is no tension'],
    related: ['woodchopper', 'side-plank', 'bird-dog'],
    variants: [
      v('cable', 'Pallof Press (Cable)', 'cable', 'Set a pulley at chest height, stand side-on to it and step away until the cable is taut.', {
        aliases: ['Pallof press'],
      }),
      v('band', 'Pallof Press (Band)', 'band', 'Anchor a resistance band at chest height, stand side-on to it and step away until there is tension.'),
      v('half-kneeling', 'Half-Kneeling Pallof Press (Cable)', 'cable', 'Set a pulley at chest height and kneel side-on to it on the knee closest to the stack.', {
        secondary: ['glutes', 'hip_flexors'],
      }),
      v('hold', 'Pallof Hold (Cable)', 'cable', 'Set a pulley at chest height, stand side-on to it and press the handle straight out in front of your chest.', {
        metric: 'weight_duration',
        ...HOLD,
        restSec: CORE_REST,
        aliases: ['Pallof iso hold'],
        steps: ['Brace and keep your arms straight in front of your chest.', 'Resist the pull without letting your torso rotate.', 'Hold for the planned time, then switch sides.'],
      }),
    ],
  }),

  family({
    family: 'woodchopper',
    primary: ['obliques'],
    secondary: ['abs', 'front_delts', 'glutes'],
    pattern: 'core_rotation',
    mechanic: 'compound',
    level: 'beginner',
    unilateral: true,
    repRange: [10, 15],
    restSec: CORE_REST,
    aliases: ['Wood chop', 'Chop'],
    steps: [
      'Hold the handle with both hands and straight arms, feet a little wider than hip width.',
      'Rotate through your torso and hips to move the handle diagonally across your body.',
      'Return slowly along the same path, then switch sides after the set.',
    ],
    cues: ['Pivot your back foot as you turn', 'Keep your arms long', 'Rotate from your midsection, not just your arms'],
    mistakes: ['Pulling with the arms only', 'Twisting the lower back without turning the hips'],
    related: ['pallof-press', 'russian-twist', 'landmine-rotation'],
    variants: [
      v('cable', 'Woodchopper (Cable)', 'cable', 'Set a pulley at the highest position and stand side-on to it holding the handle above your shoulder.', {
        aliases: ['High-to-low cable chop', 'Cable wood chop'],
      }),
      v('cable-low-to-high', 'Low-to-High Woodchopper (Cable)', 'cable', 'Set a pulley at the lowest position and stand side-on to it holding the handle near your hip.', {
        aliases: ['Cable lift', 'Low-to-high chop'],
      }),
      v('cable-horizontal', 'Horizontal Woodchopper (Cable)', 'cable', 'Set a pulley at chest height and stand side-on to it with your arms straight out holding the handle.', {
        aliases: ['Cable torso rotation', 'Cable twist'],
      }),
      v('band', 'Woodchopper (Band)', 'band', 'Anchor a resistance band high beside you and hold the end with both hands above your shoulder.'),
      v('medicine-ball', 'Woodchopper (Medicine Ball)', 'medicine_ball', 'Stand tall holding a medicine ball above one shoulder with both hands.', {
        unilateral: false,
        steps: ['Brace and keep your arms long.', 'Chop the ball down diagonally to the outside of the opposite knee, rotating your hips.', 'Return along the same path and alternate sides or finish one side first.'],
      }),
    ],
  }),

  family({
    family: 'russian-twist',
    primary: ['obliques'],
    secondary: ['abs', 'hip_flexors'],
    pattern: 'core_rotation',
    mechanic: 'isolation',
    level: 'beginner',
    repRange: [10, 20],
    restSec: CORE_REST,
    steps: [
      'Lean back with a long spine until you feel your abs working, feet on the floor or lifted.',
      'Rotate your shoulders to bring your hands to one side of your hips.',
      'Rotate through the center to the other side and keep alternating.',
    ],
    cues: ['Turn your shoulders, not just your arms', 'Keep your chest lifted', 'Move with control'],
    mistakes: ['Rounding the back', 'Swinging the weight side to side quickly'],
    related: ['woodchopper', 'windshield-wiper', 'landmine-rotation'],
    variants: [
      v('', 'Russian Twist', 'bodyweight', 'Sit on a mat with your knees bent and hands clasped in front of your chest.', {
        aliases: ['Bodyweight Russian twist', 'Russian twists'],
      }),
      v('dumbbell', 'Russian Twist (Dumbbell)', 'dumbbell', 'Sit on a mat with your knees bent, holding one dumbbell by the ends in front of your chest.'),
      v('medicine-ball', 'Russian Twist (Medicine Ball)', 'medicine_ball', 'Sit on a mat with your knees bent, holding a medicine ball in front of your chest.'),
    ],
  }),

  family({
    family: 'landmine-rotation',
    primary: ['obliques'],
    secondary: ['abs', 'front_delts', 'glutes'],
    pattern: 'core_rotation',
    mechanic: 'compound',
    repRange: [8, 12],
    restSec: 60,
    steps: ['Hold the bar above your head with straight arms and brace.', 'Rotate your hips and torso to lower the end of the bar in an arc toward one hip.', 'Bring it back over your head and down to the other side.'],
    cues: ['Pivot your feet as you rotate', 'Keep your arms long', 'Use a light load'],
    mistakes: ['Bending the arms', 'Twisting from the lower back only'],
    related: ['woodchopper', 'russian-twist'],
    variants: [
      v('', 'Landmine Rotation', 'landmine', "Load the free end of a landmine bar lightly and stand facing it, holding the end with both hands at arm's length.", {
        aliases: ['Landmine 180', 'Landmine rainbow'],
      }),
    ],
  }),

  family({
    family: 'side-bend',
    primary: ['obliques'],
    secondary: ['abs', 'lower_back'],
    pattern: 'core_lateral',
    mechanic: 'isolation',
    level: 'beginner',
    unilateral: true,
    repRange: [10, 15],
    restSec: CORE_REST,
    steps: [
      'Stand tall with the weight in one hand and your other hand at your side or behind your head.',
      'Bend sideways toward the weight, keeping your hips still.',
      'Pull yourself back upright using the opposite side of your waist, then switch sides after the set.',
    ],
    cues: ['Bend straight to the side, not forward', 'Move slowly', 'Keep your hips level'],
    mistakes: ['Twisting or leaning forward', 'Using momentum'],
    related: ['suitcase-carry', 'side-plank'],
    variants: [
      v('dumbbell', 'Side Bend (Dumbbell)', 'dumbbell', 'Stand with your feet hip-width apart, holding a dumbbell in one hand.', {
        aliases: ['DB side bend'],
      }),
      v('cable', 'Side Bend (Cable)', 'cable', 'Set a pulley low, stand side-on to it and hold the handle in your near hand.'),
      v('45-degree', '45-Degree Side Bend', 'bodyweight', 'Lie on your side on a 45-degree back extension bench with your hip on the pad and feet locked in.', {
        level: 'intermediate',
        aliases: ['Roman chair side bend'],
      }),
    ],
  }),

  family({
    family: 'flutter-kick',
    primary: ['abs'],
    secondary: ['hip_flexors'],
    pattern: 'core_anti_extension',
    mechanic: 'compound',
    level: 'beginner',
    metric: 'duration',
    ...HOLD,
    restSec: CORE_REST,
    steps: ['Press your lower back into the floor and lift your legs a few inches off it.', 'Move your legs in small, quick alternating motions.', 'Keep going for the planned time with your lower back down.'],
    cues: ['Keep your lower back flat', 'Small, controlled movements', 'Breathe steadily'],
    mistakes: ['Letting the lower back arch', 'Kicking too high and losing tension'],
    related: ['hollow-body', 'leg-raise', 'dead-bug'],
    variants: [
      v('', 'Flutter Kicks', 'bodyweight', 'Lie on your back with your legs straight and your hands under your hips or by your sides.', {
        aliases: ['Flutter kick'],
      }),
      v('scissor', 'Scissor Kicks', 'bodyweight', 'Lie on your back with your legs straight and your hands under your hips or by your sides.', {
        aliases: ['Scissors'],
        steps: [
          'Press your lower back into the floor and lift your legs a few inches off it.',
          'Cross your legs over and under each other in a scissor motion.',
          'Keep going for the planned time with your lower back down.',
        ],
      }),
    ],
  }),

  family({
    family: 'heel-touch',
    primary: ['obliques'],
    secondary: ['abs'],
    pattern: 'core_lateral',
    mechanic: 'isolation',
    level: 'beginner',
    repRange: [16, 30],
    restSec: CORE_REST,
    steps: ['Lift your shoulder blades slightly off the floor.', 'Reach one hand down toward the same-side heel by bending sideways.', 'Alternate sides in a smooth rhythm.'],
    cues: ['Keep your shoulders up the whole set', 'Move from your waist', 'Exhale as you reach'],
    mistakes: ['Pulling the neck forward', 'Rushing through tiny movements'],
    related: ['crunch', 'side-bend'],
    variants: [
      v('', 'Heel Touches', 'bodyweight', 'Lie on your back with your knees bent, feet flat and a little wider than hip width.', {
        aliases: ['Alternating heel touch', 'Heel taps'],
      }),
    ],
  }),

  family({
    family: 'dragon-flag',
    primary: ['abs'],
    secondary: ['obliques', 'hip_flexors', 'lats'],
    pattern: 'core_anti_extension',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'advanced',
    repRange: [3, 8],
    restSec: 90,
    steps: [
      'Roll up onto your upper back so your body points toward the ceiling.',
      'Lower your straight body slowly toward the bench, keeping only your upper back in contact.',
      'Stop before your hips sag, then raise your body back up.',
    ],
    cues: ['Keep your body straight from shoulders to toes', 'Lower as slowly as you can', 'Grip the bench firmly'],
    mistakes: ['Bending at the hips', 'Letting the lower back arch'],
    related: ['hollow-body', 'leg-raise', 'ab-wheel'],
    variants: [
      v('', 'Dragon Flag', 'bodyweight', 'Lie on a flat bench and grip it firmly behind your head.', {
        aliases: ['Dragon flags', 'Lying dragon flag'],
      }),
      v('eccentric', 'Eccentric Dragon Flag', 'bodyweight', 'Lie on a flat bench, grip it behind your head and swing up so your body points to the ceiling.', {
        aliases: ['Dragon flag negative'],
        steps: ['Lock your body straight from shoulders to toes.', 'Lower your body as slowly as possible toward the bench.', 'Bend your knees to return to the top and repeat.'],
      }),
      v('tuck', 'Tuck Dragon Flag', 'bodyweight', 'Lie on a flat bench, grip it behind your head and pull your knees toward your chest.', {
        aliases: ['Bent-knee dragon flag', 'Tucked dragon flag'],
        level: 'intermediate',
      }),
    ],
  }),

  family({
    family: 'superman',
    primary: ['lower_back'],
    secondary: ['glutes', 'upper_back', 'hamstrings'],
    pattern: 'hip_extension',
    mechanic: 'compound',
    level: 'beginner',
    repRange: [10, 15],
    restSec: CORE_REST,
    steps: ['Squeeze your glutes and gently lift your arms, chest and legs a few inches off the floor.', 'Keep your neck long and look at the floor.', 'Lower slowly back to the mat.'],
    cues: ['Lift only a few inches', 'Keep your neck neutral', 'Reach long through your fingers and toes'],
    mistakes: ['Cranking the head and neck back', 'Arching as high as possible'],
    related: ['back-extension', 'bird-dog'],
    variants: [
      v('', 'Superman', 'bodyweight', 'Lie face down on a mat with your arms extended overhead and legs straight.', {
        aliases: ['Superman raise', 'Prone extension'],
      }),
      v('hold', 'Superman Hold', 'bodyweight', 'Lie face down on a mat with your arms extended overhead and legs straight.', {
        aliases: ['Prone superman hold', 'Superman isometric'],
        metric: 'duration',
        ...HOLD,
        restSec: CORE_REST,
      }),
    ],
  }),

  family({
    family: 'turkish-get-up',
    primary: ['abs', 'obliques', 'front_delts'],
    secondary: ['glutes', 'quads', 'triceps', 'upper_back'],
    pattern: 'other',
    mechanic: 'compound',
    level: 'advanced',
    unilateral: true,
    repRange: [1, 5],
    restSec: 90,
    aliases: ['TGU', 'Get-up'],
    steps: [
      'Press the weight up with one arm, roll onto your opposite forearm, then up onto that hand.',
      'Lift your hips, sweep your straight leg under you to a kneeling position, and stand up.',
      'Reverse each step slowly to return to the floor, keeping your eyes on the weight.',
    ],
    cues: ['Keep the loaded arm vertical', 'Move one step at a time', 'Practise with no weight or a shoe on your fist first'],
    mistakes: ['Letting the loaded arm drift', 'Rushing between positions'],
    related: ['overhead-carry', 'side-plank', 'shoulder-press'],
    variants: [
      v('kettlebell', 'Turkish Get-Up (Kettlebell)', 'kettlebell', 'Lie on your back holding a kettlebell in one hand at your chest, same-side knee bent and foot flat.', {
        aliases: ['KB get-up'],
      }),
      v('dumbbell', 'Turkish Get-Up (Dumbbell)', 'dumbbell', 'Lie on your back holding a dumbbell in one hand at your chest, same-side knee bent and foot flat.'),
    ],
  }),

  family({
    family: 'torso-rotation',
    primary: ['obliques'],
    secondary: ['abs'],
    pattern: 'core_rotation',
    mechanic: 'isolation',
    level: 'beginner',
    unilateral: true,
    ...ISOLATION,
    aliases: ['Rotary torso', 'Torso twist machine'],
    steps: [
      'Brace your midsection and keep your hips and knees still against the pads.',
      'Rotate your torso to the working side in a smooth arc, leading with your ribs rather than your arms.',
      'Return slowly to the start, finish the set, then reset the machine for the other side.',
    ],
    cues: ['Move slowly; this is not a momentum exercise', 'Keep your chest tall', 'Breathe out as you turn'],
    mistakes: ['Using the arms to pull the handles around', 'Letting the weight stack slam between reps'],
    related: ['woodchopper', 'pallof-press', 'russian-twist'],
    variants: [
      v('selectorized', 'Torso Rotation (Machine)', 'machine_selectorized', 'Sit or kneel in the rotary torso machine, set the start angle for the side you are training, lock your legs in and set the pin.', {
        aliases: ['Rotary torso machine', 'Oblique machine'],
      }),
    ],
  }),

  family({
    family: 'windmill',
    primary: ['obliques'],
    secondary: ['glutes', 'hamstrings', 'front_delts', 'abs'],
    pattern: 'core_lateral',
    mechanic: 'compound',
    level: 'advanced',
    unilateral: true,
    repRange: [5, 8],
    restSec: 60,
    steps: [
      'Turn your feet about 45 degrees away from the loaded arm and keep that arm locked out overhead.',
      'Push your hip out toward the loaded side and hinge sideways, sliding your free hand down the inside of your front leg.',
      'Go as low as you can with a straight loaded arm, then drive your hips back under you to stand tall.',
    ],
    cues: ['Keep your eyes on the weight', 'Hinge at the hip rather than bending the spine', 'Keep the loaded arm vertical'],
    mistakes: ['Bending the loaded elbow', 'Rounding forward instead of hinging sideways'],
    related: ['turkish-get-up', 'side-plank', 'suitcase-carry'],
    variants: [
      v('kettlebell', 'Windmill (Kettlebell)', 'kettlebell', 'Press or clean a kettlebell overhead with one arm and stand with your feet a little wider than your hips.', {
        aliases: ['KB windmill', 'Overhead windmill'],
      }),
      v('dumbbell', 'Windmill (Dumbbell)', 'dumbbell', 'Press a dumbbell overhead with one arm and stand with your feet a little wider than your hips.'),
    ],
  }),

  family({
    family: 'jefferson-curl',
    primary: ['hamstrings', 'lower_back'],
    secondary: ['glutes', 'upper_back'],
    pattern: 'hinge',
    mechanic: 'compound',
    level: 'advanced',
    repRange: [6, 10],
    restSec: 90,
    steps: [
      'Tuck your chin and roll down one vertebra at a time, letting the weight hang close to your shins.',
      'Go as low as you can control, keeping your knees straight but not locked.',
      'Roll back up slowly from the lower back first, stacking one vertebra at a time until you stand tall.',
    ],
    cues: ['Start very light; this trains loaded spinal flexion on purpose', 'Move slowly in both directions', 'Stop well short of pain'],
    mistakes: ['Using a load you cannot control at the bottom', 'Bouncing at the bottom', 'Hinging at the hips instead of rolling through the spine'],
    related: ['romanian-deadlift', 'good-morning', 'back-extension'],
    variants: [
      v('', 'Jefferson Curl', 'dumbbell', 'Stand on a box or plyo step holding one light dumbbell or kettlebell with both hands in front of your thighs.', {
        loadType: 'total',
        aliases: ['Jefferson curl (dumbbell)', 'Weighted spinal roll-down'],
      }),
    ],
  }),
];
