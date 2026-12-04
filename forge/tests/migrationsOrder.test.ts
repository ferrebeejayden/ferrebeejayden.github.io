import { describe, expect, it } from 'vitest';
import { LATEST_VERSION, MIGRATIONS } from '@/db/migrations';

// `migrate()` skips every migration whose version is at or below the database's user_version, so
// a migration slotted in below an already-released version would never run on existing installs.
// Keep the list sorted and unique; release new migrations only with a version above the last one.
describe('migration list', () => {
  it('is sorted by version with no duplicates', () => {
    const versions = MIGRATIONS.map((m) => m.version);
    expect(versions).toEqual([...new Set(versions)].sort((a, b) => a - b));
    expect(versions[0]).toBe(1);
  });

  it('reports the highest version as latest', () => {
    expect(LATEST_VERSION).toBe(Math.max(...MIGRATIONS.map((m) => m.version)));
  });
});
