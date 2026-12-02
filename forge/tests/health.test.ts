import { describe, expect, it } from 'vitest';
import { dedupeIntervals, pickDaily } from '@/core/health/dedupe';
import { readiness } from '@/core/health/readiness';

describe('readiness', () => {
  it('good signals → train normally', () => {
    const r = readiness({ sleepHours: 8, sleepQuality: 4, soreness: 1, stress: 2, energy: 4 });
    expect(r.advice).toBe('train_normally');
  });
  it('poor signals → rest/lighter with reasons', () => {
    const r = readiness({ sleepHours: 4.5, sleepQuality: 1, soreness: 5, stress: 5, energy: 1 });
    expect(['rest_day', 'lighter_session']).toContain(r.advice);
    expect(r.prioritizeSleep).toBe(true);
    expect(r.reasons.length).toBeGreaterThan(2);
  });
  it('no data → null score', () => {
    expect(readiness({}).score).toBeNull();
  });
});

describe('dedupe', () => {
  it('daily: picks highest priority source, never sums', () => {
    const rows = [
      { date: '2026-12-01', source: 'apple_health', steps: 9000 },
      { date: '2026-12-01', source: 'manual', steps: 9500 },
      { date: '2026-12-02', source: 'apple_health', steps: 4000 },
    ];
    const m = pickDaily(rows, 'steps', ['manual', 'apple_health']);
    expect(m.get('2026-12-01')).toEqual({ value: 9500, source: 'manual' });
    expect(m.get('2026-12-02')?.value).toBe(4000);
  });
  it('intervals: drops overlapping lower-priority samples', () => {
    const s = [
      { id: 'watch', source: 'apple_health', start: 0, end: 3600 },
      { id: 'phone', source: 'health_connect', start: 600, end: 3000 },
      { id: 'later', source: 'health_connect', start: 7200, end: 9000 },
    ];
    expect(dedupeIntervals(s, ['apple_health', 'health_connect']).map((x) => x.id)).toEqual(['watch', 'later']);
  });
});
