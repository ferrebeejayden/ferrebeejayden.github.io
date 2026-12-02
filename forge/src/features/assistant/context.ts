/**
 * The data snapshot sent with the first message of a conversation. It contains only the
 * categories the user allowed, and it is compact: details come from the read tools on demand.
 */
import type { DataCategory } from '@shared/aiTools';

import { addDays, ageFromBirthDate, dayKey, today, WEEKDAY_SHORT } from '@/core/dates';
import { FITNESS_GOAL_LABELS } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import { dayTotals } from '@/db/repos/nutrition';
import { todayReadiness, todaySummary } from '@/db/repos/health';
import { sessionTotals } from '@/db/repos/sessions';
import { getActiveGoal, getPreferences, getProfile } from '@/db/repos/settings';
import { targetsForDay } from '@/features/nutrition/plan';
import { useWorkout } from '@/state/workout';

export type Permissions = Partial<Record<DataCategory, boolean>>;

const round = (v: number | null | undefined, d = 0) => (v == null ? null : Number(trimNumber(v, d)));

/** What is in the snapshot, in words, for the settings screen. */
export const SNAPSHOT_DESCRIPTION: Record<DataCategory | 'always', string> = {
  always: 'Date and time, your units, and the workout in progress (exercise names and the sets you have entered).',
  profile: 'Age, sex, height, experience, goal, training days, equipment, diet preferences, allergies and the injuries note.',
  training: 'Workout counts for the last 7 and 28 days. Full history only when the assistant asks for it.',
  nutrition: "Today's calories and macros against your targets.",
  body: 'Latest weigh-in and trend weight.',
  sleep_recovery: "Last night's sleep, resting heart rate and today's readiness estimate.",
  activity: "Today's steps.",
};

export function buildSnapshot(perms: Permissions, nowMs = Date.now()): string {
  const prefs = getPreferences();
  const d = new Date(nowMs);
  const day = dayKey(nowMs);
  const u = prefs.unit_weight;
  const snap: Record<string, unknown> = {
    now: `${day} ${WEEKDAY_SHORT[(d.getDay() + 6) % 7]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
    units: { weight: u, distance: prefs.unit_distance, fluid: prefs.unit_fluid },
  };

  const draft = useWorkout.getState().draft;
  if (draft) {
    snap.active_workout = {
      name: draft.name,
      started_minutes_ago: Math.round((nowMs - draft.startedAt) / 60000),
      focus: draft.exercises.find((e) => e.id === draft.focusExerciseId)?.name ?? null,
      exercises: draft.exercises.map((e) => ({
        name: e.name,
        target_reps: `${e.repMin}-${e.repMax}`,
        sets: e.sets
          .filter((s) => s.completed || s.weightKg != null || s.reps != null)
          .map((s) => ({ type: s.setType, weight: s.weightKg == null ? null : round(fromKg(s.weightKg, u), 2), reps: s.reps, rir: s.rir, done: s.completed })),
      })),
    };
  }

  if (perms.profile) {
    const p = getProfile();
    const g = getActiveGoal();
    snap.profile = {
      age: p.birth_date ? ageFromBirthDate(p.birth_date) : null,
      sex: p.sex,
      height_cm: round(p.height_cm),
      experience: p.experience,
      goal: g ? FITNESS_GOAL_LABELS[g.type] : null,
      target_weight: g?.target_weight_kg ? `${trimNumber(fromKg(g.target_weight_kg, u), 1)} ${u}` : null,
      training_days: p.training_days.map((i) => WEEKDAY_SHORT[i]),
      session_minutes: p.session_minutes,
      equipment: p.equipment_access,
      diet: p.diet_prefs,
      allergies: p.allergies,
      injuries_note: p.injuries,
    };
  }

  if (perms.training) {
    snap.training = { workouts_last_7_days: sessionTotals(addDays(day, -6), day).count, workouts_last_28_days: sessionTotals(addDays(day, -27), day).count };
  }

  if (perms.nutrition) {
    const t = dayTotals(day);
    const target = targetsForDay(day);
    snap.nutrition_today = {
      logged: t.entries > 0,
      eaten: { kcal: round(t.kcal), protein: round(t.protein), carbs: round(t.carbs), fat: round(t.fat) },
      targets: target ? { kcal: target.kcal, protein: target.protein, carbs: target.carbs, fat: target.fat } : null,
    };
  }

  const needsSummary = perms.body || perms.sleep_recovery || perms.activity;
  const s = needsSummary ? todaySummary(day) : null;
  if (s && perms.body)
    snap.body = { latest_weight: s.weightKg == null ? null : `${trimNumber(fromKg(s.weightKg, u), 1)} ${u}`, trend_weight_estimate: s.trendKg == null ? null : `${trimNumber(fromKg(s.trendKg, u), 1)} ${u}` };
  if (s && perms.sleep_recovery) {
    const r = todayReadiness(day);
    snap.recovery = { last_sleep_hours: s.sleepMin == null ? null : round(s.sleepMin / 60, 1), resting_hr: s.restingHr, readiness_estimate: r ? { score: r.score, advice: r.advice } : null };
  }
  if (s && perms.activity) snap.activity_today = { steps: s.steps };

  return JSON.stringify(snap);
}

/** Conversation starters, filtered by what the assistant may see. */
export function suggestions(perms: Permissions, hasDraft: boolean): string[] {
  const out: string[] = [];
  if (hasDraft) out.push('Log: bench 80 kg for 8, then 7');
  if (perms.training) out.push('Am I progressing on my main lifts?', 'Which muscles have I neglected this week?');
  if (perms.nutrition) out.push('How much protein do I still need today?', 'I had 2 eggs and toast for breakfast');
  if (perms.sleep_recovery) out.push('Should I train hard today?');
  out.push('Build me a 45-minute upper-body workout');
  if (!hasDraft) out.push(`Schedule my next workout for ${addDays(today(), 1)}`);
  return out.slice(0, 5);
}
