/** Reactive nutrition queries for screens (re-run when their tables change). */
import { useEffect, useState } from 'react';

import { today, type DayKey } from '@/core/dates';
import type { DayTypeInfo } from '@/core/nutrition/dayType';
import { COMPLETE_DAYS_TABLE, dayTotals, entriesFor, getNutritionPrefs, isDayComplete, lastMeals, mealSlots, mealTotals, type FoodEntry, type MealRepeat, type MealSlot, type MealTotal, type NutritionPrefs } from '@/db/repos/nutrition';
import type { Nutrients } from '@/core/types';
import { useLive } from '@/hooks/useLive';

import { runDueAutoAdjust } from './checkin';
import { daySummaryModel, type DaySummaryModel } from './daySummary';

import { currentSearchMode, fdcKeyStorage, getFdcKey, type KeyStorage, type OnlineSearchMode } from './lookup';
import { currentTargetSet, dayTypeInfo, targetsFor, type TargetRow, type TargetSet } from './plan';

export function useMealSlots(): MealSlot[] {
  return useLive(mealSlots, [], ['meal_slots']);
}

export function useEntries(date: DayKey): FoodEntry[] {
  return useLive(() => entriesFor(date), [date], ['food_entries']);
}

export function useMealTotals(date: DayKey): MealTotal[] {
  return useLive(() => mealTotals(date), [date], ['food_entries', 'meal_slots']);
}

/** Each meal's last earlier entries, for the one-tap repeat of an empty meal. */
export function useLastMeals(date: DayKey): Map<string, MealRepeat> {
  return useLive(() => lastMeals(date), [date], ['food_entries']);
}

export function useDayTargets(date: DayKey): { target: TargetRow | null; dayType: 'training' | 'rest'; dayTypeInfo: DayTypeInfo; split: boolean } {
  return useLive(
    () => {
      const set = currentTargetSet(date);
      const info = dayTypeInfo(date);
      return { target: targetsFor(date, info.type), dayType: info.type, dayTypeInfo: info, split: set.split };
    },
    [date],
    ['nutrition_targets', 'profile', 'workout_sessions', 'scheduled_workouts'],
  );
}

export function useNutritionPrefs(): NutritionPrefs {
  return useLive(getNutritionPrefs, [], ['preferences']);
}

/** The day's totals, targets and the shared summary model (Nutrition tab and Home widget, NU-7). */
export function useDaySummary(date: DayKey): { totals: Nutrients & { entries: number }; model: DaySummaryModel } & ReturnType<typeof useDayTargets> {
  const totals = useLive(() => dayTotals(date), [date], ['food_entries']);
  const targets = useDayTargets(date);
  const { showFiber } = useNutritionPrefs();
  return { ...targets, totals, model: daySummaryModel(totals, targets.target, { showFiber }) };
}

let autoAdjustChecked = false;

/**
 * Runs a due automatic weekly adjustment once per app start (only when the person turned
 * automatic adjustments on; it shows up as today's suggestion with an undo). W3 left this to W4.
 */
export function useDueAutoAdjust(): void {
  useEffect(() => {
    if (autoAdjustChecked) return;
    autoAdjustChecked = true;
    try {
      runDueAutoAdjust();
    } catch {
      // A failed check-in is retried at the next start; logging food never depends on it.
      autoAdjustChecked = false;
    }
  }, []);
}

export function useTargetSet(date: DayKey = today()): TargetSet {
  return useLive(() => currentTargetSet(date), [date], ['nutrition_targets']);
}

export function useDayComplete(date: DayKey): boolean {
  return useLive(() => isDayComplete(date), [date], [COMPLETE_DAYS_TABLE]);
}

export interface OnlineSearchState {
  /** Where the user's own key can be kept on this device. */
  storage: KeyStorage;
  /** The user's own USDA key, if saved on this device. */
  key: string | null;
  /** own_key → direct to USDA; server → Forge's food-search function; none → offline foods only. */
  mode: OnlineSearchMode;
  loading: boolean;
  refresh: () => void;
}

/** Optional online USDA search: the user's own key (device storage) or Forge's search server. */
export function useOnlineSearch(): OnlineSearchState {
  const [state, setState] = useState<{ storage: KeyStorage; key: string | null; loading: boolean }>({ storage: 'none', key: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const storage = await fdcKeyStorage();
      const key = storage !== 'none' ? await getFdcKey() : null;
      if (alive) setState({ storage, key, loading: false });
    })();
    return () => {
      alive = false;
    };
  }, [tick]);
  return { ...state, mode: state.loading ? 'none' : currentSearchMode(state.key), refresh: () => setTick((t) => t + 1) };
}
