import { family, v, type FamilySpec } from './builder';

const DRILL = { repRange: [8, 12] as [number, number], restSec: 15 };
const TIMED = { repRange: [1, 1] as [number, number], restSec: 15 };

const MOBILITY_MISTAKES = ['Forcing the range with momentum', 'Holding the breath'];

export const MOBILITY: FamilySpec[] = [
  family({
    family: 'cat-cow',
    primary: ['lower_back', 'abs'],
    secondary: ['upper_back'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    ...DRILL,
    steps: [
      'Breathe in as you let your belly drop and lift your chest and tailbone.',
      'Breathe out as you round your back toward the ceiling and tuck your chin and tailbone.',
      'Move slowly between the two positions for the planned reps.',
    ],
    cues: ['Move one segment of your spine at a time', 'Match the movement to your breathing', 'Stay within a comfortable range'],
    mistakes: MOBILITY_MISTAKES,
    related: ['thoracic-rotation', 'back-stretch', 'yoga-flow'],
    variants: [
      v('', 'Cat-Cow', 'bodyweight', 'Start on your hands and knees with your hands under your shoulders and knees under your hips.', {
        aliases: ['Cat cow', 'Cat-camel'],
      }),
      v('seated', 'Seated Cat-Cow', 'bodyweight', 'Sit tall on the front of a chair or bench with your hands on your knees.', {
        aliases: ['Chair cat-cow'],
      }),
    ],
  }),

  family({
    family: 'thoracic-rotation',
    primary: ['upper_back', 'obliques'],
    secondary: ['chest', 'lats'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    unilateral: true,
    ...DRILL,
    aliases: ['T-spine rotation'],
    steps: [
      'Keep your hips still and rotate through your upper back to turn your chest open.',
      'Breathe out and pause briefly at the end of the comfortable range.',
      'Return slowly and finish the reps before switching sides.',
    ],
    cues: ['Follow your hand with your eyes', 'Keep your hips and knees still', 'Exhale into the rotation'],
    mistakes: ['Rotating from the lower back instead of the upper back', ...MOBILITY_MISTAKES],
    related: ['thoracic-extension', 'cat-cow', 'spinal-twist'],
    variants: [
      v('open-book', 'Open Book Rotation', 'bodyweight', 'Lie on your side with your knees bent to 90 degrees, stacked, and your arms reaching forward together.', {
        aliases: ['Side-lying open book', 'Book openers'],
      }),
      v('quadruped', 'Quadruped Thoracic Rotation', 'bodyweight', 'Start on your hands and knees and place one hand behind your head.', {
        aliases: ['Quadruped T-spine rotation'],
      }),
      v('thread-the-needle', 'Thread the Needle', 'bodyweight', 'Start on your hands and knees with your hands under your shoulders.', {
        aliases: ['Thread-the-needle stretch'],
        steps: [
          'Slide one arm under your body along the floor, letting your shoulder and head lower.',
          'Then reach the same arm up toward the ceiling, rotating your chest open.',
          'Repeat slowly and finish the reps before switching sides.',
        ],
      }),
      v('seated', 'Seated Thoracic Rotation', 'other', 'Sit tall on a bench with a dowel or broomstick across your upper back.', {
        aliases: ['Seated dowel rotation'],
      }),
      v('prone-scorpion', 'Prone Scorpion', 'bodyweight', 'Lie face down with your arms out to the sides in a T.', {
        level: 'intermediate',
        primary: ['hip_flexors', 'obliques'],
        secondary: ['lower_back', 'glutes'],
        aliases: ['Scorpion'],
        steps: [
          'Bend one knee and lift that leg up and across your body toward the opposite hand.',
          'Keep your chest and arms on the floor as much as you can.',
          'Return slowly and alternate sides.',
        ],
      }),
    ],
  }),

  family({
    family: 'thoracic-extension',
    primary: ['upper_back'],
    secondary: ['lats', 'chest'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    ...DRILL,
    aliases: ['T-spine extension'],
    steps: [
      'Brace your midsection lightly so your lower back stays neutral.',
      'Extend your upper back over the support, letting your chest open.',
      'Return slowly and repeat, adjusting the position slightly to cover different segments.',
    ],
    cues: ['Move through the upper back, not the lower back', 'Exhale as you extend', 'Keep your ribs down'],
    mistakes: ['Arching from the lower back', ...MOBILITY_MISTAKES],
    related: ['thoracic-rotation', 'foam-roll', 'lat-stretch'],
    variants: [
      v('foam-roller', 'Foam Roller Thoracic Extension', 'other', 'Lie on your back with a foam roller across your upper back, knees bent and hands supporting your head.', {
        aliases: ['Foam roller T-spine extension'],
      }),
      v('bench', 'Bench Thoracic Extension', 'bodyweight', 'Kneel in front of a bench and rest your elbows on it with your hands together behind your head.', {
        secondary: ['lats', 'triceps'],
        aliases: ['Bench T-spine stretch', 'Elbows-on-bench stretch'],
        steps: [
          'Sit your hips back toward your heels.',
          'Let your chest sink toward the floor between your arms.',
          'Hold briefly, breathe out and return, repeating for the planned reps.',
        ],
      }),
    ],
  }),

  family({
    family: 'controlled-articular-rotation',
    primary: ['hip_flexors'],
    secondary: [],
    pattern: 'mobility',
    mechanic: 'isolation',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    unilateral: true,
    repRange: [3, 5],
    restSec: 15,
    aliases: ['CARs'],
    steps: [
      'Brace the rest of your body so only the working joint moves.',
      'Move the joint slowly through the biggest circle you can control.',
      'Reverse the direction and repeat, then switch sides where it applies.',
    ],
    cues: ['Go slowly', 'Keep the circle smooth', 'Stay pain-free'],
    mistakes: ['Letting other joints move to fake the range', 'Rushing through the circle'],
    related: ['hip-opener', 'arm-circle', 'cat-cow'],
    variants: [
      v('hip', 'Hip CARs', 'bodyweight', 'Stand tall holding a wall or rack for balance, or start on your hands and knees.', {
        primary: ['hip_flexors', 'glutes'],
        secondary: ['adductors', 'abductors'],
        aliases: ['Hip controlled articular rotations', 'Hip circles'],
      }),
      v('shoulder', 'Shoulder CARs', 'bodyweight', 'Stand tall with one arm by your side and make a fist with that hand.', {
        primary: ['front_delts', 'rear_delts'],
        secondary: ['side_delts', 'lats'],
        aliases: ['Shoulder controlled articular rotations'],
      }),
      v('wrist', 'Wrist CARs', 'bodyweight', 'Hold one forearm still with the other hand, elbow bent.', {
        primary: ['forearms'],
        aliases: ['Wrist circles'],
      }),
      v('ankle', 'Ankle CARs', 'bodyweight', 'Sit or stand on one leg and lift the other foot off the floor.', {
        primary: ['calves'],
        aliases: ['Ankle circles'],
      }),
      v('neck', 'Neck CARs', 'bodyweight', 'Sit or stand tall with your shoulders relaxed.', {
        primary: ['neck'],
        unilateral: false,
        aliases: ['Neck circles', 'Neck rolls'],
        cues: ['Use a very small, slow circle'],
      }),
    ],
  }),

  family({
    family: 'hip-90-90',
    primary: ['glutes', 'hip_flexors'],
    secondary: ['adductors', 'abductors'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    ...DRILL,
    steps: [
      'Sit tall with your hands behind you for support if needed.',
      'Rotate both knees over to the other side so the legs swap positions.',
      'Keep switching side to side slowly for the planned reps.',
    ],
    cues: ['Sit tall through the spine', 'Move slowly', 'Use your hands for support at first'],
    mistakes: ['Slumping through the back', 'Forcing the knees down'],
    related: ['glute-stretch', 'hip-opener', 'controlled-articular-rotation'],
    variants: [
      v('switch', '90/90 Hip Switch', 'bodyweight', 'Sit on the floor with both knees bent to about 90 degrees, one leg in front of you and the other to the side.', {
        aliases: ['90-90 hip switch', 'Hip windshield wipers'],
      }),
    ],
  }),

  family({
    family: 'deep-squat-hold',
    primary: ['quads', 'glutes', 'adductors'],
    secondary: ['calves', 'lower_back'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'mobility',
    level: 'beginner',
    metric: 'duration',
    ...TIMED,
    steps: [
      'Sit down into the deepest squat you can hold with your heels down.',
      'Use your elbows to gently press your knees out while keeping your chest up.',
      'Breathe slowly and hold for the planned time, then stand up carefully.',
    ],
    cues: ['Keep your heels down if you can', 'Relax into the position', 'Shift your weight side to side gently'],
    mistakes: ['Forcing depth with the heels lifting', 'Holding the breath'],
    related: ['goblet-squat', 'hip-opener', 'ankle-mobility'],
    variants: [
      v('', 'Deep Squat Hold', 'bodyweight', 'Stand with your feet a little wider than shoulder width and toes turned out slightly.', {
        aliases: ['Squat hold', 'Asian squat', 'Resting squat'],
      }),
      v('assisted', 'Assisted Deep Squat Hold', 'bodyweight', 'Hold a rack, post or door frame in front of you with your feet a little wider than shoulder width.', {
        aliases: ['Supported squat hold'],
      }),
      v('goblet', 'Goblet Squat Hold', 'kettlebell', 'Hold a light kettlebell or dumbbell at your chest and stand with your feet a little wider than shoulder width.', {
        metric: 'weight_duration',
        aliases: ['Goblet squat prying'],
      }),
      v('squat-to-stand', 'Squat-to-Stand', 'bodyweight', 'Stand with your feet hip-width apart.', {
        metric: 'reps_only',
        ...DRILL,
        secondary: ['hamstrings', 'lower_back'],
        aliases: ['Toe touch to squat'],
        steps: [
          'Hinge forward and grab your toes with straight legs or soft knees.',
          'Keeping hold of your toes, sink your hips into a deep squat and lift your chest.',
          'Straighten your legs as far as you comfortably can while still holding your toes, then repeat.',
        ],
      }),
    ],
  }),

  family({
    family: 'leg-swing',
    primary: ['hip_flexors', 'hamstrings'],
    secondary: ['glutes', 'adductors', 'abductors'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    unilateral: true,
    repRange: [10, 15],
    restSec: 0,
    steps: [
      'Stand tall on one leg, holding a wall or rack for balance.',
      'Swing the free leg in a smooth, controlled arc, gradually increasing the range.',
      'Finish the reps, then switch legs.',
    ],
    cues: ['Keep your standing leg soft', 'Stay tall', 'Build the range gradually'],
    mistakes: ['Kicking aggressively from the start', 'Leaning the torso to swing higher'],
    related: ['hip-opener', 'controlled-articular-rotation'],
    variants: [
      v('front-to-back', 'Front-to-Back Leg Swing', 'bodyweight', 'Stand side-on to a wall with your inside hand on it.', {
        aliases: ['Forward leg swings'],
      }),
      v('side-to-side', 'Side-to-Side Leg Swing', 'bodyweight', 'Stand facing a wall with both hands on it.', {
        primary: ['adductors', 'abductors'],
        secondary: ['glutes', 'hip_flexors'],
        aliases: ['Lateral leg swings'],
      }),
    ],
  }),

  family({
    family: 'arm-circle',
    primary: ['front_delts', 'side_delts', 'rear_delts'],
    secondary: ['chest', 'upper_back'],
    pattern: 'mobility',
    mechanic: 'isolation',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    repRange: [10, 20],
    restSec: 0,
    steps: [
      'Start with small, slow movements.',
      'Gradually increase the size of the movement while keeping your shoulders relaxed.',
      'Reverse direction for the second half of the reps.',
    ],
    cues: ['Keep your neck relaxed', 'Stay tall', 'Breathe steadily'],
    mistakes: ['Shrugging the shoulders', 'Swinging wildly before warming up'],
    related: ['shoulder-pass-through', 'controlled-articular-rotation'],
    variants: [
      v('', 'Arm Circles', 'bodyweight', 'Stand tall with your arms straight out to the sides at shoulder height.', {
        aliases: ['Arm circle'],
      }),
      v('swings', 'Cross-Body Arm Swings', 'bodyweight', 'Stand tall with your arms out to the sides at shoulder height.', {
        aliases: ['Arm swings', 'Hug swings'],
        steps: [
          'Swing your arms in to cross in front of your chest.',
          'Swing them back out wide to open your chest.',
          'Keep a relaxed, steady rhythm for the planned reps.',
        ],
      }),
    ],
  }),

  family({
    family: 'shoulder-pass-through',
    primary: ['front_delts', 'chest'],
    secondary: ['rear_delts', 'upper_back', 'lats'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    ...DRILL,
    aliases: ['Shoulder dislocates'],
    steps: [
      'Hold the band or dowel in front of your thighs with a wide grip and straight arms.',
      'Raise it up overhead and back behind you as far as is comfortable, keeping your elbows straight.',
      'Bring it back the same way and repeat, narrowing your grip only when it feels easy.',
    ],
    cues: ['Keep your arms straight', 'Keep your ribs down', 'Use a wider grip if it pinches'],
    mistakes: ['Bending the elbows to get through', 'Arching the lower back'],
    related: ['arm-circle', 'chest-stretch', 'wall-slide'],
    variants: [
      v('band', 'Band Shoulder Pass-Through', 'band', 'Hold a light resistance band with both hands, much wider than shoulder width.', {
        aliases: ['Band pass-through', 'Band dislocates'],
      }),
      v('dowel', 'Dowel Shoulder Pass-Through', 'other', 'Hold a dowel or broomstick with both hands, much wider than shoulder width.', {
        aliases: ['PVC pass-through', 'Stick pass-through'],
      }),
    ],
  }),

  family({
    family: 'inchworm',
    primary: ['hamstrings', 'abs'],
    secondary: ['front_delts', 'calves', 'triceps'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    repRange: [5, 10],
    restSec: 15,
    steps: [
      'Hinge forward and place your hands on the floor, bending your knees as much as you need.',
      'Walk your hands forward into a high plank.',
      'Walk your feet in toward your hands, then stand up and repeat.',
    ],
    cues: ['Keep your legs as straight as is comfortable', 'Brace in the plank', 'Move slowly'],
    mistakes: ['Letting the hips sag in the plank', 'Rushing the walk-out'],
    related: ['spiderman-lunge', 'hamstring-stretch', 'plank'],
    variants: [
      v('', 'Inchworm', 'bodyweight', 'Stand tall with your feet hip-width apart.', {
        aliases: ['Walkout', 'Inch worm'],
      }),
    ],
  }),

  family({
    family: 'spiderman-lunge',
    primary: ['hip_flexors', 'adductors', 'glutes'],
    secondary: ['hamstrings', 'upper_back', 'obliques'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    unilateral: true,
    repRange: [5, 8],
    restSec: 15,
    steps: [
      'Step one foot forward to the outside of the same-side hand.',
      'Sink your hips toward the floor and hold for a breath.',
      'Step back to the plank and repeat on the other side.',
    ],
    cues: ['Keep your back leg straight', 'Keep your front foot flat', 'Breathe out as you sink'],
    mistakes: ['Letting the hips stay high', 'Rushing between sides'],
    related: ['hip-flexor-stretch', 'inchworm', 'hip-opener'],
    variants: [
      v('', 'Spiderman Lunge', 'bodyweight', 'Start in a high plank with your hands under your shoulders.', {
        aliases: ['Spiderman stretch'],
      }),
      v('worlds-greatest', "World's Greatest Stretch", 'bodyweight', 'Start in a high plank with your hands under your shoulders.', {
        aliases: ['WGS', 'Lunge with rotation'],
        steps: [
          'Step one foot forward to the outside of the same-side hand and sink your hips.',
          'Rotate your chest open and reach that same-side arm toward the ceiling.',
          'Bring the hand back down and step back to the plank, then switch sides.',
        ],
      }),
    ],
  }),

  family({
    family: 'hip-opener',
    primary: ['hip_flexors', 'glutes'],
    secondary: ['adductors', 'abductors'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    ...DRILL,
    steps: [
      'Stand or kneel tall with your midsection lightly braced.',
      'Move the hip slowly through a big, comfortable range.',
      'Repeat for the planned reps on each side.',
    ],
    cues: ['Keep your torso tall', 'Move slowly', 'Use a support for balance if needed'],
    mistakes: ['Swinging with momentum', 'Leaning the torso to fake range'],
    related: ['controlled-articular-rotation', 'hip-90-90', 'adductor-stretch'],
    variants: [
      v('standing-circles', 'Standing Hip Circles', 'bodyweight', 'Stand with your feet hip-width apart and your hands on your hips.', {
        aliases: ['Hip rotations', 'Hula circles'],
        steps: [
          'Keep your knees soft and your upper body still.',
          'Circle your hips slowly in one direction.',
          'Switch direction halfway through the reps.',
        ],
      }),
      v('gate-opener', 'Hip Gate Opener', 'bodyweight', 'Stand tall on one leg, holding a wall or rack for balance if needed.', {
        unilateral: true,
        aliases: ['Hip openers', 'Open the gate'],
        steps: [
          'Lift one knee up in front of you to hip height.',
          'Rotate the knee out to the side and lower the foot.',
          'Repeat for the planned reps, then switch legs.',
        ],
      }),
      v('frog-rock-back', 'Frog Rock-Back', 'bodyweight', 'Start on your hands and knees and slide your knees out wide, with your feet in line with your knees.', {
        primary: ['adductors'],
        secondary: ['glutes', 'hip_flexors'],
        aliases: ['Adductor rock-back', 'Rocking frog'],
        steps: [
          'Keep your back flat and your forearms or hands on the floor.',
          'Rock your hips back toward your heels until you feel a stretch in your inner thighs.',
          'Rock forward again and repeat slowly.',
        ],
      }),
    ],
  }),

  family({
    family: 'ankle-mobility',
    primary: ['calves'],
    secondary: [],
    pattern: 'mobility',
    mechanic: 'isolation',
    category: 'mobility',
    level: 'beginner',
    metric: 'reps_only',
    unilateral: true,
    repRange: [10, 15],
    restSec: 15,
    steps: [
      'Keep your heel down and your knee in line with your second toe.',
      'Drive your knee forward toward the wall as far as you can without your heel lifting.',
      'Return slowly and repeat, then switch sides.',
    ],
    cues: ['Heel stays down', 'Knee tracks over the middle toes', 'Move the foot further back as you improve'],
    mistakes: ['Letting the arch collapse', 'Letting the heel lift'],
    related: ['calf-stretch', 'deep-squat-hold', 'controlled-articular-rotation'],
    variants: [
      v('knee-to-wall', 'Knee-to-Wall Ankle Mobilization', 'bodyweight', 'Kneel or stand facing a wall with one foot a few inches from it.', {
        aliases: ['Knee to wall', 'Ankle rocks', 'Ankle dorsiflexion drill'],
      }),
    ],
  }),

  family({
    family: 'foam-roll',
    primary: ['quads'],
    secondary: [],
    pattern: 'mobility',
    mechanic: 'isolation',
    category: 'mobility',
    level: 'beginner',
    metric: 'duration',
    ...TIMED,
    aliases: ['Foam rolling', 'Self-massage'],
    steps: [
      'Support your weight with your hands or other leg so you can control the pressure.',
      'Roll slowly along the muscle, pausing for a few breaths on tighter spots.',
      'Continue for the planned time, keeping the pressure firm but comfortable.',
    ],
    cues: ['Roll slowly', 'Breathe and relax into the roller', 'Keep pressure comfortable rather than painful'],
    mistakes: ['Rolling directly on joints or bones', 'Rolling fast back and forth', 'Pressing hard enough to cause bruising'],
    related: ['thoracic-extension', 'quad-stretch', 'hamstring-stretch'],
    variants: [
      v('quads', 'Foam Roll Quads', 'other', 'Lie face down with a foam roller under the front of your thighs, propped on your forearms.', {
        aliases: ['Quad foam roll'],
      }),
      v('hamstrings', 'Foam Roll Hamstrings', 'other', 'Sit with a foam roller under the back of your thighs and your hands behind you.', {
        aliases: ['Hamstring foam rolling', 'Hamstring roll'],
        primary: ['hamstrings'],
      }),
      v('calves', 'Foam Roll Calves', 'other', 'Sit with a foam roller under your calves and lift your hips with your hands.', {
        aliases: ['Calf foam rolling', 'Calf roll'],
        primary: ['calves'],
      }),
      v('glutes', 'Foam Roll Glutes', 'other', 'Sit on a foam roller, cross one ankle over the opposite knee and lean toward the crossed side.', {
        aliases: ['Glute foam rolling', 'Glute roll'],
        primary: ['glutes'],
        unilateral: true,
      }),
      v('outer-thigh', 'Foam Roll Outer Thigh', 'other', 'Lie on your side with a foam roller under the outside of your thigh, supported on your forearm.', {
        primary: ['abductors'],
        unilateral: true,
        aliases: ['IT band foam roll'],
      }),
      v('adductors', 'Foam Roll Adductors', 'other', 'Lie face down and place one inner thigh over a foam roller with that knee bent out to the side.', {
        aliases: ['Inner thigh foam rolling', 'Adductor roll'],
        primary: ['adductors'],
        unilateral: true,
      }),
      v('upper-back', 'Foam Roll Upper Back', 'other', 'Lie on your back with a foam roller under your upper back, knees bent and arms crossed over your chest.', {
        aliases: ['Upper back foam rolling', 'Thoracic foam roll'],
        primary: ['upper_back'],
        secondary: ['traps'],
        cues: ['Stay off the lower back'],
      }),
      v('lats', 'Foam Roll Lats', 'other', 'Lie on your side with a foam roller under your armpit and the arm stretched overhead.', {
        aliases: ['Lat foam rolling', 'Lat roll'],
        primary: ['lats'],
        unilateral: true,
      }),
      v('foot', 'Massage Ball Foot Roll', 'other', 'Sit or stand and place a massage ball or tennis ball under the arch of one foot.', {
        primary: ['calves'],
        unilateral: true,
        aliases: ['Plantar foot roll', 'Ball foot massage'],
      }),
    ],
  }),

  family({
    family: 'yoga-flow',
    primary: ['hamstrings', 'hip_flexors', 'upper_back'],
    secondary: ['abs', 'front_delts', 'glutes'],
    pattern: 'mobility',
    mechanic: 'compound',
    category: 'mobility',
    level: 'beginner',
    metric: 'duration',
    ...TIMED,
    steps: [
      'Start with a few slow breaths to settle in.',
      'Move through each pose with control, linking movement and breath.',
      'Finish with a few minutes of relaxed breathing.',
    ],
    cues: ['Breathe through your nose if you can', 'Use blocks or a strap to modify poses', 'Stay within a comfortable range'],
    mistakes: ['Forcing deep poses', 'Holding the breath'],
    related: ['back-stretch', 'cat-cow', 'downward-dog'],
    variants: [
      v('', 'Yoga Flow', 'bodyweight', 'Lay out a non-slip mat in a quiet space or join a class.', {
        aliases: ['Yoga', 'Vinyasa', 'Yoga class'],
      }),
      v('sun-salutation', 'Sun Salutation', 'bodyweight', 'Stand at the front of a mat with your feet together and hands at your chest.', {
        metric: 'reps_only',
        repRange: [3, 6],
        restSec: 15,
        aliases: ['Surya namaskar'],
        steps: [
          'Reach your arms up, then fold forward and step or jump back to a plank.',
          'Lower down, lift into an upward or downward dog, and breathe there.',
          'Step forward, rise up with your arms overhead and return to standing.',
        ],
      }),
      v('pilates', 'Pilates Mat Session', 'bodyweight', 'Lay out a mat in a clear space or join a class.', {
        primary: ['abs', 'glutes'],
        secondary: ['obliques', 'lower_back', 'hip_flexors'],
        aliases: ['Pilates', 'Mat Pilates'],
      }),
    ],
  }),
];
