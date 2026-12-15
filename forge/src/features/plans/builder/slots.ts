/**
 * A plan's day slots ("Push A", "Pull A", "Legs A", "Push B", ...) and the versions each can
 * hold: the session built for the user's answers, the premade plan's own session, any premade
 * version of the same kind (ranked for the user), or the user's own exercises.
 *
 * Pure (no React, no database). Premade data is only read: every session put in a slot is a
 * fresh copy, so editing or saving the plan never changes the library.
 */
import { fitSession, sameDayEquipment, type DayEquipment } from '@/core/training/dayEquipment';
import { replaceSession } from '@/core/training/planEdit';
import { isRecoverySession, sessionKindOf } from '@/core/training/planGenerator';
import { contextForPlan, resolveSession, sessionSeconds, slotCandidates, type EquipmentContext } from '@/core/training/planResolve';
import type { ExerciseLookup, PlanAdjust, PlanDraft, PlanSession, PremadeSession, SessionKind, SessionTag } from '@/core/training/planTypes';
import type { EquipmentType } from '@/core/types';
import { emphasisLabel, getPremadeSession, premadeKindOf, rankVariations, versionLabel, type RankedVariation, type VariationPrefs } from '@/data/premade';
import { sessionContext } from '@/features/plans/equipment';

import type { BuilderAnswers } from './answers';

/** One workout of the plan, used on one or more days. */
export interface PlanSlot {
  /** The session key (every day that uses it follows a change). */
  key: string;
  name: string;
  /** What it trains; null for a session with no premade versions (a generated "Focus" day). */
  kind: SessionKind | null;
  /** 0 for the first slot of its kind (A), 1 for the second (B), ... */
  nth: number;
  /** Cycle positions that use it. */
  days: number[];
  recovery: boolean;
}

/** What a slot holds. */
export type SlotChoice = { type: 'generated' } | { type: 'premade'; id: string } | { type: 'own' };

export const choiceId = (c: SlotChoice | null | undefined): string | null => (!c ? null : c.type === 'premade' ? c.id : c.type);
export const sameChoice = (a: SlotChoice | null | undefined, b: SlotChoice | null | undefined) => choiceId(a) === choiceId(b);

/** The kind a session trains: its premade source's kind, else its generated group's. */
export function slotKindOf(s: Pick<PlanSession, 'sourceId' | 'group' | 'category'>): SessionKind | null {
  const premade = s.sourceId ? getPremadeSession(s.sourceId) : null;
  if (premade) return premadeKindOf(premade);
  if (isRecoverySession(s)) return 'active_recovery';
  return sessionKindOf(s.group);
}

/** The plan's workouts in the order the week first uses them. */
export function planSlots(d: Pick<PlanDraft, 'cycle' | 'sessions'>): PlanSlot[] {
  const order: string[] = [];
  for (const k of d.cycle) if (k && !order.includes(k)) order.push(k);
  for (const s of d.sessions) if (!order.includes(s.key)) order.push(s.key);
  const seen = new Map<string, number>();
  const out: PlanSlot[] = [];
  for (const key of order) {
    const s = d.sessions.find((x) => x.key === key);
    if (!s) continue;
    const kind = slotKindOf(s);
    const tag = kind ?? `key:${key}`;
    const nth = seen.get(tag) ?? 0;
    seen.set(tag, nth + 1);
    out.push({ key, name: s.name, kind, nth, days: d.cycle.map((k, i) => (k === key ? i : -1)).filter((i) => i >= 0), recovery: isRecoverySession(s) });
  }
  return out;
}

/** Days in one cycle: hard sessions, active-recovery days and rest days. */
export function weekCounts(d: Pick<PlanDraft, 'cycle' | 'sessions'>): { hard: number; recovery: number; rest: number } {
  const byKey = new Map(d.sessions.map((s) => [s.key, s]));
  let hard = 0;
  let recovery = 0;
  for (const k of d.cycle) {
    const s = k ? byKey.get(k) : null;
    if (!s) continue;
    if (isRecoverySession(s)) recovery++;
    else hard++;
  }
  return { hard, recovery, rest: d.cycle.length - hard - recovery };
}

/** The equipment context the builder resolves sessions in (the same one the generator uses). */
export function builderContext(a: Pick<BuilderAnswers, 'place' | 'style'>, available: ReadonlySet<EquipmentType> | null): EquipmentContext {
  return contextForPlan(a.place, { focus: a.place === 'gym' && a.style !== 'mixed' ? a.style : null, available });
}

/** Tags a version is preferred for, from the answers (machines, free weights, short sessions). */
export function preferredTags(a: Pick<BuilderAnswers, 'place' | 'style' | 'minutes' | 'level'>): SessionTag[] {
  const out: SessionTag[] = [];
  if (a.place === 'gym' && a.style === 'machines') out.push('machine');
  if (a.place === 'gym' && a.style === 'free_weights') out.push('free_weight');
  if (a.minutes <= 45) out.push('short');
  return out;
}

/** How the premade versions are ranked for these answers. */
export function variationPrefs(a: BuilderAnswers, minutesOf?: (s: PremadeSession) => number): VariationPrefs {
  return {
    level: a.level,
    equipment: a.place,
    prefer: preferredTags(a),
    volumeStyle: a.volumeStyle,
    focus: Object.keys(a.focus).length ? a.focus : null,
    goal: a.goal,
    maxMinutes: minutesOf ? a.minutes + 5 : null,
    minutesOf,
  };
}

/**
 * Replaces exercises the user avoids or has hidden with the next best fit for the same movement
 * (never another avoided one, never one already in the session); drops one when nothing fits.
 */
export function withoutAvoided(s: PlanSession, ctx: EquipmentContext, lookup: ExerciseLookup, avoid: ReadonlySet<string>): PlanSession {
  if (!avoid.size || !s.exercises.some((e) => avoid.has(e.exerciseId))) return s;
  const used = new Set(s.exercises.map((e) => e.exerciseId));
  const exercises: PlanSession['exercises'] = [];
  for (const e of s.exercises) {
    if (!avoid.has(e.exerciseId)) {
      exercises.push(e);
      continue;
    }
    const next = slotCandidates(e.slot, ctx, lookup, { exclude: new Set([...avoid, ...used]) })[0];
    if (!next) continue;
    used.add(next);
    exercises.push({ ...e, exerciseId: next });
  }
  return { ...s, exercises };
}

/** Every session of a draft without avoided exercises (premade plans were written without the user's list). */
export function draftWithoutAvoided(d: PlanDraft, ctx: EquipmentContext, lookup: ExerciseLookup, avoid: ReadonlySet<string>): PlanDraft {
  if (!avoid.size) return d;
  return { ...d, sessions: d.sessions.map((s) => withoutAvoided(s, ctx, lookup, avoid)) };
}

/** A premade version resolved for the user's equipment, as the slot's session (fresh copy). */
export function resolveVersion(premade: PremadeSession, slotKey: string, ctx: EquipmentContext, lookup: ExerciseLookup, opts: { avoid?: ReadonlySet<string>; adjust?: PlanAdjust } = {}): PlanSession {
  const s = resolveSession(premade, ctx, lookup, { key: slotKey, adjust: opts.adjust });
  return withoutAvoided(s, ctx, lookup, opts.avoid ?? new Set());
}

/** An empty session in the slot, for the user to add their own exercises. */
export const emptySession = (s: PlanSession): PlanSession => ({ ...s, sourceId: null, notes: null, warmupNotes: null, exercises: [] });

export interface ChoiceEnv {
  ctx: EquipmentContext;
  lookup: ExerciseLookup;
  avoid: ReadonlySet<string>;
  /** The plan built for the answers (the "generated" choice), when there is one. */
  generated?: PlanDraft | null;
  /** A premade plan's own settings (its set and effort changes also apply to swapped-in versions). */
  adjust?: PlanAdjust;
}

/** The workout's own place carried over (only when it has one, so other sessions keep their shape). */
const placed = (s: PlanSession, eq: DayEquipment | null | undefined): PlanSession => {
  if (eq) return { ...s, equipment: eq };
  if (!('equipment' in s)) return s;
  const { equipment: _drop, ...rest } = s;
  return rest;
};

/**
 * The session a choice stands for in a slot, or null when it isn't available. A workout trained
 * somewhere else (`current.equipment`) gets the version resolved for that place.
 */
export function sessionForChoice(choice: SlotChoice, slot: PlanSlot, current: PlanSession, env: ChoiceEnv): PlanSession | null {
  const eq = current.equipment ?? null;
  const ctx = eq ? sessionContext(current, env.ctx) : env.ctx;
  if (choice.type === 'own') return placed(emptySession(current), eq);
  if (choice.type === 'generated') {
    const g = env.generated?.sessions.find((s) => s.key === slot.key);
    if (!g) return null;
    const copy = { ...g, exercises: g.exercises.map((e) => ({ ...e })) };
    return eq ? placed(fitSession(copy, ctx, env.lookup, env.avoid), eq) : copy;
  }
  const premade = getPremadeSession(choice.id);
  return premade ? placed(resolveVersion(premade, slot.key, ctx, env.lookup, { avoid: env.avoid, adjust: env.adjust }), eq) : null;
}

/**
 * 1.5.1: trains one workout somewhere else ("Home dumbbells" on Saturday) or back with the rest of
 * the plan (null). Its version is resolved again for that place (your own exercises are fitted
 * to it: anything that can't be done there becomes the best fit for the same movement). Every
 * other workout stays exactly as it was.
 */
export function applyDayEquipment(d: PlanDraft, slot: PlanSlot, choice: SlotChoice | null, eq: DayEquipment | null, env: ChoiceEnv): PlanDraft {
  const current = d.sessions.find((s) => s.key === slot.key);
  if (!current || sameDayEquipment(current.equipment, eq)) return d;
  const moved = placed(current, eq);
  const next =
    choice && choice.type !== 'own'
      ? sessionForChoice(choice, slot, moved, env)
      : eq
        ? placed(fitSession(moved, sessionContext(moved, env.ctx), env.lookup, env.avoid), eq)
        : moved;
  return replaceSession(d, slot.key, next ?? moved, { keepName: true });
}

/** The draft with one slot changed to a choice. Every other slot stays exactly as it was. */
export function applyChoice(d: PlanDraft, slot: PlanSlot, choice: SlotChoice, env: ChoiceEnv): PlanDraft {
  const current = d.sessions.find((s) => s.key === slot.key);
  if (!current) return d;
  const next = sessionForChoice(choice, slot, current, env);
  return next ? replaceSession(d, slot.key, next, { keepName: true }) : d;
}

/** A version the slot sheet offers. */
export interface VersionOption {
  choice: SlotChoice;
  label: string;
  /** The session's own name ("Push", "Upper chest push"). */
  title: string;
  description: string | null;
  reasons: string[];
  emphasis: string | null;
}

/**
 * Versions for one slot: the session built for the answers (when there is one), the premade
 * plan's own session (premade path), then the premade versions ranked for the user, then "your
 * own exercises" (when allowed). The sheet marks what "Fill every day for me" would pick as
 * suggested; none is "the best".
 */
export function versionOptions(slot: PlanSlot, opts: { ranked: readonly RankedVariation[]; generated?: PlanSession | null; planSourceId?: string | null; allowOwn?: boolean }): VersionOption[] {
  const out: VersionOption[] = [];
  if (opts.generated) {
    out.push({ choice: { type: 'generated' }, label: 'Built for your answers', title: opts.generated.name, description: opts.generated.focus, reasons: ['Uses your focus areas, time and equipment'], emphasis: null });
  }
  const planOwn = opts.planSourceId ? getPremadeSession(opts.planSourceId) : null;
  if (planOwn) out.push({ choice: { type: 'premade', id: planOwn.id }, label: 'As in the plan', title: planOwn.title ?? planOwn.name, description: planOwn.focus, reasons: [versionLabel(planOwn)], emphasis: emphasisLabel(planOwn) });
  for (const r of opts.ranked) {
    if (r.session.id === planOwn?.id) continue;
    out.push({ choice: { type: 'premade', id: r.session.id }, label: versionLabel(r.session), title: r.session.title ?? r.session.name, description: r.session.focus, reasons: r.reasons.slice(0, 3), emphasis: emphasisLabel(r.session) });
  }
  if (opts.allowOwn) out.push({ choice: { type: 'own' }, label: 'Your own exercises', title: slot.name, description: 'Start empty and add exercises in the next step', reasons: [], emphasis: null });
  return out;
}

/**
 * "Fill every day for me": the n-th slot of a kind gets the n-th ranked version, so Push A and
 * Push B differ (the ranking already spreads its top picks apart). Slots with no premade version
 * keep the session built for the answers, or their current choice.
 */
export function fillAssignments(slots: readonly PlanSlot[], rank: (kind: SessionKind) => readonly RankedVariation[], opts: { hasGenerated?: (key: string) => boolean; current?: Readonly<Record<string, SlotChoice | null>> } = {}): Record<string, SlotChoice> {
  const out: Record<string, SlotChoice> = {};
  for (const slot of slots) {
    const ranked = slot.kind ? rank(slot.kind) : [];
    if (ranked.length) out[slot.key] = { type: 'premade', id: ranked[slot.nth % ranked.length]!.session.id };
    else if (opts.hasGenerated?.(slot.key)) out[slot.key] = { type: 'generated' };
    else if (opts.current?.[slot.key]) out[slot.key] = opts.current[slot.key]!;
  }
  return out;
}

/** Estimated minutes of a premade version for these settings (used to rank long ones lower). */
export function premadeMinutes(ctx: EquipmentContext, lookup: ExerciseLookup): (s: PremadeSession) => number {
  const cache = new Map<string, number>();
  return (s) => {
    let m = cache.get(s.id);
    if (m == null) {
      m = Math.round(sessionSeconds(resolveSession(s, ctx, lookup), lookup) / 60);
      cache.set(s.id, m);
    }
    return m;
  };
}

/** Ranked premade versions per kind for these answers (computed once per kind). */
export function versionRanker(a: BuilderAnswers, ctx: EquipmentContext, lookup: ExerciseLookup): (kind: SessionKind) => readonly RankedVariation[] {
  const prefs = variationPrefs(a, premadeMinutes(ctx, lookup));
  const cache = new Map<SessionKind, RankedVariation[]>();
  return (kind) => {
    let r = cache.get(kind);
    if (!r) {
      r = rankVariations(kind, prefs);
      cache.set(kind, r);
    }
    return r;
  };
}
