/**
 * Builds draft exercises for the active workout from the library, the user's per-exercise
 * preferences, the template (if any), previous performance (same machine → same gym →
 * anywhere), saved equipment settings and the progression engine.
 */
import { uuid } from '@/core/ids';
import { suggestProgression, type ProgressionMethod } from '@/core/training/progression';
import { recommendRest } from '@/core/training/rest';
import type { LoadType } from '@/core/types';
import { KG_PER_LB } from '@/core/units';
import { emptyDraft, newSet, type DraftExercise, type DraftSet, type PreviousSnapshot, type WorkoutDraft } from '@/core/workout';
import { latestWeightKg } from '@/db/repos/body';
import { getEffectiveExercise } from '@/db/repos/exercises';
import { getEquipment, getEquipmentSettings, machineSettings, type Equipment } from '@/db/repos/gyms';
import { exerciseHistory, previousPerformance, type PreviousPerformance } from '@/db/repos/sessions';
import { getActiveGoal, getPreferences, type Preferences } from '@/db/repos/settings';
import { getTemplate, type TemplateExercise } from '@/db/repos/templates';

export interface BuildContext {
  gymId: string | null;
  prefs: Preferences;
  readiness?: number | null;
  deload?: boolean;
}

/** Smallest practical load jump for a load type in the user's unit (kg). */
export function defaultIncrementFor(loadType: LoadType, unit: 'kg' | 'lb'): number {
  if (loadType === 'stack' || loadType === 'assisted') return unit === 'kg' ? 5 : 10 * KG_PER_LB;
  if (loadType === 'per_dumbbell') return unit === 'kg' ? 2 : 5 * KG_PER_LB;
  return unit === 'kg' ? 2.5 : 5 * KG_PER_LB;
}

/** Snapshot of the previous performance for the draft (display, one-tap defaults). */
export function previousSnapshot(prev: PreviousPerformance | null): PreviousSnapshot | null {
  if (!prev) return null;
  return {
    at: prev.performedAt,
    sessionName: prev.sessionName,
    match: prev.match,
    equipmentId: prev.log.equipment_id,
    sets: prev.sets.map((s) => ({
      setType: s.set_type,
      weightKg: s.weight_kg,
      reps: s.reps,
      rir: s.rir,
      rpe: s.rpe,
      durationSec: s.duration_sec,
      distanceM: s.distance_m,
      leftReps: s.left_reps ?? null,
      rightReps: s.right_reps ?? null,
    })),
  };
}

/** A machine is usable at a gym if it exists, isn't deleted and belongs to that gym (or to no gym). */
function usableEquipment(id: string | null | undefined, gymId: string | null): Equipment | null {
  if (!id) return null;
  const e = getEquipment(id) as (Equipment & { deleted_at?: number | null }) | null;
  if (!e || e.deleted_at) return null;
  return e.gym_id == null || e.gym_id === gymId ? e : null;
}

export interface BuildOptions {
  /** Use this machine (null = none); otherwise the one last used for this exercise at the gym. */
  equipmentId?: string | null;
  /** Only history before this time (editing a past workout). */
  before?: number;
}

export function buildDraftExercise(exerciseId: string, ctx: BuildContext, tpl?: TemplateExercise | null, opts: BuildOptions = {}): DraftExercise | null {
  const ex = getEffectiveExercise(exerciseId);
  if (!ex) return null;
  const p = ex.prefs;
  const loadType = tpl?.loadType ?? p?.load_type ?? ex.loadType;
  const repMin = tpl?.repMin ?? p?.rep_min ?? ex.repMin;
  const repMax = tpl?.repMax ?? p?.rep_max ?? ex.repMax;
  const targetRir = tpl?.targetRir ?? p?.target_rir ?? null;
  const method = (tpl?.progression as ProgressionMethod | null) ?? p?.progression ?? 'double';

  // Machine: explicit → saved for this exercise at this gym → the one used here last time.
  const saved = getEquipmentSettings(exerciseId, ctx.gymId);
  const gymPrev = ctx.gymId ? previousPerformance(exerciseId, ctx.gymId, opts.before) : null;
  const lastHere = gymPrev?.match === 'gym' ? gymPrev.log.equipment_id : null;
  // A machine chosen in the saved workout wins when it's usable at this gym.
  const planned = opts.equipmentId === undefined ? usableEquipment(tpl?.equipmentId, ctx.gymId) : null;
  const equipment = planned ?? usableEquipment(opts.equipmentId !== undefined ? opts.equipmentId : (saved?.equipment_id ?? lastHere), ctx.gymId);
  const equipmentId = equipment?.id ?? null;
  const incrementKg = equipment?.increment_kg ?? p?.increment_kg ?? defaultIncrementFor(loadType, ctx.prefs.unit_weight);

  const prev = previousPerformance(exerciseId, ctx.gymId, opts.before, equipmentId);
  // Setup: this machine's last setup → saved setup for this gym → previous session here.
  const sameSetup = prev && prev.match !== 'other_gym' && prev.match !== 'other_machine';
  const settings = (equipmentId ? machineSettings(exerciseId, equipmentId, ctx.gymId) : null) ?? (saved && (!equipmentId || !saved.equipment_id) ? saved.values : null) ?? (sameSetup ? prev.settings : null) ?? {};

  const goal = getActiveGoal()?.type ?? null;
  const restRec = recommendRest({
    setType: 'normal',
    mechanic: ex.mechanic,
    repMax,
    category: ex.category,
    goal,
    customSec: tpl?.restSec ?? p?.rest_sec ?? null,
    defaultSec: ctx.prefs.default_rest_sec,
    warmupSec: ctx.prefs.warmup_rest_sec,
    strategy: ctx.prefs.rest_strategy,
  });

  // Set list: template → previous session's structure → 3 working sets.
  let sets: DraftSet[];
  if (tpl?.sets.length) {
    sets = tpl.sets.map((s) =>
      newSet({
        setType: s.setType,
        targetReps: s.targetReps,
        targetWeightKg: s.targetWeightKg,
        durationSec: null,
        targetRepMin: s.repMin ?? null,
        targetRepMax: s.repMax ?? null,
        targetRir: s.targetRir ?? null,
        targetRpe: s.targetRpe ?? null,
      }),
    );
  } else if (prev?.sets.length) {
    sets = prev.sets.map((s) => newSet({ setType: s.set_type, side: s.side }));
  } else {
    sets = [newSet(), newSet(), newSet()];
  }

  const working = sets.filter((s) => s.setType !== 'warmup').length;
  let suggestion: DraftExercise['suggestion'] = null;
  if (ex.metric === 'weight_reps' && method !== 'manual') {
    const s = suggestProgression({
      method,
      repMin,
      repMax,
      targetRir,
      incrementKg,
      history: exerciseHistory(exerciseId, 6, ctx.gymId, equipmentId, opts.before).filter((h) => h.sets.some((x) => x.completed)),
      plannedSets: working,
      readiness: ctx.readiness ?? null,
      deload: ctx.deload,
      loadType,
      // Same load rules as analytics/PRs: bodyweight for bodyweight-based types, and the
      // machine's base weight (else the bar for a barbell) for plates-per-side.
      bodyweightKg: loadType === 'bodyweight_added' || loadType === 'assisted' || loadType === 'none' ? latestWeightKg() : null,
      baseWeightKg: loadType === 'per_side' ? (equipment?.base_weight_kg ?? (ex.equipment === 'barbell' ? ctx.prefs.bar_weight_kg : 0)) : null,
    });
    if (s.action !== 'none') suggestion = { weightKg: s.weightKg, targetReps: s.targetReps, reason: s.reason, action: s.action };
  }

  // Targets: warm-ups copy the previous session's warm-ups; working sets use the suggestion.
  // Anything left empty falls back to the previous session when completed (see setDefaults).
  const prevWarm = prev?.sets.filter((s) => s.set_type === 'warmup') ?? [];
  let wi = 0;
  for (const s of sets) {
    if (s.setType === 'warmup') {
      const pw = prevWarm[wi++];
      s.targetWeightKg ??= pw?.weight_kg ?? null;
      s.targetReps ??= pw?.reps ?? null;
    } else if (suggestion) {
      s.targetWeightKg ??= suggestion.weightKg;
      // A set with its own planned range keeps the suggestion inside that range.
      const lo = s.targetRepMin ?? null;
      const hi = s.targetRepMax ?? null;
      const r = suggestion.targetReps;
      s.targetReps ??= r == null ? null : Math.min(hi ?? r, Math.max(lo ?? r, r));
    }
  }

  const previous = previousSnapshot(prev);
  return {
    id: uuid(),
    exerciseId,
    name: ex.name,
    loadType,
    metric: ex.metric,
    unilateral: ex.unilateral || !!tpl?.unilateral,
    mechanic: ex.mechanic,
    category: ex.category,
    supersetGroup: tpl?.supersetGroup ?? null,
    restSec: restRec.seconds,
    warmupRestSec: p?.warmup_rest_sec ?? ctx.prefs.warmup_rest_sec,
    customRest: (tpl?.restSec ?? p?.rest_sec) != null,
    repMin,
    repMax,
    targetRir,
    equipmentId,
    equipmentName: equipment?.name ?? null,
    incrementKg,
    settings,
    notes: tpl?.notes ?? null,
    tempo: tpl?.tempo ?? null,
    targetRpe: tpl?.targetRpe ?? null,
    sets,
    suggestion,
    previous,
    // Logged per side last time → keep doing so.
    splitSides: ex.unilateral && !!previous?.sets.some((s) => s.leftReps != null || s.rightReps != null),
  };
}

/**
 * Re-points an exercise at another machine (null = none, undefined = the one last used at the
 * gym): previous numbers, progression, increment and saved setup follow the machine. Logged
 * sets are kept; planned targets refresh.
 */
export function withEquipment(e: DraftExercise, equipmentId: string | null | undefined, ctx: BuildContext, before?: number): DraftExercise {
  const b = buildDraftExercise(e.exerciseId, ctx, null, { equipmentId, before });
  if (!b) return e;
  const sets = e.sets.map((s) => (s.completed || s.setType === 'warmup' ? s : { ...s, targetWeightKg: b.suggestion?.weightKg ?? null, targetReps: b.suggestion?.targetReps ?? s.targetReps }));
  return { ...e, equipmentId: b.equipmentId, equipmentName: b.equipmentName, incrementKg: b.incrementKg, settings: b.settings, previous: b.previous, suggestion: b.suggestion, sets };
}

/** Refreshes every exercise's previous-performance snapshot (older drafts, gym changes, edits). */
export function withPrevious(d: WorkoutDraft, opts: { before?: number } = {}): WorkoutDraft {
  return {
    ...d,
    exercises: d.exercises.map((e) => {
      const equipment = usableEquipment(e.equipmentId, d.gymId);
      return { ...e, equipmentName: equipment?.name ?? null, previous: previousSnapshot(previousPerformance(e.exerciseId, d.gymId, opts.before ?? d.startedAt, equipment?.id ?? null)) };
    }),
  };
}

export function draftFromTemplate(templateId: string, ctx: Omit<BuildContext, 'prefs'> & { prefs?: Preferences }): WorkoutDraft | null {
  const t = getTemplate(templateId);
  if (!t) return null;
  const prefs = ctx.prefs ?? getPreferences();
  const d = emptyDraft(t.name);
  d.templateId = t.id;
  d.gymId = ctx.gymId;
  d.isDeload = !!ctx.deload;
  d.notes = null;
  for (const te of t.exercises) {
    const e = buildDraftExercise(te.exerciseId, { ...ctx, prefs }, te);
    if (e) d.exercises.push(e);
  }
  return d;
}

/** Context for the current moment (active gym, preferences). */
export function currentBuildContext(extra: Partial<BuildContext> = {}): BuildContext {
  const prefs = getPreferences();
  return { gymId: prefs.active_gym_id, prefs, ...extra };
}
