/**
 * Premade workouts. Each exercise fills a movement slot with a preferred exercise (canonical
 * library ID) and a prescription: working sets, rep range, reps in reserve (RIR) and rest.
 * Main lifts get warm-up sets. When a user's equipment rules an exercise out, the slot's next
 * best fit is used instead (see planResolve.ts), so every session works at home, in a
 * machine-only gym or with bodyweight where it is meant to.
 *
 * Sessions live in one file per kind; every `kind` has several versions that differ by
 * emphasis, equipment or effort (see shared.ts for the programming rules and
 * tests/premadePlans.test.ts for the audit that keeps them honest).
 *
 * IDs are permanent: users' saved copies point back at them through `source_id`, so a session
 * may be improved but never renamed or removed.
 */
import type { PremadeSession } from '@/core/training/planTypes';

import { BODY_PART_SESSIONS } from './bodyPart';
import { CONDITIONING_SESSIONS, CORE_SESSIONS, MOBILITY_SESSIONS, RECOVERY_SESSIONS } from './conditioning';
import { FULL_BODY_SESSIONS } from './fullBody';
import { LEG_SESSIONS } from './legs';
import { PULL_SESSIONS } from './pull';
import { PUSH_SESSIONS } from './push';
import { STRENGTH_SESSIONS } from './strength';
import { LOWER_SESSIONS, UPPER_SESSIONS } from './upperLower';

export const PREMADE_SESSIONS: PremadeSession[] = [
  ...PUSH_SESSIONS,
  ...PULL_SESSIONS,
  ...LEG_SESSIONS,
  ...UPPER_SESSIONS,
  ...LOWER_SESSIONS,
  ...FULL_BODY_SESSIONS,
  ...BODY_PART_SESSIONS,
  ...STRENGTH_SESSIONS,
  ...CORE_SESSIONS,
  ...CONDITIONING_SESSIONS,
  ...MOBILITY_SESSIONS,
  ...RECOVERY_SESSIONS,
];

export const PREMADE_SESSION_MAP: ReadonlyMap<string, PremadeSession> = new Map(PREMADE_SESSIONS.map((s) => [s.id, s]));

export const getPremadeSession = (id: string): PremadeSession | null => PREMADE_SESSION_MAP.get(id) ?? null;

/** Sessions shown first in the "Premade workouts" library, in display order. */
export const FEATURED_SESSIONS: PremadeSession[] = PREMADE_SESSIONS.filter((s) => s.featured);

/** Other lettered variations of a session (Push B for Push A). See library.ts `versionsOf` for every version of a kind. */
export const variantsOf = (s: PremadeSession): PremadeSession[] => PREMADE_SESSIONS.filter((x) => x.group === s.group && x.id !== s.id);
