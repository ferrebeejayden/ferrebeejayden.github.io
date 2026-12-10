/**
 * Breathing and safety guidance for the exercise guide (About tab).
 *
 * Written once per movement pattern, with overrides for kinds of training (Olympic lifts,
 * jumps, cardio, mobility, stretching, rehab) and for families that need their own words
 * (carries, kettlebell swings, gymnastics skills, foam rolling…). Heavy barbell and Smith
 * machine work adds a spotter or safety-pin note. Every entry ends with the same plain stop
 * rule. Custom exercises get the guidance for their movement pattern (or the built-in they
 * are based on), labelled as general guidance.
 *
 * Keep it short, practical and in plain gym language. No medical claims: nothing here treats,
 * cures or prevents anything (tests/exercises.test.ts checks the wording).
 */
import type { EquipmentType, ExerciseCategory, MovementPattern } from '@/core/types';

export interface ExerciseGuidance {
  /** One sentence on when to breathe. */
  breathing: string;
  /** Short safety points, most specific first; the last one is always the stop rule. */
  safety: string[];
  /** True for custom exercises: general guidance for the movement, not written for this exercise. */
  general: boolean;
  /** Where the guidance came from: the exercise family, its kind of training, or its movement pattern. */
  source: 'family' | 'category' | 'pattern';
}

interface Entry {
  breathing: string;
  safety: string[];
}

/** The rule every entry ends with. */
export const STOP_RULE = 'Stop if you feel sharp or unusual pain.';

const OUT_UP = 'Breathe out as you lift; breathe in as you lower.';
const SLOW = 'Use a weight you can control without swinging.';

const PRESS: Entry = {
  breathing: 'Breathe in and brace before you lower the weight; breathe out as you press it back up.',
  safety: ['Keep your shoulder blades set and your wrists over your elbows.', 'Lower under control; don’t bounce the weight.'],
};

const PATTERN: Record<MovementPattern, Entry> = {
  horizontal_push: PRESS,
  incline_push: PRESS,
  decline_push: PRESS,
  vertical_push: {
    breathing: 'Breathe in and brace before each rep; breathe out near the top.',
    safety: ['Squeeze your glutes and keep your ribs down so your lower back doesn’t arch.'],
  },
  chest_fly: {
    breathing: 'Breathe in as your arms open; breathe out as you bring them together.',
    safety: ['Keep a slight bend in your elbows and only open as far as your shoulders are comfortable.'],
  },
  horizontal_pull: {
    breathing: 'Breathe out as you pull; breathe in as you lower under control.',
    safety: ['Keep your back flat and don’t jerk the weight.', 'Chest-supported or seated rows take the strain off your lower back.'],
  },
  vertical_pull: {
    breathing: 'Breathe out as you pull; breathe in as you return.',
    safety: ['Pull to the front, not behind your neck, and control the way back.'],
  },
  pullover: {
    breathing: 'Breathe in as your arms go back; breathe out as you pull the weight over.',
    safety: ['Only take your arms back as far as your shoulders comfortably allow.'],
  },
  rear_delt_fly: { breathing: OUT_UP, safety: [SLOW] },
  lateral_raise: { breathing: OUT_UP, safety: [SLOW, 'Raise to about shoulder height; higher adds little.'] },
  front_raise: { breathing: OUT_UP, safety: [SLOW] },
  shrug: {
    breathing: 'Breathe steadily; don’t hold your breath through the set.',
    safety: ['Lift straight up and down; there’s no need to roll your shoulders.'],
  },
  elbow_flexion: { breathing: OUT_UP, safety: ['Keep your elbows still and don’t swing the weight up.'] },
  elbow_extension: {
    breathing: 'Breathe out as you straighten your arms; breathe in as you bend them.',
    safety: ['Lower slowly, especially when the weight comes near your head.'],
  },
  wrist: {
    breathing: 'Breathe steadily throughout.',
    safety: ['Start with a light weight and a slow, small range.'],
  },
  squat: {
    breathing: 'Breathe in and brace before you go down; breathe out near the top.',
    safety: ['Keep your knees in line with your toes and your heels down.'],
  },
  lunge: {
    breathing: 'Breathe in on the way down; breathe out as you drive back up.',
    safety: ['Keep your front knee in line with your toes; hold something for balance if you need to.'],
  },
  hinge: {
    breathing: 'Breathe in and brace before each rep; breathe out once you’re standing tall.',
    safety: ['Keep your back flat and the weight close to your legs.'],
  },
  hip_extension: {
    breathing: 'Breathe out as your hips come up; breathe in as you lower.',
    safety: ['Finish with your glutes, not by arching your lower back.'],
  },
  knee_extension: { breathing: OUT_UP, safety: ['Lower under control; don’t let the weight stack slam.'] },
  knee_flexion: { breathing: OUT_UP, safety: ['Lower under control and keep your hips down on the pad.'] },
  hip_abduction: { breathing: OUT_UP, safety: ['Move slowly in a range that feels comfortable.'] },
  hip_adduction: { breathing: OUT_UP, safety: ['Move slowly in a range that feels comfortable.'] },
  calf_raise: { breathing: OUT_UP, safety: ['Pause at the bottom; don’t bounce out of the stretch.'] },
  core_flexion: {
    breathing: 'Breathe out as you curl up; breathe in as you lower.',
    safety: ['Curl your spine gently and don’t pull on your neck.'],
  },
  core_anti_extension: {
    breathing: 'Keep breathing in short, steady breaths while you brace.',
    safety: ['End the set when your lower back starts to sag or arch.'],
  },
  core_rotation: {
    breathing: 'Breathe out as you turn; breathe in as you come back.',
    safety: ['Turn through your upper back and hips together, and start light.'],
  },
  core_anti_rotation: {
    breathing: 'Breathe out as you press out; keep breathing steadily while you hold.',
    safety: ['If the load twists you, use a lighter one.'],
  },
  core_lateral: {
    breathing: 'Breathe steadily; don’t hold your breath.',
    safety: ['Bend straight to the side, not forwards.'],
  },
  carry: {
    breathing: 'Brace and keep breathing in short breaths as you walk.',
    safety: ['Pick up and put down the load with a flat back.', 'Set it down when your grip or posture starts to go.'],
  },
  olympic: {
    breathing: 'Breathe in and brace before you start each lift; reset your breath between reps.',
    safety: ['Learn the lift with a coach and an empty bar or a pipe first.', 'Use bumper plates and clear space so you can drop a missed lift.'],
  },
  plyometric: {
    breathing: 'Breathe out as you take off; breathe in as you reset between jumps.',
    safety: ['Land softly with your knees in line with your toes.', 'End the set when the jumps slow down or the landings get loud.'],
  },
  cardio: {
    breathing: 'Breathe at a steady rhythm; at an easy pace you can still talk in short sentences.',
    safety: ['Warm up for a few minutes and build up time and pace gradually.'],
  },
  mobility: {
    breathing: 'Breathe slowly and move with your breath.',
    safety: ['Move slowly within a comfortable range; don’t force or bounce.'],
  },
  stretch: {
    breathing: 'Breathe slowly; let each breath out help you relax a little further.',
    safety: ['Ease into mild tension, never pain, and don’t bounce.'],
  },
  neck: {
    breathing: 'Breathe slowly and keep your shoulders relaxed.',
    safety: ['Use slow, gentle movements and light resistance only.'],
  },
  other: {
    breathing: 'Breathe out during the hardest part; don’t hold your breath for long.',
    safety: ['Start light and use a range you can control.'],
  },
};

/** Kinds of training whose guidance replaces the pattern's (an overhead squat is an Olympic lift first). */
const CATEGORY: Partial<Record<ExerciseCategory, Entry>> = {
  olympic: PATTERN.olympic,
  plyometric: PATTERN.plyometric,
  cardio: PATTERN.cardio,
  mobility: PATTERN.mobility,
  stretching: PATTERN.stretch,
  rehab: {
    breathing: 'Breathe slowly and steadily throughout.',
    safety: ['This is a general exercise, not a treatment; follow any guidance from your clinician.', 'Stop if it causes sharp pain.'],
  },
};

const SKILL = 'An advanced skill: work up through the easier steps first. It loads your shoulders and elbows heavily.';
const STRONGMAN = 'Start light in a clear space, with someone nearby; let go of the load if you lose position.';

/** Families whose guidance replaces the pattern's or category's. */
const FAMILY: Record<string, Partial<Entry>> = {
  'push-up': {
    breathing: 'Breathe in as you lower; breathe out as you push up.',
    safety: ['Keep a straight line from head to heels; raise your hands or drop to your knees if your hips sag.'],
  },
  dip: { safety: ['Only go as deep as your shoulders comfortably allow, about upper arms level with the floor.'] },
  'bench-dip': { safety: ['Only go as deep as your shoulders comfortably allow, and keep the bench steady.'] },
  'leg-press': {
    safety: ['Keep your lower back on the pad; don’t let your hips roll up at the bottom.', 'Don’t lock your knees hard at the top, and use the safety stops.'],
  },
  'hip-thrust': { safety: ['Pad the bar and set your upper back on a bench that can’t slide.', 'Finish with your glutes, not by arching your lower back.'] },
  'kettlebell-swing': {
    breathing: 'Breathe out sharply as your hips snap forward; breathe in as the bell swings back.',
    safety: ['Swing from your hips, not your arms or lower back.', 'Clear the space in front of and behind you.'],
  },
  'turkish-get-up': {
    breathing: 'Breathe steadily; pause and breathe at each position.',
    safety: ['Keep your eyes on the weight and your arm locked. Learn it with a shoe or a light bell first.'],
  },
  windmill: { safety: ['Keep your eyes on the bell and your top arm locked; start light.'] },
  deadlift: { safety: ['Brace before every rep and keep the bar close.', 'Set the bar down rather than grinding on if your back starts to round.'] },
  'sumo-deadlift': { safety: ['Brace before every rep and push your knees out over your toes.', 'Set the bar down if your back starts to round.'] },
  'trap-bar-deadlift': { safety: ['Brace before every rep and stand up tall without leaning back.'] },
  'rack-pull': { safety: ['Brace before every rep and set the pins so the bar can’t roll.'] },
  'good-morning': { safety: ['Use a light weight and only bend as far as you can keep your back flat.'] },
  'jefferson-curl': {
    breathing: 'Breathe out slowly as you roll down; breathe in as you roll back up.',
    safety: ['This rounds your spine on purpose: start with no weight or a very light one and progress slowly.'],
  },
  'atlas-stone': { safety: [STRONGMAN] },
  'tire-flip': { safety: [STRONGMAN, 'Drive with your legs and keep your fingers clear as the tyre lands.'] },
  'sandbag-lift': { safety: [STRONGMAN] },
  'axle-deadlift': { safety: ['Brace before every rep; set the bar down if your back starts to round.'] },
  'keg-carry': { safety: [STRONGMAN] },
  'yoke-carry': { safety: ['Set the yoke on the pins at the end; drop it forwards or backwards, never to the side under it.'] },
  'overhead-carry': { safety: ['Keep your arm locked and the weight over your shoulder; lower it once your arm starts to bend.'] },
  'sled-push': { breathing: 'Breathe hard and steady; don’t hold your breath between steps.', safety: ['Keep your back flat and drive through your legs.'] },
  'sled-pull': { breathing: 'Breathe hard and steady; don’t hold your breath between steps.', safety: ['Keep your back flat and walk with short, steady steps.'] },
  sledgehammer: { safety: ['Check the space around and behind you; keep a wide stance and a firm grip.'] },
  'log-press': { safety: ['Clean the log in stages and keep it close to your body.'] },
  handstand: {
    breathing: 'Keep breathing steadily while you hold.',
    safety: ['Practise against a wall over a soft surface, and learn to come down safely before you hold longer.'],
  },
  'handstand-push-up': { safety: ['Practise against a wall over a soft surface; lower slowly and protect your head with a pad.'] },
  planche: { safety: [SKILL] },
  'front-lever': { safety: [SKILL] },
  'back-lever': { safety: [SKILL, 'Ease slowly into the stretched shoulder position.'] },
  'skin-the-cat': { safety: [SKILL, 'Ease slowly into the stretched shoulder position.'] },
  'human-flag': { safety: [SKILL] },
  'muscle-up': { safety: [SKILL] },
  'dragon-flag': { safety: ['An advanced exercise: keep your body straight, start with the lowering half only, and grip a stable bench.'] },
  'l-sit': { breathing: 'Keep breathing steadily while you hold.', safety: ['Push your shoulders down away from your ears.'] },
  'support-hold': { breathing: 'Keep breathing steadily while you hold.', safety: ['Push your shoulders down away from your ears and lock your arms.'] },
  'dead-hang': {
    breathing: 'Breathe slowly and steadily while you hang.',
    safety: ['Use a step to get up and down, and let go only when your feet are close to the floor.'],
  },
  'leg-raise': { safety: ['Lower only as far as you can keep your lower back down; bend your knees to make it easier.'] },
  'wall-sit': { breathing: 'Keep breathing steadily; don’t hold your breath.', safety: ['Keep your knees over your ankles and your back flat on the wall.'] },
  'foam-roll': {
    breathing: 'Breathe slowly and let your muscles relax.',
    safety: ['Roll muscles, not bones or joints, and ease off on tender spots rather than pressing harder.'],
  },
  'nordic-curl': { safety: ['Anchor your feet securely, lower as slowly as you can and catch yourself with your hands.'] },
  'reverse-nordic': { safety: ['Start with a small range and build depth gradually; it loads your knees heavily.'] },
  'sissy-squat': { safety: ['Start with a small range and hold onto something; it loads your knees heavily.'] },
  'cuban-press': { safety: ['Use a very light weight; the turn is a small, slow movement.'] },
  'upright-row': { safety: ['Pull to about chest height; use a wider grip if it pinches your shoulders.'] },
  'skull-crusher': { safety: ['Lower slowly and keep the weight away from your face.'] },
  'medicine-ball': { safety: ['Throw at a solid wall or the floor with clear space around you; use a ball that doesn’t bounce for slams.'] },
  'depth-jump': { safety: ['Start from a low box and step off rather than jumping off.', 'Land softly and end the set when the landings get loud.'] },
  'box-jump': { safety: ['Use a box you can land on softly and step down rather than jumping down.'] },
  'jump-rope': { safety: ['Jump low on the balls of your feet on a forgiving surface.'] },
  treadmill: { safety: ['Clip on the safety key and start the belt slowly.', 'Build up time and pace gradually.'] },
  'walking-pad': { safety: ['Start the belt slowly and keep clear space behind it.'] },
  'outdoor-run': { safety: ['Build up distance gradually and wear supportive shoes.'] },
  swimming: {
    breathing: 'Breathe out in the water; breathe in as you turn your head or lift your face.',
    safety: ['Swim where it’s allowed and supervised, and within your depth until you’re confident.'],
  },
  boxing: { safety: ['Wrap your hands and wear gloves for bag work; keep your wrists straight as you hit.'] },
  'team-sports': { safety: ['Warm up first and build up how often you play.'] },
  'racquet-sports': { safety: ['Warm up first and build up how often you play.'] },
};

/** Spotter, safety-pin and safety-stop notes for heavy barbell and Smith machine work. */
function equipmentNote(pattern: MovementPattern, equipment: EquipmentType, family: string | null | undefined): string | null {
  if (equipment === 'smith_machine') return 'Set the safety stops before you start, and rack the bar by turning it onto the hooks.';
  if (equipment !== 'barbell') return null;
  if (pattern === 'horizontal_push' || pattern === 'incline_push' || pattern === 'decline_push' || family === 'skull-crusher' || family === 'jm-press')
    return 'Going heavy: use a spotter, or set the safety arms just below the bar’s lowest point.';
  if (pattern === 'squat' || pattern === 'lunge') return 'Going heavy: squat in a rack with the safety pins set just below your lowest point.';
  return null;
}

/**
 * Breathing and safety guidance for an exercise. Built-ins and custom exercises use the same
 * rules; for a custom exercise it is marked `general` (the UI labels it as general guidance).
 */
export function guidanceFor(e: {
  pattern: MovementPattern;
  category: ExerciseCategory;
  equipment: EquipmentType;
  family?: string | null;
  isBuiltin?: boolean;
}): ExerciseGuidance {
  const fam = e.family ? FAMILY[e.family] : undefined;
  const cat = CATEGORY[e.category];
  const base = cat ?? PATTERN[e.pattern] ?? PATTERN.other;
  const breathing = fam?.breathing ?? base.breathing;
  // A rehab exercise always keeps the "not a treatment" note, even with family guidance.
  const points = e.category === 'rehab' && fam?.safety ? [...fam.safety, ...base.safety] : [...(fam?.safety ?? base.safety)];
  const note = equipmentNote(e.pattern, e.equipment, e.family);
  if (note) points.push(note);
  // Rehab ends with its own stop rule; everything else ends with the shared one.
  if (!points.some((p) => /^Stop if/.test(p))) points.push(STOP_RULE);
  return {
    breathing,
    safety: points,
    general: e.isBuiltin === false,
    source: fam ? 'family' : cat ? 'category' : 'pattern',
  };
}

/** Families with their own written guidance (for coverage reports). */
export const GUIDANCE_FAMILIES: readonly string[] = Object.keys(FAMILY).sort();
