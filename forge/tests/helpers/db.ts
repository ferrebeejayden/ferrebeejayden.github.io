import initSqlJs from 'sql.js';

import { db as getDb, setDb } from '@/db/driver';
import { migrate } from '@/db/migrations';
import { ensureSingletons } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';

/** Fresh in-memory database with the full schema. */
export async function freshDb() {
  const SQL = await initSqlJs();
  const db = createSqlJsDb(SQL);
  setDb(db);
  migrate(db);
  ensureSingletons();
  return db;
}

/**
 * The water and step goals of an install made before 1.8: the column defaults (10,000 steps,
 * 2,957 ml), never changed, so there is no goal history. Since 1.8 a new install starts without
 * these two goals (core/health/goals); tests about someone who has them start from this.
 */
export function withPre18Goals(): void {
  getDb().run('UPDATE preferences SET step_goal = 10000, water_goal_ml = 2957 WHERE id = ?', ['me']);
}
