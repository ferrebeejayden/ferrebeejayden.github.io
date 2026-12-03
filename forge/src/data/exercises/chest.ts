import { COMPOUND, family, HEAVY, ISOLATION, MACHINE, machineSetup, v, type FamilySpec } from './builder';

const PRESS_CUES = ['Keep your shoulder blades pulled back against the bench or pad', 'Drive your feet into the floor', 'Keep your wrists stacked over your elbows', 'Exhale as you press'];

const PRESS_MISTAKES = ['Letting the elbows flare straight out to the sides', 'Bouncing the weight at the bottom', 'Lifting the hips off the seat or bench'];

const BB_PAUSE_STEPS = [
  'Pull your shoulder blades back and down and plant your feet before unracking.',
  'Lower the bar under control to your lower chest and hold it motionless for one to two seconds while staying tight.',
  'Press the bar back up and slightly toward your face until your arms are straight.',
];

export const CHEST: FamilySpec[] = [
  family({
    family: 'bench-press',
    primary: ['chest'],
    secondary: ['front_delts', 'triceps'],
    pattern: 'horizontal_push',
    mechanic: 'compound',
    level: 'beginner',
    ...COMPOUND,
    aliases: ['Flat bench press', 'Flat chest press'],
    steps: [
      'Pull your shoulder blades back and down and plant your feet firmly.',
      'Lower the weight under control until your hands are level with your mid-chest, elbows roughly 45 to 70 degrees from your torso.',
      'Press back up until your arms are straight without letting your shoulders roll forward.',
    ],
    cues: PRESS_CUES,
    mistakes: PRESS_MISTAKES,
    related: ['incline-press', 'decline-press', 'floor-press', 'push-up', 'chest-fly'],
    variants: [
      v('barbell', 'Bench Press (Barbell)', 'barbell', 'Lie on a flat bench with your eyes under the bar, grip it slightly wider than shoulder width and unrack it over your shoulders.', {
        ...HEAVY,
        aliases: ['Bench press', 'Bench', 'BP'],
        cues: ['Bring the bar down to your lower chest, not your neck'],
        mistakes: ['Unracking without a spotter or safety pins when training close to failure'],
      }),
      v('barbell-paused', 'Paused Bench Press (Barbell)', 'barbell', 'Set up on a flat bench as for a regular bench press, with safety pins or a spotter in place.', {
        ...HEAVY,
        level: 'intermediate',
        aliases: ['Pause bench', 'Competition bench press'],
        steps: BB_PAUSE_STEPS,
        cues: ['Stay tight during the pause instead of relaxing on your chest'],
      }),
      v('barbell-spoto', 'Spoto Press (Barbell)', 'barbell', 'Set up on a flat bench as for a regular bench press, with safety pins or a spotter in place.', {
        ...HEAVY,
        level: 'advanced',
        aliases: ['Spoto bench press', 'Hover bench press'],
        steps: [
          'Pull your shoulder blades back and down and plant your feet before unracking.',
          'Lower the bar until it is about an inch above your chest and hold it there briefly without touching.',
          'Press back up to straight arms while keeping the bar path the same as your normal bench.',
        ],
      }),
      v('barbell-larsen', 'Larsen Press (Barbell)', 'barbell', 'Lie on a flat bench with your legs straight and heels resting on the floor or lifted just off it, then unrack the bar.', {
        ...HEAVY,
        level: 'advanced',
        aliases: ['Larsen bench press', 'Feet-up bench press'],
        steps: [
          'Brace your midsection hard because your legs cannot help with stability.',
          'Lower the bar under control to your lower chest.',
          'Press back up to straight arms without twisting or shifting on the bench.',
        ],
        cues: ['Keep your glutes on the bench throughout'],
      }),
      v('barbell-pin', 'Pin Press (Barbell)', 'barbell', 'Set the safety pins in a power rack so the bar rests one to three inches above your chest when you lie on the bench.', {
        ...HEAVY,
        level: 'advanced',
        aliases: ['Bench pin press', 'Dead bench'],
        steps: [
          'Get tight with your shoulder blades back and feet planted while the bar rests on the pins.',
          'Press the bar from a dead stop up to straight arms.',
          'Lower it back to the pins under control and let it settle fully before the next rep.',
        ],
      }),
      v('barbell-board', 'Board Press (Barbell)', 'barbell', 'Have a partner hold a board or padded block on your chest, or strap it on, then unrack the bar.', {
        ...HEAVY,
        level: 'advanced',
        aliases: ['Bench board press'],
        steps: ['Pull your shoulder blades back and down and plant your feet.', 'Lower the bar until it touches the board and pause briefly.', 'Press back up to straight arms, focusing on a strong lockout.'],
      }),
      v('barbell-wide-grip', 'Wide-Grip Bench Press (Barbell)', 'barbell', 'Lie on a flat bench and grip the bar noticeably wider than your usual bench grip, then unrack it over your shoulders.', {
        ...HEAVY,
        level: 'intermediate',
        aliases: ['Wide-grip bench'],
        cues: ['Use a grip that still lets your forearms stay close to vertical at the bottom'],
      }),
      v('barbell-reverse-grip', 'Reverse-Grip Bench Press (Barbell)', 'barbell', 'Lie on a flat bench and take an underhand grip about shoulder-width apart; use a spotter to help unrack.', {
        ...COMPOUND,
        level: 'advanced',
        aliases: ['Reverse-grip bench', 'Underhand bench press'],
        cues: ['Keep a full grip around the bar, never a thumbless grip'],
        mistakes: ['Training this variation without a spotter or safeties'],
      }),
      v('dumbbell', 'Bench Press (Dumbbell)', 'dumbbell', 'Sit on the end of a flat bench with a dumbbell on each thigh, then lie back and bring them to chest level with palms facing forward.', {
        aliases: ['Flat dumbbell press', 'DB bench'],
        cues: ['Let the dumbbells travel slightly together as you press'],
      }),
      v('dumbbell-neutral-grip', 'Neutral-Grip Bench Press (Dumbbell)', 'dumbbell', 'Lie on a flat bench holding dumbbells at chest level with your palms facing each other.', {
        aliases: ['Hammer-grip dumbbell press', 'Neutral DB press'],
        cues: ['Keep your elbows closer to your sides than in a regular press'],
      }),
      v('dumbbell-single-arm', 'Single-Arm Bench Press (Dumbbell)', 'dumbbell', 'Lie on a flat bench holding one dumbbell at chest level and hold the bench with your free hand.', {
        unilateral: true,
        aliases: ['One-arm dumbbell bench press'],
        cues: ['Brace your trunk so you do not roll toward the working side'],
      }),
      v('smith', 'Bench Press (Smith Machine)', 'smith_machine', 'Place a flat bench under the Smith machine so the bar lines up with your mid-chest, grip slightly wider than shoulder width and unhook the bar.', {
        aliases: ['Smith bench'],
        cues: ['Set the safety stops just below chest height'],
      }),
      v('plate-loaded', 'Chest Press (Plate-Loaded)', 'machine_plate', machineSetup.plate('the middle of your chest'), {
        ...MACHINE,
        aliases: ['Plate-loaded chest press machine'],
      }),
      v('mts', 'Chest Press (MTS)', 'mts', machineSetup.mts('the middle of your chest'), {
        ...MACHINE,
        aliases: ['MTS bench press'],
      }),
      v('selectorized', 'Chest Press (Machine)', 'machine_selectorized', machineSetup.stack('the middle of your chest'), {
        ...MACHINE,
        aliases: ['Chest press machine', 'Seated chest press'],
      }),
      v('hammer-strength', 'Chest Press (Hammer Strength)', 'hammer_strength', machineSetup.plate('the middle of your chest'), {
        ...MACHINE,
        aliases: ['Hammer Strength bench press'],
      }),
    ],
  }),

  family({
    family: 'incline-press',
    primary: ['chest'],
    secondary: ['front_delts', 'triceps'],
    pattern: 'incline_push',
    mechanic: 'compound',
    ...COMPOUND,
    aliases: ['Incline chest press'],
    steps: [
      'Pull your shoulder blades back and down against the bench or pad and plant your feet.',
      'Lower the weight under control until your hands are level with your upper chest, elbows slightly tucked.',
      'Press up and slightly back until your arms are straight over your shoulders.',
    ],
    cues: ['Keep your chest up toward the weight', ...PRESS_CUES.slice(1)],
    mistakes: ['Setting the incline so steep that the shoulders take over', ...PRESS_MISTAKES],
    related: ['bench-press', 'incline-fly', 'shoulder-press', 'decline-press'],
    variants: [
      v('dumbbell', 'Incline Bench Press (Dumbbell)', 'dumbbell', 'Set a bench to about 30 to 45 degrees, sit with a dumbbell on each thigh and kick them up to shoulder level as you lie back.', {
        aliases: ['Incline DB bench'],
      }),
      v('barbell', 'Incline Bench Press (Barbell)', 'barbell', 'Lie on an incline bench set to about 30 to 45 degrees under a rack, grip the bar slightly wider than shoulder width and unrack it over your shoulders.', {
        ...HEAVY,
        aliases: ['Incline bench press', 'Incline bench'],
        cues: ['Touch the bar to your upper chest just below the collarbones'],
      }),
      v(
        'smith',
        'Incline Bench Press (Smith Machine)',
        'smith_machine',
        'Place an incline bench under the Smith machine so the bar lines up with your upper chest, grip slightly wider than shoulder width and unhook the bar.',
        {
          aliases: ['Smith incline bench'],
          cues: ['Set the safety stops just above your chest'],
        },
      ),
      v('plate-loaded', 'Incline Chest Press (Plate-Loaded)', 'machine_plate', machineSetup.plate('your upper chest'), {
        ...MACHINE,
        aliases: ['Plate-loaded incline chest press'],
      }),
      v('mts', 'Incline Chest Press (MTS)', 'mts', machineSetup.mts('your upper chest'), {
        ...MACHINE,
        aliases: ['MTS incline chest press'],
      }),
      v('selectorized', 'Incline Chest Press (Machine)', 'machine_selectorized', machineSetup.stack('your upper chest'), {
        ...MACHINE,
        aliases: ['Incline chest press machine'],
      }),
      v('hammer-strength', 'Incline Chest Press (Hammer Strength)', 'hammer_strength', machineSetup.plate('your upper chest'), {
        ...MACHINE,
        aliases: ['Hammer incline'],
      }),
      v('dumbbell-low', 'Low-Incline Bench Press (Dumbbell)', 'dumbbell', 'Set a bench to a low incline of about 15 to 30 degrees and bring a dumbbell to each shoulder as you lie back.', {
        aliases: ['Low incline DB press', '15-degree dumbbell press'],
      }),
      v('dumbbell-neutral-grip', 'Neutral-Grip Incline Press (Dumbbell)', 'dumbbell', 'Set a bench to about 30 to 45 degrees and lie back holding dumbbells at shoulder level with your palms facing each other.', {
        aliases: ['Incline hammer-grip dumbbell press'],
      }),
      v('dumbbell-single-arm', 'Single-Arm Incline Press (Dumbbell)', 'dumbbell', 'Set a bench to about 30 to 45 degrees and lie back holding one dumbbell at shoulder level, gripping the bench with your free hand.', {
        unilateral: true,
        aliases: ['One-arm incline dumbbell press'],
        cues: ['Keep your torso square instead of twisting toward the weight'],
      }),
      v('cable', 'Incline Press (Cable)', 'cable', 'Place an incline bench between two low cable pulleys, grab a handle in each hand and bring them to upper-chest level as you lie back.', {
        ...MACHINE,
        aliases: ['Incline cable chest press'],
      }),
    ],
  }),

  family({
    family: 'decline-press',
    primary: ['chest'],
    secondary: ['triceps', 'front_delts'],
    pattern: 'decline_push',
    mechanic: 'compound',
    ...COMPOUND,
    aliases: ['Decline chest press'],
    steps: [
      'Pull your shoulder blades back and keep your upper back pressed into the bench or pad.',
      'Lower the weight under control until your hands are level with your lower chest.',
      'Press back up until your arms are straight without locking out aggressively.',
    ],
    cues: PRESS_CUES,
    mistakes: ['Using a decline so steep that blood rushes to the head', ...PRESS_MISTAKES.slice(0, 2)],
    related: ['bench-press', 'dip', 'decline-fly', 'incline-press'],
    variants: [
      v('barbell', 'Decline Bench Press (Barbell)', 'barbell', 'Hook your legs under the pads of a decline bench, lie back and have a spotter help you unrack the bar over your lower chest.', {
        ...HEAVY,
        aliases: ['Decline bench press', 'Decline bench'],
        mistakes: ['Racking or unracking alone on a decline bench without safeties'],
      }),
      v('dumbbell', 'Decline Bench Press (Dumbbell)', 'dumbbell', 'Hook your legs under the pads of a decline bench and lie back with a dumbbell held at each side of your lower chest.', {
        aliases: ['Decline DB bench'],
      }),
      v('smith', 'Decline Bench Press (Smith Machine)', 'smith_machine', 'Place a decline bench under the Smith machine so the bar lines up with your lower chest, then unhook the bar.', {
        aliases: ['Smith decline bench'],
      }),
      v('plate-loaded', 'Decline Chest Press (Plate-Loaded)', 'machine_plate', machineSetup.plate('your lower chest'), {
        ...MACHINE,
        aliases: ['Plate-loaded decline chest press'],
      }),
      v('mts', 'Decline Chest Press (MTS)', 'mts', machineSetup.mts('your lower chest'), {
        ...MACHINE,
        aliases: ['MTS decline chest press'],
      }),
      v('selectorized', 'Decline Chest Press (Machine)', 'machine_selectorized', machineSetup.stack('your lower chest'), {
        ...MACHINE,
        aliases: ['Decline chest press machine'],
      }),
      v('hammer-strength', 'Decline Chest Press (Hammer Strength)', 'hammer_strength', machineSetup.plate('your lower chest'), {
        ...MACHINE,
        aliases: ['Hammer decline'],
      }),
    ],
  }),

  family({
    family: 'close-grip-bench-press',
    primary: ['triceps', 'chest'],
    secondary: ['front_delts'],
    pattern: 'horizontal_push',
    mechanic: 'compound',
    ...COMPOUND,
    aliases: ['CGBP', 'Close-grip bench'],
    steps: [
      'Pull your shoulder blades back and plant your feet.',
      'Lower the bar to your lower chest, keeping your elbows tucked close to your sides.',
      'Press back up by straightening your elbows until your arms are locked out.',
    ],
    cues: ['Grip about shoulder width, not narrower', 'Keep forearms vertical at the bottom', 'Push the bar back over your shoulders at the top'],
    mistakes: ['Gripping so narrow that the wrists bend and hurt', 'Flaring the elbows wide', 'Bouncing the bar off the chest'],
    related: ['bench-press', 'jm-press', 'dip', 'skull-crusher'],
    variants: [
      v('barbell', 'Close-Grip Bench Press (Barbell)', 'barbell', 'Lie on a flat bench and grip the bar about shoulder-width apart, then unrack it over your shoulders.', {
        ...HEAVY,
      }),
      v('smith', 'Close-Grip Bench Press (Smith Machine)', 'smith_machine', 'Place a flat bench under the Smith machine, grip the bar about shoulder-width apart and unhook it over your lower chest.', {
        aliases: ['Smith close-grip bench'],
      }),
      v('dumbbell', 'Close-Grip Bench Press (Dumbbell)', 'dumbbell', 'Lie on a flat bench holding two dumbbells together over your chest with palms facing each other.', {
        aliases: ['Neutral close-grip DB press'],
        steps: ['Keep the dumbbells touching or close together throughout the rep.', 'Lower them to your lower chest with your elbows tucked close to your sides.', 'Press back up by straightening your elbows.'],
      }),
    ],
  }),

  family({
    family: 'floor-press',
    primary: ['chest', 'triceps'],
    secondary: ['front_delts'],
    pattern: 'horizontal_push',
    mechanic: 'compound',
    ...COMPOUND,
    aliases: ['Floor bench press'],
    steps: [
      'Lie with your knees bent and feet flat, shoulder blades pulled together on the floor.',
      'Lower the weight until your upper arms rest lightly on the floor and pause briefly.',
      'Press back up until your arms are straight.',
    ],
    cues: ['Let the elbows touch down softly, do not crash them', 'Keep elbows at about 45 degrees', 'Stay tight during the pause'],
    mistakes: ['Bouncing the elbows off the floor', 'Letting the wrists bend back'],
    related: ['bench-press', 'close-grip-bench-press', 'push-up'],
    variants: [
      v('barbell', 'Floor Press (Barbell)', 'barbell', 'Lie on the floor inside a power rack with the bar set on the safety arms or low hooks so you can reach it with straight arms.', {
        ...HEAVY,
      }),
      v('dumbbell', 'Floor Press (Dumbbell)', 'dumbbell', 'Lie on the floor holding a dumbbell above each shoulder with palms facing forward or toward each other.'),
      v('dumbbell-single-arm', 'Single-Arm Floor Press (Dumbbell)', 'dumbbell', 'Lie on the floor holding one dumbbell above your shoulder, free arm on the floor for balance.', {
        unilateral: true,
      }),
      v('kettlebell', 'Floor Press (Kettlebell)', 'kettlebell', 'Lie on the floor holding a kettlebell by the handle above each shoulder, with the bell resting on the back of your forearm.', {
        aliases: ['Double kettlebell floor press'],
      }),
    ],
  }),

  family({
    family: 'squeeze-press',
    primary: ['chest'],
    secondary: ['triceps', 'front_delts'],
    pattern: 'horizontal_push',
    mechanic: 'compound',
    level: 'beginner',
    ...ISOLATION,
    steps: [
      'Press the weight together hard with both hands so your chest is engaged before you move.',
      'Push the weight straight out until your arms are extended while keeping the squeeze.',
      'Bring it back slowly to your chest without losing pressure between your hands.',
    ],
    cues: ['Squeeze the whole time, not just at the top', 'Keep your shoulders down away from your ears', 'Move slowly'],
    mistakes: ['Relaxing the squeeze at the bottom', 'Using a load too heavy to control'],
    related: ['bench-press', 'chest-fly'],
    variants: [
      v('dumbbell', 'Squeeze Press (Dumbbell)', 'dumbbell', 'Lie on a flat bench holding two dumbbells pressed together over your chest, palms facing each other.', {
        aliases: ['Crush press', 'DB squeeze press'],
      }),
      v('plate', 'Squeeze Press (Plate)', 'other', 'Stand tall holding a weight plate between your palms at chest height.', {
        aliases: ['Svend press', 'Plate press'],
      }),
    ],
  }),

  family({
    family: 'standing-chest-press',
    primary: ['chest'],
    secondary: ['front_delts', 'triceps', 'abs'],
    pattern: 'horizontal_push',
    mechanic: 'compound',
    level: 'beginner',
    ...MACHINE,
    aliases: ['Standing chest press'],
    steps: [
      'Brace your midsection and keep a slight lean forward from the ankles.',
      'Press the handles forward until your arms are straight and your hands meet in front of your chest.',
      'Return slowly until your hands are beside your chest.',
    ],
    cues: ['Keep your ribs down', 'Press in a slight downward line', 'Do not let the handles pull your shoulders forward on the way back'],
    mistakes: ['Arching the lower back to move more weight', 'Letting the elbows drift above shoulder height'],
    related: ['bench-press', 'chest-fly', 'push-up'],
    variants: [
      v('cable', 'Standing Chest Press (Cable)', 'cable', 'Set two cable pulleys at chest height, grab a handle in each hand and step forward into a split stance.', {
        aliases: ['Cable chest press', 'Cable press'],
      }),
      v('cable-single-arm', 'Single-Arm Chest Press (Cable)', 'cable', 'Set one cable pulley at chest height, hold the handle in one hand and step forward into a split stance facing away from the stack.', {
        unilateral: true,
        aliases: ['One-arm cable press'],
        cues: ['Resist twisting toward the cable'],
      }),
      v('band', 'Standing Chest Press (Band)', 'band', 'Anchor a resistance band behind you at chest height, hold a handle in each hand and step forward until there is tension.', {
        ...ISOLATION,
        aliases: ['Resistance band chest press'],
      }),
    ],
  }),

  family({
    family: 'chest-fly',
    primary: ['chest'],
    secondary: ['front_delts'],
    pattern: 'chest_fly',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Chest flye', 'Pec fly'],
    steps: [
      'Keep a soft, fixed bend in your elbows for the whole set.',
      'Open your arms in a wide arc until you feel a stretch across your chest, staying within a comfortable range.',
      'Bring your hands back together in the same arc by squeezing your chest.',
    ],
    cues: ['Think of hugging a large tree', 'Keep your shoulder blades back', 'Lead with your elbows, not your hands', 'Control the stretch'],
    mistakes: ['Bending and straightening the elbows so it becomes a press', 'Stretching so deep that the shoulders roll forward', 'Using momentum'],
    related: ['incline-fly', 'bench-press', 'decline-fly', 'standing-chest-press'],
    variants: [
      v('dumbbell', 'Chest Fly (Dumbbell)', 'dumbbell', 'Lie on a flat bench holding dumbbells above your chest with palms facing each other.', {
        aliases: ['Flat dumbbell fly', 'DB flye'],
      }),
      v('cable', 'Chest Fly (Cable)', 'cable', 'Set both pulleys at about shoulder height, take a handle in each hand and step forward into a split stance.', {
        aliases: ['Cable crossover', 'Standing cable fly', 'Mid cable fly'],
      }),
      v('cable-high-to-low', 'High-to-Low Chest Fly (Cable)', 'cable', 'Set both pulleys above head height, take a handle in each hand and step forward with a slight forward lean.', {
        aliases: ['High cable crossover', 'Downward cable fly'],
        cues: ['Bring your hands together around hip height'],
      }),
      v('cable-low-to-high', 'Low-to-High Chest Fly (Cable)', 'cable', 'Set both pulleys near the floor, take a handle in each hand and stand tall in a split stance.', {
        aliases: ['Low cable crossover', 'Upward cable fly'],
        cues: ['Bring your hands together around upper-chest height'],
      }),
      v('cable-single-arm', 'Single-Arm Chest Fly (Cable)', 'cable', 'Set one pulley at shoulder height and stand side-on to it holding the handle in your near hand.', {
        unilateral: true,
        aliases: ['One-arm cable crossover'],
      }),
      v('cable-lying', 'Lying Chest Fly (Cable)', 'cable', 'Place a flat bench between two low pulleys and lie back holding a handle in each hand above your chest.', {
        aliases: ['Flat bench cable fly'],
      }),
      v('pec-deck', 'Pec Deck (Machine)', 'machine_selectorized', 'Adjust the seat so the handles are at chest height and your upper arms are roughly parallel to the floor, then set the pin.', {
        aliases: ['Pec deck', 'Machine fly', 'Butterfly machine'],
      }),
      v('plate-loaded', 'Chest Fly (Plate-Loaded)', 'machine_plate', machineSetup.plate('your chest'), {
        aliases: ['Plate-loaded pec fly'],
      }),
      v('band', 'Chest Fly (Band)', 'band', 'Anchor a resistance band behind you at chest height and hold an end in each hand with your arms open.', {
        aliases: ['Resistance band fly'],
      }),
      v('suspension', 'Chest Fly (Suspension)', 'suspension', 'Hold the handles of a suspension trainer and lean forward with your arms extended in front of your chest.', {
        level: 'advanced',
        aliases: ['TRX chest fly'],
        cues: ['Start with a more upright body angle and lean further only when you can control it'],
      }),
    ],
  }),

  family({
    family: 'incline-fly',
    primary: ['chest'],
    secondary: ['front_delts'],
    pattern: 'chest_fly',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    aliases: ['Incline chest fly'],
    steps: [
      'Keep a soft, fixed bend in your elbows throughout.',
      'Lower your arms out to the sides in a wide arc until you feel a comfortable stretch in your upper chest.',
      'Squeeze your chest to bring your hands back together over your upper chest.',
    ],
    cues: ['Keep your chest lifted', 'Move only at the shoulders', 'Control the bottom of each rep'],
    mistakes: ['Turning the movement into a press', 'Using a bench angle steeper than about 45 degrees'],
    related: ['chest-fly', 'incline-press', 'decline-fly'],
    variants: [
      v('dumbbell', 'Incline Chest Fly (Dumbbell)', 'dumbbell', 'Set a bench to about 30 degrees and lie back holding dumbbells over your upper chest, palms facing each other.', {
        aliases: ['Incline DB flye'],
      }),
      v('cable', 'Incline Chest Fly (Cable)', 'cable', 'Place an incline bench between two low pulleys and lie back holding a handle in each hand over your upper chest.', {
        aliases: ['Incline bench cable fly'],
      }),
    ],
  }),

  family({
    family: 'decline-fly',
    primary: ['chest'],
    secondary: ['front_delts'],
    pattern: 'chest_fly',
    mechanic: 'isolation',
    ...ISOLATION,
    aliases: ['Decline chest fly'],
    steps: ['Keep a soft, fixed bend in your elbows.', 'Open your arms in a wide arc until you feel a stretch in your lower chest.', 'Squeeze your chest to bring your hands back together over your lower chest.'],
    cues: ['Move slowly in the stretched position', 'Keep your shoulders pulled back', 'Exhale as you squeeze'],
    mistakes: ['Lowering too far and straining the shoulders', 'Using momentum to swing the weight up'],
    related: ['chest-fly', 'decline-press', 'incline-fly'],
    variants: [
      v('dumbbell', 'Decline Chest Fly (Dumbbell)', 'dumbbell', 'Hook your legs under the pads of a decline bench and lie back holding dumbbells above your lower chest.', {
        aliases: ['Decline DB flye'],
      }),
      v('cable', 'Decline Chest Fly (Cable)', 'cable', 'Place a decline bench between two low pulleys and lie back holding a handle in each hand above your lower chest.', {
        aliases: ['Decline bench cable fly'],
      }),
    ],
  }),

  family({
    family: 'push-up',
    primary: ['chest'],
    secondary: ['triceps', 'front_delts', 'abs'],
    pattern: 'horizontal_push',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'beginner',
    repRange: [8, 15],
    restSec: 75,
    aliases: ['Press-up'],
    steps: [
      'Brace your midsection and squeeze your glutes so your body forms a straight line.',
      'Lower your chest toward the floor with your elbows about 45 degrees from your sides.',
      'Push the floor away until your arms are straight, keeping your body in one piece.',
    ],
    cues: ['Keep your head in line with your spine', 'Spread your fingers and grip the floor', 'Move your chest and hips together'],
    mistakes: ['Letting the hips sag or pike up', 'Flaring the elbows straight out', 'Doing partial reps that stop short of the floor'],
    related: ['bench-press', 'dip', 'standing-chest-press'],
    variants: [
      v('', 'Push-Up', 'bodyweight', 'Set your hands on the floor slightly wider than shoulder width and step your feet back into a high plank.', {
        aliases: ['Pushup', 'Standard push-up'],
      }),
      v('knee', 'Knee Push-Up', 'bodyweight', 'Kneel on a mat with your hands slightly wider than your shoulders and walk them forward until your body forms a straight line from knees to head.', {
        repRange: [10, 20],
        aliases: ['Kneeling push-up', 'Modified push-up'],
      }),
      v('incline', 'Incline Push-Up', 'bodyweight', 'Place your hands on a bench, box or bar about hip height and step back into a straight plank.', {
        repRange: [10, 20],
        aliases: ['Hands-elevated push-up', 'Bench push-up'],
        cues: ['Use a higher surface to make it easier and a lower one to progress'],
      }),
      v('decline', 'Decline Push-Up', 'bodyweight', 'Place your feet on a bench or box and your hands on the floor slightly wider than your shoulders.', {
        level: 'intermediate',
        pattern: 'incline_push',
        aliases: ['Feet-elevated push-up'],
      }),
      v('wide', 'Wide Push-Up', 'bodyweight', 'Set up in a high plank with your hands about one and a half times shoulder width apart.', {
        aliases: ['Wide-grip push-up'],
      }),
      v('diamond', 'Diamond Push-Up', 'bodyweight', 'Set up in a high plank with your hands close together under your chest, thumbs and index fingers forming a diamond.', {
        level: 'intermediate',
        primary: ['triceps', 'chest'],
        secondary: ['front_delts', 'abs'],
        aliases: ['Close-grip push-up', 'Triangle push-up'],
        cues: ['Keep your elbows close to your ribs'],
      }),
      v('deficit', 'Deficit Push-Up', 'bodyweight', 'Place your hands on two sturdy blocks, plates or push-up handles so your chest can travel below hand level.', {
        level: 'intermediate',
        aliases: ['Push-up on handles'],
      }),
      v('archer', 'Archer Push-Up', 'bodyweight', 'Set up in a very wide high plank with your fingers turned slightly out.', {
        level: 'advanced',
        unilateral: true,
        repRange: [4, 8],
        aliases: ['Archer pushup'],
        steps: [
          'Brace your midsection and keep your body in a straight line.',
          'Shift your weight toward one hand and lower your chest beside it while the other arm straightens out to the side.',
          'Press back to the center and alternate sides.',
        ],
      }),
      v('pseudo-planche', 'Pseudo Planche Push-Up', 'bodyweight', 'Set up in a high plank with your hands beside your lower ribs, fingers turned out, and lean your shoulders forward past your hands.', {
        level: 'advanced',
        repRange: [5, 10],
        secondary: ['front_delts', 'triceps', 'abs', 'biceps'],
        aliases: ['PPPU', 'Planche lean push-up'],
        cues: ['Keep the forward lean throughout the rep'],
      }),
      v('one-arm', 'One-Arm Push-Up', 'bodyweight', 'Set up in a high plank with your feet wide and one hand under the middle of your chest, the other behind your back.', {
        level: 'advanced',
        unilateral: true,
        repRange: [3, 8],
        aliases: ['Single-arm push-up'],
        cues: ['Keep your hips square to the floor'],
      }),
      v('clap', 'Clap Push-Up', 'bodyweight', 'Set up in a standard high plank on a forgiving surface.', {
        level: 'advanced',
        category: 'plyometric',
        pattern: 'plyometric',
        repRange: [4, 8],
        restSec: 90,
        aliases: ['Plyo push-up', 'Explosive push-up'],
        steps: ['Lower under control to just above the floor.', 'Push explosively so your hands leave the floor and clap once.', 'Land with soft elbows and go straight into the next rep.'],
        mistakes: ['Landing with locked elbows'],
      }),
      v('spiderman', 'Spiderman Push-Up', 'bodyweight', 'Set up in a standard high plank with your hands slightly wider than your shoulders.', {
        level: 'intermediate',
        secondary: ['triceps', 'front_delts', 'obliques', 'hip_flexors'],
        steps: ['Lower your chest toward the floor while bringing one knee toward the elbow on the same side.', 'Push back up as you return the leg to the plank.', 'Alternate sides each rep.'],
      }),
      v('weighted', 'Push-Up (Weighted)', 'bodyweight', 'Put on a weighted vest or have a partner place a plate across your upper back, then set up in a high plank.', {
        level: 'intermediate',
        metric: 'weight_reps',
        loadType: 'bodyweight_added',
        repRange: [6, 12],
        restSec: 120,
        aliases: ['Vest push-up', 'Plate push-up'],
      }),
      v('band-resisted', 'Push-Up (Band-Resisted)', 'band', 'Loop a resistance band across your upper back and hold one end under each hand, then set up in a high plank.', {
        level: 'intermediate',
        aliases: ['Banded push-up'],
      }),
      v('ring', 'Push-Up (Rings)', 'suspension', 'Set gymnastic rings or suspension handles a few inches off the floor and set up in a high plank holding them.', {
        level: 'intermediate',
        aliases: ['Suspension push-up', 'TRX push-up'],
        cues: ['Turn the rings slightly out at the top to stay stable'],
      }),
    ],
  }),

  family({
    family: 'dip',
    primary: ['chest', 'triceps'],
    secondary: ['front_delts'],
    pattern: 'decline_push',
    mechanic: 'compound',
    category: 'calisthenics',
    repRange: [6, 12],
    restSec: 120,
    aliases: ['Dips'],
    steps: [
      'Start at the top with your arms straight and shoulders pressed down away from your ears.',
      'Lower yourself under control until your upper arms are about parallel to the floor or slightly above, as far as your shoulders allow.',
      'Press back up to straight arms without swinging.',
    ],
    cues: ['Keep your shoulders down and back', 'Lean slightly forward', 'Stop the descent before your shoulders roll forward'],
    mistakes: ['Dropping too deep and straining the front of the shoulder', 'Shrugging the shoulders up toward the ears', 'Kicking the legs to get up'],
    related: ['decline-press', 'push-up', 'close-grip-bench-press', 'bench-dip'],
    variants: [
      v('', 'Parallel Bar Dip', 'bodyweight', 'Grip parallel bars about shoulder-width apart and jump or step up to support yourself with straight arms.', {
        aliases: ['Dip', 'Triceps dip', 'Bar dip'],
      }),
      v('chest', 'Chest Dip', 'bodyweight', 'Grip parallel bars slightly wider than shoulder width and support yourself with straight arms, legs bent behind you.', {
        primary: ['chest'],
        secondary: ['triceps', 'front_delts'],
        aliases: ['Forward-lean dip'],
        cues: ['Lean your torso forward about 30 degrees'],
      }),
      v('eccentric', 'Eccentric Dip', 'bodyweight', 'Step or jump to the top of a parallel bar dip, arms straight and shoulders down.', {
        level: 'beginner',
        repRange: [3, 6],
        aliases: ['Negative dip'],
        steps: ['Brace and keep your shoulders pressed down.', 'Lower yourself slowly over three to five seconds to the bottom position.', 'Step back up to the top instead of pressing, and repeat.'],
      }),
      v('weighted', 'Dip (Weighted)', 'bodyweight', 'Attach a plate or dumbbell to a dip belt, or wear a weighted vest, and support yourself on parallel bars with straight arms.', {
        category: 'strength',
        level: 'advanced',
        metric: 'weight_reps',
        loadType: 'bodyweight_added',
        repRange: [5, 8],
        restSec: 150,
        aliases: ['Dip with belt'],
      }),
      v('assisted-machine', 'Dip (Assisted)', 'assisted_machine', 'Set the counterweight on an assisted dip machine, kneel or stand on the platform and grip the handles with straight arms.', {
        category: 'strength',
        level: 'beginner',
        metric: 'weight_reps',
        loadType: 'assisted',
        repRange: [8, 12],
        aliases: ['Assisted dip', 'Assisted dip machine'],
        cues: ['More counterweight means more help'],
      }),
      v('band-assisted', 'Dip (Band-Assisted)', 'band', 'Loop a strong resistance band across the parallel bars and rest your knees or feet in it as you support yourself at the top.', {
        level: 'beginner',
        metric: 'weight_reps',
        loadType: 'assisted',
        repRange: [6, 12],
        aliases: ['Banded dip'],
      }),
      v('ring', 'Dip (Rings)', 'suspension', 'Set gymnastic rings at about hip height and press up to support yourself with straight arms, rings close to your body.', {
        level: 'advanced',
        repRange: [5, 10],
        aliases: ['Gymnastic ring dip'],
        cues: ['Keep the rings close to your sides', 'Turn the rings out slightly at the top'],
      }),
      v('straight-bar', 'Straight Bar Dip', 'bodyweight', 'Grip a single straight bar about shoulder-width apart and press up so the bar sits at hip level with straight arms.', {
        level: 'intermediate',
        aliases: ['Single-bar dip'],
        cues: ['Lean forward over the bar as you descend'],
      }),
      v('selectorized', 'Seated Dip (Machine)', 'machine_selectorized', 'Adjust the seat so the handles sit just below your shoulders, set the pin and sit tall against the back pad.', {
        category: 'strength',
        level: 'beginner',
        primary: ['triceps', 'chest'],
        repRange: [8, 12],
        aliases: ['Machine dip', 'Triceps dip machine'],
        steps: ['Press your shoulders down and keep your chest up.', 'Push the handles down until your arms are straight.', 'Let them return slowly until your elbows are bent about 90 degrees.'],
      }),
      v('plate-loaded', 'Seated Dip (Plate-Loaded)', 'machine_plate', 'Adjust the seat so the handles sit just below your shoulders, then load the same plates on each side and sit tall.', {
        category: 'strength',
        level: 'beginner',
        primary: ['triceps', 'chest'],
        repRange: [8, 12],
        aliases: ['Plate-loaded dip machine'],
        steps: ['Press your shoulders down and keep your chest up.', 'Push the handles down until your arms are straight.', 'Let them return slowly until your elbows are bent about 90 degrees.'],
      }),
    ],
  }),

  family({
    family: 'pullover',
    primary: ['lats', 'chest'],
    secondary: ['triceps'],
    pattern: 'pullover',
    mechanic: 'isolation',
    ...ISOLATION,
    steps: [
      'Brace your midsection and keep your ribs down so your lower back does not arch.',
      'Lower the weight back behind your head in an arc with slightly bent elbows until you feel a stretch through your lats and chest.',
      'Pull the weight back over your chest along the same arc.',
    ],
    cues: ['Keep the elbow bend fixed', 'Move only at the shoulders', 'Stop the stretch where your shoulders still feel comfortable'],
    mistakes: ['Bending the elbows so it turns into a triceps extension', 'Arching the lower back to get more range'],
    related: ['straight-arm-pulldown', 'chest-fly', 'lat-pulldown'],
    variants: [
      v('dumbbell', 'Pullover (Dumbbell)', 'dumbbell', 'Lie across or along a flat bench holding one dumbbell with both hands over your chest.', {
        aliases: ['DB pullover'],
      }),
      v('ez-bar', 'Pullover (EZ Bar)', 'ez_bar', 'Lie on a flat bench holding an EZ bar with a narrow grip over your chest.', {
        aliases: ['Barbell pullover'],
      }),
      v('cable', 'Lying Pullover (Cable)', 'cable', 'Place a flat bench in front of a low pulley with a straight bar and lie with your head toward the stack, holding the bar over your chest.', {
        aliases: ['Bench cable pullover'],
      }),
      v('selectorized', 'Pullover (Machine)', 'machine_selectorized', 'Adjust the seat so your shoulders line up with the machine pivot, set the pin and place your elbows or hands on the pads.', {
        primary: ['lats'],
        secondary: ['chest', 'triceps'],
        aliases: ['Machine pullover'],
      }),
    ],
  }),
];
