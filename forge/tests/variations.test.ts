/** Comparing versions of a workout (1.5.1): facts, focus filter, ranking for the user. */
import { describe, expect, it } from 'vitest';

import type { ExerciseInfo } from '@/core/training/planTypes';
import { exerciseLibrary } from '@/data/exercises';
import { PREMADE_SESSIONS, premadeKindOf } from '@/data/premade';
import { prefillAnswers, type BuilderAnswers, type ProfileFacts } from '@/features/plans/builder/answers';
import { variationPrefs } from '@/features/plans/builder/slots';
import { COMPARE_KINDS, compareVariations, differences, focusOptions, variationFocus, withFocus } from '@/features/plans/variations';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const profile: ProfileFacts = { training_days: [0, 2, 4], session_minutes: 60, experience: 'intermediate', equipment_access: ['commercial_gym'], training_prefs: null };
const prefsFor = (patch: Partial<BuilderAnswers> = {}) => variationPrefs({ ...prefillAnswers(profile).answers, ...patch });

describe('comparing versions of a kind', () => {
  it('describes every push version with the facts the cards show', () => {
    const facts = compareVariations('push', { ctx: {}, lookup, prefs: prefsFor() });
    expect(facts).toHaveLength(PREMADE_SESSIONS.filter((s) => premadeKindOf(s) === 'push').length);
    for (const f of facts) {
      expect(f.name).toBeTruthy();
      expect(f.label).toBeTruthy();
      expect(f.preview.length).toBeGreaterThan(0);
      expect(f.preview.length).toBeLessThanOrEqual(5);
      expect(f.preview.length + f.more).toBe(f.exercises);
      expect(f.minutes).toBeGreaterThan(20);
      expect(f.workingSets).toBeGreaterThan(8);
      expect(f.muscles.length).toBeGreaterThan(0);
      expect(f.equipmentLabel).not.toBe('');
      expect(f.session.exercises.length).toBe(f.exercises);
    }
    expect(facts.filter((f) => f.best)).toHaveLength(1);
    expect(facts[0]!.best).toBe(true);
  });

  it('filters by focus: balanced, chest, shoulders and triceps push days', () => {
    const facts = compareVariations('push', { ctx: {}, lookup });
    const opts = focusOptions(facts).map((o) => o.value);
    expect(opts).toEqual(expect.arrayContaining(['all', 'balanced', 'chest', 'shoulders', 'triceps']));
    expect(withFocus(facts, 'shoulders').map((f) => f.id)).toContain('push-shoulders');
    expect(withFocus(facts, 'triceps').map((f) => f.id)).toEqual(['push-triceps']);
    expect(withFocus(facts, 'balanced').map((f) => f.id)).toContain('push-a');
    expect(withFocus(facts, 'chest').map((f) => f.id)).toEqual(expect.arrayContaining(['push-chest', 'push-b']));
    expect(withFocus(facts, 'all')).toHaveLength(facts.length);
    // Without prefs: no best match and no reasons.
    expect(facts.some((f) => f.best || f.reasons.length)).toBe(false);
  });

  it('every compare kind has at least three versions and a focus for most of them', () => {
    for (const kind of COMPARE_KINDS) {
      const facts = compareVariations(kind, { ctx: {}, lookup });
      expect(facts.length, kind).toBeGreaterThanOrEqual(3);
      expect(facts.filter((f) => f.focus).length, kind).toBeGreaterThanOrEqual(facts.length / 2);
    }
    expect(variationFocus({ tags: ['balanced'], emphasis: ['chest'] })).toBe('balanced');
    expect(variationFocus({ emphasis: ['upper_chest'] })).toBe('chest');
    expect(variationFocus({})).toBeNull();
  });

  it('puts what suits the user first, with reasons', () => {
    const upper = compareVariations('push', { ctx: {}, lookup, prefs: prefsFor({ focus: { upper_chest: 'emphasis' } }) });
    expect(upper[0]!.id).toBe('push-b');
    expect(upper[0]!.reasons).toContain('Upper chest focus');
    // At home with dumbbells: the home version first; gym versions last, marked as not fitting.
    const home = compareVariations('push', { ctx: { available: new Set(['dumbbell', 'bodyweight']) }, lookup, prefs: prefsFor({ place: 'home_dumbbell' }) });
    expect(home[0]!.id).toBe('push-home');
    expect(home[0]!.fits).toBe(true);
    const firstGym = home.findIndex((f) => !f.fits);
    expect(firstGym).toBeGreaterThan(0);
    expect(home.slice(firstGym).every((f) => !f.fits && f.reasons.length === 0)).toBe(true);
    for (const f of home) for (const e of f.session.exercises) expect(['dumbbell', 'bodyweight']).toContain(byId.get(e.exerciseId)!.equipment);
  });

  it('names what differs between the shown versions', () => {
    const facts = compareVariations('push', { ctx: {}, lookup });
    const d = differences(withFocus(facts, 'all'));
    expect(d).toEqual(expect.arrayContaining(['focus', 'main muscles']));
    expect(differences(facts.slice(0, 1))).toEqual([]);
  });
});
