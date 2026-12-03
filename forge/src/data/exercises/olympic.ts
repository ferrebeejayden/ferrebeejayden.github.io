import { family, v, type FamilySpec } from './builder';

const OLY_REP: [number, number] = [1, 5];
const OLY_REST = 150;

const CLEAN_CUES = [
  'Keep the bar close to your body the whole way up',
  'Finish the pull by extending your hips, knees and ankles',
  'Pull yourself under the bar quickly',
  'Meet the bar with your elbows high and forward',
];

const CLEAN_MISTAKES = ['Pulling early with the arms', 'Letting the bar swing away from the body', 'Catching the bar with low elbows', 'Adding load before the technique is consistent'];

const SNATCH_CUES = ['Keep the bar close and brush your hips', 'Punch up into the bar as you drop under it', 'Lock your arms firmly overhead', 'Keep your eyes forward'];

const SNATCH_MISTAKES = ['Bending the arms early in the pull', 'Letting the bar loop forward', 'Catching with soft elbows', 'Training heavy snatches without coaching or a safe dumping area'];

export const OLYMPIC: FamilySpec[] = [
  family({
    family: 'clean',
    primary: ['quads', 'glutes', 'hamstrings', 'traps'],
    secondary: ['upper_back', 'lower_back', 'calves', 'front_delts'],
    pattern: 'olympic',
    mechanic: 'compound',
    category: 'olympic',
    level: 'advanced',
    repRange: OLY_REP,
    restSec: OLY_REST,
    steps: [
      'Brace and lift the bar by pushing through the floor, keeping your shoulders over the bar.',
      'As the bar passes mid-thigh, extend your hips, knees and ankles explosively.',
      'Pull yourself under the bar and catch it on the front of your shoulders in a full front squat, then stand up.',
    ],
    cues: CLEAN_CUES,
    mistakes: CLEAN_MISTAKES,
    related: ['clean-and-jerk', 'clean-pull', 'front-squat', 'snatch'],
    variants: [
      v('', 'Squat Clean (Barbell)', 'barbell', 'Stand with the bar over your mid-foot, feet hip-width apart, and grip it just outside your legs with a hook grip.', {
        aliases: ['Clean', 'Full clean'],
      }),
      v('power', 'Power Clean (Barbell)', 'barbell', 'Stand with the bar over your mid-foot, feet hip-width apart, and grip it just outside your legs with a hook grip.', {
        aliases: ['Barbell power clean'],
        level: 'intermediate',
        repRange: [2, 5],
        steps: [
          'Brace and lift the bar by pushing through the floor, keeping your shoulders over the bar.',
          'As the bar passes mid-thigh, extend your hips, knees and ankles explosively.',
          'Pull yourself under the bar and catch it on the front of your shoulders in a partial squat, above parallel, then stand tall.',
        ],
      }),
      v('hang', 'Hang Clean (Barbell)', 'barbell', 'Deadlift the bar to standing, then lower it to just above your knees by pushing your hips back.', {
        aliases: ['Barbell hang clean', 'Clean from the hang'],
        steps: [
          'Hold the hang position with your shoulders slightly in front of the bar.',
          'Drive explosively through your legs and hips to extend fully.',
          'Pull under and catch the bar in a full front squat, then stand up.',
        ],
      }),
      v('hang-power', 'Hang Power Clean (Barbell)', 'barbell', 'Deadlift the bar to standing, then lower it to just above your knees by pushing your hips back.', {
        level: 'intermediate',
        repRange: [2, 5],
        aliases: ['HPC'],
        steps: [
          'Hold the hang position with your shoulders slightly in front of the bar.',
          'Drive explosively through your legs and hips to extend fully.',
          'Pull under and catch the bar in a partial squat, above parallel, then stand tall.',
        ],
      }),
      v('high-hang', 'High-Hang Power Clean (Barbell)', 'barbell', 'Deadlift the bar to standing, then slide it down to the top of your thighs by hinging slightly.', {
        level: 'intermediate',
        repRange: [2, 5],
        aliases: ['Pockets clean'],
        steps: [
          'Keep your torso nearly upright with the bar in contact with your upper thighs.',
          'Jump the bar up by extending your hips and knees quickly.',
          'Pull under and catch it in a partial squat, then stand tall.',
        ],
      }),
      v('muscle', 'Muscle Clean (Barbell)', 'barbell', 'Stand with the bar over your mid-foot and grip it just outside your legs.', {
        aliases: ['Barbell muscle clean'],
        level: 'intermediate',
        repRange: [3, 5],
        steps: [
          'Lift the bar with a strong pull, extending your hips, knees and ankles fully.',
          'Keep pulling with high elbows and turn the bar over onto your shoulders without dropping into a squat.',
          'Lower the bar and reset for the next rep.',
        ],
      }),
      v('block', 'Block Clean (Barbell)', 'barbell', 'Set the bar on blocks so it starts at or just above knee height, and grip it with a hook grip.', {
        aliases: ['Clean from blocks'],
      }),
      v('dumbbell-power', 'Power Clean (Dumbbell)', 'dumbbell', 'Stand with a dumbbell in each hand hanging at your sides or just outside your knees.', {
        level: 'intermediate',
        repRange: [3, 6],
        restSec: 90,
        steps: [
          'Hinge slightly with your back flat and the dumbbells at knee height.',
          'Extend your hips and knees explosively and pull the dumbbells up close to your body.',
          'Drop slightly under them and catch them on your shoulders, then stand tall.',
        ],
      }),
      v('dumbbell-hang', 'Hang Clean (Dumbbell)', 'dumbbell', 'Stand tall with a dumbbell in each hand at your thighs.', {
        level: 'intermediate',
        repRange: [3, 6],
        restSec: 90,
        steps: [
          'Hinge until the dumbbells are just above your knees.',
          'Extend your hips explosively and pull the dumbbells up close to your body.',
          'Drop into a squat as you catch them on your shoulders, then stand tall.',
        ],
      }),
      v('kettlebell', 'Clean (Kettlebell)', 'kettlebell', 'Stand with a kettlebell on the floor between your feet and grip the handle with one hand.', {
        level: 'intermediate',
        unilateral: true,
        repRange: [5, 10],
        restSec: 90,
        aliases: ['KB clean'],
        steps: [
          'Hike the kettlebell back between your legs with a flat back.',
          'Snap your hips forward and guide the bell up close to your body.',
          'Let it roll around your hand into the rack position against your forearm and chest.',
        ],
        mistakes: ['Letting the bell flip over and bang the forearm'],
      }),
    ],
  }),

  family({
    family: 'snatch',
    primary: ['quads', 'glutes', 'hamstrings', 'traps'],
    secondary: ['upper_back', 'lower_back', 'front_delts', 'side_delts', 'triceps'],
    pattern: 'olympic',
    mechanic: 'compound',
    category: 'olympic',
    level: 'advanced',
    repRange: OLY_REP,
    restSec: OLY_REST,
    steps: [
      'Brace and lift the bar by pushing through the floor, keeping it close to your shins.',
      'As the bar reaches your upper thighs, extend your hips, knees and ankles explosively.',
      'Pull yourself under the bar and catch it overhead with locked arms in a full overhead squat, then stand up.',
    ],
    cues: SNATCH_CUES,
    mistakes: SNATCH_MISTAKES,
    related: ['clean', 'snatch-balance', 'overhead-squat', 'high-pull'],
    variants: [
      v('', 'Squat Snatch (Barbell)', 'barbell', 'Stand with the bar over your mid-foot and grip it wide, so the bar sits in your hip crease when standing, using a hook grip.', {
        aliases: ['Snatch', 'Full snatch'],
      }),
      v('power', 'Power Snatch (Barbell)', 'barbell', 'Stand with the bar over your mid-foot and take a wide snatch grip with a hook grip.', {
        aliases: ['Barbell power snatch'],
        steps: [
          'Brace and lift the bar by pushing through the floor, keeping it close to your shins.',
          'As the bar reaches your upper thighs, extend your hips, knees and ankles explosively.',
          'Pull under and catch the bar overhead with locked arms in a partial squat, then stand tall.',
        ],
      }),
      v('hang', 'Hang Snatch (Barbell)', 'barbell', 'Deadlift the bar to standing with a snatch grip, then lower it to just above your knees.', {
        aliases: ['Barbell hang snatch', 'Snatch from the hang'],
        steps: [
          'Hold the hang position with your shoulders slightly in front of the bar.',
          'Drive explosively through your legs and hips, brushing the bar against your hips.',
          'Pull under and catch it overhead in a full squat, then stand up.',
        ],
      }),
      v('hang-power', 'Hang Power Snatch (Barbell)', 'barbell', 'Deadlift the bar to standing with a snatch grip, then lower it to just above your knees.', {
        aliases: ['HPS'],
        steps: [
          'Hold the hang position with your shoulders slightly in front of the bar.',
          'Drive explosively through your legs and hips, brushing the bar against your hips.',
          'Pull under and catch it overhead in a partial squat, then stand tall.',
        ],
      }),
      v('muscle', 'Muscle Snatch (Barbell)', 'barbell', 'Stand with the bar over your mid-foot and take a wide snatch grip.', {
        aliases: ['Barbell muscle snatch'],
        level: 'intermediate',
        repRange: [3, 5],
        steps: [
          'Lift the bar and extend your hips, knees and ankles fully.',
          'Keep pulling with high elbows and turn the bar over into a locked-out overhead position without dropping into a squat.',
          'Lower the bar under control and reset.',
        ],
      }),
      v('dumbbell', 'Snatch (Dumbbell)', 'dumbbell', 'Stand with a dumbbell on the floor between your feet and grip it with one hand.', {
        level: 'intermediate',
        unilateral: true,
        repRange: [3, 8],
        restSec: 90,
        aliases: ['Single-arm dumbbell snatch', 'DB snatch'],
        steps: [
          'Squat down with a flat back and grip the dumbbell.',
          'Drive explosively through your legs and hips, pulling the dumbbell up close to your body.',
          'Punch it overhead to a locked arm as you drop slightly under it, then stand tall.',
        ],
      }),
      v('kettlebell', 'Snatch (Kettlebell)', 'kettlebell', 'Stand with a kettlebell on the floor in front of you and grip the handle with one hand.', {
        level: 'intermediate',
        unilateral: true,
        repRange: [5, 10],
        restSec: 90,
        aliases: ['KB snatch'],
        steps: [
          'Hike the kettlebell back between your legs with a flat back.',
          'Snap your hips forward and pull the bell up close to your body.',
          'Punch your hand through as the bell rolls over, finishing with a locked arm overhead.',
        ],
        mistakes: ['Letting the bell crash onto the forearm'],
      }),
    ],
  }),

  family({
    family: 'clean-and-jerk',
    primary: ['quads', 'glutes', 'front_delts', 'traps'],
    secondary: ['hamstrings', 'triceps', 'upper_back', 'calves'],
    pattern: 'olympic',
    mechanic: 'compound',
    category: 'olympic',
    level: 'advanced',
    repRange: [1, 3],
    restSec: 180,
    aliases: ['C&J'],
    steps: [
      'Clean the bar from the floor to the front of your shoulders and stand up.',
      'Reset your feet and grip, dip straight down a few inches and drive the bar up.',
      'Split or drop under the bar to lock it out overhead, then bring your feet together and stand still.',
    ],
    cues: ['Keep the dip short and vertical', 'Drive your head through at lockout', ...CLEAN_CUES.slice(0, 2)],
    mistakes: ['Dipping with the knees caving forward', 'Pressing out a soft lockout', ...CLEAN_MISTAKES.slice(0, 2)],
    related: ['clean', 'jerk', 'push-press'],
    variants: [
      v('', 'Clean and Jerk (Barbell)', 'barbell', 'Stand with the bar over your mid-foot and grip it just outside your legs with a hook grip.', {
        aliases: ['Clean & jerk'],
      }),
      v('power', 'Power Clean and Jerk (Barbell)', 'barbell', 'Stand with the bar over your mid-foot and grip it just outside your legs with a hook grip.', {
        aliases: ['Power clean and push jerk', 'Power C&J'],
        level: 'intermediate',
        steps: [
          'Power clean the bar to the front of your shoulders, catching it above parallel.',
          'Dip straight down a few inches and drive the bar up.',
          'Push or split under the bar to lock it out overhead, then stand still.',
        ],
      }),
      v('dumbbell', 'Clean and Jerk (Dumbbell)', 'dumbbell', 'Stand with a dumbbell in each hand or one dumbbell in one hand outside your knees.', {
        level: 'intermediate',
        repRange: [3, 6],
        restSec: 90,
        steps: ['Clean the dumbbells to your shoulders with a quick hip drive.', 'Dip and drive them overhead, moving your feet under them.', 'Stand tall with locked arms, then lower the dumbbells under control.'],
      }),
    ],
  }),

  family({
    family: 'jerk',
    primary: ['front_delts', 'triceps', 'quads'],
    secondary: ['glutes', 'side_delts', 'traps', 'abs'],
    pattern: 'olympic',
    mechanic: 'compound',
    category: 'olympic',
    level: 'advanced',
    repRange: [1, 5],
    restSec: OLY_REST,
    steps: [
      'Brace with the bar on the front of your shoulders and your weight across your whole foot.',
      'Dip a few inches straight down and drive explosively up through your legs.',
      'Move under the bar quickly to catch it on locked arms, then recover to standing with the bar overhead.',
    ],
    cues: ['Keep the dip short and upright', 'Drive the bar straight up', 'Lock your elbows on landing'],
    mistakes: ['Dipping too deep or forward', 'Pressing the bar out after catching it', 'Landing with the feet too narrow'],
    related: ['push-press', 'clean-and-jerk', 'shoulder-press'],
    variants: [
      v('split', 'Split Jerk', 'barbell', 'Take the bar from a rack onto the front of your shoulders with a clean-width grip.', {
        aliases: ['Jerk'],
        cues: ['Land in a split with your front shin vertical'],
      }),
      v('push', 'Push Jerk', 'barbell', 'Take the bar from a rack onto the front of your shoulders with a clean-width grip.', {
        aliases: ['Barbell push jerk'],
        level: 'intermediate',
        cues: ['Land with your feet in a slightly wider stance in a partial squat'],
      }),
      v('power', 'Power Jerk', 'barbell', 'Take the bar from a rack onto the front of your shoulders with a clean-width grip.', {
        aliases: ['Barbell power jerk'],
        cues: ['Jump your feet out slightly and land in a quarter squat'],
      }),
    ],
  }),

  family({
    family: 'push-press',
    primary: ['front_delts', 'triceps'],
    secondary: ['quads', 'glutes', 'side_delts', 'traps'],
    pattern: 'vertical_push',
    mechanic: 'compound',
    category: 'olympic',
    level: 'intermediate',
    repRange: [3, 6],
    restSec: OLY_REST,
    steps: [
      'Brace with the weight at your shoulders and your feet hip-width apart.',
      'Dip a few inches by bending your knees, keeping your torso upright.',
      'Drive up through your legs and press the weight overhead to locked arms, then lower it to your shoulders.',
    ],
    cues: ['Keep the dip short and straight down', 'Use the leg drive, then finish with your arms', 'Keep your ribs down at lockout'],
    mistakes: ['Dipping forward onto the toes', 'Pressing before the legs finish driving', 'Leaning back at lockout'],
    related: ['shoulder-press', 'jerk', 'thruster'],
    variants: [
      v('barbell', 'Push Press (Barbell)', 'barbell', 'Take the bar from a rack onto the front of your shoulders with a grip just outside shoulder width.', {
        aliases: ['Push press'],
      }),
      v('dumbbell', 'Push Press (Dumbbell)', 'dumbbell', 'Hold a dumbbell at each shoulder with your palms facing in or forward.', {
        repRange: [5, 8],
        restSec: 120,
        aliases: ['DB push press'],
      }),
      v('kettlebell', 'Push Press (Kettlebell)', 'kettlebell', 'Clean a kettlebell to the rack position at one shoulder.', {
        unilateral: true,
        repRange: [5, 8],
        restSec: 120,
        aliases: ['KB push press'],
      }),
    ],
  }),

  family({
    family: 'clean-pull',
    primary: ['hamstrings', 'glutes', 'traps'],
    secondary: ['quads', 'lower_back', 'upper_back', 'forearms'],
    pattern: 'olympic',
    mechanic: 'compound',
    category: 'olympic',
    repRange: [2, 5],
    restSec: OLY_REST,
    steps: [
      'Brace and lift the bar from the floor with the same position you use for the lift.',
      'As the bar passes mid-thigh, extend your hips, knees and ankles explosively and shrug.',
      'Lower the bar under control and reset.',
    ],
    cues: ['Keep your arms long until full extension', 'Keep the bar close', 'Finish tall on your toes'],
    mistakes: ['Bending the arms early', 'Leaning back excessively at the top'],
    related: ['high-pull', 'clean', 'deadlift'],
    variants: [
      v('', 'Clean Pull', 'barbell', 'Stand with the bar over your mid-foot and grip it just outside your legs with a hook grip.', {
        aliases: ['Barbell clean pull'],
      }),
      v('snatch', 'Snatch Pull', 'barbell', 'Stand with the bar over your mid-foot and grip it with a wide snatch grip and hook grip.', {
        aliases: ['Barbell snatch pull'],
        secondary: ['quads', 'lower_back', 'upper_back', 'forearms', 'rear_delts'],
      }),
    ],
  }),

  family({
    family: 'high-pull',
    primary: ['traps', 'side_delts'],
    secondary: ['glutes', 'hamstrings', 'upper_back', 'rear_delts'],
    pattern: 'olympic',
    mechanic: 'compound',
    category: 'olympic',
    level: 'intermediate',
    repRange: [3, 6],
    restSec: 120,
    steps: [
      'Start in a hang just above your knees with your back flat.',
      'Extend your hips and knees explosively, then pull the weight up with your elbows high and out.',
      'Let the weight come back down under control to the hang.',
    ],
    cues: ['Legs first, then arms', 'Keep the weight close', 'Lead with your elbows'],
    mistakes: ['Turning it into an arm-only upright row', 'Letting the weight drift forward'],
    related: ['clean-pull', 'upright-row', 'kettlebell-swing'],
    variants: [
      v('clean', 'Clean High Pull (Barbell)', 'barbell', 'Hold a barbell with a clean-width grip and stand tall.', {
        aliases: ['Barbell high pull'],
      }),
      v('snatch', 'Snatch-Grip High Pull (Barbell)', 'barbell', 'Hold a barbell with a wide snatch grip and stand tall.', {
        aliases: ['Snatch high pull'],
      }),
      v('kettlebell', 'High Pull (Kettlebell)', 'kettlebell', 'Stand with a kettlebell between your feet and grip the handle with both hands.', {
        loadType: 'total',
        repRange: [6, 10],
        restSec: 90,
        aliases: ['KB high pull', 'Sumo high pull'],
      }),
      v('dumbbell', 'High Pull (Dumbbell)', 'dumbbell', 'Hold a dumbbell in each hand in front of your thighs.', {
        repRange: [6, 10],
        restSec: 90,
      }),
    ],
  }),

  family({
    family: 'snatch-balance',
    primary: ['quads', 'front_delts'],
    secondary: ['glutes', 'triceps', 'traps', 'abs'],
    pattern: 'olympic',
    mechanic: 'compound',
    category: 'olympic',
    level: 'advanced',
    repRange: [2, 5],
    restSec: OLY_REST,
    steps: ['Dip slightly and drive the bar up off your shoulders.', 'Pull yourself down under it quickly into a full overhead squat, locking your arms.', 'Stabilize at the bottom, then stand up with the bar overhead.'],
    cues: ['Move your feet fast into the landing', 'Punch up hard against the bar', 'Keep your chest up at the bottom'],
    mistakes: ['Catching with soft elbows', 'Landing with the heels up'],
    related: ['overhead-squat', 'snatch'],
    variants: [
      v('', 'Snatch Balance', 'barbell', 'Take the bar from a rack across your upper back with a wide snatch grip.', {
        aliases: ['Barbell snatch balance', 'Snatch balance drill'],
      }),
    ],
  }),

  family({
    family: 'overhead-squat',
    primary: ['quads', 'glutes'],
    secondary: ['front_delts', 'side_delts', 'traps', 'abs', 'upper_back'],
    pattern: 'squat',
    mechanic: 'compound',
    category: 'olympic',
    level: 'advanced',
    repRange: [3, 6],
    restSec: OLY_REST,
    aliases: ['OHS'],
    steps: [
      'Lock your arms overhead and push up into the weight with your shoulders active.',
      'Squat down as deep as you can while keeping the weight over the middle of your feet.',
      'Stand back up without letting your arms bend or drift forward.',
    ],
    cues: ['Push up into the bar', 'Keep your chest tall', 'Stack the weight over mid-foot'],
    mistakes: ['Letting the weight drift forward', 'Bending the elbows', 'Going deeper than your mobility allows'],
    related: ['snatch-balance', 'front-squat', 'snatch'],
    variants: [
      v('barbell', 'Overhead Squat (Barbell)', 'barbell', 'Press or jerk the bar overhead with a wide snatch grip and set your feet about shoulder-width apart.', {
        aliases: ['Overhead squat'],
      }),
      v('dumbbell-single-arm', 'Single-Arm Overhead Squat (Dumbbell)', 'dumbbell', 'Press one dumbbell overhead and lock your arm, with your feet about shoulder-width apart.', {
        unilateral: true,
        repRange: [5, 8],
        restSec: 90,
      }),
    ],
  }),

  family({
    family: 'thruster',
    primary: ['quads', 'glutes', 'front_delts'],
    secondary: ['triceps', 'abs', 'upper_back'],
    pattern: 'squat',
    mechanic: 'compound',
    category: 'strength',
    level: 'intermediate',
    repRange: [6, 12],
    restSec: 120,
    steps: [
      'Squat down with the weight at your shoulders and your elbows up.',
      'Drive out of the bottom explosively and use that momentum to press the weight overhead.',
      'Lower the weight back to your shoulders as you descend into the next squat.',
    ],
    cues: ['Keep your elbows high in the squat', 'Drive with your legs first', 'Breathe at the top'],
    mistakes: ['Pressing before you stand up', 'Letting the chest drop in the squat'],
    related: ['front-squat', 'push-press'],
    variants: [
      v('barbell', 'Thruster (Barbell)', 'barbell', 'Take the bar from a rack onto the front of your shoulders with a clean grip.', {
        aliases: ['Thruster'],
      }),
      v('dumbbell', 'Thruster (Dumbbell)', 'dumbbell', 'Hold a dumbbell at each shoulder.', {
        aliases: ['DB thruster'],
      }),
      v('kettlebell', 'Thruster (Kettlebell)', 'kettlebell', 'Clean two kettlebells to the rack position at your shoulders.', {
        aliases: ['KB thruster'],
      }),
    ],
  }),
];
