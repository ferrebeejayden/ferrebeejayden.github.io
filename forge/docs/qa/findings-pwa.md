# QA findings: PWA, hosting and web persistence (workstream A)

Scope:
- installable web app on free hosting, base path `/forge/`;
- service worker, updates and the install experience;
- crash-safe web storage;
- deployment docs.

Decision and owner steps: [docs/09-DEPLOYMENT.md](../09-DEPLOYMENT.md).

Verification was done in Chromium (Playwright 1.63) with iPhone 13, Pixel 7 and desktop
profiles. That is **Chromium emulation, not Safari**. Anything iOS-specific is marked as
needing a physical device.

| # | Issue found | Severity | Fix | Status |
|---|---|---|---|---|
| 1 | No way to run Forge on a phone without an app store or paid developer account: no hosting and no deploy pipeline | high | GitHub Pages at `/forge/` of the existing site. `.github/workflows/deploy-forge-pages.yml` (manual `workflow_dispatch`) type-checks, tests, builds, and publishes the portfolio root unchanged plus the app | fixed. Not deployed: the owner must switch Pages to "GitHub Actions" and run it (docs/09) |
| 2 | The web export assumed the domain root, so every script, font and image URL (`/_expo/…`, `/assets/…`) would 404 under `/forge/` | high | `app.config.js` sets `experiments.baseUrl` from `FORGE_BASE_URL` for production builds only. Dev server, native builds and tests are unchanged | fixed, verified |
| 3 | Deep links and reloads on any route other than `/` would 404 on GitHub Pages, which has no SPA fallback | high | The site-wide `404.html` redirects only `/forge` and `/forge/*` to the shell. An inline script restores the route, accepting only same-origin paths under `/forge/`. Once installed, the service worker answers in-app navigations itself | fixed, verified. Other portfolio 404s are untouched |
| 4 | Not installable, and nothing worked offline: no manifest, no service worker, no PWA icons | high | Manifest plus a hand-written service worker: precaches all 99 files with SHA-256 checks, falls back to the shell, versions its caches, does no runtime caching, and ignores cross-origin and out-of-scope requests | fixed, verified. CDP reports no manifest errors and `installabilityErrors: []` on all three profiles |
| 5 | The app icon, Android adaptive icon, splash icon and favicon were Expo template placeholders | med | Original Forge mark (`scripts/pwa-icons.cjs`), rendered to every PWA and native size | fixed |
| 6 | No iOS web-app tags: no apple-touch-icon, no launch images, no `viewport-fit=cover` | med | Injected at build time: a 180 px touch icon, 11 launch images, and a `black-translucent` status bar with safe-area padding | fixed. Needs a physical iPhone to confirm the look |
| 7 | Every web save rewrote the whole database file. A 6-year heavy-use database is 32 MB, so each change wrote 32 MB to IndexedDB | med | The database is stored in 64 KiB chunks and only changed chunks are written. Logging a set writes 1 chunk (64 KB) in 6–10 ms | fixed, measured (below) |
| 8 | Save failures were silently swallowed (`onerror → resolve`), so a full disk meant silent data loss | high | Errors are classified (quota, unavailable, …), retried with back-off, and shown as a banner with Retry plus toasts. Each save is one atomic transaction | fixed. The quota path is unit-tested with a real IndexedDB implementation but was not provoked in a browser |
| 9 | **Changes made just before a reload or tab close were lost.** The old code only flushed in `pagehide`, and Chromium discards an IndexedDB transaction started there on reload, navigation and close (0 of 15 attempts survived in a stand-alone test, with or without `commit()`) | high | Saves now also start in `beforeunload`, which survived reload and navigation in that test. On hide, unload and freeze, uncommitted chunks also go to a synchronous localStorage journal (`src/db/journal.ts`). The next start applies it only if the stored snapshot is one this tab could have left (epoch and generation range), and only after a `quick_check` | fixed, verified. In the e2e run, a reload right after a write and a tab closed right after a write both kept the write: via the journal or the `beforeunload` save, depending on timing |
| 10 | Two tabs or windows each saved their own whole copy, so whichever saved last silently overwrote the other's data | high | Single writer: Web Locks plus an epoch fence stored with the data, which also covers browsers without Web Locks. A second tab shows "Forge is open in another tab" and can take over once the first has saved | fixed, verified (desktop) |
| 11 | A migration that threw would leave a half-migrated database in memory, which was then saved | high | `safeMigrate.ts` takes a safety copy before migrating (web `backup:v<N>`, native `forge.pre-v<N>.db`, 3 kept), restores it on failure and shows a clear error screen | fixed. Unit-tested, including a v1 database with data; no new migration exists to exercise it in a browser |
| 12 | Where IndexedDB is unavailable (some private modes), the app silently ran in memory and lost everything on close | med | Explicit memory-only mode with a persistent warning banner | fixed. Not reproduced in a browser |
| 13 | A start-up failure showed raw error text with no way out. The failed start-up promise was cached, so even a retry couldn't work | med | Start-up error screen with Try again and, on web, "Download a copy of my data" (raw SQLite file). `bootstrap()` can be retried | fixed |
| 14 | Browser storage could be evicted (Safari: after 7 days without a visit in a tab), and the app never asked for persistent storage | med | `navigator.storage.persist()` is requested after the first saved workout or food entry (not at launch), at most once a day. Status, usage and a "Keep my data" button are on Install & offline | fixed. Headless Chromium reports "not persisted" for a site that isn't installed, as expected |
| 15 | No update path: users would either stay on a stale cached app or get a surprise reload mid-workout | med | Updates install in the background. An "Update ready · Restart" pill appears, with no automatic reload. Restart warns that the running workout is saved and reopens. There is a manual "Check for update", and the previous cache is kept so older tabs can still lazy-load | fixed, verified |
| 16 | "Export database" threw on web ("Use JSON backup on web") | low | It returns the SQLite file on web too | fixed |
| 17 | "Delete all data" left recoverable copies behind: old rows in free pages of the stored file, and the safety copies | med | `wipeLocalCopies()` runs VACUUM and deletes the safety copies and the journal | fixed |
| 18 | On a large database each save blocks the main thread for export plus diff: 55 ms on desktop, about 190 ms at 4× CPU throttling (a phone-like estimate) for a 32 MB, 6-year heavy-use database | low | Kept off the typing path: saves are debounced (150 ms, max 1 s) and write only 2–3 chunks. A typical database (2–8 MB) costs a fraction of this | partial. A worker-based or page-level save would remove it; not needed at the expected sizes |
| 19 | `tests/foods.test.ts` "searches all foods in well under 50 ms" failed once under heavy load on the shared machine (119 ms) | low | None. It is in the nutrition area and passes when run alone | fixed at integration: best of 3 runs per query (see health #30) |
| 20 | The prompt behind the one-tap "Install app" button (Android/desktop `beforeinstallprompt`) could not be accepted in automation | low | The event fired with the Pixel 7 profile and the button was shown. Manual steps are shown when the event is absent | partial. Accepting the prompt needs a phone |

## Measurements

**Large database (Node, `FORGE_PERF=1 npx vitest run tests/webPersistence.perf.test.ts`).**
Contents: 1,500 workouts, 9,025 exercise logs, 36,192 sets, 30,000 food entries and 6 years of
daily metrics.

| Metric | Result |
|---|---|
| File size | 31.9 MB |
| `export()` median | 36 ms (27–49 ms) |
| Small write + export | 21 ms |
| Open from bytes | 9 ms |
| `quick_check` | 50 ms |

Conclusion: re-serialising the file per save is affordable, but rewriting 30 MB to
IndexedDB per change is not. Hence incremental 64 KiB chunks in one atomic transaction.

**Browser, large database** (Chromium desktop, `e2e/pwa.spec.cjs`; the same data plus the
exercise library = 33.5 MB):

| | 1× CPU | 4× CPU throttling |
|---|---|---|
| export (main thread) | 39 ms | 148 ms |
| diff (main thread) | 16 ms | 43 ms |
| save committed after | 68 ms | 205 ms |
| written per save | 3 chunks, 152 KB | 3 chunks, 156 KB |

- First open, converting the old single-key format to chunks, until Home is visible: 1.44 s.
- Reopen from chunks until Home is visible: 1.07 s.

**Typical database** (2.1 MB, just after onboarding): logging a set saved in 6–10 ms,
writing 1 chunk (64 KB).

**App shell:**
- 99 files, 6.66 MB precached.
- An update that changed one module downloaded 4 files (about 3 MB); the other 95 were
  reused from the previous cache.

## Verification

Command:

```bash
node e2e/pwa.spec.cjs
```

It uses a Pages-like server on port 8201: no SPA fallback, site-wide `404.html`,
`Cache-Control: max-age=600`, ETags. It runs two builds with different build ids.

**Result: 63 passed, 0 failed. No page errors or console errors on any profile.**

Each profile (iPhone 13, Pixel 7, desktop; all Chromium) checks:
- Portfolio root served byte-identical.
- Old-format data converted, with `backup:legacy` kept.
- Service worker active.
- Manifest and installability clean (CDP `Page.getAppManifest` and
  `Page.getInstallabilityErrors`).
- Service worker scope limited to `/forge/`.
- The Install & offline screen shows the right guide: Safari Share → Add to Home Screen for
  the iPhone profile, "Install app" for the Pixel profile, browser steps on desktop.
- Full offline reload with the server stopped.
- Offline: start a workout, add Barbell Bench Press and log 135 lb × 8.
- Offline: log "Bananas, raw" from the bundled food database.
- Both survive a reload, a reload *immediately* after a write, a tab closed right after a
  write without `beforeunload`, a renderer crash, and a full browser restart while offline.
- Update flow:
  - downloads in the background, shows the prompt, and doesn't reload on its own;
  - reopening keeps the old version, with the pill showing;
  - Restart shows the running-workout warning and switches to the new build;
  - the workout and food are kept, and both caches are present.

Once:
- Deep links `/forge/nutrition/search?date=…` and `/forge/exercises/<id>` (no service worker)
  go through `404.html` and land on the right screen with the query kept.
- `/forge` redirects to `/forge/`.
- `/no-such-page`, `/forgery/x` and `/projects/forge/x` stay plain 404s.
- Desktop: a second tab waits, takes over safely, and its write is kept.
- Large-database timings, as above.

Screenshots (not committed):
`/tmp/claude-0/-home-user-ferrebeejayden-github-io/ad45b452-15d8-5081-b4ae-4ce278af5951/scratchpad/pwa/e2e/shots/`.

**Unit tests added:**
- `webStore`
- `persister`
- `journal`
- `writerLock`
- `safeMigrate`: migrates a v1 database with data with nothing lost, and a failure restores
  the copy
- `pwaBuild`: base path, manifest, the 404 redirect and route-restore scripts executed in a VM
  (including open-redirect attempts), precache list
- `pwaEnv`: browser detection and install steps

## Remaining limitations

- **Not tested on a physical iPhone or Android phone.** Unverified there:
  - Safari's Add to Home Screen flow and the iOS 26 menu wording;
  - launch images and the status-bar look;
  - storage persistence and eviction;
  - the update prompt in a suspended Home Screen app;
  - camera scanning in an installed web app;
  - accepting Chrome's install prompt.
- iOS gives web apps no background execution, and Forge has no web push. The rest timer stays
  correct (it uses timestamps) but can't alert while the app is closed. HealthKit, Health
  Connect, Live Activities and widgets remain native-only.
- A kill in the ~150 ms between a change and its save, with no hide, unload or freeze event
  (e.g. the OS killing the process outright), can still lose that last change.
- The journal is skipped when more than 1.5 MB changed at once (for example, a large import
  just before closing). Those changes still get the normal IndexedDB save.
- Only one tab or window can use Forge at a time, by design.
- The deployment itself was not run: no push, no change to GitHub settings. The action
  versions in the workflow couldn't be checked from this sandbox (GitHub API blocked):
  checkout v5, setup-node v5, configure-pages v5, upload-pages-artifact v4, deploy-pages v4.
- No v2 migration was needed: persistence state lives in IndexedDB and localStorage, not in
  the schema.
