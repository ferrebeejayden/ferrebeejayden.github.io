/**
 * Versioning, release notes and the Home notices behind them.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { backupReminder, EVERY_DAYS, FIRST_AFTER_DAYS, MIN_ITEMS } from '@/core/app/backupReminder';
import { BASELINE_VERSION, compareVersions, initialSeenVersion, unseenReleases, type Release } from '@/core/app/release';
import { RELEASES } from '@/data/releases';
import { db } from '@/db/driver';
import { kvGet, kvSet } from '@/db/helpers';
import { backupDataStats, currentBackupReminder, lastBackupAt, markSeen, recordBackup, SEEN_KEY, seedSeenVersion, snoozeBackupReminder, syncLooksOn, unseen } from '@/features/app/notices';

import { freshDb } from './helpers/db';

const ROOT = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')) as { expo: { version: string } };
const DAY = 86_400_000;

describe('version and release notes stay in step', () => {
  it('package.json and app.json carry the same version', () => {
    expect(app.expo.version).toBe(pkg.version);
  });

  it('the newest release note is for the current version, newest first, with a CHANGELOG entry each', () => {
    expect(RELEASES[0].version).toBe(pkg.version);
    const sorted = [...RELEASES].sort((a, b) => compareVersions(b.version, a.version));
    expect(RELEASES.map((r) => r.version)).toEqual(sorted.map((r) => r.version));
    expect(new Set(RELEASES.map((r) => r.version)).size).toBe(RELEASES.length);
    const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
    for (const r of RELEASES) {
      expect(changelog).toContain(`## ${r.version} (${r.date})`);
      expect(r.notes.length).toBeGreaterThan(0);
    }
  });
});

describe('compareVersions / unseenReleases', () => {
  it('compares numerically, not as text', () => {
    expect(compareVersions('1.10.0', '1.9.3')).toBeGreaterThan(0);
    expect(compareVersions('1.2.0', '1.2')).toBe(0);
    expect(compareVersions('v2.0.0', '1.99.99')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.1')).toBeLessThan(0);
  });

  const R = (version: string): Release => ({ version, date: '2026-01-01', title: version, notes: ['x'] });
  const list = [R('1.3.0'), R('1.2.0'), R('1.1.0'), R('1.0.0')];

  it('shows releases after the last seen one up to the running one, newest first', () => {
    expect(unseenReleases(list, '1.0.0', '1.2.0').map((r) => r.version)).toEqual(['1.2.0', '1.1.0']);
    expect(unseenReleases(list, '1.2.0', '1.2.0')).toEqual([]);
    expect(unseenReleases(list, null, '1.2.0')).toEqual([]);
    // Rolled back to an older build than the one last seen: nothing to show.
    expect(unseenReleases(list, '1.3.0', '1.2.0')).toEqual([]);
  });

  it('a new install has nothing to catch up on; an existing one sees everything since the baseline', () => {
    expect(initialSeenVersion({ existingData: false, current: '1.1.0' })).toBe('1.1.0');
    expect(initialSeenVersion({ existingData: true, current: '1.1.0' })).toBe(BASELINE_VERSION);
  });
});

describe('backupReminder', () => {
  const now = Date.UTC(2026, 11, 20);
  const base = { now, lastBackupAt: null, snoozedUntil: null, items: 20, firstDataAt: now - 30 * DAY, lastDataAt: now - DAY };

  it('stays quiet until there is something worth backing up', () => {
    expect(backupReminder({ ...base, items: MIN_ITEMS - 1 }).show).toBe(false);
    expect(backupReminder({ ...base, firstDataAt: now - (FIRST_AFTER_DAYS - 1) * DAY }).show).toBe(false);
    expect(backupReminder(base)).toEqual({ show: true, daysSince: null });
  });

  it('reminds when the last backup is old and something changed since', () => {
    const old = now - EVERY_DAYS * DAY;
    expect(backupReminder({ ...base, lastBackupAt: old })).toEqual({ show: true, daysSince: EVERY_DAYS });
    expect(backupReminder({ ...base, lastBackupAt: old, lastDataAt: old - 1 }).show).toBe(false);
    expect(backupReminder({ ...base, lastBackupAt: now - (EVERY_DAYS - 1) * DAY }).show).toBe(false);
  });

  it('respects a snooze and cloud sync', () => {
    expect(backupReminder({ ...base, snoozedUntil: now + 1 }).show).toBe(false);
    expect(backupReminder({ ...base, snoozedUntil: now - 1 }).show).toBe(true);
    expect(backupReminder({ ...base, syncOn: true }).show).toBe(false);
  });
});

describe('Home notices state (kv, device-local)', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('seeds "last seen" once: existing installs get the notes, new ones do not', () => {
    seedSeenVersion('1.1.0', true);
    expect(kvGet(SEEN_KEY, null)).toBe(BASELINE_VERSION);
    seedSeenVersion('1.1.0', false); // never overwritten
    expect(kvGet(SEEN_KEY, null)).toBe(BASELINE_VERSION);
    expect(unseen(pkg.version).map((r) => r.version)).toContain(pkg.version);
    markSeen(pkg.version);
    expect(unseen(pkg.version)).toEqual([]);
  });

  it('counts finished workouts and logged items, records backups and snoozes', () => {
    const t = Date.now();
    const d = (days: number) => t - days * DAY;
    db().run("INSERT INTO workout_sessions (id, name, started_at, ended_at, date, created_at, updated_at) VALUES ('w1', 'Push', ?, ?, '2026-11-01', ?, ?)", [d(30), d(30), d(30), d(30)]);
    db().run("INSERT INTO workout_sessions (id, name, started_at, date, created_at, updated_at) VALUES ('w2', 'Open', ?, '2026-11-02', ?, ?)", [d(1), d(1), d(1)]); // in progress: not counted
    for (let i = 0; i < 5; i++) db().run('INSERT INTO food_entries (id, date, meal, name, kcal, logged_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [`f${i}`, '2026-11-20', 'lunch', 'Oats', 380, d(10), d(10), d(2)]);
    expect(backupDataStats()).toEqual({ items: 6, firstDataAt: d(30), lastDataAt: d(2) });
    expect(currentBackupReminder().show).toBe(true);

    recordBackup(d(3));
    expect(lastBackupAt()).toBe(d(3));
    recordBackup(d(40)); // restoring an older file never moves the date back
    expect(lastBackupAt()).toBe(d(3));
    expect(currentBackupReminder().show).toBe(false);
    expect(currentBackupReminder({ at: t + 20 * DAY }).show).toBe(true); // backup 23 days old, data changed after it

    snoozeBackupReminder(t + 20 * DAY);
    expect(currentBackupReminder({ at: t + 20 * DAY }).show).toBe(false);
    expect(currentBackupReminder({ at: t + 20 * DAY + 8 * DAY }).show).toBe(true);
  });

  it('treats sync as the backup only while it is on and working', () => {
    expect(syncLooksOn(false)).toBe(false);
    expect(syncLooksOn(true)).toBe(false);
    kvSet('sync.status', { at: Date.now(), ok: true, pushed: 1, pulled: 0 });
    expect(syncLooksOn(true)).toBe(true);
    expect(syncLooksOn(true, Date.now() + 8 * DAY)).toBe(false);
  });
});
