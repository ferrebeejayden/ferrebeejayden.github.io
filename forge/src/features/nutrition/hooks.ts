/** Reactive nutrition queries for screens (re-run when their tables change). */
import { useEffect, useState } from 'react';

import { today, type DayKey } from '@/core/dates';
import type { DayTypeInfo } from '@/core/nutrition/dayType';
import { COMPLETE_DAYS_TABLE, entriesFor, isDayComplete, mealSlots, mealTotals, type FoodEntry, type MealSlot, type MealTotal } from '@/db/repos/nutrition';
import { useLive } from '@/hooks/useLive';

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
