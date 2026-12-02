/**
 * Jumps, hops, bounds and medicine ball throws.
 */
import { family, v, type FamilySpec } from './builder';

const PLYO = { repRange: [4, 8] as [number, number], restSec: 90 };
const THROW = { repRange: [6, 10] as [number, number], restSec: 90 };

const LANDING_CUES = ['Land softly and quietly', 'Knees track over your toes', 'Reset before each rep'];
const LANDING_MISTAKES = ['Landing stiff-legged', 'Letting the knees cave inward on landing', 'Rushing reps when tired'];

export const PLYOMETRIC: FamilySpec[] = [
  family({
    family: 'box-jump',
    primary: ['quads', 'glutes'],
    secondary: ['calves', 'hamstrings'],
    pattern: 'plyometric',
    mechanic: 'compound',
    category: 'plyometric',
    level: 'beginner',
    ...PLYO,
    steps: [
      'Swing your arms back as you dip into a quarter squat.',
      'Jump up explosively and land softly on the box with both feet flat.',
      'Stand up tall on the box, then step down rather than jumping down.',
    ],
    cues: ['Pick a box you can land on with ease', ...LANDING_CUES],
    mistakes: ['Choosing a box so high you land in a deep squat', 'Jumping back down off the box', ...LANDING_MISTAKES],
    related: ['countermovement-jump', 'broad-jump', 'jump-squat'],
    variants: [
      v('', 'Box Jump', 'bodyweight', 'Stand about a foot in front of a sturdy plyo box with your feet hip-width apart.', {
        aliases: ['Plyo box jump'],
      }),
      v('seated', 'Seated Box Jump', 'bodyweight', 'Sit on a bench with your feet flat and a sturdy plyo box about a foot in front of you.', {
        aliases: ['Box jump from seated', 'Seated jump to box'],
        level: 'intermediate',
        steps: [
          'Swing your arms back while staying seated.',
          'Drive through your feet to jump from the seat and land softly on the box.',
          'Stand tall on the box, then step down.',
        ],
      }),
      v('single-leg', 'Single-Leg Box Jump', 'bodyweight', 'Stand on one leg about a foot in front of a low, sturdy plyo box.', {
        level: 'advanced',
        unilateral: true,
        steps: [
          'Swing your arms back as you dip on your standing leg.',
          'Jump up and land softly on the box on the same leg.',
          'Step down and finish the reps before switching legs.',
        ],
      }),
      v('lateral', 'Lateral Box Jump', 'bodyweight', 'Stand side-on to a low, sturdy plyo box with your feet hip-width apart.', {
        aliases: ['Side box jump', 'Lateral jump to box'],
        level: 'intermediate',
        steps: [
          'Dip into a quarter squat and swing your arms.',
          'Jump sideways onto the box and land softly with both feet.',
          'Step down and alternate the side you start from.',
        ],
      }),
    ],
  }),

  family({
    family: 'countermovement-jump',
    primary: ['quads', 'glutes'],
    secondary: ['calves', 'hamstrings'],
    pattern: 'plyometric',
    mechanic: 'compound',
    category: 'plyometric',
    level: 'beginner',
    ...PLYO,
    aliases: ['Vertical jump', 'CMJ'],
    steps: [
      'Dip quickly into a quarter squat while swinging your arms back.',
      'Jump straight up as high as you can, reaching overhead.',
      'Land softly in the same spot and reset before the next rep.',
    ],
    cues: LANDING_CUES,
    mistakes: LANDING_MISTAKES,
    related: ['box-jump', 'jump-squat', 'tuck-jump'],
    variants: [
      v('', 'Countermovement Jump', 'bodyweight', 'Stand tall on a firm, non-slip surface with your feet hip-width apart.'),
      v('single-leg', 'Single-Leg Vertical Jump', 'bodyweight', 'Stand on one leg on a firm, non-slip surface.', {
        level: 'intermediate',
        unilateral: true,
        aliases: ['One-leg vertical jump'],
        steps: [
          'Dip on your standing leg while swinging your arms back.',
          'Jump straight up as high as you can off the one leg.',
          'Land softly on the same leg, reset and finish the reps before switching.',
        ],
      }),
    ],
  }),

  family({
    family: 'broad-jump',
    primary: ['glutes', 'hamstrings', 'quads'],
    secondary: ['calves'],
    pattern: 'plyometric',
    mechanic: 'compound',
    category: 'plyometric',
    level: 'beginner',
    ...PLYO,
    aliases: ['Standing long jump'],
    steps: [
      'Swing your arms back as you hinge and dip into a quarter squat.',
      'Jump forward as far as you can, driving your arms forward.',
      'Land softly on both feet in a squat, stick the landing and walk back to reset.',
    ],
    cues: ['Stick the landing before you move', ...LANDING_CUES],
    mistakes: ['Falling forward on landing', ...LANDING_MISTAKES],
    related: ['box-jump', 'lateral-bound', 'bounding'],
    variants: [
      v('', 'Broad Jump', 'bodyweight', 'Stand behind a line on a firm, non-slip surface with clear space in front of you.'),
      v('single-leg', 'Single-Leg Broad Jump', 'bodyweight', 'Stand on one leg behind a line on a firm, non-slip surface with clear space in front of you.', {
        level: 'advanced',
        unilateral: true,
        steps: [
          'Swing your arms back as you dip on your standing leg.',
          'Jump forward off the one leg as far as you can control.',
          'Land softly on the same leg, stick it, and finish the reps before switching.',
        ],
      }),
    ],
  }),

  family({
    family: 'depth-jump',
    primary: ['quads', 'calves'],
    secondary: ['glutes', 'hamstrings'],
    pattern: 'plyometric',
    mechanic: 'compound',
    category: 'plyometric',
    level: 'advanced',
    ...PLYO,
    repRange: [3, 6],
    restSec: 120,
    steps: [
      'Step off the box, do not jump off it, and land on both feet at once.',
      'As soon as you land, jump straight up as high as you can with minimal ground contact.',
      'Land softly again and walk back to the box to reset.',
    ],
    cues: ['Step off, do not hop off', 'Spend as little time on the ground as possible', 'Start with a low box'],
    mistakes: ['Using a box that is too high', 'Sinking deep on the first landing', 'Doing these when fatigued'],
    related: ['box-jump', 'hurdle-hop', 'countermovement-jump'],
    variants: [
      v('', 'Depth Jump', 'bodyweight', 'Stand on a low, sturdy box with your toes near the edge and clear space in front.', {
        aliases: ['Drop jump', 'Shock jump'],
      }),
      v('drop', 'Depth Drop', 'bodyweight', 'Stand on a low, sturdy box with your toes near the edge and clear space in front.', {
        level: 'intermediate',
        aliases: ['Drop landing', 'Altitude landing'],
        steps: [
          'Step off the box and land on both feet at once.',
          'Absorb the landing in a quarter squat and hold it for a second.',
          'Stand up and walk back to the box to reset.',
        ],
      }),
    ],
  }),

  family({
    family: 'jump-squat',
    primary: ['quads', 'glutes'],
    secondary: ['calves', 'hamstrings'],
    pattern: 'plyometric',
    mechanic: 'compound',
    category: 'plyometric',
    level: 'beginner',
    ...PLYO,
    aliases: ['Squat jump'],
    steps: [
      'Squat down to about parallel or slightly above, keeping your chest up.',
      'Jump up explosively as high as you can.',
      'Land softly and sink straight into the next rep.',
    ],
    cues: LANDING_CUES,
    mistakes: ['Using a load so heavy the jump is slow', ...LANDING_MISTAKES],
    related: ['countermovement-jump', 'box-jump', 'bodyweight-squat'],
    variants: [
      v('', 'Jump Squat', 'bodyweight', 'Stand with your feet about shoulder-width apart and your hands at your chest or by your sides.', {
        aliases: ['Bodyweight jump squat'],
      }),
      v('dumbbell', 'Dumbbell Jump Squat', 'dumbbell', 'Hold a light dumbbell in each hand at your sides with your feet about shoulder-width apart.', {
        level: 'intermediate',
        metric: 'weight_reps',
      }),
      v('trap-bar', 'Trap Bar Jump', 'trap_bar', 'Stand inside a lightly loaded trap bar and grip the handles with your arms straight.', {
        level: 'intermediate',
        metric: 'weight_reps',
        aliases: ['Hex bar jump', 'Trap bar jump squat'],
        steps: [
          'Dip into a quarter squat while keeping your back flat.',
          'Jump straight up as high as you can, keeping your arms long.',
          'Land softly, reset your position and repeat.',
        ],
      }),
    ],
  }),

  family({
    family: 'tuck-jump',
    primary: ['quads', 'hip_flexors'],
    secondary: ['glutes', 'calves', 'abs'],
    pattern: 'plyometric',
    mechanic: 'compound',
    category: 'plyometric',
    ...PLYO,
    steps: [
      'Dip quickly and jump straight up.',
      'Drive your knees up toward your chest at the top of the jump.',
      'Extend your legs before landing softly, then go straight into the next rep.',
    ],
    cues: ['Bring the knees up, not the chest down', ...LANDING_CUES],
    mistakes: ['Hunching forward to meet the knees', ...LANDING_MISTAKES],
    related: ['countermovement-jump', 'jump-squat', 'pogo-hop'],
    variants: [
      v('', 'Tuck Jump', 'bodyweight', 'Stand tall on a firm, non-slip surface with your feet hip-width apart.', {
        aliases: ['Knee tuck jump'],
      }),
    ],
  }),

  family({
    family: 'split-jump',
    primary: ['quads', 'glutes'],
    secondary: ['hamstrings', 'calves', 'adductors'],
    pattern: 'plyometric',
    mechanic: 'compound',
    category: 'plyometric',
    ...PLYO,
    aliases: ['Jumping lunge', 'Lunge jump'],
    steps: [
      'Lower into a lunge with both knees bent.',
      'Jump up explosively and switch your legs in the air.',
      'Land softly in a lunge with the other leg forward and repeat.',
    ],
    cues: ['Stay tall through your torso', ...LANDING_CUES],
    mistakes: ['Slamming the back knee into the floor', ...LANDING_MISTAKES],
    related: ['split-squat', 'jump-squat', 'lateral-bound'],
    variants: [
      v('', 'Split Jump', 'bodyweight', 'Stand in a split stance with one foot forward and one back, about hip-width apart.', {
        aliases: ['Split squat jump'],
      }),
    ],
  }),

  family({
    family: 'lateral-bound',
    primary: ['glutes', 'abductors', 'quads'],
    secondary: ['calves', 'adductors'],
    pattern: 'plyometric',
    mechanic: 'compound',
    category: 'plyometric',
    ...PLYO,
    steps: [
      'Push off your outside leg to jump sideways.',
      'Land softly on the opposite leg and hold the landing briefly.',
      'Bound back the other way and keep alternating.',
    ],
    cues: ['Stick each landing', 'Keep your hips back on landing', 'Push off the whole foot'],
    mistakes: ['Landing with the knee caving in', 'Bounding further than you can control'],
    related: ['broad-jump', 'bounding', 'lateral-lunge'],
    variants: [
      v('', 'Lateral Bound', 'bodyweight', 'Stand on one leg with clear space to either side.', {
        aliases: ['Side bound', 'Lateral jump'],
      }),
      v('skater', 'Skater Jump', 'bodyweight', 'Stand on one leg with clear space to either side and your torso leaning slightly forward.', {
        level: 'beginner',
        aliases: ['Skaters', 'Speed skater'],
        steps: [
          'Push off sideways and swing your arms across your body.',
          'Land softly on the opposite leg and sweep your back leg behind it.',
          'Keep alternating side to side at a steady rhythm.',
        ],
      }),
    ],
  }),

  family({
    family: 'bounding',
    primary: ['glutes', 'hamstrings'],
    secondary: ['quads', 'calves', 'hip_flexors'],
    pattern: 'plyometric',
    mechanic: 'compound',
    category: 'plyometric',
    level: 'advanced',
    ...PLYO,
    steps: [
      'Push off one leg and drive the opposite knee forward and up.',
      'Stay in the air as long as you can, then land on the front foot.',
      'Push off again immediately and continue alternating for the planned distance.',
    ],
    cues: ['Drive the knee up and forward', 'Use your arms', 'Stay tall'],
    mistakes: ['Landing with the foot far in front of the body', 'Turning it into a run'],
    related: ['broad-jump', 'lateral-bound', 'outdoor-run'],
    variants: [
      v('', 'Bounding', 'bodyweight', 'Use a long, flat, non-slip stretch of ground such as a track or grass field and start with a short jog.', {
        aliases: ['Alternate leg bound', 'Power skip'],
      }),
    ],
  }),

  family({
    family: 'pogo-hop',
    primary: ['calves'],
    secondary: ['quads'],
    pattern: 'plyometric',
    mechanic: 'isolation',
    category: 'plyometric',
    level: 'beginner',
    ...PLYO,
    repRange: [10, 20],
    restSec: 60,
    steps: [
      'Keep your knees nearly straight and your weight on the balls of your feet.',
      'Bounce up and down quickly, using your ankles like springs.',
      'Keep a steady rhythm for the planned reps.',
    ],
    cues: ['Stiff ankles, quick contacts', 'Stay on the balls of your feet', 'Keep your torso tall'],
    mistakes: ['Bending the knees to jump', 'Letting the heels crash down'],
    related: ['jump-rope', 'standing-calf-raise', 'hurdle-hop'],
    variants: [
      v('', 'Pogo Hop', 'bodyweight', 'Stand tall on a firm, non-slip surface with your feet hip-width apart.', {
        aliases: ['Pogo jump', 'Ankle hop'],
      }),
      v('single-leg', 'Single-Leg Hop', 'bodyweight', 'Stand tall on one leg on a firm, non-slip surface.', {
        level: 'intermediate',
        unilateral: true,
        aliases: ['Single-leg pogo'],
        steps: [
          'Keep your standing knee nearly straight and your weight on the ball of your foot.',
          'Hop up and down quickly on that leg.',
          'Finish the reps, then switch legs.',
        ],
      }),
    ],
  }),

  family({
    family: 'hurdle-hop',
    primary: ['quads', 'calves'],
    secondary: ['glutes', 'hamstrings', 'hip_flexors'],
    pattern: 'plyometric',
    mechanic: 'compound',
    category: 'plyometric',
    level: 'advanced',
    ...PLYO,
    steps: [
      'Jump over the first hurdle with both feet, tucking your knees up.',
      'Land softly and rebound straight over the next hurdle with a quick ground contact.',
      'Continue down the row, then walk back to reset.',
    ],
    cues: ['Start with low hurdles', 'Quick contacts', 'Keep your arms driving'],
    mistakes: ['Using hurdles that are too tall', 'Pausing between hurdles', 'Landing heavily on the heels'],
    related: ['depth-jump', 'pogo-hop', 'tuck-jump'],
    variants: [
      v('', 'Hurdle Hop', 'bodyweight', 'Set out a row of low mini hurdles about a stride apart on a non-slip surface.', {
        aliases: ['Hurdle jump'],
      }),
    ],
  }),

  family({
    family: 'medicine-ball',
    primary: ['abs', 'lats'],
    secondary: ['front_delts', 'glutes', 'triceps'],
    pattern: 'plyometric',
    mechanic: 'compound',
    category: 'plyometric',
    level: 'beginner',
    ...THROW,
    aliases: ['Med ball'],
    steps: [
      'Brace your midsection and load your hips as described.',
      'Throw the ball explosively, finishing with your whole body.',
      'Collect the ball and reset before the next rep.',
    ],
    cues: ['Throw with your hips, not just your arms', 'Use a ball that lets you move fast', 'Reset fully between reps'],
    mistakes: ['Using a ball that is too heavy to throw quickly', 'Throwing toward a surface that can rebound into your face'],
    related: ['woodchopper', 'sledgehammer', 'push-press'],
    variants: [
      v('slam', 'Medicine Ball Slam', 'medicine_ball', 'Stand with your feet shoulder-width apart holding a slam ball overhead with both hands.', {
        aliases: ['Ball slam', 'Slam ball'],
        steps: [
          'Reach tall with the ball overhead.',
          'Slam the ball into the floor in front of you by pulling your arms down and hinging at the hips.',
          'Squat to pick the ball up and repeat.',
        ],
      }),
      v('chest-pass', 'Medicine Ball Chest Pass', 'medicine_ball', 'Stand facing a solid wall or partner about two to three metres away, holding the ball at your chest.', {
        primary: ['chest', 'triceps'],
        secondary: ['front_delts', 'abs'],
        aliases: ['Chest pass'],
        steps: [
          'Step toward the target as you push the ball away from your chest.',
          'Extend your arms fully and release the ball explosively.',
          'Catch the rebound with soft arms and reset.',
        ],
      }),
      v('rotational-throw', 'Medicine Ball Rotational Throw', 'medicine_ball', 'Stand side-on to a solid wall about a metre away, holding the ball at your hip.', {
        unilateral: true,
        pattern: 'core_rotation',
        primary: ['obliques', 'abs'],
        secondary: ['glutes', 'front_delts'],
        aliases: ['Rotational med ball throw', 'Side toss'],
        steps: [
          'Rotate away from the wall to load your back hip.',
          'Turn your hips, then torso, explosively to throw the ball into the wall.',
          'Catch it and repeat, finishing the reps before switching sides.',
        ],
      }),
      v('overhead-throw', 'Medicine Ball Overhead Throw', 'medicine_ball', 'Stand facing a solid wall or open field with the ball held overhead in both hands.', {
        primary: ['lats', 'abs'],
        secondary: ['triceps', 'front_delts'],
        aliases: ['Overhead med ball throw', 'Soccer throw'],
        steps: [
          'Bring the ball behind your head while keeping your ribs down.',
          'Throw it forward explosively by pulling your arms through and stepping in.',
          'Collect the ball and reset.',
        ],
      }),
      v('wall-ball', 'Wall Ball', 'medicine_ball', 'Stand facing a wall about an arm length away holding a soft medicine ball at your chest, with a target marked above you.', {
        primary: ['quads', 'glutes', 'front_delts'],
        secondary: ['triceps', 'abs'],
        repRange: [10, 20],
        aliases: ['Wall ball shot', 'Med ball wall shot'],
        steps: [
          'Squat down to about parallel with the ball at your chest.',
          'Stand up explosively and throw the ball to the target in one motion.',
          'Catch the ball as it falls and go straight into the next squat.',
        ],
      }),
      v('scoop-toss', 'Medicine Ball Scoop Toss', 'medicine_ball', 'Stand with your feet hip-width apart in open space, holding the ball between your legs with straight arms.', {
        primary: ['glutes', 'hamstrings'],
        secondary: ['lower_back', 'front_delts'],
        aliases: ['Backward med ball toss', 'Overhead backward throw'],
        steps: [
          'Hinge and dip with the ball between your knees.',
          'Drive your hips forward explosively and throw the ball up and back over your head.',
          'Turn around, collect the ball and reset.',
        ],
      }),
    ],
  }),
];
