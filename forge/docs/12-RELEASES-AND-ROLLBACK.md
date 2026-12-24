# Releases, updates and rollback

How a new version of Forge reaches phones, why updating never loses data, and how to put an
earlier version back if a release goes wrong. The deploy itself (GitHub Pages, one-time setup)
is in [09-DEPLOYMENT.md](09-DEPLOYMENT.md).

## Version numbers

| What | Example | Where it comes from | Where you see it |
|---|---|---|---|
| Version | `1.8.0` | `package.json` and `app.json` (tests keep them equal) | Bottom of Profile, Profile › Release notes, Install & offline, About, problem reports |
| Build | `20261216.200321-6867f84` | Build time (UTC) and commit, stamped by `scripts/build-pwa.mjs` | Same places, plus `<meta name="forge-build">`, `sw.js` and `/forge/version.json` |
| Data format | `v12` | Highest schema migration applied (`PRAGMA user_version`) | Install & offline, problem reports |

- **PATCH** (1.1.0 → 1.1.1): fixes only.
- **MINOR** (1.1.0 → 1.2.0): new features. May add tables or columns.
- **MAJOR**: not planned. Data changes are always additive (below), so there is no "breaking"
  data version.

Every deploy gets a new build id, even when the version doesn't change (for example a rebuild).
The version only changes when you bump it.

## How an update reaches a phone

1. A deploy publishes new files and a new `sw.js` (the service worker), which lists every file
   with its SHA-256.
2. Forge checks for a new `sw.js` when it starts and when it comes back to the foreground (at
   most every 30 minutes), or when you tap **Check for update** (Profile › Install & offline).
3. The new version downloads **in the background** while the old one keeps running. Every file
   is checked against its SHA-256; a half-finished deploy or a stale CDN copy is never
   installed, and the phone keeps the version it has.
4. When the download is complete, a pill above the tab bar says **"Forge 1.2.0 ready"** (or
   "Update ready") with **Restart**. Nothing reloads by itself. If a workout is running, Restart
   asks first, saves it, and the workout reopens after the restart.
5. If you ignore it, the new version takes over the next time Forge is fully closed and
   reopened.
6. After the restart, Home shows **"What's new in 1.2.0"** once (dismiss it or open the notes).
   A new install doesn't see it; it only appears for people who were already using Forge.

## Why updating keeps your data

- **App files and data are stored separately.** The service worker only manages its own file
  cache (`forge-precache-<build>`). Your data is a SQLite database saved in IndexedDB, which the
  service worker never touches.
- **Data migrations take a safety copy first.** When a new version needs to change the data
  format, it first saves a full copy of the database (`backup:v<N>`; shown as "Safety copies"
  under Install & offline). If any step fails, the copy is put back and the app explains what
  happened; nothing is half-migrated (`src/db/safeMigrate.ts`, tests in
  `tests/safeMigrate.test.ts`).
- **Migrations only add.** New tables, new columns (with a default if NOT NULL), new indexes,
  backfills. Never drop, rename or delete. `tests/migrationsAdditive.test.ts` fails the build
  if a migration does, and `tests/migrationsOrder.test.ts` keeps them in order.
- **Checked on the live site.** `e2e/prod.cjs --keep DIR` saves browser profiles with real
  data before a deploy; after the deploy, `e2e/prod.cjs --after-update DIR` reopens them and
  checks that the update is offered, Restart switches to the new build, and every workout, set,
  food entry and water log is still there (results: [qa/prod-results.md](qa/prod-results.md)).
  That is Chromium emulation, not a physical phone; the **Install an update** check in
  [11-DEVICE-TESTING.md](11-DEVICE-TESTING.md) covers the phone.

Not protected by any of this: deleting the home screen app, clearing Safari or Chrome website
data, or losing the phone. That is what exported backups are for, and why Home reminds you to
make one (never backed up and data older than a week, or the last backup over 14 days old with
changes since; "Not now" waits 7 days; no reminders while cloud sync is on and working).

## Releasing a new version

From the `forge` folder, on the development branch:

1. **Bump the version** in `package.json` and `app.json` (and the two `"version"` lines at the
   top of `package-lock.json`):
   `npm version minor --no-git-tag-version`, then set the same version in `app.json`.
2. **Write the release notes** at the top of `src/data/releases.ts` (shown in the app) and
   `CHANGELOG.md` (same text, heading `## 1.2.0 (YYYY-MM-DD)`). Plain language: what changed for
   the person using it. Add `data:` if the data format changes ("Adds … Updating keeps
   everything.").
3. **If the release changes the data format**, add a migration with the next number. Additive
   only (see above). Never edit or renumber a migration that has been released, even if that
   release was rolled back.
4. **Test**: `npm run typecheck && npx vitest run && npm run e2e:pwa`. Before deploying, keep
   profiles from the live site: `node e2e/prod.cjs --out /tmp/prod-before --keep /tmp/keep`.
5. **Publish the code to `main`**: merge the development branch into `main` and push. The
   **Pages guard** workflow cancels GitHub's automatic **"pages build and deployment"** run
   for that push (see 09-DEPLOYMENT.md §2). Glance at **Actions**: the guard run should say
   "Branch builds cancelled", and no "pages build and deployment" run should be green.
6. **Deploy**: GitHub → **Actions** → **Deploy site + Forge to GitHub Pages** → **Run workflow**
   → branch `main`, leave **ref** empty → **Run workflow**. About 4 minutes, plus up to 10 for
   the **verify** job, which fails the run if the live `/forge/` doesn't serve the new app.
7. **Verify** on the live site: `node e2e/prod.cjs` (fresh visitor) and
   `node e2e/prod.cjs --after-update /tmp/keep` (update with existing data). Then on your phone:
   open Forge, wait for the update pill, Restart, check the version at the bottom of Profile.
8. **Tag the release** so it can be rolled back to by name:
   `git tag forge-v1.2.0 <commit> && git push origin forge-v1.2.0`.

## Rolling back

Use this when a release breaks something important and a fix will take a while.

1. GitHub → **Actions** → **Deploy site + Forge to GitHub Pages** → **Run workflow**.
2. Branch: `main`. **ref**: the last good release tag (for example `forge-v1.0.0`) or its
   commit SHA.
3. **Run workflow**. The run summary shows which version and commit were deployed.

What happens next:

- The earlier version gets a **new build id**, so phones see it as an update: "Update ready",
  Restart, and they run the earlier version. Nobody is forced to restart mid-workout.
- **Data is kept.** The earlier version finds data saved by the newer one, leaves it exactly as
  it is (no migration, no rewrite; Install & offline shows "Saved by a newer version of
  Forge") and keeps working with it, because the newer version only added things. Anything
  logged while rolled back is kept too.
- "What's new" is not shown for an older version.
- **Rolling back from 1.8 to 1.7 with accounts set up:** 1.7 has no password sign-in and no
  Account screen. Devices stay signed in and keep syncing through Backup & sync, and the
  account's data on the server is untouched. A device that signs in again on 1.7 uses the older
  email-code sign-in, which needs the code in the **Confirm sign up** and **Magic link** email
  templates (docs/10, section 4 of the 1.7 version).

Then **fix forward**: fix the problem, release it as a new PATCH version (for example 1.1.1;
never reuse a version number), deploy normally. Phones update to it and the data carries on.

Alternatively, re-run an earlier successful run: Actions → the run → **Re-run all jobs**. It
rebuilds the commit that run deployed.

If a deploy fails half-way, nothing changes for phones that already have Forge: they only
switch after a complete, verified download.

Releases so far. **ref** accepts the commit as well as the tag:

| Release | Commit | Build on the live site | Tag |
|---|---|---|---|
| 1.8.0 | `a6fa6e3` | `20261223.155627-a6fa6e3`; with accounts on, `20261224.214837-54c062a` (same app code, live since 24 Dec 2026) | `forge-v1.8.0` |
| 1.7.0 | `4aa0efb` | `20261219.165926-4aa0efb` | `forge-v1.7.0` |
| 1.6.0 | `6867f84` | `20261216.200321-6867f84` | `forge-v1.6.0` |
| 1.5.1 | `f7699ed` | `20261215.194239-f7699ed` | `forge-v1.5.1` |
| 1.5.0 | `75b16e7` | `20261215.014631-75b16e7` | `forge-v1.5.0` |
| 1.4.0 | `f5ad8a4` | `20261208.225618-f5ad8a4` | `forge-v1.4.0` |
| 1.3.0 | `64c3751` | `20261208.170305-64c3751` | `forge-v1.3.0` |
| 1.2.0 | `2832c84` | `20261207.220221-2832c84` | `forge-v1.2.0` |
| 1.1.0 | `cda779b` | `20261205.163532-cda779b` | `forge-v1.1.0` |
| 1.0.0 | `ebd5cb6` | `20261205.155323-ebd5cb6` | `forge-v1.0.0` |

The tags could not be pushed from the development session (GitHub refused the tag push).
To create them, run these once on a computer with the repository:

```
git fetch origin main
git tag forge-v1.0.0 ebd5cb6 && git tag forge-v1.1.0 cda779b && git tag forge-v1.2.0 2832c84 && git tag forge-v1.3.0 64c3751
git tag forge-v1.4.0 f5ad8a4 && git tag forge-v1.5.0 75b16e7 && git tag forge-v1.5.1 f7699ed && git tag forge-v1.6.0 6867f84
git tag forge-v1.7.0 4aa0efb && git tag forge-v1.8.0 a6fa6e3
git push origin forge-v1.0.0 forge-v1.1.0 forge-v1.2.0 forge-v1.3.0 forge-v1.4.0 forge-v1.5.0 forge-v1.5.1 forge-v1.6.0 forge-v1.7.0 forge-v1.8.0
```

Or on GitHub: **Releases** → **Draft a new release** → **Choose a tag** → type `forge-v1.2.0` →
**Create new tag** → Target: the commit `2832c84` (Recent commits) → **Publish release**. Repeat for the older releases. Until
then, roll back with the commit (for example `cda779b` for 1.1.0) in **ref**.

## Where things live

| Piece | File |
|---|---|
| Version shown in the app | `src/services/version.ts` |
| Release notes data | `src/data/releases.ts`, `CHANGELOG.md` |
| "What's new" and backup reminder on Home | `src/features/app/HomeNotices.tsx`, `src/features/app/notices.ts`, `src/core/app/` |
| Update pill and Restart | `src/features/pwa/PwaBanners.tsx`, `src/features/pwa/update.ts`, `src/services/pwa.web.ts` |
| Service worker | `scripts/pwa/sw.template.js` (built into `dist/sw.js`) |
| Migrations and their safety net | `src/db/migrations.ts`, `src/db/safeMigrate.ts` |
| Deploy and rollback workflow | `../.github/workflows/deploy-forge-pages.yml` |
| Production check | `e2e/prod.cjs` (`npm run e2e:prod`) |
