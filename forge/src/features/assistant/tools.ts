/**
 * On-device execution of the assistant's read tools. Every call re-checks the data permission
 * for its category (the server only declares allowed tools, but the phone is the authority) and
 * validates its input, since streamed tool inputs are not validated by the provider.
 * Results are compact JSON in the user's units and contain only logged data.
 */
import { TOOL_SPECS, type DataCategory } from '@shared/aiTools';

import { addDays, dayKey, formatDuration, startOfDayMs, today } from '@/core/dates';
import { weeklyRate } from '@/core/health/weight';
import { trendWeight } from '@/core/nutrition/adaptive';
import { MUSCLE_LABELS, MUSCLES } from '@/core/types';
import { fromCm, fromKg, fromM, trimNumber } from '@/core/units';
import { listMeasurements, MEASUREMENT_KINDS, MEASUREMENT_UNIT, weighIns } from '@/db/repos/body';
import { exerciseIndex, searchExercises } from '@/db/repos/exercises';
import { cardioTotals, effectiveMetric, listCardio, listCheckins, readinessFor, sleepNights } from '@/db/repos/health';
import { dailyTotals, entriesFor, searchFoodHits } from '@/db/repos/nutrition';
import { bestRecords, exerciseProgress, getSession, listSessions, muscleLastTrained, setsPerMuscle } from '@/db/repos/sessions';
import { getActiveGoal, getPreferences, type AiPermissions } from '@/db/repos/settings';
import { targetsForDay } from '@/features/nutrition/plan';

type Args = Record<string, unknown>;

export class ToolInputError extends Error {}

const int = (v: unknown, def: number, min: number, max: number) => {
  if (v == null) return def;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new ToolInputError('expected a number');
  return Math.max(min, Math.min(max, Math.round(v)));
};
const str = (v: unknown, name: string, required = true): string | undefined => {
  if (v == null || v === '') {
    if (required) throw new ToolInputError(`"${name}" is required`);
    return undefined;
  }
  if (typeof v !== 'string' || v.length > 200) throw new ToolInputError(`"${name}" must be a short string`);
  return v.trim();
};

const r1 = (v: number | null | undefined) => (v == null ? null : Number(trimNumber(v, 1)));

/** Resolves an exercise by id or best name match. */
export function resolveExercise(nameOrId: string): { id: string; name: string } | null {
  const idx = exerciseIndex();
  const byId = idx.find((e) => e.id === nameOrId);
  if (byId) return { id: byId.id, name: byId.name };
  const hit = searchExercises({ query: nameOrId, sort: 'relevance' }, idx)[0];
  return hit ? { id: hit.id, name: hit.name } : null;
}

function wu() {
  const p = getPreferences();
  return { u: p.unit_weight, du: p.unit_distance, w: (kg: number | null | undefined) => (kg == null ? null : r1(fromKg(kg, p.unit_weight))) };
}

const handlers: Record<string, (a: Args) => unknown> = {
  search_exercises(a) {
    const q = str(a.query, 'query')!;
    const limit = int(a.limit, 8, 1, 15);
    // Hidden exercises are left out, as in the app's own search; history lookups still find them.
    return searchExercises({ query: q, sort: 'relevance', excludeHidden: true })
      .slice(0, limit)
      .map((e) => ({ id: e.id, name: e.name, equipment: e.equipment, primary: e.primary, custom: !e.isBuiltin, times_logged: e.uses }));
  },

  get_training_history(a) {
    const { u, w } = wu();
    const n = int(a.days, 28, 1, 180);
    const from = addDays(today(), -n + 1);
    const filter = str(a.exercise, 'exercise', false);
    const ex = filter ? resolveExercise(filter) : null;
    if (filter && !ex) return { error: `No exercise matches "${filter}"` };
    const sessions = listSessions({ from, to: today(), limit: 60 });
    return {
      unit: u,
      window: { from, to: today() },
      workouts: sessions
        .map((s) => {
          const d = getSession(s.id);
          if (!d) return null;
          const logs = d.logs
            .filter((l) => !ex || l.exercise_id === ex.id)
            .map((l) => ({
              exercise: l.exercise_name,
              sets: l.sets.filter((x) => x.completed && x.set_type !== 'warmup').map((x) => ({ weight: w(x.weight_kg), reps: x.reps, rir: x.rir, rpe: x.rpe, type: x.set_type, seconds: x.duration_sec ?? undefined })),
            }))
            .filter((l) => l.sets.length);
          if (ex && !logs.length) return null;
          return { date: s.date, name: s.name, duration: s.duration_sec ? formatDuration(s.duration_sec) : null, exercises: logs };
        })
        .filter(Boolean),
    };
  },

  get_exercise_progress(a) {
    const { u, w } = wu();
    const ex = resolveExercise(str(a.exercise, 'exercise')!);
    if (!ex) return { error: `No exercise matches "${a.exercise}"` };
    const n = int(a.days, 180, 1, 730);
    const pts = exerciseProgress(ex.id, { fromMs: startOfDayMs(addDays(today(), -n + 1)) });
    const recs = bestRecords(ex.id);
    return {
      exercise: ex.name,
      unit: u,
      sessions: pts.map((p) => ({ date: p.date, top_set: p.topWeightKg != null ? `${w(p.topWeightKg)} × ${p.topReps}` : null, est_1rm: w(p.bestE1rm), volume: w(p.volumeKg), sets: p.sets, avg_rir: r1(p.avgRir) })),
      records: Object.fromEntries(Object.entries(recs).map(([k, r]) => [k, { value: k.includes('reps') ? r!.reps : w(r!.value), date: dayKey(r!.achieved_at) }])),
      note: 'est_1rm is an estimate from reps and RIR (Epley), not a tested max.',
    };
  },

  get_weekly_volume() {
    const now = Date.now();
    const cur = setsPerMuscle(now - 7 * 86400000, now);
    const prev = setsPerMuscle(now - 14 * 86400000, now - 7 * 86400000);
    const last = muscleLastTrained();
    return MUSCLES.map((m) => ({ muscle: MUSCLE_LABELS[m], last_7d: r1(cur.get(m) ?? 0), prev_7d: r1(prev.get(m) ?? 0), days_since: last.has(m) ? Math.floor((now - last.get(m)!) / 86400000) : null })).filter(
      (x) => x.last_7d || x.prev_7d || x.days_since != null,
    );
  },

  get_nutrition_log(a) {
    const n = int(a.days, 7, 1, 60);
    const to = today();
    const from = addDays(to, -n + 1);
    const withEntries = a.include_entries === true;
    return {
      days: dailyTotals(from, to).map((d) => {
        const t = targetsForDay(d.date);
        return {
          date: d.date,
          logged: d.entries > 0,
          kcal: Math.round(d.kcal),
          protein: Math.round(d.protein),
          carbs: Math.round(d.carbs),
          fat: Math.round(d.fat),
          target: t ? { kcal: t.kcal, protein: t.protein, carbs: t.carbs, fat: t.fat } : null,
          entries:
            withEntries || d.date === to
              ? entriesFor(d.date).map((e) => ({
                  meal: e.meal,
                  name: e.name,
                  grams: Math.round(e.grams ?? 0) || undefined,
                  kcal: Math.round(e.nutrients.kcal),
                  protein: Math.round(e.nutrients.protein),
                  estimated: e.isEstimate || undefined,
                }))
              : undefined,
        };
      }),
      note: 'Days with logged=false had nothing logged; that does not mean nothing was eaten.',
    };
  },

  search_foods(a) {
    const q = str(a.query, 'query')!;
    const limit = int(a.limit, 6, 1, 10);
    return searchFoodHits(q, 'all', limit).map((f) => ({
      food_id: f.id,
      name: f.brand ? `${f.name} (${f.brand})` : f.name,
      source: f.source,
      per_100g: { kcal: Math.round(f.per100.kcal), protein: r1(f.per100.protein), carbs: r1(f.per100.carbs), fat: r1(f.per100.fat) },
      servings: f.servings.slice(0, 4).map((s) => ({ label: s.label, grams: r1(s.grams) })),
    }));
  },

  get_body_metrics(a) {
    const { u, w } = wu();
    const n = int(a.days, 60, 1, 365);
    const from = addDays(today(), -n + 1);
    const wi = weighIns(addDays(from, -30), today());
    const trend = trendWeight(wi);
    const goal = getActiveGoal();
    const lu = getPreferences().unit_length;
    return {
      unit: u,
      weigh_ins: wi.filter((x) => x.date >= from).map((x) => ({ date: x.date, scale: w(x.kg) })),
      trend: trend
        .filter((p) => p.date >= from)
        .filter((_, i, arr) => i % Math.max(1, Math.floor(arr.length / 30)) === 0 || i === arr.length - 1)
        .map((p) => ({ date: p.date, trend: w(p.trend) })),
      weekly_rate: w(weeklyRate(trend)),
      measurements: MEASUREMENT_KINDS.filter((k) => k !== 'weight').flatMap((k) =>
        listMeasurements(k, { from, limit: 12 }).map((m) => ({
          date: m.date,
          kind: k,
          side: m.side !== 'both' ? m.side : undefined,
          value: MEASUREMENT_UNIT[k] === 'cm' ? r1(fromCm(m.value, lu)) : r1(m.value),
          unit: MEASUREMENT_UNIT[k] === 'cm' ? lu : MEASUREMENT_UNIT[k],
        })),
      ),
      goal: goal ? { type: goal.type, target_weight: w(goal.target_weight_kg) } : null,
      note: 'trend and weekly_rate are smoothed estimates.',
    };
  },

  get_sleep_recovery(a) {
    const n = int(a.days, 14, 1, 90);
    const to = today();
    const from = addDays(to, -n + 1);
    const pr = getPreferences().health_priority;
    const rhr = effectiveMetric(from, to, 'resting_hr', pr);
    const hrv = effectiveMetric(from, to, 'hrv_ms', pr);
    const r = readinessFor(to);
    return {
      nights: sleepNights(from, to, pr).map((s) => ({ date: s.date, hours: r1(s.durationMin / 60), bed: s.bedAt ? clock(s.bedAt) : null, wake: s.wakeAt ? clock(s.wakeAt) : null, quality: s.quality ?? null })),
      resting_hr: [...rhr].map(([date, v]) => ({ date, bpm: Math.round(v.value) })),
      hrv_ms: [...hrv].map(([date, v]) => ({ date, ms: Math.round(v.value) })),
      checkins: listCheckins(from, to).map((c) => ({ date: c.date, sleep_quality: c.sleep_quality, soreness: c.soreness, stress: c.stress, energy: c.energy })),
      readiness_today: r.score == null ? null : { score: r.score, advice: r.adviceText, reasons: r.reasons },
      note: 'Readiness is an estimate for training decisions, not a medical measurement.',
    };
  },

  get_activity(a) {
    const n = int(a.days, 14, 1, 90);
    const to = today();
    const from = addDays(to, -n + 1);
    const { du } = wu();
    const steps = effectiveMetric(from, to, 'steps');
    const t = cardioTotals(from, to);
    return {
      steps: [...steps].map(([date, v]) => ({ date, steps: Math.round(v.value) })),
      cardio: listCardio({ from, to, limit: 40 }).map((c) => ({
        date: c.date,
        activity: c.activity,
        minutes: Math.round(c.duration_sec / 60),
        distance: c.distance_m ? r1(fromM(c.distance_m, du)) : null,
        kcal_est: c.kcal != null ? Math.round(c.kcal) : null,
      })),
      totals: { sessions: t.sessions, minutes: Math.round(t.minutes), distance: r1(fromM(t.distanceM, du)), distance_unit: du },
    };
  },
};

function clock(ms: number) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const CATEGORY = new Map(TOOL_SPECS.map((t) => [t.name, t.category]));

/**
 * Runs a read tool. Returns { content, isError } ready to send back as a tool result.
 * `propose_actions` is not handled here (see actions.ts).
 */
export function runReadTool(name: string, input: unknown, permissions: Partial<AiPermissions>): { content: string; isError: boolean } {
  if (!CATEGORY.has(name) || !handlers[name]) return { content: `Unknown tool "${name}"`, isError: true };
  const cat = CATEGORY.get(name) as DataCategory | null;
  if (cat && !permissions[cat]) return { content: `The user has not shared ${cat.replace('_', ' ')} data with the assistant. They can enable it in Settings → AI assistant.`, isError: true };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { content: 'INVALID_JSON: tool input must be an object', isError: true };
  try {
    const out = handlers[name](input as Args);
    const text = JSON.stringify(out);
    return { content: text.length > 50000 ? `${text.slice(0, 50000)}…(truncated — ask for a shorter window)` : text, isError: false };
  } catch (e) {
    return { content: e instanceof ToolInputError ? `Invalid input: ${e.message}` : 'The tool failed to read local data.', isError: true };
  }
}
