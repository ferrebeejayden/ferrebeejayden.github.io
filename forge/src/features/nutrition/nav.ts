/** Typed navigation helpers for the nutrition routes (src/app/nutrition/**). */
import { router } from 'expo-router';

import type { DayKey } from '@/core/dates';

type Params = Record<string, string | number | undefined | null>;

const clean = (p: Params): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(p)) if (v != null && v !== '') out[k] = String(v);
  return out;
};

export interface LogContext {
  date?: DayKey;
  meal?: string;
}

/** Search/food detail in "pick" mode return the chosen food to an editor (see picker.ts). */
export interface PickContext {
  mode?: 'pick';
  pickLabel?: string;
}

export const nutritionNav = {
  search: (p: LogContext & PickContext & { tab?: 'all' | 'recent' | 'frequent' | 'favorites' | 'mine' } = {}) => router.push({ pathname: '/nutrition/search', params: clean({ ...p }) }),
  /** `quantity`/`unit`: the amount to start from (the one a search row showed). */
  food: (id: string, p: LogContext & PickContext & { entryId?: string; quantity?: number; unit?: string } = {}) => router.push({ pathname: '/nutrition/food/[id]', params: { id, ...clean({ ...p }) } }),
  replaceFood: (id: string, p: LogContext & PickContext = {}) => router.replace({ pathname: '/nutrition/food/[id]', params: { id, ...clean({ ...p }) } }),
  custom: (p: LogContext & PickContext & { id?: string; barcode?: string; copyFrom?: string; name?: string } = {}) => router.push({ pathname: '/nutrition/custom', params: clean({ ...p }) }),
  scan: (p: LogContext & PickContext = {}) => router.push({ pathname: '/nutrition/scan', params: clean({ ...p }) }),
  quickAdd: (p: LogContext & { entryId?: string } = {}) => router.push({ pathname: '/nutrition/quick-add', params: clean({ ...p }) }),
  recipes: () => router.push('/nutrition/recipes'),
  recipe: (id: string | 'new') => router.push({ pathname: '/nutrition/recipe/[id]', params: { id } }),
  /** `open`: a saved meal to show straight away (to scale or adjust it before logging). */
  savedMeals: (p: LogContext & { open?: string } = {}) => router.push({ pathname: '/nutrition/saved-meals', params: clean({ ...p }) }),
  plans: () => router.push('/nutrition/plans'),
  plan: (id: string) => router.push({ pathname: '/nutrition/plan/[id]', params: { id } }),
  grocery: (planId?: string) => router.push({ pathname: '/nutrition/grocery', params: clean({ planId }) }),
  targets: () => router.push('/nutrition/targets'),
  checkin: () => router.push('/nutrition/checkin'),
  insights: () => router.push('/nutrition/insights'),
  settings: () => router.push('/nutrition/settings'),
};

/** First value of a route param (expo-router may give string | string[]). */
export function param(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return s ? s : undefined;
}

/** Closes a pick flow: pops search + food detail back to the editor that started it. */
export function dismissPick(): void {
  if (router.canDismiss()) router.dismiss(2);
  else router.back();
}
