/**
 * Food search pools are cached between keystrokes; these check the cache never shows
 * stale results and that recently logged foods come first.
 */
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { EMPTY_NUTRIENTS, type ReferenceFood } from '@/core/types';
import { db, setDb } from '@/db/driver';
import { migrate } from '@/db/migrations';
import { deleteFood, logFood, saveFood, searchFoodHits, setFavorite, setReferenceFoodSource } from '@/db/repos/nutrition';
import { ensureSingletons } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';

const n = (kcal: number) => ({ ...EMPTY_NUTRIENTS, kcal });
const REFS: ReferenceFood[] = [
  { id: 'usda-yog00001', name: 'Yogurt, Greek, plain, nonfat', category: 'dairy', per100g: n(59), servings: [] },
  { id: 'usda-yog00002', name: 'Yogurt, Greek, plain, whole milk', category: 'dairy', per100g: n(97), servings: [] },
  { id: 'usda-yog00003', name: 'Yogurt, Greek, strawberry, lowfat', category: 'dairy', per100g: n(105), servings: [] },
];
const names = (q: string, tab: Parameters<typeof searchFoodHits>[1] = 'all') => searchFoodHits(q, tab, 20).map((f) => f.name);

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
  setReferenceFoodSource(() => REFS);
});
beforeEach(() => {
  const d = createSqlJsDb(SQL);
  migrate(d);
  setDb(d);
  ensureSingletons();
});

describe('cached search pools', () => {
  it('new, renamed and deleted foods show up (or vanish) on the next keystroke', () => {
    expect(names('oat')).toEqual([]);
    const id = saveFood({ name: 'Oat bar', servings: [], per100: n(400) });
    expect(names('oat')).toEqual(['Oat bar']);
    saveFood({ id, name: 'Flapjack', servings: [], per100: n(400) });
    expect(names('oat')).toEqual([]);
    expect(names('flap')).toEqual(['Flapjack']);
    deleteFood(id);
    expect(names('flap')).toEqual([]);
  });

  it('a different database (e.g. after restore) never reuses the old pool', () => {
    saveFood({ name: 'Oat bar', servings: [], per100: n(400) });
    expect(names('oat')).toEqual(['Oat bar']);
    const d = createSqlJsDb(SQL);
    migrate(d);
    setDb(d);
    ensureSingletons();
    expect(names('oat')).toEqual([]);
  });

  it('catches writes that bypass the change bus', () => {
    const id = saveFood({ name: 'Oat bar', servings: [], per100: n(400) });
    expect(names('oat')).toEqual(['Oat bar']);
    db().run('UPDATE foods SET deleted_at = 5, updated_at = updated_at + 1 WHERE id = ?', [id]);
    expect(names('oat')).toEqual([]);
  });

  it('recently logged foods rank first, then favourites; results come back in full', () => {
    expect(names('greek yogurt')[0]).toBe('Yogurt, Greek, plain, nonfat');
    logFood({ foodId: 'usda-yog00003', date: '2026-12-01', meal: 'breakfast', quantity: 170, unit: 'g' });
    expect(names('greek yogurt')[0]).toBe('Yogurt, Greek, strawberry, lowfat');
    expect(names('greek yogurt', 'recent')).toEqual(['Yogurt, Greek, strawberry, lowfat']);
    setFavorite('usda-yog00002', true);
    expect(names('greek yogurt', 'favorites')).toEqual(['Yogurt, Greek, plain, whole milk']);
    const [hit] = searchFoodHits('strawberry', 'all', 1);
    expect(hit).toMatchObject({ id: 'usda-yog00003', per100: { kcal: 105 }, isReference: false });
  });

  it('"My foods" searches every food, not just the first 2,000 by name', () => {
    db().tx(() => {
      for (let i = 0; i < 2100; i++) saveFood({ name: `Aaa food ${String(i).padStart(4, '0')}`, servings: [], per100: n(100) });
    });
    saveFood({ name: 'Zucchini fritters', servings: [], per100: n(180) });
    expect(names('zucchini', 'mine')).toEqual(['Zucchini fritters']);
  });
});
