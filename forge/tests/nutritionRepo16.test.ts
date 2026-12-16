/**
 * 1.6 nutrition storage and flows on a real (sql.js) database: day states with the 1.5 list kept
 * in step, nutrition preferences, check-in answers and details, the bounded auto-adjust and its
 * undo, today's one suggestion (NU-8), current vs planned training (NC-2), Insights without today
 * (NU-4) and the weekly total of a training/rest split (NC-10). Expected numbers are worked by
 * hand in the comments.
 */
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { addDays, birthDateFromAge, startOfWeek, today } from '@/core/dates';
import { setDb } from '@/db/driver';
import { kvGet, kvSet } from '@/db/helpers';
import { migrate } from '@/db/migrations';
import { createSqlJsDb } from '@/db/sqljs';
import { logMeasurement } from '@/db/repos/body';
import { completeDays, dayStatuses, getDayStatus, getNutritionPrefs, listCheckins, quickAdd, setDayComplete, setDayStatus, updateNutritionPrefs } from '@/db/repos/nutrition';
import { ensureSingletons, getPreferences, setGoal, updateProfile } from '@/db/repos/settings';
import { intakeSummary, todaySoFar } from '@/features/nutrition/analytics';
import { checkinStatus, lastAutoAdjust, runCheckin, runDueAutoAdjust, todayNutritionSuggestion, undoAutoAdjust } from '@/features/nutrition/checkin';
import { currentPlan, currentTargetSet, saveTargetSet, targetsForDay } from '@/features/nutrition/plan';
import { db } from '@/db/driver';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(() => {
  const d = createSqlJsDb(SQL);
  migrate(d);
  setDb(d);
  ensureSingletons();
});

const LEGACY = 'nutrition.complete_days';

describe('day states (nutrition_days) and the 1.5 list', () => {
  it('reads 1.5 complete days and mirrors complete/fasting back to the list', () => {
    kvSet(LEGACY, ['2026-03-01']);
    expect(getDayStatus('2026-03-01')).toBe('complete');
    setDayStatus('2026-03-02', 'fasting');
    setDayStatus('2026-03-03', 'incomplete');
    expect(kvGet<string[]>(LEGACY, [])).toEqual(['2026-03-01', '2026-03-02']);
    expect([...dayStatuses('2026-03-01', '2026-03-03')]).toEqual([
      ['2026-03-01', 'complete'],
      ['2026-03-02', 'fasting'],
      ['2026-03-03', 'incomplete'],
    ]);
    // A row wins over the 1.5 list: marking the old day "not fully" takes it out of both.
    setDayStatus('2026-03-01', 'incomplete');
    expect(getDayStatus('2026-03-01')).toBe('incomplete');
    expect(kvGet<string[]>(LEGACY, [])).toEqual(['2026-03-02']);
    // Clearing a state removes the row (soft delete) and leaves the day to the automatic rule.
    setDayStatus('2026-03-02', null);
    expect(getDayStatus('2026-03-02')).toBeNull();
    expect([...completeDays()]).toEqual([]);
    setDayComplete('2026-03-04', true);
    expect([...completeDays()]).toEqual(['2026-03-04']);
  });
});

describe('nutrition preferences', () => {
  it('defaults: advanced mode, auto-adjust off, prompts and coaching on', () => {
    expect(getNutritionPrefs()).toMatchObject({ mode: 'advanced', autoAdjust: { enabled: false }, checkinPrompts: true, coaching: true, useAssumptions: false });
  });

  it('keeps keys it does not know when saving', () => {
    db().run('UPDATE preferences SET nutrition_json = ? WHERE id = ?', [JSON.stringify({ futureKey: 7, mode: 'simple' }), 'me']);
    updateNutritionPrefs({ coaching: false });
    const raw = JSON.parse(db().get<{ nutrition_json: string }>('SELECT nutrition_json FROM preferences WHERE id = ?', ['me'])!.nutrition_json);
    expect(raw).toMatchObject({ futureKey: 7, mode: 'simple', coaching: false });
    expect(getNutritionPrefs()).toMatchObject({ mode: 'simple', coaching: false });
  });
});

/** 40 days of a cut: 2,300 kcal, losing 0.75 kg a week → 3,125 kcal burned (as in nutrition.repo.test). */
function seedCut() {
  updateProfile({ sex: 'male', birth_date: '1990-01-01', height_cm: 180, avg_steps: 8000, occupation: 'desk', current_sessions_per_week: 0 });
  const start = addDays(today(), -40);
  setGoal({ type: 'fat_loss', started_on: start, start_weight_kg: 86, target_weight_kg: 80, target_body_fat: null, calorie_strategy: 'moderate_deficit', custom_adjust_kcal: null, notes: null });
  saveTargetSet({ base: { kcal: 2300, protein: 170, carbs: 230, fat: 75, fiber: 32 }, source: 'calculated', tdee: 2800, effectiveFrom: start });
  for (let i = 0; i < 40; i++) {
    const date = addDays(start, i);
    quickAdd({ date, meal: 'lunch', kcal: 2300, protein: 170 });
    setDayComplete(date, true);
    logMeasurement({ kind: 'weight', value: 86 - (0.75 / 7) * i, at: new Date(`${date}T07:00:00`).getTime() });
  }
}

describe('check-ins: answers, details and the bounded auto-adjust', () => {
  it('stores the answers and the estimate details with the check-in', () => {
    seedCut();
    const r = runCheckin(undefined, { hunger: 2, energy: 4 });
    expect(r.ok).toBe(true);
    const c = listCheckins(1)[0];
    expect(c.answers).toEqual({ hunger: 2, energy: 4 });
    expect(c.details).toMatchObject({ confidence: expect.any(String), completeDays: 28, weighIns: 28, used: true });
    expect((c.details as { state: { mean: number } }).state.mean).toBeGreaterThan(2800);
  });

  it('applies at most 100 kcal by itself only when turned on, and can be undone', () => {
    seedCut();
    expect(runDueAutoAdjust()).toBeNull(); // off by default
    expect(checkinStatus().due).toBe(true);
    updateNutritionPrefs({ autoAdjust: { enabled: true } });
    const r = runDueAutoAdjust()!;
    // The check-in wants +150 (capped); auto-adjust applies only +100.
    expect(r).toMatchObject({ applied: true, change: 100, kcal: 2400 });
    expect(currentTargetSet().all).toMatchObject({ kcal: 2400, source: 'adaptive' });
    expect(todayNutritionSuggestion()).toMatchObject({ kind: 'auto_adjusted', change: 100, kcal: 2400 });
    expect(lastAutoAdjust()?.kcal).toBe(2400);
    expect(undoAutoAdjust(r.checkinId)).toBe(true);
    expect(currentTargetSet().all?.kcal).toBe(2300);
    expect(lastAutoAdjust()).toBeNull();
    expect(undoAutoAdjust(r.checkinId)).toBe(false);
  });
});

describe('one suggestion at a time (NU-8)', () => {
  it('a due check-in comes first; prompts and coaching can be turned off', () => {
    seedCut();
    expect(todayNutritionSuggestion()).toEqual({ kind: 'checkin_due' });
    updateNutritionPrefs({ checkinPrompts: false });
    // No prompt, and a targets review doesn't take its place while a check-in is due.
    expect(todayNutritionSuggestion()).toBeNull();
    updateNutritionPrefs({ checkinPrompts: true, coaching: false });
    expect(todayNutritionSuggestion()).toBeNull();
  });

  it('asks once how an older profile trains now', () => {
    updateProfile({ sex: 'male', birth_date: birthDateFromAge(30), height_cm: 180, occupation: 'desk', avg_steps: 7000, training_days: [0, 1, 2, 3, 4, 5], current_sessions_per_week: null });
    setGoal({ type: 'general_health', started_on: today(), start_weight_kg: 80, target_weight_kg: null, target_body_fat: null, calorie_strategy: 'maintenance', custom_adjust_kcal: null, notes: null });
    logMeasurement({ kind: 'weight', value: 80 });
    expect(todayNutritionSuggestion()).toEqual({ kind: 'ask_current_activity' });
    updateNutritionPrefs({ currentActivityAskDismissed: true });
    expect(todayNutritionSuggestion()?.kind).not.toBe('ask_current_activity');
  });
});

describe('current vs planned training (NC-2)', () => {
  it('six planned sessions are never counted as six current ones', () => {
    // The owner: male, 21, 177.8 cm, 88.4505 kg, desk, 7,000 steps → 2,935.47 with no training.
    updateProfile({ sex: 'male', birth_date: birthDateFromAge(21), height_cm: 177.8, occupation: 'desk', avg_steps: 7000, training_days: [0, 1, 2, 3, 4, 5], session_minutes: 60, current_sessions_per_week: null, tdee_method: null });
    setGoal({ type: 'muscle_building', started_on: today(), start_weight_kg: 88.45, target_weight_kg: null, target_body_fat: null, calorie_strategy: 'lean_bulk', custom_adjust_kcal: null, notes: null });
    logMeasurement({ kind: 'weight', value: 195 * 0.45359237 });
    const unknown = currentPlan()!;
    expect(unknown.method).toBe('forge');
    expect(unknown.trainingUnknown).toBe(true);
    expect(unknown.maintenance).toBeCloseTo(2935.47, 1);
    // Three weight sessions now: + 3 × 315.694 ÷ 7 = +135.30 → 3,070.77.
    updateProfile({ current_activity: { sessions: [{ type: 'resistance', perWeek: 3, minutes: 60 }], stepsIncludeWorkouts: false, source: 'answer' }, current_sessions_per_week: 3 });
    const three = currentPlan()!;
    expect(three.trainingUnknown).toBe(false);
    expect(three.maintenance).toBeCloseTo(3070.77, 1);
  });
});

describe('Insights leave today out (NU-4)', () => {
  it('judges complete days only once a day is marked and shows today on its own', () => {
    saveTargetSet({ base: { kcal: 2500, protein: 150, carbs: 280, fat: 80, fiber: 35 }, source: 'manual', effectiveFrom: addDays(today(), -30) });
    const to = addDays(today(), -1);
    const from = addDays(to, -6);
    for (let i = 0; i < 7; i++) quickAdd({ date: addDays(from, i), meal: 'lunch', kcal: i === 3 ? 900 : 2500, protein: 150 });
    quickAdd({ date: today(), meal: 'breakfast', kcal: 600, protein: 40 });
    // Nothing marked: every logged day counts → (6 × 2,500 + 900) ÷ 7 = 2,271.4.
    const before = intakeSummary(from, to);
    expect(before.basis).toBe('logged');
    expect(before.averages.kcal).toBeCloseTo(15900 / 7, 6);
    // Mark the 900-kcal day "not fully logged": it is left out, not read as eating little.
    setDayStatus(addDays(from, 3), 'incomplete');
    const after = intakeSummary(from, to);
    expect(after).toMatchObject({ basis: 'logged', leftOut: 1 });
    expect(after.averages.kcal).toBe(2500);
    expect(after.adherence).toMatchObject({ logged: 6, onTarget: 6 });
    expect(after.lowIntake).toEqual({ low: 0, maybeIncomplete: 1 });
    // Once a day is marked complete, only complete days count: these one-meal days don't look
    // complete on their own (under 3 meals), so the two marked days are what's judged.
    setDayStatus(addDays(from, 0), 'complete');
    setDayStatus(addDays(from, 1), 'complete');
    const marked = intakeSummary(from, to);
    expect(marked).toMatchObject({ basis: 'complete', leftOut: 5 });
    expect(marked.adherence).toMatchObject({ logged: 2, onTarget: 2 });
    expect(todaySoFar(today()).intake.kcal).toBe(600);
  });
});

describe('training/rest split keeps the weekly total (NC-10)', () => {
  it('rebuilds the split for the training days of each week', () => {
    // Three training weekdays (no schedule or logs): 3 × (2,500 + 200) + 4 × (2,500 − 150) = 17,500.
    updateProfile({ training_days: [0, 2, 4], sex: 'male' });
    const base = { kcal: 2500, protein: 160, carbs: 300, fat: 75, fiber: 35 };
    saveTargetSet({ base, split: { training: { ...base, kcal: 2700, carbs: 350 }, rest: { ...base, kcal: 2350, carbs: 263 }, shift: 200 }, source: 'calculated', effectiveFrom: addDays(today(), -14) });
    const monday = startOfWeek(today(), getPreferences().week_start);
    const week = Array.from({ length: 7 }, (_, i) => targetsForDay(addDays(monday, i))!.kcal);
    expect(week.filter((k) => k === 2700)).toHaveLength(3);
    expect(week.filter((k) => k === 2350)).toHaveLength(4);
    expect(week.reduce((a, b) => a + b, 0)).toBe(17500);
  });
});
