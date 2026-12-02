import { family, HOLD, v, type FamilySpec } from './builder';

const SKILL_HOLD = { ...HOLD, restSec: 120 };

export const CALISTHENICS: FamilySpec[] = [
  family({
    family: 'muscle-up',
    primary: ['lats', 'triceps'],
    secondary: ['chest', 'biceps', 'front_delts', 'abs'],
    pattern: 'vertical_pull',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'advanced',
    repRange: [1, 5],
    restSec: 150,
    steps: [
      'Pull explosively, driving the bar or rings down toward your hips.',
      'As your chest reaches the bar or rings, lean forward and bring your elbows over quickly.',
      'Press out of the bottom of the dip to straight arms, then lower back down under control.',
    ],
    cues: ['Pull to your lower chest, not your chin', 'Keep the bar or rings close', 'Be able to do strict pull-ups and dips first'],
    mistakes: ['Pulling straight up so the elbows cannot get over', 'Letting one arm transition before the other', 'Dropping out of the top position'],
    related: ['pull-up', 'dip', 'chin-up'],
    variants: [
      v('bar', 'Bar Muscle-Up', 'bodyweight', 'Hang from a pull-up bar with an overhand grip about shoulder-width apart, using a false grip if you prefer.', {
        aliases: ['Muscle-up', 'Muscle up'],
      }),
      v('ring', 'Ring Muscle-Up', 'suspension', 'Hang from gymnastic rings with a false grip, the heel of each palm over the ring.', {
        aliases: ['Ring MU'],
        cues: ['Keep the rings close to your body through the transition'],
      }),
      v('band-assisted', 'Band-Assisted Muscle-Up', 'band', 'Loop a strong resistance band over the bar, place your knees or feet in it and grip the bar overhand.', {
        aliases: ['Assisted muscle-up'],
        level: 'intermediate',
        metric: 'weight_reps',
        loadType: 'assisted',
        repRange: [3, 6],
      }),
      v('eccentric', 'Eccentric Muscle-Up', 'bodyweight', 'Use a box to get into the top support position above the bar.', {
        level: 'intermediate',
        repRange: [2, 5],
        aliases: ['Negative muscle-up'],
        steps: [
          'Lower slowly into the bottom of a dip over the bar.',
          'Lean back and let your elbows come under the bar as you lower into a hang.',
          'Step back up onto the box to repeat.',
        ],
      }),
    ],
  }),

  family({
    family: 'front-lever',
    primary: ['lats', 'abs'],
    secondary: ['upper_back', 'rear_delts', 'forearms', 'lower_back'],
    pattern: 'pullover',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'advanced',
    metric: 'duration',
    ...SKILL_HOLD,
    steps: [
      'Pull your shoulders down and lean back while keeping your arms straight.',
      'Raise your body until your back is parallel to the floor in the position for this progression.',
      'Hold for the planned time, then lower under control.',
    ],
    cues: ['Keep your arms locked straight', 'Press the bar toward your hips', 'Keep your hips level with your shoulders'],
    mistakes: ['Bending the elbows', 'Letting the hips sag below the shoulders', 'Progressing before the easier version is solid'],
    related: ['back-lever', 'dragon-flag', 'pull-up'],
    variants: [
      v('tuck', 'Tuck Front Lever', 'bodyweight', 'Hang from a bar with an overhand grip and pull your knees tightly to your chest.', {
        level: 'intermediate',
        aliases: ['Tuck front lever hold'],
      }),
      v('advanced-tuck', 'Advanced Tuck Front Lever', 'bodyweight', 'Hang from a bar with an overhand grip, knees bent but hips open so your back is flat.', {
        aliases: ['Adv tuck front lever'],
      }),
      v('straddle', 'Straddle Front Lever', 'bodyweight', 'Hang from a bar with an overhand grip and spread your straight legs wide.', {
        aliases: ['Straddle lever', 'Front lever straddle'],
      }),
      v('full', 'Full Front Lever', 'bodyweight', 'Hang from a bar with an overhand grip and keep your legs straight and together.', {
        aliases: ['Front lever'],
      }),
      v('raise', 'Front Lever Raise', 'bodyweight', 'Hang from a bar with an overhand grip and keep your body straight or tucked.', {
        aliases: ['Front lever raises', 'Lever raise'],
        metric: 'reps_only',
        repRange: [3, 8],
        steps: [
          'Keep your arms straight and pull the bar toward your hips to raise your body to horizontal.',
          'Pause briefly at the top.',
          'Lower slowly back to a hang.',
        ],
      }),
      v('row', 'Front Lever Row', 'bodyweight', 'Get into a tuck or advanced tuck front lever position under the bar.', {
        aliases: ['Front lever pull', 'Lever row'],
        metric: 'reps_only',
        repRange: [3, 8],
        steps: [
          'Hold the horizontal body position.',
          'Pull your chest toward the bar by bending your elbows.',
          'Lower back to straight arms while keeping the lever position.',
        ],
      }),
    ],
  }),

  family({
    family: 'back-lever',
    primary: ['chest', 'front_delts', 'biceps'],
    secondary: ['lower_back', 'glutes', 'abs'],
    pattern: 'other',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'advanced',
    metric: 'duration',
    ...SKILL_HOLD,
    steps: [
      'From an inverted hang, lower your body slowly behind you with straight arms.',
      'Stop when your body is parallel to the floor in the position for this progression.',
      'Hold, then return the way you came rather than dropping out.',
    ],
    cues: ['Keep your arms straight', 'Squeeze your glutes', 'Build up the shoulder range gradually'],
    mistakes: ['Dropping quickly into the bottom position', 'Bending the arms', 'Training it before the shoulders are prepared'],
    related: ['front-lever', 'skin-the-cat'],
    variants: [
      v('tuck', 'Tuck Back Lever', 'bodyweight', 'Hang from rings or a bar and tuck your knees to your chest.', {
        aliases: ['Back lever tuck', 'Tucked back lever'],
        level: 'intermediate',
      }),
      v('straddle', 'Straddle Back Lever', 'bodyweight', 'Hang from rings or a bar and spread your straight legs wide.', {
        aliases: ['Back lever straddle'],
      }),
      v('full', 'Full Back Lever', 'bodyweight', 'Hang from rings or a bar with your legs straight and together.', {
        aliases: ['Back lever'],
      }),
      v('german-hang', 'German Hang', 'bodyweight', 'Hang from rings or a low bar and tuck through into a skin-the-cat position.', {
        aliases: ['Skin the cat hold', 'Shoulder extension hang'],
        level: 'intermediate',
        primary: ['chest', 'front_delts', 'biceps'],
        secondary: [],
        steps: [
          'Lower your legs down behind you until your shoulders are fully extended.',
          'Relax into the stretch while keeping your grip firm.',
          'Hold briefly, then tuck back through to come out.',
        ],
      }),
    ],
  }),

  family({
    family: 'planche',
    primary: ['front_delts', 'chest'],
    secondary: ['triceps', 'abs', 'biceps', 'forearms'],
    pattern: 'horizontal_push',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'advanced',
    metric: 'duration',
    ...SKILL_HOLD,
    steps: [
      'Lock your arms straight and push the floor away so your upper back rounds slightly.',
      'Lean your shoulders forward past your hands until your feet lift, holding the position for this progression.',
      'Hold for the planned time, then lower under control.',
    ],
    cues: ['Keep your elbows locked', 'Push the floor away hard', 'Turn your fingers out or back to reduce wrist strain'],
    mistakes: ['Bending the elbows', 'Rushing to harder progressions', 'Skipping wrist warm-ups'],
    related: ['push-up', 'handstand', 'support-hold'],
    variants: [
      v('lean', 'Planche Lean', 'bodyweight', 'Set up in a high plank with your hands beside your lower ribs and fingers turned out.', {
        level: 'intermediate',
        aliases: ['Planche lean hold'],
        steps: [
          'Lock your arms and push the floor away.',
          'Lean your shoulders forward past your hands while staying on your toes.',
          'Hold for the planned time.',
        ],
      }),
      v('tuck', 'Tuck Planche', 'bodyweight', 'Place your hands on the floor or parallettes shoulder-width apart and tuck your knees to your chest.', {
        aliases: ['Planche tuck', 'Tucked planche'],
      }),
      v('advanced-tuck', 'Advanced Tuck Planche', 'bodyweight', 'Place your hands on the floor or parallettes and keep your knees bent but hips open so your back is flat.', {
        aliases: ['Advanced tuck', 'Adv tuck planche'],
      }),
      v('straddle', 'Straddle Planche', 'bodyweight', 'Place your hands on the floor or parallettes and spread your straight legs wide.', {
        aliases: ['Planche straddle'],
      }),
      v('full', 'Full Planche', 'bodyweight', 'Place your hands on the floor or parallettes with your legs straight and together.', {
        aliases: ['Planche'],
      }),
    ],
  }),

  family({
    family: 'l-sit',
    primary: ['abs', 'hip_flexors'],
    secondary: ['triceps', 'quads', 'front_delts'],
    pattern: 'core_flexion',
    mechanic: 'compound',
    category: 'calisthenics',
    metric: 'duration',
    ...HOLD,
    restSec: 90,
    steps: [
      'Press down through straight arms so your shoulders drop away from your ears.',
      'Lift your legs into the position for this progression and hold them still.',
      'Hold for the planned time, then lower under control.',
    ],
    cues: ['Push your shoulders down hard', 'Point your toes', 'Keep breathing'],
    mistakes: ['Shrugging the shoulders up', 'Letting the legs drop as you tire'],
    related: ['hollow-body', 'support-hold', 'leg-raise'],
    variants: [
      v('tuck', 'Tuck L-Sit', 'bodyweight', 'Place your hands on parallettes, dip bars or the floor beside your hips and tuck your knees to your chest.', {
        aliases: ['Tucked L-sit', 'L-sit tuck'],
        level: 'beginner',
      }),
      v('', 'L-Sit', 'bodyweight', 'Place your hands on parallettes, dip bars or the floor beside your hips with your legs straight in front.', {
        aliases: ['L sit hold'],
      }),
      v('hanging', 'Hanging L-Sit', 'bodyweight', 'Hang from a pull-up bar with an overhand grip.', {
        aliases: ['L-sit hang', 'Hanging L hold'],
        secondary: ['forearms', 'lats', 'quads'],
        steps: [
          'Engage your shoulders by pulling them down from your ears.',
          'Lift your straight legs to hip height.',
          'Hold for the planned time, then lower under control.',
        ],
      }),
      v('v-sit', 'V-Sit', 'bodyweight', 'Place your hands on the floor or parallettes beside your hips.', {
        aliases: ['V-sit hold', 'Vsit'],
        level: 'advanced',
        steps: [
          'Press down through straight arms and lift your legs off the floor.',
          'Raise your legs higher than horizontal so your body forms a V.',
          'Hold for the planned time, then lower under control.',
        ],
      }),
    ],
  }),

  family({
    family: 'handstand',
    primary: ['front_delts'],
    secondary: ['triceps', 'traps', 'abs', 'forearms'],
    pattern: 'vertical_push',
    mechanic: 'compound',
    category: 'calisthenics',
    metric: 'duration',
    ...HOLD,
    restSec: 90,
    steps: [
      'Press the floor away with straight arms and elevate your shoulders toward your ears.',
      'Squeeze your legs together and keep your ribs tucked so your body forms one line.',
      'Hold for the planned time, then come down the way you went up.',
    ],
    cues: ['Push tall through your shoulders', 'Keep your fingers spread', 'Look at the floor between your hands'],
    mistakes: ['Arching into a banana shape', 'Bending the elbows', 'Practising without a safe way to bail out'],
    related: ['handstand-push-up', 'shoulder-press', 'planche'],
    variants: [
      v('wall', 'Chest-to-Wall Handstand', 'bodyweight', 'Place your hands about a hand-length from a wall and walk your feet up the wall until your chest faces it.', {
        level: 'intermediate',
        aliases: ['Wall handstand', 'Wall handstand hold'],
      }),
      v('freestanding', 'Freestanding Handstand', 'bodyweight', 'Kick up into a handstand on a padded floor with clear space around you.', {
        level: 'advanced',
        aliases: ['Handstand'],
      }),
      v('wall-walk', 'Wall Walk', 'bodyweight', 'Start in a high plank with your feet against the base of a wall.', {
        aliases: ['Wall climb', 'Handstand wall walk'],
        level: 'intermediate',
        metric: 'reps_only',
        repRange: [3, 6],
        steps: [
          'Walk your feet up the wall while walking your hands closer to it.',
          'Stop when your chest is close to the wall or as close as you can control.',
          'Walk back down the same way to a plank.',
        ],
      }),
      v('crow', 'Crow Pose', 'bodyweight', 'Squat down and place your hands flat on the floor shoulder-width apart, knees resting on the backs of your upper arms.', {
        level: 'beginner',
        secondary: ['triceps', 'abs', 'forearms'],
        aliases: ['Crow', 'Frog stand'],
        steps: [
          'Lean forward onto your hands with your elbows bent slightly.',
          'Lift your feet off the floor and balance on your hands.',
          'Hold for the planned time, then lower your feet.',
        ],
      }),
    ],
  }),

  family({
    family: 'human-flag',
    primary: ['obliques', 'lats'],
    secondary: ['side_delts', 'abs', 'triceps', 'forearms'],
    pattern: 'core_lateral',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'advanced',
    metric: 'duration',
    ...SKILL_HOLD,
    steps: [
      'Push hard with your bottom arm and pull hard with your top arm.',
      'Lift your legs off the ground into the position for this progression.',
      'Hold for the planned time, then lower your legs under control.',
    ],
    cues: ['Lock both arms straight', 'Push and pull at the same time', 'Keep your body in one plane'],
    mistakes: ['Bending the bottom arm', 'Letting the hips sag'],
    related: ['side-plank', 'front-lever'],
    variants: [
      v('tuck', 'Tuck Human Flag', 'bodyweight', 'Grip a vertical pole with your top hand above your head and your bottom hand at hip height, knees tucked.', {
        aliases: ['Human flag tuck', 'Tucked flag'],
      }),
      v('', 'Human Flag', 'bodyweight', 'Grip a vertical pole with your hands wider than shoulder width, top hand overhand and bottom hand underhand.', {
        aliases: ['Flag'],
      }),
    ],
  }),

  family({
    family: 'dead-hang',
    primary: ['forearms'],
    secondary: ['lats', 'upper_back'],
    pattern: 'other',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'beginner',
    metric: 'duration',
    ...HOLD,
    steps: [
      'Hang from the bar with your arms fully straight.',
      'Keep your body still and breathe steadily.',
      'Hold for the planned time, then step down rather than dropping.',
    ],
    cues: ['Squeeze the bar hard', 'Keep your legs together and still', 'Use a box to step down'],
    mistakes: ['Dropping from a high bar onto straight legs', 'Swinging'],
    related: ['grip-hold', 'pull-up', 'farmers-carry'],
    variants: [
      v('', 'Dead Hang', 'bodyweight', 'Grip a pull-up bar overhand about shoulder-width apart and lift your feet off the floor.', {
        aliases: ['Bar hang', 'Passive hang'],
      }),
      v('active', 'Active Hang', 'bodyweight', 'Grip a pull-up bar overhand about shoulder-width apart and lift your feet off the floor.', {
        primary: ['upper_back', 'forearms'],
        secondary: ['lats', 'traps'],
        aliases: ['Scapular hang'],
        cues: ['Pull your shoulders down away from your ears and hold them there'],
      }),
      v('one-arm', 'One-Arm Dead Hang', 'bodyweight', 'Grip a pull-up bar with one hand and keep the other hand close to the bar for support.', {
        aliases: ['Single-arm dead hang', 'One-arm hang'],
        level: 'advanced',
        unilateral: true,
      }),
      v('weighted', 'Weighted Dead Hang', 'bodyweight', 'Attach a plate or dumbbell to a dip belt, or wear a weighted vest, and grip the bar overhand.', {
        aliases: ['Loaded hang'],
        level: 'intermediate',
        metric: 'weight_duration',
      }),
    ],
  }),

  family({
    family: 'support-hold',
    primary: ['triceps', 'chest'],
    secondary: ['front_delts', 'traps', 'abs'],
    pattern: 'decline_push',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'beginner',
    metric: 'duration',
    ...HOLD,
    steps: [
      'Press up to straight arms and push your shoulders down away from your ears.',
      'Keep your body still with your legs together.',
      'Hold for the planned time, then step down.',
    ],
    cues: ['Lock your elbows', 'Keep your chest proud', 'Breathe steadily'],
    mistakes: ['Shrugging the shoulders up', 'Bending the arms'],
    related: ['dip', 'l-sit', 'planche'],
    variants: [
      v('parallel-bar', 'Parallel Bar Support Hold', 'bodyweight', 'Grip parallel bars about shoulder-width apart and jump or step up to straight arms.', {
        aliases: ['Dip support hold', 'Top dip hold'],
      }),
      v('ring', 'Ring Support Hold', 'suspension', 'Set gymnastic rings at about hip height and press up to straight arms with the rings beside your hips.', {
        level: 'intermediate',
        aliases: ['Ring support'],
        cues: ['Turn the rings out slightly'],
      }),
    ],
  }),

  family({
    family: 'skin-the-cat',
    primary: ['lats', 'chest'],
    secondary: ['biceps', 'abs', 'front_delts'],
    pattern: 'other',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'intermediate',
    repRange: [2, 5],
    restSec: 90,
    steps: [
      'Pull your knees up and rotate backward between your arms.',
      'Lower your legs behind you as far as your shoulders comfortably allow.',
      'Reverse the movement back through to a hang.',
    ],
    cues: ['Keep your arms straight', 'Move slowly', 'Only go as deep as is comfortable'],
    mistakes: ['Dropping into the bottom position', 'Letting go of a firm grip'],
    related: ['back-lever', 'front-lever'],
    variants: [
      v('', 'Skin the Cat', 'bodyweight', 'Hang from gymnastic rings or a bar with straight arms.', {
        aliases: ['Skin the cat on rings', 'Skin the cat on bar'],
      }),
    ],
  }),

  family({
    family: 'pistol-squat',
    primary: ['quads', 'glutes'],
    secondary: ['adductors', 'hamstrings', 'abs', 'calves'],
    pattern: 'squat',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'advanced',
    unilateral: true,
    repRange: [3, 8],
    restSec: 90,
    steps: [
      'Reach your arms forward and lift your free leg off the floor in front of you.',
      'Sit down on your standing leg as deep as you can control, keeping your heel down.',
      'Drive through your whole foot to stand back up, finishing all reps before switching legs.',
    ],
    cues: ['Keep your heel down', 'Keep your knee tracking over your toes', 'Reach forward to counterbalance'],
    mistakes: ['Letting the knee cave in', 'Collapsing into the bottom', 'Rounding hard to reach depth'],
    related: ['bulgarian-split-squat', 'split-squat', 'goblet-squat'],
    variants: [
      v('', 'Pistol Squat', 'bodyweight', 'Stand on one leg with your arms reaching forward.', {
        aliases: ['Pistol', 'Single-leg squat'],
      }),
      v('box', 'Box Pistol Squat', 'bodyweight', 'Stand on one leg in front of a box or bench at about knee height.', {
        level: 'intermediate',
        aliases: ['Single-leg box squat'],
        cues: ['Touch the box lightly without sitting down'],
      }),
      v('assisted', 'Assisted Pistol Squat', 'suspension', 'Hold the handles of a suspension trainer or a sturdy post and stand on one leg.', {
        level: 'beginner',
        aliases: ['TRX pistol squat'],
        cues: ['Use your arms only as much as you need'],
      }),
      v('kettlebell', 'Kettlebell Pistol Squat', 'kettlebell', 'Hold a kettlebell by the horns at your chest and stand on one leg.', {
        metric: 'weight_reps',
        aliases: ['Weighted pistol squat'],
      }),
      v('shrimp', 'Shrimp Squat', 'bodyweight', 'Stand on one leg and hold your other foot behind you with the same-side hand.', {
        aliases: ['Shrimp'],
        steps: [
          'Lower your back knee toward the floor behind your standing heel.',
          'Touch the knee down lightly while keeping your chest up.',
          'Drive through your standing foot to rise back up.',
        ],
      }),
    ],
  }),

  family({
    family: 'crawl',
    primary: ['abs', 'front_delts'],
    secondary: ['quads', 'triceps', 'obliques'],
    pattern: 'core_anti_extension',
    mechanic: 'compound',
    category: 'calisthenics',
    level: 'beginner',
    metric: 'duration',
    ...HOLD,
    steps: [
      'Brace your midsection and keep your back flat.',
      'Move opposite hand and foot together with small, controlled steps.',
      'Keep crawling for the planned time or distance, then rest.',
    ],
    cues: ['Keep your hips low and level', 'Move slowly', 'Breathe steadily'],
    mistakes: ['Letting the hips rise high', 'Taking big, sloppy steps'],
    related: ['plank', 'bird-dog', 'mountain-climber'],
    variants: [
      v('bear', 'Bear Crawl', 'bodyweight', 'Start on your hands and toes with your knees bent and hovering an inch above the floor.', {
        aliases: ['Bear walk'],
      }),
      v('lateral-bear', 'Lateral Bear Crawl', 'bodyweight', 'Start on your hands and toes with your knees bent and hovering an inch above the floor.', {
        aliases: ['Side bear crawl', 'Sideways bear crawl'],
        steps: [
          'Brace your midsection and keep your back flat.',
          'Move sideways by stepping your hand and foot on the same side out, then following with the other side.',
          'Go one way for the planned distance, then return.',
        ],
      }),
      v('crab', 'Crab Walk', 'bodyweight', 'Sit on the floor with your hands behind you, fingers forward, and lift your hips.', {
        aliases: ['Crab crawl', 'Reverse crab walk'],
        primary: ['triceps', 'glutes'],
        secondary: ['front_delts', 'hamstrings', 'abs'],
      }),
    ],
  }),
];
