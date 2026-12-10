import { describe, expect, it } from 'vitest';

import { MOVEMENT_PATTERNS } from '@/core/types';
import { EXERCISES } from '@/data/exercises';
import { GUIDANCE_FAMILIES, STOP_RULE, guidanceFor } from '@/data/exercises/guidance';
import { VERIFIED_VIDEOS } from '@/data/exercises/videos';
import { educationCoverage } from '@/features/exercises/education';

// Same rule as tests/exercises.test.ts.
const CLAIM = /\b(cures?|heals?|healing|prevents? injur\w*|injury[- ]proof|guarantee[sd]?|fix(es)? (your )?(pain|posture))\b/i;

describe('exercise guidance (breathing and safety)', () => {
  it('gives every built-in breathing and safety text that ends with a stop rule', () => {
    for (const e of EXERCISES) {
      const g = guidanceFor({ ...e, isBuiltin: true });
      expect(g.breathing.length, e.id).toBeGreaterThan(10);
      expect(g.safety.length, e.id).toBeGreaterThan(0);
      expect(g.safety[g.safety.length - 1], e.id).toMatch(/^Stop if/);
      expect(g.general).toBe(false);
    }
  });

  it('is short, plain and makes no medical claims', () => {
    const seen = new Set<string>();
    for (const e of EXERCISES) {
      const g = guidanceFor({ ...e, isBuiltin: true });
      for (const t of [g.breathing, ...g.safety]) seen.add(t);
    }
    for (const t of seen) {
      expect(t, t).not.toMatch(CLAIM);
      expect(t.length, t).toBeLessThanOrEqual(140);
      expect(t, t).toMatch(/[.!]$/);
      expect(t).not.toMatch(/\{\{|\{%/);
    }
  });

  it('only overrides families that exist', () => {
    const families = new Set(EXERCISES.map((e) => e.family));
    for (const f of GUIDANCE_FAMILIES) expect(families.has(f), f).toBe(true);
  });

  it('adds spotter or safety-pin notes for heavy barbell work and stops for the Smith machine', () => {
    const byId = new Map(EXERCISES.map((e) => [e.id, e]));
    const safety = (id: string) => guidanceFor({ ...byId.get(id)!, isBuiltin: true }).safety.join(' ');
    expect(safety('bench-press-barbell')).toMatch(/spotter/);
    expect(safety('incline-press-barbell')).toMatch(/spotter/);
    expect(safety('back-squat-barbell')).toMatch(/safety pins/);
    expect(safety('incline-press-smith')).toMatch(/safety stops/);
    expect(safety('incline-press-dumbbell')).not.toMatch(/spotter|safety pins/);
  });

  it('uses family wording where it matters and keeps the rehab note', () => {
    const byFamily = (f: string) => EXERCISES.find((e) => e.family === f)!;
    expect(guidanceFor({ ...byFamily('kettlebell-swing'), isBuiltin: true }).breathing).toMatch(/hips snap/);
    expect(guidanceFor({ ...byFamily('farmers-carry'), isBuiltin: true }).safety[0]).toMatch(/flat back/);
    expect(guidanceFor({ ...byFamily('snatch'), isBuiltin: true }).safety.join(' ')).toMatch(/bumper plates/);
    const rehab = EXERCISES.filter((e) => e.category === 'rehab');
    expect(rehab.length).toBeGreaterThan(10);
    for (const e of rehab) expect(guidanceFor({ ...e, isBuiltin: true }).safety.join(' '), e.id).toMatch(/not a treatment/);
  });

  it('gives custom exercises general guidance for their pattern, or for the built-in they are based on', () => {
    for (const pattern of MOVEMENT_PATTERNS) {
      const g = guidanceFor({ pattern, category: 'strength', equipment: 'other', isBuiltin: false });
      expect(g.general).toBe(true);
      expect(g.breathing.length).toBeGreaterThan(10);
      expect(g.safety.at(-1)).toBe(STOP_RULE);
    }
    const based = guidanceFor({ pattern: 'other', category: 'strength', equipment: 'kettlebell', family: 'kettlebell-swing', isBuiltin: false });
    expect(based.general).toBe(true);
    expect(based.source).toBe('family');
  });
});

describe('education coverage: guidance and demonstrations', () => {
  it('counts guidance and demonstration coverage for the whole library', () => {
    const visible = EXERCISES.filter((e) => !e.canonicalId);
    const cov = educationCoverage(visible);
    expect(cov.withBreathing).toBe(cov.exercises);
    expect(cov.withSafety).toBe(cov.exercises);
    expect(cov.familyGuidance).toBeGreaterThan(100);
    expect(cov.verifiedVideo).toBe(Object.keys(VERIFIED_VIDEOS).length);
    expect(cov.verifiedVideo + cov.searchFallback).toBe(cov.exercises);
    expect(cov.animated + cov.pictogramOnly).toBe(cov.exercises);
    expect(cov.userLinks).toBe(0);
    expect(educationCoverage(visible, { userLinks: new Set([visible[0].id, 'unknown']) }).userLinks).toBe(1);
  });

  it('ships no unverified video addresses', () => {
    for (const [id, v] of Object.entries(VERIFIED_VIDEOS)) {
      expect(v.verifiedOn, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (v.startSec != null) expect(v.startSec).toBeGreaterThanOrEqual(0);
    }
  });
});
