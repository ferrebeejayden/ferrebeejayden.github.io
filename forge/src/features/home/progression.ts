/**
 * Overall progression for the Home header: a level, exercise mastery and personal
 * attributes, worked out from the user's own logs. Nothing computes these yet, so the
 * provider returns null and Home shows nothing in their place.
 *
 * Rules for whoever fills this in:
 *   - Only numbers computed from real logged data. No placeholders, sample values or
 *     "starter" levels: a summary that can't be computed is null.
 *   - Every number says what it is based on (`basis`), in plain words, and Home shows it.
 *   - Plain fitness language: levels and attributes like strength or consistency; no
 *     classes, guilds, quests or other game terms.
 * Pure (no React, no database): a provider receives what it needs and returns a summary.
 */
import type { DayKey } from '@/core/dates';

/** Personal attributes Home has room for (each optional; only those with data are shown). */
export type AttributeKey = 'strength' | 'endurance' | 'consistency' | 'mobility' | 'recovery' | 'nutrition';

export interface ProgressionAttribute {
  key: AttributeKey;
  /** "Strength". */
  label: string;
  value: number;
  /** The top of the scale `value` is on (e.g. 100). */
  max: number;
  /** What it is computed from: "Best lifts relative to body weight, last 12 weeks". */
  basis: string;
}

export interface ExerciseMastery {
  exerciseId: string;
  name: string;
  /** 1 or more. */
  level: number;
  basis: string;
}

export interface ProgressionSummary {
  /** Overall level, 1 or more. */
  level: number;
  /** 0–1 toward the next level, or null when there is no next level. */
  toNext: number | null;
  /** What the level is computed from. */
  basis: string;
  attributes: ProgressionAttribute[];
  mastery: ExerciseMastery[];
}

export interface ProgressionInput {
  date: DayKey;
}

export type ProgressionProvider = (input: ProgressionInput) => ProgressionSummary | null;

/** Today: nothing is computed, so Home shows no level or attributes. */
const none: ProgressionProvider = () => null;

let provider: ProgressionProvider = none;

/** For the progression work (and tests): swaps in the real provider. Pass null to reset. */
export function setProgressionProvider(p: ProgressionProvider | null): void {
  provider = p ?? none;
}

const text = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0;
const num = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/**
 * The summary Home may show, or null. Anything without a basis or with a number out of range
 * is left out (an attribute) or rejected (the whole summary), so a half-finished provider
 * can't put unexplained numbers on Home.
 */
export function showableProgression(s: ProgressionSummary | null | undefined): ProgressionSummary | null {
  if (!s || !num(s.level) || s.level < 1 || !Number.isInteger(s.level) || !text(s.basis)) return null;
  if (s.toNext != null && (!num(s.toNext) || s.toNext < 0 || s.toNext > 1)) return null;
  const attributes = (s.attributes ?? []).filter((a) => text(a.label) && text(a.basis) && num(a.value) && num(a.max) && a.max > 0 && a.value >= 0 && a.value <= a.max);
  const mastery = (s.mastery ?? []).filter((m) => text(m.name) && text(m.basis) && num(m.level) && m.level >= 1);
  return { ...s, attributes, mastery };
}

/** What Home shows for `date`: the provider's summary when it is showable, else null. */
export function progressionFor(date: DayKey): ProgressionSummary | null {
  try {
    return showableProgression(provider({ date }));
  } catch {
    return null;
  }
}

/** "Level 4 · Strength 62/100 · Consistency 80/100" (up to three attributes). */
export function progressionLine(s: ProgressionSummary): string {
  return [`Level ${s.level}`, ...s.attributes.slice(0, 3).map((a) => `${a.label} ${Math.round(a.value)}/${a.max}`)].join(' · ');
}
