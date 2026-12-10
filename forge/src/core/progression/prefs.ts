/**
 * Progression settings (`preferences.progression_json`): switches for each part of the
 * progression features, how the Home status window opens, and recovery breaks. Everything is
 * optional; a missing or damaged value gives the defaults. Pure.
 *
 * Game features (1.5): one master switch over every game part (level and XP, attributes,
 * mastery and ranks, achievements, level-up animations, games while resting and progression on
 * Friends). Off, each of those parts reads as off wherever the app checks it, so no screen needs
 * to know about the master switch; the choice made for each part is kept in `chosen` and comes
 * back when game features are turned on again. Nothing is deleted either way: progression is
 * worked out from the logs, so switching back on shows everything again.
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

/** The game parts the master switch turns off. */
export const GAME_SWITCHES = ['levels', 'mastery', 'attributes', 'achievements', 'levelUpAnimation', 'minigames', 'social'] as const;
export type GameSwitch = (typeof GAME_SWITCHES)[number];
export type GameSwitches = Record<GameSwitch, boolean>;

export interface ProgressionPrefs {
  /**
   * Master switch over every game part (default on). Off: levels, mastery, attributes,
   * achievements, level-up animations, games while resting and social progression read as off.
   */
  gameFeatures: boolean;
  /**
   * Only while game features are off: the user's own choice for each part, restored when game
   * features are turned on again. While they are on, the switches themselves are the choices.
   */
  chosen?: GameSwitches;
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
  gameFeatures: true,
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
  const gameFeatures = bool(o.gameFeatures, d.gameFeatures);
  // On: the stored switches are the choices. Off: the choices are in `chosen` (a missing or
  // damaged one falls back to the stored switches, then to the defaults).
  const kept = !gameFeatures && o.chosen && typeof o.chosen === 'object' && !Array.isArray(o.chosen) ? (o.chosen as Record<string, unknown>) : {};
  const choices = gameSwitches((k) => bool(kept[k], bool(o[k], d[k])));
  return {
    gameFeatures,
    ...(gameFeatures ? {} : { chosen: choices }),
    ...(gameFeatures ? choices : ALL_GAMES_OFF),
    statusStyle: o.statusStyle === 'expanded' ? 'expanded' : 'compact',
    showAvatar: bool(o.showAvatar, d.showAvatar),
    breaks: breaks.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)),
  };
}

const gameSwitches = (value: (k: GameSwitch) => boolean) => Object.fromEntries(GAME_SWITCHES.map((k) => [k, value(k)])) as GameSwitches;
const ALL_GAMES_OFF: GameSwitches = gameSwitches(() => false);

/** The user's own choice for each game part, whether or not game features are on. */
export function gameChoices(p: ProgressionPrefs): GameSwitches {
  const src: Partial<GameSwitches> = !p.gameFeatures && p.chosen ? p.chosen : p;
  return gameSwitches((k) => (typeof src[k] === 'boolean' ? src[k] : DEFAULT_PROGRESSION_PREFS[k]));
}

/**
 * Turns game features on or off. Off keeps each part's choice in `chosen` and every part reads
 * as off; on restores those choices. The status window style, avatar and breaks are untouched.
 */
export function setGameFeatures(p: ProgressionPrefs, on: boolean): ProgressionPrefs {
  if (on === p.gameFeatures) return p;
  const choices = gameChoices(p);
  const { chosen: _chosen, ...rest } = p;
  return on ? { ...rest, ...choices, gameFeatures: true } : { ...rest, ...ALL_GAMES_OFF, gameFeatures: false, chosen: choices };
}

/** Is any progression feature on? (All off = Forge without progression.) */
export const anyProgression = (p: Pick<ProgressionPrefs, 'levels' | 'mastery' | 'attributes' | 'achievements'>) => p.levels || p.mastery || p.attributes || p.achievements;
