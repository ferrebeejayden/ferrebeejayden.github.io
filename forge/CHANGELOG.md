# Forge release notes

The same notes appear in the app under Profile › Release notes, and once on Home after an
update. Every release gets an entry here and in `src/data/releases.ts` (tests/release.test.ts
checks that both match `package.json`). How to cut a release and how to roll one back:
[docs/12-RELEASES-AND-ROLLBACK.md](docs/12-RELEASES-AND-ROLLBACK.md).

## 1.1.0 (2026-12-05)

Ready for everyday testing.

- The version number and build are shown under Profile, and the update notice says which
  version is waiting.
- After an update, Home shows what changed once. All release notes are under Profile ›
  Install & offline.
- Backup reminders: if you have never exported a backup, or the last one is more than two
  weeks old, Home offers to make one. "Not now" waits a week.
- Device testing checklist (Profile › Test Forge on this phone): tick off each check on your
  own phone and export the results.
- Report a problem (Profile): copies the version, build and device details with your
  description, ready to send.
- Safer rollbacks: if an earlier version of Forge is ever put back, it opens your data
  without changing it.

Data: no change to how data is stored. Updating keeps everything.

Under the hood: on iPhone, exports open the share sheet ("Save to Files"), which works more
reliably in the installed app than a download. `e2e/prod.cjs` checks the deployed site.

## 1.0.0 (2026-12-04)

First version on the web (build 20261205.155323-ebd5cb6 at
https://ferrebeejayden.github.io/forge/).

- Workouts with warm-up and working sets, rest timer, templates, programs, gyms and machine
  settings.
- Food logging with a built-in food database and barcode lookup, water, sleep, steps and body
  weight.
- Works offline and installs to the home screen on iPhone and Android.
- Full backup and restore; everything stays on your device unless you turn on an account.
