import { COMPOUND, family, HEAVY, HIGH_REP, ISOLATION, MACHINE, machineSetup, v, type FamilySpec } from './builder';

const RAISE_CUES = ['Lead with your elbows', 'Keep a soft bend in the elbows', 'Stop around shoulder height', 'Lower slower than you lift'];

export const SHOULDERS: FamilySpec[] = [
  family({
    family: 'shoulder-press',
    primary: ['front_delts'],
    secondary: ['triceps', 'side_delts', 'traps'],
    pattern: 'vertical_push',
    mechanic: 'compound',
    ...COMPOUND,
    aliases: ['Overhead press', 'Shoulder press'],
    steps: [
      'Brace your midsection and squeeze your glutes so your ribs stay down.',
      'Press the weight straight up until your arms are locked out overhead, moving your head slightly back to clear the path.',
      'Lower it under control to about chin or shoulder height.',
    ],
    cues: ['Stack your wrists over your elbows', 'Finish with the weight over the middle of your feet', 'Keep your forearms vertical', 'Exhale near the top'],
    mistakes: ['Leaning back and arching the lower back', 'Flaring the elbows straight out to the sides', 'Cutting the range short at the top'],
    related: ['arnold-press', 'landmine-press', 'push-press', 'incline-press', 'handstand-push-up'],
    variants: [
      v('barbell', 'Overhead Press (Barbell)', 'barbell', 'Set the bar in a rack at upper-chest height, grip it just outside shoulder width and unrack it onto the front of your shoulders.', {
        ...HEAVY,
        aliases: ['OHP', 'Military press', 'Standing press', 'Strict press'],
      }),
      v('barbell-seated', 'Seated Overhead Press (Barbell)', 'barbell', 'Set an upright bench inside a rack, sit with your back supported and unrack the bar from about chin height.', {
        ...HEAVY,
        aliases: ['Seated military press'],
      }),
      v('barbell-behind-neck', 'Behind-the-Neck Press (Barbell)', 'barbell', 'Set the bar in a rack at shoulder height, take a grip a little wider than for an overhead press and unrack it onto your upper back.', {
        ...COMPOUND,
        level: 'advanced',
        secondary: ['side_delts', 'triceps', 'traps'],
        aliases: ['BTN press', 'Behind-the-neck shoulder press', 'Behind-the-head press'],
        steps: [
          'Brace your midsection and keep your head neutral, slightly forward of the bar.',
          'Press the bar straight up from behind your head until your arms are locked out.',
          'Lower it under control only as far as your shoulders comfortably allow, around ear level.',
        ],
        cues: ['Use a lighter load than your overhead press', 'Only go as deep as your shoulder mobility allows'],
        mistakes: ['Pushing the head forward and down to make room', 'Bouncing the bar off the neck'],
      }),
      v('dumbbell', 'Seated Shoulder Press (Dumbbell)', 'dumbbell', 'Set a bench upright or one notch back, sit with your back supported and bring a dumbbell to each shoulder.', {
        level: 'beginner',
        aliases: ['Dumbbell shoulder press', 'DB shoulder press'],
      }),
      v('dumbbell-standing', 'Standing Shoulder Press (Dumbbell)', 'dumbbell', 'Stand with your feet hip-width apart and hold a dumbbell at each shoulder.', {
        aliases: ['Standing DB press'],
      }),
      v('dumbbell-neutral-grip', 'Neutral-Grip Shoulder Press (Dumbbell)', 'dumbbell', 'Sit on an upright bench holding a dumbbell at each shoulder with your palms facing each other.', {
        level: 'beginner',
        aliases: ['Hammer-grip shoulder press'],
      }),
      v('dumbbell-single-arm', 'Single-Arm Shoulder Press (Dumbbell)', 'dumbbell', 'Stand or sit tall holding one dumbbell at shoulder height, free hand on your hip.', {
        unilateral: true,
        secondary: ['triceps', 'side_delts', 'obliques'],
        aliases: ['One-arm DB press'],
        cues: ['Do not lean away from the weight'],
      }),
      v('kettlebell', 'Single-Arm Shoulder Press (Kettlebell)', 'kettlebell', 'Clean a kettlebell to the rack position at your shoulder, with the bell resting on the back of your forearm.', {
        unilateral: true,
        secondary: ['triceps', 'side_delts', 'obliques'],
        aliases: ['Kettlebell press', 'KB strict press'],
      }),
      v('kettlebell-double', 'Shoulder Press (Double Kettlebell)', 'kettlebell', 'Clean two kettlebells to the rack position at your shoulders.', {
        level: 'advanced',
        aliases: ['Double KB press'],
      }),
      v('smith', 'Shoulder Press (Smith Machine)', 'smith_machine', 'Place an upright bench under the Smith machine so the bar lowers just in front of your face, then grip it just outside shoulder width.', {
        ...MACHINE,
        aliases: ['Smith overhead press'],
      }),
      v('plate-loaded', 'Shoulder Press (Plate-Loaded)', 'machine_plate', machineSetup.plate('your shoulders'), {
        ...MACHINE,
        level: 'beginner',
      }),
      v('mts', 'Shoulder Press (MTS)', 'mts', machineSetup.mts('your shoulders'), {
        ...MACHINE,
        level: 'beginner',
        aliases: ['MTS overhead press'],
      }),
      v('selectorized', 'Shoulder Press (Machine)', 'machine_selectorized', machineSetup.stack('your shoulders'), {
        ...MACHINE,
        level: 'beginner',
        aliases: ['Shoulder press machine'],
      }),
      v('hammer-strength', 'Shoulder Press (Hammer Strength)', 'hammer_strength', machineSetup.plate('your shoulders'), {
        ...MACHINE,
        level: 'beginner',
        aliases: ['Hammer Strength overhead press', 'HS shoulder press'],
      }),
      v('band', 'Overhead Press (Band)', 'band', 'Stand on the middle of a resistance band and hold an end in each hand at shoulder height.', {
        ...ISOLATION,
        level: 'beginner',
        aliases: ['Resistance band shoulder press'],
      }),
      v('barbell-z-press', 'Z Press (Barbell)', 'barbell', 'Sit on the floor inside a rack with your legs straight and apart, and unrack the bar from about chin height.', {
        level: 'advanced',
        secondary: ['triceps', 'side_delts', 'abs', 'traps'],
        aliases: ['Z press'],
        cues: ['Sit tall without leaning back'],
      }),
      v('dumbbell-z-press', 'Z Press (Dumbbell)', 'dumbbell', 'Sit on the floor with your legs straight and apart, holding a dumbbell at each shoulder.', {
        level: 'advanced',
        secondary: ['triceps', 'side_delts', 'abs', 'traps'],
      }),
    ],
  }),

  family({
    family: 'arnold-press',
    primary: ['front_delts', 'side_delts'],
    secondary: ['triceps'],
    pattern: 'vertical_push',
    mechanic: 'compound',
    ...COMPOUND,
    steps: [
      'Start with the dumbbells in front of your shoulders, palms facing you.',
      'Press up while rotating your palms to face forward, finishing with arms straight overhead.',
      'Reverse the rotation as you lower back to the start.',
    ],
    cues: ['Rotate smoothly through the whole press', 'Keep your ribs down', 'Do not rush the lowering'],
    mistakes: ['Leaning back to finish the press', 'Using a weight too heavy to rotate under control'],
    related: ['shoulder-press', 'lateral-raise'],
    variants: [
      v('', 'Arnold Press', 'dumbbell', 'Sit on an upright bench with your back supported and a dumbbell in each hand at shoulder height.', {
        aliases: ['Seated Arnold press', 'Arnold dumbbell press'],
      }),
      v('standing', 'Standing Arnold Press', 'dumbbell', 'Stand with your feet hip-width apart holding a dumbbell in each hand at shoulder height.', {
        aliases: ['Arnold press (standing)', 'Standing Arnold dumbbell press'],
        secondary: ['triceps', 'abs'],
      }),
    ],
  }),

  family({
    family: 'landmine-press',
    primary: ['front_delts', 'chest'],
    secondary: ['triceps', 'abs'],
    pattern: 'vertical_push',
    mechanic: 'compound',
    level: 'beginner',
    ...COMPOUND,
    steps: [
      'Hold the end of the bar at shoulder height with your elbow tucked in front of your body.',
      'Press the bar up and forward until your arm is straight, letting your shoulder blade move with it.',
      'Lower it back to your shoulder under control.',
    ],
    cues: ['Brace so your torso does not twist', 'Reach slightly at the top', 'Keep your wrist straight'],
    mistakes: ['Leaning back to press the bar', 'Letting the elbow flare wide'],
    related: ['shoulder-press', 'incline-press'],
    variants: [
      v('', 'Landmine Press', 'landmine', 'Load the free end of a landmine bar and stand facing it, holding the end with both hands at chest height.', {
        aliases: ['Two-hand landmine press'],
        steps: ['Hold the end of the bar at upper-chest height with both hands, elbows tucked.', 'Press the bar up and forward until your arms are straight.', 'Lower it back to your chest under control.'],
      }),
      v('single-arm', 'Single-Arm Landmine Press', 'landmine', 'Stand in a split stance facing the landmine and hold the end of the bar at your shoulder with one hand.', {
        unilateral: true,
        aliases: ['One-arm landmine press'],
      }),
      v('half-kneeling', 'Half-Kneeling Landmine Press', 'landmine', 'Kneel on one knee facing the landmine and hold the end of the bar at the shoulder on the same side as the down knee.', {
        unilateral: true,
        secondary: ['triceps', 'abs', 'obliques'],
      }),
    ],
  }),

  family({
    family: 'lateral-raise',
    primary: ['side_delts'],
    secondary: ['front_delts', 'traps'],
    pattern: 'lateral_raise',
    mechanic: 'isolation',
    level: 'beginner',
    ...HIGH_REP,
    aliases: ['Side raise', 'Lat raise'],
    steps: [
      'Stand tall with a slight forward lean and the weight at your sides.',
      'Raise your arms out to the sides until your elbows reach about shoulder height.',
      'Lower slowly back to your sides without letting the weight rest.',
    ],
    cues: RAISE_CUES,
    mistakes: ['Swinging the weight up with the hips', 'Shrugging the shoulders toward the ears', 'Raising the hands higher than the elbows'],
    related: ['upright-row', 'y-raise', 'shoulder-press'],
    variants: [
      v('dumbbell', 'Lateral Raise (Dumbbell)', 'dumbbell', 'Stand with your feet hip-width apart holding a dumbbell at each side, palms facing in.', {
        aliases: ['Side lateral raise', 'DB lateral raise'],
      }),
      v('dumbbell-seated', 'Seated Lateral Raise (Dumbbell)', 'dumbbell', 'Sit on the end of a bench with your back tall, holding a dumbbell at each side.', {
        aliases: ['Seated side raise'],
      }),
      v('dumbbell-single-arm', 'Single-Arm Lateral Raise (Dumbbell)', 'dumbbell', 'Stand tall holding one dumbbell at your side and rest your free hand on your hip or a support.', {
        unilateral: true,
        aliases: ['One-arm dumbbell side raise'],
      }),
      v('dumbbell-lean-away', 'Lean-Away Lateral Raise (Dumbbell)', 'dumbbell', 'Hold a sturdy post with one hand and lean your body away from it, holding a dumbbell in the other hand.', {
        unilateral: true,
        aliases: ['Leaning lateral raise'],
      }),
      v('dumbbell-lying', 'Lying Incline Lateral Raise (Dumbbell)', 'dumbbell', 'Lie on your side on a bench set to about 30 to 45 degrees, holding a dumbbell in your top hand in front of your hips.', {
        unilateral: true,
        aliases: ['Side-lying lateral raise'],
      }),
      v('cable-single-arm', 'Single-Arm Lateral Raise (Cable)', 'cable', 'Set a pulley at the lowest position, stand side-on to the stack and hold the handle in your far hand in front of your hips.', {
        unilateral: true,
        aliases: ['Cable lateral raise', 'One-arm cable side raise'],
      }),
      v('cable', 'Two-Arm Lateral Raise (Cable)', 'cable', 'Set both pulleys low, cross the cables and hold the left handle in your right hand and the right handle in your left hand.', {
        aliases: ['Cable crossover lateral raise'],
      }),
      v('cable-lean-away', 'Lean-Away Lateral Raise (Cable)', 'cable', 'Set a pulley low, hold the frame with your near hand and lean away while holding the handle in your far hand.', {
        unilateral: true,
        aliases: ['Leaning cable lateral raise'],
      }),
      v('selectorized', 'Lateral Raise (Machine)', 'machine_selectorized', 'Adjust the seat so your shoulders line up with the machine pivots and the pads rest against the outside of your arms, then set the pin.', {
        aliases: ['Lateral raise machine', 'Machine side raise'],
      }),
      v(
        'plate-loaded',
        'Lateral Raise (Plate-Loaded)',
        'machine_plate',
        'Adjust the seat so your shoulders line up with the machine pivots and the pads rest against the outside of your arms, then load the same plates on each side.',
      ),
      v('band', 'Lateral Raise (Band)', 'band', 'Stand on the middle of a resistance band and hold an end in each hand at your sides.', {
        aliases: ['Resistance band side raise'],
      }),
    ],
  }),

  family({
    family: 'front-raise',
    primary: ['front_delts'],
    secondary: ['side_delts', 'chest'],
    pattern: 'front_raise',
    mechanic: 'isolation',
    level: 'beginner',
    ...ISOLATION,
    steps: [
      'Stand tall with the weight in front of your thighs and your midsection braced.',
      'Raise the weight forward with nearly straight arms until it reaches about shoulder height.',
      'Lower it slowly back to your thighs.',
    ],
    cues: ['Keep your torso still', 'Keep a soft bend in the elbows', 'Pause briefly at the top'],
    mistakes: ['Swinging the weight up with the lower back', 'Raising far above shoulder height', 'Shrugging the shoulders'],
    related: ['lateral-raise', 'shoulder-press'],
    variants: [
      v('dumbbell', 'Front Raise (Dumbbell)', 'dumbbell', 'Hold a dumbbell in each hand in front of your thighs with palms facing your body or each other.', {
        aliases: ['DB front raise'],
      }),
      v('barbell', 'Front Raise (Barbell)', 'barbell', 'Hold a light barbell or EZ bar in front of your thighs with an overhand, shoulder-width grip.'),
      v('plate', 'Front Raise (Plate)', 'other', 'Hold a weight plate with both hands at the sides of the plate in front of your thighs.', {
        aliases: ['Plate raise'],
      }),
      v('cable', 'Front Raise (Cable)', 'cable', 'Attach a straight bar or rope to a low pulley, face away from the stack and hold it in front of your thighs.'),
      v('band', 'Front Raise (Band)', 'band', 'Stand on the middle of a resistance band and hold an end in each hand in front of your thighs.'),
    ],
  }),

  family({
    family: 'rear-delt-fly',
    primary: ['rear_delts'],
    secondary: ['upper_back', 'traps'],
    pattern: 'rear_delt_fly',
    mechanic: 'isolation',
    level: 'beginner',
    ...HIGH_REP,
    aliases: ['Reverse fly', 'Rear delt raise'],
    steps: [
      'Start with your arms extended in front of you and a soft bend in the elbows.',
      'Sweep your arms out and back in a wide arc until they are in line with your body.',
      'Return slowly to the start without letting the weight rest.',
    ],
    cues: ['Lead with the backs of your hands', 'Keep your shoulders down', 'Think wide, not back'],
    mistakes: ['Squeezing the shoulder blades so hard that the upper back takes over', 'Swinging the torso', 'Bending the elbows more as the set goes on'],
    related: ['face-pull', 'rear-delt-row', 'band-pull-apart'],
    variants: [
      v('dumbbell', 'Bent-Over Reverse Fly (Dumbbell)', 'dumbbell', 'Hold a dumbbell in each hand and hinge forward at the hips until your torso is close to parallel, arms hanging down.', {
        aliases: ['Bent-over rear delt fly', 'DB reverse fly'],
      }),
      v('dumbbell-chest-supported', 'Chest-Supported Reverse Fly (Dumbbell)', 'dumbbell', 'Lie face down on a bench set to about 30 degrees with a dumbbell hanging from each hand.', {
        aliases: ['Incline rear delt fly', 'Prone rear delt fly'],
      }),
      v('reverse-pec-deck', 'Reverse Pec Deck (Machine)', 'machine_selectorized', 'Set the handles of a pec deck to the rear position, adjust the seat so the handles are at shoulder height and sit facing the pad.', {
        aliases: ['Reverse machine fly', 'Rear delt machine'],
      }),
      v('cable', 'Reverse Fly (Cable)', 'cable', 'Set two pulleys at about shoulder height, cross the cables and hold the left cable in your right hand and the right cable in your left hand.', {
        aliases: ['Cable rear delt fly', 'Reverse cable crossover'],
      }),
      v('cable-single-arm', 'Single-Arm Rear Delt Fly (Cable)', 'cable', 'Set a pulley at shoulder height, stand side-on to it and hold the handle in your far hand across your body.', {
        unilateral: true,
      }),
      v('plate-loaded', 'Rear Delt Fly (Plate-Loaded)', 'machine_plate', 'Adjust the seat so the handles are at shoulder height, sit facing the pad and load the same plates on each side.'),
      v('band', 'Reverse Fly (Band)', 'band', 'Anchor a resistance band at chest height, face it and hold an end in each hand with your arms extended.'),
    ],
  }),

  family({
    family: 'face-pull',
    primary: ['rear_delts'],
    secondary: ['upper_back', 'traps'],
    pattern: 'rear_delt_fly',
    mechanic: 'compound',
    level: 'beginner',
    ...HIGH_REP,
    steps: [
      'Stand tall facing the anchor with your arms extended and a slight lean back.',
      'Pull the rope toward your face, splitting the ends apart and finishing with your hands beside your ears.',
      'Return slowly until your arms are straight.',
    ],
    cues: ['Rotate your thumbs back at the end', 'Keep your elbows high', 'Pause for a moment at your face'],
    mistakes: ['Pulling to the chest instead of the face', 'Leaning far back to move more weight', 'Shrugging at the end of the pull'],
    related: ['rear-delt-fly', 'band-pull-apart', 'rear-delt-row'],
    variants: [
      v('cable', 'Face Pull (Cable)', 'cable', 'Attach a rope to a pulley at about eye level and hold one end in each hand with your palms facing in.', {
        aliases: ['Face pull', 'Rope face pull'],
      }),
      v('cable-seated', 'Seated Face Pull (Cable)', 'cable', 'Attach a rope to a high pulley, sit on a bench facing it and hold one end in each hand.'),
      v('band', 'Face Pull (Band)', 'band', 'Anchor a resistance band at about eye level and hold an end in each hand with your arms extended.', {
        aliases: ['Banded face pull'],
      }),
    ],
  }),

  family({
    family: 'rear-delt-row',
    primary: ['rear_delts', 'upper_back'],
    secondary: ['biceps', 'traps'],
    pattern: 'horizontal_pull',
    mechanic: 'compound',
    ...ISOLATION,
    steps: [
      'Brace with your torso inclined forward and arms straight.',
      'Row toward your upper chest with your elbows flared out at about 75 to 90 degrees from your sides.',
      'Lower under control until your arms are straight.',
    ],
    cues: ['Keep your wrists relaxed', 'Pull your elbows out wide', 'Use a lighter load than for a normal row'],
    mistakes: ['Tucking the elbows so the lats take over', 'Heaving the weight with the lower back'],
    related: ['rear-delt-fly', 'face-pull', 'bent-over-row'],
    variants: [
      v('barbell', 'Rear Delt Row (Barbell)', 'barbell', 'Hold a barbell with a wide overhand grip and hinge forward until your torso is close to parallel.', {
        aliases: ['Wide-grip barbell row to chest'],
      }),
      v('dumbbell', 'Rear Delt Row (Dumbbell)', 'dumbbell', 'Lie face down on an incline bench or hinge forward, holding a dumbbell in each hand with palms facing your feet.', {
        aliases: ['DB rear delt row'],
      }),
      v('cable', 'Rear Delt Row (Cable)', 'cable', 'Attach a straight bar or rope to a pulley at chest height and step back holding it with an overhand grip.'),
    ],
  }),

  family({
    family: 'upright-row',
    primary: ['side_delts', 'traps'],
    secondary: ['front_delts', 'biceps'],
    pattern: 'lateral_raise',
    mechanic: 'compound',
    ...ISOLATION,
    steps: [
      'Stand tall with the weight in front of your thighs and your hands about shoulder-width apart or wider.',
      'Pull the weight up close to your body by lifting your elbows out to the sides.',
      'Stop when your elbows reach about shoulder height, then lower under control.',
    ],
    cues: ['Lead with the elbows', 'Use a grip at least shoulder-width', 'Keep the weight close to your body'],
    mistakes: ['Pulling the elbows far above shoulder height', 'Using a very narrow grip that pinches the shoulders', 'Leaning back to swing the weight'],
    related: ['lateral-raise', 'shrug', 'high-pull'],
    variants: [
      v('barbell', 'Upright Row (Barbell)', 'barbell', 'Hold a barbell in front of your thighs with an overhand grip about shoulder-width apart.', {
        aliases: ['BB upright row'],
      }),
      v('ez-bar', 'Upright Row (EZ Bar)', 'ez_bar', 'Hold an EZ bar in front of your thighs on the angled grips with your hands about shoulder-width apart.'),
      v('dumbbell', 'Upright Row (Dumbbell)', 'dumbbell', 'Hold a dumbbell in each hand in front of your thighs with palms facing your body.', {
        aliases: ['DB upright row'],
      }),
      v('cable', 'Upright Row (Cable)', 'cable', 'Attach a straight bar or rope to a low pulley and hold it in front of your thighs with an overhand grip.'),
      v('smith', 'Upright Row (Smith Machine)', 'smith_machine', 'Set the Smith bar at mid-thigh height and grip it overhand about shoulder-width apart.'),
      v('band', 'Upright Row (Band)', 'band', 'Stand on the middle of a resistance band and hold both ends in front of your thighs.'),
    ],
  }),

  family({
    family: 'y-raise',
    primary: ['side_delts', 'traps'],
    secondary: ['rear_delts', 'upper_back'],
    pattern: 'lateral_raise',
    mechanic: 'isolation',
    level: 'beginner',
    ...HIGH_REP,
    steps: ['Start with your arms hanging down and thumbs pointing up.', 'Raise your arms up and out into a Y shape, in line with your body.', 'Lower slowly to the start.'],
    cues: ['Pull your shoulder blades down as you raise', 'Use a light weight', 'Keep your neck relaxed'],
    mistakes: ['Shrugging the shoulders up', 'Arching the lower back to lift higher'],
    related: ['lateral-raise', 'prone-ytw', 'rear-delt-fly'],
    variants: [
      v('dumbbell', 'Incline Y-Raise (Dumbbell)', 'dumbbell', 'Lie face down on a bench set to about 30 to 45 degrees with a light dumbbell hanging from each hand.', {
        aliases: ['Incline Y raise', 'Prone Y raise with dumbbells'],
      }),
      v('cable', 'Y-Raise (Cable)', 'cable', 'Set two pulleys low, cross the cables and stand tall holding one handle in each hand in front of your hips.', {
        aliases: ['Cable Y raise'],
      }),
      v('band', 'Y-Raise (Band)', 'band', 'Stand on the middle of a resistance band and hold an end in each hand in front of your thighs.'),
    ],
  }),

  family({
    family: 'cuban-press',
    primary: ['rear_delts', 'side_delts'],
    secondary: ['front_delts', 'traps', 'upper_back'],
    pattern: 'other',
    mechanic: 'compound',
    ...ISOLATION,
    steps: [
      'Raise the weights in an upright row until your elbows reach shoulder height.',
      'Rotate your forearms up and back so your hands point to the ceiling, elbows staying at shoulder height.',
      'Press the weights overhead, then reverse each step back to the start.',
    ],
    cues: ['Use a very light weight', 'Move slowly through each step', 'Keep your elbows level during the rotation'],
    mistakes: ['Letting the elbows drop during the rotation', 'Using a load that forces you to rush'],
    related: ['shoulder-external-rotation', 'face-pull', 'shoulder-press'],
    variants: [
      v('dumbbell', 'Cuban Press (Dumbbell)', 'dumbbell', 'Stand tall with a light dumbbell in each hand in front of your thighs.', {
        aliases: ['Cuban press'],
      }),
      v('band', 'Cuban Press (Band)', 'band', 'Stand on the middle of a light resistance band and hold an end in each hand in front of your thighs.'),
    ],
  }),

  family({
    family: 'handstand-push-up',
    primary: ['front_delts', 'triceps'],
    secondary: ['side_delts', 'traps', 'abs'],
    pattern: 'vertical_push',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'advanced',
    repRange: [3, 8],
    restSec: 120,
    aliases: ['HSPU'],
    steps: [
      'Brace your midsection and keep your body as straight as the position allows.',
      'Lower your head toward the floor, keeping your elbows at about 45 degrees and forming a tripod with your hands and head.',
      'Press back up until your arms are straight.',
    ],
    cues: ['Keep your weight over your hands', 'Lower slowly and touch lightly', 'Push the floor away at the top'],
    mistakes: ['Dropping onto the head', 'Letting the elbows flare straight out', 'Arching the lower back'],
    related: ['shoulder-press', 'handstand', 'push-up'],
    variants: [
      v('pike', 'Pike Push-Up', 'bodyweight', 'Start in a downward-dog position with your hips high, hands shoulder-width apart and feet close to your hands.', {
        level: 'beginner',
        repRange: [6, 12],
        aliases: ['Pike pushup'],
      }),
      v('elevated-pike', 'Elevated Pike Push-Up', 'bodyweight', 'Place your feet on a box or bench and walk your hands back until your hips are stacked close to over your shoulders.', {
        level: 'intermediate',
        repRange: [5, 10],
        aliases: ['Feet-elevated pike push-up', 'Box pike push-up'],
      }),
      v('wall', 'Wall Handstand Push-Up', 'bodyweight', 'Kick up into a handstand facing away from a wall with your hands about a hand-length from the wall and your heels resting on it.', {
        aliases: ['Wall HSPU'],
      }),
      v('eccentric', 'Eccentric Handstand Push-Up', 'bodyweight', 'Kick up into a wall handstand with your hands about a hand-length from the wall.', {
        level: 'intermediate',
        repRange: [3, 5],
        aliases: ['Negative handstand push-up'],
        steps: ['Brace your midsection with your heels on the wall.', 'Lower your head to the floor slowly over three to five seconds.', 'Come down from the handstand, reset and repeat.'],
      }),
      v('deficit', 'Deficit Handstand Push-Up', 'bodyweight', 'Place your hands on two parallettes or stacked plates near a wall and kick up into a handstand with your heels on the wall.', {
        repRange: [2, 6],
        aliases: ['Deficit HSPU'],
      }),
      v('freestanding', 'Freestanding Handstand Push-Up', 'bodyweight', 'Kick up into a balanced freestanding handstand on a padded floor with space around you.', {
        repRange: [1, 5],
        aliases: ['Free HSPU'],
        cues: ['Use your fingers to correct balance'],
      }),
    ],
  }),
];
