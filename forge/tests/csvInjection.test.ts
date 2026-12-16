/** CSV formula-injection guard (AW-15). */
import { beforeEach, describe, expect, it } from 'vitest';

import { csvObjects, guardCell, parseCsv, toCsv, unguardCell } from '@/core/data/csv';
import { nutritionCsv } from '@/db/repos/backup';
import { quickAdd } from '@/db/repos/nutrition/entries';

import { freshDb } from './helpers/db';

describe('CSV formula guard', () => {
  it('prefixes text that a spreadsheet would run', () => {
    for (const bad of ['=HYPERLINK("http://x","click")', '+1+1', '-2+3', '@SUM(A1)', '\t=1', '\r=1', '=cmd|/C calc!A0'])
      expect(guardCell(bad)).toBe(`'${bad}`);
  });
  it('leaves plain text and plain numbers alone', () => {
    for (const ok of ['Oats', '-2.5', '+3', '42', 'a=b', ' =x', '', "'quoted"]) expect(guardCell(ok)).toBe(ok);
  });
  it('numbers stay numbers in the file', () => {
    expect(toCsv(['n', 'text'], [[-2.5, '=1+1']])).toBe("n,text\r\n-2.5,'=1+1\r\n");
  });
  it('tab and CR at the start are guarded inside quotes', () => {
    expect(parseCsv(toCsv(['a'], [['\r=1'], ['\t=2']]))).toEqual([['a'], ["'\r=1"], ["'\t=2"]]);
  });
  it('Forge reads its own guarded cells back as they were', () => {
    expect(unguardCell("'=SUM(A1)")).toBe('=SUM(A1)');
    expect(unguardCell("'-2")).toBe("'-2"); // never written by guardCell
    expect(unguardCell("'quoted")).toBe("'quoted");
    const { rows } = csvObjects(toCsv(['Name', 'Note'], [['=evil()', '- felt good']]));
    expect(rows[0]).toEqual({ name: '=evil()', note: '- felt good' });
  });
});

describe('exports use the guard', () => {
  beforeEach(async () => {
    await freshDb();
  });
  it('food log', () => {
    quickAdd({ date: '2026-12-01', meal: 'lunch', name: '=HYPERLINK("http://evil.example","free food")', kcal: 100 });
    const csv = nutritionCsv();
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.example"",""free food"")"`);
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  });
});
