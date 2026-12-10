/**
 * The app tour as a small state machine (pure: no React, no database).
 *
 * Saved per device in kv `tutorial.v1` as { status, step }:
 * - `pending`: not seen yet (set when a first setup finishes, or by "Show the app tour"); it
 *   starts on the next visit to Home and resumes at `step` after a reload.
 * - `done`: finished ("Create my training plan" or "Maybe later" on the last step).
 * - `skipped`: closed early with Skip (or Esc / the back button).
 * No saved state means the person used Forge before the tour existed (or restored a backup on
 * this device): the tour never starts by itself for them.
 */

export type TutorialStatus = 'pending' | 'done' | 'skipped';

export interface TutorialSaved {
  status: TutorialStatus;
  /** The step shown last (0-based). */
  step: number;
}

export interface TutorialState {
  /** What is saved on the device (null: nothing saved). */
  saved: TutorialSaved | null;
  /** The tour is on screen. */
  running: boolean;
  /** The step on screen (0-based). */
  step: number;
  /** Number of steps. */
  total: number;
}

export type TutorialAction =
  | { type: 'start' }
  | { type: 'replay' }
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'skip' }
  | { type: 'finish' }
  | { type: 'sync'; saved: TutorialSaved | null };

const clampStep = (n: number, total: number): number => Math.max(0, Math.min(total - 1, Math.floor(Number.isFinite(n) ? n : 0)));

export function initialTutorialState(saved: TutorialSaved | null, total: number): TutorialState {
  return { saved, running: false, step: saved ? clampStep(saved.step, total) : 0, total };
}

/**
 * - start: a pending tour opens at its saved step (anything else: no change).
 * - replay: opens at the first step and is pending again until finished or skipped.
 * - next / back: move one step (next on the last step finishes); ignored when not running.
 * - skip: closes the tour and saves `skipped`; finish: closes it and saves `done`.
 * - sync: the saved state changed elsewhere (another tab, all data deleted); a running tour
 *   keeps going unless its saved state is gone or no longer pending.
 */
export function tutorialReducer(s: TutorialState, a: TutorialAction): TutorialState {
  const last = s.total - 1;
  switch (a.type) {
    case 'start': {
      if (s.running || s.saved?.status !== 'pending') return s;
      const step = clampStep(s.saved.step, s.total);
      return { ...s, running: true, step, saved: { status: 'pending', step } };
    }
    case 'replay':
      return { ...s, running: true, step: 0, saved: { status: 'pending', step: 0 } };
    case 'next':
      if (!s.running) return s;
      if (s.step >= last) return tutorialReducer(s, { type: 'finish' });
      return { ...s, step: s.step + 1, saved: { status: 'pending', step: s.step + 1 } };
    case 'back':
      if (!s.running || s.step === 0) return s;
      return { ...s, step: s.step - 1, saved: { status: 'pending', step: s.step - 1 } };
    case 'skip':
      if (!s.running) return s;
      return { ...s, running: false, saved: { status: 'skipped', step: s.step } };
    case 'finish':
      if (!s.running) return s;
      return { ...s, running: false, step: last, saved: { status: 'done', step: last } };
    case 'sync': {
      const keep = s.running && a.saved?.status === 'pending';
      return { ...s, saved: a.saved, running: keep, step: keep ? s.step : a.saved ? clampStep(a.saved.step, s.total) : 0 };
    }
  }
}

/** Reads a saved value defensively (anything unexpected counts as nothing saved). */
export function parseTutorialSaved(raw: unknown): TutorialSaved | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { status?: unknown; step?: unknown };
  if (r.status !== 'pending' && r.status !== 'done' && r.status !== 'skipped') return null;
  const step = typeof r.step === 'number' && Number.isFinite(r.step) ? Math.max(0, Math.floor(r.step)) : 0;
  return { status: r.status, step };
}

/**
 * Start-up rule for people who used Forge before the tour existed: a device with a finished
 * setup and nothing saved is marked done, so an update never sends anyone through the tour.
 * Returns what to save (null: nothing to change).
 */
export function seedForExistingUser(saved: TutorialSaved | null, onboarded: boolean): TutorialSaved | null {
  if (saved || !onboarded) return null;
  return { status: 'done', step: 0 };
}

/** The tour opens by itself only when it is pending and Home is on screen. */
export const shouldAutoStart = (s: Pick<TutorialState, 'saved' | 'running'>, onHome: boolean): boolean => onHome && !s.running && s.saved?.status === 'pending';
