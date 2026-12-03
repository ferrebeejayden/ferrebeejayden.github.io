/**
 * Builds draft exercises for the active workout from the library, the user's per-exercise
 * preferences, the template (if any), previous performance at the current gym, saved
 * equipment settings and the progression engine.
 */
import { uuid } from '@/core/ids';
import { suggestProgression, type ProgressionMethod } from '@/core/training/progression';
import { recommendRest } from '@/core/training/rest';
import type { LoadType } from '@/core/types';
import { KG_PER_LB } from '@/core/units';
import { emptyDraft, newSet, type DraftExercise, type DraftSet, type WorkoutDraft } from '@/core/workout';
import { getEffectiveExercise } from '@/db/repos/exercises';
import { getEquipmentSettings } from '@/db/repos/gyms';
import { exerciseHistory, previousPerformance } from '@/db/repos/sessions';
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

export function buildDraftExercise(exerciseId: string, ctx: BuildContext, tpl?: TemplateExercise | null): DraftExercise | null {
  const ex = getEffectiveExercise(exerciseId);
  if (!ex) return null;
  const p = ex.prefs;
  const loadType = tpl?.loadType ?? p?.load_type ?? ex.loadType;
  const repMin = tpl?.repMin ?? p?.rep_min ?? ex.repMin;
  const repMax = tpl?.repMax ?? p?.rep_max ?? ex.repMax;
  const targetRir = tpl?.targetRir ?? p?.target_rir ?? null;
  const method = (tpl?.progression as ProgressionMethod | null) ?? p?.progression ?? 'double';
  const incrementKg = p?.increment_kg ?? defaultIncrementFor(loadType, ctx.prefs.unit_weight);

  const prev = previousPerformance(exerciseId, ctx.gymId);
  const saved = getEquipmentSettings(exerciseId, ctx.gymId);
  const settings = saved?.values ?? prev?.settings ?? {};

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
    sets = tpl.sets.map((s) => newSet({ setType: s.setType, targetReps: s.targetReps, targetWeightKg: s.targetWeightKg, durationSec: null }));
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
      history: exerciseHistory(exerciseId, 6, ctx.gymId).filter((h) => h.sets.some((x) => x.completed)),
      plannedSets: working,
      readiness: ctx.readiness ?? null,
      deload: ctx.deload,
      loadType,
    });
    if (s.action !== 'none') suggestion = { weightKg: s.weightKg, targetReps: s.targetReps, reason: s.reason, action: s.action };
  }

  // Targets: warm-ups copy the previous session's warm-ups; working sets use the suggestion.
  const prevWarm = prev?.sets.filter((s) => s.set_type === 'warmup') ?? [];
  let wi = 0;
  for (const s of sets) {
    if (s.setType === 'warmup') {
      const pw = prevWarm[wi++];
      s.targetWeightKg ??= pw?.weight_kg ?? null;
      s.targetReps ??= pw?.reps ?? null;
    } else if (suggestion) {
      s.targetWeightKg ??= suggestion.weightKg;
      s.targetReps ??= suggestion.targetReps;
    }
  }

  return {
    id: uuid(),
    exerciseId,
    name: ex.name,
    loadType,
    metric: ex.metric,
    unilateral: ex.unilateral,
    mechanic: ex.mechanic,
    category: ex.category,
    supersetGroup: tpl?.supersetGroup ?? null,
    restSec: restRec.seconds,
    warmupRestSec: p?.warmup_rest_sec ?? ctx.prefs.warmup_rest_sec,
    customRest: (tpl?.restSec ?? p?.rest_sec) != null,
    repMin,
    repMax,
    targetRir,
    equipmentId: saved?.equipment_id ?? prev?.log.equipment_id ?? null,
    settings,
    notes: tpl?.notes ?? null,
    sets,
    suggestion,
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
