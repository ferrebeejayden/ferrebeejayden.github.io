/**
 * Comparing versions of one kind of workout (1.5.1): the chest-, shoulder- and triceps-focused
 * and the balanced push days side by side, with the facts that tell them apart. Built on the
 * premade library as it is (no new sessions): each version is resolved for the user's equipment,
 * then described by its focus, main muscles, a preview of its exercises, the equipment it needs,
 * its level, estimated time, working sets, and why it may suit the user (`rankVariations`).
 * Pure: no database, no React.
 */
import { contextForPlan, resolveStandalone, sessionStats, type EquipmentContext } from '@/core/training/planResolve';
import { EQUIPMENT_PLAN_LABELS, LEVEL_LABELS, type ExerciseLookup, type PlanEquipment, type PlanLevel, type PlanSession, type PremadeSession, type SessionKind } from '@/core/training/planTypes';
import { EQUIPMENT_LABELS, MUSCLE_LABELS, type EquipmentType, type FocusArea, type MuscleId } from '@/core/types';
import { emphasisLabel, fitsEquipment, premadeSessionsByKind, rankVariations, versionLabel, type VariationPrefs } from '@/data/premade';

import { sessionEquipment, sessionMuscles } from './format';

/** Kinds with enough versions to compare (the "Compare versions" screen offers these). */
export const COMPARE_KINDS: readonly SessionKind[] = ['push', 'pull', 'legs', 'upper', 'lower', 'full_body'];

/** What a version is mostly about, for the focus filter. */
export type VariationFocus = 'balanced' | 'chest' | 'shoulders' | 'triceps' | 'biceps' | 'back' | 'lats' | 'upper_back' | 'quads' | 'hamstrings' | 'glutes' | 'calves' | 'core';

export const VARIATION_FOCUS_LABELS: Record<VariationFocus, string> = {
  balanced: 'Balanced',
  chest: 'Chest',
  shoulders: 'Shoulders',
  triceps: 'Triceps',
  biceps: 'Biceps',
  back: 'Back',
  lats: 'Lats',
  upper_back: 'Upper back',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  calves: 'Calves',
  core: 'Core',
};
const FOCUS_ORDER = Object.keys(VARIATION_FOCUS_LABELS) as VariationFocus[];

/** The lead emphasis area as a filter focus (upper chest and chest are both "Chest"). */
const FOCUS_OF: Record<FocusArea, VariationFocus> = {
  upper_chest: 'chest',
  chest: 'chest',
  front_delts: 'shoulders',
  side_delts: 'shoulders',
  rear_delts: 'shoulders',
  triceps: 'triceps',
  biceps: 'biceps',
  forearms: 'biceps',
  lats: 'lats',
  upper_back: 'upper_back',
  traps: 'upper_back',
  lower_back: 'back',
  abs: 'core',
  obliques: 'core',
  quads: 'quads',
  hamstrings: 'hamstrings',
  glutes: 'glutes',
  calves: 'calves',
};

/**
 * A version's focus: "balanced" when the library says so, else its lead emphasis. Versions that
 * differ by style rather than focus (machines, home, low volume) still have a lead muscle.
 */
export function variationFocus(s: Pick<PremadeSession, 'tags' | 'emphasis'>): VariationFocus | null {
  if (s.tags?.includes('balanced')) return 'balanced';
  const lead = s.emphasis?.[0];
  return lead ? FOCUS_OF[lead] : null;
}

export interface VariationFacts {
  id: string;
  kind: SessionKind;
  /** Short chip label ("Upper chest", "Machines"). */
  label: string;
  name: string;
  description: string;
  focus: VariationFocus | null;
  /** "Upper chest, side delts" or "Balanced". */
  focusLabel: string;
  /** Main muscles by working sets (most first, at most four). */
  muscles: MuscleId[];
  musclesLabel: string;
  /** The first exercises, as named for the user's equipment. */
  preview: string[];
  /** Exercises beyond the preview. */
  more: number;
  equipment: EquipmentType[];
  equipmentLabel: string;
  /** What it was written for ("Full gym", "Home dumbbells"). */
  place: PlanEquipment;
  placeLabel: string;
  /** Can be done as written with the user's equipment. */
  fits: boolean;
  level: PlanLevel;
  levelLabel: string;
  minutes: number;
  /** The estimate's range (shown as "50–60 min"). */
  minutesLow: number;
  minutesHigh: number;
  workingSets: number;
  exercises: number;
  /** Why it may suit the user (empty when nothing stands out). */
  reasons: string[];
  /** The best match for the user among these versions. */
  best: boolean;
  /** The session as resolved for the user (for saving a copy). */
  session: PlanSession;
}

const PREVIEW = 5;

/**
 * Every version of a kind with its facts, best match for the user first (then library order).
 * Versions that can't be done with the user's equipment come last, marked `fits: false`.
 */
export function compareVariations(kind: SessionKind, opts: { ctx: EquipmentContext; lookup: ExerciseLookup; prefs?: VariationPrefs | null }): VariationFacts[] {
  const { ctx, lookup, prefs } = opts;
  const sessions = premadeSessionsByKind(kind);
  const ranked = prefs ? rankVariations(kind, { ...prefs, exclude: [] }) : [];
  const rank = new Map(ranked.map((r, i) => [r.session.id, i]));
  const reasons = new Map(ranked.map((r) => [r.session.id, r.reasons]));
  const place = prefs?.equipment ?? null;
  const facts = sessions.map((s, i): VariationFacts & { order: number } => {
    const session = resolveStandalone(s, contextForPlan(s.equipment, ctx), lookup);
    const stats = sessionStats(session, lookup);
    const { primary } = sessionMuscles(session, lookup);
    const equipment = sessionEquipment(session, lookup);
    const names = session.exercises.map((e) => lookup(e.exerciseId)?.name ?? e.exerciseId);
    const fits = place ? fitsEquipment(s, place) : true;
    return {
      id: s.id,
      kind,
      label: versionLabel(s),
      name: s.title ?? s.name,
      description: s.description,
      focus: variationFocus(s),
      focusLabel: emphasisLabel(s) ?? (s.tags?.includes('balanced') ? 'Balanced' : 'All-round'),
      muscles: primary.slice(0, 4),
      musclesLabel: primary
        .slice(0, 4)
        .map((m) => MUSCLE_LABELS[m])
        .join(', '),
      preview: names.slice(0, PREVIEW),
      more: Math.max(0, names.length - PREVIEW),
      equipment,
      equipmentLabel: equipment.length ? equipment.map((e) => EQUIPMENT_LABELS[e]).join(', ') : 'None',
      place: s.equipment,
      placeLabel: EQUIPMENT_PLAN_LABELS[s.equipment],
      fits,
      level: s.level,
      levelLabel: LEVEL_LABELS[s.level],
      minutes: stats.minutes,
      minutesLow: stats.minutesLow,
      minutesHigh: stats.minutesHigh,
      workingSets: stats.workingSets,
      exercises: stats.exercises,
      reasons: fits ? (reasons.get(s.id) ?? []) : [],
      best: false,
      session,
      order: fits ? (rank.get(s.id) ?? ranked.length + i) : 1000 + i,
    };
  });
  facts.sort((a, b) => a.order - b.order);
  const out = facts.map(({ order: _order, ...f }) => f);
  if (prefs && out[0]?.fits && rank.has(out[0].id)) out[0].best = true;
  return out;
}

/** The focus filter: "All", then each focus present, in a fixed order, with counts. */
export function focusOptions(facts: readonly Pick<VariationFacts, 'focus'>[]): { value: VariationFocus | 'all'; label: string; count: number }[] {
  const counts = new Map<VariationFocus, number>();
  for (const f of facts) if (f.focus) counts.set(f.focus, (counts.get(f.focus) ?? 0) + 1);
  return [{ value: 'all', label: 'All', count: facts.length }, ...FOCUS_ORDER.filter((k) => counts.has(k)).map((k) => ({ value: k, label: VARIATION_FOCUS_LABELS[k], count: counts.get(k)! }))];
}

/** Versions with this focus ("all": every one). */
export const withFocus = <T extends Pick<VariationFacts, 'focus'>>(facts: readonly T[], focus: VariationFocus | 'all'): T[] => (focus === 'all' ? [...facts] : facts.filter((f) => f.focus === focus));

/**
 * The facts that differ between the shown versions, for a one-line summary above the cards
 * ("Different: focus, time, equipment"). Empty when there is one version.
 */
export function differences(facts: readonly VariationFacts[]): string[] {
  if (facts.length < 2) return [];
  const differs = (key: (f: VariationFacts) => string | number) => new Set(facts.map(key)).size > 1;
  const out: string[] = [];
  if (differs((f) => f.focusLabel)) out.push('focus');
  if (differs((f) => f.musclesLabel)) out.push('main muscles');
  if (differs((f) => f.levelLabel)) out.push('level');
  if (differs((f) => Math.round(f.minutes / 5))) out.push('time');
  if (differs((f) => f.workingSets)) out.push('working sets');
  if (differs((f) => f.equipmentLabel)) out.push('equipment');
  return out;
}
