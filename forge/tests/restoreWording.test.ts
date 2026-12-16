/** Wording of the restore preview, result and undo confirmation (AW-2). */
import { describe, expect, it } from 'vitest';

import type { CategoryPreview } from '@/db/repos/backup';
import { categoryLine, restoreResult, undoMessage } from '@/features/settings/restoreBackup';

const p = (x: Partial<CategoryPreview>): CategoryPreview => ({ category: 'nutrition', inFile: 0, add: 0, update: 0, keep: 0, duplicates: 0, invalid: 0, remove: 0, ...x });

describe('restore wording', () => {
  it('merge lines name every outcome, newer-here included', () => {
    expect(categoryLine(p({ add: 12, update: 3, keep: 5, duplicates: 2, invalid: 1 }), 'merge')).toBe('12 new · 3 updated · 5 kept (same or newer here) · 2 already here, skipped · 1 damaged, skipped');
    expect(categoryLine(p({ remove: 4 }), 'merge')).toBe('4 deleted (deleted in the file)');
    expect(categoryLine(p({}), 'merge')).toBe('Nothing in this file');
  });
  it('replace lines say what is removed and restored', () => {
    expect(categoryLine(p({ remove: 40, add: 50, invalid: 2 }), 'replace')).toBe('Removes 40 · restores 50 · 2 damaged, skipped');
    expect(categoryLine(p({}), 'replace')).toBe('Nothing here or in the file');
  });
  it('result toast', () => {
    expect(restoreResult({ written: 52, upToDate: 3, duplicates: 2, invalid: 1 })).toBe('Restored 52 items · 3 already up to date · 2 duplicates skipped · 1 damaged item skipped');
    expect(restoreResult({ written: 1, upToDate: 0, duplicates: 0, invalid: 0 }, 4)).toBe('Restored 1 item · 4 photos');
  });
  it('undo confirmation warns about later changes', () => {
    expect(undoMessage({ at: 1, file: 'a.json', mode: 'replace' }, 0, '3 Dec at 2:05 PM')).toBe('Puts back everything as it was before you restored a.json (3 Dec at 2:05 PM). Sync and assistant settings stay as they are.');
    expect(undoMessage({ at: 1, file: 'a.json', mode: 'merge' }, 2, 'today')).toContain(' 2 items you added or changed since then will be lost.');
    expect(undoMessage({ at: 1, file: 'a.json', mode: 'merge' }, 1, 'today')).toContain(' 1 item you added or changed since then will be lost.');
  });
});
