/**
 * The workout summary's progression section (pure, no React, no database): what one saved workout
 * added, worked out by the engine as the difference between history with and without it
 * (core/progression/engine workoutComparison), shaped for the screen and filtered by the
 * progression switches in Settings → Progression:
 *
 *  - levels: XP gained with its breakdown by source, and the overall level before → after;
 *  - attributes: the attributes the workout moved, level before → after;
 *  - mastery: the exercises it moved, mastery level and rank before → after (rank-ups first);
 *  - achievements: the achievements it earned;
 *  - level-up celebration: which level-up the overlay shows (overall, then a rank, then an
 *    attribute), only with level-up animations on and full motion.
 *
 * With every switch off the model is empty and the summary looks as it did in 1.3. Nothing here
 * invents a number: every value comes from the engine's two states.
 */
import { achievementById, type AchievementIcon, type AchievementTier } from '@/core/progression/achievements';
import type { EarnedAchievement } from '@/core/progression/achievements';
import type { ProgressionPrefs } from '@/core/progression/prefs';
import { ATTRIBUTE_LABELS, levelProgress, RANKS, XP_SOURCE_LABELS, XP_SOURCES, type Attribute, type LevelProgress, type Rank, type XpSource } from '@/core/progression/rules';
import type { ProgressionState, WorkoutXp } from '@/core/progression/types';
import type { DayKey } from '@/core/dates';
import type { LevelUp } from '@/features/progression/seen';
import type { MotionLevel } from '@/ui/tokens';

export interface XpLine {
  source: XpSource;
  label: string;
  /** Can be negative: a workout on a planned rest day gives up that day's rest-day XP. */
  xp: number;
}

export interface AttributeChange {
  key: Attribute;
  label: string;
  xp: number;
  levelBefore: number;
  levelAfter: number;
  /** Progress through the attribute's current level (after the workout). */
  progress: LevelProgress;
}

export interface MasteryChange {
  exerciseId: string;
  name: string;
  xp: number;
  levelBefore: number;
  levelAfter: number;
  /** Null: the first time this exercise was trained. */
  rankBefore: Rank | null;
  rankAfter: Rank;
  rankUp: boolean;
}

export interface EarnedLine {
  id: string;
  title: string;
  description: string;
  icon: AchievementIcon;
  tier: AchievementTier;
  on: DayKey;
}

export interface CompletionModel {
  /** Something to show (false: every part is switched off or there is nothing to say). */
  visible: boolean;
  /** XP gained and its breakdown (levels on). */
  xp: { total: number; lines: XpLine[]; duplicate: boolean } | null;
  /** Overall level before and after (levels on). */
  level: { before: LevelProgress; after: LevelProgress; up: boolean } | null;
  attributes: AttributeChange[];
  mastery: MasteryChange[];
  /** Exercises left out of `mastery` (the list is capped). */
  moreMastery: number;
  achievements: EarnedLine[];
  /** Level-ups not shown yet, the most significant first, filtered by the switches. */
  levelUps: LevelUp[];
  /** The one level-up the celebration shows, or null (animations off, reduced motion, nothing new). */
  overlay: LevelUp | null;
  /** Show the "levels are not an assessment" line (a level, attribute or mastery is shown). */
  disclaimer: boolean;
}

export interface CompletionInput {
  xp: WorkoutXp;
  after: ProgressionState;
  earned: readonly EarnedAchievement[];
  /** Level-ups not shown yet (features/progression/seen levelUps), captured when the summary opened. */
  levelUps: readonly LevelUp[];
  prefs: Pick<ProgressionPrefs, 'levels' | 'attributes' | 'mastery' | 'achievements' | 'levelUpAnimation'>;
  motion: MotionLevel;
  /**
   * Achievements already in the collection before this workout's day (stored earlier, kept after
   * the workout behind them was edited or deleted): not shown as earned again.
   */
  storedBefore?: ReadonlySet<string>;
  /** Most exercises listed under mastery (default 6). */
  maxMastery?: number;
}

const rankIndex = (r: Rank | null) => (r ? RANKS.indexOf(r) : -1);

/**
 * Whether the summary works out progression at all. Game features off (Settings → Progression):
 * no, so the summary has no progression section and nothing is computed, read or marked seen.
 */
export const progressionEnabled = (p: Pick<ProgressionPrefs, 'gameFeatures'>): boolean => p.gameFeatures !== false;

/**
 * Level-ups in order of significance: the overall level, then exercise ranks (highest rank
 * first, as levelUpsBetween orders them), then attributes; each kept only with its switch on.
 */
export function orderLevelUps(ups: readonly LevelUp[], prefs: Pick<ProgressionPrefs, 'levels' | 'attributes' | 'mastery'>): LevelUp[] {
  const overall = prefs.levels ? ups.filter((u) => u.kind === 'overall') : [];
  const ranks = prefs.mastery ? ups.filter((u) => u.kind === 'rank') : [];
  const attrs = prefs.attributes ? ups.filter((u) => u.kind === 'attribute') : [];
  return [...overall, ...ranks, ...attrs];
}

/**
 * The level-up the celebration shows: the most significant one, only with level-up animations on
 * and full motion (reduced motion or animations off: none; the section still lists them).
 */
export function chooseOverlay(ups: readonly LevelUp[], prefs: Pick<ProgressionPrefs, 'levels' | 'attributes' | 'mastery' | 'levelUpAnimation'>, motion: MotionLevel): LevelUp | null {
  if (!prefs.levelUpAnimation || motion !== 'full') return null;
  return orderLevelUps(ups, prefs)[0] ?? null;
}

/** "Level 7", "Rank C · Barbell Bench Press", "Strength level 4": one line per level-up. */
export function levelUpText(u: LevelUp): string {
  switch (u.kind) {
    case 'overall':
      return `Level ${u.level}`;
    case 'rank':
      return `Rank ${u.rank} · ${u.name}`;
    case 'attribute':
      return `${u.label} level ${u.level}`;
  }
}

export function completionModel(input: CompletionInput): CompletionModel {
  const { xp, after, prefs } = input;
  const max = input.maxMastery ?? 6;

  const lines: XpLine[] = [];
  for (const s of XP_SOURCES) {
    const v = xp.bySource[s];
    if (v) lines.push({ source: s, label: XP_SOURCE_LABELS[s], xp: v });
  }
  const duplicate = after.duplicateSessions.includes(xp.sessionId);
  const xpPart = prefs.levels ? { total: xp.xp, lines, duplicate } : null;
  const levelPart = prefs.levels
    ? { before: levelProgress(xp.overall.before, 'overall'), after: levelProgress(xp.overall.after, 'overall'), up: xp.overall.levelAfter > xp.overall.levelBefore }
    : null;

  const attributes: AttributeChange[] = prefs.attributes
    ? xp.attributes
        .filter((a) => a.xp !== 0)
        .map((a) => {
          const st = after.attributes.find((x) => x.key === a.key);
          return {
            key: a.key,
            label: st?.label ?? ATTRIBUTE_LABELS[a.key],
            xp: a.xp,
            levelBefore: a.levelBefore,
            levelAfter: a.levelAfter,
            progress: st ? { level: st.level, xp: st.xp, levelXp: st.levelXp, nextXp: st.nextXp, toNext: st.toNext } : levelProgress(0, 'attribute'),
          };
        })
        .sort((a, b) => b.xp - a.xp)
    : [];

  const allMastery: MasteryChange[] = prefs.mastery
    ? xp.mastery
        .filter((m) => m.xp > 0 || m.levelAfter !== m.levelBefore || m.rankBefore !== m.rankAfter)
        .map((m) => ({ ...m, rankUp: m.rankBefore != null && rankIndex(m.rankAfter) > rankIndex(m.rankBefore) }))
        // Rank-ups first (highest rank first), then the most mastery XP (the engine's order).
        .sort((a, b) => Number(b.rankUp) - Number(a.rankUp) || (a.rankUp && b.rankUp ? rankIndex(b.rankAfter) - rankIndex(a.rankAfter) : 0) || b.xp - a.xp)
    : [];
  const mastery = allMastery.slice(0, Math.max(0, max));

  const stored = input.storedBefore ?? new Set<string>();
  const achievements: EarnedLine[] = prefs.achievements
    ? input.earned.flatMap((e) => {
        const a = achievementById(e.id);
        if (!a || stored.has(e.id)) return [];
        return [{ id: a.id, title: a.title, description: a.description, icon: a.icon, tier: a.tier, on: e.on }];
      })
    : [];

  const levelUps = orderLevelUps(input.levelUps, prefs);
  const overlay = chooseOverlay(input.levelUps, prefs, input.motion);
  const visible = !!xpPart || !!levelPart || attributes.length > 0 || mastery.length > 0 || achievements.length > 0 || levelUps.length > 0;
  return {
    visible,
    xp: xpPart,
    level: levelPart,
    attributes,
    mastery,
    moreMastery: allMastery.length - mastery.length,
    achievements,
    levelUps,
    overlay,
    disclaimer: !!levelPart || attributes.length > 0 || mastery.length > 0,
  };
}

/** What the overlay says for a level-up: kind, level or rank, subject and the XP line. */
export function overlayProps(u: LevelUp, xpGained: number | null): { kind: 'level' | 'rank' | 'attribute'; level?: number; rank?: Rank; subject?: string; detail?: string } {
  const detail = xpGained != null && xpGained > 0 ? `+${xpGained.toLocaleString('en-GB')} XP from this workout` : undefined;
  switch (u.kind) {
    case 'overall':
      return { kind: 'level', level: u.level, detail };
    case 'rank':
      return { kind: 'rank', rank: u.rank, subject: u.name, detail: `Rank ${u.from} → ${u.rank}` };
    case 'attribute':
      return { kind: 'attribute', level: u.level, subject: u.label, detail: `Level ${u.from} → ${u.level}` };
  }
}
