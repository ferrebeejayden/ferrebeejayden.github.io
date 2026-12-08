/**
 * Weekly adaptive check-in: logged intake + trend weight → expenditure estimate →
 * capped target change. All safety rules (floors, per-week caps, low-confidence damping)
 * live in core/nutrition/adaptive.ts + targets.ts; this module gathers data, surfaces
 * their warnings and stores/applies the result. A check-in never changes targets by itself:
 * the person applies (or skips) it.
 */
import { addDays, diffDays, today, type DayKey } from '@/core/dates';
import { confidenceLevel, dataSufficiency, estimateExpenditure, projectGoal, weeklyCheckin, type CheckinResult, type ConfidenceLevel, type ExpenditureEstimate } from '@/core/nutrition/adaptive';
import { calorieFloor, calorieTarget, macroTargets, STRATEGY_ADJUST, STRATEGY_LABELS, trainingRestSplit } from '@/core/nutrition/targets';
import { latestBodyFat, latestWeightKg, weighIns } from '@/db/repos/body';
import { completeDays, dailyTotals, firstLoggedDay, getCheckin, latestCheckin, latestTdeeEstimate, saveCheckin, setCheckinStatus, type Checkin } from '@/db/repos/nutrition';
import { getActiveGoal, getPreferences, getProfile } from '@/db/repos/settings';

import { currentPlan, currentSessionsPerWeek, currentTargetSet, planGoals, plannedSessionsPerWeek, saveTargetSet, targetsFor, type MacroSet, type TargetRow } from './plan';

export const CHECKIN_WINDOW_DAYS = 14;
export const MIN_CHECKIN_DAYS = 7;

export interface CheckinPreview {
  from: DayKey;
  to: DayKey;
  estimate: ExpenditureEstimate;
  result: CheckinResult;
  priorTdee: number;
  currentKcal: number;
  floorKcal: number;
  goalAdjustment: number;
  warnings: string[];
  projection: { earliest: DayKey; latest: DayKey; weeks: number } | null;
  goalKg: number | null;
  /** Confidence in the logged data, in words. */
  confidenceLevel: ConfidenceLevel;
  /** Whether there was enough data to move maintenance, and what is still missing. */
  sufficiency: { sufficient: boolean; missing: string[] };
}

export type CheckinPreviewResult = { ok: true; preview: CheckinPreview } | { ok: false; reason: string };

/**
 * Computes (without saving) the check-in for the window ending `to` (default yesterday —
 * today is usually incomplete). Uses up to 14 days, or all history if shorter (≥ 7 days).
 */
export function previewCheckin(to: DayKey = addDays(today(), -1), windowDays = CHECKIN_WINDOW_DAYS): CheckinPreviewResult {
  const targets = targetsFor(to) ?? targetsFor(today());
  if (!targets) return { ok: false, reason: 'Set your calorie targets first — the check-in adjusts them.' };
  const first = firstLoggedDay();
  if (!first || first > to) return { ok: false, reason: `Log your food for at least ${MIN_CHECKIN_DAYS} days to get your first check-in.` };
  let from = addDays(to, -(windowDays - 1));
  if (first > from) from = first;
  if (diffDays(from, to) + 1 < MIN_CHECKIN_DAYS) {
    const left = MIN_CHECKIN_DAYS - (diffDays(from, to) + 1);
    return { ok: false, reason: `Keep logging — your first check-in is ready in ${left} day${left === 1 ? '' : 's'}.` };
  }
  const complete = completeDays();
  const intake = dailyTotals(from, to).map((d) => ({ date: d.date, kcal: d.kcal, complete: complete.has(d.date) }));
  // Weigh-ins before the window settle the trend's starting value.
  const estimate = estimateExpenditure({ from, to, intake, weighIns: weighIns(addDays(from, -42), to), targetKcal: targets.kcal });

  const profile = getProfile();
  const goal = getActiveGoal();
  const plan = currentPlan();
  const sex = profile.sex ?? 'male'; // unknown sex → the higher (more conservative) floor
  const bmr = plan?.estimate.bmr ?? 0;
  const floorKcal = calorieFloor(sex, bmr);
  const priorTdee = latestTdeeEstimate()?.tdee ?? targets.tdee_estimate ?? plan?.maintenance ?? targets.kcal;
  const strategy = goal?.calorie_strategy ?? 'maintenance';
  const weightKg = estimate.trendEnd ?? latestWeightKg(to);
  const goalAdjustment = strategy === 'custom' ? (goal?.custom_adjust_kcal ?? 0) : STRATEGY_ADJUST[strategy];
  // Safety limits (≤ 25 % deficit, ≤ ~1 %/week, floor) are applied to the NEW estimate.
  const targetFor = weightKg ? (tdee: number) => calorieTarget({ tdee, bmr: bmr || floorKcal, sex, weightKg, strategy, customAdjust: goal?.custom_adjust_kcal }) : undefined;

  const result = weeklyCheckin({ priorTdee, currentTargetKcal: targets.kcal, goalAdjustment, estimate, floorKcal, targetFor, goalLabel: STRATEGY_LABELS[strategy].label, weightUnit: getPreferences().unit_weight });
  const warnings = [...(result.warnings ?? [])];
  if (result.recommendedKcal <= floorKcal) warnings.push(`${floorKcal} kcal is the lowest target Forge suggests for you. Going lower should only happen with medical supervision.`);
  const goalKg = goal?.target_weight_kg ?? null;
  const projection = goalKg != null && estimate.trendEnd != null ? projectGoal(estimate.trendEnd, goalKg, estimate.kgPerWeek, today()) : null;
  const sufficiency = dataSufficiency(estimate);
  return {
    ok: true,
    preview: { from, to, estimate, result, priorTdee, currentKcal: targets.kcal, floorKcal, goalAdjustment, warnings, projection, goalKg, confidenceLevel: result.confidenceLevel ?? confidenceLevel(estimate.confidence), sufficiency },
  };
}

/** Computes and stores the check-in (pending until applied or skipped). */
export function runCheckin(to?: DayKey): { ok: true; id: string; preview: CheckinPreview } | { ok: false; reason: string } {
  const p = previewCheckin(to);
  if (!p.ok) return p;
  const { preview } = p;
  const e = preview.estimate;
  const id = saveCheckin({
    weekStart: preview.from,
    weekEnd: preview.to,
    avgIntake: e.avgIntake,
    loggedDays: e.loggedDays,
    trendStartKg: e.trendStart,
    trendEndKg: e.trendEnd,
    estTdee: Math.round(preview.result.newTdee),
    confidence: e.confidence,
    previousKcal: preview.currentKcal,
    recommendedKcal: preview.result.recommendedKcal,
    explanation: [...preview.result.explanation, ...preview.warnings],
  });
  return { ok: true, id, preview };
}

/**
 * Shifts calories mostly via carbs (protein and fat stay put) unless carbs would get too low;
 * then macros are rebuilt for every selected goal.
 */
function adjustMacros(t: MacroSet, kcal: number, maintenance?: number | null): MacroSet {
  const carbs = Math.round(t.carbs + (kcal - t.kcal) / 4);
  if (carbs >= 50 || kcal >= t.kcal) return { kcal, protein: t.protein, carbs: Math.max(0, carbs), fat: t.fat, fiber: t.fiber };
  const goal = getActiveGoal();
  const profile = getProfile();
  const w = latestWeightKg();
  if (goal && w && profile.height_cm) {
    const m = macroTargets({
      kcal,
      weightKg: w,
      heightCm: profile.height_cm,
      goal: goal.type,
      goals: planGoals(goal.type, profile.secondary_goals),
      bodyFatPct: latestBodyFat(),
      resistanceTraining: currentSessionsPerWeek(profile) > 0 || plannedSessionsPerWeek(profile) > 0,
      adjustment: maintenance != null ? kcal - maintenance : null,
    });
    return { kcal, protein: m.protein, carbs: m.carbs, fat: m.fat, fiber: t.fiber };
  }
  return { kcal, protein: t.protein, carbs: Math.max(0, carbs), fat: t.fat, fiber: t.fiber };
}

const asSet = (t: Pick<TargetRow, keyof MacroSet>): MacroSet => ({ kcal: t.kcal, protein: t.protein, carbs: t.carbs, fat: t.fat, fiber: t.fiber });

/** Applies a check-in's recommended calories (training/rest split shifted by the same delta). */
export function applyCheckin(id: string): boolean {
  const c = getCheckin(id);
  if (!c || c.recommendedKcal == null) return false;
  const set = currentTargetSet();
  if (!set.all) return false;
  const delta = c.recommendedKcal - set.all.kcal;
  const base = adjustMacros(asSet(set.all), c.recommendedKcal, c.estTdee);
  let split: { training: MacroSet; rest: MacroSet } | null = null;
  if (set.split && set.training && set.rest) {
    const profile = getProfile();
    const floor = calorieFloor(profile.sex ?? 'male', currentPlan()?.estimate.bmr ?? 0);
    const rest = set.rest.kcal + delta;
    if (rest >= floor) split = { training: adjustMacros(asSet(set.training), set.training.kcal + delta, c.estTdee), rest: adjustMacros(asSet(set.rest), rest, c.estTdee) };
    else {
      // Shifting both days by the same delta would push rest days under the floor:
      // rebuild the split around the new base with a smaller shift.
      const td = profile.training_days.length;
      const oldShift = td > 0 && td < 7 ? ((set.training.kcal - set.rest.kcal) * (7 - td)) / 7 : 0;
      const s = trainingRestSplit({ ...base, notes: [] }, td, oldShift, floor);
      split = s.shift > 0 ? { training: asSet(s.training), rest: asSet(s.rest) } : null;
    }
  }
  saveTargetSet({ base, split, source: 'adaptive', tdee: c.estTdee, notes: `Weekly check-in ${c.weekStart} – ${c.weekEnd}` });
  setCheckinStatus(id, 'applied');
  return true;
}

export const skipCheckin = (id: string) => setCheckinStatus(id, 'skipped');

/**
 * Whether a new check-in can be run: targets exist, ≥ 7 days of history and the last
 * check-in window ended at least 7 days ago. `pending` is an unanswered check-in.
 */
export function checkinStatus(): { due: boolean; pending: Checkin | null } {
  const last = latestCheckin();
  const pending = last?.status === 'pending' ? last : null;
  if (pending) return { due: false, pending };
  if (!targetsFor(today())) return { due: false, pending: null };
  const first = firstLoggedDay();
  const yesterday = addDays(today(), -1);
  if (!first || diffDays(first, yesterday) + 1 < MIN_CHECKIN_DAYS) return { due: false, pending: null };
  return { due: !last || diffDays(last.weekEnd, yesterday) >= 7, pending: null };
}
