/**
 * The hold timer in the workout dock (one at a time). Not saved: a hold lasts seconds to a few
 * minutes, and a reload mid-hold simply shows the set unticked again.
 */
import { create } from 'zustand';

import { goNow, holdElapsedSec, startHold, type HoldState } from '@/core/training/hold';

interface HoldStore {
  hold: HoldState | null;
  /** Set when the target was reached and the cue played, so it plays once. */
  cued: boolean;
  start: (exId: string, setId: string, targetSec: number | null) => void;
  /** Starts the clock now (skips the rest of the get-ready count). */
  go: () => void;
  /** Stops and returns the whole seconds held (0 if stopped during the get-ready count). */
  stop: () => number;
  cancel: () => void;
  markCued: () => void;
}

export const useHold = create<HoldStore>((set, get) => ({
  hold: null,
  cued: false,
  start: (exId, setId, targetSec) => set({ hold: startHold(exId, setId, targetSec, Date.now()), cued: false }),
  go: () => {
    const h = get().hold;
    if (h) set({ hold: goNow(h, Date.now()) });
  },
  stop: () => {
    const h = get().hold;
    set({ hold: null, cued: false });
    return h ? holdElapsedSec(h, Date.now()) : 0;
  },
  cancel: () => set({ hold: null, cued: false }),
  markCued: () => set({ cued: true }),
}));
