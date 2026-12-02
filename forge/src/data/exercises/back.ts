import { COMPOUND, family, HEAVY, ISOLATION, MACHINE, machineSetup, v, type FamilySpec } from './builder';

const ROW_CUES = [
  'Lead with your elbows',
  'Squeeze your shoulder blades together at the end of each rep',
  'Keep your neck in line with your spine',
  'Control the weight on the way back',
];

const ROW_MISTAKES = [
  'Jerking the weight with the lower back',
  'Shrugging the shoulders up toward the ears',
  'Cutting the stretch short at the start of each rep',
];

const PULLDOWN_STEPS = [
  'Sit tall with a slight lean back and your chest lifted.',
  'Pull the handle down toward your upper chest by driving your elbows down and back.',
  'Let the handle rise slowly until your arms are straight and you feel a stretch in your lats.',
];

const PULL_UP_STEPS = [
  'Start from a full hang with your shoulders gently pulled down away from your ears.',
  'Pull yourself up by driving your elbows down until your chin clears the bar.',
  'Lower yourself under control to a full hang.',
];

const PULL_UP_CUES = [
  'Keep your ribs down and legs still',
  'Think about pulling your elbows to your back pockets',
  'Finish each rep with your chest close to the bar',
];

const PULL_UP_MISTAKES = ['Kicking or swinging to get over the bar', 'Stopping short of a full hang', 'Craning the neck to get the chin over the bar'];

export const BACK: FamilySpec[] = [
  family({
    family: 'bent-over-row',
    primary: ['lats', 'upper_back'],
    secondary: ['rear_delts', 'biceps', 'lower_back'],
    pattern: 'horizontal_pull',
    mechanic: 'compound',
    ...COMPOUND,
    aliases: ['Bent row', 'Bent-over row'],
    steps: [
      'Hinge at the hips until your torso is about 30 to 45 degrees above parallel, knees soft and back flat.',
      'Row the weight toward your lower ribs by driving your elbows back.',
      'Lower it under control until your arms are straight without letting your torso rise.',
    ],
    cues: ROW_CUES,
    mistakes: ['Standing up more with every rep', ...ROW_MISTAKES],
    related: ['chest-supported-row', 'single-arm-row', 't-bar-row', 'seated-cable-row'],
    variants: [
      v('barbell', 'Barbell Bent-Over Row', 'barbell', 'Stand with your feet hip-width apart, grip the bar just outside your knees with an overhand grip and lift it to hip height.', {
        ...HEAVY,
        aliases: ['Barbell row', 'BB row'],
      }),
      v('pendlay', 'Pendlay Row', 'barbell', 'Set the bar on the floor over your mid-foot, hinge until your torso is close to parallel and grip the bar just outside your knees.', {
        ...HEAVY,
        level: 'advanced',
        aliases: ['Dead-stop row'],
        steps: [
          'Brace your midsection with your back flat and torso near parallel to the floor.',
          'Row the bar explosively to your lower chest.',
          'Lower it back to the floor and let it settle before the next rep.',
        ],
      }),
      v('barbell-underhand', 'Underhand Barbell Row', 'barbell', 'Grip the bar with your palms facing forward about shoulder-width apart and lift it to hip height.', {
        ...HEAVY,
        secondary: ['biceps', 'rear_delts', 'lower_back'],
        aliases: ['Yates row', 'Reverse-grip barbell row'],
        cues: ['Use a more upright torso than a regular row'],
      }),
      v('smith', 'Smith Machine Bent-Over Row', 'smith_machine', 'Set the Smith bar at knee height, grip it slightly wider than shoulder width and unhook it as you hinge into position.', {
        aliases: ['Smith row'],
      }),
      v('dumbbell', 'Dumbbell Bent-Over Row', 'dumbbell', 'Hold a dumbbell in each hand with palms facing in and hinge forward at the hips.', {
        aliases: ['Two-arm dumbbell row', 'DB bent-over row'],
      }),
      v('kettlebell', 'Kettlebell Bent-Over Row', 'kettlebell', 'Hold a kettlebell in each hand with palms facing in and hinge forward at the hips.', {
        aliases: ['Double kettlebell row'],
      }),
      v('kettlebell-gorilla', 'Kettlebell Gorilla Row', 'kettlebell', 'Place two kettlebells between your feet, stand wide and hinge forward with a flat back to hold both handles.', {
        unilateral: true,
        aliases: ['Gorilla row'],
        steps: [
          'Push one kettlebell into the floor to brace while you row the other toward your hip.',
          'Lower it back to the floor under control.',
          'Alternate sides each rep while keeping your hips level.',
        ],
      }),
      v('band', 'Band Bent-Over Row', 'band', 'Stand on the middle of a resistance band with both feet and hold an end in each hand, then hinge forward.', {
        ...ISOLATION,
        level: 'beginner',
        aliases: ['Resistance band row'],
      }),
    ],
  }),

  family({
    family: 'single-arm-row',
    primary: ['lats', 'upper_back'],
    secondary: ['rear_delts', 'biceps'],
    pattern: 'horizontal_pull',
    mechanic: 'compound',
    level: 'beginner',
    unilateral: true,
    ...COMPOUND,
    aliases: ['One-arm row'],
    steps: [
      'Let the weight hang straight down with your back flat and shoulders level.',
      'Row the weight toward your hip by driving your elbow back and up.',
      'Lower it slowly until your arm is straight and you feel a stretch in your lats.',
    ],
    cues: ['Pull toward your back pocket, not your armpit', 'Keep your shoulders square to the floor', 'Pause briefly at the top'],
    mistakes: ['Twisting the torso to lift the weight', 'Shrugging the shoulder toward the ear', 'Using a short, choppy range of motion'],
    related: ['bent-over-row', 'chest-supported-row', 'seated-cable-row'],
    variants: [
      v('dumbbell', 'Single-Arm Dumbbell Row', 'dumbbell', 'Place one knee and the same-side hand on a flat bench and hold a dumbbell in your other hand with your back flat.', {
        aliases: ['Dumbbell row', 'DB row', 'One-arm DB row'],
      }),
      v('kettlebell', 'Single-Arm Kettlebell Row', 'kettlebell', 'Stagger your stance, rest your free hand on a bench or your front thigh and hold a kettlebell with your working arm.', {
        aliases: ['One-arm kettlebell row'],
      }),
      v('kroc', 'Kroc Row', 'dumbbell', 'Brace your free hand on a bench or rack in a staggered stance and hold a heavy dumbbell with straps if needed.', {
        level: 'advanced',
        repRange: [10, 20],
        aliases: ['Heavy dumbbell row'],
        cues: ['Allow a little body movement but keep your back flat'],
      }),
      v('landmine', 'Meadows Row', 'landmine', 'Stand side-on to the end of a landmine bar in a staggered stance and grip the thick end of the sleeve with an overhand grip.', {
        level: 'intermediate',
        aliases: ['Landmine row', 'Single-arm landmine row'],
      }),
      v('band', 'Single-Arm Band Row', 'band', 'Anchor a resistance band at waist height, hold the handle in one hand and step back until there is tension.', {
        ...ISOLATION,
        aliases: ['One-arm band row'],
      }),
    ],
  }),

  family({
    family: 'chest-supported-row',
    primary: ['upper_back', 'lats'],
    secondary: ['rear_delts', 'biceps'],
    pattern: 'horizontal_pull',
    mechanic: 'compound',
    level: 'beginner',
    ...MACHINE,
    aliases: ['Supported row'],
    steps: [
      'Keep your chest against the pad and your neck neutral.',
      'Row the handles or weights back by driving your elbows past your torso.',
      'Return slowly until your arms are straight and your shoulder blades spread apart.',
    ],
    cues: ROW_CUES,
    mistakes: ['Lifting the chest off the pad to cheat the weight up', ...ROW_MISTAKES.slice(1)],
    related: ['bent-over-row', 'seated-cable-row', 'seal-row', 'high-row'],
    variants: [
      v('dumbbell', 'Chest-Supported Dumbbell Row', 'dumbbell', 'Set a bench to about 30 to 45 degrees, lie face down on it and let a dumbbell hang from each hand.', {
        ...COMPOUND,
        aliases: ['Incline dumbbell row', 'Incline bench row'],
      }),
      v('plate-loaded', 'Plate-Loaded Chest-Supported Row', 'machine_plate', machineSetup.plate('your lower chest when your arms are straight'), {
        aliases: ['Plate-loaded row machine'],
      }),
      v('selectorized', 'Selectorized Machine Row', 'machine_selectorized', machineSetup.stack('your lower chest when your arms are straight'), {
        aliases: ['Seated row machine', 'Machine row'],
      }),
      v('hammer-strength', 'Hammer Strength Row', 'hammer_strength', machineSetup.plate('your lower chest when your arms are straight'), {
        aliases: ['HS row', 'Hammer row', 'Plate-loaded chest-supported row (Hammer Strength)'],
      }),
      v('hammer-strength-single-arm', 'Single-Arm Hammer Strength Row', 'hammer_strength', 'Adjust the seat so the handle lines up with your lower chest, load one side and brace your free hand on the frame or pad.', {
        unilateral: true,
        aliases: ['One-arm Hammer Strength row'],
        cues: ['Keep your chest square on the pad'],
      }),
      v('mts', 'MTS Row', 'mts', machineSetup.mts('your lower chest when your arms are straight'), {
        aliases: ['MTS seated row'],
      }),
    ],
  }),

  family({
    family: 'seal-row',
    primary: ['upper_back', 'lats'],
    secondary: ['rear_delts', 'biceps'],
    pattern: 'horizontal_pull',
    mechanic: 'compound',
    ...COMPOUND,
    steps: [
      'Lie face down on the raised bench with your arms hanging straight down.',
      'Row the weight up toward the underside of the bench by driving your elbows back.',
      'Lower it under control to a full stretch.',
    ],
    cues: ['Keep your chest glued to the bench', 'Pull your shoulder blades together at the top', 'Do not lift your head'],
    mistakes: ['Using a bench so low the weight touches the floor', 'Arching off the bench'],
    related: ['chest-supported-row', 'bent-over-row'],
    variants: [
      v('barbell', 'Barbell Seal Row', 'barbell', 'Raise a flat bench on blocks or use a seal-row bench high enough that the bar hangs clear of the floor, and grip the bar below you.', {
        aliases: ['Seal row'],
      }),
      v('dumbbell', 'Dumbbell Seal Row', 'dumbbell', 'Lie face down on a raised flat bench with a dumbbell in each hand hanging clear of the floor.', {
        aliases: ['DB seal row'],
      }),
    ],
  }),

  family({
    family: 't-bar-row',
    primary: ['upper_back', 'lats'],
    secondary: ['rear_delts', 'biceps', 'lower_back'],
    pattern: 'horizontal_pull',
    mechanic: 'compound',
    ...COMPOUND,
    aliases: ['T-bar'],
    steps: [
      'Brace your midsection with your back flat and your torso inclined forward.',
      'Row the handle toward your lower chest by driving your elbows back.',
      'Lower the weight under control until your arms are straight.',
    ],
    cues: ROW_CUES,
    mistakes: ROW_MISTAKES,
    related: ['bent-over-row', 'chest-supported-row', 'seated-cable-row'],
    variants: [
      v('landmine', 'Landmine T-Bar Row', 'landmine', 'Load the free end of a landmine bar, straddle it and attach a V-handle under the sleeve, then hinge forward.', {
        aliases: ['T-bar row', 'Corner T-bar row'],
      }),
      v('plate-loaded', 'Plate-Loaded T-Bar Row', 'machine_plate', 'Stand on the platform of a T-bar row machine, load the plates and grip the handles with a flat back.', {
        aliases: ['T-bar row machine', 'Standing T-bar row'],
      }),
      v('chest-supported', 'Chest-Supported T-Bar Row', 'machine_plate', 'Adjust the chest pad of a chest-supported T-bar station so you can reach the handles with straight arms, then load the plates.', {
        level: 'beginner',
        secondary: ['rear_delts', 'biceps'],
        aliases: ['Incline T-bar row', 'Lying T-bar row'],
      }),
    ],
  }),

  family({
    family: 'seated-cable-row',
    primary: ['lats', 'upper_back'],
    secondary: ['rear_delts', 'biceps', 'traps'],
    pattern: 'horizontal_pull',
    mechanic: 'compound',
    level: 'beginner',
    ...MACHINE,
    aliases: ['Cable row', 'Low row'],
    steps: [
      'Sit tall with your knees slightly bent and your chest lifted.',
      'Pull the handle toward your stomach by driving your elbows back.',
      'Let the handle travel forward slowly until your arms are straight, allowing your shoulder blades to spread.',
    ],
    cues: ['Keep your torso nearly upright', 'Squeeze your shoulder blades together at the end', 'Breathe out as you pull'],
    mistakes: ['Rocking far back to move the weight', 'Rounding the lower back on the return', 'Pulling with the hands instead of the elbows'],
    related: ['chest-supported-row', 'single-arm-row', 'bent-over-row', 'high-row'],
    variants: [
      v('', 'Seated Cable Row', 'cable', 'Attach a close-grip V-handle to the low pulley, sit on the bench with your feet on the platform and grab the handle.', {
        aliases: ['V-grip cable row', 'Close-grip cable row'],
      }),
      v('wide-grip', 'Wide-Grip Seated Cable Row', 'cable', 'Attach a long straight bar to the low pulley, sit with your feet on the platform and grip it wider than shoulder width.', {
        secondary: ['rear_delts', 'traps', 'biceps'],
        aliases: ['Wide cable row'],
        cues: ['Pull toward your lower chest with elbows out about 45 degrees'],
      }),
      v('single-arm', 'Single-Arm Seated Cable Row', 'cable', 'Attach a single handle to the low pulley, sit with your feet on the platform and hold it in one hand.', {
        unilateral: true,
        aliases: ['One-arm cable row'],
        cues: ['Allow a small reach forward but keep your hips square'],
      }),
      v('underhand', 'Underhand Seated Cable Row', 'cable', 'Attach a straight bar to the low pulley and grip it underhand about shoulder-width apart.', {
        secondary: ['biceps', 'rear_delts'],
        aliases: ['Reverse-grip cable row'],
      }),
      v('rope', 'Seated Cable Rope Row', 'cable', 'Attach a rope to the low pulley, sit tall and hold one end of the rope in each hand.', {
        secondary: ['rear_delts', 'traps', 'biceps'],
        aliases: ['Rope cable row'],
        cues: ['Pull the rope ends apart as you finish'],
      }),
      v('band', 'Seated Band Row', 'band', 'Sit on the floor with your legs extended, loop a resistance band around your feet and hold an end in each hand.', {
        ...ISOLATION,
        aliases: ['Resistance band seated row'],
      }),
    ],
  }),

  family({
    family: 'high-row',
    primary: ['lats', 'upper_back'],
    secondary: ['rear_delts', 'biceps'],
    pattern: 'horizontal_pull',
    mechanic: 'compound',
    level: 'beginner',
    ...MACHINE,
    steps: [
      'Sit tall with your chest against the pad and arms reaching up and forward.',
      'Pull the handles down and back toward your upper ribs by driving your elbows down.',
      'Return slowly until your arms are straight and your lats are stretched.',
    ],
    cues: ['Keep your chest on the pad', 'Pull your shoulders down before the elbows bend', 'Pause briefly at the bottom'],
    mistakes: ['Shrugging the shoulders up', 'Leaning back to swing the weight', 'Letting the weight slam back to the start'],
    related: ['lat-pulldown', 'chest-supported-row', 'seated-cable-row'],
    variants: [
      v('hammer-strength', 'Hammer Strength High Row', 'hammer_strength', machineSetup.plate('your hands when your arms are extended up and forward'), {
        aliases: ['Hammer high row'],
      }),
      v('plate-loaded', 'Plate-Loaded High Row', 'machine_plate', machineSetup.plate('your hands when your arms are extended up and forward')),
      v('mts', 'MTS High Row', 'mts', machineSetup.mts('your hands when your arms are extended up and forward')),
      v('selectorized', 'Selectorized Machine High Row', 'machine_selectorized', machineSetup.stack('your hands when your arms are extended up and forward'), {
        aliases: ['High row machine'],
      }),
      v('cable', 'Kneeling Cable High Row', 'cable', 'Attach two handles or a rope to a high pulley and kneel facing the stack, arms extended up and forward.', {
        aliases: ['Cable high row'],
        steps: [
          'Kneel tall with your hips under your shoulders and your ribs down.',
          'Pull the handles down and back toward your upper ribs by driving your elbows down.',
          'Return slowly until your arms are straight.',
        ],
      }),
    ],
  }),

  family({
    family: 'low-row',
    primary: ['lats', 'upper_back'],
    secondary: ['biceps', 'rear_delts'],
    pattern: 'horizontal_pull',
    mechanic: 'compound',
    level: 'beginner',
    ...MACHINE,
    steps: [
      'Sit tall with your chest against the pad and arms reaching forward and down.',
      'Pull the handles back toward your hips by driving your elbows past your torso.',
      'Return slowly until your arms are straight.',
    ],
    cues: ['Keep your chest on the pad', 'Think about pulling your elbows to your hips', 'Squeeze your lats at the end'],
    mistakes: ['Lifting off the pad to finish the rep', 'Shrugging as you pull'],
    related: ['seated-cable-row', 'chest-supported-row', 'high-row'],
    variants: [
      v('hammer-strength', 'Hammer Strength Low Row', 'hammer_strength', machineSetup.plate('your hands when your arms are extended forward and down'), {
        aliases: ['Hammer low row'],
      }),
      v('plate-loaded', 'Plate-Loaded Low Row', 'machine_plate', machineSetup.plate('your hands when your arms are extended forward and down')),
    ],
  }),

  family({
    family: 'inverted-row',
    primary: ['upper_back', 'lats'],
    secondary: ['rear_delts', 'biceps', 'abs'],
    pattern: 'horizontal_pull',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'beginner',
    repRange: [8, 15],
    restSec: 90,
    aliases: ['Bodyweight row'],
    steps: [
      'Hang below the handles with straight arms and your body in a straight line from head to heels.',
      'Pull your chest up toward your hands by driving your elbows back.',
      'Lower yourself under control until your arms are straight.',
    ],
    cues: ['Squeeze your glutes to keep your hips up', 'Lead with your chest', 'Pause briefly at the top'],
    mistakes: ['Letting the hips sag', 'Reaching the chin forward instead of pulling the chest up'],
    related: ['seated-cable-row', 'pull-up', 'chest-supported-row'],
    variants: [
      v('', 'Inverted Row', 'bodyweight', 'Set a bar in a rack at about waist height, lie underneath it and grip it slightly wider than shoulder width.', {
        aliases: ['Australian pull-up', 'Bar row'],
        cues: ['Bend your knees to make it easier and straighten your legs to progress'],
      }),
      v('feet-elevated', 'Feet-Elevated Inverted Row', 'bodyweight', 'Set a bar at about waist height and rest your heels on a bench or box so your body is close to horizontal.', {
        aliases: ['Elevated-feet inverted row', 'Feet-up body row'],
        level: 'intermediate',
      }),
      v('underhand', 'Underhand Inverted Row', 'bodyweight', 'Set a bar at about waist height, lie underneath it and grip it underhand about shoulder-width apart.', {
        secondary: ['biceps', 'rear_delts', 'abs'],
        aliases: ['Reverse-grip inverted row'],
      }),
      v('weighted', 'Weighted Inverted Row', 'bodyweight', 'Wear a weighted vest or place a plate on your hips and set up under a bar at waist height.', {
        level: 'intermediate',
        category: 'strength',
        metric: 'weight_reps',
        loadType: 'bodyweight_added',
        repRange: [6, 12],
      }),
      v('suspension', 'Suspension Trainer Row', 'suspension', 'Hold the handles of a suspension trainer, walk your feet forward and lean back with straight arms.', {
        aliases: ['TRX row', 'Strap row'],
        cues: ['Walk your feet closer to the anchor to make it harder'],
      }),
      v('ring', 'Ring Row', 'suspension', 'Set gymnastic rings at about waist height, grip them with palms facing each other and lean back with straight arms.', {
        aliases: ['Gymnastic ring row'],
        cues: ['Turn your palms in as you pull'],
      }),
      v('smith', 'Smith Machine Inverted Row', 'smith_machine', 'Lock the Smith bar at about waist height, lie underneath it and grip it slightly wider than shoulder width.', {
        metric: 'reps_only',
        aliases: ['Smith bodyweight row'],
      }),
    ],
  }),

  family({
    family: 'lat-pulldown',
    primary: ['lats'],
    secondary: ['biceps', 'upper_back', 'rear_delts'],
    pattern: 'vertical_pull',
    mechanic: 'compound',
    level: 'beginner',
    ...MACHINE,
    aliases: ['Pulldown'],
    steps: PULLDOWN_STEPS,
    cues: ['Pull your shoulders down before your elbows bend', 'Keep your chest up toward the handle', 'Squeeze at the bottom for a moment'],
    mistakes: ['Leaning far back and turning it into a row', 'Pulling the handle behind the neck', 'Letting the weight yank the arms up'],
    related: ['pull-up', 'chin-up', 'high-row', 'straight-arm-pulldown'],
    variants: [
      v('wide-grip', 'Wide-Grip Lat Pulldown', 'cable', 'Attach a long bar to the high pulley, lock your thighs under the pads and grip the bar wider than shoulder width.', {
        aliases: ['Lat pulldown', 'Cable lat pulldown', 'Lat pull-down'],
      }),
      v('close-grip', 'Close-Grip Lat Pulldown', 'cable', 'Attach a close-grip V-handle to the high pulley, lock your thighs under the pads and grab the handle.', {
        aliases: ['V-bar pulldown', 'Close-grip pulldown'],
      }),
      v('neutral-grip', 'Neutral-Grip Lat Pulldown', 'cable', 'Attach a wide neutral-grip bar to the high pulley, lock your thighs under the pads and grip the handles with palms facing each other.', {
        aliases: ['Parallel-grip pulldown', 'Neutral pulldown'],
      }),
      v('underhand', 'Underhand Lat Pulldown', 'cable', 'Attach a straight bar to the high pulley, lock your thighs under the pads and grip it underhand about shoulder-width apart.', {
        secondary: ['biceps', 'upper_back'],
        aliases: ['Reverse-grip pulldown', 'Supinated pulldown'],
      }),
      v('single-arm', 'Single-Arm Cable Pulldown', 'cable', 'Attach a single handle to the high pulley, sit or kneel facing the stack and hold it in one hand.', {
        unilateral: true,
        aliases: ['One-arm lat pulldown'],
        cues: ['Pull your elbow toward your hip'],
      }),
      v('mts', 'MTS Lat Pulldown', 'mts', machineSetup.mts('your hands when your arms are fully extended overhead'), {
        aliases: ['MTS front pulldown'],
      }),
      v('hammer-strength', 'Hammer Strength Lat Pulldown', 'hammer_strength', machineSetup.plate('your hands when your arms are fully extended overhead'), {
        aliases: ['Hammer front pulldown'],
      }),
      v('plate-loaded', 'Plate-Loaded Lat Pulldown', 'machine_plate', machineSetup.plate('your hands when your arms are fully extended overhead'), {
        aliases: ['Plate-loaded pulldown machine'],
      }),
      v('selectorized', 'Selectorized Machine Lat Pulldown', 'machine_selectorized', machineSetup.stack('your hands when your arms are fully extended overhead'), {
        aliases: ['Pulldown machine'],
      }),
      v('band', 'Band Lat Pulldown', 'band', 'Anchor a resistance band high on a rack or door, kneel facing it and hold an end in each hand with your arms overhead.', {
        ...ISOLATION,
        aliases: ['Resistance band pulldown'],
      }),
    ],
  }),

  family({
    family: 'pull-up',
    primary: ['lats'],
    secondary: ['biceps', 'upper_back', 'rear_delts', 'forearms'],
    pattern: 'vertical_pull',
    mechanic: 'compound',
    category: 'calisthenics',
    repRange: [5, 10],
    restSec: 120,
    aliases: ['Pullup'],
    steps: PULL_UP_STEPS,
    cues: PULL_UP_CUES,
    mistakes: PULL_UP_MISTAKES,
    related: ['chin-up', 'lat-pulldown', 'inverted-row'],
    variants: [
      v('', 'Pull-Up', 'bodyweight', 'Grip a pull-up bar with an overhand grip slightly wider than shoulder width and hang with straight arms.', {
        aliases: ['Overhand pull-up'],
      }),
      v('wide-grip', 'Wide-Grip Pull-Up', 'bodyweight', 'Grip the bar overhand about one and a half times shoulder width and hang with straight arms.', {
        level: 'advanced',
        aliases: ['Wide pull-up'],
      }),
      v('neutral-grip', 'Neutral-Grip Pull-Up', 'bodyweight', 'Grip parallel handles with palms facing each other and hang with straight arms.', {
        aliases: ['Hammer-grip pull-up', 'Parallel-grip pull-up'],
      }),
      v('weighted', 'Weighted Pull-Up', 'bodyweight', 'Attach a plate or dumbbell to a dip belt or wear a weighted vest, then hang from the bar with an overhand grip.', {
        category: 'strength',
        level: 'advanced',
        metric: 'weight_reps',
        loadType: 'bodyweight_added',
        repRange: [4, 8],
        restSec: 150,
        aliases: ['Belt pull-up'],
      }),
      v('assisted-machine', 'Machine-Assisted Pull-Up', 'assisted_machine', 'Set the counterweight on an assisted pull-up machine, kneel or stand on the platform and grip the overhand handles.', {
        category: 'strength',
        level: 'beginner',
        metric: 'weight_reps',
        loadType: 'assisted',
        repRange: [8, 12],
        aliases: ['Assisted pull-up', 'Assisted pull-up machine'],
        cues: ['More counterweight means more help'],
      }),
      v('band-assisted', 'Band-Assisted Pull-Up', 'band', 'Loop a strong resistance band over the bar and place one knee or foot in it, then grip the bar overhand.', {
        level: 'beginner',
        metric: 'weight_reps',
        loadType: 'assisted',
        repRange: [6, 10],
        aliases: ['Banded pull-up'],
      }),
      v('eccentric', 'Eccentric Pull-Up', 'bodyweight', 'Use a box or a jump to get your chin over the bar with an overhand grip.', {
        level: 'beginner',
        repRange: [3, 6],
        aliases: ['Negative pull-up'],
        steps: [
          'Hold the top position with your chest close to the bar.',
          'Lower yourself slowly over three to five seconds to a full hang.',
          'Step back up to the top and repeat.',
        ],
      }),
      v('scapular', 'Scapular Pull-Up', 'bodyweight', 'Hang from a pull-up bar with an overhand grip and straight arms.', {
        level: 'beginner',
        primary: ['upper_back', 'lats'],
        secondary: ['traps', 'forearms'],
        repRange: [8, 12],
        restSec: 60,
        aliases: ['Scap pull-up', 'Hanging scapular shrug'],
        steps: [
          'Keep your elbows straight the whole time.',
          'Pull your shoulder blades down and together so your body rises slightly.',
          'Relax back into a full hang under control.',
        ],
      }),
      v('chest-to-bar', 'Chest-to-Bar Pull-Up', 'bodyweight', 'Grip the bar overhand slightly wider than shoulder width and hang with straight arms.', {
        level: 'advanced',
        aliases: ['C2B pull-up'],
        cues: ['Pull until your chest touches the bar'],
      }),
      v('archer', 'Archer Pull-Up', 'bodyweight', 'Grip the bar with a very wide overhand grip and hang with straight arms.', {
        level: 'advanced',
        unilateral: true,
        repRange: [3, 6],
        steps: [
          'Pull yourself toward one hand while the other arm straightens out along the bar.',
          'Lower yourself under control to a full hang.',
          'Alternate sides each rep.',
        ],
      }),
      v('commando', 'Commando Pull-Up', 'bodyweight', 'Stand under the bar side-on and grip it with your hands close together, one in front of the other, palms facing each other.', {
        level: 'advanced',
        steps: [
          'Pull up so your head passes to one side of the bar.',
          'Lower under control to a full hang.',
          'Alternate the side your head passes each rep.',
        ],
      }),
      v('l-sit', 'L-Sit Pull-Up', 'bodyweight', 'Hang from the bar with an overhand grip and lift your straight legs in front of you to hip height.', {
        level: 'advanced',
        secondary: ['biceps', 'abs', 'hip_flexors', 'upper_back'],
        cues: ['Keep your legs up for the whole set'],
      }),
      v('kipping', 'Kipping Pull-Up', 'bodyweight', 'Grip the bar overhand slightly wider than shoulder width and hang with straight arms.', {
        level: 'advanced',
        repRange: [5, 15],
        aliases: ['Kip pull-up'],
        steps: [
          'Create a controlled swing by moving between an arched and a hollow body position.',
          'Use the hip drive from the hollow position to help pull your chin over the bar.',
          'Push away from the bar into the next swing.',
        ],
        mistakes: ['Kipping before you can do strict pull-ups'],
      }),
      v('ring', 'Ring Pull-Up', 'suspension', 'Hang from gymnastic rings set high enough that your feet clear the floor, palms facing forward or in.', {
        level: 'intermediate',
        aliases: ['Gymnastic ring pull-up'],
        cues: ['Let the rings rotate naturally as you pull'],
      }),
      v('towel', 'Towel Pull-Up', 'bodyweight', 'Drape two towels over a pull-up bar and grip one in each hand.', {
        level: 'advanced',
        secondary: ['forearms', 'biceps', 'upper_back'],
        aliases: ['Grip pull-up'],
      }),
    ],
  }),

  family({
    family: 'chin-up',
    primary: ['lats', 'biceps'],
    secondary: ['upper_back', 'forearms'],
    pattern: 'vertical_pull',
    mechanic: 'compound',
    category: 'calisthenics',
    repRange: [5, 10],
    restSec: 120,
    aliases: ['Chinup'],
    steps: PULL_UP_STEPS,
    cues: PULL_UP_CUES,
    mistakes: PULL_UP_MISTAKES,
    related: ['pull-up', 'lat-pulldown', 'biceps-curl'],
    variants: [
      v('', 'Chin-Up', 'bodyweight', 'Grip a pull-up bar underhand about shoulder-width apart and hang with straight arms.', {
        aliases: ['Underhand pull-up', 'Supinated pull-up'],
      }),
      v('weighted', 'Weighted Chin-Up', 'bodyweight', 'Attach a plate or dumbbell to a dip belt or wear a weighted vest, then hang from the bar with an underhand grip.', {
        category: 'strength',
        level: 'advanced',
        metric: 'weight_reps',
        loadType: 'bodyweight_added',
        repRange: [4, 8],
        restSec: 150,
      }),
      v('assisted-machine', 'Machine-Assisted Chin-Up', 'assisted_machine', 'Set the counterweight on an assisted pull-up machine, kneel or stand on the platform and grip the handles underhand.', {
        category: 'strength',
        level: 'beginner',
        metric: 'weight_reps',
        loadType: 'assisted',
        repRange: [8, 12],
        aliases: ['Assisted chin-up'],
      }),
      v('band-assisted', 'Band-Assisted Chin-Up', 'band', 'Loop a strong resistance band over the bar, place one knee or foot in it and grip the bar underhand.', {
        level: 'beginner',
        metric: 'weight_reps',
        loadType: 'assisted',
        repRange: [6, 10],
        aliases: ['Banded chin-up'],
      }),
      v('eccentric', 'Eccentric Chin-Up', 'bodyweight', 'Use a box or a jump to get your chin over the bar with an underhand grip.', {
        level: 'beginner',
        repRange: [3, 6],
        aliases: ['Negative chin-up'],
        steps: [
          'Hold the top position with your chin over the bar.',
          'Lower yourself slowly over three to five seconds to a full hang.',
          'Step back up to the top and repeat.',
        ],
      }),
      v('one-arm-assisted', 'Assisted One-Arm Chin-Up', 'bodyweight', 'Grip the bar underhand with one hand and hold a towel or the wrist of your working arm with the other hand for help.', {
        level: 'advanced',
        unilateral: true,
        repRange: [2, 5],
        aliases: ['One-arm chin-up progression'],
        cues: ['Use the helping hand as little as you can'],
      }),
    ],
  }),

  family({
    family: 'straight-arm-pulldown',
    primary: ['lats'],
    secondary: ['triceps', 'rear_delts'],
    pattern: 'pullover',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Straight-arm lat pulldown', 'Lat pushdown'],
    steps: [
      'Hinge slightly forward at the hips with your arms straight out in front, hands at about head height.',
      'Sweep your hands down toward your thighs in an arc, keeping your elbows nearly straight.',
      'Let your arms rise back up slowly until you feel a stretch in your lats.',
    ],
    cues: ['Keep your ribs down', 'Think about pushing the handle down with your armpits', 'Keep the elbows soft but fixed'],
    mistakes: ['Bending the elbows so it turns into a triceps pushdown', 'Shrugging the shoulders up', 'Rocking the torso'],
    related: ['pullover', 'lat-pulldown', 'pull-up'],
    variants: [
      v('cable', 'Straight-Arm Cable Pulldown', 'cable', 'Attach a straight bar to the high pulley, stand facing the stack and grip the bar shoulder-width apart.', {
        aliases: ['Straight-arm pulldown', 'Cable pullover'],
      }),
      v('rope', 'Rope Straight-Arm Pulldown', 'cable', 'Attach a rope to the high pulley, stand facing the stack and hold one end in each hand.', {
        aliases: ['Rope lat pushdown', 'Lat prayer'],
        cues: ['Pull the rope ends apart slightly as you finish'],
      }),
      v('single-arm', 'Single-Arm Straight-Arm Pulldown', 'cable', 'Attach a single handle to the high pulley and hold it in one hand with your arm straight out in front.', {
        unilateral: true,
      }),
      v('band', 'Band Straight-Arm Pulldown', 'band', 'Anchor a resistance band high on a rack or door, face it and hold the band with both hands and straight arms.', {
        aliases: ['Band lat pushdown'],
      }),
    ],
  }),

  family({
    family: 'shrug',
    primary: ['traps'],
    secondary: ['forearms', 'upper_back'],
    pattern: 'shrug',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Trap shrug'],
    steps: [
      'Stand tall with your arms straight and the weight hanging at your sides or in front of you.',
      'Lift your shoulders straight up toward your ears as high as you can.',
      'Pause briefly, then lower your shoulders all the way down under control.',
    ],
    cues: ['Lift straight up, do not roll the shoulders', 'Keep your arms relaxed like hooks', 'Hold the top for a moment'],
    mistakes: ['Bending the elbows to help', 'Using a load so heavy that the range becomes tiny', 'Jutting the head forward'],
    related: ['upright-row', 'farmers-carry', 'rack-pull'],
    variants: [
      v('barbell', 'Barbell Shrug', 'barbell', 'Hold a barbell in front of your thighs with an overhand grip just outside shoulder width.', {
        aliases: ['BB shrug'],
      }),
      v('dumbbell', 'Dumbbell Shrug', 'dumbbell', 'Hold a dumbbell in each hand at your sides with your palms facing in.', {
        aliases: ['DB shrug'],
      }),
      v('smith', 'Smith Machine Shrug', 'smith_machine', 'Set the Smith bar at mid-thigh height, grip it just outside shoulder width and unhook it.'),
      v('trap-bar', 'Trap Bar Shrug', 'trap_bar', 'Stand inside a trap bar, grip the handles and stand up tall with the bar at your sides.', {
        aliases: ['Hex bar shrug'],
      }),
      v('cable', 'Cable Shrug', 'cable', 'Attach a straight bar or two handles to the low pulleys and stand tall holding them in front of or beside your thighs.'),
      v('plate-loaded', 'Plate-Loaded Shrug', 'machine_plate', 'Step into a shrug machine, adjust it so the handles sit at your sides with straight arms, then load the same plates on each side.', {
        aliases: ['Shrug machine'],
      }),
      v('barbell-behind-back', 'Behind-the-Back Barbell Shrug', 'barbell', 'Set a barbell in a rack just below hip height, back up to it and grip it behind you with an overhand grip.', {
        aliases: ['Behind-the-back shrug'],
      }),
    ],
  }),

  family({
    family: 'renegade-row',
    primary: ['lats', 'upper_back'],
    secondary: ['abs', 'obliques', 'triceps', 'biceps'],
    pattern: 'horizontal_pull',
    mechanic: 'compound',
    unilateral: true,
    repRange: [6, 12],
    restSec: 90,
    aliases: ['Plank row'],
    steps: [
      'Brace your midsection and squeeze your glutes so your hips stay level.',
      'Row one weight to your hip while pressing the other into the floor.',
      'Lower it back down under control and alternate sides.',
    ],
    cues: ['Keep your hips square to the floor', 'Move slowly', 'Breathe out as you row'],
    mistakes: ['Rotating the hips to lift the weight', 'Narrowing the feet so balance is lost'],
    related: ['single-arm-row', 'plank'],
    variants: [
      v('dumbbell', 'Dumbbell Renegade Row', 'dumbbell', 'Set up in a high plank holding a hexagonal dumbbell in each hand, feet wider than hip width.', {
        aliases: ['DB renegade row'],
      }),
      v('kettlebell', 'Kettlebell Renegade Row', 'kettlebell', 'Set up in a high plank holding the handles of two kettlebells, feet wider than hip width.', {
        level: 'advanced',
      }),
    ],
  }),
];
