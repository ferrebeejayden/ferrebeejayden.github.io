/**
 * App start-up: open the database, run migrations, create singleton rows, seed the
 * built-in exercise library and restore any in-progress workout / rest timer.
 */
import '@/services/cryptoPolyfill';

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';

import { hasDb, setDb } from './driver';
import { migrate } from './migrations';
import { openAppDb } from './open';
import { seedExercises } from './repos/exercises';
import { ensureSingletons } from './repos/settings';

let started: Promise<void> | null = null;

export function bootstrap(): Promise<void> {
  if (!started) started = run();
  return started;
}

async function run() {
  if (hasDb()) return;
  const db = await openAppDb();
  setDb(db);
  migrate(db);
  db.tx(() => {
    ensureSingletons();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  });
  useWorkout.getState().hydrate();
  useRestTimer.getState().hydrate();
}
