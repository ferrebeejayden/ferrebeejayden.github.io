/**
 * Programming audit of the premade workout library: per-session caps, exercise order, duplicate
 * movements, meaningful variations, tags that tell the truth and sensible plans. Every rule is
 * written as "collect problems, expect none", so a failure lists every offender at once.
 */
import { describe, expect, it } from 'vitest';

import { contextForPlan, MACHINE_EQUIPMENT, resolvePlan, resolveStandalone, sessionStats } from '@/core/training/planResolve';
import { FOCUS_AREA_INFO, type ExerciseInfo, type PremadeExercise, type PremadePlan, type PremadeSession, type SessionKind } from '@/core/training/planTypes';
import { getSlot } from '@/core/training/slots';
import type { EquipmentType, MuscleId } from '@/core/types';
import { exerciseLibrary } from '@/data/exercises';
import { isRecoverySession, PREMADE_PLANS, PREMADE_SESSION_MAP, PREMADE_SESSIONS, premadeKindOf } from '@/data/premade';

const defs = exerciseLibrary();
const byId = new Map(defs.map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const def = (e: PremadeExercise) => byId.get(e.exerciseId!)!;

/** Slots that are not lifting: no caps, no order rules, no duplicate rule. */
const NON_LIFT = new Set(['cardio', 'conditioning', 'mobility', 'stretch']);
const lifts = (s: PremadeSession) => s.exercises.filter((e) => !NON_LIFT.has(e.slot));
/** A main lift: a compound exercise in a compound slot (or a close-grip press / chin-up in an arm slot). */
const isMain = (e: PremadeExercise) =>
  !NON_LIFT.has(e.slot) && e.slot !== 'power' && e.slot !== 'carry' && def(e).mechanic === 'compound' && (!!getSlot(e.slot)?.compound || e.slot === 'triceps' || e.slot === 'biceps');
const isIsolation = (e: PremadeExercise) => !NON_LIFT.has(e.slot) && e.slot !== 'power' && e.slot !== 'carry' && !isMain(e);

/** Direct (primary-muscle) working sets per muscle, as written. */
function directSets(s: PremadeSession): Partial<Record<MuscleId, number>> {
  const out: Partial<Record<MuscleId, number>> = {};
  for (const e of lifts(s)) for (const m of def(e).primary) out[m] = (out[m] ?? 0) + e.sets;
  return out;
}
const areaSets = (s: PremadeSession, muscles: readonly MuscleId[]) => {
  const d = directSets(s);
  return muscles.reduce((n, m) => n + (d[m] ?? 0), 0);
};
const workingSets = (s: PremadeSession) => lifts(s).reduce((n, e) => n + e.sets, 0);
const minutesOf = (s: PremadeSession) => sessionStats(resolveStandalone(s, contextForPlan(s.equipment), lookup), lookup).minutes;
/** Share of the lifts (or of everything, for sessions without lifts) whose equipment passes `ok`. */
const share = (s: PremadeSession, ok: (eq: EquipmentType) => boolean, all = false) => {
  const l = all || !lifts(s).length ? s.exercises : lifts(s);
  return l.filter((e) => ok(def(e).equipment)).length / (l.length || 1);
};
const byKind = (kind: SessionKind) => PREMADE_SESSIONS.filter((s) => premadeKindOf(s) === kind);

const FREE: ReadonlySet<EquipmentType> = new Set(['barbell', 'dumbbell', 'ez_bar', 'trap_bar', 'kettlebell', 'landmine', 'bodyweight']);
const HOME: ReadonlySet<EquipmentType> = new Set(['dumbbell', 'bodyweight', 'band', 'kettlebell']);
const BODYWEIGHT: ReadonlySet<EquipmentType> = new Set(['bodyweight', 'suspension', 'band']);
const LIMITED: ReadonlySet<EquipmentType> = new Set(['dumbbell', 'band', 'bodyweight', 'kettlebell']);
const DUMBBELL: ReadonlySet<EquipmentType> = new Set(['dumbbell', 'bodyweight']);

describe('premade library audit: every workout', () => {
  it('has a kind, tags and a warm-up', () => {
    const problems: string[] = [];
    for (const s of PREMADE_SESSIONS) {
      if (!s.kind) problems.push(`${s.id}: no kind`);
      if (!s.tags) problems.push(`${s.id}: no tags`);
      if (!s.emphasis?.length && !['conditioning', 'mobility', 'active_recovery'].includes(premadeKindOf(s))) problems.push(`${s.id}: no emphasis`);
      // Warm-up guidance, unless the session opens with easy cardio; and one of the first two
      // loaded main lifts gets warm-up sets (bodyweight sessions warm up with the notes).
      const opensEasy = s.exercises[0]?.slot === 'cardio';
      if (!opensEasy && !s.warmupNotes) problems.push(`${s.id}: no warm-up notes`);
      const mains = s.exercises.filter(isMain).slice(0, 2);
      if (!opensEasy && s.equipment !== 'bodyweight' && mains.length && !mains.some((e) => e.warmups)) problems.push(`${s.id}: no warm-up sets on ${mains[0]!.exerciseId}`);
    }
    expect(problems).toEqual([]);
  });

  it('stays within ~12 direct sets per muscle and 28 working sets (14 for low volume)', () => {
    const problems: string[] = [];
    for (const s of PREMADE_SESSIONS) {
      for (const [m, n] of Object.entries(directSets(s))) if (n! > 12) problems.push(`${s.id}: ${n} direct ${m} sets`);
      const cap = s.tags?.includes('lvhe') ? 14 : 28;
      if (workingSets(s) > cap) problems.push(`${s.id}: ${workingSets(s)} working sets`);
    }
    expect(problems).toEqual([]);
  });

  it('puts main lifts before isolation work (pre-exhaust is flagged in the notes)', () => {
    const problems: string[] = [];
    for (const s of PREMADE_SESSIONS) {
      const lastMain = s.exercises.reduce((at, e, i) => (isMain(e) ? i : at), -1);
      s.exercises.forEach((e, i) => {
        if (i < lastMain && isIsolation(e) && !/pre-exhaust/i.test(e.notes ?? '')) problems.push(`${s.id}: ${e.exerciseId} before a main lift`);
      });
    }
    expect(problems).toEqual([]);
  });

  it('never repeats a movement with the same equipment without saying why', () => {
    const problems: string[] = [];
    for (const s of PREMADE_SESSIONS) {
      const l = lifts(s);
      l.forEach((b, j) => {
        for (const a of l.slice(0, j)) {
          if (def(a).pattern === def(b).pattern && def(a).equipment === def(b).equipment && !b.notes) problems.push(`${s.id}: ${a.exerciseId} + ${b.exerciseId}`);
        }
      });
    }
    expect(problems).toEqual([]);
  });

  it('takes a realistic time (short ≤ 35 min, others 30–90)', () => {
    const problems: string[] = [];
    for (const s of PREMADE_SESSIONS) {
      const m = minutesOf(s);
      if (s.tags?.includes('short') ? m > 35 || m < 15 : m < 30 || m > 90) problems.push(`${s.id}: ${m} min`);
    }
    expect(problems).toEqual([]);
  });

  it('trains its emphasis directly', () => {
    const problems: string[] = [];
    for (const s of PREMADE_SESSIONS) {
      for (const area of s.emphasis ?? []) {
        const info = FOCUS_AREA_INFO[area];
        const sets = lifts(s)
          .filter((e) => def(e).primary.some((m) => info.muscles.includes(m)) && (!info.patterns || info.patterns.includes(def(e).pattern)))
          .reduce((n, e) => n + e.sets, 0);
        if (sets < 2) problems.push(`${s.id}: emphasis ${area} gets ${sets} direct sets`);
      }
    }
    expect(problems).toEqual([]);
  });
});

describe('premade library audit: tags tell the truth', () => {
  const tagged = (t: string) => PREMADE_SESSIONS.filter((s) => s.tags?.includes(t as never));

  it('equipment tags match the exercises', () => {
    const problems: string[] = [];
    for (const s of tagged('machine')) if (share(s, (eq) => MACHINE_EQUIPMENT.has(eq)) < 0.7) problems.push(`${s.id}: machine`);
    for (const s of tagged('free_weight')) if (share(s, (eq) => FREE.has(eq)) < 0.7) problems.push(`${s.id}: free_weight`);
    for (const s of tagged('home')) if (share(s, (eq) => HOME.has(eq), true) < 1) problems.push(`${s.id}: home`);
    for (const s of tagged('bodyweight')) if (share(s, (eq) => BODYWEIGHT.has(eq), true) < 1) problems.push(`${s.id}: bodyweight`);
    for (const s of tagged('limited')) if (share(s, (eq) => LIMITED.has(eq), true) < 1) problems.push(`${s.id}: limited`);
    for (const s of tagged('dumbbell')) {
      if (share(s, (eq) => DUMBBELL.has(eq), true) < 1 || share(s, (eq) => eq === 'dumbbell') < 0.6) problems.push(`${s.id}: dumbbell`);
    }
    // The equipment a session is written for implies its tag.
    const implied = { home_dumbbell: 'home', bodyweight: 'bodyweight', minimal: 'limited', machines: 'machine' } as const;
    for (const s of PREMADE_SESSIONS) {
      const t = implied[s.equipment as keyof typeof implied];
      if (t && !s.tags?.includes(t)) problems.push(`${s.id}: ${s.equipment} without the ${t} tag`);
    }
    expect(problems).toEqual([]);
  });

  it('beginner sessions are simple, machine and dumbbell based, with reps in reserve', () => {
    const problems: string[] = [];
    for (const s of tagged('beginner')) {
      if (s.level !== 'beginner') problems.push(`${s.id}: level ${s.level}`);
      if (s.exercises.length > 6) problems.push(`${s.id}: ${s.exercises.length} exercises`);
      for (const e of s.exercises) {
        if (def(e).level === 'advanced') problems.push(`${s.id}: advanced ${e.exerciseId}`);
        if (e.rir != null && e.rir < 2) problems.push(`${s.id}: RIR ${e.rir} on ${e.exerciseId}`);
      }
      if (share(s, (eq) => MACHINE_EQUIPMENT.has(eq) || eq === 'dumbbell') < 0.6) problems.push(`${s.id}: mostly barbell or bodyweight`);
    }
    expect(problems).toEqual([]);
  });

  it('low-volume sessions use 1–2 hard sets and keep heavy compounds', () => {
    const problems: string[] = [];
    for (const s of tagged('lvhe')) {
      for (const e of s.exercises) {
        if (e.sets > 2) problems.push(`${s.id}: ${e.sets} sets of ${e.exerciseId}`);
        if (isIsolation(e) && (e.rir ?? 0) > 1) problems.push(`${s.id}: RIR ${e.rir} on ${e.exerciseId}`);
      }
      if (!s.exercises.some((e) => isMain(e) && (e.repMax ?? 99) <= 10 && (e.warmups ?? 0) >= 1)) problems.push(`${s.id}: no heavy compound`);
    }
    expect(problems).toEqual([]);
  });

  it('strength, athletic, balanced and short sessions live up to their names', () => {
    const problems: string[] = [];
    for (const s of tagged('strength')) {
      const first = s.exercises.find(isMain);
      if (!first || (first.repMax ?? 99) > 6) problems.push(`${s.id}: first main lift not heavy`);
    }
    for (const s of tagged('athletic')) {
      if (!s.exercises.slice(0, 2).some((e) => e.slot === 'power')) problems.push(`${s.id}: no jumps early`);
      if (!s.exercises.some((e) => e.slot === 'conditioning' || e.slot === 'carry')) problems.push(`${s.id}: no carries or conditioning`);
    }
    for (const s of tagged('balanced')) {
      const d = directSets(s);
      const trained = Object.values(d).filter((n) => n! >= 3).length;
      if (trained < 3) problems.push(`${s.id}: only ${trained} muscles with 3+ sets`);
    }
    for (const s of tagged('short')) if (lifts(s).length > 7) problems.push(`${s.id}: ${lifts(s).length} lifts`);
    expect(problems).toEqual([]);
  });

  it('recovery days have no hard sets', () => {
    const recovery = PREMADE_SESSIONS.filter(isRecoverySession);
    expect(recovery.length).toBeGreaterThanOrEqual(1);
    const problems: string[] = [];
    for (const s of recovery) {
      if (s.category !== 'recovery' || s.kind !== 'active_recovery') problems.push(`${s.id}: category/kind`);
      for (const e of s.exercises) {
        if (!['cardio', 'mobility', 'stretch'].includes(e.slot)) problems.push(`${s.id}: ${e.slot}`);
        if (e.rir != null) problems.push(`${s.id}: RIR on ${e.exerciseId}`);
      }
      const m = minutesOf(s);
      if (m < 20 || m > 40) problems.push(`${s.id}: ${m} min`);
    }
    expect(problems).toEqual([]);
  });
});

describe('premade library audit: variations', () => {
  it('every kind has real alternatives (Push, Pull and Legs at least ten)', () => {
    for (const k of ['push', 'pull', 'legs'] as const) expect(byKind(k).length, k).toBeGreaterThanOrEqual(10);
    for (const k of ['upper', 'lower', 'full_body', 'chest_back', 'shoulders_arms', 'strength', 'core', 'conditioning'] as const) expect(byKind(k).length, k).toBeGreaterThanOrEqual(2);
  });

  it('versions of a kind differ by at least three exercises or half the workout', () => {
    const problems: string[] = [];
    const kinds = new Set(PREMADE_SESSIONS.map(premadeKindOf));
    for (const k of kinds) {
      const list = byKind(k);
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = new Set(list[i]!.exercises.map((e) => e.exerciseId));
          const b = new Set(list[j]!.exercises.map((e) => e.exerciseId));
          const onlyA = [...a].filter((x) => !b.has(x)).length;
          const onlyB = [...b].filter((x) => !a.has(x)).length;
          const union = new Set([...a, ...b]).size;
          if (Math.min(onlyA, onlyB) < 3 && (onlyA + onlyB) / union < 0.5) problems.push(`${list[i]!.id} ~ ${list[j]!.id}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('focus versions lead with and do the most of their focus', () => {
    const get = (id: string) => PREMADE_SESSION_MAP.get(id)!;
    const problems: string[] = [];
    const delts = (s: PremadeSession) => areaSets(s, ['front_delts', 'side_delts', 'rear_delts']);
    const chest = (s: PremadeSession) => areaSets(s, ['chest']);
    const triceps = (s: PremadeSession) => areaSets(s, ['triceps']);
    if (!(delts(get('push-shoulders')) > chest(get('push-shoulders')))) problems.push('push-shoulders: more chest than delts');
    const mostTriceps = Math.max(...byKind('push').filter((s) => s.id !== 'push-triceps').map(triceps));
    if (!(triceps(get('push-triceps')) > mostTriceps)) problems.push('push-triceps: not the most triceps');
    if (get('pull-rear-delts').exercises.filter((e) => def(e).primary.includes('rear_delts')).length < 2) problems.push('pull-rear-delts: fewer than 2 rear-delt exercises');
    const mostBiceps = Math.max(...byKind('pull').filter((s) => s.id !== 'pull-biceps').map((s) => areaSets(s, ['biceps'])));
    if (!(areaSets(get('pull-biceps'), ['biceps']) > mostBiceps)) problems.push('pull-biceps: not the most biceps');
    const firstPattern = (s: PremadeSession) => def(s.exercises.find((e) => isMain(e) || e.slot === 'glutes')!).pattern;
    for (const s of PREMADE_SESSIONS) {
      const lead = s.emphasis?.[0];
      const kind = premadeKindOf(s);
      if (lead === 'upper_chest' && !['incline_push'].includes(firstPattern(s))) problems.push(`${s.id}: upper chest but starts with ${firstPattern(s)}`);
      if (kind === 'pull' && lead === 'lats' && firstPattern(s) !== 'vertical_pull') problems.push(`${s.id}: lats but starts with ${firstPattern(s)}`);
      if (kind === 'pull' && lead === 'upper_back' && firstPattern(s) !== 'horizontal_pull') problems.push(`${s.id}: upper back but starts with ${firstPattern(s)}`);
      if (kind === 'legs' && lead === 'glutes' && firstPattern(s) !== 'hip_extension') problems.push(`${s.id}: glutes but starts with ${firstPattern(s)}`);
      if (kind === 'legs' && lead === 'hamstrings' && !['hinge', 'hip_extension', 'knee_flexion'].includes(firstPattern(s))) problems.push(`${s.id}: hamstrings but starts with ${firstPattern(s)}`);
    }
    expect(problems).toEqual([]);
  });
});

describe('premade library audit: plans', () => {
  /** The week as session ids (rotations scaled to 7 days), recovery days dropped. */
  const hardWeek = (p: PremadePlan) => p.schedule.filter((id): id is string => !!id && !isRecoverySession(PREMADE_SESSION_MAP.get(id)!));
  const perWeek = (p: PremadePlan) => (p.scheduleMode === 'rotation' ? 7 / p.schedule.length : 1);
  /** Plans that train a muscle once a week by design. */
  const ONCE_A_WEEK: Record<string, string> = {
    'ppl-3': 'Classic once-a-week PPL for beginners',
    bro: 'Body-part split: one long session per muscle',
    'ppl-upper-4': 'Legs once a week with a full leg day; upper body twice',
  };

  it('never schedule seven hard days in a row', () => {
    for (const p of PREMADE_PLANS) {
      const hard = p.schedule.map((id) => !!id && !isRecoverySession(PREMADE_SESSION_MAP.get(id)!));
      // Longest cyclic run of hard days.
      let run = 0;
      let longest = 0;
      for (const h of [...hard, ...hard]) {
        run = h ? run + 1 : 0;
        longest = Math.max(longest, run);
      }
      expect(Math.min(longest, hard.length), p.id).toBeLessThanOrEqual(6);
    }
  });

  it('train every major muscle at least twice a week from three days up', () => {
    const problems: string[] = [];
    const MAJOR: Record<string, MuscleId[]> = { chest: ['chest'], back: ['lats', 'upper_back'], quads: ['quads'], hamstrings: ['hamstrings'] };
    for (const p of PREMADE_PLANS) {
      if (p.daysPerWeek < 3 || ONCE_A_WEEK[p.id]) continue;
      const week = hardWeek(p).map((id) => PREMADE_SESSION_MAP.get(id)!);
      for (const [area, muscles] of Object.entries(MAJOR)) {
        const hits = week.filter((s) => areaSets(s, muscles) >= 2).length * perWeek(p);
        // A rotation that comes round every fourth day (1.75×) counts as twice a week.
        if (hits < 1.75) problems.push(`${p.id}: ${area} ${hits.toFixed(1)}×/week`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('balance pushing and pulling', () => {
    const PUSH = new Set(['horizontal_push', 'incline_push', 'decline_push', 'vertical_push']);
    const PULL = new Set(['horizontal_pull', 'vertical_pull', 'pullover']);
    const problems: string[] = [];
    for (const p of PREMADE_PLANS) {
      const d = resolvePlan({ ...p, schedule: p.schedule.map((id) => (id && isRecoverySession(PREMADE_SESSION_MAP.get(id)!) ? null : id)) }, PREMADE_SESSION_MAP, {}, lookup);
      let push = 0;
      let pull = 0;
      for (const k of d.cycle) {
        const s = k ? d.sessions.find((x) => x.key === k) : null;
        for (const e of s?.exercises ?? []) {
          const pat = lookup(e.exerciseId)?.pattern;
          if (pat && PUSH.has(pat)) push += e.sets;
          if (pat && PULL.has(pat)) pull += e.sets;
        }
      }
      const ratio = push / (pull || 1);
      if (ratio < 0.6 || ratio > 1.6) problems.push(`${p.id}: push ${push} : pull ${pull}`);
    }
    expect(problems).toEqual([]);
  });
});
