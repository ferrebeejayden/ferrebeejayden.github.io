import { describe, expect, it } from 'vitest';

import { addDays, dayKey, diffDays, parseDay } from '@/core/dates';

/** The original implementation, kept as the reference for the fast path. */
function parseDaySlow(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

describe('parseDay', () => {
  it('matches the split-based parse for day keys across years, month ends and leap days', () => {
    let k = '2019-12-25';
    for (let i = 0; i < 2000; i++) {
      expect(parseDay(k).getTime()).toBe(parseDaySlow(k).getTime());
      k = addDays(k, 1);
    }
    for (const leap of ['2020-02-29', '2024-02-29', '2023-03-01']) expect(dayKey(parseDay(leap))).toBe(leap);
  });

  it('treats unusual input exactly like before', () => {
    for (const k of ['2024-1-5', '2024-01-1 ', '2024-13-01', '2024-00-10', '2024-02-30', 'abcd-ef-gh', '', '2024', '2024-01', '+024-01-01', '2024/01/01'])
      expect(String(parseDay(k).getTime())).toBe(String(parseDaySlow(k).getTime()));
  });

  it('keeps addDays and diffDays consistent over several years', () => {
    expect(addDays('2023-12-31', 1)).toBe('2024-01-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(diffDays('2021-01-01', addDays('2021-01-01', 1200))).toBe(1200);
  });
});
