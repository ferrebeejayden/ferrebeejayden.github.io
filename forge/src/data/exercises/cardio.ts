import { family, v, type FamilySpec } from './builder';

const STEADY = { repRange: [1, 1] as [number, number], restSec: 0 };
const INTERVALS = { repRange: [1, 1] as [number, number], restSec: 30 };

const PACE_CUES = [
  'Easy sessions should feel conversational',
  'Increase time or distance gradually from week to week',
  'Drink water during longer sessions',
];

const CARDIO_MISTAKES = [
  'Going hard every session with no easy days',
  'Increasing volume too quickly',
  'Skipping the warm-up and cool-down',
];

const SPORT_STEPS = [
  'Warm up for 5 to 10 minutes with easy movement and a few dynamic stretches.',
  'Play or train at an effort that matches your fitness, taking breaks when you need them.',
  'Cool down with a few minutes of easy movement and log your total active time.',
];

const SPORT_CUES = ['Warm up before high-speed efforts', 'Hydrate during longer sessions', 'Build up playing time gradually'];

const SPORT_MISTAKES = ['Going straight into full-speed play without a warm-up', 'Playing through sharp pain'];

export const CARDIO: FamilySpec[] = [
  family({
    family: 'treadmill',
    primary: ['quads', 'hamstrings', 'glutes', 'calves'],
    secondary: ['hip_flexors', 'abs'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    ...STEADY,
    steps: [
      'Start the belt at an easy walking speed and build up over the first few minutes.',
      'Settle into your target pace, staying near the middle of the belt.',
      'Slow down gradually for the last few minutes before stopping the belt and stepping off.',
    ],
    cues: ['Clip on the safety key', 'Stay close to the front without kicking the motor housing', ...PACE_CUES.slice(0, 2)],
    mistakes: ['Holding on to the handrails the whole time', 'Stepping on or off a moving belt', ...CARDIO_MISTAKES.slice(0, 1)],
    related: ['outdoor-run', 'walking', 'elliptical', 'stair-climber'],
    variants: [
      v('run', 'Treadmill Run', 'cardio_machine', 'Stand on the side rails, clip the safety key to your clothing and set a 1 percent incline if you want it to feel closer to outdoor running.', {
        aliases: ['Treadmill running', 'Treadmill jog'],
        cues: ['Land with your foot under your hips'],
      }),
      v('walk', 'Treadmill Walk', 'cardio_machine', 'Stand on the side rails, clip the safety key to your clothing and start the belt at a slow walk.', {
        secondary: ['hamstrings', 'hip_flexors'],
        primary: ['quads', 'glutes', 'calves'],
        aliases: ['Treadmill walking'],
      }),
      v('incline-walk', 'Incline Treadmill Walk', 'cardio_machine', 'Stand on the side rails, clip the safety key on and raise the incline gradually once you are walking.', {
        primary: ['glutes', 'quads', 'calves'],
        secondary: ['hamstrings', 'lower_back'],
        aliases: ['Incline walk', 'Hill walk'],
        cues: ['Let go of the handrails so your legs do the work'],
      }),
      v('sprint-intervals', 'Treadmill Sprint Intervals', 'cardio_machine', 'Warm up with at least 5 minutes of easy jogging and plan your work and rest speeds before you start.', {
        level: 'intermediate',
        ...INTERVALS,
        aliases: ['Treadmill HIIT', 'Treadmill intervals'],
        steps: [
          'Raise the speed to your sprint pace for the planned work interval.',
          'Lower to a walk or easy jog for the recovery interval, or straddle the belt safely on the side rails.',
          'Repeat for the planned rounds, then cool down with easy walking.',
        ],
      }),
    ],
  }),

  family({
    family: 'walking-pad',
    primary: ['quads', 'glutes', 'calves'],
    secondary: ['hamstrings', 'hip_flexors'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    ...STEADY,
    steps: [
      'Start the belt at its slowest speed and step on carefully.',
      'Walk at a comfortable pace with a natural arm swing, increasing speed gradually.',
      'Slow the belt down and stop it before stepping off.',
    ],
    cues: ['Wear supportive shoes', 'Take short breaks to change posture during long sessions', 'Keep your stride natural'],
    mistakes: ['Looking down at a screen with a rounded neck for long periods', 'Walking barefoot on the belt'],
    related: ['treadmill', 'walking'],
    variants: [
      v('', 'Walking Pad Walk', 'cardio_machine', 'Place the walking pad on a flat, stable floor with clear space around and behind it.', {
        aliases: ['Under-desk treadmill', 'Walking pad'],
      }),
    ],
  }),

  family({
    family: 'outdoor-run',
    primary: ['quads', 'hamstrings', 'glutes', 'calves'],
    secondary: ['hip_flexors', 'abs'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    ...STEADY,
    aliases: ['Running'],
    steps: [
      'Warm up with 5 to 10 minutes of brisk walking or easy jogging.',
      'Run at your planned effort with relaxed shoulders and a quick, light stride.',
      'Finish with a few minutes of easy walking to cool down.',
    ],
    cues: ['Land with your foot under your hips', 'Keep your arms relaxed and swinging forward and back', ...PACE_CUES.slice(0, 2)],
    mistakes: ['Overstriding and landing far in front of the body', ...CARDIO_MISTAKES.slice(0, 2)],
    related: ['treadmill', 'walking', 'stationary-bike'],
    variants: [
      v('', 'Outdoor Run', 'bodyweight', 'Choose a safe route, wear running shoes and dress for the weather.', {
        aliases: ['Run', 'Jog', 'Road run'],
      }),
      v('trail', 'Trail Run', 'bodyweight', 'Choose a trail that suits your experience, tell someone your route and wear shoes with good grip.', {
        level: 'intermediate',
        secondary: ['hip_flexors', 'abs', 'abductors'],
        aliases: ['Trail running'],
        cues: ['Shorten your stride on technical ground and downhills'],
      }),
      v('hill-sprints', 'Hill Sprints', 'bodyweight', 'Find a moderate hill with good footing and warm up with at least 10 minutes of easy running.', {
        level: 'intermediate',
        metric: 'duration',
        ...INTERVALS,
        aliases: ['Hill repeats'],
        steps: [
          'Sprint up the hill at a hard but controlled effort for the planned time or distance.',
          'Walk back down to recover fully.',
          'Repeat for the planned rounds, then cool down with easy jogging.',
        ],
      }),
      v('sprint-intervals', 'Sprint Intervals', 'bodyweight', 'Warm up on a track or flat path with easy jogging, drills and a few gradual accelerations.', {
        level: 'intermediate',
        ...INTERVALS,
        aliases: ['Track sprints', 'Running intervals'],
        steps: [
          'Sprint at a hard effort for the planned distance.',
          'Walk or jog slowly to recover before the next effort.',
          'Repeat for the planned rounds, then cool down with easy jogging.',
        ],
      }),
    ],
  }),

  family({
    family: 'walking',
    primary: ['quads', 'glutes', 'calves'],
    secondary: ['hamstrings', 'hip_flexors'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    ...STEADY,
    steps: [
      'Start at an easy pace for the first few minutes.',
      'Walk at your planned pace with a natural arm swing and tall posture.',
      'Ease off for the last few minutes before you finish.',
    ],
    cues: ['Stand tall and look ahead', 'Swing your arms naturally', 'Wear comfortable, supportive shoes'],
    mistakes: ['Staring down at a phone while walking', 'Wearing worn-out shoes for long distances'],
    related: ['treadmill', 'walking-pad', 'outdoor-run'],
    variants: [
      v('', 'Outdoor Walk', 'bodyweight', 'Choose a safe route and dress for the weather.', {
        aliases: ['Walk', 'Walking', 'Brisk walk'],
      }),
      v('hiking', 'Hiking', 'bodyweight', 'Choose a trail that suits your experience, check the weather, bring water and tell someone your route.', {
        secondary: ['hamstrings', 'abs', 'hip_flexors'],
        aliases: ['Hike', 'Trail walking'],
        cues: ['Take shorter steps on steep sections'],
      }),
      v('rucking', 'Rucking', 'other', 'Load a well-fitted backpack with a weight you can carry comfortably and tighten the straps so it sits high on your back.', {
        level: 'intermediate',
        metric: 'weight_distance',
        primary: ['quads', 'glutes', 'traps'],
        secondary: ['calves', 'upper_back', 'abs'],
        aliases: ['Ruck march', 'Weighted walk'],
        cues: ['Start light and add weight slowly'],
      }),
    ],
  }),

  family({
    family: 'cycling',
    primary: ['quads', 'glutes'],
    secondary: ['hamstrings', 'calves'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    ...STEADY,
    steps: [
      'Ride easily for the first 5 to 10 minutes to warm up.',
      'Ride at your planned effort, keeping a smooth, steady pedal stroke.',
      'Spin easily for the last few minutes to cool down.',
    ],
    cues: ['Wear a helmet', 'Keep a slight bend in your knee at the bottom of the pedal stroke', 'Use lower gears on climbs'],
    mistakes: ['Riding with the saddle far too low or high', 'Pushing big gears at very low cadence for long periods'],
    related: ['stationary-bike', 'outdoor-run'],
    variants: [
      v('', 'Outdoor Cycling', 'other', 'Check your tyres and brakes, adjust your saddle height and plan a safe route.', {
        aliases: ['Cycling', 'Bike ride', 'Road cycling'],
      }),
      v('mountain-bike', 'Mountain Biking', 'other', 'Check your bike, wear a helmet and gloves, and choose trails that suit your skill level.', {
        level: 'intermediate',
        secondary: ['hamstrings', 'calves', 'abs', 'forearms'],
        aliases: ['MTB'],
      }),
    ],
  }),

  family({
    family: 'stationary-bike',
    primary: ['quads', 'glutes'],
    secondary: ['hamstrings', 'calves'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    ...STEADY,
    steps: [
      'Pedal easily for the first 5 minutes with low resistance.',
      'Raise the resistance or cadence to your planned effort and hold it steadily.',
      'Lower the resistance for the last few minutes to cool down.',
    ],
    cues: ['Set the saddle so your knee is slightly bent at the bottom', 'Keep your upper body relaxed', 'Pedal in smooth circles'],
    mistakes: ['Setting the seat too low so the knees stay deeply bent', 'Bouncing in the saddle at high cadence'],
    related: ['cycling', 'elliptical', 'rowing-machine'],
    variants: [
      v('', 'Stationary Bike', 'cardio_machine', 'Adjust the seat to about hip height when standing beside the bike, then sit and set a low resistance.', {
        aliases: ['Exercise bike', 'Upright bike', 'Indoor bike'],
      }),
      v('recumbent', 'Recumbent Bike', 'cardio_machine', 'Adjust the seat so your knees stay slightly bent when the pedals are furthest away, then set a low resistance.', {
        aliases: ['Recumbent cycle'],
      }),
      v('spin-class', 'Indoor Cycling Class', 'cardio_machine', 'Set up the indoor cycling bike with your instructor, adjusting the saddle and handlebar heights before class starts.', {
        level: 'intermediate',
        metric: 'duration',
        aliases: ['Spin class', 'Spinning'],
      }),
      v('air-bike', 'Air Bike', 'cardio_machine', 'Adjust the seat so your knee is slightly bent at the bottom of the pedal stroke and hold the moving handles.', {
        level: 'intermediate',
        secondary: ['hamstrings', 'chest', 'upper_back', 'triceps'],
        aliases: ['Fan bike', 'Assault bike'],
        cues: ['Push and pull with your arms as you pedal'],
      }),
    ],
  }),

  family({
    family: 'stair-climber',
    primary: ['quads', 'glutes'],
    secondary: ['calves', 'hamstrings'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    metric: 'duration',
    ...STEADY,
    steps: [
      'Start at a slow step rate to find your rhythm.',
      'Climb at your planned pace, placing your whole foot on each step.',
      'Slow the pace for the last few minutes before you stop.',
    ],
    cues: ['Stand tall instead of leaning on the rails', 'Push through your whole foot', 'Take full steps'],
    mistakes: ['Hanging on the handrails with locked arms', 'Taking tiny steps on the toes only'],
    related: ['treadmill', 'elliptical', 'step-up'],
    variants: [
      v('', 'Stair Climber', 'cardio_machine', 'Step onto the machine while holding the rails, then start it at a slow speed.', {
        aliases: ['StairMaster', 'Stepmill', 'Stair machine'],
      }),
      v('stairs', 'Stair Running', 'bodyweight', 'Find a safe flight of stairs with a handrail and warm up with easy walking.', {
        level: 'intermediate',
        ...INTERVALS,
        aliases: ['Stair sprints', 'Stadium stairs'],
        steps: [
          'Climb the stairs at a brisk pace or run, using a handrail if needed.',
          'Walk back down slowly to recover.',
          'Repeat for the planned rounds or time.',
        ],
      }),
    ],
  }),

  family({
    family: 'elliptical',
    primary: ['quads', 'glutes'],
    secondary: ['hamstrings', 'calves', 'chest', 'upper_back'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    ...STEADY,
    steps: [
      'Start pedaling at a low resistance for the first few minutes.',
      'Increase resistance or pace to your planned effort, pushing and pulling the handles as you go.',
      'Lower the resistance to cool down before stepping off.',
    ],
    cues: ['Keep your whole foot on the pedals', 'Stand tall', 'Use your arms as well as your legs'],
    mistakes: ['Leaning heavily on the handles', 'Coasting at very low resistance with fast, bouncy strides'],
    related: ['stationary-bike', 'treadmill', 'stair-climber'],
    variants: [
      v('', 'Elliptical', 'cardio_machine', 'Step onto the pedals while holding the stationary handles, then start the machine.', {
        aliases: ['Cross trainer', 'Elliptical trainer'],
      }),
    ],
  }),

  family({
    family: 'rowing-machine',
    primary: ['lats', 'upper_back', 'quads', 'glutes'],
    secondary: ['hamstrings', 'biceps', 'lower_back'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    ...STEADY,
    aliases: ['Rower', 'Erg', 'Indoor rowing'],
    steps: [
      'Start at the catch with your shins vertical, arms straight and torso leaning slightly forward.',
      'Drive with your legs, then swing your torso back slightly and pull the handle to your lower ribs.',
      'Return in reverse order: arms away, body forward, then bend your knees to slide back to the catch.',
    ],
    cues: ['Legs, body, arms on the drive; arms, body, legs on the return', 'Keep the handle level', 'Relax your grip'],
    mistakes: ['Pulling with the arms before the legs finish', 'Rounding the back at the catch', 'Rushing the slide forward'],
    related: ['ski-erg', 'stationary-bike', 'seated-cable-row'],
    variants: [
      v('', 'Rowing Machine', 'cardio_machine', 'Strap your feet in so the strap crosses the widest part of your foot and set the damper to a moderate setting.', {
        aliases: ['Rowing'],
      }),
      v('intervals', 'Rowing Intervals', 'cardio_machine', 'Strap your feet in, set a moderate damper and warm up with 5 minutes of easy rowing.', {
        level: 'intermediate',
        ...INTERVALS,
        aliases: ['Row sprints'],
      }),
    ],
  }),

  family({
    family: 'ski-erg',
    primary: ['lats', 'triceps', 'abs'],
    secondary: ['upper_back', 'glutes', 'hamstrings'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    ...STEADY,
    steps: [
      'Reach the handles up with your arms nearly straight.',
      'Pull down by hinging at the hips and driving the handles past your thighs.',
      'Stand back up and let the handles return overhead in a steady rhythm.',
    ],
    cues: ['Hinge, do not squat', 'Keep your arms close to straight', 'Find a smooth rhythm'],
    mistakes: ['Pulling only with the arms', 'Bending deep at the knees'],
    related: ['rowing-machine', 'stationary-bike', 'elliptical'],
    variants: [
      v('', 'Ski Erg', 'cardio_machine', 'Stand facing the ski erg with your feet hip-width apart and set the damper to a moderate setting.', {
        aliases: ['SkiErg', 'Ski machine'],
      }),
    ],
  }),

  family({
    family: 'swimming',
    primary: ['lats', 'front_delts', 'upper_back'],
    secondary: ['triceps', 'abs', 'glutes'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'intermediate',
    ...STEADY,
    steps: [
      'Swim a few easy lengths or minutes to warm up.',
      'Swim at your planned effort, resting at the wall between sets if needed.',
      'Finish with a few easy lengths to cool down.',
    ],
    cues: ['Exhale steadily into the water', 'Keep your body long and high in the water', 'Swim where there is a lifeguard when possible'],
    mistakes: ['Holding the breath and tiring quickly', 'Lifting the head high so the legs sink'],
    related: ['rowing-machine', 'elliptical'],
    variants: [
      v('freestyle', 'Freestyle Swimming', 'other', 'Wear goggles, choose a lane that matches your speed and push off the wall.', {
        aliases: ['Front crawl', 'Swimming', 'Lap swimming'],
      }),
      v('breaststroke', 'Breaststroke Swimming', 'other', 'Wear goggles, choose a lane that matches your speed and push off the wall.', {
        level: 'beginner',
        primary: ['chest', 'lats', 'quads'],
        secondary: ['adductors', 'glutes', 'triceps'],
        aliases: ['Breaststroke'],
      }),
      v('backstroke', 'Backstroke Swimming', 'other', 'Choose a lane that matches your speed, learn the backstroke flags and push off the wall on your back.', {
        primary: ['lats', 'upper_back', 'rear_delts'],
        secondary: ['triceps', 'glutes', 'abs'],
        aliases: ['Backstroke'],
      }),
      v('open-water', 'Open Water Swimming', 'other', 'Swim only in supervised or well-known water with a buddy, a bright cap and a tow float.', {
        level: 'advanced',
        aliases: ['Open water swim'],
      }),
      v('water-jogging', 'Water Jogging', 'other', 'Enter the deep end of a pool, with a flotation belt if you have one.', {
        level: 'beginner',
        metric: 'duration',
        primary: ['quads', 'glutes', 'hamstrings'],
        secondary: ['hip_flexors', 'abs'],
        aliases: ['Aqua jogging', 'Pool running'],
      }),
    ],
  }),

  family({
    family: 'jump-rope',
    primary: ['calves'],
    secondary: ['quads', 'forearms', 'front_delts'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    metric: 'duration',
    ...INTERVALS,
    aliases: ['Skipping'],
    steps: [
      'Hold the handles at hip height with your elbows close to your sides.',
      'Turn the rope with your wrists and jump just high enough for it to pass under your feet.',
      'Keep a steady rhythm for the planned time, resting when you trip or tire.',
    ],
    cues: ['Stay on the balls of your feet', 'Keep jumps small', 'Turn the rope from your wrists'],
    mistakes: ['Jumping too high', 'Swinging the rope with the whole arm', 'Landing flat-footed and heavy'],
    related: ['hiit', 'pogo-hop'],
    variants: [
      v('', 'Jump Rope', 'other', 'Stand on the middle of the rope and adjust it so the handles reach about your armpits.', {
        aliases: ['Skipping rope', 'Single-unders'],
      }),
      v('double-unders', 'Double-Unders', 'other', 'Use a light, fast rope adjusted so the handles reach about your armpits.', {
        level: 'advanced',
        metric: 'reps_only',
        repRange: [20, 50],
        aliases: ['Double unders', 'DUs'],
        cues: ['Jump slightly higher and spin the rope faster for two passes per jump'],
      }),
    ],
  }),

  family({
    family: 'hiit',
    primary: ['quads', 'glutes', 'abs'],
    secondary: ['chest', 'front_delts', 'hamstrings', 'calves'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'intermediate',
    metric: 'duration',
    ...INTERVALS,
    aliases: ['Conditioning'],
    steps: [
      'Warm up for at least 5 minutes with easy movement.',
      'Work hard for the planned interval, keeping good form.',
      'Rest or move easily for the recovery interval, repeating for the planned rounds, then cool down.',
    ],
    cues: ['Keep technique sharp even when tired', 'Use a timer', 'Scale the moves to your level'],
    mistakes: ['Letting form fall apart to go faster', 'Doing hard intervals every day'],
    related: ['jump-rope', 'treadmill', 'mountain-climber', 'boxing'],
    variants: [
      v('circuit', 'HIIT Circuit', 'bodyweight', 'Choose four to six exercises, set up any equipment and set an interval timer.', {
        aliases: ['HIIT', 'High-intensity interval training', 'Circuit training'],
      }),
      v('tabata', 'Tabata Intervals', 'bodyweight', 'Choose one exercise and set a timer for eight rounds of 20 seconds of work and 10 seconds of rest.', {
        level: 'advanced',
        aliases: ['Tabata'],
      }),
      v('battle-ropes', 'Battle Ropes', 'other', 'Anchor a heavy rope at its midpoint, hold one end in each hand and step back until there is a little slack.', {
        primary: ['front_delts', 'forearms'],
        secondary: ['abs', 'biceps', 'triceps', 'quads'],
        aliases: ['Battle rope waves', 'Rope waves'],
        steps: [
          'Stand in a quarter squat with your chest up and core braced.',
          'Make waves by moving your arms quickly up and down, alternating or together.',
          'Keep going for the planned interval, then rest.',
        ],
      }),
      v('jumping-jacks', 'Jumping Jacks', 'bodyweight', 'Stand tall with your feet together and arms at your sides.', {
        level: 'beginner',
        primary: ['calves', 'quads'],
        secondary: ['side_delts', 'adductors', 'abductors'],
        aliases: ['Star jumps'],
        steps: [
          'Jump your feet out wide as you raise your arms overhead.',
          'Jump back to feet together with arms at your sides.',
          'Keep a steady rhythm for the planned time.',
        ],
      }),
      v('high-knees', 'High Knees', 'bodyweight', 'Stand tall with your feet hip-width apart.', {
        aliases: ['High knee run', 'Running in place with high knees'],
        level: 'beginner',
        primary: ['hip_flexors', 'quads'],
        secondary: ['calves', 'abs'],
        steps: [
          'Run in place, driving each knee up to about hip height.',
          'Pump your arms and stay on the balls of your feet.',
          'Keep going for the planned time.',
        ],
      }),
      v('burpee', 'Burpee', 'bodyweight', 'Stand tall with your feet hip-width apart.', {
        metric: 'reps_only',
        repRange: [8, 15],
        primary: ['chest', 'quads'],
        secondary: ['triceps', 'front_delts', 'glutes', 'abs'],
        aliases: ['Burpees'],
        steps: [
          'Squat down and place your hands on the floor.',
          'Jump or step your feet back into a plank and lower your chest to the floor if doing full burpees.',
          'Bring your feet back under you and jump up with your arms overhead.',
        ],
      }),
      v('shuttle-run', 'Shuttle Run', 'bodyweight', 'Mark two lines about 10 to 20 meters apart on a non-slip surface.', {
        primary: ['quads', 'glutes', 'hamstrings'],
        secondary: ['calves', 'adductors'],
        aliases: ['Shuttle sprints', 'Suicides'],
        steps: [
          'Sprint to the far line and touch it with your hand or foot.',
          'Plant, turn and sprint back to the start line.',
          'Repeat for the planned time or rounds.',
        ],
      }),
    ],
  }),

  family({
    family: 'mountain-climber',
    primary: ['abs', 'hip_flexors'],
    secondary: ['front_delts', 'quads', 'chest'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    metric: 'duration',
    ...INTERVALS,
    steps: [
      'Brace so your body forms a straight line from head to heels.',
      'Drive one knee toward your chest, then switch legs quickly.',
      'Keep alternating for the planned time without letting your hips bounce.',
    ],
    cues: ['Keep your shoulders over your hands', 'Keep your hips level', 'Breathe steadily'],
    mistakes: ['Piking the hips high', 'Letting the shoulders drift behind the hands'],
    related: ['plank', 'hiit', 'crawl'],
    variants: [
      v('', 'Mountain Climber', 'bodyweight', 'Set up in a high plank with your hands under your shoulders.', {
        aliases: ['Mountain climbers'],
      }),
      v('cross-body', 'Cross-Body Mountain Climber', 'bodyweight', 'Set up in a high plank with your hands under your shoulders.', {
        aliases: ['Cross mountain climber', 'Twisting mountain climber'],
        secondary: ['obliques', 'front_delts', 'quads'],
        steps: [
          'Brace so your body forms a straight line from head to heels.',
          'Drive one knee toward the opposite elbow, then switch legs.',
          'Keep alternating for the planned time.',
        ],
      }),
    ],
  }),

  family({
    family: 'boxing',
    primary: ['front_delts', 'obliques'],
    secondary: ['triceps', 'chest', 'calves', 'abs'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    metric: 'duration',
    ...INTERVALS,
    steps: [
      'Warm up with a few minutes of light movement and shoulder circles.',
      'Work in rounds, throwing punches from a stable stance and turning your hips into each one.',
      'Rest between rounds and finish with easy movement to cool down.',
    ],
    cues: ['Keep your hands up to protect your face', 'Breathe out with each punch', 'Turn your hips and back foot into power punches'],
    mistakes: ['Locking the elbows hard on punches', 'Holding the breath', 'Dropping the guard as you tire'],
    related: ['hiit', 'team-sports'],
    variants: [
      v('heavy-bag', 'Heavy Bag Boxing', 'other', 'Wrap your hands, put on bag gloves and stand an arm\'s length from the bag in your fighting stance.', {
        aliases: ['Bag work', 'Punching bag'],
      }),
      v('shadowboxing', 'Shadowboxing', 'bodyweight', 'Stand in your fighting stance in a clear space with your hands up.', {
        aliases: ['Shadow boxing'],
      }),
      v('martial-arts', 'Martial Arts Class', 'other', 'Wear the gear your class requires and warm up with your instructor.', {
        level: 'intermediate',
        primary: ['quads', 'glutes', 'obliques'],
        secondary: ['front_delts', 'hamstrings', 'abs', 'calves'],
        aliases: ['Martial arts', 'Kickboxing', 'Karate', 'Jiu-jitsu'],
        steps: SPORT_STEPS,
      }),
    ],
  }),

  family({
    family: 'team-sports',
    primary: ['quads', 'glutes', 'calves'],
    secondary: ['hamstrings', 'abs', 'adductors'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    metric: 'duration',
    ...STEADY,
    steps: SPORT_STEPS,
    cues: SPORT_CUES,
    mistakes: SPORT_MISTAKES,
    related: ['racquet-sports', 'outdoor-run', 'hiit'],
    variants: [
      v('basketball', 'Basketball', 'other', 'Wear court shoes with good ankle support and bring water.', {
        aliases: ['Hoops', 'Pickup basketball'],
      }),
      v('soccer', 'Soccer', 'other', 'Wear boots or shoes suited to the surface and shin guards if you have them.', {
        secondary: ['hamstrings', 'hip_flexors', 'adductors'],
        aliases: ['Football (soccer)', 'Futsal'],
      }),
      v('volleyball', 'Volleyball', 'other', 'Wear court shoes and knee pads if you have them.', {
        secondary: ['front_delts', 'abs', 'hamstrings'],
        aliases: ['Beach volleyball'],
      }),
      v('ice-hockey', 'Ice Hockey', 'other', 'Put on full protective gear and skates, and warm up on the ice.', {
        level: 'intermediate',
        primary: ['quads', 'glutes', 'adductors'],
        secondary: ['abductors', 'obliques', 'hamstrings'],
        aliases: ['Hockey'],
      }),
      v('rugby', 'Rugby', 'other', 'Wear boots suited to the surface and a mouthguard.', {
        aliases: ['Rugby union', 'Rugby league', 'Rugby match'],
        level: 'intermediate',
        secondary: ['hamstrings', 'upper_back', 'traps', 'abs'],
      }),
      v('american-football', 'American Football', 'other', 'Wear the protective gear and footwear your league requires.', {
        level: 'intermediate',
        secondary: ['hamstrings', 'upper_back', 'chest', 'abs'],
        aliases: ['Gridiron', 'Flag football'],
      }),
      v('baseball', 'Baseball', 'other', 'Wear cleats or suitable shoes and warm up your throwing arm gradually.', {
        primary: ['obliques', 'glutes', 'quads'],
        secondary: ['front_delts', 'forearms', 'hamstrings'],
        aliases: ['Softball'],
      }),
    ],
  }),

  family({
    family: 'racquet-sports',
    primary: ['quads', 'glutes', 'calves'],
    secondary: ['front_delts', 'obliques', 'forearms'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    metric: 'duration',
    ...STEADY,
    steps: SPORT_STEPS,
    cues: SPORT_CUES,
    mistakes: SPORT_MISTAKES,
    related: ['team-sports', 'hiit'],
    variants: [
      v('tennis', 'Tennis', 'other', 'Wear court shoes and bring your racquet, balls and water.', {
        aliases: ['Tennis match', 'Tennis practice'],
      }),
      v('pickleball', 'Pickleball', 'other', 'Wear court shoes and bring your paddle, balls and water.', {
        aliases: ['Pickleball game'],
      }),
      v('badminton', 'Badminton', 'other', 'Wear indoor court shoes and bring your racquet and shuttles.', {
        aliases: ['Badminton game'],
      }),
      v('squash', 'Squash', 'other', 'Wear non-marking court shoes and protective eyewear.', {
        level: 'intermediate',
        aliases: ['Racquetball'],
      }),
      v('table-tennis', 'Table Tennis', 'other', 'Bring your bat and balls and check the table height and space around it.', {
        primary: ['quads', 'forearms'],
        secondary: ['calves', 'front_delts', 'obliques'],
        aliases: ['Ping pong'],
      }),
      v('padel', 'Padel', 'other', 'Wear court shoes and bring your padel racquet and balls.', {
        aliases: ['Padel tennis', 'Padel match'],
      }),
    ],
  }),

  family({
    family: 'outdoor-sports',
    primary: ['quads', 'glutes'],
    secondary: ['abs', 'calves', 'hamstrings'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'intermediate',
    metric: 'duration',
    ...STEADY,
    steps: SPORT_STEPS,
    cues: ['Check conditions and equipment before you start', ...SPORT_CUES.slice(1)],
    mistakes: ['Going out alone in risky conditions without telling anyone', ...SPORT_MISTAKES],
    related: ['walking', 'cycling', 'team-sports'],
    variants: [
      v('rock-climbing', 'Rock Climbing', 'other', 'Check your harness, rope and belay setup with your partner, or climb at a supervised gym.', {
        primary: ['lats', 'forearms', 'biceps'],
        secondary: ['upper_back', 'abs', 'quads'],
        aliases: ['Climbing', 'Top-rope climbing'],
      }),
      v('bouldering', 'Bouldering', 'other', 'Wear climbing shoes, check the landing mats and plan how you will climb down.', {
        aliases: ['Indoor bouldering', 'Climbing gym session'],
        primary: ['lats', 'forearms', 'biceps'],
        secondary: ['upper_back', 'abs', 'quads'],
      }),
      v('downhill-skiing', 'Downhill Skiing', 'other', 'Check your bindings and boots, wear a helmet and choose runs that suit your ability.', {
        primary: ['quads', 'glutes'],
        secondary: ['adductors', 'abs', 'hamstrings'],
        aliases: ['Skiing', 'Alpine skiing'],
      }),
      v('cross-country-skiing', 'Cross-Country Skiing', 'other', 'Check your skis, boots and poles and choose a groomed trail that suits your fitness.', {
        metric: 'distance_duration',
        primary: ['quads', 'glutes', 'lats'],
        secondary: ['triceps', 'hamstrings', 'abs'],
        aliases: ['Nordic skiing', 'XC skiing'],
      }),
      v('snowboarding', 'Snowboarding', 'other', 'Check your bindings and boots, wear a helmet and wrist guards, and choose runs that suit your ability.', {
        aliases: ['Snowboard'],
        secondary: ['calves', 'abs', 'hamstrings'],
      }),
      v('ice-skating', 'Ice Skating', 'other', 'Lace your skates snugly for ankle support and start near the boards.', {
        aliases: ['Skating', 'Ice skate'],
        level: 'beginner',
        primary: ['quads', 'glutes', 'abductors'],
        secondary: ['adductors', 'calves', 'abs'],
      }),
      v('inline-skating', 'Inline Skating', 'other', 'Wear a helmet, wrist guards and knee pads and choose a smooth, quiet route.', {
        metric: 'distance_duration',
        primary: ['quads', 'glutes', 'abductors'],
        secondary: ['adductors', 'calves', 'abs'],
        aliases: ['Rollerblading', 'Roller skating'],
      }),
      v('surfing', 'Surfing', 'other', 'Check the conditions, surf with others and choose a break that matches your ability.', {
        aliases: ['Surf', 'Surf session'],
        primary: ['lats', 'upper_back', 'front_delts'],
        secondary: ['quads', 'glutes', 'abs', 'lower_back'],
      }),
      v('paddleboarding', 'Stand-Up Paddleboarding', 'other', 'Wear a leash and buoyancy aid and start on calm water.', {
        level: 'beginner',
        metric: 'distance_duration',
        primary: ['lats', 'obliques', 'upper_back'],
        secondary: ['abs', 'quads', 'front_delts'],
        aliases: ['SUP', 'Paddle boarding'],
      }),
      v('kayaking', 'Kayaking', 'other', 'Wear a buoyancy aid, check the conditions and tell someone your route.', {
        level: 'beginner',
        metric: 'distance_duration',
        primary: ['lats', 'obliques', 'upper_back'],
        secondary: ['abs', 'biceps', 'front_delts'],
        aliases: ['Canoeing', 'Paddling'],
      }),
      v('golf', 'Golf', 'other', 'Warm up with some easy swings and stretches before your first tee shot.', {
        level: 'beginner',
        primary: ['obliques', 'glutes'],
        secondary: ['quads', 'forearms', 'calves'],
        aliases: ['Golf (walking)'],
      }),
    ],
  }),

  family({
    family: 'dance',
    primary: ['quads', 'glutes', 'calves'],
    secondary: ['abs', 'hip_flexors', 'hamstrings'],
    pattern: 'cardio',
    mechanic: 'compound',
    category: 'cardio',
    level: 'beginner',
    metric: 'duration',
    ...STEADY,
    steps: SPORT_STEPS,
    cues: ['Wear shoes suited to the floor', ...SPORT_CUES.slice(1)],
    mistakes: SPORT_MISTAKES,
    related: ['hiit', 'walking'],
    variants: [
      v('', 'Dance', 'bodyweight', 'Clear some space or join a class and wear comfortable shoes.', {
        aliases: ['Dancing', 'Dance class', 'Dance fitness'],
      }),
      v('step-aerobics', 'Step Aerobics', 'other', 'Set the step to a low height and place it on a non-slip floor.', {
        aliases: ['Step class'],
      }),
      v('water-aerobics', 'Water Aerobics', 'other', 'Join a class in waist- to chest-deep water.', {
        primary: ['quads', 'glutes'],
        secondary: ['abs', 'front_delts', 'hamstrings'],
        aliases: ['Aqua aerobics', 'Aquafit'],
      }),
    ],
  }),
];
