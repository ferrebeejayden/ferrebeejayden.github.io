# 9. Deployment: Forge as an installable web app

Forge is live as a Progressive Web App (PWA) at **https://ferrebeejayden.github.io/forge/**
(first published 5 December 2026). It costs $0 a month, and needs no Apple Developer account,
no app store and no new accounts. People open the link, add it to their Home Screen, and from
then on it opens like an app and works offline. Native iOS/Android builds (docs/07) remain
possible later. Nothing in this setup blocks them.

| | |
|---|---|
| App | https://ferrebeejayden.github.io/forge/ |
| Live version | **1.2.0**, build `20261207.220221-2832c84` (deployed 7 December 2026; checked on the live site, [qa/prod-results.md](qa/prod-results.md)). Previous: 1.1.0, build `20261205.163532-cda779b` |
| Portfolio | https://ferrebeejayden.github.io/ (unchanged, byte-identical to `index.html` in the repo) |
| Hosting | GitHub Pages, deployed by the workflow "Deploy site + Forge to GitHub Pages" (manual) |
| Backend | None (local-only mode). Friends and sync need the optional free backend: [10-FRIENDS-AND-BACKEND.md](10-FRIENDS-AND-BACKEND.md) |
| Running cost | **$0** (see [Costs](#8-costs)) |
| Releases and rollback | [12-RELEASES-AND-ROLLBACK.md](12-RELEASES-AND-ROLLBACK.md) |
| Testing on your phone | [11-DEVICE-TESTING.md](11-DEVICE-TESTING.md), or Profile › Check this device |

Contents: [hosting decision](#1-hosting-decision) · [one-time setup](#2-one-time-setup-owner) ·
[releasing updates](#3-releasing-an-update) · [installing](#4-installing-forge) ·
[sharing with friends](#sharing-forge-with-friends) · [how it works](#5-how-it-works) ·
[limitations](#6-honest-limitations) · [checking a build locally](#7-checking-a-build-locally) ·
[costs](#8-costs)

## 1. Hosting decision

Requirements: free forever for a handful of users; HTTPS (required for service workers and
installation); a URL that won't change, because the URL *is* the app's identity (changing it
means reinstalling and losing local data); deep links that work; no new sign-ups.

Comparison (free plans as of late 2026; providers change terms, so check before relying on a limit):

| | GitHub Pages | Cloudflare Pages | Netlify (Free) | Vercel (Hobby) | Firebase Hosting (Spark) |
|---|---|---|---|---|---|
| Cost | $0 (public repo) | $0 | $0 (credit-based; site paused when the monthly allowance runs out) | $0, **non-commercial only** | $0 |
| New account needed | **No** (repo already on GitHub) | Cloudflare account | Netlify account | Vercel account | Google/Firebase project |
| HTTPS | Automatic on `*.github.io` | Automatic | Automatic | Automatic | Automatic |
| SPA routing (deep links) | No fallback. A `404.html` redirect is needed (done here) | `_redirects` / built-in SPA mode | `_redirects` | `vercel.json` rewrites | `firebase.json` rewrites |
| Custom headers | **None** (fixed `Cache-Control: max-age=600`) | `_headers` | `_headers` | `vercel.json` | `firebase.json` |
| Service worker | Works (same origin, scope `/forge/`) | Works | Works | Works | Works |
| Relevant limits | 1 GB site, ~100 GB/month bandwidth (soft), 10 deploys/hour | Unlimited bandwidth, 500 builds/month, 20,000 files | Small monthly credit allowance (bandwidth, builds) | 100 GB/month bandwidth | 10 GB stored, 360 MB/day transfer |
| URL permanence | As permanent as the GitHub username and repo | `forge-xyz.pages.dev` (name must be free) | `forge-xyz.netlify.app` | `forge-xyz.vercel.app` | `forge-xyz.web.app` |
| Portfolio effect | **Lives on the portfolio's own domain** next to the other projects | Separate domain | Separate domain | Separate domain | Separate domain |

**Decision: GitHub Pages, at `/forge/` of the existing portfolio site.**

- It is the only option that needs no new account or sign-up. The repository and Pages site
  already exist, and deploys run in the same repo's GitHub Actions.
- The URL is stable and belongs to the owner's identity, and the app shows up on the portfolio.
- Its two weaknesses don't matter for Forge:
  - *No SPA fallback.* The root `404.html` sends `/forge/*` deep links to the app shell, and
    once installed, the service worker serves every in-app navigation itself.
  - *No custom headers.* File names are content-hashed. The service worker precaches every
    file and checks its SHA-256, and update checks bypass the HTTP cache. So the fixed
    10-minute cache can never mix old and new files.
- The limits are far above what a few friends use. The app is about 7 MB once, then only
  changed files per update.

Cloudflare Pages is the best fallback (unlimited bandwidth, header control) if the owner ever
wants a separate domain. The build output (`forge/dist` built with `--base /`) works there
unchanged.

## 2. One-time setup (owner)

**Done on 5 December 2026.** The owner switched the Pages source to GitHub Actions (step 2),
the code was merged to `main` and the workflow was run (step 3). The steps stay here for
reference, for example if the setting is ever changed back.

**"pages build and deployment" (GitHub's automatic branch build).** After both pushes to
`main` on 5 December, GitHub started its automatic branch build, a run called **"pages build
and deployment"** in **Actions**. Both runs were cancelled by hand before they uploaded
anything, so they published nothing. Had one finished, it would have published the raw
repository and `/forge/` would have shown source files instead of the app.

Since 1.2.0 three safeguards make this automatic, with no secrets and nothing to pay for:

| Safeguard | File | What it does |
|---|---|---|
| Jekyll exclude list | `_config.yml` (repository root) | If a branch build ever runs, it leaves out `forge/`, `README.md`, `.github/` and `node_modules`. The worst a branch build can publish is the portfolio's own `index.html`; `/forge/` source can never be served. The deploy workflow doesn't publish this file. Don't add a `.nojekyll` file: it would switch the exclude list off. |
| Pages guard | `.github/workflows/pages-guard.yml` | On every push to `main` it watches for 4 minutes and cancels any "pages build and deployment" run for that commit. Each commit has its own guard run, so a second push soon after the first is guarded at once (before 1.4.0 it queued behind the first; see `qa/phase10.md` section 11). If a branch build does publish (`page_build` event), it checks `/forge/sw.js` and `/forge/manifest.webmanifest` and, if either is missing, runs **Deploy site + Forge to GitHub Pages** on `main` to put the app back. Can also be run by hand (**Actions → Pages guard → Run workflow**) to check the live app. |
| Live check after deploy | `verify` job in `deploy-forge-pages.yml` | After each deploy it waits until the live `/forge/` serves the built service worker and manifest (up to 10 minutes) and fails the run, with an error in the summary, if it doesn't. |

What's left for the owner: keep **Settings → Pages → Build and deployment → Source** on
**GitHub Actions**. If it is ever switched to "Deploy from a branch", the exclude list still
keeps source off the site, but `/forge/` stops working until it is switched back and the
workflow is run (step 3).

1. Merge this work into `main`.
2. Repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
   - This switches the *whole* site (portfolio included) from "deploy from branch" to the
     workflow. The workflow republishes the portfolio's root files unchanged (`index.html`,
     `README.md` and any other top-level files you add later). It adds `forge/` and `404.html`.
   - From then on a push to `main` no longer publishes by itself. Run the workflow (step 3)
     whenever the portfolio or Forge changes. To publish on every push instead, add
     `push: { branches: [main] }` under `on:` in `.github/workflows/deploy-forge-pages.yml`.
   - The Jekyll build used by branch deploys no longer runs. That's fine: the portfolio is
     plain HTML.
3. **Actions → "Deploy site + Forge to GitHub Pages" → Run workflow** (branch `main`). It
   type-checks, runs the unit tests, builds the PWA with base `/forge`, assembles the artifact
   and deploys it. This takes about 3–5 minutes.
4. Open https://ferrebeejayden.github.io/ (portfolio, unchanged) and
   https://ferrebeejayden.github.io/forge/ (Forge).
5. Optional, for account/sync only: add **repository variables** (not secrets) under
   **Settings → Secrets and variables → Actions → Variables**:
   - `EXPO_PUBLIC_SUPABASE_URL`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY`

   Both are public client values; row-level security protects the data. Without them, sync
   shows "not configured" and everything else works.

To undo: set Pages Source back to "Deploy from a branch". The portfolio is then served from
the branch again, and `/forge/` shows the source folder, as it did before.

What the artifact contains:
- The repository's top-level files (no dotfiles, no `forge/` source).
- `forge/` = the exported app (HTML, hashed JS chunks, fonts, icons, manifest, `sw.js`, `version.json`).
- `404.html`.

It contains no source code, docs, tests or keys.

## 3. Releasing an update

1. Merge the changes to `main`, then **Run workflow** (as above).
2. Pages serves the new files within about a minute. Its CDN may keep old copies for up to
   10 minutes.
3. Each open copy of Forge checks for a new version:
   - when it starts;
   - when it comes back to the foreground (at most every 30 minutes);
   - or when the user taps **Profile → Install & offline → Check for update**.
4. The new version downloads in the background:
   - Files that didn't change are copied from the old version, not downloaded again.
   - Every downloaded file is checked against its SHA-256. If the CDN is still handing out an
     old file, the download is retried; if it still doesn't match, the update is abandoned and
     retried at the next check. It is never installed half-done.
5. When it's ready, a small **"Update ready · Restart"** pill appears above the tab bar.
   - **Forge never reloads by itself.**
   - If a workout is in progress, Restart first explains that the workout is saved and will
     reopen where it was.
   - If the user ignores the pill, the update applies the next time every Forge window is
     closed and reopened. On iPhone that means swiping the app away.
6. Updates never touch the data (IndexedDB). Schema changes run as migrations with a safety
   copy: before migrating, the database is copied (`backup:v<N>`). If a migration fails, the
   copy is restored and the user sees "nothing was lost".

**Rollback:** Run workflow with **ref** set to an earlier release tag (for example
`forge-v1.0.0`) or commit. Each build gets a new, later build id, so phones treat it as an
update like any other, and the older version opens the newer data without changing it. Step by
step: [12-RELEASES-AND-ROLLBACK.md](12-RELEASES-AND-ROLLBACK.md).

**Version shown to users:** the bottom of Profile shows "Forge 1.2.0 · build
20261207.220221-2832c84" (release version, then UTC build time and commit). The same is under
Profile → Install & offline and in Release notes, and `https://…/forge/version.json` shows it
for the deployed copy. After an update, Home shows "What's new" once.

## 4. Installing Forge

Instructions for friends. The in-app screen **Profile → Install & offline** shows the right
steps for the browser it is opened in.

**iPhone / iPad (Safari)**
1. Open https://ferrebeejayden.github.io/forge/ in **Safari**.
2. Tap the **Share** button (square with an up arrow). On iOS 26 it is in the **···** menu
   next to the address bar; on older versions it is in the bottom toolbar.
3. Scroll and tap **Add to Home Screen**. If it's missing, use "Edit Actions…" to add it.
4. Keep **Open as Web App** on if shown, then tap **Add**.
5. From now on, open Forge from the Home Screen icon.
   - Data in Safari tabs and in the Home Screen app are stored separately.
   - Set up Forge in the installed app, not in a tab.

Chrome, Edge and Firefox on iOS 16.4+ also offer Add to Home Screen in their share menus.
Links opened inside Instagram/Facebook/etc. must first be opened in Safari ("Open in Safari").

**Android (Chrome)**
1. Open the link in Chrome.
2. Tap **Install app** on Forge's Install & offline screen (or Chrome's install banner), or
   use **⋮ → Add to Home screen → Install**.
3. Forge appears in the launcher and app drawer like any app.

Samsung Internet: menu **☰ → Add page to → Home screen**.

**Desktop**
- Chrome / Edge: the install icon at the right of the address bar, or the menu → *Cast, save
  and share* / *Apps* → *Install Forge*.
- Safari on macOS 14+: **File → Add to Dock…**.
- Firefox runs Forge in a tab, offline too, but can't install it.

### Sharing Forge with friends

1. Send them the link: **https://ferrebeejayden.github.io/forge/**. For example: "I'm testing a
   workout tracker I built. Open this in Safari (iPhone) or Chrome (Android), then add it to
   your Home Screen: Share → Add to Home Screen. No account needed, and everything you log
   stays on your phone."
2. They install it as above. Nothing to sign up for, nothing to pay.
3. Each person's data lives only on their own phone. You can't see it and they can't see yours.
   Ask them to export a backup now and then (Forge reminds them).
4. For problems, they can use **Profile → Report a problem → Share report** and send it to you
   by message. No GitHub account needed.
5. **Friends features** (invites, feed, shared workouts, challenges) and sync need the optional
   free backend. Until it is set up, the Friends screen says "Friends needs the optional Forge
   server"; everything else works. Setup: [10-FRIENDS-AND-BACKEND.md](10-FRIENDS-AND-BACKEND.md).

Anyone with the link can open Forge; there is no access control on the app itself (there is
nothing in it but each person's own local data). The backend guide explains how to close
sign-ups so only invited friends can create accounts.

## 5. How it works

| Piece | Where | Notes |
|---|---|---|
| Base path | `app.config.js` (`FORGE_BASE_URL` → `experiments.baseUrl`) | Production export only. `expo start --web`, native builds and tests are unaffected (no base). |
| Build | `scripts/build-pwa.mjs` | `expo export` → icons, `manifest.webmanifest`, `<head>` tags (manifest, icons, iOS meta, `viewport-fit=cover`, 11 iOS launch images), `version.json`, `sw.js` with a SHA-256 precache list. |
| Pages artifact | `scripts/assemble-pages.mjs` | Portfolio root files plus the app under `forge/` plus `404.html`. |
| Deep links | `scripts/pwa/lib.mjs` | `404.html` redirects only `/forge` and `/forge/*` to `/forge/?__route=…`. An inline script in the shell restores the path before the app reads it, and only to same-origin paths under `/forge/`. Other 404s on the portfolio are untouched. |
| Service worker | `scripts/pwa/sw.template.js` | Hand-written, no dependency, about 130 lines. Precaches everything (about 114 files, 7.7 MB) and serves navigations from the cached shell. Keeps the previous version's cache so tabs still on it can lazy-load. Ignores cross-origin requests (Supabase, USDA, Open Food Facts) and everything outside `/forge/`. Never caches API responses and never touches IndexedDB. |
| Updates and installs | `src/services/pwa.web.ts`, `src/features/pwa/*` | Registration, the "Update ready" prompt, install prompt capture, and a persistent-storage request after the first saved workout or food entry. |
| Web database | `src/db/open.web.ts`, `webStore.ts`, `persister.ts`, `writerLock.ts`, `safeMigrate.ts` | See below. |
| Icons | `scripts/pwa-icons.cjs` → `assets/pwa/` | Original vector mark rendered to PNG with Playwright: any, maskable, apple-touch, favicons, launch images. Run `npm run pwa:icons` after changing the mark. |

**Web database durability.** SQLite (sql.js) runs in memory and is saved to IndexedDB:
- **When it saves:**
  - about 150 ms after a write, and never more than 1 s later during continuous writes;
  - immediately when the page is hidden, reloaded or closed (`beforeunload`, `pagehide`) or frozen.
- **Unload journal:** browsers drop an IndexedDB save started while a page goes away (measured
  in Chromium). So when the page is hidden or unloads, the chunks that aren't committed yet
  are also written synchronously to localStorage (`src/db/journal.ts`). The next start
  applies them only if they match the stored snapshot exactly, and only after an integrity
  check.
- **How it saves:** each save writes only the 64 KiB chunks that changed, plus a header, in
  one IndexedDB transaction. A save either lands completely or not at all.
- **When a save fails:** errors (for example, storage full) show a banner with Retry and are
  retried with back-off.
- **One writer at a time:**
  - Only one tab or window writes (Web Locks, with a fencing counter stored in the database).
  - A second tab shows "Forge is open in another tab" and can take over safely.
- **Old format:** a database in the old single-key format is converted on first open. A
  copy of the old one is kept (`backup:legacy`).

Measurements are in [qa/findings-pwa.md](qa/findings-pwa.md).

## 6. Honest limitations

Verified: Chromium (Playwright) with iPhone 13, Pixel 7 and desktop profiles. Covered:
- installability and the manifest;
- the service worker;
- full offline use, including starting a workout, logging a set and logging a food;
- reloads, a renderer crash, and a full browser restart;
- updates;
- deep links;
- two tabs.

**Not verified on a physical iPhone or Android phone.** Everything marked *(unverified)* below
comes from platform documentation, not from a test.

**iPhone / iPad (Safari, WebKit)**
- **Installing is manual** (Share → Add to Home Screen). iOS has no install prompt, so the app
  can only show instructions.
- **Data is tied to how Forge is opened.**
  - The Home Screen app and Safari tabs have separate storage.
  - Deleting the Home Screen icon deletes the app's data.
  - In a plain Safari tab, Safari may delete a site's data after 7 days without a visit.
    Installed web apps are exempt *(unverified on device)*.
  - Encourage installing, and use **Profile → Export & import** for backups.
- **Nothing runs in the background.** When Forge is hidden, JavaScript stops.
  - The rest timer keeps the correct time (it is timestamp-based), but it can't alert while
    the app is closed or the screen is locked. Web push is not implemented.
  - Saving happens when the app is hidden, and the unload journal is written at the same
    moment. Only a kill with no hide event at all, within about 150 ms of a change, can lose
    that last change *(behaviour on a real iPhone unverified)*.
- **Native features stay native.** Apple Health (HealthKit), Live Activities and widgets need a
  native build. On the web, health data is entered manually or imported.
- **Camera barcode scanning** in an installed web app depends on WebKit camera permissions
  *(unverified on device)*.
- **Look and feel** *(unverified on device)*:
  - Status bar: `black-translucent`, with content padded by safe-area insets.
  - 11 launch-image sizes cover iPhone SE through iPhone 17 Pro Max and iPhone Air. iPads, and
    sizes added later, fall back to a plain dark screen.
- **Updates** are noticed when the app is opened or brought to the foreground. A suspended
  Home Screen app may keep running the old version until it is swiped away.

**Android (Chrome)**
- Chrome installs a WebAPK: launcher icon, app drawer entry, its own task. Storage of installed
  apps is normally granted "persistent" (the app requests it after the first saved workout or
  food) *(unverified on device)*.
- Without persistent storage, the browser may evict data under severe storage pressure. The
  Install & offline screen shows the current status.
- No background work: the same rest-timer and notification limits as iOS. No Health Connect
  on the web.
- With the Pixel 7 profile, Chromium fired the install prompt (`beforeinstallprompt`) and
  the screen showed **Install app**. Accepting the prompt itself was not exercised. Chrome
  only offers the prompt when its engagement heuristics allow it; the ⋮ menu's **Install**
  works regardless *(unverified on device)*.

**All platforms**
- Browser storage is not a backup. Clearing site data, "Clear history" or uninstalling deletes
  the local database. Export a backup regularly, or turn on sync.
- Only one tab or window can use Forge at a time. The other one waits.
- A database of about 30 MB (6 years of heavy use) takes about 1–2 s to open on a desktop. A
  phone takes longer *(see the measurements)*.

## 7. Checking a build locally

```bash
cd forge
node scripts/build-pwa.mjs --out dist                 # production build with base /forge
node scripts/assemble-pages.mjs --repo .. --app dist --out _site
node e2e/pagesServer.cjs _site 8201                   # behaves like GitHub Pages (no SPA fallback)
# open http://127.0.0.1:8201/forge/
node e2e/pwa.spec.cjs                                 # full browser check (builds two versions if needed)
```

`dist/` and `_site/` are build output (git-ignored).

To check the **live** site instead: `node e2e/prod.cjs` (or `npm run e2e:prod`). It tests what
GitHub Pages actually serves: every file's hash, the manifest, CSP, deep links, no source or
development URLs, and on two emulated phones onboarding, a workout with the rest timer, food
search, a barcode lookup, offline use, a browser restart, backup and restore. Add
`--keep DIR` before a deploy and run `--after-update DIR` after it to check that an update
keeps existing data. A local rehearsal works the same way against
`e2e/pagesServer.cjs` (`--url http://localhost:PORT/forge/`). Results:
[qa/prod-results.md](qa/prod-results.md).

## 8. Costs

| Item | Cost | Why it is free |
|---|---|---|
| GitHub Pages hosting | $0 | Free for public repositories. Soft limits: 1 GB site, about 100 GB/month bandwidth. Forge is about 8 MB, downloaded once per phone plus changed files per update. |
| GitHub Actions (build and deploy) | $0 | Standard GitHub-hosted runners are free for public repositories. One deploy takes about 4 minutes. |
| Domain and HTTPS | $0 | `ferrebeejayden.github.io` with GitHub's certificate. |
| Food database | $0 | Bundled in the app (USDA-derived, public domain / CC BY). |
| Barcode lookups | $0 | Open Food Facts public API, no key. Only the barcode number is sent. |
| Backend (Friends, sync) | $0, not set up | Optional Supabase Free plan; no card needed. See [10-FRIENDS-AND-BACKEND.md](10-FRIENDS-AND-BACKEND.md#10-costs). |
| AI assistant | $0, off | Optional and disabled. It would need a paid API key; nothing is configured. |

No payment details are stored anywhere and no paid service is active. The only way costs could
appear is if someone deliberately upgrades a plan or adds a paid API key.
