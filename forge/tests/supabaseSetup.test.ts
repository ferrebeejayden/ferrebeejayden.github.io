/** supabase/setup.sql (one file for a new project) must contain every migration, in order. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('supabase/setup.sql', () => {
  it('is up to date with supabase/migrations (run node scripts/supabase-setup.mjs)', async () => {
    const { setupSql } = await import('../scripts/supabase-setup.mjs');
    const root = join(__dirname, '..');
    expect(readFileSync(join(root, 'supabase/setup.sql'), 'utf8')).toBe(setupSql(root));
  });
});
