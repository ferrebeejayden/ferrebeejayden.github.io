/**
 * Progression settings (`preferences.progression_json`): switches for each part of the
 * progression features, how the Home status window opens, and recovery breaks. Everything is
 * optional; a missing or damaged value gives the defaults. Pure.
 */
import type { DayKey } from '../dates';

export const BREAK_REASONS = ['injury', 'illness', 'travel', 'other'] as const;
export type BreakReason = (typeof BREAK_REASONS)[number];

export const BREAK_REASON_LABELS: Record<BreakReason, string> = { injury: 'Injury', illness: 'Illness', travel: 'Travel', other: 'Other' };

export interface RecoveryBreak {
  id: string;
  from: DayKey;
  /** Inclusive last day; null = ongoing. */
  to: DayKey | null;
  reason: BreakReason;
}

export interface ProgressionPrefs {
  /** Overall level and XP. */
  levels: boolean;
  /** Exercise mastery levels and ranks. */
  mastery: boolean;
  attributes: boolean;
  achievements: boolean;
  /** Level-up and rank-up animations after a workout (always skippable). */
  levelUpAnimation: boolean;
  /** Games during rest periods. */
  minigames: boolean;
  /** Progression on Friends (sharing, comparisons, leaderboards). Sharing itself stays off until chosen. */
  social: boolean;
  /** How the Home status window opens. */
  statusStyle: 'compact' | 'expanded';
  /** Show the avatar in the status window and progression screens. */
  showAvatar: boolean;
  breaks: RecoveryBreak[];
}

export const DEFAULT_PROGRESSION_PREFS: ProgressionPrefs = {
  levels: true,
  mastery: true,
  attributes: true,
  achievements: true,
  levelUpAnimation: true,
  minigames: true,
  social: true,
  statusStyle: 'compact',
  showAvatar: true,
  breaks: [],
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

function parseBreak(raw: unknown): RecoveryBreak | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id || typeof o.from !== 'string' || !DAY.test(o.from)) return null;
  const to = typeof o.to === 'string' && DAY.test(o.to) && o.to >= o.from ? o.to : null;
  const reason = (BREAK_REASONS as readonly string[]).includes(o.reason as string) ? (o.reason as BreakReason) : 'other';
  return { id: o.id, from: o.from, to, reason };
}

/** Stored JSON (or anything) → settings with defaults. Unknown keys from newer versions are ignored. */
export function parseProgressionPrefs(raw: unknown): ProgressionPrefs {
  let v = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      v = null;
    }
  }
  const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const d = DEFAULT_PROGRESSION_PREFS;
  const breaks = Array.isArray(o.breaks) ? o.breaks.map(parseBreak).filter((b): b is RecoveryBreak => !!b) : [];
  return {
    levels: bool(o.levels, d.levels),
    mastery: bool(o.mastery, d.mastery),
    attributes: bool(o.attributes, d.attributes),
    achievements: bool(o.achievements, d.achievements),
    levelUpAnimation: bool(o.levelUpAnimation, d.levelUpAnimation),
    minigames: bool(o.minigames, d.minigames),
    social: bool(o.social, d.social),
    statusStyle: o.statusStyle === 'expanded' ? 'expanded' : 'compact',
    showAvatar: bool(o.showAvatar, d.showAvatar),
    breaks: breaks.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)),
  };
}

/** Is any progression feature on? (All off = Forge without progression.) */
export const anyProgression = (p: Pick<ProgressionPrefs, 'levels' | 'mastery' | 'attributes' | 'achievements'>) => p.levels || p.mastery || p.attributes || p.achievements;
