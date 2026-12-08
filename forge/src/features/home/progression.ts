/**
 * Overall progression for the Home header: the overall level, the strongest attributes and the
 * most practised exercises, from the progression state (src/core/progression, computed from the
 * user's own logs) and the progression settings. Pure (no React, no database).
 *
 * Rules:
 *   - Only numbers computed from real logged data. Before anything is logged (no XP) there is
 *     no summary, and Home shows nothing: no placeholder, sample or "starter" level.
 *   - Every number says what it is based on (`basis`), in plain words, and Home shows it.
 *   - Plain fitness language: levels and attributes like strength or consistency.
 *   - The settings switches win: levels off hides the slot, attributes or mastery off leaves
 *     them out.
 */
import { ATTRIBUTE_BASIS, ATTRIBUTES, type Attribute, type Rank } from '@/core/progression/rules';
import type { ProgressionPrefs } from '@/core/progression/prefs';
import type { ProgressionState } from '@/core/progression/types';

export interface ProgressionAttribute {
  key: Attribute;
  /** "Strength". */
  label: string;
  /** Attribute level, 1 or more. */
  level: number;
  /** What it is computed from. */
  basis: string;
}

export interface ExerciseMastery {
  exerciseId: string;
  name: string;
  /** 1 or more. */
  level: number;
  rank: Rank;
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

const plural = (n: number, one: string) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} ${n === 1 ? one : `${one}s`}`;

/** How many attributes and exercises Home has room for. */
const MAX_ATTRIBUTES = 3;
const MAX_MASTERY = 3;

/**
 * Home's summary of a progression state, or null when there's nothing real to show (no state
 * yet, nothing logged, or levels turned off).
 */
export function progressionSummary(state: ProgressionState | null | undefined, prefs: Pick<ProgressionPrefs, 'levels' | 'attributes' | 'mastery'>): ProgressionSummary | null {
  if (!state || !prefs.levels || state.overall.xp <= 0) return null;
  const { workouts, trainingDays } = state.counts;
  const basis = workouts ? `From ${plural(workouts, 'workout')} over ${plural(trainingDays, 'training day')}, weekly targets and recovery habits you logged` : 'From the cardio, habits and recovery you logged';
  const attributes: ProgressionAttribute[] = prefs.attributes
    ? state.attributes
        .filter((a) => a.xp > 0)
        .sort((a, b) => b.xp - a.xp || ATTRIBUTES.indexOf(a.key) - ATTRIBUTES.indexOf(b.key))
        .slice(0, MAX_ATTRIBUTES)
        .map((a) => ({ key: a.key, label: a.label, level: a.level, basis: ATTRIBUTE_BASIS[a.key] }))
    : [];
  const mastery: ExerciseMastery[] = prefs.mastery
    ? state.mastery.slice(0, MAX_MASTERY).map((m) => ({
        exerciseId: m.exerciseId,
        name: m.name,
        level: m.level,
        rank: m.rank,
        basis: `${plural(m.days, 'day')} and ${plural(m.workingSets, 'working set')} logged`,
      }))
    : [];
  return showableProgression({ level: state.overall.level, toNext: state.overall.toNext, basis, attributes, mastery });
}

const text = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0;
const level = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1;

/**
 * The summary Home may show, or null. Anything without a basis or with a level out of range is
 * left out (an attribute or exercise) or rejected (the whole summary), so nothing unexplained
 * reaches Home.
 */
export function showableProgression(s: ProgressionSummary | null | undefined): ProgressionSummary | null {
  if (!s || !level(s.level) || !text(s.basis)) return null;
  if (s.toNext != null && (typeof s.toNext !== 'number' || !Number.isFinite(s.toNext) || s.toNext < 0 || s.toNext > 1)) return null;
  const attributes = (s.attributes ?? []).filter((a) => text(a.label) && text(a.basis) && level(a.level));
  const mastery = (s.mastery ?? []).filter((m) => text(m.name) && text(m.basis) && level(m.level));
  return { ...s, attributes, mastery };
}

/** "Level 4 · Strength 6 · Consistency 8" (up to three attributes). */
export function progressionLine(s: ProgressionSummary): string {
  return [`Level ${s.level}`, ...s.attributes.slice(0, 3).map((a) => `${a.label} ${a.level}`)].join(' · ');
}
