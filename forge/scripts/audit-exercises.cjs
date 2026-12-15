#!/usr/bin/env node
/**
 * Audits the bundled exercise library and prints a report.
 *
 *   node scripts/audit-exercises.cjs            # report; exit code 1 when a hard rule fails
 *   node scripts/audit-exercises.cjs --json     # machine-readable summary
 *   node scripts/audit-exercises.cjs --similar  # also list near-duplicate pairs for manual review
 *
 * Loads the TypeScript data modules directly with Node's type stripping (Node >= 22.18) and a
 * small resolve hook for the `@/` alias and extensionless imports, so it needs no build step.
 *
 * Hard rules (fail the run): v1 ids kept, naming convention, muscles that contradict the
 * movement, equipment that contradicts the name, metric/load-type mismatches, hidden-alias
 * integrity, and the must-have movement checklist. Duplicate and near-duplicate candidates
 * are reported for review (a pair is fine once one side is a hidden alias or it is listed in
 * KNOWN_DISTINCT below with the reason).
 */
const fs = require('node:fs');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL, fileURLToPath } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const ARGS = new Set(process.argv.slice(2));

registerHooks({
  resolve(spec, ctx, next) {
    let target = null;
    if (spec.startsWith('@/')) target = path.join(ROOT, 'src', spec.slice(2));
    else if ((spec.startsWith('./') || spec.startsWith('../')) && ctx.parentURL?.startsWith('file:')) target = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec);
    if (target) {
      for (const candidate of [target, `${target}.ts`, `${target}.tsx`, path.join(target, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, format: 'module-typescript', shortCircuit: true };
      }
    }
    return next(spec, ctx);
  },
});

// ───────────── Rules ─────────────

/** Label allowed inside "(…)" for each equipment type. */
const LABELS = {
  barbell: ['Barbell'],
  dumbbell: ['Dumbbell'],
  ez_bar: ['EZ Bar'],
  trap_bar: ['Trap Bar'],
  cable: ['Cable'],
  smith_machine: ['Smith Machine'],
  machine_plate: ['Plate-Loaded'],
  machine_selectorized: ['Machine'],
  hammer_strength: ['Hammer Strength'],
  mts: ['MTS'],
  kettlebell: ['Kettlebell', 'Double Kettlebell'],
  band: ['Band', 'Band-Assisted', 'Band-Resisted', 'Strap'],
  bodyweight: ['Bodyweight', 'Weighted'],
  assisted_machine: ['Assisted'],
  landmine: ['Landmine'],
  sled: ['Sled'],
  medicine_ball: ['Medicine Ball'],
  suspension: ['Suspension', 'Rings'],
  cardio_machine: ['Machine'],
  other: ['Plate', 'Stability Ball', 'Weighted', 'Handles', 'Harness', 'Tib Bar', 'Dowel', 'Dip Belt', 'Ab Wheel', 'Sandbag'],
};

/** Words that name equipment; outside the parentheses they contradict the convention. */
const EQUIPMENT_WORDS = /\b(Barbell|Dumbbell|Kettlebell|Cable|Smith|Selectorized|Plate-Loaded|Hammer Strength|MTS|EZ-Bar|EZ Bar|Trap Bar|Machine|Band(ed)?|Suspension)\b/;
/** Names where the implement is part of the movement's own name. */
const INTRINSIC =
  /^(Kettlebell Swing|Single-Arm Kettlebell Swing|American Kettlebell Swing|Dumbbell Swing|Landmine (Press|Squat|Rotation)|Single-Arm Landmine Press|Half-Kneeling Landmine Press|Medicine Ball .+|(Underhand |Diagonal )?Band Pull-Apart|Lateral Band Walk|Circus Dumbbell Press|Standing IT Band Stretch|Rowing Machine.*|Band Pull-Apart)$/;

/** Name keyword → equipment it implies (checked against the equipment field). */
const NAME_IMPLIES = [
  [/\(Barbell\)|\bBarbell\b/, ['barbell']],
  [/\(Dumbbell\)|\bDumbbell\b/, ['dumbbell']],
  [/\bKettlebell\b/, ['kettlebell']],
  [/\(Cable\)|\bCable\b/, ['cable']],
  [/\bSmith Machine\b/, ['smith_machine']],
  [/\(Plate-Loaded\)/, ['machine_plate']],
  [/\(Machine\)/, ['machine_selectorized', 'cardio_machine']],
  [/\bHammer Strength\b/, ['hammer_strength']],
  [/\(MTS\)/, ['mts']],
  [/\bEZ Bar\b/, ['ez_bar']],
  [/\bTrap Bar\b/, ['trap_bar']],
  [/\((Band|Band-Assisted|Band-Resisted)\)/, ['band']],
  [/\(Assisted\)/, ['assisted_machine']],
  [/\(Rings\)|\(Suspension\)/, ['suspension']],
  [/\(Landmine\)/, ['landmine']],
  [/\(Medicine Ball\)/, ['medicine_ball']],
  [/\bSled\b/, ['sled']],
];

/** Movement pattern → at least one of these muscles must be primary. */
const PATTERN_PRIMARY = {
  horizontal_push: ['chest', 'triceps', 'front_delts'],
  incline_push: ['chest'],
  decline_push: ['chest', 'triceps'],
  vertical_push: ['front_delts', 'triceps'],
  chest_fly: ['chest'],
  horizontal_pull: ['lats', 'upper_back', 'rear_delts'],
  vertical_pull: ['lats'],
  pullover: ['lats'],
  rear_delt_fly: ['rear_delts'],
  lateral_raise: ['side_delts'],
  front_raise: ['front_delts'],
  shrug: ['traps'],
  elbow_flexion: ['biceps', 'forearms'],
  elbow_extension: ['triceps'],
  wrist: ['forearms'],
  squat: ['quads'],
  lunge: ['quads', 'glutes', 'adductors'],
  hinge: ['hamstrings', 'glutes', 'lower_back'],
  hip_extension: ['glutes', 'hamstrings', 'lower_back'],
  knee_extension: ['quads'],
  knee_flexion: ['hamstrings'],
  hip_abduction: ['abductors'],
  hip_adduction: ['adductors'],
  calf_raise: ['calves'],
  core_flexion: ['abs', 'obliques', 'hip_flexors'],
  core_anti_extension: ['abs', 'front_delts', 'triceps'],
  core_rotation: ['obliques'],
  core_anti_rotation: ['obliques', 'abs', 'lower_back'],
  core_lateral: ['obliques'],
  neck: ['neck'],
};

/** Name keyword → required primary muscle(s) (any of). Checked for strength-type entries. */
const NAME_PRIMARY = [
  [/Lateral Raise/, ['side_delts']],
  [/Face Pull/, ['rear_delts']],
  [/Rear Delt|Reverse Fly|Reverse Pec Deck/, ['rear_delts']],
  [/Romanian Deadlift|Stiff-Leg Deadlift/, ['hamstrings']],
  [/Hip Thrust|Glute Bridge|Glute Kickback/, ['glutes']],
  [/Leg Curl|Nordic Curl|Glute-Ham/, ['hamstrings']],
  [/Leg Extension|Sissy Squat|Reverse Nordic/, ['quads']],
  [/Calf Raise/, ['calves']],
  [/Shrug/, ['traps']],
  [/\bBiceps Curl|Hammer Curl|Preacher Curl|Spider Curl|Concentration Curl|Bayesian Curl|Incline Curl|Drag Curl/, ['biceps']],
  [/Pushdown|Skull Crusher|Triceps Extension|Triceps Kickback|JM Press/, ['triceps']],
  [/Lat Pulldown|Pull-Up|Chin-Up/, ['lats']],
  [/Hip Adduction|Adductor/, ['adductors']],
  [/Hip Abduction/, ['abductors']],
  [/Wrist Curl/, ['forearms']],
  [/(?<!Reverse )Pec Deck|Chest Fly|Chest Press|Bench Press(?! \(Close)/, ['chest']],
];

/**
 * Must-have movements a lifter expects to find. Each entry: label and a predicate over the
 * library (by id, or by name pattern + equipment).
 */
const MUST_HAVE = [
  ['Bench press (barbell, dumbbell, Smith, machine)', ['bench-press-barbell', 'bench-press-dumbbell', 'bench-press-smith', 'bench-press-selectorized', 'bench-press-plate-loaded']],
  ['Incline press (barbell, dumbbell, Smith, machine, plate-loaded)', ['incline-press-barbell', 'incline-press-dumbbell', 'incline-press-smith', 'incline-press-selectorized', 'incline-press-plate-loaded']],
  ['Pec deck and reverse pec deck', ['chest-fly-pec-deck', 'rear-delt-fly-reverse-pec-deck']],
  ['Cable fly variants', ['chest-fly-cable', 'chest-fly-cable-high-to-low', 'chest-fly-cable-low-to-high', 'chest-fly-cable-single-arm']],
  [
    'Lat pulldown variants',
    ['lat-pulldown-wide-grip', 'lat-pulldown-close-grip', 'lat-pulldown-neutral-grip', 'lat-pulldown-underhand', 'lat-pulldown-single-arm', 'lat-pulldown-selectorized', 'lat-pulldown-plate-loaded'],
  ],
  [
    'Seated rows (cable two-arm and single-arm, machine, plate-loaded, Hammer Strength)',
    ['seated-cable-row', 'chest-supported-row-selectorized', 'chest-supported-row-plate-loaded', 'chest-supported-row-hammer-strength', 'seated-cable-row-single-arm'],
  ],
  ['Chest-supported rows, seal row, Meadows row, T-bar', ['chest-supported-row-dumbbell', 'seal-row-barbell', 'single-arm-row-landmine', 't-bar-row-landmine', 't-bar-row-chest-supported']],
  ['Landmine press and row', ['landmine-press', 't-bar-row-landmine']],
  ['Overhead press variants', ['shoulder-press-barbell', 'shoulder-press-dumbbell', 'shoulder-press-selectorized', 'shoulder-press-smith', 'shoulder-press-barbell-behind-neck']],
  ['Lateral raise variants (DB, cable single-arm, machine)', ['lateral-raise-dumbbell', 'lateral-raise-cable-single-arm', 'lateral-raise-cable', 'lateral-raise-selectorized']],
  ['Face pull, rear delt fly', ['face-pull-cable', 'rear-delt-fly-dumbbell', 'rear-delt-fly-cable']],
  [
    'Curl variants (barbell, EZ, DB, cable bar/rope/single, machine, preacher machine)',
    ['biceps-curl-barbell', 'biceps-curl-ez-bar', 'biceps-curl-dumbbell', 'biceps-curl-cable', 'hammer-curl-cable-rope', 'biceps-curl-cable-single-arm', 'biceps-curl-selectorized', 'preacher-curl-selectorized'],
  ],
  [
    'Triceps (pushdown rope/bar/single, overhead, skull crusher, JM press, cross-body)',
    ['triceps-pushdown-rope', 'triceps-pushdown-bar', 'triceps-pushdown-single-arm', 'overhead-triceps-extension-cable', 'skull-crusher-ez-bar', 'jm-press-barbell', 'overhead-triceps-extension-cable-cross-body'],
  ],
  ['Squats (back, front, Smith, hack, pendulum, belt, goblet)', ['back-squat-barbell', 'front-squat-barbell', 'back-squat-smith', 'hack-squat-plate-loaded', 'pendulum-squat', 'belt-squat', 'goblet-squat-dumbbell']],
  ['Leg press 45-degree and horizontal', ['leg-press-45-degree', 'leg-press-horizontal', 'leg-press-horizontal-plate-loaded']],
  ['Bulgarian split squat', ['bulgarian-split-squat-dumbbell', 'bulgarian-split-squat-smith']],
  ['Hip thrust variants (barbell, Smith, plate-loaded, machine, B-stance)', ['hip-thrust-barbell', 'hip-thrust-smith', 'hip-thrust-machine', 'hip-thrust-selectorized', 'hip-thrust-b-stance']],
  ['Deadlifts (conventional, sumo, trap bar, RDL, SLDL)', ['deadlift-barbell', 'sumo-deadlift-barbell', 'trap-bar-deadlift', 'romanian-deadlift-barbell', 'stiff-leg-deadlift-barbell']],
  ['Leg extension and curls (seated, lying, plate-loaded seated, kneeling)', ['leg-extension', 'leg-curl-seated', 'leg-curl-lying', 'leg-curl-seated-plate-loaded', 'leg-curl-kneeling']],
  ['Hip abduction/adduction machines', ['hip-abduction-selectorized', 'hip-adduction-selectorized']],
  ['Glute kickback (cable, machine, plate-loaded)', ['glute-kickback-cable', 'glute-kickback-selectorized', 'glute-kickback-plate-loaded']],
  [
    'Calf raises (standing, seated, leg press, Smith, hack squat)',
    ['standing-calf-raise-selectorized', 'seated-calf-raise-plate-loaded', 'leg-press-calf-raise-45-degree', 'standing-calf-raise-smith', 'leg-press-calf-raise-hack-squat'],
  ],
  ['Assisted pull-up and dip machines', ['pull-up-assisted-machine', 'dip-assisted-machine', 'chin-up-assisted-machine']],
  ['Nordic, reverse Nordic, sissy squat, GHR', ['nordic-curl', 'reverse-nordic', 'sissy-squat', 'glute-ham-raise']],
  ['Pallof press, Copenhagen plank', ['pallof-press-cable', 'copenhagen-plank-short-lever']],
  ['Tibialis raise, wrist curls, neck work', ['tibialis-raise', 'wrist-curl-dumbbell', 'reverse-wrist-curl-dumbbell', 'neck-flexion-plate', 'neck-extension-harness']],
  ['Carries and sled', ['farmers-carry-dumbbell', 'suitcase-carry-kettlebell', 'sled-push', 'sled-pull-forward']],
  ['Core machines (crunch, torso rotation)', ['crunch-selectorized', 'torso-rotation-selectorized']],
  ['Kettlebell basics (swing, Turkish get-up, windmill)', ['kettlebell-swing', 'turkish-get-up-kettlebell', 'windmill-kettlebell']],
  ['Stretches and mobility', ['hip-flexor-stretch-couch', 'hamstring-stretch-standing', 'cat-cow', 'thoracic-rotation-open-book']],
];

/**
 * Near-duplicate pairs that are deliberately separate entries, with the reason. Keys are
 * "idA|idB" in sorted order.
 */
const KNOWN_DISTINCT = {
  'back-squat-barbell|back-squat-high-bar': 'Generic back squat vs. a specific bar position many lifters track separately',
  'inverted-row-ring|inverted-row-suspension': 'Rings and straps load differently and are set up differently',
  'nordic-curl|nordic-curl-eccentric': 'Full rep vs. lowering-only progression',
  'dip|dip-chest': 'Upright triceps dip vs. forward-leaning chest dip',
  'chest-supported-row-plate-loaded|t-bar-row-chest-supported': 'Different machines (row with handles vs. T-bar lever)',
  'jump-squat|countermovement-jump': 'Repeated jumps vs. single maximal jump',
  'lateral-bound|lateral-bound-skater': 'Stuck landing vs. continuous skater rhythm',
  'band-pull-apart|rear-delt-fly-band': 'Hand-held band vs. band anchored in front',
  'chest-fly-cable-high-to-low|chest-fly-cable-low-to-high': 'Opposite cable paths that bias different parts of the chest',
};

// ───────────── Helpers ─────────────

const FILLER = new Set(['the', 'a', 'with', 'and', 'to', 'of', 'on']);
const stem = (t) => (t.length > 3 && t.endsWith('es') && !t.endsWith('ses') ? t.slice(0, -2) : t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t);
const tokens = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((t) => t && !FILLER.has(t))
    .map(stem);
const movementOf = (name) => name.replace(/\s*\([^)]*\)\s*$/, '');
const signature = (name) => [...new Set(tokens(movementOf(name)))].sort().join(' ');
const jaccard = (a, b) => {
  const A = new Set(a);
  const B = new Set(b);
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return n / (A.size + B.size - n || 1);
};
const pairKey = (a, b) => [a, b].sort().join('|');

async function main() {
  const lib = await import(pathToFileURL(path.join(ROOT, 'src/data/exercises/index.ts')).href);
  const types = await import(pathToFileURL(path.join(ROOT, 'src/core/types.ts')).href);
  const all = lib.EXERCISES;
  const byId = new Map(all.map((e) => [e.id, e]));
  const visible = all.filter((e) => !e.canonicalId);
  const report = { hard: {}, review: {}, info: {} };
  const hard = (k, v) => (report.hard[k] ??= []).push(v);
  const review = (k, v) => (report.review[k] ??= []).push(v);

  // Summary
  const count = (key) => all.reduce((m, e) => m.set(key(e), (m.get(key(e)) ?? 0) + 1), new Map());
  report.info.total = all.length;
  report.info.visible = visible.length;
  report.info.hiddenAliases = all.length - visible.length;
  report.info.libraryVersion = lib.EXERCISE_LIBRARY_VERSION;
  report.info.byCategory = Object.fromEntries(count((e) => e.category));
  report.info.byEquipment = Object.fromEntries(count((e) => e.equipment));
  for (const p of lib.EXERCISE_LIBRARY_PROBLEMS) hard('authoring problems', p);

  // Ids from v1 must all still exist.
  const v1File = path.join(ROOT, 'tests/fixtures/exercise-ids-v1.json');
  if (fs.existsSync(v1File)) {
    const v1 = JSON.parse(fs.readFileSync(v1File, 'utf8'));
    report.info.v1Ids = v1.length;
    for (const id of v1) if (!byId.has(id)) hard('v1 ids removed', id);
    report.info.addedSinceV1 = all.filter((e) => !v1.includes(e.id)).length;
  }

  // Naming convention: "Movement (Equipment)".
  for (const e of all) {
    const m = e.name.match(/^(.+?) \(([^()]+)\)$/);
    if (/[()]/.test(e.name) && !m) hard('naming: malformed parentheses', `${e.id}: ${e.name}`);
    if (m) {
      if (!(LABELS[e.equipment] ?? []).includes(m[2])) hard('naming: label does not match equipment', `${e.id}: "${e.name}" has equipment ${e.equipment}`);
      if (EQUIPMENT_WORDS.test(m[1]) && !INTRINSIC.test(m[1])) hard('naming: equipment word outside parentheses', `${e.id}: ${e.name}`);
    } else if (EQUIPMENT_WORDS.test(e.name) && !INTRINSIC.test(e.name) && e.category !== 'cardio') {
      hard('naming: equipment word outside parentheses', `${e.id}: ${e.name}`);
    }
  }
  // Within a family with several equipment types, every loaded variant states its equipment.
  const famEquip = new Map();
  for (const e of all) famEquip.set(e.family, (famEquip.get(e.family) ?? new Set()).add(e.equipment));
  for (const e of all) {
    if (['cardio', 'stretching', 'mobility'].includes(e.category)) continue;
    if (['bodyweight', 'suspension', 'other', 'sled'].includes(e.equipment)) continue;
    if ((famEquip.get(e.family)?.size ?? 0) > 1 && !/\)$/.test(e.name) && !INTRINSIC.test(e.name)) review('naming: variant does not state equipment', `${e.id}: ${e.name}`);
  }

  // Equipment vs name.
  for (const e of all) {
    for (const [re, allowed] of NAME_IMPLIES) {
      if (re.test(e.name) && !allowed.includes(e.equipment) && !INTRINSIC.test(e.name)) hard('equipment contradicts name', `${e.id}: "${e.name}" is ${e.equipment}`);
    }
  }

  // Muscles.
  for (const e of all) {
    const req = PATTERN_PRIMARY[e.pattern];
    if (req && !e.primary.some((m) => req.includes(m))) hard('muscles: primary contradicts movement pattern', `${e.id} (${e.pattern}): primary ${e.primary.join(',')}`);
    if (['strength', 'calisthenics', 'rehab'].includes(e.category)) {
      for (const [re, need] of NAME_PRIMARY) if (re.test(e.name) && !e.primary.some((m) => need.includes(m))) hard('muscles: primary contradicts name', `${e.id}: ${e.name} → primary ${e.primary.join(',')}`);
    }
    if (e.primary.some((m) => e.secondary.includes(m))) hard('muscles: listed as both primary and secondary', e.id);
  }

  // Tracking.
  const unloaded = new Set(['reps_only', 'duration', 'distance_duration']);
  for (const e of all) {
    if (unloaded.has(e.metric) !== (e.loadType === 'none')) hard('tracking: metric/load type mismatch', `${e.id}: ${e.metric}/${e.loadType}`);
    if (/Drill|Dowel|Stretch/.test(e.name) && e.metric === 'weight_reps') hard('tracking: unloaded drill tracked with weight', e.id);
  }

  // Hidden aliases.
  for (const e of all) {
    if (!e.canonicalId) continue;
    const c = byId.get(e.canonicalId);
    if (!c) hard('hidden alias: unknown canonical', `${e.id} → ${e.canonicalId}`);
    else if (c.canonicalId) hard('hidden alias: canonical is itself hidden', `${e.id} → ${e.canonicalId}`);
    else if (c.metric !== e.metric || c.loadType !== e.loadType) hard('hidden alias: tracking differs from canonical', `${e.id} → ${e.canonicalId}`);
    else review('hidden aliases (resolve to canonical)', `${e.id} "${e.name}" → ${c.id} "${c.name}"`);
  }

  // Duplicates among visible entries.
  // Same words (any order, plurals folded), same qualifier, equipment, tracking and sidedness.
  const labelOf = (name) => name.match(/\(([^()]+)\)$/)?.[1] ?? '';
  const dupKey = (e, name = e.name) => `${e.equipment}|${e.metric}|${e.unilateral}|${labelOf(name)}|${signature(name)}`;
  const groups = new Map();
  for (const e of visible) groups.set(dupKey(e), [...(groups.get(dupKey(e)) ?? []), e]);
  for (const [, g] of groups) {
    if (g.length < 2) continue;
    const text = g.map((e) => `${e.id} "${e.name}"`).join('  ==  ');
    if (g.length === 2 && KNOWN_DISTINCT[pairKey(g[0].id, g[1].id)]) review('duplicates: same words, known distinct', `${text}  [${KNOWN_DISTINCT[pairKey(g[0].id, g[1].id)]}]`);
    else hard('duplicates: same movement words, qualifier, equipment and tracking', text);
  }
  const nameKey = new Map(visible.map((e) => [dupKey(e), e.id]));
  for (const e of visible) {
    for (const a of e.aliases) {
      const other = nameKey.get(dupKey(e, a));
      if (other && other !== e.id) review('duplicates: alias names another entry', `${e.id} alias "${a}" ≈ ${other}`);
    }
  }
  // Near duplicates: same equipment, pattern, primary, metric and laterality, very similar names.
  const near = [];
  for (let i = 0; i < visible.length; i++) {
    for (let j = i + 1; j < visible.length; j++) {
      const a = visible[i];
      const b = visible[j];
      if (a.equipment !== b.equipment || a.pattern !== b.pattern || a.metric !== b.metric || a.unilateral !== b.unilateral) continue;
      if (a.primary.join() !== b.primary.join()) continue;
      const s = jaccard(tokens(movementOf(a.name)), tokens(movementOf(b.name)));
      if (s >= 0.5) near.push({ key: pairKey(a.id, b.id), s, text: `${a.id} "${a.name}"  ~  ${b.id} "${b.name}" (${s.toFixed(2)})` });
    }
  }
  report.info.nearDuplicatePairs = near.length;
  report.info.knownDistinctPairs = Object.keys(KNOWN_DISTINCT).length;
  if (ARGS.has('--similar')) for (const n of near.sort((x, y) => y.s - x.s)) review('near duplicates (review)', `${n.text}${KNOWN_DISTINCT[n.key] ? `  [distinct: ${KNOWN_DISTINCT[n.key]}]` : ''}`);

  // Must-have checklist.
  let present = 0;
  let wanted = 0;
  for (const [label, ids] of MUST_HAVE) {
    for (const id of ids) {
      wanted++;
      if (byId.has(id) && !byId.get(id).canonicalId) present++;
      else hard('missing must-have movements', `${label}: ${id}`);
    }
  }
  report.info.mustHave = `${present}/${wanted}`;

  // Enum sanity (guards typos in hand-written data).
  for (const e of all) {
    if (!types.EQUIPMENT.includes(e.equipment)) hard('enums', `${e.id}: equipment ${e.equipment}`);
    if (!types.MOVEMENT_PATTERNS.includes(e.pattern)) hard('enums', `${e.id}: pattern ${e.pattern}`);
    for (const m of [...e.primary, ...e.secondary]) if (!types.MUSCLES.includes(m)) hard('enums', `${e.id}: muscle ${m}`);
  }

  // Teaching content: breathing/safety guidance and demonstrations (see docs/qa/phase11-demonstrations.md
  // and phase11.1-demonstrations.md).
  const education = await import(pathToFileURL(path.join(ROOT, 'src/features/exercises/education.ts')).href);
  const cov = education.educationCoverage(visible);
  report.info.guidance = { breathing: cov.withBreathing, safety: cov.withSafety, familySpecific: cov.familyGuidance, of: cov.exercises };
  report.info.demonstrations = {
    animated: cov.animated,
    pictogramOnly: cov.pictogramOnly,
    illustration: cov.illustration,
    verifiedVideo: cov.verifiedVideo,
    searchFallback: cov.searchFallback,
    userLinks: 'per device (not in the library)',
    of: cov.exercises,
  };
  for (const e of visible) {
    const g = education.educationCoverage([e]);
    if (!g.withBreathing || !g.withSafety) hard('guidance', `${e.id}: missing breathing or safety guidance`);
  }

  if (ARGS.has('--json')) {
    console.log(
      JSON.stringify(
        { info: report.info, hard: Object.fromEntries(Object.entries(report.hard).map(([k, v]) => [k, v.length])), review: Object.fromEntries(Object.entries(report.review).map(([k, v]) => [k, v.length])) },
        null,
        2,
      ),
    );
  } else {
    console.log('Exercise library audit');
    console.log('======================');
    for (const [k, v] of Object.entries(report.info)) console.log(`${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
    const section = (title, obj) => {
      console.log(`\n## ${title}`);
      const entries = Object.entries(obj);
      if (!entries.length) console.log('none');
      for (const [k, v] of entries) {
        console.log(`\n### ${k} (${v.length})`);
        for (const line of v) console.log(`- ${line}`);
      }
    };
    section('Hard failures', report.hard);
    section('For review', report.review);
  }
  const failures = Object.values(report.hard).reduce((n, v) => n + v.length, 0);
  if (!ARGS.has('--json')) console.log(`\n${failures ? `FAIL: ${failures} hard rule violation(s)` : 'PASS: no hard rule violations'}`);
  process.exitCode = failures ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 2;
});
