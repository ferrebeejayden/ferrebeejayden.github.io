/**
 * Mobility, stretching and yoga sessions (HH-17). Stored in `cardio_sessions` with one of these
 * activities, so they get the same date, duration, notes, source and import handling, but they
 * are kept apart from cardio everywhere: not in cardio lists or totals, no calorie estimate, no
 * endurance experience, and a calendar day with only mobility isn't a cardio day.
 *
 * Pure (tests/mobility.test.ts).
 */
import { addDays, startOfWeek, type DayKey } from '@/core/dates';

export const MOBILITY_ACTIVITIES = ['mobility', 'stretching', 'yoga'] as const;
export type MobilityActivity = (typeof MOBILITY_ACTIVITIES)[number];

export const MOBILITY_LABELS: Record<MobilityActivity, string> = { mobility: 'Mobility', stretching: 'Stretching', yoga: 'Yoga' };

export const isMobilityActivity = (a: string | null | undefined): a is MobilityActivity => !!a && (MOBILITY_ACTIVITIES as readonly string[]).includes(a);

/** For SQL: `activity NOT IN (${MOBILITY_SQL})`. The values are constants, never user input. */
export const MOBILITY_SQL = MOBILITY_ACTIVITIES.map((a) => `'${a}'`).join(',');

/** Longest session accepted (minutes): typos like 600 for 60 are caught. */
export const MOBILITY_MAX_MIN = 300;

export function validateMobility(i: { activity: string; durationMin: number | null | undefined }): string | null {
  if (!isMobilityActivity(i.activity)) return 'Choose mobility, stretching or yoga.';
  if (i.durationMin == null || !Number.isFinite(i.durationMin) || i.durationMin <= 0) return 'Enter how many minutes.';
  if (i.durationMin > MOBILITY_MAX_MIN) return `Enter up to ${MOBILITY_MAX_MIN} minutes.`;
  return null;
}

export interface MobilityWeek {
  /** First day of the week. */
  from: DayKey;
  sessions: number;
  minutes: number;
  /** Days in the week with at least one session. */
  days: number;
}

/**
 * Sessions, minutes and active days for the last `count` calendar weeks ending with the week of
 * `date`, oldest first.
 */
export function mobilityWeeks(rows: readonly { date: DayKey; duration_sec: number }[], date: DayKey, weekStart: number, count: number): MobilityWeek[] {
  const last = startOfWeek(date, weekStart);
  const out: MobilityWeek[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const from = addDays(last, -7 * i);
    const to = addDays(from, 6);
    const inWeek = rows.filter((r) => r.date >= from && r.date <= to);
    out.push({ from, sessions: inWeek.length, minutes: Math.round(inWeek.reduce((a, r) => a + r.duration_sec, 0) / 60), days: new Set(inWeek.map((r) => r.date)).size });
  }
  return out;
}
