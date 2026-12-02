import { family, HIGH_REP, ISOLATION, v, type FamilySpec } from './builder';

const CURL_CUES = [
  'Keep your elbows pinned near your sides',
  'Squeeze your biceps at the top',
  'Lower the weight slower than you lift it',
];

const CURL_MISTAKES = [
  'Swinging the torso to lift the weight',
  'Letting the elbows drift forward',
  'Cutting the lowering phase short',
];

const CURL_STEPS = [
  'Stand tall with your arms straight and your elbows close to your sides.',
  'Curl the weight up by bending your elbows until your forearms are close to vertical.',
  'Lower it slowly until your arms are straight again.',
];

const TRICEPS_CUES = [
  'Keep your upper arms still',
  'Fully straighten your elbows at the end of each rep',
  'Control the weight on the way back',
];

const TRICEPS_MISTAKES = [
  'Moving the shoulders to help the weight up',
  'Letting the elbows flare wide',
  'Using a partial range of motion',
];

export const ARMS: FamilySpec[] = [
  // --------------------------------------------------------------------- biceps
  family({
    family: 'biceps-curl',
    primary: ['biceps'],
    secondary: ['forearms'],
    pattern: 'elbow_flexion',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Bicep curl', 'Biceps curl'],
    steps: CURL_STEPS,
    cues: CURL_CUES,
    mistakes: CURL_MISTAKES,
    related: ['hammer-curl', 'preacher-curl', 'incline-curl', 'chin-up'],
    variants: [
      v('barbell', 'Barbell Curl', 'barbell', 'Hold a barbell with an underhand grip about shoulder-width apart, arms hanging in front of your thighs.', {
        repRange: [8, 12],
        aliases: ['BB curl', 'Standing barbell curl'],
      }),
      v('ez-bar', 'EZ-Bar Curl', 'ez_bar', 'Hold an EZ bar on the angled grips with your palms facing forward, arms hanging in front of your thighs.', {
        repRange: [8, 12],
        aliases: ['EZ curl', 'Curl bar curl'],
      }),
      v('dumbbell', 'Dumbbell Curl', 'dumbbell', 'Stand holding a dumbbell in each hand at your sides with your palms facing forward.', {
        aliases: ['DB curl', 'Standing dumbbell curl'],
      }),
      v('dumbbell-alternating', 'Alternating Dumbbell Curl', 'dumbbell', 'Stand holding a dumbbell in each hand at your sides with your palms facing in.', {
        unilateral: true,
        aliases: ['Alternate DB curl'],
        steps: [
          'Curl one dumbbell up while turning your palm to face your shoulder.',
          'Lower it slowly until your arm is straight.',
          'Repeat with the other arm, alternating each rep.',
        ],
      }),
      v('dumbbell-seated', 'Seated Dumbbell Curl', 'dumbbell', 'Sit on the end of a bench with your back tall and a dumbbell in each hand at your sides.', {
        aliases: ['Seated DB curl'],
      }),
      v('cable', 'Cable Curl', 'cable', 'Attach a straight or EZ bar to a low pulley and hold it underhand about shoulder-width apart.', {
        aliases: ['Straight-bar cable curl'],
      }),
      v('cable-single-arm', 'Single-Arm Cable Curl', 'cable', 'Attach a single handle to a low pulley and hold it in one hand with your palm facing forward.', {
        unilateral: true,
        aliases: ['One-arm cable curl'],
      }),
      v('kettlebell', 'Kettlebell Curl', 'kettlebell', 'Hold a kettlebell by the horns or a kettlebell in each hand by the handle, arms hanging in front of you.', {
        aliases: ['KB curl'],
      }),
      v('band', 'Band Curl', 'band', 'Stand on the middle of a resistance band and hold an end in each hand with your palms facing forward.', {
        ...HIGH_REP,
        aliases: ['Resistance band curl'],
      }),
      v('selectorized', 'Selectorized Machine Curl', 'machine_selectorized', 'Adjust the seat so your upper arms rest flat on the pad with your elbows lined up with the machine pivot, then set the pin.', {
        aliases: ['Machine curl', 'Biceps curl machine'],
        steps: [
          'Grip the handles with your arms extended and your chest against the pad.',
          'Curl the handles up until your biceps are fully contracted.',
          'Lower slowly until your arms are nearly straight.',
        ],
      }),
      v('mts', 'MTS Biceps Curl', 'mts', 'Adjust the seat so your upper arms rest flat on the pad with your elbows lined up with the machine pivot, then set your working load.', {
        aliases: ['MTS curl'],
        steps: [
          'Grip the handles with your arms extended and your chest against the pad.',
          'Curl the handles up until your biceps are fully contracted.',
          'Lower slowly until your arms are nearly straight.',
        ],
      }),
    ],
  }),

  family({
    family: 'hammer-curl',
    primary: ['biceps', 'forearms'],
    secondary: [],
    pattern: 'elbow_flexion',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    steps: [
      'Stand tall with your palms facing each other and elbows close to your sides.',
      'Curl the weight up while keeping your palms facing in.',
      'Lower slowly until your arms are straight.',
    ],
    cues: ['Keep your thumbs pointing up', ...CURL_CUES.slice(0, 2)],
    mistakes: CURL_MISTAKES,
    related: ['biceps-curl', 'reverse-curl', 'preacher-curl'],
    variants: [
      v('dumbbell', 'Dumbbell Hammer Curl', 'dumbbell', 'Hold a dumbbell in each hand at your sides with your palms facing your thighs.', {
        aliases: ['Hammer curl', 'Neutral-grip curl'],
      }),
      v('cross-body', 'Cross-Body Hammer Curl', 'dumbbell', 'Hold a dumbbell in each hand at your sides with your palms facing your thighs.', {
        unilateral: true,
        aliases: ['Pinwheel curl'],
        steps: [
          'Curl one dumbbell up and across your body toward the opposite shoulder, palm facing in.',
          'Lower it slowly back to your side.',
          'Alternate arms each rep.',
        ],
      }),
      v('cable-rope', 'Cable Rope Hammer Curl', 'cable', 'Attach a rope to a low pulley and hold one end in each hand with your palms facing each other.', {
        aliases: ['Rope hammer curl'],
      }),
      v('band', 'Band Hammer Curl', 'band', 'Stand on the middle of a resistance band and hold an end in each hand with your palms facing in.', {
        ...HIGH_REP,
      }),
    ],
  }),

  family({
    family: 'incline-curl',
    primary: ['biceps'],
    secondary: ['forearms'],
    pattern: 'elbow_flexion',
    mechanic: 'isolation',
    ...ISOLATION,
    steps: [
      'Let your arms hang straight down behind your torso so you feel a stretch in your biceps.',
      'Curl the weight up without letting your elbows move forward.',
      'Lower slowly back to the full stretch.',
    ],
    cues: ['Keep your head and back on the bench', 'Start each rep from a full stretch', 'Squeeze at the top'],
    mistakes: ['Bringing the elbows forward to shorten the movement', 'Using a weight too heavy to control in the stretch'],
    related: ['biceps-curl', 'bayesian-curl', 'preacher-curl'],
    variants: [
      v('dumbbell', 'Incline Dumbbell Curl', 'dumbbell', 'Set a bench to about 45 to 60 degrees and lie back holding a dumbbell in each hand with your palms facing forward.', {
        aliases: ['Incline curl', 'Incline DB curl'],
      }),
      v('dumbbell-hammer', 'Incline Dumbbell Hammer Curl', 'dumbbell', 'Set a bench to about 45 to 60 degrees and lie back holding a dumbbell in each hand with your palms facing in.', {
        primary: ['biceps', 'forearms'],
        secondary: [],
      }),
      v('cable', 'Incline Cable Curl', 'cable', 'Place an incline bench in front of two low pulleys, facing away from them, and lie back holding a handle in each hand.', {
        aliases: ['Incline bench cable curl'],
      }),
    ],
  }),

  family({
    family: 'preacher-curl',
    primary: ['biceps'],
    secondary: ['forearms'],
    pattern: 'elbow_flexion',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Scott curl'],
    steps: [
      'Rest the backs of your upper arms flat on the pad with your armpits close to the top of it.',
      'Curl the weight up until your forearms are close to vertical.',
      'Lower slowly until your arms are almost straight, without dropping the weight at the bottom.',
    ],
    cues: ['Keep your upper arms on the pad', 'Control the bottom of each rep', 'Squeeze at the top'],
    mistakes: ['Lifting the elbows off the pad', 'Letting the weight drop into a locked-out bottom position', 'Leaning back to finish the rep'],
    related: ['biceps-curl', 'spider-curl', 'concentration-curl'],
    variants: [
      v('ez-bar', 'EZ-Bar Preacher Curl', 'ez_bar', 'Sit at a preacher bench with the pad set so your armpits rest near its top, and hold an EZ bar on the angled grips.', {
        aliases: ['EZ preacher curl'],
      }),
      v('barbell', 'Barbell Preacher Curl', 'barbell', 'Sit at a preacher bench with the pad set so your armpits rest near its top, and hold a straight bar underhand.'),
      v('dumbbell', 'Single-Arm Dumbbell Preacher Curl', 'dumbbell', 'Sit or stand at a preacher bench and rest one arm on the pad holding a dumbbell with your palm facing up.', {
        unilateral: true,
        aliases: ['Dumbbell preacher curl'],
      }),
      v('cable', 'Cable Preacher Curl', 'cable', 'Place a preacher bench in front of a low pulley with a straight or EZ bar attached and rest your arms on the pad.'),
      v('plate-loaded', 'Plate-Loaded Preacher Curl', 'machine_plate', 'Adjust the seat so your upper arms rest flat on the pad with your elbows lined up with the machine pivot, then load the same plates on each side.', {
        aliases: ['Preacher curl machine'],
      }),
    ],
  }),

  family({
    family: 'spider-curl',
    primary: ['biceps'],
    secondary: ['forearms'],
    pattern: 'elbow_flexion',
    mechanic: 'isolation',
    ...ISOLATION,
    steps: [
      'Let your arms hang straight down toward the floor in front of the bench.',
      'Curl the weight up as high as you can without moving your upper arms.',
      'Lower slowly until your arms are straight.',
    ],
    cues: ['Keep your upper arms vertical', 'Squeeze hard at the top', 'Keep your chest on the pad'],
    mistakes: ['Swinging the arms forward', 'Lifting the chest off the bench'],
    related: ['preacher-curl', 'concentration-curl', 'biceps-curl'],
    variants: [
      v('dumbbell', 'Dumbbell Spider Curl', 'dumbbell', 'Lie face down on a bench set to about 45 degrees with a dumbbell in each hand hanging below you.', {
        aliases: ['Spider curl', 'Prone incline curl'],
      }),
      v('ez-bar', 'EZ-Bar Spider Curl', 'ez_bar', 'Lie face down on a bench set to about 45 degrees, or kneel against the vertical side of a preacher bench, holding an EZ bar below you.'),
    ],
  }),

  family({
    family: 'concentration-curl',
    primary: ['biceps'],
    secondary: ['forearms'],
    pattern: 'elbow_flexion',
    mechanic: 'isolation',
    level: 'beginner',
    unilateral: true,
    ...ISOLATION,
    steps: [
      'Let your working arm hang straight down with your upper arm braced.',
      'Curl the weight toward your shoulder without moving your upper arm.',
      'Lower slowly to full extension.',
    ],
    cues: ['Keep your upper arm still', 'Turn your little finger slightly up at the top', 'Move slowly'],
    mistakes: ['Using the shoulder to lift the weight', 'Rushing the lowering'],
    related: ['preacher-curl', 'spider-curl', 'biceps-curl'],
    variants: [
      v('dumbbell', 'Dumbbell Concentration Curl', 'dumbbell', 'Sit on the end of a bench with your legs apart and brace the back of your working arm against your inner thigh, holding a dumbbell.', {
        aliases: ['Concentration curl', 'Seated concentration curl'],
      }),
      v('cable', 'Cable Concentration Curl', 'cable', 'Sit or kneel beside a low pulley with a single handle and brace your working arm against your inner thigh.'),
    ],
  }),

  family({
    family: 'bayesian-curl',
    primary: ['biceps'],
    secondary: ['forearms'],
    pattern: 'elbow_flexion',
    mechanic: 'isolation',
    unilateral: true,
    ...ISOLATION,
    aliases: ['Behind-the-body cable curl'],
    steps: [
      'Let your working arm extend slightly behind your torso so you feel a stretch in your biceps.',
      'Curl the handle forward and up without letting your elbow drift in front of your body.',
      'Lower slowly back to the stretched position.',
    ],
    cues: ['Lean slightly forward', 'Keep your elbow back', 'Squeeze at the top'],
    mistakes: ['Letting the elbow swing forward', 'Rotating the torso toward the cable'],
    related: ['incline-curl', 'biceps-curl', 'high-cable-curl'],
    variants: [
      v('cable', 'Bayesian Cable Curl', 'cable', 'Set a pulley low, attach a single handle and stand facing away from the stack in a split stance, holding the handle behind you.', {
        aliases: ['Bayesian curl'],
      }),
      v('band', 'Bayesian Band Curl', 'band', 'Anchor a resistance band low behind you and step forward into a split stance holding the handle in one hand.'),
    ],
  }),

  family({
    family: 'high-cable-curl',
    primary: ['biceps'],
    secondary: ['forearms'],
    pattern: 'elbow_flexion',
    mechanic: 'isolation',
    ...ISOLATION,
    aliases: ['Overhead cable curl'],
    steps: [
      'Raise your arms out to the sides at about shoulder height with your palms facing up.',
      'Curl the handles toward your ears while keeping your upper arms still.',
      'Straighten your arms slowly back to the start.',
    ],
    cues: ['Keep your elbows at shoulder height', 'Squeeze at the end', 'Keep your torso tall'],
    mistakes: ['Dropping the elbows as you curl', 'Leaning toward one side'],
    related: ['bayesian-curl', 'biceps-curl'],
    variants: [
      v('cable', 'High Cable Curl', 'cable', 'Set two pulleys at about shoulder height, stand between them and hold a handle in each hand.', {
        aliases: ['Double biceps cable curl'],
      }),
      v('cable-single-arm', 'Single-Arm High Cable Curl', 'cable', 'Set a pulley at about shoulder height, stand side-on to it and hold the handle in your near hand.', {
        unilateral: true,
      }),
    ],
  }),

  family({
    family: 'drag-curl',
    primary: ['biceps'],
    secondary: ['forearms', 'rear_delts'],
    pattern: 'elbow_flexion',
    mechanic: 'isolation',
    ...ISOLATION,
    steps: [
      'Keep the bar in contact with your body throughout the rep.',
      'Curl the bar up your torso by pulling your elbows back behind you.',
      'Lower it along the same path until your arms are straight.',
    ],
    cues: ['Drag the bar up your body', 'Let the elbows travel back', 'Keep your shoulders down'],
    mistakes: ['Letting the bar move away from the body', 'Shrugging the shoulders'],
    related: ['biceps-curl', 'preacher-curl'],
    variants: [
      v('barbell', 'Barbell Drag Curl', 'barbell', 'Hold a barbell underhand about shoulder-width apart, resting against your thighs.', {
        aliases: ['Drag curl'],
      }),
      v('ez-bar', 'EZ-Bar Drag Curl', 'ez_bar', 'Hold an EZ bar on the angled grips, resting against your thighs.'),
    ],
  }),

  family({
    family: 'reverse-curl',
    primary: ['forearms', 'biceps'],
    secondary: [],
    pattern: 'elbow_flexion',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Overhand curl'],
    steps: [
      'Hold the weight with an overhand grip, arms straight and elbows close to your sides.',
      'Curl the weight up while keeping your wrists straight.',
      'Lower it slowly to full extension.',
    ],
    cues: ['Keep your wrists in line with your forearms', 'Use a lighter weight than for regular curls', 'Control the lowering'],
    mistakes: ['Letting the wrists bend back', 'Swinging the weight'],
    related: ['hammer-curl', 'biceps-curl', 'reverse-wrist-curl'],
    variants: [
      v('barbell', 'Barbell Reverse Curl', 'barbell', 'Hold a barbell with an overhand grip about shoulder-width apart, arms hanging in front of your thighs.'),
      v('ez-bar', 'EZ-Bar Reverse Curl', 'ez_bar', 'Hold an EZ bar on the angled grips with an overhand grip.', {
        aliases: ['Reverse EZ curl'],
      }),
      v('dumbbell', 'Dumbbell Reverse Curl', 'dumbbell', 'Hold a dumbbell in each hand at your sides with your palms facing behind you.'),
      v('cable', 'Cable Reverse Curl', 'cable', 'Attach a straight bar to a low pulley and hold it with an overhand grip.'),
    ],
  }),

  family({
    family: 'zottman-curl',
    primary: ['biceps', 'forearms'],
    secondary: [],
    pattern: 'elbow_flexion',
    mechanic: 'isolation',
    ...ISOLATION,
    steps: [
      'Curl the dumbbells up with your palms facing up.',
      'At the top, rotate your palms to face down.',
      'Lower slowly with the overhand grip, then rotate back to palms up at the bottom.',
    ],
    cues: ['Lower slowly on the overhand part', 'Keep your elbows at your sides', 'Rotate only at the top and bottom'],
    mistakes: ['Rushing the lowering', 'Using a weight too heavy to lower overhand'],
    related: ['reverse-curl', 'biceps-curl', 'hammer-curl'],
    variants: [
      v('dumbbell', 'Dumbbell Zottman Curl', 'dumbbell', 'Stand holding a dumbbell in each hand at your sides with your palms facing forward.', {
        aliases: ['Zottman curl'],
      }),
    ],
  }),

  // -------------------------------------------------------------------- triceps
  family({
    family: 'triceps-pushdown',
    primary: ['triceps'],
    secondary: [],
    pattern: 'elbow_extension',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Tricep pushdown', 'Pressdown'],
    steps: [
      'Stand tall with your elbows tucked at your sides and your forearms angled up.',
      'Push the handle down until your arms are completely straight.',
      'Let it rise slowly until your forearms are just above parallel to the floor.',
    ],
    cues: TRICEPS_CUES,
    mistakes: ['Leaning over the handle to push with bodyweight', ...TRICEPS_MISTAKES.slice(0, 2)],
    related: ['overhead-triceps-extension', 'skull-crusher', 'triceps-kickback'],
    variants: [
      v('rope', 'Cable Rope Pushdown', 'cable', 'Attach a rope to a high pulley and hold one end in each hand.', {
        aliases: ['Rope pushdown', 'Triceps rope pushdown'],
        cues: ['Spread the rope ends apart at the bottom'],
      }),
      v('bar', 'Straight-Bar Pushdown', 'cable', 'Attach a short straight bar to a high pulley and grip it overhand about shoulder-width apart.', {
        aliases: ['Cable pushdown', 'Bar pushdown'],
      }),
      v('v-bar', 'V-Bar Pushdown', 'cable', 'Attach a V-bar to a high pulley and grip it with your thumbs on top.', {
        aliases: ['V-handle pushdown'],
      }),
      v('single-arm', 'Single-Arm Cable Pushdown', 'cable', 'Attach a single handle to a high pulley and hold it in one hand.', {
        unilateral: true,
        aliases: ['One-arm pushdown'],
      }),
      v('reverse-grip', 'Reverse-Grip Cable Pushdown', 'cable', 'Attach a straight bar to a high pulley and grip it underhand about shoulder-width apart.', {
        aliases: ['Underhand pushdown'],
      }),
      v('band', 'Band Triceps Pushdown', 'band', 'Anchor a resistance band high on a rack or door and hold it with both hands, elbows at your sides.', {
        ...HIGH_REP,
      }),
    ],
  }),

  family({
    family: 'overhead-triceps-extension',
    primary: ['triceps'],
    secondary: [],
    pattern: 'elbow_extension',
    mechanic: 'isolation',
    ...ISOLATION,
    aliases: ['Overhead extension', 'French press'],
    steps: [
      'Hold the weight overhead with your arms straight and your elbows pointing forward.',
      'Lower the weight behind your head by bending only at the elbows until you feel a deep stretch.',
      'Extend your elbows to return the weight overhead.',
    ],
    cues: ['Keep your ribs down so your back does not arch', ...TRICEPS_CUES],
    mistakes: ['Letting the elbows flare far apart', 'Arching the lower back', 'Cutting the stretch short'],
    related: ['triceps-pushdown', 'skull-crusher', 'triceps-extension-machine'],
    variants: [
      v('cable', 'Overhead Cable Triceps Extension', 'cable', 'Attach a rope to a low or mid pulley, face away from the stack in a split stance and hold the rope behind your head.', {
        aliases: ['Overhead rope extension', 'Cable overhead extension'],
      }),
      v('cable-single-arm', 'Single-Arm Overhead Cable Extension', 'cable', 'Attach a single handle to a low pulley, face away from the stack and hold it behind your head with one hand.', {
        unilateral: true,
      }),
      v('dumbbell', 'Dumbbell Overhead Triceps Extension', 'dumbbell', 'Sit on an upright bench and hold one dumbbell overhead with both hands cupped under the top plate.', {
        aliases: ['Seated dumbbell extension', 'DB overhead extension'],
      }),
      v('dumbbell-single-arm', 'Single-Arm Dumbbell Overhead Extension', 'dumbbell', 'Sit or stand tall holding one dumbbell overhead with your arm straight.', {
        unilateral: true,
      }),
      v('ez-bar', 'Seated EZ-Bar Overhead Extension', 'ez_bar', 'Sit on an upright bench and hold an EZ bar overhead on the narrow angled grips.', {
        aliases: ['EZ-bar French press'],
      }),
      v('band', 'Band Overhead Triceps Extension', 'band', 'Stand on one end of a resistance band and hold the other end behind your head with both hands.', {
        ...HIGH_REP,
      }),
    ],
  }),

  family({
    family: 'skull-crusher',
    primary: ['triceps'],
    secondary: [],
    pattern: 'elbow_extension',
    mechanic: 'isolation',
    ...ISOLATION,
    aliases: ['Lying triceps extension', 'Skull crusher'],
    steps: [
      'Lie on a flat bench holding the weight over your shoulders with straight arms.',
      'Bend your elbows to lower the weight toward your forehead or just behind your head.',
      'Straighten your elbows to press the weight back up.',
    ],
    cues: ['Tilt your upper arms slightly back toward your head', ...TRICEPS_CUES.slice(0, 2)],
    mistakes: ['Letting the elbows flare wide', 'Moving the upper arms like a pullover', 'Lowering too fast near the face'],
    related: ['overhead-triceps-extension', 'jm-press', 'triceps-pushdown', 'close-grip-bench-press'],
    variants: [
      v('ez-bar', 'EZ-Bar Skull Crusher', 'ez_bar', 'Lie on a flat bench and hold an EZ bar on the narrow angled grips over your shoulders.', {
        aliases: ['EZ skull crusher'],
      }),
      v('barbell', 'Barbell Skull Crusher', 'barbell', 'Lie on a flat bench and hold a barbell with a shoulder-width overhand grip over your shoulders.'),
      v('dumbbell', 'Dumbbell Skull Crusher', 'dumbbell', 'Lie on a flat bench holding a dumbbell in each hand over your shoulders with palms facing in.', {
        aliases: ['Dumbbell lying triceps extension'],
      }),
      v('cable', 'Lying Cable Triceps Extension', 'cable', 'Place a flat bench in front of a low pulley with a bar or rope attached and lie with your head toward the stack.', {
        aliases: ['Cable skull crusher'],
      }),
    ],
  }),

  family({
    family: 'jm-press',
    primary: ['triceps'],
    secondary: ['chest', 'front_delts'],
    pattern: 'elbow_extension',
    mechanic: 'compound',
    level: 'advanced',
    repRange: [6, 10],
    restSec: 120,
    steps: [
      'Lower the bar toward your upper chest or chin by bending your elbows and letting them drift slightly forward.',
      'Stop when your forearms meet your upper arms or the bar is a few inches above your chest.',
      'Press the bar back up by straightening your elbows.',
    ],
    cues: ['Keep your elbows pointing toward your feet', 'Use a grip just inside shoulder width', 'Control the bottom position'],
    mistakes: ['Turning it into a regular close-grip bench press', 'Using a load you cannot control near the face'],
    related: ['close-grip-bench-press', 'skull-crusher'],
    variants: [
      v('barbell', 'Barbell JM Press', 'barbell', 'Lie on a flat bench inside a rack and unrack the bar with a grip just inside shoulder width, using safeties or a spotter.', {
        aliases: ['JM press'],
      }),
      v('smith', 'Smith Machine JM Press', 'smith_machine', 'Place a flat bench under the Smith machine so the bar lowers toward your upper chest, then grip it just inside shoulder width.', {
        aliases: ['Smith JM press'],
      }),
    ],
  }),

  family({
    family: 'triceps-kickback',
    primary: ['triceps'],
    secondary: [],
    pattern: 'elbow_extension',
    mechanic: 'isolation',
    level: 'beginner',
    unilateral: true,
    ...HIGH_REP,
    steps: [
      'Hinge forward and lift your upper arm so it is parallel to your torso, elbow bent at about 90 degrees.',
      'Straighten your elbow until your arm is fully extended behind you.',
      'Bend your elbow slowly back to 90 degrees.',
    ],
    cues: ['Keep your upper arm still and high', 'Squeeze the triceps at full extension', 'Use a light load'],
    mistakes: ['Swinging the weight up', 'Letting the upper arm drop as you tire'],
    related: ['triceps-pushdown', 'overhead-triceps-extension'],
    variants: [
      v('dumbbell', 'Dumbbell Triceps Kickback', 'dumbbell', 'Place one hand and knee on a bench and hold a dumbbell in your other hand.', {
        aliases: ['Kickback', 'DB kickback'],
      }),
      v('cable', 'Cable Triceps Kickback', 'cable', 'Set a pulley low, attach a single handle or no handle and hinge forward holding the cable.', {
        aliases: ['Cable tricep kickback', 'Single-arm cable kickback'],
      }),
      v('band', 'Band Triceps Kickback', 'band', 'Anchor a resistance band low in front of you, hold it in one hand and hinge forward.'),
    ],
  }),

  family({
    family: 'triceps-extension-machine',
    primary: ['triceps'],
    secondary: [],
    pattern: 'elbow_extension',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    steps: [
      'Rest your upper arms on the pad and grip the handles with your elbows bent.',
      'Extend your elbows until your arms are straight.',
      'Return slowly until your elbows are bent to about 90 degrees or a little more.',
    ],
    cues: TRICEPS_CUES,
    mistakes: ['Lifting the elbows off the pad', 'Letting the weight stack crash between reps'],
    related: ['triceps-pushdown', 'dip', 'overhead-triceps-extension'],
    variants: [
      v('selectorized', 'Selectorized Machine Triceps Extension', 'machine_selectorized', 'Adjust the seat so your elbows line up with the machine pivot and your upper arms rest on the pad, then set the pin.', {
        aliases: ['Triceps extension machine', 'Machine triceps extension'],
      }),
      v('plate-loaded', 'Plate-Loaded Triceps Extension', 'machine_plate', 'Adjust the seat so your elbows line up with the machine pivot and your upper arms rest on the pad, then load the same plates on each side.'),
      v('mts', 'MTS Triceps Extension', 'mts', 'Adjust the seat so your elbows line up with the machine pivot and your upper arms rest on the pad, then set your working load.'),
    ],
  }),

  family({
    family: 'bench-dip',
    primary: ['triceps'],
    secondary: ['chest', 'front_delts'],
    pattern: 'decline_push',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'beginner',
    repRange: [10, 15],
    restSec: 75,
    steps: [
      'Slide your hips off the bench with your arms straight and shoulders pulled down.',
      'Bend your elbows to lower your hips until your upper arms are about parallel to the floor or slightly above.',
      'Press through your palms to straighten your arms.',
    ],
    cues: ['Keep your back close to the bench', 'Point your elbows straight back', 'Stop before your shoulders roll forward'],
    mistakes: ['Dropping too low and straining the front of the shoulders', 'Shrugging the shoulders up'],
    related: ['dip', 'triceps-pushdown', 'close-grip-bench-press'],
    variants: [
      v('', 'Bench Dip', 'bodyweight', 'Sit on the edge of a bench with your hands beside your hips, fingers forward, and walk your feet out with knees bent.', {
        aliases: ['Triceps bench dip', 'Chair dip'],
      }),
      v('feet-elevated', 'Feet-Elevated Bench Dip', 'bodyweight', 'Set two benches parallel, place your hands on one and your heels on the other with legs straight.', {
        aliases: ['Elevated bench dip', 'Feet-up bench dip'],
        level: 'intermediate',
      }),
      v('weighted', 'Weighted Bench Dip', 'bodyweight', 'Set up for a feet-elevated bench dip and have a partner place a plate on your thighs.', {
        aliases: ['Loaded bench dip'],
        level: 'intermediate',
        category: 'strength',
        metric: 'weight_reps',
        loadType: 'bodyweight_added',
        repRange: [8, 12],
      }),
    ],
  }),

  family({
    family: 'tate-press',
    primary: ['triceps'],
    secondary: ['chest'],
    pattern: 'elbow_extension',
    mechanic: 'isolation',
    level: 'intermediate',
    ...ISOLATION,
    steps: [
      'Hold the dumbbells over your chest with your palms facing your feet and the ends touching.',
      'Bend your elbows out to the sides to lower the dumbbells to your chest.',
      'Extend your elbows to press them back up.',
    ],
    cues: ['Keep the dumbbells touching', 'Point your elbows out to the sides', 'Move slowly'],
    mistakes: ['Using a weight that pulls the elbows down too fast', 'Pressing with the chest instead of the elbows'],
    related: ['skull-crusher', 'close-grip-bench-press'],
    variants: [
      v('dumbbell', 'Dumbbell Tate Press', 'dumbbell', 'Lie on a flat bench holding a dumbbell in each hand over your chest.', {
        aliases: ['Tate press', 'Elbows-out extension'],
      }),
    ],
  }),

  // ------------------------------------------------------------------- forearms
  family({
    family: 'wrist-curl',
    primary: ['forearms'],
    secondary: [],
    pattern: 'wrist',
    mechanic: 'isolation',
    level: 'beginner',
    ...HIGH_REP,
    steps: [
      'Rest your forearms on your thighs or a bench with your palms facing up and wrists just past the edge.',
      'Let the weight roll down toward your fingertips under control.',
      'Curl your wrists up as far as you can, then lower slowly.',
    ],
    cues: ['Move only at the wrists', 'Use a full range', 'Keep the reps slow'],
    mistakes: ['Lifting the forearms off the support', 'Using a load too heavy for a full range'],
    related: ['reverse-wrist-curl', 'wrist-roller', 'reverse-curl'],
    variants: [
      v('barbell', 'Barbell Wrist Curl', 'barbell', 'Sit on a bench holding a barbell underhand with your forearms resting on your thighs.'),
      v('dumbbell', 'Dumbbell Wrist Curl', 'dumbbell', 'Sit on a bench holding a dumbbell in each hand with your forearms resting on your thighs, palms up.', {
        aliases: ['DB wrist curl'],
      }),
      v('cable', 'Cable Wrist Curl', 'cable', 'Kneel or sit in front of a low pulley with a straight bar and rest your forearms on a bench, palms up.'),
      v('barbell-behind-back', 'Behind-the-Back Barbell Wrist Curl', 'barbell', 'Stand holding a barbell behind your thighs with an overhand grip, arms straight.', {
        steps: [
          'Let the bar roll down toward your fingertips under control.',
          'Curl the bar back into your palms and flex your wrists up behind you.',
          'Lower slowly and repeat.',
        ],
      }),
    ],
  }),

  family({
    family: 'reverse-wrist-curl',
    primary: ['forearms'],
    secondary: [],
    pattern: 'wrist',
    mechanic: 'isolation',
    level: 'beginner',
    ...HIGH_REP,
    aliases: ['Wrist extension'],
    steps: [
      'Rest your forearms on your thighs or a bench with your palms facing down and wrists just past the edge.',
      'Lower the weight by letting your wrists bend down.',
      'Lift the back of your hands up as far as you can, then lower slowly.',
    ],
    cues: ['Move only at the wrists', 'Use a light load', 'Pause at the top'],
    mistakes: ['Lifting the forearms off the support', 'Rushing the reps'],
    related: ['wrist-curl', 'reverse-curl', 'wrist-roller'],
    variants: [
      v('barbell', 'Barbell Reverse Wrist Curl', 'barbell', 'Sit on a bench holding a barbell overhand with your forearms resting on your thighs.'),
      v('dumbbell', 'Dumbbell Reverse Wrist Curl', 'dumbbell', 'Sit on a bench holding a dumbbell in each hand with your forearms resting on your thighs, palms down.'),
      v('cable', 'Cable Reverse Wrist Curl', 'cable', 'Kneel or sit in front of a low pulley with a straight bar and rest your forearms on a bench, palms down.'),
    ],
  }),

  family({
    family: 'wrist-roller',
    primary: ['forearms'],
    secondary: ['front_delts'],
    pattern: 'wrist',
    mechanic: 'isolation',
    ...ISOLATION,
    repRange: [2, 4],
    steps: [
      'Hold the roller with an overhand grip and your arms straight out in front at shoulder height.',
      'Roll the handle with alternating wrist turns until the weight reaches the top.',
      'Reverse the rolling to lower the weight slowly back to the floor.',
    ],
    cues: ['Keep your arms straight', 'Use small, quick wrist turns', 'Lower as slowly as you lift'],
    mistakes: ['Letting the arms drop toward the body', 'Letting the weight unspool quickly'],
    related: ['wrist-curl', 'reverse-wrist-curl'],
    variants: [
      v('', 'Wrist Roller', 'other', 'Attach a light plate to the cord of a wrist roller and stand tall holding the handle.', {
        aliases: ['Forearm roller'],
      }),
    ],
  }),

  family({
    family: 'grip-hold',
    primary: ['forearms'],
    secondary: [],
    pattern: 'other',
    mechanic: 'isolation',
    metric: 'weight_duration',
    ...ISOLATION,
    repRange: [1, 1],
    steps: [
      'Stand tall with your shoulders down and the weight hanging at your sides.',
      'Squeeze as hard as you can and hold for the planned time.',
      'Set the weight down under control before your grip fails completely.',
    ],
    cues: ['Keep your shoulders packed down', 'Breathe steadily', 'Chalk can help'],
    mistakes: ['Shrugging the shoulders', 'Dropping the weight onto your feet'],
    related: ['farmers-carry', 'dead-hang', 'wrist-roller'],
    variants: [
      v('plate-pinch', 'Plate Pinch Hold', 'other', 'Pinch two smooth plates together with the smooth sides facing out, one set in each hand.', {
        aliases: ['Plate pinch', 'Pinch grip hold'],
      }),
      v('barbell', 'Barbell Static Hold', 'barbell', 'Set a loaded barbell in a rack at mid-thigh height and grip it overhand or with straps off.', {
        aliases: ['Bar hold', 'Grip hold'],
      }),
      v('dumbbell', 'Dumbbell Static Hold', 'dumbbell', 'Pick up a heavy dumbbell in each hand with a neutral grip.', {
        aliases: ['DB hold'],
      }),
    ],
  }),

  family({
    family: 'hand-gripper',
    primary: ['forearms'],
    secondary: [],
    pattern: 'other',
    mechanic: 'isolation',
    level: 'beginner',
    metric: 'reps_only',
    unilateral: true,
    ...HIGH_REP,
    steps: [
      'Hold the gripper deep in your palm with your fingers around the lower handle.',
      'Squeeze the handles together until they touch or as far as you can.',
      'Release slowly and repeat.',
    ],
    cues: ['Squeeze fully each rep', 'Release under control', 'Keep your wrist straight'],
    mistakes: ['Using only partial squeezes', 'Training grip to exhaustion every day'],
    related: ['grip-hold', 'wrist-curl'],
    variants: [
      v('', 'Hand Gripper Squeeze', 'other', 'Choose a gripper you can close for the planned reps and set it in one hand.', {
        aliases: ['Gripper', 'Grip trainer'],
      }),
    ],
  }),

  // ------------------------------------------------------------------------ neck
  family({
    family: 'neck-flexion',
    primary: ['neck'],
    secondary: [],
    pattern: 'neck',
    mechanic: 'isolation',
    level: 'beginner',
    ...HIGH_REP,
    steps: [
      'Start with your chin slightly lifted and your neck relaxed.',
      'Tuck your chin and bring it toward your chest slowly.',
      'Return slowly to the start without throwing your head back.',
    ],
    cues: ['Move slowly in both directions', 'Use very light resistance at first', 'Keep your shoulders still'],
    mistakes: ['Jerking the head', 'Using too much load too soon'],
    related: ['neck-extension', 'neck-lateral-flexion'],
    variants: [
      v('plate', 'Lying Plate Neck Flexion', 'other', 'Lie on your back on a bench with your head off the end and hold a light plate on your forehead over a folded towel.', {
        aliases: ['Weighted neck curl'],
      }),
      v('band', 'Band Neck Flexion', 'band', 'Anchor a light resistance band behind you at head height and loop it around your forehead, stepping forward until there is tension.'),
      v('bodyweight', 'Supine Neck Flexion', 'bodyweight', 'Lie on your back on the floor or a bench with your head supported and arms at your sides.', {
        aliases: ['Neck curl'],
      }),
    ],
  }),

  family({
    family: 'neck-extension',
    primary: ['neck'],
    secondary: ['traps'],
    pattern: 'neck',
    mechanic: 'isolation',
    level: 'beginner',
    ...HIGH_REP,
    steps: [
      'Start with your chin slightly tucked toward your chest.',
      'Lift your head back until it is in line with your spine or slightly beyond.',
      'Lower slowly to the start.',
    ],
    cues: ['Move slowly', 'Keep the range comfortable', 'Keep your shoulders relaxed'],
    mistakes: ['Cranking the head far back', 'Using momentum'],
    related: ['neck-flexion', 'neck-lateral-flexion', 'shrug'],
    variants: [
      v('plate', 'Lying Plate Neck Extension', 'other', 'Lie face down on a bench with your head off the end and hold a light plate on the back of your head over a folded towel.', {
        aliases: ['Weighted neck extension'],
      }),
      v('harness', 'Neck Harness Extension', 'other', 'Put on a neck harness with a light plate attached, place your hands on your knees and hinge forward slightly.', {
        level: 'intermediate',
        aliases: ['Neck harness'],
      }),
      v('band', 'Band Neck Extension', 'band', 'Anchor a light resistance band in front of you at head height and loop it around the back of your head, stepping back until there is tension.'),
    ],
  }),

  family({
    family: 'neck-lateral-flexion',
    primary: ['neck'],
    secondary: ['traps'],
    pattern: 'neck',
    mechanic: 'isolation',
    level: 'beginner',
    unilateral: true,
    ...HIGH_REP,
    steps: [
      'Start with your head tilted slightly away from the working side.',
      'Bring your ear toward your shoulder on the working side without turning your head.',
      'Return slowly, then switch sides after the set.',
    ],
    cues: ['Keep your nose pointing forward', 'Move slowly', 'Keep your shoulders level'],
    mistakes: ['Shrugging the shoulder up to meet the ear', 'Rotating the head'],
    related: ['neck-flexion', 'neck-extension'],
    variants: [
      v('plate', 'Lying Plate Neck Side Raise', 'other', 'Lie on your side on a bench with your head off the end and hold a light plate on the side of your head over a folded towel.', {
        aliases: ['Weighted lateral neck flexion'],
      }),
      v('band', 'Band Neck Side Flexion', 'band', 'Anchor a light resistance band at head height beside you and loop it around the side of your head.'),
    ],
  }),

  family({
    family: 'neck-isometric',
    primary: ['neck'],
    secondary: ['traps'],
    pattern: 'neck',
    mechanic: 'isolation',
    level: 'beginner',
    metric: 'duration',
    ...HIGH_REP,
    repRange: [1, 1],
    restSec: 30,
    steps: [
      'Sit or stand tall with your head level and chin slightly tucked.',
      'Press your head gently into your hand without letting your head move, building up to moderate effort.',
      'Hold steadily for the planned time, then release slowly.',
    ],
    cues: ['Build pressure gradually', 'Keep breathing', 'Keep your head still'],
    mistakes: ['Pushing hard right away', 'Holding your breath'],
    related: ['neck-flexion', 'neck-extension', 'neck-lateral-flexion'],
    variants: [
      v('front', 'Front Neck Isometric Hold', 'bodyweight', 'Place the palm of one hand on your forehead.', {
        aliases: ['Neck flexion isometric', 'Front neck hold'],
      }),
      v('back', 'Rear Neck Isometric Hold', 'bodyweight', 'Clasp your hands behind your head.', {
        aliases: ['Neck extension isometric', 'Back neck hold'],
      }),
      v('side', 'Side Neck Isometric Hold', 'bodyweight', 'Place the palm of one hand against the side of your head above your ear.', {
        aliases: ['Lateral neck isometric', 'Side neck hold'],
        unilateral: true,
      }),
    ],
  }),
];
