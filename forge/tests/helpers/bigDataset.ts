/**
 * Deterministic multi-year training history for performance checks: ~4 years, ~830 workouts,
 * ~20k sets, ~600 weigh-ins, two gyms, one program, four templates. Inserted with plain SQL in
 * one transaction (fast), using real library exercise ids so muscles/families resolve.
 */
import { addDays, dayKey, startOfDayMs, type DayKey } from '@/core/dates';
import { db } from '@/db/driver';

const TEMPLATES: { id: string; name: string; exercises: [string, number, number][] }[] = [
  // [exercise id, start working weight kg, reps]
  {
    id: 'tpl-push',
    name: 'Push',
    exercises: [
      ['bench-press-barbell', 70, 6],
      ['incline-press-dumbbell', 22, 10],
      ['chest-fly-cable', 15, 12],
      ['lateral-raise-dumbbell', 8, 14],
      ['triceps-pushdown-rope', 20, 12],
      ['dip-weighted', 5, 8],
    ],
  },
  {
    id: 'tpl-pull',
    name: 'Pull',
    exercises: [
      ['deadlift-barbell', 110, 5],
      ['lat-pulldown-wide-grip', 55, 10],
      ['pull-up', 0, 8],
      ['face-pull-cable', 20, 15],
      ['biceps-curl-dumbbell-alternating', 12, 10],
      ['pull-up-assisted-machine', 25, 10],
    ],
  },
  {
    id: 'tpl-legs',
    name: 'Legs',
    exercises: [
      ['back-squat-barbell', 90, 6],
      ['leg-press-45-degree', 60, 10],
      ['romanian-deadlift-barbell', 80, 8],
      ['leg-curl-seated', 40, 12],
      ['split-squat-dumbbell', 14, 10],
      ['leg-extension', 45, 12],
    ],
  },
  {
    id: 'tpl-upper',
    name: 'Upper',
    exercises: [
      ['incline-press-barbell', 60, 8],
      ['lat-pulldown-close-grip', 55, 10],
      ['shoulder-press-dumbbell', 20, 10],
      ['chest-fly-pec-deck', 40, 12],
      ['hammer-curl-dumbbell', 14, 10],
      ['lateral-raise-cable-single-arm', 7, 15],
    ],
  },
];

/** Tiny deterministic PRNG so every run builds the same data. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface BigDatasetInfo {
  sessions: number;
  sets: number;
  weighIns: number;
  from: DayKey;
  to: DayKey;
}

export function buildBigDataset(to: DayKey, years = 4): BigDatasetInfo {
  const d = db();
  const r = rng(42);
  const from = addDays(to, -Math.round(365.25 * years));
  const t0 = Date.now();
  let sessions = 0;
  let sets = 0;
  let weighIns = 0;
  const exists = new Set(d.all<{ id: string }>('SELECT id FROM exercises').map((x) => x.id));
  const meta = new Map(d.all<{ id: string; name: string; load_type: string; metric: string }>('SELECT id, name, load_type, metric FROM exercises').map((x) => [x.id, x]));
  d.tx(() => {
    d.run(`INSERT INTO gyms (id, name, is_default, created_at, updated_at) VALUES ('gym-a','Main gym',1,?,?), ('gym-b','Hotel gym',0,?,?)`, [t0, t0, t0, t0]);
    d.run(`INSERT INTO programs (id, name, status, created_at, updated_at) VALUES ('prog-1','PPL block','active',?,?)`, [t0, t0]);
    for (const t of TEMPLATES) d.run(`INSERT INTO workout_templates (id, name, created_at, updated_at) VALUES (?,?,?,?)`, [t.id, t.name, t0, t0]);
    let bw = 82;
    let ti = 0;
    for (let day = from, i = 0; day <= to; day = addDays(day, 1), i++) {
      // Weigh-ins on ~3 mornings a week.
      if (r() < 0.43) {
        bw += (r() - 0.52) * 0.3;
        d.run(`INSERT INTO body_measurements (id, date, measured_at, kind, value, created_at, updated_at) VALUES (?,?,?,?,?,?,?)`, [
          `bw-${day}`,
          day,
          startOfDayMs(day) + 7 * 3600000,
          'weight',
          Math.round(bw * 10) / 10,
          t0,
          t0,
        ]);
        weighIns++;
      }
      // ~4 workouts a week.
      if (r() > 0.57) continue;
      const tpl = TEMPLATES[ti++ % TEMPLATES.length];
      const start = startOfDayMs(day) + 17 * 3600000 + Math.floor(r() * 3) * 3600000;
      const sid = `s-${day}`;
      const progress = 1 + (i / 1461) * 0.25; // ~25% stronger over four years
      const gym = r() < 0.9 ? 'gym-a' : 'gym-b';
      d.run(`INSERT INTO workout_sessions (id,name,template_id,program_id,gym_id,started_at,ended_at,duration_sec,date,bodyweight_kg,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
        sid,
        tpl.name,
        tpl.id,
        i > 700 ? 'prog-1' : null,
        gym,
        start,
        start + 3900000,
        3900,
        dayKey(start),
        r() < 0.2 ? Math.round(bw * 10) / 10 : null,
        'app',
        t0,
        t0,
      ]);
      sessions++;
      let at = start;
      tpl.exercises.forEach(([exId, w0, reps], pos) => {
        if (!exists.has(exId)) throw new Error(`dataset exercise missing from library: ${exId}`);
        const m = meta.get(exId)!;
        const lid = `${sid}-${pos}`;
        d.run(`INSERT INTO exercise_logs (id,session_id,exercise_id,exercise_name,position,load_type,metric,gym_id,performed_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [
          lid,
          sid,
          exId,
          m.name,
          pos,
          m.load_type,
          m.metric,
          gym,
          at,
          t0,
          t0,
        ]);
        const n = pos === 0 ? 5 : 4; // first lift: 1 warm-up + 4 working sets
        for (let k = 0; k < n; k++) {
          at += 150000;
          const warm = pos === 0 && k === 0;
          const w = m.load_type === 'none' ? null : Math.round((warm ? w0 * 0.6 : w0 * progress * (m.load_type === 'assisted' ? 1 / progress / progress : 1)) * 2) / 2;
          const rr = Math.max(1, reps + Math.round((r() - 0.5) * 3) - (k > 1 ? 1 : 0));
          d.run(
            `INSERT INTO sets (id,exercise_log_id,session_id,exercise_id,position,set_type,weight_kg,reps,rir,side,completed,completed_at,rest_sec,performed_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [`${lid}-${k}`, lid, sid, exId, k, warm ? 'warmup' : 'normal', w, rr, warm ? null : r() < 0.5 ? Math.floor(r() * 4) : null, 'both', 1, at, warm ? 90 : 100 + Math.floor(r() * 120), at, t0, t0],
          );
          sets++;
        }
      });
    }
  });
  return { sessions, sets, weighIns, from, to };
}
