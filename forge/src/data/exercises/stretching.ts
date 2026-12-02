import { family, v, type FamilySpec } from './builder';

const STRETCH = { repRange: [1, 1] as [number, number], restSec: 15 };

const STRETCH_CUES = ['Breathe slowly and relax into the stretch', 'Aim for a mild to moderate pull, never pain', 'Hold for about 20 to 60 seconds'];

const STRETCH_MISTAKES = ['Bouncing in the stretch', 'Pushing into sharp or painful positions', 'Holding the breath'];

const HOLD_STEPS = (position: string, finish = 'Hold for the planned time, then ease out slowly and switch sides.') => [
  position,
  'Breathe slowly and let the muscle relax a little more on each breath out.',
  finish,
];

export const STRETCHING: FamilySpec[] = [
  family({
    family: 'hamstring-stretch',
    primary: ['hamstrings'],
    secondary: ['calves', 'lower_back'],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    unilateral: true,
    ...STRETCH,
    aliases: ['Hamstring stretch'],
    steps: HOLD_STEPS('Hinge forward from your hips with a long spine until you feel a stretch along the back of your thigh.'),
    cues: ['Lead with your chest, not your head', ...STRETCH_CUES],
    mistakes: ['Rounding the back to reach further', ...STRETCH_MISTAKES.slice(0, 2)],
    related: ['downward-dog', 'glute-stretch', 'calf-stretch'],
    variants: [
      v('standing', 'Standing Hamstring Stretch', 'bodyweight', 'Stand tall and place one heel on a low step or bench with that leg straight and toes pointing up.'),
      v('seated', 'Seated Hamstring Stretch', 'bodyweight', 'Sit on the floor with one leg straight and the other foot against your inner thigh.', {
        aliases: ['Seated single-leg hamstring stretch', 'Half butterfly'],
      }),
      v('lying-strap', 'Lying Hamstring Stretch with Strap', 'band', 'Lie on your back and loop a strap, towel or light band around one foot, holding the ends with both hands.', {
        aliases: ['Supine hamstring stretch', 'Strap hamstring stretch'],
        steps: HOLD_STEPS('Raise the straight leg toward the ceiling until you feel a stretch, keeping your other leg relaxed on the floor.'),
      }),
      v('forward-fold', 'Standing Forward Fold', 'bodyweight', 'Stand with your feet hip-width apart and your knees slightly bent.', {
        unilateral: false,
        aliases: ['Toe touch', 'Forward bend', 'Ragdoll'],
        steps: HOLD_STEPS('Fold forward from your hips and let your arms and head hang toward the floor.', 'Hold for the planned time, then roll up slowly.'),
      }),
    ],
  }),

  family({
    family: 'quad-stretch',
    primary: ['quads'],
    secondary: ['hip_flexors'],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    unilateral: true,
    ...STRETCH,
    aliases: ['Quad stretch'],
    steps: HOLD_STEPS('Pull your heel toward your glutes until you feel a stretch along the front of your thigh, keeping your knees close together.'),
    cues: ['Tuck your pelvis slightly', ...STRETCH_CUES],
    mistakes: ['Arching the lower back', 'Letting the knee drift out to the side', ...STRETCH_MISTAKES.slice(0, 1)],
    related: ['hip-flexor-stretch', 'foam-roll', 'hamstring-stretch'],
    variants: [
      v('standing', 'Standing Quad Stretch', 'bodyweight', 'Stand tall holding a wall for balance and grab one ankle behind you.'),
      v('side-lying', 'Side-Lying Quad Stretch', 'bodyweight', 'Lie on your side with your head resting on your bottom arm and grab your top ankle behind you.', {
        aliases: ['Lying quad stretch', 'Side-lying quadriceps stretch'],
      }),
      v('prone', 'Prone Quad Stretch', 'band', 'Lie face down and loop a strap, towel or light band around one ankle, holding the ends over your shoulder.', {
        aliases: ['Lying quad stretch with strap'],
      }),
    ],
  }),

  family({
    family: 'hip-flexor-stretch',
    primary: ['hip_flexors'],
    secondary: ['quads'],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    unilateral: true,
    ...STRETCH,
    aliases: ['Hip flexor stretch'],
    steps: HOLD_STEPS('Tuck your pelvis under and shift your hips forward until you feel a stretch at the front of the hip of your back leg.'),
    cues: ['Squeeze the glute of the back leg', 'Keep your torso tall', ...STRETCH_CUES.slice(0, 2)],
    mistakes: ['Arching the lower back instead of tucking the pelvis', 'Lunging so far forward that the front knee strains'],
    related: ['quad-stretch', 'spiderman-lunge', 'glute-stretch'],
    variants: [
      v('half-kneeling', 'Half-Kneeling Hip Flexor Stretch', 'bodyweight', 'Kneel on one knee on a pad with your other foot flat in front of you.', {
        aliases: ['Kneeling hip flexor stretch', 'Lunge stretch'],
      }),
      v('couch', 'Couch Stretch', 'bodyweight', 'Kneel with your back to a wall or couch, place one shin up against it and step your other foot forward.', {
        level: 'intermediate',
        primary: ['hip_flexors', 'quads'],
        secondary: [],
        aliases: ['Rear-foot-elevated hip flexor stretch'],
      }),
      v('standing', 'Standing Hip Flexor Stretch', 'bodyweight', 'Stand in a long staggered stance with your back heel lifted.', {
        aliases: ['Standing lunge stretch', 'Split-stance hip flexor stretch'],
      }),
    ],
  }),

  family({
    family: 'glute-stretch',
    primary: ['glutes'],
    secondary: ['abductors', 'lower_back'],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    unilateral: true,
    ...STRETCH,
    aliases: ['Glute stretch'],
    steps: HOLD_STEPS('Gently draw the bent leg toward you until you feel a stretch in the outer hip and glute.'),
    cues: ['Keep your back long', ...STRETCH_CUES],
    mistakes: ['Twisting the knee to force the position', ...STRETCH_MISTAKES.slice(0, 2)],
    related: ['hip-90-90', 'hamstring-stretch', 'hip-flexor-stretch'],
    variants: [
      v('pigeon', 'Pigeon Stretch', 'bodyweight', 'From your hands and knees, bring one knee forward behind your wrist and extend the other leg straight back.', {
        level: 'intermediate',
        secondary: ['hip_flexors', 'abductors'],
        aliases: ['Pigeon pose'],
        steps: HOLD_STEPS('Square your hips and lower your chest toward the floor until you feel a stretch in the front-leg glute.'),
      }),
      v('figure-four', 'Supine Figure-Four Stretch', 'bodyweight', 'Lie on your back with your knees bent and cross one ankle over the opposite knee.', {
        aliases: ['Figure-four stretch', 'Piriformis stretch', 'Reclined pigeon'],
        steps: HOLD_STEPS('Lift the bottom foot and pull that thigh toward your chest until you feel a stretch in the crossed-leg glute.'),
      }),
      v('seated-figure-four', 'Seated Figure-Four Stretch', 'bodyweight', 'Sit tall on a chair or bench and cross one ankle over the opposite knee.', {
        aliases: ['Seated pigeon', 'Chair figure four'],
        steps: HOLD_STEPS('Hinge forward from your hips with a long spine until you feel a stretch in the crossed-leg glute.'),
      }),
      v('knee-to-chest', 'Knee-to-Opposite-Shoulder Stretch', 'bodyweight', 'Lie on your back with both legs straight.', {
        aliases: ['Supine knee-to-shoulder stretch', 'Knee across body stretch'],
        steps: HOLD_STEPS('Bend one knee and pull it up and across toward the opposite shoulder with both hands.'),
      }),
      v('it-band', 'Standing IT Band Stretch', 'bodyweight', 'Stand tall and cross one leg behind the other.', {
        primary: ['abductors'],
        secondary: ['glutes', 'obliques'],
        aliases: ['Standing cross-over stretch'],
        steps: HOLD_STEPS('Push the hip of the back leg out to the side and reach the same-side arm overhead until you feel a stretch along the outer hip.'),
      }),
    ],
  }),

  family({
    family: 'adductor-stretch',
    primary: ['adductors'],
    secondary: ['hamstrings', 'glutes'],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    ...STRETCH,
    aliases: ['Groin stretch', 'Inner thigh stretch'],
    steps: HOLD_STEPS('Ease into the position until you feel a stretch along your inner thighs.', 'Hold for the planned time, then come out slowly.'),
    cues: ['Keep your back long', ...STRETCH_CUES],
    mistakes: ['Pushing the knees down forcefully', ...STRETCH_MISTAKES.slice(0, 2)],
    related: ['hip-opener', 'glute-stretch', 'hamstring-stretch'],
    variants: [
      v('butterfly', 'Butterfly Stretch', 'bodyweight', 'Sit tall with the soles of your feet together and your knees falling out to the sides.', {
        aliases: ['Bound angle stretch'],
      }),
      v('frog', 'Frog Stretch', 'bodyweight', 'Start on your hands and knees and slide your knees out wide, with your ankles in line with your knees.', {
        level: 'intermediate',
        aliases: ['Frog pose'],
      }),
      v('straddle', 'Seated Straddle Stretch', 'bodyweight', 'Sit tall with your legs straight and spread as wide as is comfortable.', {
        secondary: ['hamstrings', 'lower_back'],
        aliases: ['Pancake stretch', 'Seated wide-leg stretch'],
        steps: HOLD_STEPS('Hinge forward from your hips with a long spine, walking your hands forward until you feel a stretch.', 'Hold for the planned time, then walk your hands back up.'),
      }),
      v('side-lunge', 'Side Lunge Stretch', 'bodyweight', 'Stand with your feet wide and toes pointing forward.', {
        aliases: ['Lateral lunge stretch', 'Side lunge groin stretch'],
        unilateral: true,
        steps: HOLD_STEPS('Bend one knee and shift your hips toward it, keeping the other leg straight, until you feel a stretch along the inner thigh of the straight leg.'),
      }),
    ],
  }),

  family({
    family: 'calf-stretch',
    primary: ['calves'],
    secondary: [],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    unilateral: true,
    ...STRETCH,
    aliases: ['Calf stretch'],
    steps: HOLD_STEPS('Lean forward until you feel a stretch in the calf of the back leg, keeping that heel on the floor.'),
    cues: ['Keep your back heel down', 'Point your back toes straight ahead', ...STRETCH_CUES.slice(0, 2)],
    mistakes: ['Letting the back heel lift', 'Turning the back foot out'],
    related: ['ankle-mobility', 'downward-dog', 'hamstring-stretch'],
    variants: [
      v('wall', 'Wall Calf Stretch', 'bodyweight', 'Stand facing a wall with your hands on it and one foot stepped back, back leg straight.', {
        aliases: ['Gastrocnemius stretch', 'Standing calf stretch'],
      }),
      v('soleus', 'Bent-Knee Calf Stretch', 'bodyweight', 'Stand facing a wall with one foot stepped back and both knees bent.', {
        aliases: ['Soleus stretch'],
        steps: HOLD_STEPS('Sink your hips down and bend your back knee until you feel a stretch low in the calf, keeping the heel down.'),
      }),
      v('step', 'Step Calf Stretch', 'bodyweight', 'Stand on a step with the ball of one foot on the edge and hold a rail for balance.', {
        aliases: ['Heel drop stretch'],
        steps: HOLD_STEPS('Let your heel sink slowly below the step until you feel a stretch in your calf.'),
      }),
      v('shin', 'Kneeling Shin Stretch', 'bodyweight', 'Kneel on a padded surface with the tops of your feet flat on the floor.', {
        unilateral: false,
        aliases: ['Tibialis stretch', 'Top-of-foot stretch'],
        steps: HOLD_STEPS('Sit back slowly toward your heels until you feel a stretch along the front of your shins and ankles.', 'Hold for the planned time, then lean forward to release.'),
      }),
    ],
  }),

  family({
    family: 'back-stretch',
    primary: ['lower_back'],
    secondary: ['lats', 'glutes'],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    ...STRETCH,
    steps: HOLD_STEPS('Ease into the position until you feel a gentle stretch through your back.', 'Hold for the planned time, then come out slowly.'),
    cues: STRETCH_CUES,
    mistakes: STRETCH_MISTAKES,
    related: ['spinal-twist', 'cat-cow', 'yoga-flow'],
    variants: [
      v('childs-pose', "Child's Pose", 'bodyweight', 'Kneel on a mat with your big toes together and knees apart, then sit back toward your heels and reach your arms forward.', {
        secondary: ['lats', 'glutes', 'upper_back'],
        aliases: ['Childs pose', 'Balasana'],
      }),
      v('cobra', 'Cobra Stretch', 'bodyweight', 'Lie face down with your hands under your shoulders and your legs straight.', {
        primary: ['abs', 'hip_flexors'],
        secondary: ['lower_back'],
        aliases: ['Cobra pose', 'Upward-facing stretch'],
        steps: HOLD_STEPS('Press your chest up gently while keeping your hips on the floor, only as high as is comfortable.', 'Hold for the planned time, then lower down slowly.'),
      }),
      v('sphinx', 'Sphinx Stretch', 'bodyweight', 'Lie face down and prop yourself up on your forearms with your elbows under your shoulders.', {
        primary: ['abs', 'hip_flexors'],
        secondary: ['lower_back'],
        aliases: ['Sphinx pose'],
      }),
      v('knees-to-chest', 'Knees-to-Chest Stretch', 'bodyweight', 'Lie on your back and hug both knees toward your chest.', {
        secondary: ['glutes'],
        aliases: ['Double knee to chest'],
      }),
      v('happy-baby', 'Happy Baby Stretch', 'bodyweight', 'Lie on your back, bend your knees toward your armpits and hold the outsides of your feet.', {
        primary: ['adductors', 'glutes'],
        secondary: ['lower_back', 'hamstrings'],
        aliases: ['Happy baby pose'],
      }),
    ],
  }),

  family({
    family: 'spinal-twist',
    primary: ['obliques', 'lower_back'],
    secondary: ['glutes', 'upper_back'],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    unilateral: true,
    ...STRETCH,
    aliases: ['Spinal twist'],
    steps: HOLD_STEPS('Rotate gently until you feel a stretch through your back and the side of your waist.'),
    cues: ['Grow tall before you rotate', ...STRETCH_CUES],
    mistakes: ['Cranking the twist with your arms', ...STRETCH_MISTAKES.slice(0, 2)],
    related: ['back-stretch', 'thoracic-rotation'],
    variants: [
      v('seated', 'Seated Spinal Twist', 'bodyweight', 'Sit tall with one leg straight, cross the other foot over it and hug that knee with the opposite arm.', {
        aliases: ['Seated twist'],
      }),
      v('supine', 'Supine Spinal Twist', 'bodyweight', 'Lie on your back with your arms out to the sides and bring one knee across your body toward the floor.', {
        aliases: ['Lying twist', 'Supine twist'],
      }),
      v('side-bend', 'Standing Side Bend Stretch', 'bodyweight', 'Stand tall with your feet hip-width apart and reach one arm overhead.', {
        primary: ['obliques', 'lats'],
        secondary: [],
        aliases: ['Standing side stretch', 'Overhead side reach'],
        steps: HOLD_STEPS('Lean gently to the opposite side until you feel a stretch along the side of your body.'),
      }),
    ],
  }),

  family({
    family: 'downward-dog',
    primary: ['hamstrings', 'calves'],
    secondary: ['lats', 'front_delts', 'lower_back'],
    pattern: 'stretch',
    mechanic: 'compound',
    category: 'stretching',
    level: 'beginner',
    ...STRETCH,
    steps: HOLD_STEPS('Push your hips up and back so your body forms an upside-down V, pressing your heels toward the floor.', 'Hold for the planned time, then lower your knees to the floor.'),
    cues: ['Bend your knees if your back rounds', 'Press the floor away', ...STRETCH_CUES.slice(0, 1)],
    mistakes: ['Rounding the back to get the heels down', 'Shrugging the shoulders to the ears'],
    related: ['hamstring-stretch', 'calf-stretch', 'lat-stretch'],
    variants: [
      v('', 'Downward Dog', 'bodyweight', 'Start on your hands and knees with your hands slightly in front of your shoulders and toes tucked.', {
        aliases: ['Downward-facing dog', 'Down dog'],
      }),
    ],
  }),

  family({
    family: 'chest-stretch',
    primary: ['chest'],
    secondary: ['front_delts', 'biceps'],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    ...STRETCH,
    aliases: ['Pec stretch'],
    steps: HOLD_STEPS('Gently open your chest until you feel a stretch across the front of your chest and shoulder.', 'Hold for the planned time, then ease out slowly.'),
    cues: ['Keep your shoulder down away from your ear', ...STRETCH_CUES],
    mistakes: ['Pushing into pinching at the front of the shoulder', ...STRETCH_MISTAKES.slice(0, 1)],
    related: ['shoulder-stretch', 'shoulder-pass-through', 'lat-stretch'],
    variants: [
      v('doorway', 'Doorway Chest Stretch', 'bodyweight', 'Stand in a doorway and place your forearms on the frame with your elbows at about shoulder height, then step one foot through.', {
        aliases: ['Doorway pec stretch'],
      }),
      v('single-arm-wall', 'Single-Arm Wall Chest Stretch', 'bodyweight', 'Stand side-on to a wall and place your palm on it behind you at shoulder height.', {
        unilateral: true,
        steps: HOLD_STEPS('Turn your body slowly away from the wall until you feel a stretch across your chest.'),
      }),
      v('foam-roller', 'Foam Roller Chest Opener', 'other', 'Lie lengthwise on a foam roller so your head and spine are supported, knees bent and feet flat.', {
        aliases: ['Lying chest opener'],
        steps: HOLD_STEPS('Let your arms fall out to the sides with palms up until you feel a gentle stretch across your chest.', 'Hold for the planned time, then bring your arms in and roll off to the side.'),
      }),
    ],
  }),

  family({
    family: 'shoulder-stretch',
    primary: ['rear_delts'],
    secondary: ['upper_back', 'side_delts'],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    unilateral: true,
    ...STRETCH,
    aliases: ['Shoulder stretch'],
    steps: HOLD_STEPS('Ease into the position until you feel a gentle stretch around the shoulder.'),
    cues: ['Keep your shoulders level', ...STRETCH_CUES],
    mistakes: ['Pulling hard on the joint', ...STRETCH_MISTAKES.slice(0, 2)],
    related: ['chest-stretch', 'lat-stretch', 'arm-stretch'],
    variants: [
      v('cross-body', 'Cross-Body Shoulder Stretch', 'bodyweight', 'Stand or sit tall and bring one straight arm across your chest, holding it above the elbow with your other hand.', {
        aliases: ['Cross-arm stretch'],
      }),
      v('sleeper', 'Sleeper Stretch', 'bodyweight', 'Lie on your side with your bottom arm out in front at shoulder height and your elbow bent to 90 degrees.', {
        aliases: ['Side-lying internal rotation stretch', 'Posterior shoulder stretch'],
        level: 'intermediate',
        steps: HOLD_STEPS('Use your top hand to gently ease your bottom forearm toward the floor until you feel a light stretch at the back of the shoulder.'),
        cues: ['Use very light pressure'],
      }),
      v('behind-back', 'Behind-the-Back Towel Stretch', 'other', 'Hold a towel in one hand over your shoulder and grab the bottom of it with your other hand behind your back.', {
        primary: ['front_delts', 'triceps'],
        secondary: ['rear_delts'],
        aliases: ['Towel shoulder stretch'],
        steps: HOLD_STEPS('Gently pull the towel up with the top hand, then down with the bottom hand, until you feel a stretch in each shoulder.'),
      }),
    ],
  }),

  family({
    family: 'arm-stretch',
    primary: ['triceps'],
    secondary: ['lats'],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    unilateral: true,
    ...STRETCH,
    steps: HOLD_STEPS('Ease into the position until you feel a gentle stretch along the arm.'),
    cues: STRETCH_CUES,
    mistakes: STRETCH_MISTAKES.slice(0, 2),
    related: ['shoulder-stretch', 'wrist-stretch'],
    variants: [
      v('triceps', 'Overhead Triceps Stretch', 'bodyweight', 'Reach one arm overhead and bend the elbow so your hand drops behind your head, then hold the elbow with your other hand.', {
        aliases: ['Triceps stretch'],
      }),
      v('biceps', 'Biceps Wall Stretch', 'bodyweight', 'Stand side-on to a wall and place your palm on it slightly behind you at shoulder height, thumb pointing up.', {
        primary: ['biceps'],
        secondary: ['chest', 'front_delts'],
        aliases: ['Biceps stretch'],
        steps: HOLD_STEPS('Turn your body slowly away from the wall with your arm straight until you feel a stretch along the front of your arm.'),
      }),
    ],
  }),

  family({
    family: 'lat-stretch',
    primary: ['lats'],
    secondary: ['triceps', 'upper_back'],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    ...STRETCH,
    aliases: ['Lat stretch'],
    steps: HOLD_STEPS('Sink your hips back and let your chest drop until you feel a stretch along the side of your back.', 'Hold for the planned time, then ease out slowly.'),
    cues: ['Keep your arms long', ...STRETCH_CUES],
    mistakes: ['Arching the lower back', ...STRETCH_MISTAKES.slice(0, 2)],
    related: ['downward-dog', 'thoracic-extension', 'shoulder-stretch'],
    variants: [
      v('standing', 'Standing Lat Stretch', 'bodyweight', 'Hold a rack upright or door frame at about hip height with one or both hands and step back.', {
        aliases: ['Rack lat stretch'],
      }),
      v('side-reach', "Child's Pose Side Reach", 'bodyweight', "Kneel in child's pose and walk both hands over to one side.", {
        unilateral: true,
        aliases: ["Side child's pose"],
      }),
      v('puppy', 'Puppy Pose', 'bodyweight', 'Start on your hands and knees and walk your hands forward while keeping your hips over your knees.', {
        secondary: ['upper_back', 'front_delts'],
        aliases: ['Puppy stretch', 'Melting heart pose'],
        steps: HOLD_STEPS('Lower your chest toward the floor between your arms.', 'Hold for the planned time, then walk your hands back in.'),
      }),
    ],
  }),

  family({
    family: 'neck-stretch',
    primary: ['neck', 'traps'],
    secondary: [],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    unilateral: true,
    ...STRETCH,
    aliases: ['Neck stretch'],
    steps: HOLD_STEPS('Tilt your head gently until you feel a light stretch along the side or back of your neck.'),
    cues: ['Keep your shoulders relaxed and down', 'Use only light hand pressure', ...STRETCH_CUES.slice(0, 1)],
    mistakes: ['Pulling hard on the head', 'Shrugging the opposite shoulder'],
    related: ['neck-isometric', 'chin-tuck'],
    variants: [
      v('upper-trap', 'Upper Trap Stretch', 'bodyweight', 'Sit or stand tall and hold the edge of your seat or reach your hand down by your side.', {
        aliases: ['Side neck stretch', 'Ear-to-shoulder stretch'],
        steps: HOLD_STEPS('Tilt your ear toward your opposite shoulder, keeping your nose facing forward.'),
      }),
      v('levator', 'Levator Scapulae Stretch', 'bodyweight', 'Sit or stand tall with one hand behind your back or holding your seat.', {
        aliases: ['Levator stretch'],
        steps: HOLD_STEPS('Turn your head about 45 degrees away from that side and look down toward your opposite armpit.'),
      }),
    ],
  }),

  family({
    family: 'wrist-stretch',
    primary: ['forearms'],
    secondary: [],
    pattern: 'stretch',
    mechanic: 'isolation',
    category: 'stretching',
    level: 'beginner',
    unilateral: true,
    ...STRETCH,
    aliases: ['Wrist stretch', 'Forearm stretch'],
    steps: HOLD_STEPS('Gently ease your hand back with your other hand until you feel a stretch along your forearm.'),
    cues: ['Keep your elbow straight', 'Use light pressure', ...STRETCH_CUES.slice(0, 1)],
    mistakes: ['Forcing the wrist into pain', 'Bending the elbow'],
    related: ['arm-stretch', 'wrist-curl', 'controlled-articular-rotation'],
    variants: [
      v('flexor', 'Wrist Flexor Stretch', 'bodyweight', 'Hold one arm straight out in front with your palm facing forward and fingers pointing up.', {
        aliases: ['Forearm flexor stretch'],
      }),
      v('extensor', 'Wrist Extensor Stretch', 'bodyweight', 'Hold one arm straight out in front with your palm facing down and fingers pointing to the floor.', {
        aliases: ['Forearm extensor stretch'],
      }),
      v('prayer', 'Prayer Stretch', 'bodyweight', 'Press your palms together in front of your chest with your elbows out.', {
        aliases: ['Wrist prayer stretch', 'Palms-together wrist stretch'],
        unilateral: false,
        steps: HOLD_STEPS('Lower your hands slowly toward your waist while keeping your palms together until you feel a stretch.', 'Hold for the planned time, then release.'),
      }),
    ],
  }),
];
