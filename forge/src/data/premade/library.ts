/**
 * Browsing and choosing premade workouts: kinds, tags, versions and a deterministic ranking of
 * the versions of a kind for a user's preferences (equipment, level, volume style, focus).
 * Pure functions over the typed data, shared by the library screens and the plan builder.
 */
import { isRecoverySession, sessionKindOf } from '@/core/training/planGenerator';
import { slotCandidates, type EquipmentContext } from '@/core/training/planResolve';
import {
  FOCUS_AREA_INFO,
  SESSION_KIND_LABELS,
  SESSION_TAG_LABELS,
  type ExerciseLookup,
  type PlanEquipment,
  type PlanGoal,
  type PlanLevel,
  type PremadeExercise,
  type PremadeSession,
  type SessionKind,
  type SessionTag,
} from '@/core/training/planTypes';
import type { FocusArea, FocusLevel, VolumeStyle } from '@/core/types';

import { PREMADE_SESSIONS } from './sessions';

// ── Kinds ───────────────────────────────────────────────────────────────────

/**
 * Kind by premade group name, for sessions without a `kind` (every built-in session sets one;
 * saved data may not). Generator groups (push, pull, legs, upper, lower, full-body, chest_back,
 * active_recovery, ...) are mapped by the plan generator's `sessionKindOf`.
 */
export const DEFAULT_KIND_BY_GROUP: Readonly<Record<string, SessionKind>> = {
  foundation: 'full_body',
  home: 'full_body',
  'chest-triceps': 'chest',
  'back-biceps': 'back',
  'shoulders-arms': 'shoulders_arms',
  'quad-legs': 'legs',
  'hamstring-legs': 'legs',
  core: 'core',
  conditioning: 'conditioning',
  'arnold-chest-back': 'chest_back',
  'arnold-shoulders-arms': 'shoulders_arms',
  'bro-chest': 'chest',
  'bro-back': 'back',
  'bro-shoulders': 'shoulders',
  'bro-arms': 'arms',
  'bro-legs': 'legs',
  strength: 'strength',
  'pl-squat': 'strength',
  'pl-bench': 'strength',
  'pl-deadlift': 'strength',
  'pl-bench-volume': 'strength',
  'minimal-upper': 'upper',
  'minimal-lower': 'lower',
  'bw-upper': 'upper',
  'bw-lower': 'lower',
  'active-recovery': 'active_recovery',
};

/** What a premade session trains: its `kind`, else a default from its group, else from its category. */
export function premadeKindOf(s: Pick<PremadeSession, 'kind' | 'group' | 'category'>): SessionKind {
  if (s.kind) return s.kind;
  const byGroup = DEFAULT_KIND_BY_GROUP[s.group] ?? sessionKindOf(s.group);
  if (byGroup) return byGroup;
  if (s.category === 'recovery') return 'active_recovery';
  if (s.category === 'mobility') return 'mobility';
  if (s.category === 'cardio') return 'conditioning';
  if (s.category === 'strength') return 'strength';
  return 'full_body';
}

/** Easy days (active recovery): never a hard session, never counted as a workout. Shared with the plan generator. */
export { isRecoverySession };

// ── Filters ─────────────────────────────────────────────────────────────────

const LEVEL_RANK: Record<PlanLevel, number> = { beginner: 0, intermediate: 1, advanced: 2 };

/** Sessions written for these settings can be trained with the given equipment as written. */
const EQUIPMENT_FITS: Record<PlanEquipment, readonly PlanEquipment[]> = {
  gym: ['gym', 'machines', 'home_dumbbell', 'minimal', 'bodyweight'],
  machines: ['machines'],
  home_dumbbell: ['home_dumbbell', 'bodyweight'],
  minimal: ['minimal', 'home_dumbbell', 'bodyweight'],
  bodyweight: ['bodyweight'],
};

export interface SessionFilter {
  /** Every listed tag must be present. */
  tags?: readonly SessionTag[];
  /** Suitable for this level: the session's level is the same or easier. */
  level?: PlanLevel | null;
  /** Trainable as written with this equipment (a machine-only gym also takes `machine`-tagged gym sessions). */
  equipment?: PlanEquipment | null;
}

/** Whether a session can be done as written with the given equipment setting. */
export function fitsEquipment(s: Pick<PremadeSession, 'equipment' | 'tags'>, equipment: PlanEquipment): boolean {
  if (EQUIPMENT_FITS[equipment].includes(s.equipment)) return true;
  return equipment === 'machines' && !!s.tags?.includes('machine');
}

export function matchesSessionFilter(s: PremadeSession, f: SessionFilter = {}): boolean {
  if (f.tags?.length && !f.tags.every((t) => s.tags?.includes(t))) return false;
  if (f.level && LEVEL_RANK[s.level] > LEVEL_RANK[f.level]) return false;
  if (f.equipment && !fitsEquipment(s, f.equipment)) return false;
  return true;
}

/** Built-in sessions of one or more kinds, in library order, optionally filtered. */
export function premadeSessionsByKind(kind: SessionKind | readonly SessionKind[], filter: SessionFilter = {}, sessions: readonly PremadeSession[] = PREMADE_SESSIONS): PremadeSession[] {
  const kinds = new Set<SessionKind>(typeof kind === 'string' ? [kind] : kind);
  return sessions.filter((s) => kinds.has(premadeKindOf(s)) && matchesSessionFilter(s, filter));
}

/** Every version of the same kind, including `s` itself, in library order (the "Versions" switcher). */
export function versionsOf(s: PremadeSession, sessions: readonly PremadeSession[] = PREMADE_SESSIONS): PremadeSession[] {
  const kind = premadeKindOf(s);
  return sessions.filter((x) => premadeKindOf(x) === kind);
}

// ── Browsing ────────────────────────────────────────────────────────────────

export interface LibrarySection {
  id: string;
  label: string;
  /** Sessions of these kinds… */
  kinds: readonly SessionKind[];
  /** …or carrying any of these tags. */
  anyTags?: readonly SessionTag[];
  /** One plain sentence for the section header. */
  hint: string;
}

/** The "Premade workouts" sections, in display order. */
export const LIBRARY_SECTIONS: readonly LibrarySection[] = [
  { id: 'push', label: 'Push', kinds: ['push'], hint: 'Chest, shoulders and triceps.' },
  { id: 'pull', label: 'Pull', kinds: ['pull'], hint: 'Back, rear delts and biceps.' },
  { id: 'legs', label: 'Legs', kinds: ['legs'], hint: 'Quads, hamstrings, glutes and calves.' },
  { id: 'upper', label: 'Upper', kinds: ['upper'], hint: 'Chest, back, shoulders and arms in one session.' },
  { id: 'lower', label: 'Lower', kinds: ['lower'], hint: 'Legs, glutes and a little core.' },
  { id: 'full_body', label: 'Full body', kinds: ['full_body'], hint: 'Everything in one session.' },
  { id: 'chest_back', label: 'Chest & back', kinds: ['chest_back'], hint: 'Opposing muscles, pressing and pulling.' },
  { id: 'shoulders_arms', label: 'Shoulders & arms', kinds: ['shoulders_arms'], hint: 'Delts, biceps and triceps.' },
  { id: 'single', label: 'Single muscle', kinds: ['chest', 'back', 'shoulders', 'arms'], hint: 'One muscle group a session, as in a body-part split.' },
  { id: 'strength', label: 'Strength', kinds: ['strength'], anyTags: ['strength'], hint: 'Heavy main lifts, low reps, long rests.' },
  { id: 'athletic', label: 'Athletic', kinds: [], anyTags: ['athletic'], hint: 'Jumps, heavy lifts, carries and conditioning.' },
  { id: 'core', label: 'Core', kinds: ['core'], hint: 'Abs, obliques and trunk stability.' },
  { id: 'conditioning', label: 'Mobility & conditioning', kinds: ['conditioning', 'mobility', 'active_recovery'], hint: 'Cardio, intervals, mobility and easy recovery days.' },
];

/** Tag chips offered in the library, in display order. */
export const LIBRARY_TAGS: readonly SessionTag[] = ['machine', 'free_weight', 'home', 'dumbbell', 'bodyweight', 'beginner', 'lvhe', 'short'];

export const libraryTagLabel = (t: SessionTag): string => SESSION_TAG_LABELS[t];

export function sessionsInSection(section: LibrarySection, tags: readonly SessionTag[] = [], sessions: readonly PremadeSession[] = PREMADE_SESSIONS): PremadeSession[] {
  return sessions.filter((s) => {
    const inSection = section.kinds.includes(premadeKindOf(s)) || !!section.anyTags?.some((t) => s.tags?.includes(t));
    return inSection && tags.every((t) => s.tags?.includes(t));
  });
}

export const kindLabel = (k: SessionKind): string => SESSION_KIND_LABELS[k];

/** Hand-picked chip labels where the tags and emphasis alone would be ambiguous. */
const VERSION_LABELS: Readonly<Record<string, string>> = {
  'push-b': 'Upper chest',
  'push-shoulders': 'Shoulders',
  'pull-b': 'Thickness',
  'pull-width': 'Width',
  'pull-upper-back': 'Upper back',
  'legs-b': 'Version B',
  'legs-posterior': 'Posterior chain',
  'hamstring-legs': 'Hamstrings',
  'upper-b': 'Version B',
  'lower-a': 'Version A',
  'lower-b': 'Version B',
  'full-body-a': 'Version A',
  'full-body-b': 'Version B',
  'full-body-c': 'Version C',
  'foundation-a': 'Beginner A',
  'foundation-b': 'Beginner B',
  'home-a': 'Dumbbells A',
  'home-b': 'Dumbbells B',
  'home-c': 'Dumbbells C',
  'kb-full': 'Kettlebell',
  'chest-triceps': 'Chest & triceps',
  'bro-chest': 'Chest',
  'back-biceps': 'Back & biceps',
  'bro-back': 'Back',
  'bro-shoulders': 'Shoulders',
  'bro-arms': 'Arms',
  'arnold-chest-back': 'Version A',
  'chest-back-b': 'Version B',
  'shoulders-arms': 'Standard',
  'arnold-shoulders-arms': 'Arnold',
  'bro-legs': 'Leg day',
  'strength-a': 'Squat & bench',
  'strength-b': 'Deadlift & press',
  'strength-c': 'Front squat',
  'pl-squat': 'Squat day',
  'pl-bench': 'Bench day',
  'pl-deadlift': 'Deadlift day',
  'pl-bench-volume': 'Bench volume',
  core: 'Gym',
  'core-home': 'Home',
  conditioning: 'Mixed',
  'conditioning-intervals': 'Intervals',
  'conditioning-bw': 'Bodyweight',
};

const STYLE_LABELS: readonly (readonly [SessionTag, string])[] = [
  ['lvhe', 'Low volume'],
  ['beginner', 'Beginner'],
  ['machine', 'Machines'],
  ['bodyweight', 'Bodyweight'],
  ['home', 'Home'],
  ['dumbbell', 'Dumbbells'],
  ['limited', 'Minimal kit'],
  ['short', 'Quick'],
  ['athletic', 'Athletic'],
  ['strength', 'Heavy'],
  ['balanced', 'Balanced'],
];

/** A short label for the "Versions" switcher ("Balanced", "Upper chest", "Machines"). */
export function versionLabel(s: PremadeSession): string {
  const fixed = VERSION_LABELS[s.id];
  if (fixed) return fixed;
  for (const [tag, label] of STYLE_LABELS) if (s.tags?.includes(tag)) return label;
  if (s.tags?.includes('free_weight')) return 'Free weights';
  const lead = s.emphasis?.[0];
  if (lead && s.emphasis!.length <= 2) return FOCUS_AREA_INFO[lead].label;
  return s.variant ? `Version ${s.variant}` : s.title ?? s.name;
}

/** "Upper chest, side delts". */
export const emphasisLabel = (s: Pick<PremadeSession, 'emphasis'>): string | null => (s.emphasis?.length ? s.emphasis.map((a) => FOCUS_AREA_INFO[a].label.toLowerCase()).join(', ').replace(/^./, (c) => c.toUpperCase()) : null);

// ── Substitutions ───────────────────────────────────────────────────────────

/**
 * The swap pool for one exercise of a premade workout: its listed alternatives first, then the
 * best fits for the same movement slot with the user's equipment. Never the exercise itself.
 * Screens rank and explain these with the substitution engine (`substitutesFor` in
 * db/repos/exercises.ts, `only: pool`), which also drops hidden exercises.
 */
export function swapCandidates(e: Pick<PremadeExercise, 'slot' | 'exerciseId' | 'alts'>, ctx: EquipmentContext, lookup: ExerciseLookup, n = 4, current: string | null = e.exerciseId ?? null): string[] {
  const out: string[] = [];
  for (const id of [...(e.alts ?? []), ...slotCandidates(e.slot, ctx, lookup, { preferred: e.alts })]) {
    if (id === current || out.includes(id) || !lookup(id)) continue;
    out.push(id);
    if (out.length >= n) break;
  }
  return out;
}

// ── Ranking versions for a user ─────────────────────────────────────────────

export interface VariationPrefs {
  level?: PlanLevel | null;
  /** The user's equipment: sessions that can't be done as written are left out (unless nothing fits). */
  equipment?: PlanEquipment | null;
  /** Style or equipment preferences, e.g. ['machine'] or ['free_weight'], ['short']. */
  prefer?: readonly SessionTag[];
  volumeStyle?: VolumeStyle | null;
  /** Muscle areas the user wants more of (from the training preferences). */
  focus?: Partial<Record<FocusArea, FocusLevel>> | null;
  goal?: PlanGoal | null;
  /** Session ids to leave out (e.g. already used elsewhere in the plan). */
  exclude?: readonly string[];
  /** Soft time limit: longer sessions rank lower. Needs `minutesOf`. */
  maxMinutes?: number | null;
  minutesOf?: (s: PremadeSession) => number;
}

export interface RankedVariation {
  session: PremadeSession;
  score: number;
  /** Plain reasons it suits the user ("Machines", "Upper chest focus"). */
  reasons: string[];
}

/** Kinds that can stand in for each other when a kind has nothing suitable (a lower day can be a leg day). */
const RELATED_KINDS: Partial<Record<SessionKind, readonly SessionKind[]>> = { legs: ['lower'], lower: ['legs'] };

const exerciseSet = (s: PremadeSession) => new Set(s.exercises.map((e) => e.exerciseId ?? `slot:${e.slot}`));

/** 0 (nothing shared) to 1 (same exercises and same lead emphasis). */
function similarity(a: PremadeSession, b: PremadeSession): number {
  const ea = exerciseSet(a);
  const eb = exerciseSet(b);
  let shared = 0;
  for (const id of ea) if (eb.has(id)) shared++;
  const jaccard = shared / (ea.size + eb.size - shared || 1);
  const sameLead = a.emphasis?.[0] && a.emphasis[0] === b.emphasis?.[0] ? 1 : 0;
  return 0.8 * jaccard + 0.2 * sameLead;
}

function scoreSession(s: PremadeSession, p: VariationPrefs): RankedVariation {
  const reasons: string[] = [];
  let score = 0;
  const tags = new Set(s.tags ?? []);
  if (p.level) {
    const diff = LEVEL_RANK[s.level] - LEVEL_RANK[p.level];
    if (diff > 0) score -= 6 * diff;
    else if (diff === 0) {
      score += 2;
      reasons.push('Matches your level');
    }
    if (p.level === 'beginner' && tags.has('beginner')) {
      score += 2;
      reasons.push('Beginner friendly');
    }
  }
  if (p.equipment && s.equipment === p.equipment && p.equipment !== 'gym') {
    score += 3;
    reasons.push('Written for your equipment');
  }
  for (const t of p.prefer ?? []) {
    if (tags.has(t)) {
      score += 3;
      reasons.push(SESSION_TAG_LABELS[t]);
    }
  }
  if (p.volumeStyle === 'lvhe') {
    if (tags.has('lvhe')) {
      score += 4;
      reasons.push('Low volume, high effort');
    }
  } else if (p.volumeStyle && tags.has('lvhe')) score -= 4;
  if (p.volumeStyle === 'high') score += Math.min(2, s.exercises.reduce((n, e) => n + e.sets, 0) / 12);
  if (p.focus) {
    s.emphasis?.forEach((area, i) => {
      const want = p.focus![area];
      if (!want) {
        // Related area (focus "chest", emphasis "upper chest").
        const muscles = FOCUS_AREA_INFO[area].muscles;
        if (Object.keys(p.focus!).some((a) => FOCUS_AREA_INFO[a as FocusArea]?.muscles.some((m) => muscles.includes(m)))) score += 1;
        return;
      }
      score += (want === 'emphasis' ? 5 : 3) + (i === 0 ? 1 : 0);
      reasons.push(`${FOCUS_AREA_INFO[area].label} focus`);
    });
  } else if (tags.has('balanced')) score += 1;
  if (p.goal === 'strength' || p.goal === 'powerlifting') {
    if (tags.has('strength')) {
      score += 3;
      reasons.push('Heavy main lifts');
    }
  } else if (p.goal === 'hypertrophy' && tags.has('hypertrophy')) score += 1;
  else if (p.goal === 'general' && tags.has('balanced')) score += 1;
  if (p.maxMinutes && p.minutesOf && p.minutesOf(s) > p.maxMinutes) score -= 3;
  if (s.featured) score += 0.5;
  return { session: s, score, reasons: [...new Set(reasons)] };
}

/**
 * Versions of a kind ranked for the user's preferences, deterministic, with diversity: after the
 * best match, each next pick trades a little score for being different from the ones already
 * picked, so the first three are distinct A/B/C choices rather than near-copies.
 */
export function rankVariations(kind: SessionKind, prefs: VariationPrefs = {}, opts: { sessions?: readonly PremadeSession[]; diversity?: number } = {}): RankedVariation[] {
  const all = opts.sessions ?? PREMADE_SESSIONS;
  const exclude = new Set(prefs.exclude ?? []);
  const ofKinds = (kinds: readonly SessionKind[]) => all.filter((s) => kinds.includes(premadeKindOf(s)) && !exclude.has(s.id));
  const own = ofKinds([kind]);
  const fit = (list: PremadeSession[]) => (prefs.equipment ? list.filter((s) => fitsEquipment(s, prefs.equipment!)) : list);
  let pool = fit(own);
  // Nothing written for this equipment (no dumbbell "lower" day)? A related kind can stand in.
  const related = new Set<string>();
  const written = (list: PremadeSession[]) => !prefs.equipment || prefs.equipment === 'gym' || list.some((s) => s.equipment === prefs.equipment);
  if (RELATED_KINDS[kind] && (!pool.length || !written(pool))) {
    for (const s of fit(ofKinds(RELATED_KINDS[kind]!))) {
      related.add(s.id);
      pool.push(s);
    }
  }
  if (!pool.length) pool = own;
  const order = new Map(all.map((s, i) => [s.id, i]));
  const scored = pool.map((s) => {
    const r = scoreSession(s, prefs);
    return related.has(s.id) ? { ...r, score: r.score - 1 } : r;
  });
  const byScore = (a: RankedVariation, b: RankedVariation) => b.score - a.score || order.get(a.session.id)! - order.get(b.session.id)!;
  scored.sort(byScore);
  const lambda = opts.diversity ?? 4;
  const picked: RankedVariation[] = [];
  const rest = [...scored];
  while (rest.length) {
    let best = 0;
    let bestValue = -Infinity;
    rest.forEach((r, i) => {
      const penalty = picked.length ? Math.max(...picked.map((p) => similarity(p.session, r.session))) : 0;
      const value = r.score - lambda * penalty;
      if (value > bestValue + 1e-9) {
        bestValue = value;
        best = i;
      }
    });
    picked.push(rest.splice(best, 1)[0]!);
  }
  return picked;
}
