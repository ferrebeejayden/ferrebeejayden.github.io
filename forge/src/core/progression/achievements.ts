/**
 * Achievements: a fixed catalogue of things worth marking, each worked out from the progression
 * state (./engine.ts). Pure: `progress` and `earnedOn` read only the state, so the same data gives
 * the same answer and the same earned day, whenever it is computed. The day an achievement was
 * earned is the day in the data when it was first met (not the day the app noticed), so
 * importing history or computing late doesn't move it.
 *
 * Once earned, an achievement is stored (src/db/repos/achievements.ts) and kept even if the data
 * behind it is later edited or deleted. The milestones that add XP (rules.ts MILESTONES) are
 * achievements too, with the same ids.
 *
 * What is never an achievement: weight loss or gain, calories, water, body shape or
 * measurements, training many days in a row without rest, or anything else that could reward
 * unsafe habits. Training is rewarded by the week, with rest built in (docs §5).
 */
import { MUSCLE_GROUPS } from '../types';
import type { DayKey } from '../dates';

import { MILESTONES, RANK_FROM_LEVEL, type Milestone, type Rank } from './rules';
import type { ProgressionState, TimelineTotal } from './types';

export type AchievementCategory = 'workouts' | 'records' | 'consistency' | 'mastery' | 'level' | 'endurance' | 'mobility' | 'recovery' | 'variety';

export const ACHIEVEMENT_CATEGORY_LABELS: Record<AchievementCategory, string> = {
  workouts: 'Workouts',
  records: 'Personal records',
  consistency: 'Consistency',
  mastery: 'Exercise mastery',
  level: 'Level',
  endurance: 'Cardio',
  mobility: 'Mobility',
  recovery: 'Recovery',
  variety: 'Variety',
};

/** What the badge shows; the UI maps each key to an icon. */
export type AchievementIcon = 'workout' | 'record' | 'streak' | 'target' | 'plan' | 'rank' | 'level' | 'cardio' | 'mobility' | 'checkin' | 'sleep' | 'rest' | 'groups' | 'comeback';

/** 1 (first steps) to 5 (years of training). */
export type AchievementTier = 1 | 2 | 3 | 4 | 5;

export interface AchievementProgress {
  /** How far along, never above `target`. */
  value: number;
  target: number;
}

export interface Achievement {
  id: string;
  title: string;
  /** What it takes, in one plain sentence. */
  description: string;
  category: AchievementCategory;
  icon: AchievementIcon;
  tier: AchievementTier;
  target: number;
  /** Progress in a state (`value === target` once met). */
  progress(state: ProgressionState): AchievementProgress;
  /** The day in the data when it was first met, or null when it isn't met (or can't be dated). */
  earnedOn(state: ProgressionState): DayKey | null;
  /** Extra detail stored with it (the exercise that reached a rank). */
  detail?(state: ProgressionState): Record<string, string> | null;
}

// ───────────────────────── Helpers ─────────────────────────

const cap = (value: number, target: number): AchievementProgress => ({ value: Math.max(0, Math.min(target, Math.floor(value))), target });

/** First day a running total reached `at` (totals only grow, so the first entry ≥ at). */
function reached(series: readonly [DayKey, number][] | undefined, at: number): DayKey | null {
  if (!series) return null;
  for (const [day, n] of series) if (n >= at) return day;
  return null;
}

const total = (state: ProgressionState, key: TimelineTotal): number => {
  const series = state.timeline?.totals[key];
  if (series?.length) return series[series.length - 1][1];
  if (key === 'planWeeks') return 0;
  return state.counts[key];
};

const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

// ───────────────────────── Catalogue ─────────────────────────

const MILESTONE_LOOK: Record<Milestone['metric'], { category: AchievementCategory; icon: AchievementIcon }> = {
  workouts: { category: 'workouts', icon: 'workout' },
  records: { category: 'records', icon: 'record' },
  streak_weeks: { category: 'consistency', icon: 'streak' },
};

function tierOf(m: Milestone): AchievementTier {
  const order = MILESTONES.filter((x) => x.metric === m.metric).sort((a, b) => a.at - b.at);
  const i = order.findIndex((x) => x.id === m.id);
  return Math.min(5, Math.max(1, Math.ceil(((i + 1) / order.length) * 5))) as AchievementTier;
}

function milestoneAchievement(m: Milestone): Achievement {
  const look = MILESTONE_LOOK[m.metric];
  const description =
    m.metric === 'workouts'
      ? m.at === 1
        ? 'Log your first workout.'
        : `Log ${plural(m.at, 'workout')}.`
      : m.metric === 'records'
        ? `Set personal records on ${plural(m.at, 'exercise day')} (each exercise counts once a day).`
        : `Reach your weekly target ${fmt(m.at)} weeks in a row.`;
  return {
    id: m.id,
    title: m.title,
    description,
    ...look,
    tier: tierOf(m),
    target: m.at,
    progress: (s) => {
      if (s.milestones.some((x) => x.id === m.id)) return cap(m.at, m.at);
      const v = m.metric === 'workouts' ? s.counts.workouts : m.metric === 'records' ? s.counts.records : s.streak.weeks;
      return cap(v, m.at);
    },
    earnedOn: (s) => s.milestones.find((x) => x.id === m.id)?.on ?? null,
  };
}

function totalAchievement(id: string, key: TimelineTotal, at: number, look: { title: string; description: string; category: AchievementCategory; icon: AchievementIcon; tier: AchievementTier }, scale = 1): Achievement {
  return {
    id,
    ...look,
    target: at,
    progress: (s) => cap(total(s, key) / scale, at),
    earnedOn: (s) => reached(s.timeline?.totals[key], at * scale),
  };
}

function rankAchievement(rank: Exclude<Rank, 'E'>, tier: AchievementTier): Achievement {
  const level = RANK_FROM_LEVEL[rank];
  return {
    id: `rank_${rank.toLowerCase()}`,
    title: `Rank ${rank}`,
    description: `Reach rank ${rank} (mastery level ${level}) on any exercise.`,
    category: 'mastery',
    icon: 'rank',
    tier,
    target: level,
    progress: (s) => cap(s.timeline?.ranks[rank] ? level : Math.max(1, ...s.mastery.map((m) => m.level)), level),
    earnedOn: (s) => s.timeline?.ranks[rank]?.on ?? null,
    detail: (s) => {
      const r = s.timeline?.ranks[rank];
      return r ? { exerciseId: r.exerciseId } : null;
    },
  };
}

function levelAchievement(level: number, tier: AchievementTier): Achievement {
  return {
    id: `level_${level}`,
    title: `Level ${level}`,
    description: `Reach overall level ${level}.`,
    category: 'level',
    icon: 'level',
    tier,
    target: level,
    progress: (s) => cap(s.overall.level, level),
    earnedOn: (s) => s.timeline?.levels[level] ?? null,
  };
}

const GROUP_COUNT = Object.keys(MUSCLE_GROUPS).length;

export const ACHIEVEMENTS: readonly Achievement[] = [
  ...MILESTONES.filter((m) => m.metric === 'workouts').map(milestoneAchievement),
  totalAchievement('first_record', 'records', 1, {
    title: 'First personal record',
    description: 'Set a personal record on any exercise.',
    category: 'records',
    icon: 'record',
    tier: 1,
  }),
  ...MILESTONES.filter((m) => m.metric === 'records').map(milestoneAchievement),
  {
    id: 'weekly_target_1',
    title: 'Week on target',
    description: 'Reach your weekly training target for the first time.',
    category: 'consistency',
    icon: 'target',
    tier: 1,
    target: 1,
    progress: (s) => cap((s.timeline?.streak.length ?? 0) > 0 || s.streak.best > 0 ? 1 : 0, 1),
    earnedOn: (s) => s.timeline?.streak[0]?.[0] ?? null,
  },
  ...MILESTONES.filter((m) => m.metric === 'streak_weeks').map(milestoneAchievement),
  ...(
    [
      [1, 1],
      [4, 2],
      [12, 3],
      [26, 4],
    ] as const
  ).map(([n, tier]) =>
    totalAchievement(`plan_weeks_${n}`, 'planWeeks', n, {
      title: n === 1 ? 'Followed the plan' : `${n} weeks on plan`,
      description: n === 1 ? 'Reach your weekly target with workouts from your plan.' : `Reach your weekly target with workouts from your plan in ${n} weeks.`,
      category: 'consistency',
      icon: 'plan',
      tier,
    }),
  ),
  rankAchievement('D', 1),
  rankAchievement('C', 2),
  rankAchievement('B', 3),
  rankAchievement('A', 4),
  rankAchievement('S', 5),
  levelAchievement(5, 1),
  levelAchievement(10, 2),
  levelAchievement(20, 3),
  levelAchievement(30, 4),
  levelAchievement(50, 5),
  ...(
    [
      [10, 2],
      [50, 3],
      [100, 4],
    ] as const
  ).map(([h, tier]) =>
    totalAchievement(
      `cardio_hours_${h}`,
      'cardioMinutes',
      h,
      { title: `${h} hours of cardio`, description: `Log ${h} hours of cardio in sessions of 10 minutes or more.`, category: 'endurance', icon: 'cardio', tier },
      60,
    ),
  ),
  ...(
    [
      [10, 2],
      [50, 3],
    ] as const
  ).map(([n, tier]) =>
    totalAchievement(`mobility_days_${n}`, 'mobilityDays', n, {
      title: `${n} mobility days`,
      description: `Do mobility or stretching work on ${n} days.`,
      category: 'mobility',
      icon: 'mobility',
      tier,
    }),
  ),
  ...(
    [
      [10, 2],
      [50, 3],
    ] as const
  ).map(([n, tier]) =>
    totalAchievement(`checkins_${n}`, 'checkins', n, {
      title: `${n} check-ins`,
      description: `Log how you feel (a recovery check-in) on ${n} days.`,
      category: 'recovery',
      icon: 'checkin',
      tier,
    }),
  ),
  ...(
    [
      [30, 2],
      [100, 3],
    ] as const
  ).map(([n, tier]) =>
    totalAchievement(`sleep_goal_${n}`, 'sleepGoalNights', n, {
      title: `${n} nights of good sleep`,
      description: `Sleep within 30 minutes of that night’s sleep goal (counted as at least 7 hours) on ${n} nights.`,
      category: 'recovery',
      icon: 'sleep',
      tier,
    }),
  ),
  totalAchievement('rest_days_10', 'restDays', 10, {
    title: 'Rest is training too',
    description: 'Take 10 planned rest days after training.',
    category: 'recovery',
    icon: 'rest',
    tier: 2,
  }),
  {
    id: 'all_groups_week',
    title: 'Full coverage',
    description: `Train every muscle group (${Object.keys(MUSCLE_GROUPS).join(', ').toLowerCase()}) in one week.`,
    category: 'variety',
    icon: 'groups',
    tier: 2,
    target: GROUP_COUNT,
    progress: (s) => cap(s.timeline?.allGroupWeeks.length ? GROUP_COUNT : (s.timeline?.groupsThisWeek ?? 0), GROUP_COUNT),
    earnedOn: (s) => s.timeline?.allGroupWeeks[0] ?? null,
  },
  {
    id: 'comeback',
    title: 'Welcome back',
    description: 'Return to training after three weeks or more away.',
    category: 'consistency',
    icon: 'comeback',
    tier: 1,
    target: 1,
    progress: (s) => cap(s.timeline?.comebacks.length ? 1 : 0, 1),
    earnedOn: (s) => s.timeline?.comebacks[0] ?? null,
  },
];

const BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));

export const achievementById = (id: string): Achievement | undefined => BY_ID.get(id);

export interface EarnedAchievement {
  id: string;
  on: DayKey;
  detail: Record<string, string> | null;
}

/** Achievements the state meets, oldest first (catalogue order on the same day). */
export function earnedAchievements(state: ProgressionState): EarnedAchievement[] {
  const out: (EarnedAchievement & { i: number })[] = [];
  ACHIEVEMENTS.forEach((a, i) => {
    const on = a.earnedOn(state);
    if (on) out.push({ id: a.id, on, detail: a.detail?.(state) ?? null, i });
  });
  return out.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : a.i - b.i)).map(({ i: _i, ...rest }) => rest);
}

/**
 * The next few achievements to aim for: not yet earned (nor in `exclude`, the stored ones), most
 * of the way there first; ties go to the easier tier, then catalogue order.
 */
export function nextAchievements(state: ProgressionState, limit = 3, exclude: ReadonlySet<string> = new Set()): { achievement: Achievement; progress: AchievementProgress }[] {
  const list: { achievement: Achievement; progress: AchievementProgress; share: number; i: number }[] = [];
  ACHIEVEMENTS.forEach((a, i) => {
    if (exclude.has(a.id) || a.earnedOn(state)) return;
    const progress = a.progress(state);
    if (progress.value >= progress.target) return; // met but not datable (hand-built state)
    list.push({ achievement: a, progress, share: progress.value / progress.target, i });
  });
  list.sort((a, b) => b.share - a.share || a.achievement.tier - b.achievement.tier || a.i - b.i);
  return list.slice(0, Math.max(0, limit)).map(({ achievement, progress }) => ({ achievement, progress }));
}

/**
 * What one workout earned: the achievements met in the state with it (`after`) that are not met
 * in the state without it (`before`), oldest first. The same with-vs-without comparison as the
 * workout's XP (engine.ts workoutComparison), so it is deterministic: the same data always gives
 * the same list, however often the summary is opened.
 */
export function achievementsEarnedBetween(before: ProgressionState, after: ProgressionState): EarnedAchievement[] {
  const had = new Set<string>();
  for (const a of ACHIEVEMENTS) if (a.earnedOn(before)) had.add(a.id);
  return earnedAchievements(after).filter((e) => !had.has(e.id));
}
