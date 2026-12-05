/**
 * Release notes shown in the app (Profile › Install & offline › Release notes, and once on Home
 * after an update). Newest first. Every release needs an entry here and a matching heading in
 * CHANGELOG.md; tests/release.test.ts checks both against package.json's version.
 */
import type { Release } from '@/core/app/release';

export const RELEASES: readonly Release[] = [
  {
    version: '1.1.0',
    date: '2026-12-05',
    title: 'Ready for everyday testing',
    notes: [
      'The version number and build are shown under Profile, and the update notice says which version is waiting.',
      'After an update, Home shows what changed once. All release notes are under Profile › Install & offline.',
      'Backup reminders: if you have never exported a backup, or the last one is more than two weeks old, Home offers to make one. "Not now" waits a week.',
      'Device testing checklist (Profile › Test Forge on this phone): tick off each check on your own phone and export the results.',
      'Report a problem (Profile): copies the version, build and device details with your description, ready to send.',
      'Safer rollbacks: if an earlier version of Forge is ever put back, it opens your data without changing it.',
    ],
    data: 'No change to how your data is stored. Updating keeps everything.',
  },
  {
    version: '1.0.0',
    date: '2026-12-04',
    title: 'First version on the web',
    notes: [
      'Workouts with warm-up and working sets, rest timer, templates, programs, gyms and machine settings.',
      'Food logging with a built-in food database and barcode lookup, water, sleep, steps and body weight.',
      'Works offline and installs to the home screen on iPhone and Android.',
      'Full backup and restore; everything stays on your device unless you turn on an account.',
    ],
  },
];
