/**
 * Builds draft exercises for the active workout from the library, the user's per-exercise
 * preferences, the template (if any), previous performance (same machine → same gym →
 * anywhere), saved equipment settings and the progression engine.
 *
 * The progression suggestion and the sets agree: a suggestion that keeps or lowers the load
 * ("keep 24 kg, try for 9") is today's target, so the rows and the dock show it (core/workout
 * plannedTarget). One that adds load waits for "Use" (applySuggestion); until then the sets keep
 * last time's numbers (or what the saved workout planned). Nothing here raises a weight by itself.
 */
import { uuid } from '@/core/ids';
import { addsLoad, methodFor, suggestProgression, type ProgressionMethod } from '@/core/training/progression';
import { isMachineLoad } from '@/core/training/prs';
import { recommendRest } from '@/core/training/rest';
import type { LoadType } from '@/core/types';
import { KG_PER_LB } from '@/core/units';
import { emptyDraft, newSet, type DraftExercise, type DraftSet, type PreviousSnapshot, type WorkoutDraft } from '@/core/workout';
import { latestWeightKg } from '@/db/repos/body';
import { getEffectiveExercise } from '@/db/repos/exercises';
import { getEquipment, getEquipmentSettings, machineSettings, type Equipment } from '@/db/repos/gyms';
import { readinessHoldsProgression, todayReadiness } from '@/db/repos/health';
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

/** The machine and setup a workout starts an exercise with (see exerciseSetup). */
export interface ExerciseSetup {
  equipment: Equipment | null;
  /** Seat, pad, cable height… as the workout fills them in. */
  values: Record<string, string>;
  /** The person's own setup note for the exercise at this gym (equipment_settings.notes). */
  notes: string | null;
  /** Previous performance on that machine (same gym → anywhere). */
  prev: PreviousPerformance | null;
}

/**
 * The machine and setup a workout at `gymId` starts an exercise with. Machine: the one planned
 * in the saved workout when it is at this gym (`planned`), else the one saved or last used for
 * the exercise here (`opts.equipmentId` picks one instead; null = none). Setup: that machine's
 * last setup, else the setup saved for this gym, else the previous session's here. The builder's
 * Setup tab shows and saves exactly this, so what is typed there is what the workout shows.
 */
export function exerciseSetup(exerciseId: string, gymId: string | null, planned?: string | null, opts: BuildOptions = {}): ExerciseSetup {
  // Machine: explicit → saved for this exercise at this gym → the one used here last time.
  const saved = getEquipmentSettings(exerciseId, gymId);
  const gymPrev = gymId ? previousPerformance(exerciseId, gymId, opts.before) : null;
  const lastHere = gymPrev?.match === 'gym' ? gymPrev.log.equipment_id : null;
  // A machine chosen in the saved workout wins when it's usable at this gym.
  const plannedHere = opts.equipmentId === undefined ? usableEquipment(planned, gymId) : null;
  const equipment = plannedHere ?? usableEquipment(opts.equipmentId !== undefined ? opts.equipmentId : (saved?.equipment_id ?? lastHere), gymId);
  const equipmentId = equipment?.id ?? null;
  const prev = previousPerformance(exerciseId, gymId, opts.before, equipmentId);
  // Setup: this machine's last setup → saved setup for this gym → previous session here.
  const sameSetup = prev && prev.match !== 'other_gym' && prev.match !== 'other_machine';
  const values = (equipmentId ? machineSettings(exerciseId, equipmentId, gymId) : null) ?? (saved && (!equipmentId || !saved.equipment_id) ? saved.values : null) ?? (sameSetup ? prev.settings : null) ?? {};
  return { equipment, values, notes: saved?.notes?.trim() || null, prev };
}

export function buildDraftExercise(exerciseId: string, ctx: BuildContext, tpl?: TemplateExercise | null, opts: BuildOptions = {}): DraftExercise | null {
  const ex = getEffectiveExercise(exerciseId);
  if (!ex) return null;
  const p = ex.prefs;
  const loadType = tpl?.loadType ?? p?.load_type ?? ex.loadType;
  const repMin = tpl?.repMin ?? p?.rep_min ?? ex.repMin;
  const repMax = tpl?.repMax ?? p?.rep_max ?? ex.repMax;
  const targetRir = tpl?.targetRir ?? p?.target_rir ?? null;
  const method = methodFor((tpl?.progression as ProgressionMethod | null) ?? p?.progression ?? 'double', ex.metric, loadType);

  const setup = exerciseSetup(exerciseId, ctx.gymId, tpl?.equipmentId, opts);
  const { equipment, prev, values: settings } = setup;
  const equipmentId = equipment?.id ?? null;
  const incrementKg = equipment?.increment_kg ?? p?.increment_kg ?? defaultIncrementFor(loadType, ctx.prefs.unit_weight);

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
        targetDurationSec: s.targetDurationSec ?? null,
        targetDistanceM: s.targetDistanceM ?? null,
      }),
    );
  } else if (prev?.sets.length) {
    sets = prev.sets.map((s) => newSet({ setType: s.set_type, side: s.side }));
  } else {
    sets = [newSet(), newSet(), newSet()];
  }

  const working = sets.filter((s) => s.setType !== 'warmup').length;
  let suggestion: DraftExercise['suggestion'] = null;
  if (method !== 'manual') {
    // Only sessions logged the same way (a per-side top weight isn't comparable with a total),
    // and for machines and cables only this machine or this gym (another one's numbers differ).
    const history = exerciseHistory(exerciseId, 6, ctx.gymId, equipmentId, opts.before, loadType, { machineLoad: isMachineLoad(loadType, ex.equipment) }).filter((h) => h.sets.some((x) => x.completed));
    const s = suggestProgression({
      method,
      repMin,
      repMax,
      targetRir,
      incrementKg,
      history,
      plannedSets: working,
      readiness: ctx.readiness ?? null,
      deload: ctx.deload,
      loadType,
      metric: ex.metric,
      mechanic: ex.mechanic,
      category: ex.category,
      standingNotes: tpl?.notes ?? p?.notes ?? null,
      // Same load rules as analytics/PRs: bodyweight for bodyweight-based types, and the
      // machine's base weight (else the bar for a barbell) for plates-per-side.
      bodyweightKg: loadType === 'bodyweight_added' || loadType === 'assisted' || loadType === 'none' ? latestWeightKg() : null,
      baseWeightKg: loadType === 'per_side' ? (equipment?.base_weight_kg ?? (ex.equipment === 'barbell' ? ctx.prefs.bar_weight_kg : 0)) : null,
    });
    if (s.action !== 'none')
      suggestion = {
        weightKg: s.weightKg,
        targetReps: s.targetReps,
        reason: s.reason,
        action: s.action,
        durationSec: s.durationSec ?? null,
        distanceM: s.distanceM ?? null,
        hold: s.hold ?? null,
        alternatives: !!s.alternatives,
        method: s.method,
        optIn: addsLoad({ history, loadType }, s),
      };
  }

  // Targets: warm-ups copy the previous session's warm-ups. Working sets keep only what the
  // saved workout planned: the suggestion is not written in. One in effect is read on top
  // (plannedTarget); one that adds load needs "Use". Empty fields then fall back to last time's
  // numbers when ticked (see setDefaults).
  const prevWarm = prev?.sets.filter((s) => s.set_type === 'warmup') ?? [];
  let wi = 0;
  for (const s of sets) {
    if (s.setType !== 'warmup') continue;
    const pw = prevWarm[wi++];
    s.targetWeightKg ??= pw?.weight_kg ?? null;
    s.targetReps ??= pw?.reps ?? null;
  }

  const previous = previousSnapshot(prev);
  if (previous && (previous.match === 'other_gym' || previous.match === 'other_machine') && isMachineLoad(loadType, ex.equipment)) previous.otherLoad = true;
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
    // Only when there is one: an exercise without a note doesn't create a saved setup on finish.
    ...(setup.notes ? { setupNotes: setup.notes } : null),
    notes: tpl?.notes ?? null,
    tempo: tpl?.tempo ?? null,
    targetRpe: tpl?.targetRpe ?? null,
    sets,
    suggestion,
    suggestionStatus: null,
    previous,
    // Logged per side last time → keep doing so.
    splitSides: ex.unilateral && !!previous?.sets.some((s) => s.leftReps != null || s.rightReps != null),
    // Where it sits in the saved workout, so a swap keeps its place and settings.
    templateExerciseId: tpl?.id || null,
    slot: tpl?.slot ?? null,
    alternatives: tpl?.alternatives?.filter((a) => a !== exerciseId) ?? [],
  };
}

/**
 * The saved-workout settings an exercise brings to its place, shaped like a saved workout's
 * exercise: rep range, effort, rest (when it was set), notes, tempo and the sets still to do
 * with their planned ranges. Weights are left out: a substitute has its own history and never
 * takes another exercise's loads. Null when the exercise didn't come from a saved workout.
 */
export function slotSettings(e: DraftExercise): TemplateExercise | null {
  if (!e.templateExerciseId) return null;
  const rest = e.sets.filter((s) => !s.completed);
  return {
    id: e.templateExerciseId,
    exerciseId: e.exerciseId,
    name: e.name,
    supersetGroup: e.supersetGroup,
    repMin: e.repMin,
    repMax: e.repMax,
    targetRir: e.targetRir,
    restSec: e.customRest ? e.restSec : null,
    loadType: null,
    progression: null,
    notes: e.notes,
    alternatives: e.alternatives ?? [],
    tempo: e.tempo ?? null,
    targetRpe: e.targetRpe ?? null,
    slot: e.slot ?? null,
    equipmentId: null,
    sets: (rest.length ? rest : [newSet()]).map((s) => {
      const planned = s.targetRepMin != null || s.targetRepMax != null;
      return {
        id: '',
        setType: s.setType,
        // A rep target filled in with "Use" belonged to the old exercise's suggestion; a planned one stays.
        targetReps: planned || e.suggestionStatus !== 'used' ? s.targetReps : null,
        targetWeightKg: null,
        targetRir: s.targetRir ?? null,
        targetDurationSec: null,
        targetDistanceM: null,
        repMin: s.targetRepMin ?? null,
        repMax: s.targetRepMax ?? null,
        targetRpe: s.targetRpe ?? null,
      };
    }),
  };
}

/**
 * Re-points an exercise at another machine (null = none, undefined = the one last used at the
 * gym): previous numbers, progression, increment and saved setup follow the machine. Logged
 * sets are kept; planned targets refresh.
 */
export function withEquipment(e: DraftExercise, equipmentId: string | null | undefined, ctx: BuildContext, before?: number): DraftExercise {
  const b = buildDraftExercise(e.exerciseId, ctx, slotSettings(e), { equipmentId, before });
  if (!b) return e;
  // Another machine's loads aren't comparable: planned weights clear (last time on this machine
  // fills in), a suggestion that was used is taken back, and this machine's suggestion shows.
  const undone = e.suggestionStatus === 'used' ? new Map((e.suggestionUndo ?? []).map((u) => [u.setId, u])) : null;
  const sets = e.sets.map((s) => {
    if (s.completed || s.setType === 'warmup') return s;
    const u = undone?.get(s.id);
    return { ...s, targetWeightKg: null, targetReps: u ? u.targetReps : s.targetReps, targetDurationSec: u ? u.targetDurationSec : (s.targetDurationSec ?? null), targetDistanceM: u ? u.targetDistanceM : (s.targetDistanceM ?? null) };
  });
  return { ...e, equipmentId: b.equipmentId, equipmentName: b.equipmentName, incrementKg: b.incrementKg, settings: b.settings, setupNotes: b.setupNotes, previous: b.previous, suggestion: b.suggestion, suggestionStatus: null, suggestionUndo: null, sets };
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

/** Today's readiness score (0–100), or null when there isn't enough to go on. Never throws. */
export function readinessToday(): number | null {
  try {
    return todayReadiness()?.score ?? null;
  } catch {
    return null;
  }
}

/**
 * Context for the current moment (active gym, preferences, today's readiness). Readiness only
 * reaches progression when the user turned on "Let readiness hold progression" (Recovery);
 * otherwise it stays a suggestion on screen and never changes the numbers.
 */
export function currentBuildContext(extra: Partial<BuildContext> = {}): BuildContext {
  const prefs = getPreferences();
  return { gymId: prefs.active_gym_id, prefs, ...extra, readiness: extra.readiness != null ? extra.readiness : readinessHoldsProgression() ? readinessToday() : null };
}
