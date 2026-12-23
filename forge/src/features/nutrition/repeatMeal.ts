/**
 * Words for the one-tap "repeat" row of an empty meal: where it copies from, then how many
 * items and calories, then what they are, so it is never a blind copy. Pure (tested).
 */
import { addDays, relativeDay, today, type DayKey } from '@/core/dates';
import { splitFoodName } from '@/core/nutrition/foodName';
import { formatKcal } from '@/core/nutrition/servings';
import type { MealRepeat } from '@/db/repos/nutrition';

/** "yesterday", "3 days ago", "tomorrow" or "Mon, Dec 14", for the middle of a sentence. */
export function dayWords(d: DayKey, ref: DayKey = today()): string {
  const rel = relativeDay(d, ref);
  return /^(Today|Yesterday|Tomorrow|\d+ days ago)$/.test(rel) ? rel.toLowerCase() : rel;
}

export function repeatMealText(r: Pick<MealRepeat, 'fromDate' | 'entries' | 'nutrients' | 'names'>, ref: DayKey = today()): { title: string; detail: string; summary: string } {
  const when = r.fromDate === addDays(ref, -1) ? 'yesterday' : dayWords(r.fromDate, ref);
  const title = when === 'yesterday' ? 'Repeat yesterday' : `Repeat from ${when}`;
  const summary = `${r.entries} item${r.entries === 1 ? '' : 's'} · ${formatKcal(r.nutrients.kcal)}\u00a0kcal`;
  const names = r.names.map((n) => splitFoodName(n).head);
  return { title, summary, detail: names.length ? `${summary} · ${names.join(' + ')}` : summary };
}
