/**
 * The achievements collection for screens (pure, no React, no database): the catalogue with what
 * is stored as earned and the progress toward the rest (db/repos/achievements achievementBoard),
 * grouped and sorted, with plain progress text. Progress is the engine's own count, never
 * rounded up: "7 of 10 workouts" means seven.
 */
import { ACHIEVEMENT_CATEGORY_LABELS, type Achievement, type AchievementCategory, type AchievementProgress, type AchievementTier } from '@/core/progression/achievements';
import { MONTHS, MONTHS_SHORT, parseDay, type DayKey } from '@/core/dates';

/** A stored achievement as the screens need it (db/repos/achievements StoredAchievement). */
export interface EarnedRecord {
  id: string;
  earnedOn: DayKey;
  earnedAt: number;
  detail: Record<string, string> | null;
  seenAt: number | null;
  pinnedAt: number | null;
}

export interface BoardEntry {
  achievement: Achievement;
  earned: EarnedRecord | null;
  progress: AchievementProgress;
}

export interface CategoryGroup {
  category: AchievementCategory;
  label: string;
  entries: BoardEntry[];
  earned: number;
}

/** Categories in the order the collection lists them. */
export const CATEGORY_ORDER = Object.keys(ACHIEVEMENT_CATEGORY_LABELS) as AchievementCategory[];

/**
 * The collection by category (in CATEGORY_ORDER, empty categories left out). Within a category
 * the catalogue order holds (easier first), so a category reads as a ladder.
 */
export function groupByCategory(board: readonly BoardEntry[]): CategoryGroup[] {
  const by = new Map<AchievementCategory, BoardEntry[]>();
  for (const e of board) {
    const list = by.get(e.achievement.category) ?? [];
    list.push(e);
    by.set(e.achievement.category, list);
  }
  return CATEGORY_ORDER.flatMap((category) => {
    const entries = by.get(category);
    if (!entries?.length) return [];
    return [{ category, label: ACHIEVEMENT_CATEGORY_LABELS[category], entries, earned: entries.filter((e) => e.earned).length }];
  });
}

/** Earned entries, most recently earned first (by the day in the data, then when it was noticed). */
export function recentlyEarned(board: readonly BoardEntry[], limit = 5): BoardEntry[] {
  return board
    .filter((e): e is BoardEntry & { earned: EarnedRecord } => !!e.earned)
    .sort((a, b) => (a.earned.earnedOn < b.earned.earnedOn ? 1 : a.earned.earnedOn > b.earned.earnedOn ? -1 : b.earned.earnedAt - a.earned.earnedAt))
    .slice(0, Math.max(0, limit));
}

/** Pinned entries in the order they were pinned. */
export function pinnedEntries(board: readonly BoardEntry[]): BoardEntry[] {
  return board
    .filter((e): e is BoardEntry & { earned: EarnedRecord & { pinnedAt: number } } => e.earned?.pinnedAt != null)
    .sort((a, b) => a.earned.pinnedAt - b.earned.pinnedAt || (a.achievement.id < b.achievement.id ? -1 : 1));
}

/** Which achievements a strip shows: pinned ones first (when any), else the most recent. */
export function stripEntries(board: readonly BoardEntry[], source: 'auto' | 'recent' | 'pinned', limit: number): BoardEntry[] {
  const pinned = pinnedEntries(board);
  if (source === 'pinned') return pinned.slice(0, limit);
  if (source === 'auto' && pinned.length) return pinned.slice(0, limit);
  return recentlyEarned(board, limit);
}

/** Ids of earned entries not yet shown (to mark as seen once on screen). */
export function unseenIds(board: readonly BoardEntry[]): string[] {
  return board.filter((e) => e.earned && e.earned.seenAt == null).map((e) => e.achievement.id);
}

export function earnedCount(board: readonly BoardEntry[]): number {
  return board.filter((e) => e.earned).length;
}

/** 0–1 through an achievement (1 once earned). */
export function progressShare(p: AchievementProgress): number {
  return p.target > 0 ? Math.max(0, Math.min(1, p.value / p.target)) : 0;
}

/**
 * The day an achievement was earned, with the year (the collection is permanent, so "Dec 8" alone
 * would be ambiguous a year on): "Dec 8, 2026", or "December 8, 2026" in full.
 */
export function earnedDate(key: DayKey, style: 'short' | 'full' = 'short'): string {
  const d = parseDay(key);
  return `${(style === 'full' ? MONTHS : MONTHS_SHORT)[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

const fmt = (n: number) => String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** What an achievement counts, singular and plural ("workout", "workouts"). */
function unitOf(a: Achievement): [string, string] | null {
  switch (a.icon) {
    case 'workout':
      return ['workout', 'workouts'];
    case 'record':
      return ['record day', 'record days'];
    case 'streak':
      return ['week in a row', 'weeks in a row'];
    case 'target':
      return ['week on target', 'weeks on target'];
    case 'plan':
      return ['week on plan', 'weeks on plan'];
    case 'cardio':
      return ['hour', 'hours'];
    case 'mobility':
      return ['mobility day', 'mobility days'];
    case 'checkin':
      return ['check-in', 'check-ins'];
    case 'sleep':
      return ['night', 'nights'];
    case 'rest':
      return ['rest day', 'rest days'];
    case 'groups':
      return ['muscle group this week', 'muscle groups this week'];
    default:
      return null;
  }
}

/** Whether a progress bar says anything (a one-step achievement is simply done or not). */
export const hasProgressBar = (a: Achievement) => a.target > 1;

/**
 * Plain progress: "7 of 10 workouts", "Level 3 of 5", "Best mastery level 4 of 5", "Not yet"
 * (one-step achievements), or "Earned Dec 8, 2026".
 */
export function progressText(e: Pick<BoardEntry, 'achievement' | 'progress' | 'earned'>): string {
  const { achievement: a, progress: p } = e;
  if (e.earned) return `Earned ${earnedDate(e.earned.earnedOn)}`;
  if (a.icon === 'level') return `Level ${fmt(p.value)} of ${fmt(p.target)}`;
  if (a.icon === 'rank') return `Best mastery level ${fmt(p.value)} of ${fmt(p.target)}`;
  if (a.target <= 1) return 'Not yet';
  const unit = unitOf(a);
  return unit ? `${fmt(p.value)} of ${fmt(p.target)} ${p.target === 1 ? unit[0] : unit[1]}` : `${fmt(p.value)} of ${fmt(p.target)}`;
}

export const TIER_NAMES: Record<AchievementTier, string> = { 1: 'First steps', 2: 'Building', 3: 'Established', 4: 'Dedicated', 5: 'Years of training' };

/** "Tier 2 of 5 · Building". */
export const tierText = (tier: AchievementTier) => `Tier ${tier} of 5 · ${TIER_NAMES[tier]}`;

/** Screen-reader summary of an entry. */
export function entryA11y(e: BoardEntry): string {
  return [e.achievement.title, tierText(e.achievement.tier), progressText(e), e.earned?.pinnedAt != null ? 'pinned' : null].filter(Boolean).join(', ');
}
