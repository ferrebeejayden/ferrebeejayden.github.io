/**
 * Training plan links and the one-line description of a plan (My training plans, /programs).
 * The library of ready-made plans and the plan builder live under Training plans (/plans).
 */
import type { Href } from 'expo-router';

import type { Program } from '@/db/repos/programs';

import { isWeekly } from './planWeek';

/** The guided plan builder (owned by the plans screens). */
export const BUILD_PLAN_HREF = '/plans/build' as Href;

/** "Upper / lower split · 4 days a week" from the plan's description fields. */
export function planFacts(p: Pick<Program, 'cycleDays' | 'scheduleMode' | 'meta'> & { workoutDays: number }): string {
  const days = p.meta?.daysPerWeek ?? p.workoutDays;
  const freq = isWeekly(p) ? `${days} day${days === 1 ? '' : 's'} a week` : `${p.workoutDays} workout${p.workoutDays === 1 ? '' : 's'} per ${p.cycleDays}-day rotation`;
  const split = p.meta?.split?.trim();
  return [split ? (/split$/i.test(split) ? split : `${split} split`) : null, freq].filter(Boolean).join(' · ');
}

/** Every plan the user made, by status (My training plans). */
export const MY_PLANS_HREF = '/programs' as Href;
