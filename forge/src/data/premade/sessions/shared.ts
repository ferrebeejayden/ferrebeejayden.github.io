/**
 * Shorthand shared by the premade session files.
 *
 * Programming notes (evidence-informed, deliberately conservative):
 * - Compound lifts 5–12 reps at 1–3 RIR with 2–3+ minutes' rest; isolation work 10–20 reps at
 *   0–2 RIR with 60–90 s rest. Strength sessions use 3–5 reps on the main lifts with 3–5
 *   minutes' rest.
 * - Main lifts come first, isolation work after (a pre-exhaust exercise says so in its notes).
 * - At most about 12 direct sets per muscle and 28 working sets per session; low-volume,
 *   high-effort sessions use 1–2 sets per exercise taken close to failure.
 * - Two exercises with the same movement and equipment in one session carry a note saying why.
 * - Variations of a kind (Push, Pull, Legs…) change the emphasis, the equipment or the effort,
 *   not just the order, so every version is worth choosing (checked by tests).
 */
import type { PremadeExercise } from '@/core/training/planTypes';
import type { SlotId } from '@/core/training/slots';

/** Exercise shorthand: slot, preferred exercise, sets, rep range, RIR, rest (seconds). */
export function x(slot: SlotId, exerciseId: string | undefined, sets: number, reps: [number, number] | null, rir: number | null, restSec: number, extra: Partial<PremadeExercise> = {}): PremadeExercise {
  return { slot, exerciseId, sets, repMin: reps?.[0] ?? null, repMax: reps?.[1] ?? null, rir, restSec, ...extra };
}

/** Timed work (cardio, holds, carries, stretches): sets of `seconds` each, no rep target or RIR. */
export function timed(slot: SlotId, exerciseId: string, sets: number, seconds: number, restSec: number, extra: Partial<PremadeExercise> = {}): PremadeExercise {
  return { slot, exerciseId, sets, repMin: null, repMax: null, rir: null, restSec, durationSec: seconds, ...extra };
}

/** Easier pull-up options, tried in order when the user can't do (or has no bar for) pull-ups. */
export const PULL_UP_ALTS = ['pull-up-assisted-machine', 'lat-pulldown-neutral-grip', 'pull-up-band-assisted'];
