/**
 * Pantry (`pantry_items`, 1.6): food the person already has. Grocery lists take it off what
 * to buy, and after cooking a planned day the person can (when they say yes) use it up.
 *
 * Quantities stay in the unit they were entered in. They are compared with plan grams only
 * through a conversion that is exact (mass) or specific to the food (its own volume or piece
 * serving); anything else is shown but never subtracted.
 */
import { isPackUnit, toGrams, type GramsConversion } from '@/core/nutrition/purchase';

import { emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, update } from '../../helpers';
import { getFood } from './common';

export interface PantryItem {
  id: string;
  foodId: string | null;
  name: string;
  quantity: number | null;
  unit: string | null;
  notes: string | null;
  /** The quantity in grams, when Forge can convert it for this food. */
  grams: number | null;
  conversion: GramsConversion | null;
}

interface PantryRow {
  id: string;
  food_id: string | null;
  name: string;
  quantity: number | null;
  unit: string | null;
  notes: string | null;
}

const MAX_QTY = 100000;

function mapItem(r: PantryRow): PantryItem {
  const food = r.food_id ? getFood(r.food_id, { includeDeleted: true }) : null;
  const conversion = r.quantity != null && r.unit ? toGrams(Number(r.quantity), r.unit, food?.servings ?? []) : null;
  return {
    id: r.id,
    foodId: r.food_id ?? null,
    name: r.name,
    quantity: r.quantity == null ? null : Number(r.quantity),
    unit: r.unit ?? null,
    notes: r.notes ?? null,
    grams: r.food_id && conversion ? Math.round(conversion.grams * 100) / 100 : null,
    conversion: r.food_id ? conversion : null,
  };
}

export function listPantry(): PantryItem[] {
  return db().all<PantryRow>(`SELECT * FROM pantry_items WHERE ${ALIVE} ORDER BY name COLLATE NOCASE, created_at`).map(mapItem);
}

export interface PantryInput {
  foodId?: string | null;
  name: string;
  quantity?: number | null;
  unit?: string | null;
  notes?: string | null;
}

function validate(i: Partial<PantryInput>): void {
  if (i.name !== undefined && !i.name.trim()) throw new Error('Name the item.');
  if (i.quantity != null && (!Number.isFinite(i.quantity) || i.quantity < 0 || i.quantity > MAX_QTY)) throw new Error('Enter an amount between 0 and 100,000.');
  if (i.quantity != null && i.unit != null && !isPackUnit(i.unit)) throw new Error('Choose a unit.');
}

export function addPantryItem(i: PantryInput): string {
  validate(i);
  return insert('pantry_items', {
    food_id: i.foodId ?? null,
    name: i.name.trim().slice(0, 120),
    quantity: i.quantity ?? null,
    unit: i.quantity != null ? (i.unit ?? 'g') : null,
    notes: i.notes?.trim().slice(0, 200) || null,
  });
}

export function updatePantryItem(id: string, patch: Partial<PantryInput>): void {
  validate(patch);
  const row: Record<string, string | number | null> = {};
  if (patch.name !== undefined) row.name = patch.name.trim().slice(0, 120);
  if (patch.foodId !== undefined) row.food_id = patch.foodId;
  if (patch.quantity !== undefined) row.quantity = patch.quantity;
  if (patch.unit !== undefined) row.unit = patch.unit;
  if (patch.notes !== undefined) row.notes = patch.notes?.trim().slice(0, 200) || null;
  update('pantry_items', id, row);
}

/** Soft-deletes an item (undo with `restorePantryItem`). */
export function removePantryItem(id: string): void {
  update('pantry_items', id, { deleted_at: Date.now() });
}

export function restorePantryItem(id: string): void {
  update('pantry_items', id, { deleted_at: null });
}

/** Grams on hand per food id (rows that can be converted), and rows that can't be. */
export function pantryByFood(items: readonly PantryItem[] = listPantry()): Map<string, { grams: number; unconverted: PantryItem[] }> {
  const out = new Map<string, { grams: number; unconverted: PantryItem[] }>();
  for (const it of items) {
    if (!it.foodId) continue;
    const cur = out.get(it.foodId) ?? { grams: 0, unconverted: [] };
    if (it.grams != null) cur.grams += it.grams;
    else cur.unconverted.push(it);
    out.set(it.foodId, cur);
  }
  return out;
}

/** What using up the pantry would change: per row, the amount left (0 = used up). */
export interface PantryUse {
  id: string;
  name: string;
  foodId: string;
  /** Grams taken from this row. */
  grams: number;
  before: number;
  after: number;
  unit: string;
}

/** Plans taking `uses` (grams per food) out of the pantry, oldest rows first. Writes nothing. */
export function planPantryUse(uses: readonly { foodId: string; grams: number }[], items: readonly PantryItem[] = listPantry()): PantryUse[] {
  const out: PantryUse[] = [];
  const need = new Map<string, number>();
  for (const u of uses) if (u.grams > 0) need.set(u.foodId, (need.get(u.foodId) ?? 0) + u.grams);
  for (const it of items) {
    if (!it.foodId || it.grams == null || !(it.grams > 0) || it.quantity == null || !it.unit) continue;
    const left = need.get(it.foodId) ?? 0;
    if (!(left > 0)) continue;
    const take = Math.min(left, it.grams);
    const perUnit = it.grams / it.quantity;
    const after = Math.max(0, Math.round((it.quantity - take / perUnit) * 1000) / 1000);
    out.push({ id: it.id, name: it.name, foodId: it.foodId, grams: Math.round(take * 10) / 10, before: it.quantity, after: after < 0.001 ? 0 : after, unit: it.unit });
    need.set(it.foodId, left - take);
  }
  return out;
}

/** Applies planned uses: lowers quantities and removes rows that reach zero. */
export function applyPantryUse(uses: readonly PantryUse[]): void {
  db().tx(() => {
    for (const u of uses) update('pantry_items', u.id, u.after > 0 ? { quantity: u.after } : { quantity: 0, deleted_at: Date.now() }, { emit: false });
  });
  emit('pantry_items');
}

/** Puts the pantry back as it was before `applyPantryUse(uses)`. */
export function undoPantryUse(uses: readonly PantryUse[]): void {
  db().tx(() => {
    for (const u of uses) update('pantry_items', u.id, { quantity: u.before, deleted_at: null }, { emit: false });
  });
  emit('pantry_items');
}
