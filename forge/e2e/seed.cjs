/**
 * Demo data for screenshots, UI audits and performance checks.
 *
 * Produces a normal Forge backup file (format "forge-backup", schema 1) that is imported
 * through the app's own UI (Profile → Export & import → Restore a Forge backup). Nothing in
 * the shipped app knows about it, so there is no seeding hook to leave switched on.
 *
 * Plain CommonJS (no build step): `node e2e/seed.cjs [weeks] [sessions] > demo.json`.
 *
 * Contents (relative to `now`): profile + preferences (theme "system" so the audit can flip
 * dark/light with prefers-color-scheme), a fat-loss goal and targets, four upper/lower
 * templates in a folder, an active 8-week upper/lower program with a deload week and rest
 * days, `weeks` weeks of completed workouts (one planned workout deliberately missed),
 * personal records, a food log, daily weigh-ins trending down, sleep, steps, water and two
 * habits. `sessions` > the program's workouts adds older history (for list performance).
 */
'use strict';

const DAY = 86400000;

/** Library exercise ids (stable; checked against the bundled library by tests/e2eSeed.test.ts). */
const EX = {
  bench: { id: 'bench-press-barbell', name: 'Barbell Bench Press', load: 'total', start: 70, inc: 2.5, reps: [6, 8] },
  row: { id: 'bent-over-row-barbell', name: 'Barbell Bent-Over Row', load: 'total', start: 60, inc: 2.5, reps: [8, 10] },
  ohp: { id: 'shoulder-press-dumbbell', name: 'Seated Dumbbell Shoulder Press', load: 'per_dumbbell', start: 20, inc: 2, reps: [8, 12] },
  pulldown: { id: 'lat-pulldown-wide-grip', name: 'Wide-Grip Lat Pulldown', load: 'stack', start: 55, inc: 5, reps: [10, 12] },
  lateral: { id: 'lateral-raise-dumbbell', name: 'Dumbbell Lateral Raise', load: 'per_dumbbell', start: 8, inc: 1, reps: [12, 15] },
  curl: { id: 'biceps-curl-dumbbell', name: 'Dumbbell Curl', load: 'per_dumbbell', start: 12, inc: 1, reps: [10, 12] },
  pushdown: { id: 'triceps-pushdown-rope', name: 'Cable Rope Pushdown', load: 'stack', start: 25, inc: 2.5, reps: [10, 12] },
  squat: { id: 'back-squat-barbell', name: 'Barbell Back Squat', load: 'total', start: 90, inc: 2.5, reps: [5, 8] },
  rdl: { id: 'romanian-deadlift-barbell', name: 'Barbell Romanian Deadlift', load: 'total', start: 80, inc: 2.5, reps: [8, 10] },
  legpress: { id: 'leg-press-45-degree', name: '45-Degree Leg Press', load: 'per_side', start: 60, inc: 5, reps: [10, 12] },
  legcurl: { id: 'leg-curl-seated', name: 'Seated Leg Curl', load: 'stack', start: 40, inc: 2.5, reps: [10, 12] },
  incline: { id: 'incline-press-dumbbell', name: 'Incline Dumbbell Press', load: 'per_dumbbell', start: 24, inc: 2, reps: [8, 10] },
  deadlift: { id: 'deadlift-barbell', name: 'Barbell Deadlift', load: 'total', start: 120, inc: 5, reps: [3, 5] },
  legext: { id: 'leg-extension', name: 'Leg Extension', load: 'stack', start: 45, inc: 2.5, reps: [12, 15] },
  facepull: { id: 'face-pull-cable', name: 'Cable Face Pull', load: 'stack', start: 20, inc: 2.5, reps: [12, 15] },
};

const TEMPLATES = [
  { key: 'upperA', name: 'Upper A', ex: ['bench', 'row', 'ohp', 'lateral', 'pushdown'], superset: ['lateral', 'pushdown'] },
  { key: 'lowerA', name: 'Lower A', ex: ['squat', 'rdl', 'legcurl', 'legext'] },
  { key: 'upperB', name: 'Upper B', ex: ['incline', 'pulldown', 'ohp', 'curl', 'facepull'], superset: ['curl', 'facepull'] },
  { key: 'lowerB', name: 'Lower B', ex: ['deadlift', 'legpress', 'legcurl', 'legext'] },
];
/** Weekly program, index = days after the week start (Monday). */
const WEEK_PLAN = ['upperA', 'lowerA', null, 'upperB', 'lowerB', null, null];

const FOODS = {
  breakfast: [
    ['Greek yogurt with berries', 320, 28, 38, 6, 4],
    ['Oats with whey and banana', 480, 35, 70, 8, 8],
    ['Eggs on toast', 420, 26, 32, 20, 4],
  ],
  lunch: [
    ['Chicken rice bowl', 640, 48, 72, 14, 6],
    ['Turkey wrap and apple', 540, 36, 60, 14, 7],
    ['Tuna pasta salad', 590, 40, 64, 16, 5],
  ],
  dinner: [
    ['Salmon, potatoes and greens', 690, 44, 52, 30, 7],
    ['Beef stir-fry with noodles', 720, 46, 78, 22, 6],
    ['Chili con carne with rice', 680, 42, 76, 18, 11],
  ],
  snack: [
    ['Protein shake', 160, 30, 4, 2, 1],
    ['Apple and peanut butter', 260, 7, 28, 14, 5],
    ['Cottage cheese', 180, 24, 8, 5, 0],
  ],
};

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1e9) / 1e9;
  };
}

function pad(n) {
  return String(n).padStart(2, '0');
}
function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function parseDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}
function addDays(key, n) {
  const d = new Date(parseDay(key));
  d.setDate(d.getDate() + n);
  return dayKey(d.getTime());
}
/** ISO weekday, 0 = Monday. */
function weekday(key) {
  return (new Date(parseDay(key)).getDay() + 6) % 7;
}
function at(key, h, m = 0) {
  const d = new Date(parseDay(key));
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

/**
 * @param {{ weeks?: number, sessions?: number, now?: number, seed?: number }} [opts]
 * @returns {object} Forge backup
 */
function makeBackup(opts = {}) {
  const now = opts.now ?? Date.now();
  const weeks = Math.max(1, opts.weeks ?? 6);
  const rand = rng(opts.seed ?? 42);
  const hex = (n) => Array.from({ length: n }, () => Math.floor(rand() * 16).toString(16)).join('');
  const id = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(rand() * 4)]}${hex(3)}-${hex(12)}`;
  const T = {};
  const push = (table, row) => {
    const ts = row.updated_at ?? now;
    (T[table] = T[table] || []).push({ created_at: ts, updated_at: ts, deleted_at: null, ...row });
    return row.id;
  };
  const today = dayKey(now);
  const weekStart = addDays(today, -weekday(today));
  const programStart = addDays(weekStart, -7 * (weeks - 1));

  // ── Profile, preferences, goal, targets ──
  push('profile', {
    id: 'me',
    display_name: 'Alex Demo',
    birth_date: addDays(today, -Math.round(31.4 * 365.25)),
    sex: 'male',
    height_cm: 180,
    activity_level: 'light',
    avg_steps: 8500,
    experience: 'intermediate',
    training_days_json: JSON.stringify([0, 1, 3, 4]),
    session_minutes: 60,
    equipment_access_json: JSON.stringify(['commercial_gym']),
    diet_prefs_json: '[]',
    allergies_json: '[]',
    sleep_bedtime: '23:00',
    sleep_wake: '07:00',
    onboarded_at: parseDay(programStart) - 2 * DAY,
  });
  push('preferences', {
    id: 'me',
    unit_weight: 'kg',
    unit_distance: 'km',
    unit_length: 'cm',
    unit_fluid: 'ml',
    theme: 'system',
    accent: 'lime',
    bar_weight_kg: 20,
    water_goal_ml: 2500,
    step_goal: 9000,
    sleep_goal_min: 480,
    dashboard_json: '[]',
    notifications_json: '{}',
  });
  push('goals', { id: id(), type: 'fat_loss', started_on: programStart, start_weight_kg: 86, target_weight_kg: 80, calorie_strategy: 'moderate_deficit', is_active: 1 });
  push('nutrition_targets', { id: id(), effective_from: programStart, day_type: 'all', kcal: 2300, protein: 170, carbs: 240, fat: 70, fiber: 32, source: 'calculated', tdee_estimate: 2800 });

  // ── Gym, templates ──
  const gymId = push('gyms', { id: id(), name: 'City Gym', is_default: 1 });
  T.preferences[0].active_gym_id = gymId;
  const folderId = push('template_folders', { id: id(), name: 'Upper / Lower', position: 0 });
  const tplIds = {};
  TEMPLATES.forEach((tp, ti) => {
    const tid = push('workout_templates', { id: id(), folder_id: folderId, name: tp.name, notes: ti === 0 ? 'Push the first two lifts; stay 1–2 reps from failure.' : null, warmup_notes: '5 min bike, band pull-aparts', position: ti });
    tplIds[tp.key] = tid;
    tp.ex.forEach((k, i) => {
      const e = EX[k];
      const teId = push('template_exercises', {
        id: id(),
        template_id: tid,
        exercise_id: e.id,
        position: i,
        superset_group: tp.superset && tp.superset.includes(k) ? 1 : null,
        rep_min: e.reps[0],
        rep_max: e.reps[1],
        target_rir: i < 2 ? 2 : 1,
        rest_sec: i < 2 ? 150 : 90,
        progression: 'double',
        alternatives_json: '[]',
      });
      const sets = i === 0 ? ['warmup', 'normal', 'normal', 'normal'] : ['normal', 'normal', 'normal'];
      sets.forEach((st, j) => push('template_sets', { id: id(), template_exercise_id: teId, position: j, set_type: st, target_reps: st === 'warmup' ? 8 : e.reps[1] }));
    });
  });

  // ── Program (active, 7-day cycle aligned to Monday, deload in the last week) ──
  const lengthWeeks = Math.max(8, weeks + 2);
  const programId = push('programs', { id: id(), name: 'Upper / Lower — 4 day', description: 'Double progression, deload in the final week.', length_weeks: lengthWeeks, cycle_days: 7, start_date: programStart, status: 'active' });
  const dayIds = WEEK_PLAN.map((k, i) => push('program_days', { id: id(), program_id: programId, day_index: i, week: null, kind: k ? 'workout' : 'rest', template_id: k ? tplIds[k] : null }));
  push('program_blocks', { id: id(), program_id: programId, name: 'Accumulation', kind: 'accumulation', start_week: 1, end_week: lengthWeeks - 1, volume_targets_json: '{}' });
  push('program_blocks', { id: id(), program_id: programId, name: 'Deload', kind: 'deload', start_week: lengthWeeks, end_week: lengthWeeks, volume_targets_json: '{}', intensity_note: '~50–60% of normal volume, ~10% lighter' });

  // ── Workouts ──
  const best = {}; // exercise -> best top weight (for weight PRs)
  const progress = {}; // exercise -> current working weight
  const missedDate = addDays(programStart, 7 * Math.max(0, weeks - 2) + 3); // a Thursday two weeks ago
  let sessionCount = 0;
  let lastSessionId = null;
  function logSession(date, tplKey, scheduledId, deload) {
    const tp = TEMPLATES.find((x) => x.key === tplKey);
    const started = at(date, 17 + Math.floor(rand() * 3), Math.floor(rand() * 50));
    const sid = id();
    let t = started + 6 * 60000;
    let posEx = 0;
    const sessionRows = { exercise_logs: [], sets: [] };
    tp.ex.forEach((k, i) => {
      const e = EX[k];
      progress[k] = progress[k] ?? e.start;
      const w = deload ? Math.round((progress[k] * 0.9) / e.inc) * e.inc : progress[k];
      const logId = id();
      sessionRows.exercise_logs.push({ id: logId, session_id: sid, exercise_id: e.id, exercise_name: e.name, position: posEx++, superset_group: tp.superset && tp.superset.includes(k) ? 1 : null, load_type: e.load, metric: 'weight_reps', gym_id: gymId, settings_json: '{}', rest_sec: i < 2 ? 150 : 90, rep_min: e.reps[0], rep_max: e.reps[1], target_rir: i < 2 ? 2 : 1, performed_at: t });
      const types = i === 0 ? ['warmup', 'normal', 'normal', 'normal'] : ['normal', 'normal', 'normal'];
      let top = null;
      types.forEach((st, j) => {
        const reps = st === 'warmup' ? 8 : Math.max(e.reps[0], e.reps[1] - j - Math.floor(rand() * 2));
        const weight = st === 'warmup' ? Math.round((w * 0.5) / e.inc) * e.inc : w;
        t += (i < 2 ? 150 : 90) * 1000 + 40000;
        const setId = id();
        sessionRows.sets.push({ id: setId, exercise_log_id: logId, session_id: sid, exercise_id: e.id, position: j, set_type: st, weight_kg: weight, reps, rir: st === 'warmup' ? null : 1 + Math.floor(rand() * 2), side: 'both', completed: 1, completed_at: t, rest_sec: i < 2 ? 150 : 90, target_reps: e.reps[1], performed_at: t });
        if (st !== 'warmup' && (!top || weight > top.weight)) top = { setId, weight, reps };
      });
      if (top && !deload && (best[k] == null || top.weight > best[k])) {
        if (best[k] != null) push('personal_records', { id: id(), exercise_id: e.id, session_id: sid, set_id: top.setId, kind: 'weight', value: top.weight, weight_kg: top.weight, reps: top.reps, load_type: e.load, achieved_at: started });
        best[k] = top.weight;
      }
      if (!deload && rand() > 0.35) progress[k] = Math.round((progress[k] + e.inc) / e.inc) * e.inc;
    });
    const ended = t + 5 * 60000;
    push('workout_sessions', { id: sid, name: tp.name, template_id: tplIds[tplKey], scheduled_id: scheduledId, program_id: scheduledId ? programId : null, gym_id: gymId, started_at: started, ended_at: ended, duration_sec: Math.round((ended - started) / 1000), date, bodyweight_kg: null, source: 'app', rating: 4, notes: null, updated_at: ended, created_at: ended });
    sessionRows.exercise_logs.forEach((r) => push('exercise_logs', { ...r, updated_at: ended, created_at: ended }));
    sessionRows.sets.forEach((r) => push('sets', { ...r, updated_at: ended, created_at: ended }));
    sessionCount++;
    lastSessionId = sid;
    return sid;
  }

  // Older history first (no program), oldest → newest, so progression and PRs read naturally.
  const extra = Math.max(0, (opts.sessions ?? 0) - weeks * 4);
  if (extra > 0) {
    const daysBack = Math.ceil(extra / 4) * 7;
    let n = 0;
    for (let d = addDays(programStart, -daysBack); d < programStart && n < extra; d = addDays(d, 1)) {
      const k = WEEK_PLAN[weekday(d)];
      if (!k) continue;
      logSession(d, k, null, false);
      n++;
    }
  }

  // Program weeks: past days completed (one missed), today planned, future planned.
  for (let i = 0; i < lengthWeeks * 7; i++) {
    const date = addDays(programStart, i);
    const week = Math.floor(i / 7) + 1;
    const k = WEEK_PLAN[i % 7];
    const deload = week === lengthWeeks;
    const sched = { id: id(), date, kind: k ? 'workout' : 'rest', template_id: k ? tplIds[k] : null, program_id: programId, program_day_id: dayIds[i % 7], program_week: week, is_deload: deload ? 1 : 0, status: 'planned', session_id: null };
    if (k && date < today && date !== missedDate) {
      sched.session_id = logSession(date, k, sched.id, deload);
      sched.status = 'completed';
    }
    push('scheduled_workouts', sched);
  }

  // ── Daily health and food (last weeks*7 days, today partially logged) ──
  const days = weeks * 7;
  let weight = 86.2;
  const water = [250, 330, 500, 250, 250];
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    const isToday = i === 0;
    weight -= 0.045 + (rand() - 0.5) * 0.02;
    if (rand() > 0.15 || isToday) push('body_measurements', { id: id(), date, measured_at: at(date, 7, 10), kind: 'weight', value: Math.round((weight + (rand() - 0.5) * 0.8) * 10) / 10, side: 'both', source: 'manual' });
    if (i % 14 === 0) push('body_measurements', { id: id(), date, measured_at: at(date, 7, 12), kind: 'waist', value: Math.round((88 - (days - i) * 0.04) * 10) / 10, side: 'both', source: 'manual' });
    const dur = 400 + Math.floor(rand() * 90);
    const wakeAt = at(date, 6, 30) + Math.floor(rand() * 60) * 60000;
    push('sleep_records', { id: id(), date, bed_at: wakeAt - dur * 60000 - 15 * 60000, wake_at: wakeAt, duration_min: dur, quality: 3 + Math.floor(rand() * 3), source: 'manual' });
    if (!isToday) push('activity_days', { id: id(), date, source: 'manual', steps: 6000 + Math.floor(rand() * 7000) });
    else push('activity_days', { id: id(), date, source: 'manual', steps: 4200 });
    const glasses = isToday ? 3 : 4 + Math.floor(rand() * 4);
    for (let g = 0; g < glasses; g++) push('hydration_logs', { id: id(), date, logged_at: at(date, 8 + g * 2, 15), amount_ml: water[g % water.length], beverage: 'water' });
    const meals = isToday ? ['breakfast', 'lunch'] : ['breakfast', 'lunch', 'dinner', 'snack'];
    if (!isToday && rand() < 0.08) continue; // the odd unlogged day
    meals.forEach((meal, mi) => {
      const f = FOODS[meal][Math.floor(rand() * FOODS[meal].length)];
      const scale = 0.85 + rand() * 0.3;
      push('food_entries', { id: id(), date, meal, name: f[0], quantity: 1, unit: 'serving', grams: null, kcal: Math.round(f[1] * scale), protein: Math.round(f[2] * scale), carbs: Math.round(f[3] * scale), fat: Math.round(f[4] * scale), fiber: Math.round(f[5] * scale), source: 'quick_add', is_estimate: 0, logged_at: at(date, 8 + mi * 4, 5) });
    });
  }

  // ── Habits ──
  const h1 = push('habits', { id: id(), name: 'Stretch 10 min', icon: 'body-outline', target: 1, days_json: '[0,1,2,3,4,5,6]', active: 1, position: 0 });
  const h2 = push('habits', { id: id(), name: 'Creatine', icon: 'flask-outline', target: 1, days_json: '[0,1,2,3,4,5,6]', active: 1, position: 1 });
  for (let i = 13; i >= 1; i--) {
    const date = addDays(today, -i);
    if (rand() > 0.3) push('habit_logs', { id: id(), habit_id: h1, date, value: 1 });
    if (rand() > 0.1) push('habit_logs', { id: id(), habit_id: h2, date, value: 1 });
  }

  return { format: 'forge-backup', version: 1, schema: 1, exported_at: now, tables: T, tombstones: [], meta: { sessions: sessionCount, lastSessionId, programStart, missedDate, templateIds: tplIds, programId } };
}

module.exports = { makeBackup, EX, TEMPLATES, WEEK_PLAN };

if (require.main === module) {
  const weeks = Number(process.argv[2] || 6);
  const sessions = Number(process.argv[3] || 0);
  process.stdout.write(JSON.stringify(makeBackup({ weeks, sessions })));
}
