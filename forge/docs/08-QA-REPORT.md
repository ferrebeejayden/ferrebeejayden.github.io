# 8. Phase 7 QA report: optimisation, independent QA and $0 deployment

This report covers Phase 7: making Forge a polished, reliable app that the owner and a few
friends can install and use for **$0 a month**. It summarises what was checked, what was found
and fixed, how it was measured, and what the owner has to do to put it online. The detail is in
the per-area findings files under [`docs/qa/`](qa/).

**How to read the test results.** Every browser result in this report comes from **Chromium
with phone emulation** (Playwright profiles for iPhone SE/13/Pro Max, Pixel 7 and a 360 px
Android). That means phone-sized viewports, touch, user agents and safe-area insets in a
Chromium engine. It is **not** Safari, and **nothing was run on a physical iPhone or Android
phone**. Section 13 lists what still needs a real device, with exact steps.

Nothing was deployed, purchased or switched on. GitHub Pages is not enabled yet (section 9).

Contents:
1. [Summary](#1-summary)
2. [Issues found and fixed](#2-issues-found-and-fixed)
3. [Unit and database tests](#3-unit-and-database-tests)
4. [End-to-end tests](#4-end-to-end-tests)
5. [Mobile UI review and screenshots](#5-mobile-ui-review-and-screenshots)
6. [Performance](#6-performance)
7. [Security audit](#7-security-audit)
8. [Remaining known limitations](#8-remaining-known-limitations)
9. [Free hosting: exact requirements](#9-free-hosting-exact-requirements)
10. [Installing Forge on an iPhone](#10-installing-forge-on-an-iphone)
11. [Inviting friends](#11-inviting-friends)
12. [Monthly operating cost](#12-monthly-operating-cost)
13. [Accounts and credentials](#13-accounts-and-credentials)
14. [Physical-device checklist](#14-physical-device-checklist)
15. [Recommended next phase](#15-recommended-next-phase)

<!-- SECTION:SUMMARY -->

## 2. Issues found and fixed

Each area was audited independently against the owner's Phase 7 brief rather than the existing
checklist. Every issue is listed, with its severity, fix and status, in its area's findings
file:

<!-- SECTION:ISSUE-TABLE -->

Issues fixed while integrating the areas (not in any single findings file):

| Issue | Fix |
|---|---|
| Migrations from three areas collided on version numbers, and the runner applied them in array order. | Migrations are versioned 1, 3, 5, 6, 7. The runner sorts by version, and a test enforces sorted, unique versions. |
| Per-side (left/right) sets counted volume one way in the workout and another way in analytics. | One rule in both JS and SQL: the sum over sides of one-sided load × reps per side. A "both sides" set counts ×2. A test checks that the saved session, the session detail and analytics agree. |
| PRs for pin-stack machines were compared across different machines. | Stack PRs are bucketed per machine, or per gym when no machine is set. Replaced PR rows get sync tombstones. |
| Shared exercises from a friend did not match renamed built-ins. | Imports match by id, then canonical name or alias. |
| `accessibilityState` left in 10 components: react-native-web doesn't expose it. | Converted to `aria-*`, using `aria-pressed` for toggle buttons on web. |
| Tapping a rest-timer notification did nothing. | The service worker focuses or opens Forge at the workout. |
| No Content-Security-Policy (GitHub Pages can't send headers). | The build emits a CSP meta tag: hash-pinned boot script, `wasm-unsafe-eval` for sql.js, and network limited to the app, USDA, Open Food Facts and the configured Supabase project. |
| Home and the coach card showed a different weight trend from Health and the Weight screen (60/180-day vs full history). | All use full history. |
| Chart labels in a serif font on web; sleep-stage values wrapping; duration tiles cut to "01:0…". | System font for SVG text; value column sizes to its content; long tile values step down in size on web. |
| The workout summary showed 0 volume for bodyweight exercises when no bodyweight was on the session. | The summary returns the same number History and analytics compute. |
| Percentage progression for weighted dips and similar exercises got no suggestion. | The builder passes the latest bodyweight, and the machine base weight or bar, the same as analytics. |
| The `food-search` function accepted calls from any website. | It uses the same `ALLOWED_ORIGINS` allowlist as the other functions. |
| A timing test failed only when the shared machine was overloaded. | It takes the best of 3 runs per query. |

## 3. Unit and database tests

<!-- SECTION:UNIT -->

## 4. End-to-end tests

<!-- SECTION:E2E -->

## 5. Mobile UI review and screenshots

<!-- SECTION:UI -->

## 6. Performance

<!-- SECTION:PERF -->

## 7. Security audit

The full audit, with 20 items, is Part 3 of
[`qa/findings-social-security.md`](qa/findings-social-security.md). Row-level security was tested
on real PostgreSQL 16 (`npm run test:db`). Summary:

**Keys and secrets**
- No private key, service-role key or AI key is in the repository or in the built JavaScript
  (checked by searching `dist/`).
- The AI keys, the USDA key for online search and the service role exist only as Supabase
  function secrets.
- The only values in the browser are the Supabase URL and anon/publishable key. These are
  public by design; row-level security protects the data.
- The paid AI assistant is off by default. Each person must turn it on, it has per-category
  data permissions, and the server enforces daily per-user and project-wide caps.

**Other users' data**
- Every Supabase table has row-level security.
- 219 database tests run as different users. They check that nobody can read or change
  another person's synced data, private profile fields, posts, shares or challenge entries
  without a friendship or invite, and that blocking and account deletion take effect.

**Health data**
- Nutrition, weight, measurements, sleep, health data and progress photos are private by
  default and never part of Friends: the server has no column to hold them.
- Progress photos are never uploaded or included in backups.
- Local-only use needs no account.

**Restore and sync hardening**
- A crafted backup can't turn on the assistant or sync, can't plant remote-URL photos, and
  can't delete built-ins.
- Bad rows are skipped one by one, and oversized files are refused.
- Sync trusts the server's row id and capped timestamps, survives clock changes, and reports
  rows too large to sync.

**Web**
- The CSP limits scripts to the app's own files plus one hash-pinned inline script.
- Network requests are limited to the app, USDA, Open Food Facts and the configured Supabase
  project.
- Edge functions refuse browsers from other sites (`ALLOWED_ORIGINS`) and cap request bodies.

**Accepted risks** (cannot be fixed on free static hosting, or by design):
- The web sign-in token is in `localStorage`. This needs a server to avoid; the CSP and the
  absence of HTML sinks mitigate it.
- GitHub Pages can't send anti-framing headers. Destructive actions always ask for
  confirmation.
- Anyone can create an account. They see nothing without an invite, and each account has a
  storage cap; the owner can close sign-ups.
- Sync is last-writer-wins per row.

## 8. Remaining known limitations

<!-- SECTION:LIMITATIONS -->

## 9. Free hosting: exact requirements

Forge is a static web app (HTML, JavaScript, WebAssembly, fonts, icons: about 9 MB) with all
data on the device. The full decision and comparison is in
[09-DEPLOYMENT.md](09-DEPLOYMENT.md).

**Required (everything already exists):**

| Requirement | Provided by |
|---|---|
| Static HTTPS hosting, a stable URL, service workers allowed | GitHub Pages on the existing site: `https://ferrebeejayden.github.io/forge/` |
| A build machine | GitHub Actions, free for public repositories. The workflow `.github/workflows/deploy-forge-pages.yml` (manual run only) type-checks, runs the unit tests, builds and publishes. |
| Storage for each user's data | Each phone's browser (IndexedDB). No database server. |

**One-time owner steps** (none has been done, by rule):
1. Merge branch `claude/fitness-health-app-dev-6ei7av` into `main`.
2. GitHub → repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
   - This publishes the whole site through the workflow.
   - The portfolio's root files are republished unchanged.
   - After this, pushes to `main` don't publish by themselves; run the workflow (step 3).
3. **Actions → "Deploy site + Forge to GitHub Pages" → Run workflow** on `main`. It takes
   about 3–5 minutes.
4. Open `https://ferrebeejayden.github.io/forge/`.

**Optional** (only for Backup & sync, Friends, online USDA search on the web, and the
assistant): a free Supabase project. Setup is in
[10-FRIENDS-AND-BACKEND.md](10-FRIENDS-AND-BACKEND.md), and the credentials are in section 13.

**Supported browsers**
- iPhone/iPad: Safari, or another iOS browser on iOS 16.4+ for Add to Home Screen.
- Android: Chrome or Samsung Internet.
- Desktop: Chrome, Edge, Safari or Firefox (Firefox can't install).
- IndexedDB, service workers and WebAssembly are required. All current browsers have them.

## 10. Installing Forge on an iPhone

Do this once the site is live (section 9). The in-app screen **Profile → Install & offline**
shows the same steps.

1. On the iPhone, open **Safari** and go to `https://ferrebeejayden.github.io/forge/`.
   - If the link opened in another app's built-in browser (for example Instagram or
     Facebook), use that app's menu to choose **Open in Safari** first.
2. Wait for Forge's first screen to appear. The first load downloads the app for offline use.
3. Tap the **Share** button (a square with an arrow pointing up).
   - On iOS 26 it's in the **···** menu next to the address bar.
   - On earlier versions it's in the toolbar at the bottom.
4. Scroll down and tap **Add to Home Screen**. If it isn't listed, tap **Edit Actions…** and
   add it.
5. Leave **Open as Web App** switched on if it appears, then tap **Add**.
6. Close Safari and open **Forge from the new Home Screen icon**. Do the onboarding there,
   not in the Safari tab: the Home Screen app and Safari keep separate data.
7. Optional but recommended: Profile → **Export & import → Full backup (JSON)** now and then,
   and save the file to Files or iCloud Drive.
   - Deleting the Home Screen icon deletes Forge's data on that phone.
   - Backup & sync (optional, needs the Supabase project) keeps a cloud copy.

**Updates:** when a new version is published, Forge shows **Update ready · Restart** after it
next opens. Tap it, or swipe Forge away and reopen it. Workouts in progress are kept.

**What works differently from a native app on iPhone:**
- No rest-timer alert while the phone is locked or Forge is in the background. The timer
  stays correct and shows overtime when you come back.
- No Apple Health sync: enter or import health data manually.
- No widgets or Live Activities.

## 11. Inviting friends

Friends need the optional Supabase project, including custom SMTP so sign-in codes reach
people outside your Supabase organisation. Owner setup is in
[10-FRIENDS-AND-BACKEND.md](10-FRIENDS-AND-BACKEND.md), steps 1–7.

**You:**
1. Forge → **Profile → Friends**. Sign in with the code emailed to you and create your
   profile (handle and name).
2. **Friends** tab → **Invite a friend**. Choose how many people may use the link (1, 3, 5 or
   10) and for how long (1, 7 or 30 days), then **Create invite link**.
3. **Share** the link, e.g. `https://ferrebeejayden.github.io/forge/invite/ABCD-EFGH-JKMN`, or
   read out the 12-character code. Unused links can be revoked on the same screen.

**Your friend:**
1. Opens the link on their phone. It opens Forge in the browser; they then install it as in
   section 10 (on Android: **Install app**). Or, in Forge: **Profile → Friends → Invite
   code**, type the code, then **Open**.
2. Enters their email, then the code from the email (check spam the first time).
3. Picks a handle and display name. Forge shows "[your name] invited you"; they tap **Accept**.
4. Nothing is shared until each person switches it on under **Friends → settings**: Share
   workouts, Share PRs, automatic posting, and Appear in challenges.

Friends can see only what each person posts or shares: workout summaries, PRs, shared
templates and programs, and challenge totals. Body weight, measurements, nutrition, sleep,
health data, photos, notes and gyms are never shared.

**Optional:** after everyone has signed in once, turn off **Allow new users to sign up** in
Supabase so strangers can't create accounts.

## 12. Monthly operating cost

| Item | Cost | Notes |
|---|---|---|
| Hosting (GitHub Pages) and builds (GitHub Actions) | **$0** | Public repository. Forge is about 9 MB; Pages allows a 1 GB site and about 100 GB a month of bandwidth. |
| Local-only use (no account) | **$0** | All data is on the phone. |
| Supabase free plan: sync, Friends, food-search function | **$0** | 500 MB database, 5 GB egress and 500,000 function calls a month. Forge caps each account at 50 MB. The project pauses after about a week with no activity (restore it in one click; phones keep working offline). |
| Email for sign-in codes (custom SMTP) | **$0** | A free transactional-email tier, or a personal mailbox's SMTP with an app password. |
| USDA FoodData Central key | **$0** | A free api.data.gov key, about 1,000 requests an hour. Optional. |
| Open Food Facts barcode lookups | **$0** | No key. |
| Apple Developer Program, app stores, domain | **$0** | Not needed for the web app. |
| AI assistant | **$0 while off (the default)** | It costs money only if the owner adds an AI provider key and people turn it on. Then the provider bills per use, capped by `AI_GLOBAL_DAILY_LIMIT` and a provider spending limit. |
| **Total** | **$0 / month** | Nothing paid is required for any feature except the optional AI assistant. |

Free-plan terms change, so check the providers' pricing pages if in doubt. The figures above
are from their documentation as of December 2026.

## 13. Accounts and credentials

**For local-only use: none.** People install Forge and use it without any account.

**To publish the site:** only the existing GitHub account. No secret is needed: the workflow
uses GitHub's built-in Pages permissions.

**Optional, for sync, Friends, web food search and the assistant:**

| What | Where it goes | Secret? |
|---|---|---|
| Supabase account and free project | supabase.com | Keep the database password in a password manager. |
| Project URL `https://<ref>.supabase.co` | GitHub → Settings → Secrets and variables → Actions → **Variables**: `EXPO_PUBLIC_SUPABASE_URL` | No: public by design |
| anon / publishable key | GitHub **Variable** `EXPO_PUBLIC_SUPABASE_ANON_KEY` | No: public by design; protected by row-level security |
| `service_role` / secret key | **Nowhere.** Never leaves Supabase. | Yes |
| SMTP host, user and password | Supabase → Authentication → Emails → SMTP Settings | Yes |
| `ALLOWED_ORIGINS=https://ferrebeejayden.github.io` | Supabase → Edge Functions → Secrets | No |
| `FDC_API_KEY` (free, api.data.gov) | Supabase function secret, for `food-search` | Yes |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | Supabase function secrets, **only if** you want the paid assistant | Yes (paid) |

Users who want online food search without the server can enter their own free USDA key in
**Nutrition → Settings**. It's stored on their device only.

<!-- SECTION:DEVICE -->

## 15. Recommended next phase

<!-- SECTION:NEXT -->
