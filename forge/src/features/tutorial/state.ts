/**
 * The app tour's saved state (kv `tutorial.v1`, device-local like the other notices: not in
 * backups or sync) and the running tour (a small store the overlay reads).
 *
 * Public API for other screens:
 * - `replayTutorial()`: shows the tour again from the first step (Profile › Help & about).
 * - `startTutorial()`: opens a pending tour (the overlay calls it on Home).
 * - `markTutorialPending()`: a first setup finished (onboarding's save).
 * - `seedTutorial(onboarded)`: start-up; marks it done for people who used Forge before it existed.
 */
import { create } from 'zustand';

import { subscribe } from '@/db/bus';
import { hasDb } from '@/db/driver';
import { kvGet, kvSet } from '@/db/helpers';

import { initialTutorialState, parseTutorialSaved, seedForExistingUser, tutorialReducer, type TutorialAction, type TutorialSaved, type TutorialState } from './machine';
import { TUTORIAL_STEPS } from './steps';

export const TUTORIAL_KEY = 'tutorial.v1';

export function readTutorial(): TutorialSaved | null {
  if (!hasDb()) return null;
  return parseTutorialSaved(kvGet<unknown>(TUTORIAL_KEY, null));
}

/** A first setup finished: the tour starts on the first visit to Home. */
export function markTutorialPending(): void {
  kvSet(TUTORIAL_KEY, { status: 'pending', step: 0 } satisfies TutorialSaved);
}

/**
 * Start-up (after migrations): someone who finished setup before this version has nothing
 * saved, so the tour is marked done and never starts by itself. Returns whether it wrote.
 */
export function seedTutorial(onboarded: boolean): boolean {
  const s = seedForExistingUser(readTutorial(), onboarded);
  if (s) kvSet(TUTORIAL_KEY, s);
  return !!s;
}

export const useTutorial = create<TutorialState>(() => initialTutorialState(null, TUTORIAL_STEPS.length));

/** Applies an action; what is saved on the device follows (the tour resumes after a reload). */
export function dispatchTutorial(a: TutorialAction): void {
  const before = useTutorial.getState();
  // Act on what is saved now (another tab may have finished it; "Delete all data" clears it).
  const base = a.type === 'start' || a.type === 'replay' ? tutorialReducer(before, { type: 'sync', saved: readTutorial() }) : before;
  const after = tutorialReducer(base, a);
  if (after !== before) useTutorial.setState(after, true);
  // A sync adopts what is already saved, so it never writes. (Writing it back on every start made
  // the web build save the whole database before Home appeared.)
  if (a.type !== 'sync' && after.saved && hasDb() && JSON.stringify(after.saved) !== JSON.stringify(base.saved)) kvSet(TUTORIAL_KEY, after.saved);
}

export const startTutorial = () => dispatchTutorial({ type: 'start' });
export const replayTutorial = () => dispatchTutorial({ type: 'replay' });
export const tutorialNext = () => dispatchTutorial({ type: 'next' });
export const tutorialBack = () => dispatchTutorial({ type: 'back' });
export const skipTutorial = () => dispatchTutorial({ type: 'skip' });
export const finishTutorial = () => dispatchTutorial({ type: 'finish' });

/** Keeps the store in step with what is saved (call once while the tabs are mounted). */
export function watchTutorial(): () => void {
  const sync = () => dispatchTutorial({ type: 'sync', saved: readTutorial() });
  sync();
  return subscribe([`kv:${TUTORIAL_KEY}`, 'kv'], sync);
}
