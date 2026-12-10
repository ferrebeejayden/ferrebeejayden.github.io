import { describe, expect, it } from 'vitest';

import { contextForPlan } from '@/core/training/planResolve';
import type { ExerciseInfo, PremadeSession, SessionKind } from '@/core/training/planTypes';
import { exerciseLibrary } from '@/data/exercises';
import {
  fitsEquipment,
  getPremadeSession,
  isRecoverySession,
  LIBRARY_SECTIONS,
  LIBRARY_TAGS,
  PREMADE_SESSIONS,
  premadeSessionsByKind,
  rankVariations,
  premadeKindOf,
  sessionsInSection,
  substitutesFor,
  versionLabel,
  versionsOf,
} from '@/data/premade';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const ids = (list: readonly { id: string }[]) => list.map((s) => s.id);
const rankedIds = (kind: SessionKind, prefs: Parameters<typeof rankVariations>[1]) => rankVariations(kind, prefs).map((r) => r.session.id);

describe('premade library helpers', () => {
  it('know the kind of every session, with a fallback for saved data without one', () => {
    for (const s of PREMADE_SESSIONS) expect(premadeKindOf(s), s.id).toBe(s.kind);
    expect(premadeKindOf({ group: 'bro-arms', category: 'hypertrophy' })).toBe('arms');
    expect(premadeKindOf({ group: 'unknown', category: 'recovery' })).toBe('active_recovery');
    expect(premadeKindOf({ group: 'unknown', category: 'hypertrophy' })).toBe('full_body');
    // Generator group names come from the plan generator's own table.
    expect(premadeKindOf({ group: 'chest_back', category: 'hypertrophy' })).toBe('chest_back');
    expect(premadeKindOf({ group: 'active_recovery', category: 'recovery' })).toBe('active_recovery');
    expect(isRecoverySession(getPremadeSession('active-recovery')!)).toBe(true);
    expect(isRecoverySession(getPremadeSession('mobility-flow')!)).toBe(false);
    // One test for easy days everywhere: every active-recovery workout passes it, nothing else does.
    for (const s of PREMADE_SESSIONS) expect(isRecoverySession(s), s.id).toBe(s.kind === 'active_recovery');
  });

  it('list sessions by kind and filter by tags, level and equipment', () => {
    const push = premadeSessionsByKind('push');
    expect(push.length).toBeGreaterThanOrEqual(10);
    expect(push.every((s) => s.kind === 'push')).toBe(true);
    expect(ids(premadeSessionsByKind('push', { tags: ['machine'] }))).toEqual(['push-machine']);
    expect(premadeSessionsByKind(['push', 'pull'], { level: 'beginner' }).every((s) => s.level === 'beginner')).toBe(true);
    // Home dumbbells: written for home or bodyweight only.
    const home = premadeSessionsByKind(['push', 'pull', 'legs', 'upper', 'lower', 'full_body'], { equipment: 'home_dumbbell' });
    expect(home.length).toBeGreaterThanOrEqual(6);
    expect(home.every((s) => s.equipment === 'home_dumbbell' || s.equipment === 'bodyweight')).toBe(true);
    // A machine-only gym takes machine-tagged gym sessions too.
    expect(fitsEquipment(getPremadeSession('push-machine')!, 'machines')).toBe(true);
    expect(fitsEquipment(getPremadeSession('push-free')!, 'machines')).toBe(false);
  });

  it('offer every version of a kind with distinct short labels', () => {
    const pushA = getPremadeSession('push-a')!;
    expect(ids(versionsOf(pushA))).toEqual(ids(premadeSessionsByKind('push')));
    const kinds = new Set(PREMADE_SESSIONS.map(premadeKindOf));
    for (const k of kinds) {
      const labels = premadeSessionsByKind(k).map(versionLabel);
      expect(new Set(labels).size, `${k}: ${labels.join(', ')}`).toBe(labels.length);
      for (const l of labels) expect(l.length, l).toBeLessThanOrEqual(18);
    }
    expect(versionLabel(getPremadeSession('push-machine')!)).toBe('Machines');
    expect(versionLabel(getPremadeSession('push-b')!)).toBe('Upper chest');
  });

  it('browse every session in at least one section, with working tag chips', () => {
    const seen = new Set<string>();
    for (const sec of LIBRARY_SECTIONS) for (const s of sessionsInSection(sec)) seen.add(s.id);
    expect([...PREMADE_SESSIONS.map((s) => s.id)].filter((id) => !seen.has(id))).toEqual([]);
    for (const t of LIBRARY_TAGS) expect(PREMADE_SESSIONS.some((s) => s.tags?.includes(t)), t).toBe(true);
    const legs = LIBRARY_SECTIONS.find((s) => s.id === 'legs')!;
    expect(sessionsInSection(legs, ['lvhe']).map((s) => s.id)).toEqual(['legs-lvhe']);
    const strength = LIBRARY_SECTIONS.find((s) => s.id === 'strength')!;
    expect(ids(sessionsInSection(strength))).toEqual(expect.arrayContaining(['strength-a', 'strength-upper', 'strength-lower']));
  });

  it('suggest substitutions: listed alternatives first, never the exercise itself', () => {
    const s = getPremadeSession('push-a')!;
    const first = s.exercises[0]!;
    const subs = substitutesFor(first, contextForPlan('gym'), lookup, 4);
    expect(subs).not.toContain(first.exerciseId);
    expect(subs.length).toBeGreaterThan(0);
    if (first.alts?.length) expect(subs[0]).toBe(first.alts[0]);
    // At home, only home equipment.
    const home = substitutesFor(first, contextForPlan('home_dumbbell'), lookup, 6);
    for (const id of home) expect(['dumbbell', 'bodyweight', 'band', 'kettlebell']).toContain(lookup(id)!.equipment);
  });
});

describe('rankVariations', () => {
  it('is deterministic and covers every version once', () => {
    const a = rankVariations('push', { level: 'intermediate' });
    const b = rankVariations('push', { level: 'intermediate' });
    expect(a.map((r) => r.session.id)).toEqual(b.map((r) => r.session.id));
    expect(new Set(a.map((r) => r.session.id)).size).toBe(a.length);
    expect(a.length).toBe(premadeSessionsByKind('push').length);
  });

  it('prefers the equipment, effort style and level asked for', () => {
    expect(rankedIds('push', { prefer: ['machine'] })[0]).toBe('push-machine');
    expect(rankedIds('pull', { prefer: ['free_weight'] })[0]).toMatch(/^pull-(free|b)$/);
    expect(rankedIds('legs', { volumeStyle: 'lvhe', level: 'advanced' })[0]).toBe('legs-lvhe');
    expect(rankedIds('push', { level: 'beginner' })[0]).toMatch(/^push-(beginner|home)$/);
    // Equipment is a hard limit when something fits.
    const home = rankedIds('pull', { equipment: 'home_dumbbell' });
    expect(home[0]).toBe('pull-home');
    expect(home.every((id) => fitsEquipment(getPremadeSession(id)!, 'home_dumbbell'))).toBe(true);
    // No dumbbell-only "lower": a home lower day can be a home leg day.
    expect(rankedIds('lower', { equipment: 'home_dumbbell' })).toContain('legs-home');
    // Advanced users still see easier sessions, beginners don't get advanced ones first.
    const beginner = rankVariations('legs', { level: 'beginner' });
    expect(beginner[0]!.session.level).toBe('beginner');
  });

  it('follows the muscles the user wants to bring up', () => {
    expect(rankedIds('push', { focus: { upper_chest: 'emphasis' }, volumeStyle: 'standard' })[0]).toBe('push-b');
    expect(rankedIds('pull', { focus: { rear_delts: 'emphasis' } })[0]).toBe('pull-rear-delts');
    expect(rankedIds('legs', { focus: { glutes: 'emphasis' } })[0]).toBe('legs-glutes');
    expect(rankedIds('push', { focus: { triceps: 'priority' } })[0]).toBe('push-triceps');
    const r = rankVariations('pull', { focus: { rear_delts: 'emphasis' } })[0]!;
    expect(r.reasons.join(' ')).toMatch(/Rear delts/);
  });

  it('gives distinct A/B/C choices rather than near-copies', () => {
    const top = rankVariations('push', { level: 'intermediate' }).slice(0, 3).map((r) => r.session);
    for (let i = 0; i < top.length; i++)
      for (let j = i + 1; j < top.length; j++) {
        const a = new Set(top[i]!.exercises.map((e) => e.exerciseId));
        const shared = top[j]!.exercises.filter((e) => a.has(e.exerciseId)).length;
        expect(shared, `${top[i]!.id} / ${top[j]!.id}`).toBeLessThanOrEqual(3);
      }
  });

  it('can leave sessions out and rank a custom list', () => {
    expect(rankedIds('push', { exclude: ['push-a'] })).not.toContain('push-a');
    const only: PremadeSession[] = [getPremadeSession('push-a')!, getPremadeSession('push-b')!];
    expect(rankVariations('push', {}, { sessions: only }).map((r) => r.session.id).sort()).toEqual(['push-a', 'push-b']);
  });
});
