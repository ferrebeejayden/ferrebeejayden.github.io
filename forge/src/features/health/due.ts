/**
 * "Due now": the reminders whose time has passed today and whose thing isn't done yet, read
 * from the database for core/health/reminders' `dueReminders`. Shown on the Health tab where
 * reminders can't pop up (the web app, or a phone without notification permission).
 */
import type { Href } from 'expo-router';

import { addDays, startOfDayMs, today, weekday, type DayKey } from '@/core/dates';
import { dueReminders, firstOccurrence, parseExtraReminders, type DueFacts, type DueKey, type DueReminder } from '@/core/health/reminders';
import { db } from '@/db/driver';
import { ALIVE } from '@/db/helpers';
import { photoDates } from '@/db/repos/body';
import { effectiveMetric, getCheckin, waterTotal } from '@/db/repos/health';
import { listScheduled } from '@/db/repos/programs';
import { getPreferences, getProfile } from '@/db/repos/settings';
import { currentBackupReminder, syncLooksOn } from '@/features/app/notices';
import { normalizePhotoSchedule, reminderDays } from '@/features/body/photoSchedule';

/** Tables whose writes can change what is due. */
export const DUE_TABLES = [
  'preferences',
  'profile',
  'scheduled_workouts',
  'workout_sessions',
  'body_measurements',
  'food_entries',
  'hydration_logs',
  'activity_days',
  'recovery_checkins',
  'nutrition_checkins',
  'progress_photos',
];

export const DUE_ROUTES: Record<DueKey, Href> = {
  workout: '/training',
  meal: '/nutrition',
  water: '/health/water',
  weigh_in: '/body/weight',
  steps: '/health/activity',
  readiness_checkin: '/health/recovery',
  weekly_checkin: '/nutrition/checkin',
  bedtime: '/health/sleep',
  photos: '/body/photos',
  backup: '/settings/data',
};

/**
 * What Health's "Due now" lists. The rest is already in front of the user where it belongs:
 * today's workout on Training and Home, meals and the weekly check-in on Nutrition, and the
 * backup reminder on Home.
 */
export const HEALTH_DUE_KEYS: ReadonlySet<DueKey> = new Set<DueKey>(['water', 'weigh_in', 'steps', 'readiness_checkin', 'bedtime', 'photos']);

const minuteOf = (ms: number | null | undefined, day: DayKey) => (ms == null ? null : Math.floor((ms - startOfDayMs(day)) / 60000));

function maxAt(sql: string, params: (string | number)[]): number | null {
  return db().get<{ at: number | null }>(sql, params)?.at ?? null;
}

/** Today's facts, at `now`. */
export function dueFacts(now: Date = new Date()): DueFacts {
  const t = today();
  const prefs = getPreferences();
  const n = prefs.notifications;
  const planned = listScheduled(t, t).find((s) => s.kind === 'workout' && s.status === 'planned');
  const weekly = n.weekly_checkin;
  // The most recent check-in day on or before today.
  const lastCheckinDay = firstOccurrence(addDays(t, -6), { freq: 'WEEKLY', weekday: weekly.weekday });
  const photos = normalizePhotoSchedule(n.progress_photos);
  const shots = photoDates();
  let backupDue = false;
  try {
    backupDue = currentBackupReminder({ syncOn: syncLooksOn(prefs.sync_enabled) }).show;
  } catch {
    backupDue = false;
  }
  return {
    nowMin: now.getHours() * 60 + now.getMinutes(),
    weekday: weekday(t),
    plannedWorkout: planned ? (planned.template_name ?? planned.title ?? 'Workout') : null,
    weighedInToday: !!db().get(`SELECT id FROM body_measurements WHERE kind = 'weight' AND date = ? AND ${ALIVE} LIMIT 1`, [t]),
    lastFoodMin: minuteOf(maxAt(`SELECT MAX(created_at) AS at FROM food_entries WHERE date = ? AND ${ALIVE}`, [t]), t),
    lastDrinkMin: minuteOf(maxAt(`SELECT MAX(logged_at) AS at FROM hydration_logs WHERE date = ? AND ${ALIVE}`, [t]), t),
    waterMl: waterTotal(t),
    waterGoalMl: prefs.water_goal_ml,
    steps: effectiveMetric(t, t, 'steps', prefs.health_priority).get(t)?.value ?? null,
    stepGoal: prefs.step_goal,
    checkedInToday: !!getCheckin(t),
    weeklyCheckinDone: (maxAt(`SELECT MAX(created_at) AS at FROM nutrition_checkins WHERE ${ALIVE}`, []) ?? 0) >= startOfDayMs(lastCheckinDay),
    bedtime: getProfile().sleep_bedtime,
    photosDueToday: photos.enabled && !shots.includes(t) && reminderDays(photos, shots[0] ?? null, t, 1)[0] === t,
    backupDue,
  };
}

/** What is due right now (empty when nothing is). Never throws. */
export function dueNow(now: Date = new Date()): DueReminder[] {
  try {
    const n = getPreferences().notifications;
    return dueReminders(n, parseExtraReminders(n), dueFacts(now));
  } catch {
    return [];
  }
}
