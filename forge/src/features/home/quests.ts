/**
 * Daily quests (1.6): today's goals as one checklist on Home, built only from the user's own
 * goals and logs. Pure (no React, no database), unit tested in tests/dailyQuests.test.ts.
 *
 * Honesty rules:
 *   - A quest shows XP only when the progression engine really awards XP for it (rules.ts XP),
 *     and only with levels switched on. Water and protein are goals, never XP: food, water,
 *     body weight and games never earn XP.
 *   - XP already earned today comes from the engine's own events for today, never re-derived.
 *   - A rest day says that rest counts once the day is over (the engine awards it then).
 *   - Goals the user hasn't set (no step goal, no sleep goal, no habits due) are left out rather
 *     than invented.
 */
import type { TodayKind } from '@/features/home/todayPlan';
import { XP, type XpSource } from '@/core/progression/rules';
import type { XpEvent } from '@/core/progression/types';
import type { DayKey } from '@/core/dates';

export type QuestKey = 'train' | 'steps' | 'sleep' | 'habits' | 'checkin' | 'protein' | 'water';

export interface Quest {
  key: QuestKey;
  title: string;
  /** "4,200 / 9,000", "Done · 52 min", "Counts once the day is over". */
  detail: string;
  /** 0–1. */
  progress: number;
  done: boolean;
  /** XP the engine awards for this quest ("+5 XP", "40+ XP"); null when it earns none (or levels are off). */
  reward: string | null;
  /** XP the engine has already given today for it (0 when none). */
  earned: number;
  /** Goal only (no XP by design): water and protein. */
  goalOnly?: boolean;
}

export interface QuestInput {
  training: { kind: TodayKind; name: string | null; doneName?: string | null };
  steps: number | null;
  stepGoal: number | null;
  sleepMin: number | null;
  sleepGoalMin: number | null;
  habits: { due: number; done: number };
  /** Today's recovery check-in is done / the user does check-ins (one in the last 14 days). */
  checkin: { done: boolean; regular: boolean };
  waterMl: number;
  waterGoalMl: number | null;
  /** Protein eaten today (g) and the day's target; null target: no protein quest. */
  protein: number;
  proteinTarget: number | null;
  /** Levels and XP are switched on (Settings → Progression). */
  xpOn: boolean;
  /** XP events for today (from the engine). */
  todayEvents: readonly Pick<XpEvent, 'source' | 'xp'>[];
  /** Formats water for the detail line ("1.2 L", "40 fl oz"). */
  formatWater?: (ml: number) => string;
}

const TRAINING_SOURCES: readonly XpSource[] = ['training_day', 'working_sets', 'plan', 'record', 'improvement', 'cardio', 'weekly_target', 'streak'];

const n = (v: number) => Math.round(v).toLocaleString('en-GB');
const clamp = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const hm = (min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
};

export function earnedBySource(events: readonly Pick<XpEvent, 'source' | 'xp'>[]): Partial<Record<XpSource, number>> {
  const out: Partial<Record<XpSource, number>> = {};
  for (const e of events) out[e.source] = (out[e.source] ?? 0) + e.xp;
  return out;
}

/** Today's XP events from the engine's event list. */
export const eventsOn = <E extends Pick<XpEvent, 'day'>>(events: readonly E[] | null | undefined, day: DayKey): E[] => (events ?? []).filter((e) => e.day === day);

/** The quests for today, in the order Home shows them (training first, goals without XP last). */
export function dailyQuests(i: QuestInput): Quest[] {
  const earned = earnedBySource(i.todayEvents);
  const xp = (v: string) => (i.xpOn ? v : null);
  const out: Quest[] = [];

  // ── Training (or rest) ──
  const trainEarned = TRAINING_SOURCES.reduce((a, s) => a + (earned[s] ?? 0), 0);
  const k = i.training.kind;
  if (k === 'done') {
    out.push({
      key: 'train',
      title: 'Train',
      detail: i.training.doneName ? `Done · ${i.training.doneName}` : 'Done',
      progress: 1,
      done: true,
      reward: trainEarned ? xp(`+${n(trainEarned)} XP`) : null,
      earned: trainEarned,
    });
  } else if (k === 'rest') {
    out.push({ key: 'train', title: 'Rest and recover', detail: 'Planned rest never breaks your streak', progress: 0, done: false, reward: null, earned: earned.rest_day ?? 0 });
  } else if (k === 'recovery' || k === 'cardio') {
    out.push({
      key: 'train',
      title: k === 'cardio' ? 'Cardio' : 'Active recovery',
      detail: i.training.name ?? (k === 'cardio' ? 'Planned today' : 'A walk, mobility or light cardio'),
      progress: 0,
      done: false,
      reward: k === 'cardio' ? xp(`${XP.trainingDay.xp}+ XP`) : null,
      earned: trainEarned,
    });
  } else {
    // The name is already in the title, so the detail says what to do.
    const detail = k === 'in_progress' ? 'In progress · tap to resume' : k === 'planned' ? 'Planned today · tap to start' : 'Any workout counts';
    out.push({
      key: 'train',
      title: k === 'planned' || k === 'in_progress' ? `Train${i.training.name ? `: ${i.training.name}` : ''}` : 'Train',
      detail,
      progress: k === 'in_progress' ? 0.5 : 0,
      done: false,
      reward: xp(`${XP.trainingDay.xp}+ XP`),
      earned: trainEarned,
    });
  }

  // ── Steps ──
  if (i.stepGoal && i.stepGoal > 0) {
    const steps = i.steps ?? 0;
    const done = steps >= i.stepGoal;
    out.push({
      key: 'steps',
      title: `${n(i.stepGoal)} steps`,
      detail: i.steps == null ? 'No steps logged yet' : `${n(steps)} / ${n(i.stepGoal)}`,
      progress: clamp(steps / i.stepGoal),
      done,
      reward: xp(done ? `+${XP.steps.xp} XP` : `${XP.steps.xp} XP`),
      earned: earned.steps ?? 0,
    });
  }

  // ── Sleep (last night) ──
  if (i.sleepGoalMin && i.sleepGoalMin > 0) {
    const min = i.sleepMin ?? 0;
    // The engine counts a night within the grace of the goal (rules.ts XP.sleep.graceMin).
    const done = i.sleepMin != null && min >= i.sleepGoalMin - XP.sleep.graceMin;
    out.push({
      key: 'sleep',
      title: `Sleep ${hm(i.sleepGoalMin)}`,
      detail: i.sleepMin == null ? 'Last night isn’t logged' : `${hm(min)} last night`,
      progress: clamp(min / i.sleepGoalMin),
      done,
      reward: xp(done ? `+${XP.sleep.xp} XP` : `${XP.sleep.xp} XP`),
      earned: earned.sleep ?? 0,
    });
  }

  // ── Habits due today ──
  if (i.habits.due > 0) {
    const done = i.habits.done >= i.habits.due;
    const possible = Math.min(XP.habit.maxPerDay, i.habits.due * XP.habit.xp);
    out.push({
      key: 'habits',
      title: i.habits.due === 1 ? 'Your habit' : `${i.habits.due} habits`,
      detail: `${i.habits.done} of ${i.habits.due} done`,
      progress: clamp(i.habits.done / i.habits.due),
      done,
      reward: xp(earned.habit ? `+${earned.habit} XP` : `${possible} XP`),
      earned: earned.habit ?? 0,
    });
  }

  // ── Recovery check-in (only for people who do them) ──
  if (i.checkin.regular || i.checkin.done) {
    out.push({
      key: 'checkin',
      title: 'Recovery check-in',
      detail: i.checkin.done ? 'Done' : 'How you feel, in 20 seconds',
      progress: i.checkin.done ? 1 : 0,
      done: i.checkin.done,
      reward: xp(i.checkin.done ? `+${XP.checkin.xp} XP` : `${XP.checkin.xp} XP`),
      earned: earned.checkin ?? 0,
    });
  }

  // ── Goals without XP ──
  if (i.proteinTarget && i.proteinTarget > 0) {
    out.push({
      key: 'protein',
      title: `${n(i.proteinTarget)} g protein`,
      detail: `${n(i.protein)} / ${n(i.proteinTarget)} g`,
      progress: clamp(i.protein / i.proteinTarget),
      done: i.protein >= i.proteinTarget,
      reward: null,
      earned: 0,
      goalOnly: true,
    });
  }
  if (i.waterGoalMl && i.waterGoalMl > 0) {
    const f = i.formatWater ?? ((ml: number) => `${n(ml)} ml`);
    out.push({
      key: 'water',
      title: `${f(i.waterGoalMl)} water`,
      detail: `${f(i.waterMl)} / ${f(i.waterGoalMl)}`,
      progress: clamp(i.waterMl / i.waterGoalMl),
      done: i.waterMl >= i.waterGoalMl,
      reward: null,
      earned: 0,
      goalOnly: true,
    });
  }
  return out;
}

/** XP earned today across every source (the engine's events). */
export const xpToday = (events: readonly Pick<XpEvent, 'xp'>[]) => events.reduce((a, e) => a + e.xp, 0);

/** "3 of 6 done". */
export const questsDoneText = (q: readonly Quest[]) => `${q.filter((x) => x.done).length} of ${q.length} done`;
