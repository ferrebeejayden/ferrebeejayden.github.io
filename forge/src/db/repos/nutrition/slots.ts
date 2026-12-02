/**
 * Meal slots. The four defaults (breakfast, lunch, dinner, snack) always exist and can be
 * renamed/reordered; custom slots are rows in `meal_slots`. Entries store the slot id in
 * `food_entries.meal`.
 */
import { MEAL_SLOTS, type DefaultMealSlot } from '@/core/types';

import { emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, now, remove, upsert } from '../../helpers';

export interface MealSlot {
  id: string;
  name: string;
  custom: boolean;
  position: number;
}

export const DEFAULT_MEAL_NAMES: Record<DefaultMealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snacks',
};

const isDefault = (id: string): id is DefaultMealSlot => (MEAL_SLOTS as readonly string[]).includes(id);

interface SlotRow {
  id: string;
  name: string;
  position: number;
  deleted_at: number | null;
}

export function mealSlots(): MealSlot[] {
  const rows = db().all<SlotRow>(`SELECT id, name, position, deleted_at FROM meal_slots WHERE ${ALIVE}`);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const defaults = MEAL_SLOTS.map((id, i) => ({ id, name: byId.get(id)?.name ?? DEFAULT_MEAL_NAMES[id], custom: false, position: byId.get(id)?.position ?? i * 10 }));
  const custom = rows.filter((r) => !isDefault(r.id)).map((r) => ({ id: r.id, name: r.name, custom: true, position: r.position }));
  return [...defaults, ...custom].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
}

/** Display name for a slot id, including removed custom slots that still have entries. */
export function mealName(id: string, slots: readonly MealSlot[] = mealSlots()): string {
  const s = slots.find((x) => x.id === id);
  if (s) return s.name;
  if (isDefault(id)) return DEFAULT_MEAL_NAMES[id];
  const r = db().get<{ name: string }>('SELECT name FROM meal_slots WHERE id = ?', [id]);
  return r?.name ?? (id ? id.charAt(0).toUpperCase() + id.slice(1) : 'Other');
}

/** The slot that fits the time of day best (used as the default when adding food). */
export function suggestedMeal(at: Date = new Date()): DefaultMealSlot {
  const h = at.getHours();
  if (h < 10.5) return 'breakfast';
  if (h < 14.5) return 'lunch';
  if (h >= 17 && h < 21.5) return 'dinner';
  return 'snack';
}

export function addMealSlot(name: string): string {
  const n = name.trim();
  if (!n) throw new Error('Name the meal.');
  const max = Math.max(...mealSlots().map((s) => s.position), 0);
  return insert('meal_slots', { name: n, position: max + 10 });
}

export function renameMealSlot(id: string, name: string): void {
  const n = name.trim();
  if (!n) return;
  const cur = mealSlots().find((s) => s.id === id);
  if (!cur) return;
  upsert('meal_slots', { id, name: n, position: cur.position });
}

export function removeMealSlot(id: string): void {
  if (isDefault(id)) return;
  remove('meal_slots', id);
}

/** Moves a slot one place up (-1) or down (+1), persisting positions for all slots. */
export function moveMealSlot(id: string, delta: -1 | 1): void {
  const list = mealSlots();
  const i = list.findIndex((s) => s.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  db().tx(() => {
    const t = now();
    list.forEach((s, k) => {
      const exists = db().get('SELECT id FROM meal_slots WHERE id = ?', [s.id]);
      if (exists) db().run('UPDATE meal_slots SET position = ?, name = ?, deleted_at = NULL, updated_at = ? WHERE id = ?', [k * 10, s.name, t, s.id]);
      else insert('meal_slots', { id: s.id, name: s.name, position: k * 10 }, { emit: false });
    });
  });
  emit('meal_slots');
}
