/**
 * Favourite premade plans and workouts (1.6): by library id in `bookmarks`, without copying
 * anything, kept through a backup and restore.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { PREMADE_PLANS, PREMADE_SESSIONS } from '@/data/premade';
import { db } from '@/db/driver';
import { applyRows, exportBackup } from '@/db/repos/backup';
import { favoriteIds, isFavorite, setFavorite, toggleFavorite } from '@/db/repos/bookmarks';
import { listTemplates } from '@/db/repos/templates';

import { freshDb } from './helpers/db';

const plan = PREMADE_PLANS[0]!.id;
const plan2 = PREMADE_PLANS[1]!.id;
const session = PREMADE_SESSIONS[0]!.id;
const live = () => db().all<{ id: string; kind: string; ref_id: string }>(`SELECT id, kind, ref_id FROM bookmarks WHERE deleted_at IS NULL`);

beforeEach(async () => {
  await freshDb();
});

describe('premade favourites', () => {
  it('stars and un-stars by library id, plans and workouts apart, copying nothing', () => {
    expect(favoriteIds('premade_plan')).toEqual([]);
    expect(toggleFavorite('premade_plan', plan)).toBe(true);
    expect(isFavorite('premade_plan', plan)).toBe(true);
    expect(isFavorite('premade_session', plan)).toBe(false);
    setFavorite('premade_session', session, true);
    setFavorite('premade_plan', plan2, true);
    expect(favoriteIds('premade_plan')).toEqual([plan, plan2]);
    expect(favoriteIds('premade_session')).toEqual([session]);
    expect(listTemplates()).toHaveLength(0);
    expect(toggleFavorite('premade_plan', plan)).toBe(false);
    expect(favoriteIds('premade_plan')).toEqual([plan2]);
  });

  it('starring twice keeps one row; starring again brings the old row back', () => {
    setFavorite('premade_plan', plan, true);
    setFavorite('premade_plan', plan, true);
    expect(live()).toHaveLength(1);
    const id = live()[0]!.id;
    setFavorite('premade_plan', plan, false);
    setFavorite('premade_plan', plan, false);
    expect(live()).toHaveLength(0);
    setFavorite('premade_plan', plan, true);
    expect(live().map((r) => r.id)).toEqual([id]);
    expect(db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM bookmarks`)!.n).toBe(1);
  });

  it('travels in a backup and comes back on restore', async () => {
    setFavorite('premade_plan', plan, true);
    setFavorite('premade_session', session, true);
    const b = exportBackup();
    expect((b.tables.bookmarks ?? []).map((r) => r.ref_id).sort()).toEqual([plan, session].sort());
    await freshDb();
    expect(favoriteIds('premade_plan')).toEqual([]);
    applyRows(b.tables as never, b.tombstones);
    expect(favoriteIds('premade_plan')).toEqual([plan]);
    expect(favoriteIds('premade_session')).toEqual([session]);
  });
});
