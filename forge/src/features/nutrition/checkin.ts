/**
 * Weekly adaptive check-in (1.6, audit NC-6 to NC-9, NU-14): complete logged days and weigh-ins
 * from the last 28 days → adaptive expenditure (core/nutrition/expenditure.ts) → one explained
 * suggestion that the person's answers can hold back or ease (core/nutrition/checkinDecision.ts).
 *
 * A check-in never changes targets by itself: the person applies (or skips) it. The only
 * exception is the optional auto-adjust (off by default, at most 100 kcal a week, logged and
 * undoable).
 */
import { addDays, ageFromBirthDate, diffDays, today, type DayKey } from '@/core/dates';
import { autoAdjust, decideCheckin, parseAnswers, type CheckinAnswers, type CheckinDecision } from '@/core/nutrition/checkinDecision';
import { adaptiveEstimate, calibrationStarts, FORMULA_PRIOR_SD, WINDOW_DAYS, type AdaptiveEstimate, type KalmanState } from '@/core/nutrition/expenditure';
import { projectGoalFromEstimate } from '@/core/nutrition/safety';
import { calorieFloor, calorieTarget, fiberForKcal, macroTargets, STRATEGY_ADJUST, trainingRestSplit } from '@/core/nutrition/targets';
import { parseBasis } from '@/core/nutrition/macroFormats';
import { db } from '@/db/driver';
import { ALIVE } from '@/db/helpers';
import { latestBodyFat, latestWeightKg, weighIns } from '@/db/repos/body';
import {
  firstLoggedDay,
  getCheckin,
  getNutritionPrefs,
  latestCheckin,
  listCheckins,
  loggedDays,
  saveCheckin,
  setCheckinAnswers,
  setCheckinStatus,
  updateCheckinDetails,
  type Checkin,
} from '@/db/repos/nutrition';
import { getActiveGoal, getPreferences, getProfile } from '@/db/repos/settings';

import {
  actualTrainingDaysFor,
  currentPlan,
  currentSessionsPerWeek,
  currentTargetSet,
  planGoals,
  plannedSessionsPerWeek,
  removeTargetRows,
  saveTargetSet,
  targetsFor,
  targetsReview,
  weekdayTargets,
  type MacroSet,
  type TargetRow,
  type TargetsReview,
} from './plan';

export const CHECKIN_WINDOW_DAYS = WINDOW_DAYS;
/** Days of history before the first check-in can run (its questions are useful before the estimate is). */
export const MIN_CHECKIN_DAYS = 7;

export interface CheckinPreview {
  from: DayKey;
  to: DayKey;
  adaptive: AdaptiveEstimate;
  decision: CheckinDecision;
  answers: CheckinAnswers;
  /** 1.5 shape kept for older callers. */
  result: { newTdee: number; recommendedKcal: number; change: number; capped: boolean; explanation: string[] };
  priorTdee: number;
  currentKcal: number;
  floorKcal: number;
  goalAdjustment: number;
  warnings: string[];
  projection: { earliest: DayKey; latest: DayKey | null; weeks: number; kgPerWeek: number } | null;
  goalKg: number | null;
}

export type CheckinPreviewResult = { ok: true; preview: CheckinPreview } | { ok: false; reason: string };

const CONFIDENCE_NUMBER = { low: 0.3, moderate: 0.6, high: 0.9 } as const;

/** The filter state to continue from: the last check-in's (1.6), else a 1.5 estimate at ± 9 %. */
function previousState(to: DayKey): KalmanState | null {
  const rows = listCheckins(12).filter((c) => c.weekEnd < to);
  for (const c of rows) {
    const st = c.details?.state as KalmanState | undefined;
    if (st && Number.isFinite(st.mean) && Number.isFinite(st.variance) && typeof st.date === 'string') return st;
  }
  const legacy = rows.find((c) => c.estTdee != null);
  return legacy && legacy.estTdee != null ? { mean: legacy.estTdee, variance: (FORMULA_PRIOR_SD * legacy.estTdee) ** 2, date: legacy.weekEnd, lastObservation: null } : null;
}

/**
 * Computes (without saving) the check-in for the 28 days ending `to` (default yesterday: today is
 * usually incomplete). Needs targets and 7 days of history to run; the estimate itself needs 14
 * complete days and 8 weigh-ins after any calibration days, and says what is missing otherwise.
 */
export function previewCheckin(to: DayKey = addDays(today(), -1), answers?: CheckinAnswers | null): CheckinPreviewResult {
  const targets = targetsFor(to) ?? targetsFor(today());
  if (!targets) return { ok: false, reason: 'Set your calorie targets first — the check-in adjusts them.' };
  const first = firstLoggedDay();
  if (!first || first > to) return { ok: false, reason: `Log your food for at least ${MIN_CHECKIN_DAYS} days to get your first check-in.` };
  const historyDays = diffDays(first, to) + 1;
  if (historyDays < MIN_CHECKIN_DAYS) {
    const left = MIN_CHECKIN_DAYS - historyDays;
    return { ok: false, reason: `Keep logging — your first check-in is ready in ${left} day${left === 1 ? '' : 's'}.` };
  }
  const from = addDays(to, -(CHECKIN_WINDOW_DAYS - 1));
  const profile = getProfile();
  const goal = getActiveGoal();
  const plan = currentPlan();
  const sex = profile.sex ?? 'male'; // unknown sex → the higher (more conservative) floor
  const rmr = plan?.estimate.bmr ?? 0;
  const floorKcal = calorieFloor(sex, rmr);
  const strategy = goal?.calorie_strategy ?? 'maintenance';
  const allTargets = db().all<{ effective_from: string; kcal: number }>(`SELECT effective_from, kcal FROM nutrition_targets WHERE ${ALIVE} AND day_type = 'all' ORDER BY effective_from`);
  const dietStart = goal && strategy !== 'maintenance' ? goal.started_on : null;
  const state = previousState(to);
  const formula = plan?.maintenance ?? targets.tdee_estimate ?? targets.kcal;
  const adaptive = adaptiveEstimate({
    to,
    days: loggedDays(from, to),
    weighIns: weighIns(from, to),
    starts: calibrationStarts(allTargets, dietStart),
    formula,
    state,
    rmr,
    weightUnit: getPreferences().unit_weight === 'lb' ? 'lb' : 'kg',
  });
  const weightKg = latestWeightKg(to);
  const age = profile.birth_date ? ageFromBirthDate(profile.birth_date) : null;
  const goalAdjustment = strategy === 'custom' ? (goal?.custom_adjust_kcal ?? 0) : STRATEGY_ADJUST[strategy];
  const targetFor = (tdee: number) => {
    if (!weightKg) return { kcal: Math.round((tdee + goalAdjustment) / 10) * 10, adjustment: goalAdjustment };
    const c = calorieTarget({ tdee, bmr: rmr || floorKcal, sex, weightKg, strategy, customAdjust: goal?.custom_adjust_kcal, age, heightCm: profile.height_cm });
    return { kcal: c.kcal, adjustment: c.kcal - tdee, needsProfessional: c.needsProfessional };
  };
  const a = answers ?? {};
  const decision = decideCheckin({ adaptive, currentKcal: targets.kcal, targetFor, answers: a, floorKcal });
  const warnings: string[] = [];
  if (decision.recommendedKcal <= floorKcal && decision.idealKcal <= floorKcal) warnings.push(`${floorKcal} kcal is the lowest target Forge suggests for you. Going lower should only happen with medical supervision.`);
  const goalKg = goal?.target_weight_kg ?? null;
  const projection =
    goalKg != null && weightKg ? projectGoalFromEstimate({ from: today(), currentKg: weightKg, goalKg, targetKcal: decision.recommendedKcal, expenditure: adaptive.estimate, expenditureSd: adaptive.sd }) : null;
  return {
    ok: true,
    preview: {
      from,
      to,
      adaptive,
      decision,
      answers: a,
      result: { newTdee: adaptive.estimate, recommendedKcal: decision.recommendedKcal, change: decision.change, capped: decision.capped, explanation: [...adaptive.explanation, ...decision.reasons] },
      priorTdee: adaptive.prior.mean,
      currentKcal: targets.kcal,
      floorKcal,
      goalAdjustment,
      warnings,
      projection,
      goalKg,
    },
  };
}

/** What a check-in stores beside the numbers (details_json). */
function detailsOf(p: CheckinPreview): Record<string, unknown> {
  const a = p.adaptive;
  return {
    estimate: Math.round(a.estimate),
    sd: Math.round(a.sd),
    interval80: { low: Math.round(a.interval80.low), high: Math.round(a.interval80.high) },
    halfWidth80: Math.round(a.halfWidth80),
    confidence: a.confidence,
    initial: Math.round(a.initial),
    used: a.used,
    rejected: a.rejected,
    missing: a.missing,
    completeShare: a.completeShare,
    completeDays: a.completeDays,
    weighIns: a.weighIns,
    trendKgPerWeek: a.trendKgPerWeek,
    calibration: a.calibration,
    state: a.state,
    decision: { action: p.decision.action, idealKcal: p.decision.idealKcal, heldByAnswers: p.decision.heldByAnswers, eased: p.decision.eased },
  };
}

/** Computes and stores the check-in (pending until applied or skipped), with the answers given. */
export function runCheckin(to?: DayKey, answers?: CheckinAnswers | null): { ok: true; id: string; preview: CheckinPreview } | { ok: false; reason: string } {
  const p = previewCheckin(to, answers);
  if (!p.ok) return p;
  const { preview } = p;
  const a = preview.adaptive;
  const id = saveCheckin({
    weekStart: preview.from,
    weekEnd: preview.to,
    avgIntake: a.avgIntake,
    loggedDays: a.completeDays,
    trendStartKg: null,
    trendEndKg: latestWeightKg(preview.to),
    // Only an estimate that used logged data is stored as one (the "Check-ins" maintenance).
    estTdee: a.used ? Math.round(a.estimate) : null,
    confidence: CONFIDENCE_NUMBER[a.confidence],
    previousKcal: preview.currentKcal,
    recommendedKcal: preview.decision.recommendedKcal,
    explanation: [...preview.result.explanation, ...preview.warnings],
    answers: answers ? { ...answers } : null,
    details: detailsOf(preview),
  });
  return { ok: true, id, preview };
}

/** Saves answers on a pending check-in and recomputes its suggestion with them. */
export function answerCheckin(id: string, answers: CheckinAnswers): { ok: true; id: string; preview: CheckinPreview } | { ok: false; reason: string } {
  const c = getCheckin(id);
  if (!c) return { ok: false, reason: 'Check-in not found.' };
  setCheckinAnswers(id, { ...answers });
  return runCheckin(c.weekEnd, answers);
}

export const checkinAnswers = (c: Pick<Checkin, 'answers'>): CheckinAnswers => parseAnswers(c.answers ?? null);

/**
 * Shifts calories mostly via carbs (protein and fat stay put) unless carbs would get too low;
 * then macros are rebuilt for every selected goal.
 */
function adjustMacros(t: MacroSet, kcal: number, maintenance?: number | null): MacroSet {
  const carbs = Math.round(t.carbs + (kcal - t.kcal) / 4);
  if (carbs >= 50 || kcal >= t.kcal) return { kcal, protein: t.protein, carbs: Math.max(0, carbs), fat: t.fat, fiber: fiberForKcal(kcal, Math.max(0, carbs)) };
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
      resistanceTraining: (currentSessionsPerWeek(profile) ?? 0) > 0 || plannedSessionsPerWeek(profile) > 0,
      adjustment: maintenance != null ? kcal - maintenance : null,
    });
    return { kcal, protein: m.protein, carbs: m.carbs, fat: m.fat, fiber: t.fiber };
  }
  return { kcal, protein: t.protein, carbs: Math.max(0, carbs), fat: t.fat, fiber: t.fiber };
}

const asSet = (t: Pick<TargetRow, keyof MacroSet>): MacroSet => ({ kcal: t.kcal, protein: t.protein, carbs: t.carbs, fat: t.fat, fiber: t.fiber });

/**
 * Saves a new calorie level as targets from today: macros shift via carbs, a training/rest split
 * is rebuilt from the actual training days with the same shift, weekday targets all move by the
 * same amount (so the week keeps its shape). Returns the new row ids.
 */
function saveNewKcal(kcal: number, tdee: number | null, notes: string): string[] | null {
  const set = currentTargetSet();
  if (!set.all) return null;
  const delta = kcal - set.all.kcal;
  const base = adjustMacros(asSet(set.all), kcal, tdee);
  const basis = parseBasis(set.all.basis_json);
  let split: { training: MacroSet; rest: MacroSet; shift?: number } | null = null;
  if (set.split && set.training && set.rest) {
    const profile = getProfile();
    const floor = calorieFloor(profile.sex ?? 'male', currentPlan()?.estimate.bmr ?? 0);
    const days = actualTrainingDaysFor().perWeek;
    const oldShift = basis.split?.shift ?? (days > 0 && days < 7 ? ((set.training.kcal - set.rest.kcal) * (7 - days)) / 7 : 0);
    const s = trainingRestSplit({ ...base, notes: [] }, days, oldShift, floor);
    split = s.shift > 0 ? { training: asSet(s.training), rest: asSet(s.rest), shift: oldShift } : null;
  }
  const weekRows = weekdayTargets();
  const week =
    weekRows && weekRows.every((r): r is TargetRow => !!r)
      ? { days: weekRows.map((r) => adjustMacros(asSet(r), r.kcal + delta, tdee)), locked: weekRows.map((r) => parseBasis(r.basis_json).locked === true) }
      : null;
  return saveTargetSet({ base, split, week, source: 'adaptive', tdee, notes, basis: { ...basis, split: undefined, locked: undefined } });
}

/** Applies a check-in's suggestion (the person's choice). */
export function applyCheckin(id: string): boolean {
  const c = getCheckin(id);
  if (!c || c.recommendedKcal == null) return false;
  const ids = saveNewKcal(c.recommendedKcal, c.estTdee, `Weekly check-in ${c.weekStart} – ${c.weekEnd}`);
  if (!ids) return false;
  setCheckinStatus(id, 'applied');
  updateCheckinDetails(id, { appliedIds: ids });
  return true;
}

export const skipCheckin = (id: string) => setCheckinStatus(id, 'skipped');

/**
 * Whether a new check-in can be run: targets exist, ≥ 7 days of history and the last check-in
 * window ended at least 7 days ago. `pending` is an unanswered check-in.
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

// ───────────────────────── Optional auto-adjust ─────────────────────────

export interface AutoAdjustRecord {
  checkinId: string;
  applied: boolean;
  change: number;
  kcal: number;
  reason: string;
}

/**
 * Runs a due check-in when auto-adjust is on and applies it only inside the limits (see
 * `autoAdjust`). Otherwise the check-in stays pending for the person. Returns what happened, or
 * null when nothing was due or auto-adjust is off.
 */
export function runDueAutoAdjust(): AutoAdjustRecord | null {
  if (!getNutritionPrefs().autoAdjust.enabled) return null;
  if (!checkinStatus().due) return null;
  const r = runCheckin();
  if (!r.ok) return null;
  const p = r.preview;
  const d = autoAdjust({ enabled: true, decision: p.decision, adaptive: p.adaptive, currentKcal: p.currentKcal, floorKcal: p.floorKcal });
  if (!d.apply) {
    updateCheckinDetails(r.id, { autoAdjust: { applied: false, reason: d.reason } });
    return { checkinId: r.id, applied: false, change: 0, kcal: p.currentKcal, reason: d.reason };
  }
  const ids = saveNewKcal(d.kcal, p.adaptive.used ? Math.round(p.adaptive.estimate) : null, `Automatic adjustment ${p.from} – ${p.to} (${d.change > 0 ? '+' : ''}${d.change} kcal)`);
  if (!ids) return null;
  setCheckinStatus(r.id, 'applied');
  updateCheckinDetails(r.id, { autoAdjust: { applied: true, ids, change: d.change, kcal: d.kcal, previousKcal: p.currentKcal, at: Date.now(), reason: d.reason } });
  return { checkinId: r.id, applied: true, change: d.change, kcal: d.kcal, reason: d.reason };
}

/** Undoes an automatic adjustment: its target rows are removed, so the earlier targets apply again. */
export function undoAutoAdjust(checkinId: string): boolean {
  const c = getCheckin(checkinId);
  const rec = c?.details?.autoAdjust as { applied?: boolean; ids?: string[]; undone?: boolean } | undefined;
  if (!c || !rec?.applied || rec.undone || !rec.ids?.length) return false;
  removeTargetRows(rec.ids);
  setCheckinStatus(checkinId, 'skipped');
  updateCheckinDetails(checkinId, { autoAdjust: { ...rec, undone: true, undoneAt: Date.now() } });
  return true;
}

/** The latest automatic adjustment that can still be undone. */
export function lastAutoAdjust(): { checkin: Checkin; change: number; kcal: number } | null {
  for (const c of listCheckins(4)) {
    const rec = c.details?.autoAdjust as { applied?: boolean; undone?: boolean; change?: number; kcal?: number } | undefined;
    if (rec?.applied && !rec.undone) return { checkin: c, change: rec.change ?? 0, kcal: rec.kcal ?? 0 };
  }
  return null;
}

// ───────────────────────── One suggestion at a time (NU-8) ─────────────────────────

export type NutritionSuggestion =
  | { kind: 'checkin_pending'; checkin: Checkin }
  | { kind: 'checkin_due' }
  | { kind: 'auto_adjusted'; checkin: Checkin; change: number; kcal: number }
  | { kind: 'ask_current_activity' }
  | { kind: 'review'; review: TargetsReview };

/**
 * Today's one nutrition suggestion, for Home and Nutrition alike, so they never disagree
 * (audit NU-8). Priority: an automatic adjustment from the last week (always shown, so it can be
 * undone), then, unless coaching is off: a pending check-in, a due check-in (unless prompts are
 * off), the one-time "how do you train now?" question, and a targets review only when no
 * check-in is pending or due. The check-in screen itself stays available either way.
 */
export function todayNutritionSuggestion(): NutritionSuggestion | null {
  const prefs = getNutritionPrefs();
  const auto = lastAutoAdjust();
  if (auto && diffDays(auto.checkin.weekEnd, today()) <= 7) return { kind: 'auto_adjusted', checkin: auto.checkin, change: auto.change, kcal: auto.kcal };
  if (!prefs.coaching) return null;
  const st = checkinStatus();
  if (st.pending && prefs.checkinPrompts) return { kind: 'checkin_pending', checkin: st.pending };
  if (st.due && prefs.checkinPrompts) return { kind: 'checkin_due' };
  const plan = currentPlan();
  if (plan?.trainingUnknown && !prefs.currentActivityAskDismissed) return { kind: 'ask_current_activity' };
  // A review never competes with a check-in that is waiting.
  if (st.pending || st.due) return null;
  const review = targetsReview(plan);
  return review ? { kind: 'review', review } : null;
}
