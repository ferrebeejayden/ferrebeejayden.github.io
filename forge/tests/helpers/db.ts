import initSqlJs from 'sql.js';

import { setDb } from '@/db/driver';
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
