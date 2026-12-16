/**
 * Opt-in generator for the browser end-to-end check (e2e/pwa.spec.cjs), not a regular test:
 *   FORGE_E2E_SEED_OUT=/some/dir npx vitest run tests/e2eSeed.gen.test.ts
 * Writes onboarded databases in the format the previous web build stored them, so the e2e run
 * also exercises the upgrade from the old single-key IndexedDB format:
 *   small.sqlite: just past onboarding (built-in exercise library, a goal, one weigh-in, and
 *                 water added to Home)
 *   large.sqlite: the same plus years of history (tests/helpers/largeDb.ts)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { setDb } from '@/db/driver';
import { migrate } from '@/db/migrations';
import { logMeasurement } from '@/db/repos/body';
import { seedExercises } from '@/db/repos/exercises';
import { ensureSingletons, getPreferences, setGoal, updatePreferences, updateProfile } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';
import { addWidget } from '@/features/home/layout';

import { fillLargeDb } from './helpers/largeDb';

const OUT = process.env.FORGE_E2E_SEED_OUT;

async function onboarded() {
  const SQL = await initSqlJs();
  const db = createSqlJsDb(SQL);
  setDb(db);
  migrate(db);
  db.tx(() => {
    ensureSingletons();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    updateProfile({ display_name: 'E2E Lifter', sex: 'male', height_cm: 180, onboarded_at: Date.now() });
    setGoal({
      type: 'muscle_building',
      started_on: new Date().toISOString().slice(0, 10),
      start_weight_kg: 80,
      target_weight_kg: 84,
      target_body_fat: null,
      calorie_strategy: 'lean_bulk',
      custom_adjust_kcal: null,
      notes: null,
    });
    logMeasurement({ kind: 'weight', value: 80 });
    // A Home the user arranged: water added. Arranged Homes are kept through updates, and the
    // e2e run uses the water widget's one-tap glass to write, reload and compare.
    updatePreferences({ dashboard: addWidget(getPreferences().dashboard, 'water') });
  });
  return db;
}

describe.runIf(OUT)('e2e seed databases', () => {
  it('writes small.sqlite and large.sqlite', async () => {
    mkdirSync(OUT!, { recursive: true });
    const small = await onboarded();
    writeFileSync(join(OUT!, 'small.sqlite'), small.raw.export());
    const large = await onboarded();
    const counts = fillLargeDb(large);
    const bytes = large.raw.export();
    writeFileSync(join(OUT!, 'large.sqlite'), bytes);
    writeFileSync(join(OUT!, 'large.json'), JSON.stringify({ counts, bytes: bytes.length }));
    expect(counts.workouts).toBe(1500);
  }, 120_000);
});
