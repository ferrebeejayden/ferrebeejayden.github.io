/**
 * Gathers the user's own logs into `CoachData` for the pure coaching engine (core/coach).
 * Only reads — nothing here writes or calls the network.
 */
import { addDays, diffDays, startOfWeek, today as todayKey, type DayKey } from '@/core/dates';
import type { CoachData, CoachExercise, CoachNutrition, CoachRecentMuscle, CoachSession } from '@/core/coach/types';
import { goalProjection } from '@/core/health/weight';
import { roleWeight } from '@/core/training/contribution';
import type { ProgressionMethod } from '@/core/training/progression';
import { plannedCompletion } from '@/core/training/stats';
import { MUSCLE_LABELS, type EquipmentType, type MuscleId } from '@/core/types';
import { averageRest, equipmentUsedAtGym, exerciseLogNotes, exerciseSeriesMany, muscleSetsByDay, plannedWorkoutDays, recentExerciseSets, trainedExercises, weeklySeries } from '@/db/repos/analytics';
import { latestWeightKg, weighIns, weightTrendThrough } from '@/db/repos/body';
import { alternativesFor, getEffectiveExercise, getExercises } from '@/db/repos/exercises';
import { getEquipment, getEquipmentSettings, getGym, gymUnavailableEquipment, listEquipment } from '@/db/repos/gyms';
import { HEALTH_TABLES, readinessFor, sleepNights } from '@/db/repos/health';
import { listScheduled } from '@/db/repos/programs';
import { getActiveGoal, getPreferences, getProfile } from '@/db/repos/settings';
import { getTemplate } from '@/db/repos/templates';
import { classifyPlanned } from '@/features/analytics/adherence';
import { muscleWeekRows, UNDER_TRAINED_WEEKS } from '@/features/analytics/underTrained';
import { getNutritionPrefs, latestCheckin } from '@/db/repos/nutrition';
import { checkinStatus } from '@/features/nutrition/checkin';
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
/** Planned days the missed-weekday rule looks at (6 whole weeks before today). */
const PLAN_LOOKBACK_DAYS = 42;

const safe = <T>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

/** Library categories that get next-session targets: lifts, bodyweight skills, carries (not cardio, stretching or rehab). */
const COACHED_CATEGORIES: ReadonlySet<string> = new Set(['strength', 'calisthenics', 'strongman']);

function gatherExercises(t: DayKey, unit: 'kg' | 'lb', gymId: string | null): CoachExercise[] {
  // Every way of logging counts (weight × reps, reps only, time, distance): the rules pick the
  // method with methodFor(), as the workout screen does.
  const trained = trainedExercises({ from: addDays(t, -(LOOKBACK_DAYS - 1)), to: t }, 12).filter((e) => COACHED_CATEGORIES.has(e.category ?? 'strength'));
  const ids = trained.slice(0, 8).map((e) => e.exerciseId);
  if (!ids.length) return [];
  const recent = recentExerciseSets(ids, 8);
  // Pain notes hold progression, as on the workout screen.
  const notes = exerciseLogNotes([...new Set([...recent.values()].flatMap((list) => list.flatMap((s) => s.sets.map((x) => x.log_id))))]);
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
      .map((s) => {
        const sets = s.sets.filter((x) => x.load_type === loadType);
        return {
          at: s.at,
          date: s.date,
          gymId: s.gymId,
          notes: notes.logs.get(sets[0]?.log_id ?? '') ?? null,
          sets: sets.map((x) => ({
            setType: x.set_type,
            weightKg: x.weight_kg,
            reps: x.reps,
            rir: x.rir,
            rpe: x.rpe,
            side: x.side,
            completed: true,
            durationSec: x.duration_sec,
            distanceM: x.distance_m,
            notes: notes.sets.get(x.set_id) ?? null,
          })),
        };
      });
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
      standingNotes: p?.notes ?? null,
      incrementKg: p?.increment_kg ?? machine?.increment_kg ?? defaultIncrementFor(loadType, unit),
      bodyweightKg: latest?.bw ?? latestWeightKg(t),
      baseWeightKg: latest?.base ?? null,
      history,
      e1rmSeries: pts.map((x) => ({ at: x.at, value: x.bestE1rm, lowConfidence: x.e1rmLowConfidence })),
      avgRestSec: r?.avgSec ?? null,
      restSamples: r?.samples ?? 0,
      customRestSec: p?.rest_sec ?? null,
      // Ranked by the substitution engine (close matches first), without hidden exercises or
      // equipment marked unavailable at the gym.
      alternatives: alternativesFor(id, 8, gymId).map((a) => ({ id: a.id, name: a.name, equipment: a.equipment })),
    });
  }
  return out;
}

/** Hard sets per muscle in the last 7 days (today included), with the exercises behind them. */
export function gatherRecentMuscles(t: DayKey): CoachRecentMuscle[] {
  const rows = muscleSetsByDay({ from: addDays(t, -6), to: t });
  if (!rows.length) return [];
  const byMuscle = new Map<MuscleId, { direct: number; secondary: number; ex: Map<string, number> }>();
  for (const r of rows) {
    const m = byMuscle.get(r.muscle) ?? { direct: 0, secondary: 0, ex: new Map<string, number>() };
    const direct = r.role === 'primary';
    if (direct) m.direct += r.sets;
    else m.secondary += r.sets;
    m.ex.set(r.exerciseId, (m.ex.get(r.exerciseId) ?? 0) + r.sets * roleWeight(r.role));
    byMuscle.set(r.muscle, m);
  }
  const names = getExercises([...new Set(rows.map((r) => r.exerciseId))]);
  return [...byMuscle].map(([muscle, m]) => ({
    muscle,
    label: MUSCLE_LABELS[muscle],
    direct: m.direct,
    secondary: m.secondary,
    exercises: [...m.ex]
      .map(([id, sets]) => ({ id, name: names.get(id)?.name ?? 'Exercise', sets }))
      .sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name)),
  }));
}

/** Planned workout days of the last 6 weeks (and today), classified done / missed / moved / break. */
export function gatherPlannedDays(t: DayKey, breaks: readonly { from: DayKey; to: DayKey | null }[]) {
  return classifyPlanned(safe(() => plannedWorkoutDays(addDays(t, -PLAN_LOOKBACK_DAYS), t), []), t, breaks);
}

/**
 * The coach shows the last check-in result between check-ins instead of re-running it every day
 * (audit NC-9): a pending check-in, else the last applied or skipped one, with whether a new one
 * is due. Nothing when nutrition coaching is turned off.
 */
function gatherNutrition(t: DayKey): CoachNutrition | null {
  if (!safe(() => targetsFor(t), null)) return null; // nutrition not set up → no card
  if (!safe(() => getNutritionPrefs().coaching, true)) return null;
  const st = safe(() => checkinStatus(), { due: false, pending: null });
  const last = st.pending ?? safe(() => latestCheckin(), null);
  if (!last || last.recommendedKcal == null || last.previousKcal == null)
    return { ok: false, reason: st.due ? 'Your first weekly check-in is ready in Nutrition.' : 'Your first weekly check-in appears after 7 days of logging.' };
  return {
    ok: true,
    recommendedKcal: last.recommendedKcal,
    currentKcal: last.previousKcal,
    change: last.recommendedKcal - last.previousKcal,
    capped: false,
    explanation: last.explanation,
    warnings: [],
    due: st.due,
    pending: !!st.pending,
    from: last.weekStart,
    to: last.weekEnd,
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

  // Muscle volume: average per week over the last 4 weeks, and days since a direct set — the same
  // rows Progress and the muscle map use for under-trained muscles.
  const { muscles, trainedWeeks } = muscleWeekRows(t, { weekStart: ws });

  // Recovery.
  const rd = safe(() => readinessFor(t), null);
  const nights = safe(() => sleepNights(addDays(t, -7), t, prefs.health_priority), []).filter((n) => n.date >= addDays(t, -6));
  const sleepAvgMin = nights.length ? nights.reduce((a, n) => a + n.durationMin, 0) / nights.length : null;

  // Body-weight goal.
  let bodyweight: CoachData['bodyweight'] = null;
  if (goal?.target_weight_kg != null) {
    const w = weighIns(undefined, t); // full history: same trend value as the Weight screen
    const points = weightTrendThrough(t);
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
    // Equipment marked "Not available here" is left out even if it was used there before.
    const unavailable = new Set(gymUnavailableEquipment(g.id));
    const kinds = new Set<EquipmentType>([...listEquipment(g.id).map((e) => e.kind as EquipmentType), ...equipmentUsedAtGym(g.id)].filter((k) => !unavailable.has(k)));
    gym = { id: g.id, name: g.name, available: kinds.size ? [...kinds] : null };
  }

  // Next planned workout (today or later this week) for equipment swaps.
  const upcoming = safe(() => listScheduled(t, addDays(t, 7)), []).find((s) => s.status === 'planned' && s.template_id);
  let nextWorkout: CoachData['nextWorkout'] = null;
  if (upcoming?.template_id) {
    const tpl = safe(() => getTemplate(upcoming.template_id!), null);
    if (tpl) {
      const exs = getExercises(tpl.exercises.map((e) => e.exerciseId));
      // Swaps are only suggested for equipment the gym doesn't have (substitutionAdvice), so only
      // those exercises need ranked alternatives; ranking every exercise cost ~0.1 s on Progress.
      const have = gym?.available ? new Set<EquipmentType>([...gym.available, 'bodyweight']) : null;
      const needsSwap = (equipment: EquipmentType) => !!have && !have.has(equipment);
      nextWorkout = {
        title: upcoming.title ?? upcoming.template_name ?? tpl.name,
        date: upcoming.date,
        exercises: tpl.exercises
          .map((e) => exs.get(e.exerciseId))
          .filter((e): e is NonNullable<typeof e> => !!e)
          .map((e) => ({
            id: e.id,
            name: e.name,
            equipment: e.equipment,
            alternatives: needsSwap(e.equipment) ? alternativesFor(e.id, 10, gymId).map((a) => ({ id: a.id, name: a.name, equipment: a.equipment })) : [],
          })),
      };
    }
  }

  return {
    today: t,
    unit: prefs.unit_weight,
    distanceUnit: prefs.unit_distance,
    goal: goal?.type ?? null,
    experience: profile.experience,
    readinessScore: rd?.score ?? null,
    defaultRestSec: prefs.default_rest_sec,
    warmupRestSec: prefs.warmup_rest_sec,
    exercises: gatherExercises(t, prefs.unit_weight, gymId),
    week: { current: toWeek(cur), previous: toWeek(prev), daysElapsed: diffDays(weekStart, t) + 1, weekDays: 7 },
    plan,
    muscleWeeks: UNDER_TRAINED_WEEKS,
    trainedWeeks,
    muscles,
    recentMuscles: safe(() => gatherRecentMuscles(t), []),
    plannedDays: gatherPlannedDays(t, prefs.progression.breaks),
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
