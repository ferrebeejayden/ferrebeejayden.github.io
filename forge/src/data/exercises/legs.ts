import { COMPOUND, family, HEAVY, HIGH_REP, HOLD, ISOLATION, MACHINE, v, type FamilySpec } from './builder';

const SQUAT_CUES = ['Brace your midsection before each rep', 'Keep your knees tracking over your toes', 'Keep your whole foot planted', 'Drive up through the middle of your foot'];

const SQUAT_MISTAKES = ['Letting the knees cave inward', 'Rising onto the toes or lifting the heels', 'Losing the brace and rounding at the bottom'];

const LUNGE_CUES = ['Keep your front foot flat', 'Stay tall through your torso', 'Keep your front knee tracking over your toes'];

const LUNGE_MISTAKES = ['Letting the front knee collapse inward', 'Pushing off mostly with the back leg', 'Taking a stance so narrow that balance is lost'];

const HINGE_CUES = ['Push your hips back, not down', 'Keep the weight close to your legs', 'Keep your back flat and neck neutral', 'Squeeze your glutes to finish'];

const HINGE_MISTAKES = ['Rounding the lower back', 'Letting the weight drift away from the body', 'Leaning back at the top instead of standing tall'];

const CALF_CUES = ['Pause for a moment in the stretch', 'Rise as high as you can', 'Keep your knees in the same position throughout'];
const CALF_MISTAKES = ['Bouncing out of the bottom', 'Using a short, fast range of motion'];

export const LEGS: FamilySpec[] = [
  // --------------------------------------------------------------------- squats
  family({
    family: 'back-squat',
    primary: ['quads', 'glutes'],
    secondary: ['adductors', 'hamstrings', 'lower_back'],
    pattern: 'squat',
    mechanic: 'compound',
    ...HEAVY,
    aliases: ['Squat'],
    steps: [
      'Take a deep breath and brace your midsection.',
      'Sit down and slightly back, keeping your chest up, until your hips are at least level with your knees or as deep as you can control.',
      'Drive up through the middle of your feet until you are standing tall.',
    ],
    cues: SQUAT_CUES,
    mistakes: [...SQUAT_MISTAKES, 'Squatting heavy without safety pins or a spotter'],
    related: ['front-squat', 'hack-squat', 'leg-press', 'goblet-squat', 'belt-squat'],
    variants: [
      v('barbell', 'Back Squat (Barbell)', 'barbell', 'Set the bar in a rack at upper-chest height, step under it so it rests across your upper back, and unrack it with your feet about shoulder-width apart.', {
        aliases: ['Back squat', 'BB squat'],
      }),
      v('high-bar', 'High-Bar Back Squat (Barbell)', 'barbell', 'Unrack the bar so it sits high on your traps, just below the base of your neck, with your feet about shoulder-width apart.', {
        aliases: ['High-bar squat', 'Olympic squat'],
        cues: ['Stay fairly upright through the torso'],
      }),
      v('low-bar', 'Low-Bar Back Squat (Barbell)', 'barbell', 'Unrack the bar so it sits across your rear delts, below the top of your shoulder blades, with a slightly wider stance.', {
        level: 'advanced',
        secondary: ['hamstrings', 'adductors', 'lower_back'],
        aliases: ['Low-bar squat', 'Powerlifting squat'],
        cues: ['Expect a little more forward lean than a high-bar squat'],
      }),
      v('paused', 'Paused Back Squat (Barbell)', 'barbell', 'Unrack the bar across your upper back with safety pins set just below your bottom position.', {
        level: 'advanced',
        aliases: ['Pause squat'],
        steps: ['Brace your midsection and squat down to your normal depth.', 'Hold the bottom position for two to three seconds without relaxing.', 'Drive up out of the hole until you are standing tall.'],
      }),
      v('box', 'Box Squat (Barbell)', 'barbell', 'Place a box or bench behind you at about knee height, then unrack the bar across your upper back.', {
        aliases: ['Box squat'],
        steps: ['Brace your midsection and sit back until you touch the box lightly.', 'Pause briefly while staying tight, without relaxing onto the box.', 'Drive up through the middle of your feet to stand.'],
      }),
      v('safety-bar', 'Safety Bar Squat (Barbell)', 'barbell', 'Set a safety squat bar in the rack, step under it so the pads rest on your shoulders, and hold the handles in front of you.', {
        aliases: ['SSB squat', 'Safety squat bar squat'],
      }),
      v('pin', 'Pin Squat (Barbell)', 'barbell', 'Set the safety pins at your bottom squat depth and rest the bar on them, then get under it with the bar across your upper back.', {
        level: 'advanced',
        aliases: ['Anderson squat', 'Bottom-up squat'],
        steps: ['Brace hard while the bar sits on the pins.', 'Drive up from a dead stop until you are standing tall.', 'Lower the bar back to the pins under control and let it settle before the next rep.'],
      }),
      v('smith', 'Squat (Smith Machine)', 'smith_machine', 'Set the Smith bar at upper-chest height, step under it with your feet slightly in front of your hips and unhook it.', {
        ...COMPOUND,
        level: 'beginner',
        aliases: ['Smith squat'],
        cues: ['Set the safety stops just below your bottom position'],
      }),
    ],
  }),

  family({
    family: 'front-squat',
    primary: ['quads', 'glutes'],
    secondary: ['abs', 'upper_back', 'adductors'],
    pattern: 'squat',
    mechanic: 'compound',
    ...COMPOUND,
    steps: [
      'Brace your midsection with your elbows high and chest up.',
      'Squat straight down between your heels until your hips are at least level with your knees.',
      'Drive up through the middle of your feet, keeping your elbows high.',
    ],
    cues: ['Keep your elbows up', 'Stay upright through the torso', ...SQUAT_CUES.slice(1, 3)],
    mistakes: ['Letting the elbows drop so the weight rolls forward', ...SQUAT_MISTAKES.slice(0, 2)],
    related: ['back-squat', 'goblet-squat', 'hack-squat'],
    variants: [
      v('barbell', 'Front Squat (Barbell)', 'barbell', 'Unrack the bar onto the front of your shoulders with a clean grip or crossed arms, elbows pointing forward.', {
        ...HEAVY,
        level: 'advanced',
        aliases: ['Front squat', 'BB front squat'],
      }),
      v('smith', 'Front Squat (Smith Machine)', 'smith_machine', 'Set the Smith bar at shoulder height, rest it across the front of your shoulders with your arms crossed or in a clean grip, and unhook it.', {
        aliases: ['Smith front squat'],
      }),
      v('kettlebell', 'Front Squat (Double Kettlebell)', 'kettlebell', 'Clean two kettlebells to the rack position at your shoulders.', {
        aliases: ['Double KB front squat'],
      }),
      v('dumbbell', 'Front Squat (Dumbbell)', 'dumbbell', 'Hold a dumbbell at each shoulder with one end resting on the front of your shoulder.', {
        level: 'beginner',
        aliases: ['DB front squat'],
      }),
    ],
  }),

  family({
    family: 'goblet-squat',
    primary: ['quads', 'glutes'],
    secondary: ['adductors', 'abs', 'upper_back'],
    pattern: 'squat',
    mechanic: 'compound',
    level: 'beginner',
    repRange: [8, 15],
    restSec: 90,
    steps: [
      'Hold the weight close to your chest with your elbows pointing down.',
      'Squat down between your knees, keeping your chest up, as deep as you can control.',
      'Drive up through the middle of your feet to stand tall.',
    ],
    cues: ['Keep the weight against your chest', 'Let your elbows track inside your knees', ...SQUAT_CUES.slice(1, 3)],
    mistakes: ['Letting the weight drift away from the body', ...SQUAT_MISTAKES.slice(0, 2)],
    related: ['front-squat', 'back-squat', 'sumo-squat', 'leg-press'],
    variants: [
      v('dumbbell', 'Goblet Squat (Dumbbell)', 'dumbbell', 'Hold one dumbbell vertically by the top end at chest height, feet a little wider than shoulder width.', {
        aliases: ['Goblet squat', 'DB goblet squat'],
      }),
      v('kettlebell', 'Goblet Squat (Kettlebell)', 'kettlebell', 'Hold a kettlebell by the horns at chest height, feet a little wider than shoulder width.', {
        aliases: ['KB goblet squat'],
      }),
      v('heels-elevated', 'Heels-Elevated Goblet Squat (Dumbbell)', 'dumbbell', 'Stand with your heels on a small plate or wedge and hold a dumbbell vertically at chest height.', {
        primary: ['quads'],
        secondary: ['glutes', 'adductors', 'abs'],
        aliases: ['Cyclist squat'],
        cues: ['Let your knees travel forward over your toes'],
      }),
    ],
  }),

  family({
    family: 'zercher-squat',
    primary: ['quads', 'glutes'],
    secondary: ['upper_back', 'abs', 'biceps', 'adductors'],
    pattern: 'squat',
    mechanic: 'compound',
    level: 'advanced',
    ...COMPOUND,
    steps: [
      'Brace your midsection and keep the bar tight against your body.',
      'Squat down between your knees as deep as you can control while staying upright.',
      'Drive up through the middle of your feet to stand tall.',
    ],
    cues: ['Squeeze your hands together', 'Keep your upper back tight', 'Use a bar pad or sleeve if the crook of the elbow is sensitive'],
    mistakes: ['Letting the bar slide down the forearms', 'Rounding the upper back'],
    related: ['front-squat', 'goblet-squat', 'back-squat'],
    variants: [
      v('barbell', 'Zercher Squat (Barbell)', 'barbell', 'Set the bar in a rack at about waist height and cradle it in the crooks of your elbows, hands clasped in front of you.', {
        aliases: ['Zercher squat'],
      }),
    ],
  }),

  family({
    family: 'hack-squat',
    primary: ['quads'],
    secondary: ['glutes', 'adductors'],
    pattern: 'squat',
    mechanic: 'compound',
    level: 'beginner',
    ...MACHINE,
    steps: [
      'Release the safety handles and brace with your back flat against the pad.',
      'Lower under control until your thighs are at least parallel to the platform or as deep as you can control.',
      'Drive the platform away through your whole foot until your legs are almost straight.',
    ],
    cues: ['Keep your back flat on the pad', 'Keep your knees in line with your toes', 'Do not lock your knees hard at the top'],
    mistakes: ['Letting the hips peel off the pad at the bottom', 'Placing the feet so low that the heels lift', 'Bouncing out of the bottom'],
    related: ['pendulum-squat', 'leg-press', 'back-squat', 'v-squat'],
    variants: [
      v(
        'plate-loaded',
        'Hack Squat (Plate-Loaded)',
        'machine_plate',
        'Step into the hack squat machine with your shoulders under the pads and feet about shoulder-width apart in the middle of the platform, then load the plates.',
        {
          aliases: ['Hack squat', 'Hack squat machine'],
        },
      ),
      v('reverse', 'Reverse Hack Squat (Plate-Loaded)', 'machine_plate', 'Step into the hack squat machine facing the pad, with your chest against it and shoulders under the pads, then load the plates.', {
        primary: ['glutes', 'quads'],
        secondary: ['hamstrings', 'adductors'],
        aliases: ['Reverse hack', 'Facing hack squat'],
        steps: [
          'Release the safety handles and brace with your chest against the pad.',
          'Sit your hips back and down until your thighs are about parallel to the platform.',
          'Drive through your heels and squeeze your glutes to stand back up.',
        ],
      }),
      v('barbell', 'Hack Squat (Barbell)', 'barbell', 'Stand in front of a barbell on the floor with your heels close to it and grip it behind your legs.', {
        level: 'advanced',
        secondary: ['glutes', 'hamstrings', 'forearms'],
        steps: ['Squat down with your chest up and grip the bar behind your calves.', 'Stand up by driving through your feet, keeping the bar close to the backs of your legs.', 'Lower the bar back down under control.'],
      }),
    ],
  }),

  family({
    family: 'pendulum-squat',
    primary: ['quads'],
    secondary: ['glutes', 'adductors'],
    pattern: 'squat',
    mechanic: 'compound',
    level: 'beginner',
    ...MACHINE,
    steps: [
      'Release the safety and brace with your back against the pad.',
      'Lower under control as deep as you can while keeping your hips on the pad.',
      'Drive up through your whole foot until your legs are almost straight.',
    ],
    cues: ['Let your knees travel forward', 'Stay pressed into the back pad', 'Control the bottom'],
    mistakes: ['Locking the knees hard at the top', 'Letting the heels lift'],
    related: ['hack-squat', 'leg-press', 'belt-squat'],
    variants: [
      v('', 'Pendulum Squat', 'machine_plate', 'Step into the pendulum squat machine with your shoulders under the pads and feet in the middle of the platform, then load the plates.', {
        aliases: ['Pendulum squat machine'],
      }),
    ],
  }),

  family({
    family: 'v-squat',
    primary: ['quads', 'glutes'],
    secondary: ['adductors'],
    pattern: 'squat',
    mechanic: 'compound',
    level: 'beginner',
    ...MACHINE,
    steps: ['Stand tall and release the safety handles.', 'Squat down under control until your thighs are about parallel to the platform.', 'Drive back up through your whole foot.'],
    cues: ['Keep your chest up', 'Push your knees out slightly', 'Keep your heels down'],
    mistakes: ['Bouncing out of the bottom', 'Rising onto the toes'],
    related: ['hack-squat', 'belt-squat', 'leg-press'],
    variants: [
      v('', 'V-Squat', 'machine_plate', 'Step into the V-squat machine with your shoulders under the pads and feet about shoulder-width apart, then load the plates.', {
        aliases: ['V-squat machine'],
      }),
    ],
  }),

  family({
    family: 'belt-squat',
    primary: ['quads', 'glutes'],
    secondary: ['adductors', 'hamstrings'],
    pattern: 'squat',
    mechanic: 'compound',
    level: 'beginner',
    ...MACHINE,
    steps: [
      'Stand tall with the load hanging from your hips and hold the handles or rails lightly for balance.',
      'Squat down under control as deep as you can while keeping your chest up.',
      'Drive up through the middle of your feet to stand tall.',
    ],
    cues: ['Let the load hang straight down between your legs', 'Keep your knees tracking over your toes', 'Use the handles only for balance'],
    mistakes: ['Pulling on the handles to help you up', 'Letting the knees cave inward'],
    related: ['back-squat', 'hack-squat', 'leg-press'],
    variants: [
      v('', 'Belt Squat (Plate-Loaded)', 'machine_plate', 'Attach the belt around your hips, step onto the platform and load the plates.', {
        aliases: ['Belt squat machine', 'Hip belt squat'],
      }),
      v('cable', 'Belt Squat (Cable)', 'cable', 'Attach a dip belt to a low pulley, stand on two sturdy boxes or a platform facing the stack and set the pin.'),
      v('dip-belt', 'Belt Squat (Kettlebell)', 'kettlebell', 'Attach a kettlebell to a dip belt around your hips and stand on two sturdy boxes so the bell hangs between them.', {
        aliases: ['Belt squat with dip belt'],
        loadType: 'total',
      }),
    ],
  }),

  family({
    family: 'leg-press',
    primary: ['quads', 'glutes'],
    secondary: ['adductors', 'hamstrings'],
    pattern: 'squat',
    mechanic: 'compound',
    level: 'beginner',
    ...MACHINE,
    repRange: [8, 15],
    restSec: 150,
    steps: [
      'Press the platform up and release the safety catches, keeping your lower back against the seat.',
      'Lower the platform under control until your knees reach about 90 degrees or as deep as you can keep your hips down.',
      'Press the platform away through your whole foot until your legs are almost straight.',
    ],
    cues: ['Keep your lower back pressed into the seat', 'Keep your knees in line with your toes', 'Stop just short of locking your knees'],
    mistakes: ['Lowering so deep that the hips roll up off the seat', 'Locking the knees hard at the top', 'Pushing through the toes only'],
    related: ['hack-squat', 'back-squat', 'pendulum-squat', 'belt-squat'],
    variants: [
      v(
        '45-degree',
        '45-Degree Leg Press (Plate-Loaded)',
        'machine_plate',
        'Sit in the 45-degree leg press with your back flat on the pad and place your feet shoulder-width apart in the middle of the platform, then load the plates.',
        {
          aliases: ['Leg press', 'Sled leg press', 'Incline leg press'],
        },
      ),
      v('horizontal', 'Horizontal Leg Press (Machine)', 'machine_selectorized', 'Adjust the seat so your knees are bent about 90 degrees with your feet shoulder-width apart on the platform, then set the pin.', {
        aliases: ['Seated leg press', 'Leg press machine'],
      }),
      v(
        'horizontal-plate-loaded',
        'Horizontal Leg Press (Plate-Loaded)',
        'machine_plate',
        'Adjust the seat so your knees are bent about 90 degrees with your feet shoulder-width apart on the platform, then load the plates.',
      ),
      v('single-leg', 'Single-Leg Leg Press (Plate-Loaded)', 'machine_plate', 'Sit in the 45-degree leg press and place one foot in the middle of the platform, the other resting on the frame.', {
        unilateral: true,
        aliases: ['Single-leg press', 'Unilateral leg press'],
      }),
      v('single-leg-horizontal', 'Single-Leg Horizontal Leg Press (Machine)', 'machine_selectorized', 'Adjust the seat of the horizontal leg press and place one foot in the middle of the platform.', {
        unilateral: true,
      }),
      v(
        'hammer-strength',
        'Leg Press (Hammer Strength)',
        'hammer_strength',
        'Adjust the seat so your knees are bent about 90 degrees with your feet shoulder-width apart on the platform, then load the same plates on each side.',
        {
          aliases: ['Hammer Strength linear leg press'],
        },
      ),
    ],
  }),

  family({
    family: 'bodyweight-squat',
    primary: ['quads', 'glutes'],
    secondary: ['adductors', 'hamstrings'],
    pattern: 'squat',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'beginner',
    repRange: [12, 20],
    restSec: 60,
    steps: [
      'Reach your arms forward for balance and brace your midsection.',
      'Sit down and back until your hips are at least level with your knees or as deep as you can control.',
      'Stand back up by driving through the middle of your feet.',
    ],
    cues: SQUAT_CUES.slice(1),
    mistakes: SQUAT_MISTAKES,
    related: ['goblet-squat', 'split-squat', 'wall-sit'],
    variants: [
      v('', 'Squat (Bodyweight)', 'bodyweight', 'Stand with your feet about shoulder-width apart and toes turned out slightly.', {
        aliases: ['Air squat', 'Squat (bodyweight)'],
      }),
      v('box', 'Box Squat (Bodyweight)', 'bodyweight', 'Stand in front of a box, bench or chair at about knee height with your feet shoulder-width apart.', {
        aliases: ['Sit-to-stand', 'Chair squat'],
        cues: ['Touch the box lightly instead of dropping onto it'],
      }),
    ],
  }),

  family({
    family: 'sissy-squat',
    primary: ['quads'],
    secondary: ['abs', 'hip_flexors'],
    pattern: 'knee_extension',
    mechanic: 'isolation',
    level: 'advanced',
    category: 'calisthenics',
    repRange: [8, 15],
    restSec: 75,
    steps: [
      'Rise onto the balls of your feet and keep your hips extended so your body forms a line from knees to shoulders.',
      'Lean back as your knees travel forward and lower toward the floor as far as you can control.',
      'Drive your knees back to return to standing.',
    ],
    cues: ['Keep your hips pushed forward', 'Hold a support for balance', 'Start with a small range'],
    mistakes: ['Bending at the hips so it becomes a regular squat', 'Dropping into the bottom without control'],
    related: ['leg-extension', 'reverse-nordic', 'hack-squat'],
    variants: [
      v('', 'Sissy Squat', 'bodyweight', 'Stand tall holding a sturdy post or rack with one hand, feet hip-width apart.', {
        aliases: ['Bodyweight sissy squat'],
      }),
      v('weighted', 'Sissy Squat (Weighted)', 'other', 'Hold a light plate against your chest with one arm and a support with the other.', {
        metric: 'weight_reps',
      }),
    ],
  }),

  family({
    family: 'cossack-squat',
    primary: ['quads', 'adductors', 'glutes'],
    secondary: ['hamstrings'],
    pattern: 'lunge',
    mechanic: 'compound',
    unilateral: true,
    repRange: [6, 10],
    restSec: 75,
    steps: [
      'Shift your weight to one side and squat down over that leg while the other leg stays straight with toes pointing up.',
      'Go as deep as you can while keeping the heel of the bent leg down.',
      'Push back up to the middle and repeat on the other side.',
    ],
    cues: ['Keep your chest up', 'Keep the working heel down', 'Move slowly'],
    mistakes: ['Forcing depth you cannot control', 'Letting the working knee collapse inward'],
    related: ['lateral-lunge', 'goblet-squat'],
    variants: [
      v('', 'Cossack Squat', 'bodyweight', 'Stand with your feet about twice shoulder width apart, toes turned out slightly.', {
        level: 'beginner',
        aliases: ['Side-to-side squat'],
      }),
      v('kettlebell', 'Cossack Squat (Kettlebell)', 'kettlebell', 'Stand with a wide stance holding a kettlebell by the horns at chest height.', {
        loadType: 'per_dumbbell',
        aliases: ['Goblet Cossack squat'],
      }),
    ],
  }),

  family({
    family: 'sumo-squat',
    primary: ['quads', 'glutes', 'adductors'],
    secondary: ['hamstrings'],
    pattern: 'squat',
    mechanic: 'compound',
    level: 'beginner',
    repRange: [8, 15],
    restSec: 90,
    steps: ['Hold the weight hanging between your legs with your arms straight.', 'Squat straight down, pushing your knees out over your toes.', 'Drive up through your feet and squeeze your glutes at the top.'],
    cues: ['Keep your chest up', 'Push your knees out', 'Keep your heels down'],
    mistakes: ['Letting the knees cave in', 'Leaning forward and rounding the back'],
    related: ['goblet-squat', 'sumo-deadlift'],
    variants: [
      v('dumbbell', 'Sumo Squat (Dumbbell)', 'dumbbell', 'Stand with a wide stance and toes turned out, holding one dumbbell vertically by the top end.', {
        aliases: ['Plié squat', 'DB sumo squat'],
      }),
      v('kettlebell', 'Sumo Squat (Kettlebell)', 'kettlebell', 'Stand with a wide stance and toes turned out, holding a kettlebell by the handle.'),
    ],
  }),

  family({
    family: 'landmine-squat',
    primary: ['quads', 'glutes'],
    secondary: ['abs', 'adductors'],
    pattern: 'squat',
    mechanic: 'compound',
    level: 'beginner',
    repRange: [8, 12],
    restSec: 90,
    steps: ['Lean slightly into the bar with your elbows tucked.', 'Squat down until your hips are at least level with your knees.', 'Drive up through your feet to stand tall.'],
    cues: ['Keep the bar against your chest', 'Brace before each rep', 'Keep your heels down'],
    mistakes: ['Letting the bar pull you forward', 'Cutting depth short'],
    related: ['goblet-squat', 'front-squat'],
    variants: [
      v('', 'Landmine Squat', 'landmine', 'Hold the end of a loaded landmine bar at your chest with both hands, feet shoulder-width apart.', {
        aliases: ['Landmine goblet squat'],
      }),
    ],
  }),

  family({
    family: 'wall-sit',
    primary: ['quads'],
    secondary: ['glutes'],
    pattern: 'squat',
    mechanic: 'isolation',
    level: 'beginner',
    metric: 'duration',
    ...HOLD,
    steps: [
      'Slide down the wall until your knees are bent to about 90 degrees, or less if that is too hard.',
      'Keep your back flat on the wall and your weight in your heels.',
      'Hold for the planned time, then slide back up.',
    ],
    cues: ['Keep your knees over your ankles', 'Breathe steadily', 'Keep your hands off your thighs'],
    mistakes: ['Letting the knees travel past the toes', 'Holding your breath'],
    related: ['bodyweight-squat', 'spanish-squat', 'leg-extension'],
    variants: [
      v('', 'Wall Sit', 'bodyweight', 'Stand with your back against a wall and your feet about hip-width apart and two feet in front of you.', {
        aliases: ['Wall squat hold'],
      }),
      v('weighted', 'Wall Sit (Weighted)', 'other', 'Stand with your back against a wall and hold a plate on your thighs once you are in position.', {
        aliases: ['Plate wall sit'],
        metric: 'weight_duration',
      }),
    ],
  }),

  // ------------------------------------------------------------ split stance
  family({
    family: 'split-squat',
    primary: ['quads', 'glutes'],
    secondary: ['adductors', 'hamstrings'],
    pattern: 'lunge',
    mechanic: 'compound',
    level: 'beginner',
    unilateral: true,
    repRange: [8, 12],
    restSec: 90,
    steps: [
      'Keep your torso tall and most of your weight over your front foot.',
      'Lower straight down until your back knee is just above the floor.',
      'Drive through your front foot to rise back up, finishing all reps before switching legs.',
    ],
    cues: LUNGE_CUES,
    mistakes: LUNGE_MISTAKES,
    related: ['bulgarian-split-squat', 'reverse-lunge', 'step-up'],
    variants: [
      v('dumbbell', 'Split Squat (Dumbbell)', 'dumbbell', 'Hold a dumbbell in each hand and step into a long split stance.', {
        aliases: ['DB split squat'],
      }),
      v('barbell', 'Split Squat (Barbell)', 'barbell', 'Unrack a barbell across your upper back and step into a long split stance.', {
        level: 'intermediate',
      }),
      v('smith', 'Split Squat (Smith Machine)', 'smith_machine', 'Unhook the Smith bar across your upper back and set up in a long split stance under it.'),
      v('bodyweight', 'Split Squat (Bodyweight)', 'bodyweight', 'Step into a long split stance with your hands on your hips.', {
        aliases: ['Static lunge'],
      }),
      v('front-foot-elevated', 'Front-Foot-Elevated Split Squat (Dumbbell)', 'dumbbell', 'Place your front foot on a small step or plate and hold a dumbbell in each hand in a split stance.', {
        aliases: ['FFE split squat'],
      }),
    ],
  }),

  family({
    family: 'bulgarian-split-squat',
    primary: ['quads', 'glutes'],
    secondary: ['adductors', 'hamstrings'],
    pattern: 'lunge',
    mechanic: 'compound',
    unilateral: true,
    repRange: [6, 12],
    restSec: 120,
    aliases: ['Rear-foot-elevated split squat', 'RFESS', 'Bulgarian'],
    steps: [
      'Hop your front foot far enough forward that your front knee stays roughly over your foot at the bottom.',
      'Lower straight down until your front thigh is about parallel to the floor.',
      'Drive through your front foot to stand back up, finishing all reps before switching legs.',
    ],
    cues: ['Lean slightly forward for more glutes, stay upright for more quads', ...LUNGE_CUES.slice(0, 2)],
    mistakes: ['Placing the front foot too close to the bench', ...LUNGE_MISTAKES.slice(0, 2)],
    related: ['split-squat', 'reverse-lunge', 'step-up', 'walking-lunge'],
    variants: [
      v('dumbbell', 'Bulgarian Split Squat (Dumbbell)', 'dumbbell', 'Hold a dumbbell in each hand and rest the top of your back foot on a bench behind you.', {
        aliases: ['DB Bulgarian'],
      }),
      v('barbell', 'Bulgarian Split Squat (Barbell)', 'barbell', 'Unrack a barbell across your upper back and carefully set the top of your back foot on a bench behind you.', {
        level: 'advanced',
      }),
      v('smith', 'Bulgarian Split Squat (Smith Machine)', 'smith_machine', 'Place a bench behind the Smith machine, unhook the bar across your upper back and rest the top of your back foot on the bench.', {
        aliases: ['Smith Bulgarian'],
      }),
      v('kettlebell', 'Bulgarian Split Squat (Kettlebell)', 'kettlebell', 'Hold a kettlebell in each hand and rest the top of your back foot on a bench behind you.'),
      v('goblet', 'Goblet Bulgarian Split Squat (Dumbbell)', 'dumbbell', 'Hold one dumbbell vertically at your chest and rest the top of your back foot on a bench behind you.', {
        level: 'beginner',
      }),
      v('bodyweight', 'Bulgarian Split Squat (Bodyweight)', 'bodyweight', 'Rest the top of your back foot on a bench behind you with your hands on your hips.', {
        level: 'beginner',
      }),
    ],
  }),

  family({
    family: 'walking-lunge',
    primary: ['quads', 'glutes'],
    secondary: ['adductors', 'hamstrings', 'calves'],
    pattern: 'lunge',
    mechanic: 'compound',
    unilateral: true,
    repRange: [8, 12],
    restSec: 90,
    steps: [
      'Take a long step forward and lower until your back knee is just above the floor.',
      'Drive through your front foot and bring your back leg through into the next step.',
      'Keep alternating legs for the planned number of steps.',
    ],
    cues: LUNGE_CUES,
    mistakes: LUNGE_MISTAKES,
    related: ['reverse-lunge', 'forward-lunge', 'bulgarian-split-squat'],
    variants: [
      v('dumbbell', 'Walking Lunge (Dumbbell)', 'dumbbell', 'Stand at the start of a clear walkway holding a dumbbell in each hand at your sides.', {
        aliases: ['DB walking lunge'],
      }),
      v('barbell', 'Walking Lunge (Barbell)', 'barbell', 'Unrack a barbell across your upper back and step back into a clear walkway.', {
        level: 'advanced',
      }),
      v('kettlebell', 'Walking Lunge (Kettlebell)', 'kettlebell', 'Stand at the start of a clear walkway holding a kettlebell in each hand at your sides.'),
      v('bodyweight', 'Walking Lunge (Bodyweight)', 'bodyweight', 'Stand at the start of a clear walkway with your hands on your hips.', {
        aliases: ['Walking lunges'],
        level: 'beginner',
      }),
    ],
  }),

  family({
    family: 'reverse-lunge',
    primary: ['quads', 'glutes'],
    secondary: ['adductors', 'hamstrings'],
    pattern: 'lunge',
    mechanic: 'compound',
    level: 'beginner',
    unilateral: true,
    repRange: [8, 12],
    restSec: 90,
    aliases: ['Backward lunge'],
    steps: [
      'Step one foot back and lower until your back knee is just above the floor.',
      'Keep most of your weight on your front foot.',
      'Drive through your front foot to bring your back foot forward to standing, then alternate or finish one side first.',
    ],
    cues: LUNGE_CUES,
    mistakes: LUNGE_MISTAKES,
    related: ['split-squat', 'walking-lunge', 'bulgarian-split-squat'],
    variants: [
      v('dumbbell', 'Reverse Lunge (Dumbbell)', 'dumbbell', 'Stand tall holding a dumbbell in each hand at your sides.', {
        aliases: ['DB reverse lunge'],
      }),
      v('barbell', 'Reverse Lunge (Barbell)', 'barbell', 'Unrack a barbell across your upper back and step back from the rack.', {
        level: 'intermediate',
      }),
      v('smith', 'Reverse Lunge (Smith Machine)', 'smith_machine', 'Unhook the Smith bar across your upper back with your feet under the bar.'),
      v('kettlebell', 'Reverse Lunge (Kettlebell)', 'kettlebell', 'Stand tall holding a kettlebell in each hand at your sides or in the rack position.'),
      v('bodyweight', 'Reverse Lunge (Bodyweight)', 'bodyweight', 'Stand tall with your hands on your hips.'),
      v('deficit', 'Deficit Reverse Lunge (Dumbbell)', 'dumbbell', 'Stand on a low step or plate holding a dumbbell in each hand.', {
        level: 'intermediate',
        primary: ['glutes', 'quads'],
        aliases: ['Elevated reverse lunge'],
      }),
    ],
  }),

  family({
    family: 'forward-lunge',
    primary: ['quads', 'glutes'],
    secondary: ['adductors', 'hamstrings'],
    pattern: 'lunge',
    mechanic: 'compound',
    level: 'beginner',
    unilateral: true,
    repRange: [8, 12],
    restSec: 90,
    aliases: ['Front lunge'],
    steps: [
      'Step forward with one foot and lower until your back knee is just above the floor.',
      'Keep your torso tall and your front knee over your foot.',
      'Push off your front foot to return to standing, then alternate legs.',
    ],
    cues: LUNGE_CUES,
    mistakes: ['Letting the front heel lift as you land', ...LUNGE_MISTAKES.slice(0, 2)],
    related: ['reverse-lunge', 'walking-lunge', 'split-squat'],
    variants: [
      v('dumbbell', 'Forward Lunge (Dumbbell)', 'dumbbell', 'Stand tall holding a dumbbell in each hand at your sides.', {
        aliases: ['Dumbbell lunge', 'DB lunge'],
      }),
      v('barbell', 'Forward Lunge (Barbell)', 'barbell', 'Unrack a barbell across your upper back and step back from the rack.', {
        level: 'intermediate',
        aliases: ['Barbell lunge'],
      }),
      v('bodyweight', 'Forward Lunge (Bodyweight)', 'bodyweight', 'Stand tall with your hands on your hips.', {
        aliases: ['Lunge'],
      }),
    ],
  }),

  family({
    family: 'lateral-lunge',
    primary: ['quads', 'glutes', 'adductors'],
    secondary: ['hamstrings'],
    pattern: 'lunge',
    mechanic: 'compound',
    level: 'beginner',
    unilateral: true,
    repRange: [8, 12],
    restSec: 75,
    aliases: ['Side lunge'],
    steps: [
      'Take a wide step out to the side and sit your hips back over that foot.',
      'Keep the other leg straight and both feet pointing forward.',
      'Push off the bent leg to return to standing, then alternate or finish one side first.',
    ],
    cues: ['Sit back into the hip', 'Keep your chest up', 'Keep both heels down'],
    mistakes: ['Letting the bent knee collapse inward', 'Rounding the back to reach depth'],
    related: ['cossack-squat', 'reverse-lunge', 'hip-adduction'],
    variants: [
      v('bodyweight', 'Lateral Lunge (Bodyweight)', 'bodyweight', 'Stand tall with your feet together and your hands clasped at your chest.'),
      v('dumbbell', 'Lateral Lunge (Dumbbell)', 'dumbbell', 'Stand tall holding one dumbbell vertically at your chest.', {
        aliases: ['Goblet lateral lunge'],
      }),
      v('kettlebell', 'Lateral Lunge (Kettlebell)', 'kettlebell', 'Stand tall holding a kettlebell by the horns at your chest.'),
    ],
  }),

  family({
    family: 'curtsy-lunge',
    primary: ['glutes', 'quads'],
    secondary: ['adductors', 'abductors'],
    pattern: 'lunge',
    mechanic: 'compound',
    level: 'beginner',
    unilateral: true,
    repRange: [8, 12],
    restSec: 75,
    steps: ['Step one foot diagonally behind and across the other leg.', 'Lower until your back knee is just above the floor, keeping your hips square.', 'Drive through your front foot to return to standing.'],
    cues: ['Keep your front knee over your foot', 'Keep your hips facing forward', 'Move slowly'],
    mistakes: ['Twisting the hips', 'Crossing so far that the front knee strains'],
    related: ['reverse-lunge', 'lateral-lunge'],
    variants: [
      v('bodyweight', 'Curtsy Lunge (Bodyweight)', 'bodyweight', 'Stand tall with your feet hip-width apart and your hands on your hips.', {
        aliases: ['Curtsy lunge'],
      }),
      v('dumbbell', 'Curtsy Lunge (Dumbbell)', 'dumbbell', 'Stand tall holding a dumbbell in each hand at your sides.'),
    ],
  }),

  family({
    family: 'step-up',
    primary: ['quads', 'glutes'],
    secondary: ['hamstrings', 'calves'],
    pattern: 'lunge',
    mechanic: 'compound',
    level: 'beginner',
    unilateral: true,
    repRange: [8, 12],
    restSec: 90,
    steps: [
      'Place your whole working foot on the box or bench.',
      'Drive through that foot to stand up on the box, using the back leg as little as possible.',
      'Step down slowly with the other leg and repeat, finishing one side before switching.',
    ],
    cues: ['Lean slightly forward as you step up', 'Push through the whole foot on the box', 'Control the way down'],
    mistakes: ['Pushing off the floor with the back foot', 'Using a box so high the hips have to shift', 'Letting the knee collapse inward'],
    related: ['split-squat', 'bulgarian-split-squat', 'reverse-lunge'],
    variants: [
      v('dumbbell', 'Step-Up (Dumbbell)', 'dumbbell', 'Stand facing a sturdy box or bench about knee height, holding a dumbbell in each hand.', {
        aliases: ['DB step-up'],
      }),
      v('barbell', 'Step-Up (Barbell)', 'barbell', 'Unrack a barbell across your upper back and stand facing a sturdy box about knee height.', {
        level: 'intermediate',
      }),
      v('kettlebell', 'Step-Up (Kettlebell)', 'kettlebell', 'Stand facing a sturdy box about knee height, holding a kettlebell in each hand.'),
      v('bodyweight', 'Step-Up (Bodyweight)', 'bodyweight', 'Stand facing a sturdy box or step about knee height.', {
        aliases: ['Box step-up'],
      }),
      v('lateral', 'Lateral Step-Up (Dumbbell)', 'dumbbell', 'Stand side-on to a sturdy box or step with a dumbbell in each hand.', {
        aliases: ['Side step-up'],
      }),
    ],
  }),

  // --------------------------------------------------------------------- hinges
  family({
    family: 'deadlift',
    primary: ['glutes', 'hamstrings', 'lower_back'],
    secondary: ['quads', 'traps', 'forearms', 'upper_back'],
    pattern: 'hinge',
    mechanic: 'compound',
    ...HEAVY,
    restSec: 210,
    steps: [
      'Hinge down and grip the weight just outside your legs, shins close to the bar or handles.',
      'Brace your midsection, pull the slack out and push the floor away until you are standing tall.',
      'Lower the weight back down by pushing your hips back, keeping it close to your legs.',
    ],
    cues: HINGE_CUES,
    mistakes: [...HINGE_MISTAKES, 'Jerking the bar off the floor'],
    related: ['trap-bar-deadlift', 'sumo-deadlift', 'romanian-deadlift', 'rack-pull'],
    variants: [
      v('barbell', 'Deadlift (Barbell)', 'barbell', 'Stand with your feet hip-width apart and the bar over your mid-foot.', {
        aliases: ['Deadlift', 'Conventional deadlift', 'DL'],
      }),
      v('deficit', 'Deficit Deadlift (Barbell)', 'barbell', 'Stand on a sturdy plate or platform one to three inches high with the bar over your mid-foot.', {
        level: 'advanced',
        aliases: ['Deficit pull'],
      }),
      v('paused', 'Paused Deadlift (Barbell)', 'barbell', 'Stand with your feet hip-width apart and the bar over your mid-foot.', {
        level: 'advanced',
        aliases: ['Pause deadlift'],
        steps: ['Hinge down, grip the bar and brace before pulling the slack out.', 'Pull the bar just past your knees and hold for one to two seconds.', 'Finish standing tall, then lower the bar under control.'],
      }),
      v('snatch-grip', 'Snatch-Grip Deadlift (Barbell)', 'barbell', 'Stand with the bar over your mid-foot and grip it very wide, close to where you would hold a snatch.', {
        aliases: ['Wide-grip deadlift', 'Snatch grip DL'],
        level: 'advanced',
        secondary: ['upper_back', 'traps', 'quads', 'forearms'],
      }),
      v('dumbbell', 'Deadlift (Dumbbell)', 'dumbbell', 'Stand with a dumbbell on the floor beside each foot.', {
        ...COMPOUND,
        level: 'beginner',
        aliases: ['DB deadlift'],
      }),
      v('kettlebell', 'Deadlift (Kettlebell)', 'kettlebell', 'Stand with one kettlebell on the floor between your feet, in line with your ankles.', {
        ...COMPOUND,
        level: 'beginner',
        loadType: 'total',
        aliases: ['KB deadlift'],
      }),
    ],
  }),

  family({
    family: 'sumo-deadlift',
    primary: ['glutes', 'quads', 'adductors'],
    secondary: ['hamstrings', 'lower_back', 'traps', 'forearms'],
    pattern: 'hinge',
    mechanic: 'compound',
    ...HEAVY,
    restSec: 210,
    steps: [
      'Hinge down with your chest up and grip the weight inside your knees.',
      'Push your knees out, brace and push the floor apart until you are standing tall.',
      'Lower the weight under control, keeping it close to your body.',
    ],
    cues: ['Keep your shins close to vertical', 'Push your knees out over your toes', 'Keep your chest up'],
    mistakes: ['Letting the knees cave in', 'Letting the hips shoot up first', 'Rounding the lower back'],
    related: ['deadlift', 'trap-bar-deadlift', 'sumo-squat'],
    variants: [
      v('barbell', 'Sumo Deadlift (Barbell)', 'barbell', 'Stand with a wide stance, toes turned out, and the bar over your mid-foot.', {
        aliases: ['Barbell sumo deadlift', 'Sumo DL'],
      }),
      v('dumbbell', 'Sumo Deadlift (Dumbbell)', 'dumbbell', 'Stand with a wide stance, toes turned out, and one dumbbell standing on end between your feet.', {
        ...COMPOUND,
        level: 'beginner',
        loadType: 'total',
      }),
      v('kettlebell', 'Sumo Deadlift (Kettlebell)', 'kettlebell', 'Stand with a wide stance, toes turned out, and a kettlebell between your feet.', {
        ...COMPOUND,
        level: 'beginner',
        loadType: 'total',
      }),
    ],
  }),

  family({
    family: 'trap-bar-deadlift',
    primary: ['quads', 'glutes', 'hamstrings'],
    secondary: ['lower_back', 'traps', 'forearms'],
    pattern: 'hinge',
    mechanic: 'compound',
    level: 'beginner',
    ...HEAVY,
    aliases: ['Hex bar deadlift'],
    steps: [
      'Squat and hinge down to grip the handles at your sides with a flat back.',
      'Brace and push the floor away until you are standing tall.',
      'Lower the bar under control to the floor by pushing your hips back and bending your knees.',
    ],
    cues: ['Stand in the middle of the bar', 'Keep your chest proud', 'Push the floor away'],
    mistakes: ['Standing off-center so the bar tilts', 'Rounding the back at the start', 'Letting the hips rise first'],
    related: ['deadlift', 'back-squat', 'sumo-deadlift'],
    variants: [
      v('', 'Deadlift (Trap Bar)', 'trap_bar', 'Step inside the trap bar with your feet hip-width apart, centered between the handles, using the low handles.'),
      v('high-handle', 'High-Handle Deadlift (Trap Bar)', 'trap_bar', 'Step inside the trap bar with your feet hip-width apart and use the raised handles.', {
        aliases: ['High-handle hex bar deadlift'],
      }),
    ],
  }),

  family({
    family: 'romanian-deadlift',
    primary: ['hamstrings', 'glutes'],
    secondary: ['lower_back', 'forearms', 'adductors'],
    pattern: 'hinge',
    mechanic: 'compound',
    ...COMPOUND,
    aliases: ['RDL'],
    steps: [
      'Stand tall with soft knees and the weight in front of your thighs.',
      'Push your hips back and slide the weight down your legs until you feel a strong hamstring stretch, usually around mid-shin.',
      'Drive your hips forward to stand tall, keeping the weight close.',
    ],
    cues: HINGE_CUES,
    mistakes: ['Bending the knees so it turns into a squat', ...HINGE_MISTAKES],
    related: ['stiff-leg-deadlift', 'single-leg-rdl', 'good-morning', 'deadlift', 'leg-curl'],
    variants: [
      v('barbell', 'Romanian Deadlift (Barbell)', 'barbell', 'Take the bar from a rack at hip height with an overhand grip just outside your thighs and step back.', {
        aliases: ['Barbell RDL', 'BB RDL'],
      }),
      v('dumbbell', 'Romanian Deadlift (Dumbbell)', 'dumbbell', 'Stand tall holding a dumbbell in each hand in front of your thighs.', {
        level: 'beginner',
        aliases: ['Dumbbell RDL', 'DB RDL'],
      }),
      v('smith', 'Romanian Deadlift (Smith Machine)', 'smith_machine', 'Set the Smith bar at hip height, grip it overhand just outside your thighs and unhook it.', {
        aliases: ['Smith RDL'],
      }),
      v('kettlebell', 'Romanian Deadlift (Kettlebell)', 'kettlebell', 'Stand tall holding a kettlebell in each hand or one by the handle with both hands.', {
        level: 'beginner',
        aliases: ['KB RDL'],
      }),
      v('trap-bar', 'Romanian Deadlift (Trap Bar)', 'trap_bar', 'Stand inside a trap bar and lift it to standing with the handles at your sides.', {
        aliases: ['Trap bar RDL'],
      }),
      v('cable', 'Romanian Deadlift (Cable)', 'cable', 'Attach a straight bar or rope to a low pulley, face the stack and stand tall holding it in front of your thighs.', {
        ...MACHINE,
        level: 'beginner',
        aliases: ['Cable RDL'],
      }),
    ],
  }),

  family({
    family: 'stiff-leg-deadlift',
    primary: ['hamstrings', 'glutes'],
    secondary: ['lower_back', 'forearms'],
    pattern: 'hinge',
    mechanic: 'compound',
    ...COMPOUND,
    aliases: ['SLDL', 'Stiff-legged deadlift'],
    steps: [
      'Start with the weight on the floor or a low block and your knees only slightly bent.',
      'Hinge at the hips with a flat back to grip the weight, then stand tall by driving your hips forward.',
      'Lower the weight back down with the same nearly straight legs.',
    ],
    cues: HINGE_CUES,
    mistakes: HINGE_MISTAKES,
    related: ['romanian-deadlift', 'good-morning', 'deadlift'],
    variants: [
      v('barbell', 'Stiff-Leg Deadlift (Barbell)', 'barbell', 'Stand with your feet hip-width apart and the bar over your mid-foot.', {
        aliases: ['Stiff-leg deadlift'],
      }),
      v('dumbbell', 'Stiff-Leg Deadlift (Dumbbell)', 'dumbbell', 'Stand with a dumbbell in each hand in front of your thighs, feet hip-width apart.'),
    ],
  }),

  family({
    family: 'single-leg-rdl',
    primary: ['hamstrings', 'glutes'],
    secondary: ['lower_back', 'abductors', 'abs'],
    pattern: 'hinge',
    mechanic: 'compound',
    unilateral: true,
    repRange: [8, 12],
    restSec: 90,
    aliases: ['Single-leg RDL', 'SL RDL'],
    steps: [
      'Shift your weight onto one leg with a soft knee.',
      'Hinge forward as your free leg reaches straight back, until your torso is close to parallel or you feel a strong stretch.',
      'Drive your standing hip forward to return to tall standing.',
    ],
    cues: ['Keep your hips square to the floor', 'Reach the back heel away from you', 'Move slowly'],
    mistakes: ['Opening the hip so the back leg turns out', 'Rounding the back to reach lower', 'Rushing and losing balance'],
    related: ['romanian-deadlift', 'single-leg-glute-bridge', 'kettlebell-swing'],
    variants: [
      v('dumbbell', 'Single-Leg Romanian Deadlift (Dumbbell)', 'dumbbell', 'Hold a dumbbell in the hand opposite your standing leg.', {
        aliases: ['Single-leg DB RDL'],
      }),
      v('kettlebell', 'Single-Leg Romanian Deadlift (Kettlebell)', 'kettlebell', 'Hold a kettlebell in the hand opposite your standing leg.', {
        aliases: ['Single-leg KB RDL'],
      }),
      v('bodyweight', 'Single-Leg Romanian Deadlift (Bodyweight)', 'bodyweight', 'Stand on one leg with your arms reaching forward for balance.', {
        level: 'beginner',
      }),
      v('landmine', 'Single-Leg Romanian Deadlift (Landmine)', 'landmine', 'Stand side-on to the end of a landmine bar and hold it in the hand opposite your standing leg.'),
      v('cable', 'Single-Leg Romanian Deadlift (Cable)', 'cable', 'Attach a single handle to a low pulley, face the stack and hold it in the hand opposite your standing leg.'),
      v('kickstand', 'Kickstand Romanian Deadlift (Dumbbell)', 'dumbbell', 'Hold a dumbbell in each hand and step one foot half a step back so only its toes touch the floor, level with your working heel.', {
        level: 'beginner',
        aliases: ['Kickstand RDL', 'B-stance RDL', 'Staggered-stance RDL'],
        steps: [
          'Keep most of your weight on the front, flat foot with a soft knee; the back foot is only for balance.',
          'Push your hips back and lower the dumbbells along your front leg until you feel a strong hamstring stretch.',
          'Drive your front hip forward to stand tall, then finish all reps before switching legs.',
        ],
      }),
    ],
  }),

  family({
    family: 'rack-pull',
    primary: ['lower_back', 'glutes', 'traps'],
    secondary: ['hamstrings', 'upper_back', 'forearms'],
    pattern: 'hinge',
    mechanic: 'compound',
    ...HEAVY,
    aliases: ['Block pull'],
    steps: ['Hinge down with a flat back and grip the bar just outside your legs.', 'Brace and drive your hips forward to stand tall with the bar.', 'Lower the bar back to the pins or blocks under control.'],
    cues: ['Pull your shoulders back at the top', 'Keep the bar against your thighs', 'Brace before each rep'],
    mistakes: ['Leaning back excessively at lockout', 'Rounding the lower back', 'Dropping the bar onto the pins'],
    related: ['deadlift', 'shrug', 'romanian-deadlift'],
    variants: [
      v('', 'Rack Pull (Barbell)', 'barbell', 'Set the bar on the safety pins or blocks so it sits around knee height or just below.', {
        aliases: ['Rack pull', 'Partial deadlift'],
      }),
      v('trap-bar', 'Rack Pull (Trap Bar)', 'trap_bar', 'Set a trap bar on blocks so the handles sit around knee height and step inside it.', {
        aliases: ['Trap bar block pull'],
      }),
    ],
  }),

  family({
    family: 'good-morning',
    primary: ['hamstrings', 'lower_back', 'glutes'],
    secondary: ['upper_back'],
    pattern: 'hinge',
    mechanic: 'compound',
    ...COMPOUND,
    repRange: [8, 12],
    steps: [
      'Stand with soft knees and brace your midsection.',
      'Push your hips back and lower your torso until it is close to parallel or you feel a strong hamstring stretch.',
      'Drive your hips forward to return to standing.',
    ],
    cues: ['Keep your back flat throughout', 'Use a lighter load than you think', 'Move slowly'],
    mistakes: ['Rounding the lower back', 'Bending the knees so it becomes a squat', 'Going heavy too soon'],
    related: ['romanian-deadlift', 'back-extension', 'stiff-leg-deadlift'],
    variants: [
      v('barbell', 'Good Morning (Barbell)', 'barbell', 'Unrack a light barbell across your upper back as for a back squat.', {
        aliases: ['Good morning'],
      }),
      v('safety-bar', 'Safety Bar Good Morning (Barbell)', 'barbell', 'Unrack a safety squat bar with the pads on your shoulders and hold the handles.', {
        aliases: ['SSB good morning'],
      }),
      v('smith', 'Good Morning (Smith Machine)', 'smith_machine', 'Unhook the Smith bar across your upper back with your feet under the bar.'),
      v('band', 'Good Morning (Band)', 'band', 'Stand on the middle of a resistance band and loop the other end behind your neck and over your upper back.', {
        level: 'beginner',
        repRange: [12, 20],
        restSec: 60,
      }),
    ],
  }),

  family({
    family: 'back-extension',
    primary: ['lower_back', 'glutes', 'hamstrings'],
    secondary: [],
    pattern: 'hip_extension',
    mechanic: 'compound',
    level: 'beginner',
    repRange: [10, 15],
    restSec: 75,
    aliases: ['Hyperextension', 'Back raise'],
    steps: [
      'Cross your arms over your chest or hold the load against it.',
      'Hinge at the hips to lower your torso until you feel a stretch in your hamstrings.',
      'Raise your torso until your body forms a straight line, without arching past it.',
    ],
    cues: ['Squeeze your glutes at the top', 'Keep your neck neutral', 'Move in a controlled tempo'],
    mistakes: ['Overarching the lower back at the top', 'Swinging up with momentum'],
    related: ['reverse-hyper', 'good-morning', 'hip-thrust', 'romanian-deadlift'],
    variants: [
      v('45-degree', '45-Degree Back Extension', 'bodyweight', 'Set the pad of a 45-degree back extension bench just below your hip bones and lock your feet in.', {
        aliases: ['45° back extension', 'Roman chair back extension'],
      }),
      v('45-degree-weighted', '45-Degree Back Extension (Weighted)', 'bodyweight', 'Set the pad of a 45-degree bench just below your hip bones, lock your feet in and hold a plate or dumbbell against your chest.', {
        level: 'intermediate',
        metric: 'weight_reps',
        loadType: 'bodyweight_added',
        repRange: [8, 12],
      }),
      v('90-degree', '90-Degree Back Extension', 'bodyweight', 'Position yourself face down on a horizontal back extension bench with the pad below your hip bones and your feet locked in.', {
        level: 'intermediate',
        aliases: ['90° back extension', 'Horizontal back extension'],
      }),
      v('90-degree-weighted', '90-Degree Back Extension (Weighted)', 'bodyweight', 'Position yourself on a horizontal back extension bench and hold a plate or dumbbell against your chest.', {
        level: 'advanced',
        metric: 'weight_reps',
        loadType: 'bodyweight_added',
        repRange: [8, 12],
      }),
      v('glute-focused', 'Glute-Focused Back Extension', 'bodyweight', 'Set the pad of a 45-degree bench a little higher on your hips, turn your feet out slightly and lock them in.', {
        primary: ['glutes', 'hamstrings'],
        secondary: ['lower_back'],
        aliases: ['Glute hyperextension'],
        cues: ['Round your upper back slightly and focus on squeezing your glutes'],
      }),
      v('selectorized', 'Back Extension (Machine)', 'machine_selectorized', 'Sit in the back extension machine with the pad across your upper back, feet on the platform, and set the pin.', {
        primary: ['lower_back'],
        secondary: ['glutes', 'hamstrings'],
        aliases: ['Back extension machine', 'Lower back machine'],
        steps: ['Brace your midsection and keep your chest up.', 'Extend your torso back against the pad until your body is upright or slightly past.', 'Return slowly to the start.'],
      }),
    ],
  }),

  family({
    family: 'reverse-hyper',
    primary: ['glutes', 'hamstrings'],
    secondary: ['lower_back'],
    pattern: 'hip_extension',
    mechanic: 'compound',
    repRange: [10, 15],
    restSec: 75,
    aliases: ['Reverse hyperextension'],
    steps: [
      'Hold the handles or bench and let your legs hang down.',
      'Swing your legs up by squeezing your glutes until they are in line with your torso.',
      'Lower your legs under control without letting them swing under the bench.',
    ],
    cues: ['Initiate with your glutes', 'Do not arch past a straight line', 'Keep the tempo controlled'],
    mistakes: ['Using a big swing and momentum', 'Overarching the lower back at the top'],
    related: ['back-extension', 'glute-kickback', 'hip-thrust'],
    variants: [
      v('machine', 'Reverse Hyper (Plate-Loaded)', 'machine_plate', 'Lie face down on the reverse hyper with your hips at the edge of the pad, strap your ankles in and load the plates.', {
        aliases: ['Reverse hyper'],
      }),
      v('bench', 'Bench Reverse Hyperextension', 'bodyweight', 'Lie face down on a high bench or box with your hips at the edge and your legs hanging down.', {
        level: 'beginner',
        aliases: ['Bodyweight reverse hyper'],
      }),
    ],
  }),

  family({
    family: 'kettlebell-swing',
    primary: ['glutes', 'hamstrings'],
    secondary: ['lower_back', 'abs', 'forearms', 'front_delts'],
    pattern: 'hinge',
    mechanic: 'compound',
    repRange: [10, 20],
    restSec: 90,
    steps: [
      'Hike the weight back between your legs by hinging at the hips with a flat back.',
      'Snap your hips forward to drive the weight up to about chest height, arms relaxed.',
      'Let the weight fall back into the next hinge, keeping it close to your body.',
    ],
    cues: ['It is a hinge, not a squat', 'Squeeze your glutes hard at the top', 'Let the hips do the work, not the arms'],
    mistakes: ['Lifting the weight with the arms', 'Squatting the swing instead of hinging', 'Rounding the back at the bottom'],
    related: ['romanian-deadlift', 'hip-thrust', 'single-leg-rdl', 'clean'],
    variants: [
      v('', 'Kettlebell Swing', 'kettlebell', 'Stand with your feet a little wider than hip width and a kettlebell on the floor about a foot in front of you.', {
        loadType: 'total',
        aliases: ['Russian kettlebell swing', 'KB swing', 'Two-hand swing'],
      }),
      v('single-arm', 'Single-Arm Kettlebell Swing', 'kettlebell', 'Stand with a kettlebell on the floor in front of you and grip it with one hand.', {
        unilateral: true,
        secondary: ['lower_back', 'abs', 'obliques', 'forearms'],
        aliases: ['One-arm KB swing'],
      }),
      v('american', 'American Kettlebell Swing', 'kettlebell', 'Stand with a kettlebell in front of you and grip the handle with both hands.', {
        level: 'advanced',
        loadType: 'total',
        aliases: ['Overhead kettlebell swing'],
        cues: ['Only swing overhead if you have full, comfortable overhead mobility'],
      }),
      v('dumbbell', 'Dumbbell Swing', 'dumbbell', 'Stand with your feet a little wider than hip width holding one dumbbell by the end with both hands.', {
        loadType: 'total',
        aliases: ['DB swing'],
      }),
    ],
  }),

  family({
    family: 'pull-through',
    primary: ['glutes', 'hamstrings'],
    secondary: ['lower_back'],
    pattern: 'hinge',
    mechanic: 'compound',
    level: 'beginner',
    repRange: [10, 15],
    restSec: 75,
    steps: [
      'Hold the rope or band between your legs with your arms straight.',
      'Hinge your hips back with soft knees until you feel a hamstring stretch.',
      'Drive your hips forward to stand tall and squeeze your glutes.',
    ],
    cues: ['Push your hips back toward the anchor', 'Keep your arms passive', 'Finish tall'],
    mistakes: ['Pulling with the arms', 'Squatting down instead of hinging'],
    related: ['kettlebell-swing', 'romanian-deadlift', 'hip-thrust'],
    variants: [
      v('cable', 'Pull-Through (Cable)', 'cable', 'Attach a rope to a low pulley, face away from the stack and step forward with the rope between your legs.', {
        aliases: ['Pull-through', 'Rope pull-through'],
      }),
      v('band', 'Pull-Through (Band)', 'band', 'Anchor a resistance band low behind you, face away and hold it between your legs.'),
    ],
  }),

  // ------------------------------------------------------------- glutes
  family({
    family: 'hip-thrust',
    primary: ['glutes'],
    secondary: ['hamstrings', 'quads', 'adductors'],
    pattern: 'hip_extension',
    mechanic: 'compound',
    level: 'beginner',
    repRange: [8, 12],
    restSec: 120,
    steps: [
      'Plant your feet hip-width apart so your shins are close to vertical at the top.',
      'Tuck your chin and drive through your heels to lift your hips until your torso is parallel to the floor.',
      'Squeeze your glutes at the top, then lower your hips under control.',
    ],
    cues: ['Keep your ribs down', 'Look forward, not up', 'Push through your heels', 'Pause at the top'],
    mistakes: ['Arching the lower back instead of extending the hips', 'Placing the feet too far away', 'Rushing the top position'],
    related: ['glute-bridge', 'back-extension', 'glute-kickback', 'romanian-deadlift'],
    variants: [
      v('barbell', 'Hip Thrust (Barbell)', 'barbell', 'Sit on the floor with your upper back against a bench and roll a padded barbell over your hips.', {
        aliases: ['Hip thrust', 'BB hip thrust'],
      }),
      v('smith', 'Hip Thrust (Smith Machine)', 'smith_machine', 'Place a bench beside the Smith machine, sit with your upper back on it and position the padded bar over your hips.', {
        aliases: ['Smith hip thrust'],
      }),
      v('machine', 'Hip Thrust (Plate-Loaded)', 'machine_plate', 'Sit in the hip thrust machine with the pad across your hips and your upper back on the back pad, then load the plates.', {
        aliases: ['Glute drive', 'Plate-loaded glute drive'],
      }),
      v('selectorized', 'Hip Thrust (Machine)', 'machine_selectorized', 'Sit in the selectorized hip thrust machine with the belt or pad across your hips and your upper back on the back pad, then set the pin.', {
        aliases: ['Selectorized hip thrust', 'Glute drive machine'],
      }),
      v('b-stance', 'B-Stance Hip Thrust (Barbell)', 'barbell', 'Set up as for a barbell hip thrust, then move one foot forward so only its heel touches the floor and the working foot stays flat.', {
        level: 'intermediate',
        unilateral: true,
        aliases: ['Kickstand hip thrust', 'Staggered-stance hip thrust'],
        cues: ['Keep about 80% of the effort on the flat foot'],
      }),
      v('dumbbell', 'Hip Thrust (Dumbbell)', 'dumbbell', 'Sit with your upper back against a bench and hold one dumbbell across your hips.', {
        loadType: 'total',
      }),
      v('bodyweight', 'Hip Thrust (Bodyweight)', 'bodyweight', 'Sit on the floor with your upper back against a bench and your feet flat.', {
        aliases: ['Unweighted hip thrust'],
        repRange: [12, 20],
        restSec: 60,
      }),
      v('single-leg', 'Single-Leg Hip Thrust', 'bodyweight', 'Sit with your upper back against a bench, plant one foot and lift the other knee toward your chest.', {
        level: 'intermediate',
        unilateral: true,
        secondary: ['hamstrings', 'abductors'],
        aliases: ['One-leg hip thrust'],
      }),
      v('band', 'Hip Thrust (Band)', 'band', 'Sit with your upper back against a bench and loop a resistance band across your hips, anchoring the ends under your hands or heavy dumbbells.', {
        repRange: [12, 20],
        restSec: 60,
      }),
    ],
  }),

  family({
    family: 'glute-bridge',
    primary: ['glutes'],
    secondary: ['hamstrings'],
    pattern: 'hip_extension',
    mechanic: 'compound',
    level: 'beginner',
    repRange: [10, 15],
    restSec: 60,
    steps: [
      'Lie on your back with your knees bent and feet flat about hip-width apart.',
      'Drive through your heels to lift your hips until your body forms a line from knees to shoulders.',
      'Squeeze your glutes at the top, then lower slowly.',
    ],
    cues: ['Keep your ribs down', 'Push through your heels', 'Pause at the top'],
    mistakes: ['Arching the lower back', 'Pushing through the toes'],
    related: ['hip-thrust', 'single-leg-glute-bridge', 'back-extension'],
    variants: [
      v('', 'Glute Bridge', 'bodyweight', 'Lie on a mat with your arms at your sides.', {
        aliases: ['Bridge', 'Hip bridge'],
      }),
      v('barbell', 'Glute Bridge (Barbell)', 'barbell', 'Lie on the floor and roll a padded barbell over your hips.', {
        repRange: [8, 12],
        restSec: 90,
      }),
      v('dumbbell', 'Glute Bridge (Dumbbell)', 'dumbbell', 'Lie on the floor and hold one dumbbell across your hips.', {
        loadType: 'total',
      }),
      v('band', 'Glute Bridge (Band)', 'band', 'Loop a mini band just above your knees and lie on a mat with your arms at your sides.', {
        secondary: ['hamstrings', 'abductors'],
        cues: ['Press your knees out against the band'],
      }),
      v('frog-pump', 'Frog Pump', 'bodyweight', 'Lie on your back, put the soles of your feet together and let your knees fall out to the sides, heels close to your glutes.', {
        ...HIGH_REP,
        secondary: ['adductors', 'abductors'],
        aliases: ['Frog bridge', 'Butterfly glute bridge'],
        steps: [
          'Keep the soles of your feet pressed together and your knees wide.',
          'Drive through the outside edges of your feet to lift your hips as high as you can, squeezing your glutes.',
          'Lower under control and repeat at a steady pace.',
        ],
      }),
      v('march', 'Glute Bridge March', 'bodyweight', 'Lie on a mat and lift into a glute bridge with your arms at your sides.', {
        aliases: ['Marching glute bridge', 'Bridge march'],
        category: 'rehab',
        secondary: ['hamstrings', 'abs'],
        steps: ['Hold your hips level at the top of the bridge.', 'Lift one foot a few inches off the floor without letting your hips drop or rotate.', 'Place it down and alternate sides.'],
      }),
    ],
  }),

  family({
    family: 'single-leg-glute-bridge',
    primary: ['glutes'],
    secondary: ['hamstrings', 'abductors'],
    pattern: 'hip_extension',
    mechanic: 'compound',
    level: 'beginner',
    unilateral: true,
    repRange: [10, 15],
    restSec: 60,
    steps: [
      'Lie on your back with one foot planted and the other leg straight or knee pulled in.',
      'Drive through your planted heel to lift your hips until they are level and in line with your knee.',
      'Lower slowly, finishing all reps before switching sides.',
    ],
    cues: ['Keep your hips level', 'Push through the heel', 'Squeeze at the top'],
    mistakes: ['Letting one hip drop', 'Arching the lower back'],
    related: ['glute-bridge', 'hip-thrust', 'single-leg-rdl'],
    variants: [
      v('', 'Single-Leg Glute Bridge', 'bodyweight', 'Lie on a mat with your arms at your sides.', {
        aliases: ['One-leg bridge'],
      }),
      v('elevated', 'Foot-Elevated Single-Leg Glute Bridge', 'bodyweight', 'Lie on a mat and place one heel on a bench or box.', {
        level: 'intermediate',
        secondary: ['hamstrings', 'abductors', 'abs'],
      }),
    ],
  }),

  family({
    family: 'glute-kickback',
    primary: ['glutes'],
    secondary: ['hamstrings'],
    pattern: 'hip_extension',
    mechanic: 'isolation',
    level: 'beginner',
    unilateral: true,
    ...ISOLATION,
    steps: ['Brace your midsection and keep your hips square.', 'Drive your working leg back by squeezing your glute until your hip is fully extended.', 'Return slowly without letting the weight pull you forward.'],
    cues: ['Do not arch your lower back to get more range', 'Squeeze at the end', 'Move slowly'],
    mistakes: ['Swinging the leg', 'Rotating the hips open'],
    related: ['hip-thrust', 'reverse-hyper', 'glute-bridge'],
    variants: [
      v('cable', 'Glute Kickback (Cable)', 'cable', 'Attach an ankle cuff to a low pulley, face the stack and hold the frame for support.', {
        aliases: ['Cable hip extension', 'Cable donkey kickback'],
      }),
      v('selectorized', 'Glute Kickback (Machine)', 'machine_selectorized', 'Set up on the glute kickback machine with your working foot or knee on the pad and your chest on the support, then set the pin.', {
        aliases: ['Glute kickback machine', 'Glute machine'],
      }),
      v(
        'plate-loaded',
        'Glute Kickback (Plate-Loaded)',
        'machine_plate',
        'Set up on the plate-loaded kickback machine with your forearms or chest on the support and your working foot on the platform or behind the roller, then load the plates.',
        {
          aliases: ['Plate-loaded glute kickback', 'Standing glute kickback machine'],
        },
      ),
      v('band', 'Glute Kickback (Band)', 'band', 'Loop a resistance band around your working foot and anchor it low in front of you, or kneel with the band around your feet.'),
      v('donkey-kick', 'Donkey Kick', 'bodyweight', 'Start on your hands and knees with your hands under your shoulders and knees under your hips.', {
        aliases: ['Quadruped kickback'],
        steps: ['Brace your midsection and keep your back flat.', 'Keeping the knee bent, lift one foot toward the ceiling by squeezing your glute.', 'Lower slowly and finish all reps before switching sides.'],
      }),
    ],
  }),

  // ---------------------------------------------------- knee extension / flexion
  family({
    family: 'leg-extension',
    primary: ['quads'],
    secondary: [],
    pattern: 'knee_extension',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    steps: ['Hold the handles and sit back fully into the seat.', 'Straighten your knees to lift the pad until your legs are fully extended.', 'Lower slowly until your knees are bent about 90 degrees or a little more.'],
    cues: ['Pause briefly at the top', 'Keep your hips on the seat', 'Control the lowering'],
    mistakes: ['Kicking the weight up with momentum', 'Lifting the hips off the seat'],
    related: ['sissy-squat', 'hack-squat', 'reverse-nordic'],
    variants: [
      v('', 'Leg Extension (Machine)', 'machine_selectorized', 'Adjust the back pad so your knees line up with the machine pivot and the shin pad sits just above your ankles, then set the pin.', {
        aliases: ['Leg extension machine', 'Quad extension'],
      }),
      v('single-leg', 'Single-Leg Leg Extension (Machine)', 'machine_selectorized', 'Set up on the leg extension machine as normal and work one leg at a time.', {
        unilateral: true,
        aliases: ['Single-leg extension', 'One-leg extension'],
      }),
      v('plate-loaded', 'Leg Extension (Plate-Loaded)', 'machine_plate', 'Adjust the back pad so your knees line up with the machine pivot and the shin pad sits just above your ankles, then load the plates.'),
      v('band', 'Seated Leg Extension (Band)', 'band', 'Sit on a bench, loop a resistance band around one ankle and anchor it behind the bench leg.', {
        unilateral: true,
        ...HIGH_REP,
      }),
    ],
  }),

  family({
    family: 'leg-curl',
    primary: ['hamstrings'],
    secondary: ['calves'],
    pattern: 'knee_flexion',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Hamstring curl'],
    steps: ['Hold the handles and keep your hips pressed down into the pad or seat.', 'Curl your heels toward your glutes as far as you can.', 'Return slowly until your knees are almost straight.'],
    cues: ['Point your toes up toward your shins', 'Pause at the fully curled position', 'Control the lowering'],
    mistakes: ['Lifting the hips to swing the weight', 'Cutting the range short at either end'],
    related: ['nordic-curl', 'romanian-deadlift', 'glute-ham-raise'],
    variants: [
      v('seated', 'Seated Leg Curl (Machine)', 'machine_selectorized', 'Adjust the back pad so your knees line up with the machine pivot, lower the thigh pad onto your legs and set the pin.', {
        aliases: ['Seated hamstring curl'],
      }),
      v('lying', 'Lying Leg Curl (Machine)', 'machine_selectorized', 'Lie face down with your knees just off the end of the pad and the roller just above your heels, then set the pin.', {
        aliases: ['Prone leg curl', 'Lying hamstring curl'],
      }),
      v('single-leg-seated', 'Single-Leg Seated Leg Curl (Machine)', 'machine_selectorized', 'Set up on the seated leg curl machine as normal and work one leg at a time.', {
        unilateral: true,
      }),
      v('standing', 'Standing Leg Curl (Machine)', 'machine_selectorized', 'Stand at the standing leg curl machine with the pad behind your working ankle and your thigh against the front pad, then set the pin.', {
        unilateral: true,
        aliases: ['Standing leg curl'],
      }),
      v('plate-loaded', 'Lying Leg Curl (Plate-Loaded)', 'machine_plate', 'Lie face down on the plate-loaded leg curl with your knees just off the pad and the roller above your heels, then load the plates.'),
      v('seated-plate-loaded', 'Seated Leg Curl (Plate-Loaded)', 'machine_plate', 'Sit in the plate-loaded seated leg curl with your knees lined up with the pivot and the thigh pad locked down, then load the plates.', {
        aliases: ['Plate-loaded seated hamstring curl'],
      }),
      v(
        'kneeling',
        'Kneeling Leg Curl (Machine)',
        'machine_selectorized',
        'Kneel on the kneeling leg curl machine with your forearms on the pads, your working knee on the knee pad and the roller just above your heel, then set the pin.',
        {
          unilateral: true,
          aliases: ['Kneeling hamstring curl', 'Single-leg kneeling leg curl'],
        },
      ),
      v('dumbbell', 'Lying Leg Curl (Dumbbell)', 'dumbbell', 'Lie face down on a flat bench and have a partner place a dumbbell between your feet.', {
        loadType: 'total',
        cues: ['Use a light dumbbell and squeeze it firmly with your feet'],
      }),
      v('cable', 'Standing Leg Curl (Cable)', 'cable', 'Attach an ankle cuff to a low pulley, face the stack and hold the frame.', {
        unilateral: true,
      }),
      v('band', 'Lying Leg Curl (Band)', 'band', 'Anchor a resistance band low in front of you, lie face down and loop it around your ankles.', {
        ...HIGH_REP,
      }),
      v('stability-ball', 'Leg Curl (Stability Ball)', 'other', 'Lie on your back with your heels on a stability ball and your arms on the floor.', {
        metric: 'reps_only',
        secondary: ['glutes', 'calves'],
        aliases: ['Swiss ball hamstring curl', 'Ball leg curl'],
        steps: [
          'Lift your hips so your body forms a straight line from shoulders to heels.',
          'Curl the ball toward you by bending your knees, keeping your hips up.',
          'Roll the ball back out slowly until your legs are straight.',
        ],
      }),
    ],
  }),

  family({
    family: 'nordic-curl',
    primary: ['hamstrings'],
    secondary: ['glutes', 'calves'],
    pattern: 'knee_flexion',
    mechanic: 'isolation',
    category: 'strength',
    level: 'advanced',
    repRange: [3, 8],
    restSec: 120,
    aliases: ['Nordic hamstring curl', 'Nordics'],
    steps: [
      'Keep your hips straight so your body forms a line from knees to head.',
      'Lean forward slowly, resisting with your hamstrings for as long as you can.',
      'Catch yourself with your hands when needed and push back up to the start.',
    ],
    cues: ['Squeeze your glutes to keep your hips extended', 'Lower as slowly as possible', 'Use a mat under your knees'],
    mistakes: ['Bending at the hips to shorten the lever', 'Dropping quickly without resisting'],
    related: ['leg-curl', 'glute-ham-raise', 'romanian-deadlift'],
    variants: [
      v('', 'Nordic Curl', 'bodyweight', "Kneel on a pad with your ankles anchored under a bar, bench or a partner's hands.", {
        aliases: ['Bodyweight Nordic curl'],
      }),
      v('eccentric', 'Eccentric Nordic Curl', 'bodyweight', 'Kneel on a pad with your ankles securely anchored.', {
        category: 'rehab',
        level: 'intermediate',
        repRange: [3, 6],
        aliases: ['Nordic negative'],
        steps: ['Lower your body forward as slowly as you can while keeping your hips straight.', 'Catch yourself on your hands at the bottom.', 'Use your hands to push back to the start instead of pulling up.'],
      }),
      v('band-assisted', 'Nordic Curl (Band-Assisted)', 'band', 'Anchor a strong resistance band high behind you and loop it around your chest, then kneel with your ankles anchored.', {
        category: 'rehab',
        level: 'intermediate',
        metric: 'weight_reps',
        loadType: 'assisted',
        repRange: [4, 8],
      }),
      v('partial', 'Partial-Range Nordic Curl', 'bodyweight', 'Kneel on a pad with your ankles anchored and place a box or bench in front of you to limit how far you lower.', {
        aliases: ['Partial Nordic', 'Short-range Nordic curl'],
        category: 'rehab',
        level: 'beginner',
        repRange: [5, 8],
        cues: ['Lower the box over time as you get stronger'],
      }),
    ],
  }),

  family({
    family: 'glute-ham-raise',
    primary: ['hamstrings', 'glutes'],
    secondary: ['calves', 'lower_back'],
    pattern: 'knee_flexion',
    mechanic: 'compound',
    level: 'advanced',
    metric: 'reps_only',
    repRange: [5, 10],
    restSec: 120,
    aliases: ['GHR'],
    steps: [
      'Start with your torso upright or in line with your thighs.',
      'Lower your torso forward under control until your body is parallel to the floor.',
      'Pull yourself back up by driving your knees into the pad and curling your heels into the plate.',
    ],
    cues: ['Keep your hips straight', 'Squeeze your glutes', 'Use your arms to help if needed'],
    mistakes: ['Bending at the hips', 'Dropping without control'],
    related: ['nordic-curl', 'leg-curl', 'back-extension'],
    variants: [
      v('', 'Glute-Ham Raise', 'other', 'Adjust the glute-ham developer so your knees sit just behind the pad and lock your feet against the plate.', {
        aliases: ['Glute ham raise'],
      }),
    ],
  }),

  family({
    family: 'reverse-nordic',
    primary: ['quads'],
    secondary: ['hip_flexors', 'abs'],
    pattern: 'knee_extension',
    mechanic: 'isolation',
    category: 'calisthenics',
    repRange: [6, 12],
    restSec: 75,
    steps: ['Keep your hips straight so your body forms a line from knees to head.', 'Lean back slowly as far as you can control while keeping that line.', 'Pull yourself back upright with your quads.'],
    cues: ['Squeeze your glutes', 'Start with a small range', 'Keep your chin tucked'],
    mistakes: ['Bending at the hips', 'Leaning back further than you can control'],
    related: ['sissy-squat', 'leg-extension'],
    variants: [
      v('', 'Reverse Nordic', 'bodyweight', 'Kneel on a pad with your knees hip-width apart and your shins flat on the floor.', {
        aliases: ['Reverse Nordic curl'],
      }),
      v('band-assisted', 'Reverse Nordic (Band-Assisted)', 'band', 'Anchor a resistance band in front of you at chest height, hold it with both hands and kneel on a pad.', {
        aliases: ['Assisted reverse Nordic'],
        level: 'beginner',
        metric: 'weight_reps',
        loadType: 'assisted',
      }),
    ],
  }),

  // ---------------------------------------------------- adduction / abduction
  family({
    family: 'hip-adduction',
    primary: ['adductors'],
    secondary: [],
    pattern: 'hip_adduction',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Adductor'],
    steps: ['Keep your torso tall and your midsection braced.', 'Squeeze your legs together against the resistance.', 'Return slowly to the start position.'],
    cues: ['Pause when your legs meet', 'Control the stretch', 'Keep your torso still'],
    mistakes: ['Letting the weight snap the legs apart', 'Leaning forward to cheat'],
    related: ['copenhagen-plank', 'lateral-lunge', 'sumo-squat'],
    variants: [
      v('selectorized', 'Hip Adduction (Machine)', 'machine_selectorized', 'Sit in the adduction machine with the pads on the inside of your knees, set the starting width to a comfortable stretch and set the pin.', {
        aliases: ['Adductor machine', 'Inner thigh machine', 'Seated hip adduction'],
      }),
      v('cable', 'Standing Hip Adduction (Cable)', 'cable', 'Attach an ankle cuff to a low pulley, stand side-on to the stack with the cuff on your near ankle and hold the frame.', {
        unilateral: true,
        aliases: ['Cable adduction'],
      }),
      v('band', 'Hip Adduction (Band)', 'band', 'Anchor a resistance band low beside you and loop it around the ankle of your near leg.', {
        unilateral: true,
        ...HIGH_REP,
      }),
      v('side-lying', 'Side-Lying Hip Adduction', 'bodyweight', 'Lie on your side with your bottom leg straight and your top foot planted in front of your bottom knee.', {
        unilateral: true,
        ...HIGH_REP,
        steps: ['Keep your hips stacked and your bottom leg straight.', 'Lift your bottom leg a few inches off the floor by squeezing your inner thigh.', 'Lower slowly and finish all reps before switching sides.'],
      }),
    ],
  }),

  family({
    family: 'hip-abduction',
    primary: ['abductors'],
    secondary: ['glutes'],
    pattern: 'hip_abduction',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Abductor'],
    steps: ['Sit or stand tall with your midsection braced.', 'Push your legs out against the resistance as far as you comfortably can.', 'Return slowly to the start position.'],
    cues: ['Pause at the widest point', 'Move slowly', 'Keep your torso still'],
    mistakes: ['Swinging the legs', 'Using a short, bouncing range'],
    related: ['clamshell', 'lateral-band-walk', 'glute-kickback'],
    variants: [
      v('selectorized', 'Hip Abduction (Machine)', 'machine_selectorized', 'Sit in the abduction machine with the pads on the outside of your knees and set the pin.', {
        aliases: ['Abductor machine', 'Outer thigh machine', 'Seated hip abduction'],
      }),
      v('cable', 'Standing Hip Abduction (Cable)', 'cable', 'Attach an ankle cuff to a low pulley, stand side-on to the stack with the cuff on your far ankle and hold the frame.', {
        unilateral: true,
        aliases: ['Cable abduction'],
      }),
      v('band', 'Seated Hip Abduction (Band)', 'band', 'Sit on a bench with a mini band looped just above your knees.', {
        ...HIGH_REP,
        aliases: ['Banded seated abduction'],
      }),
      v('side-lying', 'Side-Lying Leg Raise', 'bodyweight', 'Lie on your side with your legs straight and stacked, head resting on your arm.', {
        unilateral: true,
        ...HIGH_REP,
        aliases: ['Side-lying hip abduction'],
        steps: ['Keep your hips stacked and your toes pointing forward.', 'Lift your top leg up toward the ceiling by squeezing the side of your hip.', 'Lower slowly and finish all reps before switching sides.'],
      }),
    ],
  }),

  // ------------------------------------------------------------------- calves
  family({
    family: 'standing-calf-raise',
    primary: ['calves'],
    secondary: [],
    pattern: 'calf_raise',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Calf raise', 'Standing calf raise'],
    steps: [
      'Stand tall with the balls of your feet on the edge of a step or platform and your knees straight but not locked.',
      'Lower your heels as far as you comfortably can to stretch your calves.',
      'Push up onto the balls of your feet as high as you can, then lower slowly.',
    ],
    cues: CALF_CUES,
    mistakes: CALF_MISTAKES,
    related: ['seated-calf-raise', 'leg-press-calf-raise', 'donkey-calf-raise'],
    variants: [
      v('selectorized', 'Standing Calf Raise (Machine)', 'machine_selectorized', 'Step under the shoulder pads of the standing calf raise machine with the balls of your feet on the platform edge, then set the pin.', {
        aliases: ['Standing calf raise machine', 'Machine calf raise'],
      }),
      v('plate-loaded', 'Standing Calf Raise (Plate-Loaded)', 'machine_plate', 'Step under the shoulder pads with the balls of your feet on the platform edge, then load the plates.'),
      v('smith', 'Standing Calf Raise (Smith Machine)', 'smith_machine', 'Place a step or plate under the Smith bar, unhook the bar across your upper back and stand with the balls of your feet on the edge.', {
        aliases: ['Smith calf raise'],
      }),
      v('barbell', 'Standing Calf Raise (Barbell)', 'barbell', 'Unrack a barbell across your upper back and stand with the balls of your feet on a sturdy plate or step.'),
      v('dumbbell', 'Standing Calf Raise (Dumbbell)', 'dumbbell', 'Hold a dumbbell in each hand and stand with the balls of your feet on a step.', {
        aliases: ['DB calf raise'],
      }),
      v('dumbbell-single-leg', 'Single-Leg Calf Raise (Dumbbell)', 'dumbbell', 'Hold a dumbbell in one hand and the wall or a rail with the other, standing on one foot on a step.', {
        unilateral: true,
      }),
      v('bodyweight', 'Standing Calf Raise (Bodyweight)', 'bodyweight', 'Stand on a step with the balls of your feet on the edge, holding a rail or wall for balance.', {
        ...HIGH_REP,
      }),
      v('single-leg', 'Single-Leg Calf Raise', 'bodyweight', 'Stand on one foot on the edge of a step, holding a rail or wall for balance.', {
        unilateral: true,
        aliases: ['One-leg calf raise'],
      }),
    ],
  }),

  family({
    family: 'seated-calf-raise',
    primary: ['calves'],
    secondary: [],
    pattern: 'calf_raise',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    steps: [
      'Sit with your knees bent about 90 degrees and the balls of your feet on the platform edge.',
      'Lower your heels as far as you comfortably can.',
      'Push up onto the balls of your feet as high as you can, then lower slowly.',
    ],
    cues: CALF_CUES,
    mistakes: CALF_MISTAKES,
    related: ['standing-calf-raise', 'leg-press-calf-raise'],
    variants: [
      v('plate-loaded', 'Seated Calf Raise (Plate-Loaded)', 'machine_plate', 'Sit in the seated calf raise machine with the pad snug on your lower thighs and load the plates.', {
        aliases: ['Seated calf raise', 'Seated calf machine'],
      }),
      v('selectorized', 'Seated Calf Raise (Machine)', 'machine_selectorized', 'Sit in the seated calf machine with the pad snug on your lower thighs and set the pin.'),
      v('dumbbell', 'Seated Calf Raise (Dumbbell)', 'dumbbell', 'Sit on a bench with the balls of your feet on a plate or step and rest a dumbbell on each knee.', {
        aliases: ['DB seated calf raise'],
      }),
      v('smith', 'Seated Calf Raise (Smith Machine)', 'smith_machine', 'Place a bench under the Smith bar and a step under your feet, then set the padded bar across your lower thighs.'),
    ],
  }),

  family({
    family: 'leg-press-calf-raise',
    primary: ['calves'],
    secondary: [],
    pattern: 'calf_raise',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Calf press'],
    steps: [
      'Keep your legs almost straight with the balls of your feet on the lower edge of the platform.',
      'Let the platform bring your toes back toward you to stretch your calves.',
      'Press through the balls of your feet to extend your ankles fully, then return slowly.',
    ],
    cues: ['Keep the safety catches within reach', 'Do not bend your knees to move the weight', 'Pause in the stretch'],
    mistakes: ['Letting your feet slip off the platform', 'Bouncing at the bottom'],
    related: ['standing-calf-raise', 'seated-calf-raise'],
    variants: [
      v('45-degree', 'Leg Press Calf Raise (Plate-Loaded)', 'machine_plate', 'Sit in the 45-degree leg press, press the platform up and place the balls of your feet on its lower edge.', {
        aliases: ['45-degree leg press calf raise'],
      }),
      v('horizontal', 'Horizontal Leg Press Calf Raise (Machine)', 'machine_selectorized', 'Sit in the horizontal leg press with the balls of your feet on the lower edge of the platform and set the pin.', {
        aliases: ['Seated leg press calf press', 'Horizontal calf press'],
      }),
      v(
        'hack-squat',
        'Hack Squat Calf Raise (Plate-Loaded)',
        'machine_plate',
        'Stand in the hack squat machine facing the pads or facing away, with the balls of your feet on the lower edge of the platform, and release the safeties.',
        {
          aliases: ['Hack squat machine calf raise', 'Hack calf raise'],
          steps: [
            'Keep your legs almost straight and let your heels drop below the platform edge to stretch your calves.',
            'Press up through the balls of your feet as high as you can.',
            'Pause, then lower slowly back into the stretch.',
          ],
        },
      ),
    ],
  }),

  family({
    family: 'donkey-calf-raise',
    primary: ['calves'],
    secondary: [],
    pattern: 'calf_raise',
    mechanic: 'isolation',
    ...ISOLATION,
    steps: [
      'Hinge forward at the hips with your legs nearly straight and the balls of your feet on the edge.',
      'Lower your heels as far as you comfortably can.',
      'Push up as high as you can onto the balls of your feet, then lower slowly.',
    ],
    cues: CALF_CUES,
    mistakes: CALF_MISTAKES,
    related: ['standing-calf-raise', 'leg-press-calf-raise'],
    variants: [
      v('machine', 'Donkey Calf Raise (Plate-Loaded)', 'machine_plate', 'Position yourself in the donkey calf machine with the pad across your lower back and hips and load the plates.', {
        aliases: ['Donkey calf raise', 'Donkey calf machine'],
      }),
      v('smith', 'Donkey Calf Raise (Smith Machine)', 'smith_machine', 'Place a step under the Smith bar, set the padded bar across your hips and hinge forward to hold a bench in front of you.'),
    ],
  }),

  family({
    family: 'tibialis-raise',
    primary: ['calves'],
    secondary: [],
    pattern: 'other',
    mechanic: 'isolation',
    level: 'beginner',
    ...HIGH_REP,
    aliases: ['Tib raise', 'Shin raise'],
    steps: ['Keep your legs straight and your heels on the floor.', 'Pull your toes up toward your shins as high as you can.', 'Lower your toes slowly back down.'],
    cues: ['Squeeze the front of your shins at the top', 'Move slowly', 'Keep your knees straight'],
    mistakes: ['Bouncing the toes off the floor', 'Bending the knees to cheat'],
    related: ['standing-calf-raise', 'ankle-band-exercise'],
    variants: [
      v('', 'Tibialis Raise', 'bodyweight', 'Lean your back against a wall with your heels about a foot in front of it.', {
        aliases: ['Wall tibialis raise'],
      }),
      v('tib-bar', 'Tibialis Raise (Tib Bar)', 'other', 'Sit on a bench with a loaded tib bar hooked over the tops of your feet.', {
        metric: 'weight_reps',
        aliases: ['Tibialis bar raise'],
      }),
    ],
  }),
];
