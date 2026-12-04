/**
 * Generates a realistic multi-year Forge database (default: 6 years, 1,500 workouts with
 * ~36k sets, 30k food entries, daily weight/sleep/activity, hydration). Used by the opt-in
 * persistence benchmark (tests/webPersistence.perf.test.ts) and, through the file it writes,
 * by the browser measurement in e2e/pwa.spec.cjs.
 */
import type { Db } from '@/db/driver';

const DAY = 86_400_000;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function id(r: () => number): string {
  const h = () =>
    Math.floor(r() * 0x10000)
      .toString(16)
      .padStart(4, '0');
  return `${h()}${h()}-${h()}-4${h().slice(1)}-a${h().slice(1)}-${h()}${h()}${h()}`;
}

const dayKeyOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const LIFTS = [
  'Barbell Back Squat',
  'Bench Press',
  'Deadlift',
  'Overhead Press',
  'Barbell Row',
  'Pull-up',
  'Romanian Deadlift',
  'Incline Dumbbell Press',
  'Lat Pulldown',
  'Leg Press',
  'Cable Fly',
  'Lateral Raise',
  'Biceps Curl',
  'Triceps Pushdown',
  'Leg Curl',
  'Calf Raise',
];
const FOODS = [
  'Oats, rolled',
  'Banana, raw',
  'Chicken breast, roasted',
  'Rice, white, cooked',
  'Greek yogurt, plain',
  'Egg, whole, boiled',
  'Broccoli, steamed',
  'Olive oil',
  'Whey protein',
  'Apple, raw',
  'Salmon, baked',
  'Whole wheat bread',
  'Peanut butter',
  'Milk, 2%',
  'Almonds',
  'Potato, baked',
];
const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];

export interface LargeDbCounts {
  workouts: number;
  exerciseLogs: number;
  sets: number;
  foodEntries: number;
  days: number;
}

export function fillLargeDb(db: Db, opts: { workouts?: number; foodEntries?: number; days?: number; seed?: number } = {}): LargeDbCounts {
  const r = rng(opts.seed ?? 42);
  const workouts = opts.workouts ?? 1500;
  const foodEntries = opts.foodEntries ?? 30_000;
  const days = opts.days ?? 6 * 365;
  const end = Date.UTC(2026, 10, 30);
  const start = end - days * DAY;
  let exerciseLogs = 0;
  let sets = 0;
  db.tx(() => {
    for (let w = 0; w < workouts; w++) {
      const startedAt = start + Math.floor((w / workouts) * days) * DAY + 17 * 3600_000 + Math.floor(r() * 3600_000);
      const sid = id(r);
      const duration = 3000 + Math.floor(r() * 2400);
      db.run('INSERT INTO workout_sessions (id,name,started_at,ended_at,duration_sec,date,notes,rating,bodyweight_kg,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [
        sid,
        ['Push', 'Pull', 'Legs', 'Upper', 'Lower'][w % 5],
        startedAt,
        startedAt + duration * 1000,
        duration,
        dayKeyOf(startedAt),
        r() < 0.15 ? 'Felt strong today, slept well. Kept rest short on accessories.' : null,
        r() < 0.5 ? 3 + Math.floor(r() * 3) : null,
        78 + r() * 4,
        'app',
        startedAt,
        startedAt + duration * 1000,
      ]);
      const nEx = 5 + Math.floor(r() * 3);
      for (let e = 0; e < nEx; e++) {
        const lid = id(r);
        const name = LIFTS[(w * 3 + e) % LIFTS.length];
        const exId = `builtin:${name.toLowerCase().replace(/[^a-z]+/g, '-')}`;
        db.run(
          'INSERT INTO exercise_logs (id,session_id,exercise_id,exercise_name,position,load_type,metric,settings_json,rest_sec,rep_min,rep_max,target_rir,performed_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [lid, sid, exId, name, e, 'total', 'weight_reps', r() < 0.3 ? '{"seat":4,"pin":"B"}' : '{}', 120, 6, 10, 2, startedAt, startedAt, startedAt],
        );
        exerciseLogs++;
        const nSets = 3 + Math.floor(r() * 3);
        for (let s = 0; s < nSets; s++) {
          const t = startedAt + (e * nSets + s) * 150_000;
          db.run(
            'INSERT INTO sets (id,exercise_log_id,session_id,exercise_id,position,set_type,weight_kg,reps,rpe,rir,completed,completed_at,rest_sec,target_reps,target_weight_kg,performed_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [
              id(r),
              lid,
              sid,
              exId,
              s,
              s === 0 && r() < 0.3 ? 'warmup' : 'normal',
              Math.round((40 + r() * 100) * 4) / 4,
              5 + Math.floor(r() * 8),
              r() < 0.4 ? 7 + Math.floor(r() * 3) : null,
              r() < 0.4 ? Math.floor(r() * 3) : null,
              1,
              t,
              90 + Math.floor(r() * 120),
              8,
              null,
              t,
              t,
              t,
            ],
          );
          sets++;
        }
      }
    }
    const perDay = foodEntries / days;
    for (let f = 0; f < foodEntries; f++) {
      const dayIdx = Math.min(days - 1, Math.floor(f / perDay));
      const at = start + dayIdx * DAY + 7 * 3600_000 + Math.floor(r() * 14 * 3600_000);
      const grams = 50 + Math.floor(r() * 250);
      const kcal = grams * (0.5 + r() * 3);
      db.run(
        'INSERT INTO food_entries (id,date,meal,food_id,name,brand,quantity,unit,grams,kcal,protein,carbs,fat,fiber,sugar,sodium,sat_fat,micros_json,source,is_estimate,logged_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [
          id(r),
          dayKeyOf(at),
          MEALS[f % 4],
          `ref:${(f * 7) % 7000}`,
          FOODS[f % FOODS.length],
          r() < 0.2 ? 'Generic' : null,
          1,
          'g',
          grams,
          Math.round(kcal),
          Math.round(grams * r() * 0.3 * 10) / 10,
          Math.round(grams * r() * 0.6 * 10) / 10,
          Math.round(grams * r() * 0.2 * 10) / 10,
          Math.round(grams * r() * 0.05 * 10) / 10,
          Math.round(grams * r() * 0.1 * 10) / 10,
          Math.round(grams * r() * 2),
          Math.round(grams * r() * 0.05 * 10) / 10,
          r() < 0.6 ? '{"vitamin_c_mg":12.4,"calcium_mg":88,"iron_mg":1.2,"potassium_mg":310,"magnesium_mg":24}' : '{}',
          'search',
          0,
          at,
          at,
          at,
        ],
      );
    }
    for (let d = 0; d < days; d++) {
      const at = start + d * DAY + 7 * 3600_000;
      const date = dayKeyOf(at);
      db.run('INSERT INTO body_measurements (id,date,measured_at,kind,value,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)', [id(r), date, at, 'weight', 80 + Math.sin(d / 40) * 3 + r(), 'manual', at, at]);
      db.run('INSERT INTO sleep_records (id,date,bed_at,wake_at,duration_min,quality,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [
        id(r),
        date,
        at - 8 * 3600_000,
        at,
        420 + Math.floor(r() * 80),
        3 + Math.floor(r() * 3),
        'manual',
        at,
        at,
      ]);
      db.run('INSERT INTO activity_days (id,date,source,steps,distance_m,active_kcal,resting_hr,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [
        id(r),
        date,
        'manual',
        6000 + Math.floor(r() * 8000),
        5000 + r() * 5000,
        300 + r() * 400,
        55 + r() * 8,
        at,
        at,
      ]);
      for (let h = 0; h < 3; h++) db.run('INSERT INTO hydration_logs (id,date,logged_at,amount_ml,beverage,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', [id(r), date, at + h * 3 * 3600_000, 500, 'water', at, at]);
    }
  });
  return { workouts, exerciseLogs, sets, foodEntries, days };
}
