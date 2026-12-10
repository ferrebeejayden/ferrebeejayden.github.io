/**
 * App start-up: open the database, run migrations (with a safety copy, see safeMigrate.ts),
 * create singleton rows, seed the built-in exercise library and restore any in-progress
 * workout / rest timer.
 */
import '@/services/cryptoPolyfill';

import { Platform } from 'react-native';

import { EXERCISE_LIBRARY_VERSION, exerciseLibrary } from '@/data/exercises/library';
import { seedSeenVersion } from '@/features/app/notices';
import { startProgression } from '@/features/progression/state';
import { seedTutorial } from '@/features/tutorial/state';
import { APP_VERSION } from '@/services/version';
import { preloadMirror } from '@/state/mirror';
import { TIMER_MIRROR_KEY, useRestTimer } from '@/state/timer';
import { DRAFT_MIRROR_KEY, useWorkout } from '@/state/workout';

import { hasDb, setDb } from './driver';
import { migrateWithBackup, openAppDb } from './open';
import { seedExercises } from './repos/exercises';
import { ensureSingletons, getProfile } from './repos/settings';

let started: Promise<void> | null = null;

export function bootstrap(): Promise<void> {
  if (!started)
    started = run().catch((e: unknown) => {
      started = null; // allow a retry (e.g. after another tab handed over)
      throw e;
    });
  return started;
}

async function run() {
  if (hasDb()) return;
  const db = await openAppDb();
  setDb(db);
  let existed = false;
  try {
    existed = (await migrateWithBackup(db)).from > 0;
  } catch (e) {
    setDb(null); // the in-memory copy is half-migrated; nothing may read or write it
    throw e;
  }
  db.tx(() => {
    ensureSingletons();
    // The library is only built when its version changed (not on a normal start).
    seedExercises(exerciseLibrary, EXERCISE_LIBRARY_VERSION);
    const onboarded = getProfile().onboarded_at != null;
    // "What's new" bookkeeping: someone who already used an earlier version sees the notes once.
    seedSeenVersion(APP_VERSION, existed && onboarded);
    // The app tour: people who finished setup before it existed (or restored a backup here) never get it by surprise.
    seedTutorial(onboarded);
  });
  // Web: the IndexedDB copy of the workout survives the browser process being killed, which
  // the localStorage copy may not (see state/mirror.ts). Read it before restoring.
  if (Platform.OS === 'web') await preloadMirror([DRAFT_MIRROR_KEY, TIMER_MIRROR_KEY]);
  useWorkout.getState().hydrate();
  useRestTimer.getState().hydrate();
  // Seen levels and achievements catch up shortly after start, off the start-up path.
  startProgression();
}
