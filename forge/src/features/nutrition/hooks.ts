/** Reactive nutrition queries for screens (re-run when their tables change). */
import { useEffect, useState } from 'react';

import { today, type DayKey } from '@/core/dates';
import { COMPLETE_DAYS_TABLE, entriesFor, isDayComplete, mealSlots, mealTotals, type FoodEntry, type MealSlot, type MealTotal } from '@/db/repos/nutrition';
import { useLive } from '@/hooks/useLive';

import { getFdcKey, secureStoreAvailable } from './lookup';
import { currentTargetSet, dayTypeFor, targetsForDay, type TargetRow, type TargetSet } from './plan';

export function useMealSlots(): MealSlot[] {
  return useLive(mealSlots, [], ['meal_slots']);
}

export function useEntries(date: DayKey): FoodEntry[] {
  return useLive(() => entriesFor(date), [date], ['food_entries']);
}

export function useMealTotals(date: DayKey): MealTotal[] {
  return useLive(() => mealTotals(date), [date], ['food_entries', 'meal_slots']);
}

export function useDayTargets(date: DayKey): { target: TargetRow | null; dayType: 'training' | 'rest'; split: boolean } {
  return useLive(
    () => {
      const set = currentTargetSet(date);
      return { target: targetsForDay(date), dayType: dayTypeFor(date), split: set.split };
    },
    [date],
    ['nutrition_targets', 'profile'],
  );
}

export function useTargetSet(date: DayKey = today()): TargetSet {
  return useLive(() => currentTargetSet(date), [date], ['nutrition_targets']);
}

export function useDayComplete(date: DayKey): boolean {
  return useLive(() => isDayComplete(date), [date], [COMPLETE_DAYS_TABLE]);
}

/** Optional USDA FDC key state (secure storage; unavailable on web). */
export function useFdcKey(): { available: boolean; key: string | null; loading: boolean; refresh: () => void } {
  const [state, setState] = useState<{ available: boolean; key: string | null; loading: boolean }>({ available: false, key: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const available = await secureStoreAvailable();
      const key = available ? await getFdcKey() : null;
      if (alive) setState({ available, key, loading: false });
    })();
    return () => {
      alive = false;
    };
  }, [tick]);
  return { ...state, refresh: () => setTick((t) => t + 1) };
}
