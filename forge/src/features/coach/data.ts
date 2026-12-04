/**
 * Gathers the user's own logs into `CoachData` for the pure coaching engine (core/coach).
 * Only reads — nothing here writes or calls the network.
 */
import { addDays, diffDays, startOfWeek, today as todayKey, type DayKey } from '@/core/dates';
import type { CoachData, CoachExercise, CoachNutrition, CoachSession } from '@/core/coach/types';
import { goalProjection } from '@/core/health/weight';
import { trendWeight } from '@/core/nutrition/adaptive';
import type { ProgressionMethod } from '@/core/training/progression';
import { plannedCompletion } from '@/core/training/stats';
import { MUSCLE_LABELS, MUSCLES, type EquipmentType } from '@/core/types';
import { averageRest, equipmentUsedAtGym, exerciseSeriesMany, muscleVolume, recentExerciseSets, trainedExercises, weeklySeries } from '@/db/repos/analytics';
import { latestWeightKg, weighIns } from '@/db/repos/body';
import { alternativesFor, getEffectiveExercise, getExercises } from '@/db/repos/exercises';
import { getEquipment, getEquipmentSettings, getGym, listEquipment } from '@/db/repos/gyms';
import { HEALTH_TABLES, readinessFor, sleepNights } from '@/db/repos/health';
import { listScheduled } from '@/db/repos/programs';
import { getActiveGoal, getPreferences, getProfile } from '@/db/repos/settings';
import { getTemplate } from '@/db/repos/templates';
import { checkinStatus, previewCheckin } from '@/features/nutrition/checkin';
import { targetsFor } from '@/features/nutrition/plan';
import { defaultIncrementFor } from '@/features/workout/build';

/** Tables whose changes can change the coach's output (for live re-rendering). */
export const COACH_TABLES = [
  'sets',
  'exercise_logs',
  'workout_sessions',
  'body_measurements',
  ...HEALTH_TABLES,
  'goals',
  'preferences',
  'profile',
  'scheduled_workouts',
  'equipment',
  'gyms',
  'nutrition_targets',
  'nutrition_checkins',
  'food_entries',
  'exercise_prefs',
  'equipment_settings',
];

const LOOKBACK_DAYS = 56;
const MUSCLE_WEEKS = 4;

const safe = <T>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

function gatherExercises(t: DayKey, unit: 'kg' | 'lb', gymId: string | null): CoachExercise[] {
  const trained = trainedExercises({ from: addDays(t, -(LOOKBACK_DAYS - 1)), to: t }, 12).filter((e) => e.metric === 'weight_reps' && (e.category ?? 'strength') === 'strength');
  const ids = trained.slice(0, 8).map((e) => e.exerciseId);
  if (!ids.length) return [];
  const recent = recentExerciseSets(ids, 8);
  const series = exerciseSeriesMany(ids, { from: addDays(t, -119), to: t });
  const rest = averageRest(ids, addDays(t, -(LOOKBACK_DAYS - 1)));
  const out: CoachExercise[] = [];
  for (const id of ids) {
    const ex = getEffectiveExercise(id);
    if (!ex) continue;
    const p = ex.prefs;
    const loadType = p?.load_type ?? ex.loadType;
    const sessions = recent.get(id) ?? [];
    // Machine stacks differ between gyms: compare only sessions from the same gym as the latest one.
    const gymKey = loadType === 'stack' ? (sessions[0]?.gymId ?? null) : undefined;
    const comparable = gymKey === undefined ? sessions : sessions.filter((s) => s.gymId === gymKey);
    const history: CoachSession[] = comparable
      .filter((s) => s.sets.some((x) => x.load_type === loadType))
      .map((s) => ({
        at: s.at,
        date: s.date,
        gymId: s.gymId,
        sets: s.sets.filter((x) => x.load_type === loadType).map((x) => ({ setType: x.set_type, weightKg: x.weight_kg, reps: x.reps, rir: x.rir, rpe: x.rpe, side: x.side, completed: true })),
      }));
    const latest = comparable[0]?.sets[0];
    const settings = safe(() => getEquipmentSettings(id, gymId ?? comparable[0]?.gymId ?? null), null);
    const machine = settings?.equipment_id ? safe(() => getEquipment(settings.equipment_id!), null) : null;
    const pts = (series.get(id) ?? []).filter((x) => x.loadType === loadType && (gymKey === undefined || x.gymId === gymKey));
    const r = rest.get(id);
    out.push({
      exerciseId: id,
      name: ex.name,
      equipment: ex.equipment,
      mechanic: ex.mechanic,
      category: ex.category,
      loadType,
      metric: ex.metric,
      repMin: p?.rep_min ?? ex.repMin,
      repMax: p?.rep_max ?? ex.repMax,
      targetRir: p?.target_rir ?? null,
      method: (p?.progression as ProgressionMethod | null) ?? 'double',
      incrementKg: p?.increment_kg ?? machine?.increment_kg ?? defaultIncrementFor(loadType, unit),
      bodyweightKg: latest?.bw ?? latestWeightKg(t),
      baseWeightKg: latest?.base ?? null,
      history,
      e1rmSeries: pts.map((x) => ({ at: x.at, value: x.bestE1rm, lowConfidence: x.e1rmLowConfidence })),
      avgRestSec: r?.avgSec ?? null,
      restSamples: r?.samples ?? 0,
      customRestSec: p?.rest_sec ?? null,
      alternatives: alternativesFor(id, 8).map((a) => ({ id: a.id, name: a.name, equipment: a.equipment })),
    });
  }
  return out;
}

function gatherNutrition(t: DayKey): CoachNutrition | null {
  if (!safe(() => targetsFor(t), null)) return null; // nutrition not set up → no card
  const prev = safe(() => previewCheckin(), { ok: false as const, reason: 'Check-in unavailable right now.' });
  if (!prev.ok) return { ok: false, reason: prev.reason };
  const st = safe(() => checkinStatus(), { due: false, pending: null });
  const r = prev.preview.result;
  return {
    ok: true,
    recommendedKcal: r.recommendedKcal,
    currentKcal: prev.preview.currentKcal,
    change: r.change,
    capped: r.capped,
    explanation: r.explanation,
    warnings: prev.preview.warnings,
    due: st.due,
    pending: !!st.pending,
    from: prev.preview.from,
    to: prev.preview.to,
  };
}

export function gatherCoachData(t: DayKey = todayKey()): CoachData {
  const prefs = getPreferences();
  const profile = getProfile();
  const goal = getActiveGoal();
  const ws = prefs.week_start;
  const weekStart = startOfWeek(t, ws);

  // This week vs last week.
  const weeks = weeklySeries({ from: addDays(weekStart, -7), to: t }, ws);
  const zero = { week: weekStart, workouts: 0, seconds: 0, volumeKg: 0, sets: 0, hardSets: 0 };
  const cur = weeks.find((w) => w.week === weekStart) ?? zero;
  const prev = weeks.find((w) => w.week === addDays(weekStart, -7)) ?? { ...zero, week: addDays(weekStart, -7) };
  const toWeek = (w: typeof cur) => ({ weekStart: w.week, workouts: w.workouts, sets: w.sets, hardSets: w.hardSets, volumeKg: w.volumeKg });

  // Plan adherence for this week.
  const scheduled = safe(() => listScheduled(weekStart, addDays(weekStart, 6)), []);
  const planDays = scheduled.map((s) => ({ date: s.date, kind: s.kind as 'workout' | 'rest' | 'cardio' | 'active_recovery', status: s.status }));
  const pc = plannedCompletion(planDays, t);
  const remaining = planDays.filter((d) => d.kind !== 'rest' && d.status === 'planned' && d.date >= t).length;
  const plan = planDays.some((d) => d.kind !== 'rest') ? { ...pc, remaining } : null;

  // Muscle volume: average per week over the last 4 weeks.
  const mFrom = addDays(t, -(MUSCLE_WEEKS * 7 - 1));
  const mv = muscleVolume({ from: mFrom, to: t });
  const muscles = MUSCLES.map((m) => ({ muscle: m, label: MUSCLE_LABELS[m], directPerWeek: (mv.get(m)?.direct ?? 0) / MUSCLE_WEEKS, secondaryPerWeek: (mv.get(m)?.secondary ?? 0) / MUSCLE_WEEKS }));
  const trainedWeeks = weeklySeries({ from: mFrom, to: t }, ws).filter((w) => w.workouts > 0).length;

  // Recovery.
  const rd = safe(() => readinessFor(t), null);
  const nights = safe(() => sleepNights(addDays(t, -7), t, prefs.health_priority), []).filter((n) => n.date >= addDays(t, -6));
  const sleepAvgMin = nights.length ? nights.reduce((a, n) => a + n.durationMin, 0) / nights.length : null;

  // Body-weight goal.
  let bodyweight: CoachData['bodyweight'] = null;
  if (goal?.target_weight_kg != null) {
    const w = weighIns(undefined, t); // full history: same trend value as the Weight screen
    const points = trendWeight(w, 0.1, t);
    const start = goal.start_weight_kg ?? points[0]?.trend ?? goal.target_weight_kg;
    bodyweight = {
      goalType: goal.type,
      startKg: start,
      targetKg: goal.target_weight_kg,
      projection: goalProjection(points, start, goal.target_weight_kg, t),
      weighInsLast14: w.filter((x) => x.date >= addDays(t, -13)).length,
    };
  }

  // Active gym and what it is known to have.
  const gymId = prefs.active_gym_id;
  const g = gymId ? safe(() => getGym(gymId), null) : null;
  let gym: CoachData['gym'] = null;
  if (g) {
    const kinds = new Set<EquipmentType>([...listEquipment(g.id).map((e) => e.kind as EquipmentType), ...equipmentUsedAtGym(g.id)]);
    gym = { id: g.id, name: g.name, available: kinds.size ? [...kinds] : null };
  }

  // Next planned workout (today or later this week) for equipment swaps.
  const upcoming = safe(() => listScheduled(t, addDays(t, 7)), []).find((s) => s.status === 'planned' && s.template_id);
  let nextWorkout: CoachData['nextWorkout'] = null;
  if (upcoming?.template_id) {
    const tpl = safe(() => getTemplate(upcoming.template_id!), null);
    if (tpl) {
      const exs = getExercises(tpl.exercises.map((e) => e.exerciseId));
      nextWorkout = {
        title: upcoming.title ?? upcoming.template_name ?? tpl.name,
        date: upcoming.date,
        exercises: tpl.exercises
          .map((e) => exs.get(e.exerciseId))
          .filter((e): e is NonNullable<typeof e> => !!e)
          .map((e) => ({ id: e.id, name: e.name, equipment: e.equipment, alternatives: alternativesFor(e.id, 10).map((a) => ({ id: a.id, name: a.name, equipment: a.equipment })) })),
      };
    }
  }

  return {
    today: t,
    unit: prefs.unit_weight,
    goal: goal?.type ?? null,
    experience: profile.experience,
    readinessScore: rd?.score ?? null,
    defaultRestSec: prefs.default_rest_sec,
    warmupRestSec: prefs.warmup_rest_sec,
    exercises: gatherExercises(t, prefs.unit_weight, gymId),
    week: { current: toWeek(cur), previous: toWeek(prev), daysElapsed: diffDays(weekStart, t) + 1, weekDays: 7 },
    plan,
    muscleWeeks: MUSCLE_WEEKS,
    trainedWeeks,
    muscles,
    recovery: {
      score: rd?.score ?? null,
      adviceText: rd?.adviceText ?? null,
      reasons: rd?.reasons ?? [],
      hasCheckin: rd?.signals.hasCheckin ?? false,
      sleepAvgMin,
      sleepNights: nights.length,
      sleepGoalMin: prefs.sleep_goal_min,
      recentHardSets: rd?.signals.recentHardSets ?? 0,
      baselineHardSets: rd?.signals.baselineHardSets ?? 0,
      loadRatio: rd?.signals.loadRatio ?? null,
    },
    bodyweight,
    nutrition: gatherNutrition(t),
    gym,
    nextWorkout,
  };
}
