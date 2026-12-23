# Phase 14 report: Forge 1.8.0

Accounts and sync, daily logging, and Apple Health through Shortcuts. Setup steps for the server
are in [10-FRIENDS-AND-BACKEND.md](../10-FRIENDS-AND-BACKEND.md); the Apple Health guide is
[17-APPLE-HEALTH.md](../17-APPLE-HEALTH.md).

## What kind of testing this is

| Kind | What it means here |
|---|---|
| **Unit tests** (vitest) | App logic against an in-memory database and, for sync, an in-memory stand-in for the server. |
| **Database tests** | The real SQL (row-level security, sync, account deletion, the Apple Health function) on PostgreSQL 16. |
| **Simulated backend + browser** | The exported web app in **Chromium with phone emulation**, against a **local** Supabase stack (real PostgreSQL, Supabase Auth, PostgREST and a mail catcher) on this machine. Not the hosted Supabase project, not Safari, not an iPhone. |
| **Browser only** | The production-style build (no server), Chromium emulation. |
| **Physical device** | **None.** Nothing in this phase ran on a real phone or computer. |

## Results (build 1.8.0, commit 48c640b and later e2e fixes)

| Suite | Kind | Result |
|---|---|---|
| Unit tests | Unit | 3,889 passed, 4 skipped |
| SQL tests, migrations one by one and the one-file `setup.sql` | Database | 375 passed each way |
| Account journeys A–G (`e2e/accounts.cjs`) | Simulated backend + browser | 7 of 7 |
| Usability journeys (iPhone 13 + desktop) | Browser only | 32 of 32 |
| Training journeys (iPhone 13 + desktop) | Browser only | 58 of 58 (plus 2 run by the upgrade check) |
| Key flows (`e2e/flows.cjs`) | Browser only | 9 of 9 |
| Update from 1.7.0 with a rearranged Home and changed settings | Browser only | all checks |
| Update from 1.7.0 with an active plan | Browser only | all checks |

Account journeys: A a guest with weeks of data creates an account and the data moves in; B a
second device signs in and gets everything; C a second account sees nothing of the first, and a
shared device refuses to mix them; D offline at the gym (start, log sets, reload, finish,
reconnect, one sync); E the Apple Health endpoint gets the same day twice and replaces the steps;
F forgotten password from the email link; G account deletion removes it from the server and the
device keeps its data.

## Live site (after the deploy, Chromium emulation against https://ferrebeejayden.github.io/forge/)

- 1.8.0 is live: build `20261223.155627-a6fa6e3`. The shipped files contain no server address or
  key, so accounts stay hidden until the backend is set up.
- Fresh visit, iPhone and Pixel emulation: 42 of 42 checks (app shell, offline files, deep links,
  portfolio unchanged, no source published, no console errors).
- Browsers that had 1.7.0 installed: "Update ready" appeared, Restart switched to 1.8.0, and the
  rearranged Home, theme, settings, calorie targets, every logged row and the active plan's week
  were kept (`upgrade.cjs`, `plan-upgrade.cjs`, `prod.cjs --after-update`). One check in the last
  failed for a stale record (it expected 1.6.0 because that profile had already been updated in
  the 1.7 release); the check now compares with the new build instead.

## The independent review

An independent review of the account and sync code found eight problems before release. All are
fixed and covered by tests (`tests/accounts.test.ts`, `supabase/tests/70_*`):

1. A new device could overwrite the account's settings with its defaults if its first download
   failed. Now it sends nothing until the download is complete, and setup waits for it.
2. Switching accounts during a sync could send the rest of the round to the new account. A round
   now runs as one session from start to finish.
3. A sync claimed any device without an owner. Now only a device that synced with the same account
   before 1.8.
4. "Sign out and remove data" left photos, the workout in progress and safety copies behind.
5. Changing the password or deleting the account could skip the password check.
6. A zero from the Apple Health shortcut replaced real steps or saved a 0-hour night.
7. Devices of a deleted account stayed tied to it.
8. Email-link tokens stayed in the tab's storage.

Three of the new tests were run against the old code to check they catch the old behaviour; they
failed there and pass now.

## Test changes (none weakened)

- `flows.cjs` used the real date, so "start today's planned workout" failed on rest days. It now
  uses a fixed Monday, like the journeys. Redo setup skips a step the demo profile never answered
  (current training, asked since 1.6 and never guessed). The water flows read the water amount
  from the tile or the daily quest: a restored older backup keeps the Home it had.
- The plan-length journey now checks that review and plan screen describe the repeat the same way;
  it found a real mismatch ("8-week blocks" on a plan with no lighter week), fixed in the app.

## Not verified

- **On an iPhone:** the Home Screen app, the Shortcut itself (Health permissions, the automation,
  the Source filter), email links opening in Safari, offline use at the gym.
- **The hosted Supabase project:** not created yet; accounts stay hidden on the live site until it
  is (see doc 10). Real email delivery (SMTP) is untested.
- **Open Food Facts keyword search:** refused from this test machine; barcode lookup works.
