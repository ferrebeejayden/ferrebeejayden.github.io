# Forge

An all-in-one training, nutrition and health app for iOS and Android, built with Expo
(React Native, TypeScript). Workout logging comes first; nutrition, body metrics, sleep,
recovery and an optional AI assistant sit around it. Data stays on the device unless the user
turns on sync.

Everything works offline and without an account. The AI assistant and cloud sync are
optional and need a Supabase backend.

## Quick start

Requirements: Node 20+ and npm. For HealthKit, Health Connect, Live Activities and the camera
you need a development build (Expo Go can't load those modules).

```bash
npm install
npm run typecheck   # regenerates typed routes, then app + edge-function type checks
npm test            # unit tests (Vitest, sql.js in-memory database)
npm run web         # quickest way to look around, in a browser
```

On a phone, without an app store: open **https://ferrebeejayden.github.io/forge/** (live
since 5 December 2026) and add it to the Home Screen. It installs, works offline and updates
itself (with your permission). Install steps, sharing with friends, costs and limitations:
[docs/09-DEPLOYMENT.md](docs/09-DEPLOYMENT.md). Testing it on your own phone:
[docs/11-DEVICE-TESTING.md](docs/11-DEVICE-TESTING.md) (also in the app: Profile › Test Forge
on this phone). Phase 7 test results: [docs/08-QA-REPORT.md](docs/08-QA-REPORT.md).

```bash
npm run build:pwa   # production web build with base /forge → dist/ (service worker, manifest, icons)
npm run e2e:pwa     # Playwright check: install, offline, updates, deep links, data durability
npm run test:db     # Postgres 16 row-level security checks for the optional backend
npm run e2e:prod    # checks the LIVE site (add --keep DIR before a deploy, --after-update DIR after)
node e2e/journeys.cjs --out /tmp/journeys   # the 14 owner journeys on iPhone and Pixel profiles
node e2e/perf.cjs report                    # re-measure performance (see docs/qa/performance.md)
```

All browser checks run in Chromium phone emulation, not on physical phones.

Native development build:

```bash
npx eas build --profile development --platform ios       # or android
npx expo start --dev-client
```

`eas.json` has `development`, `development-simulator`, `preview` and `production` profiles.
Before the first native build, replace the placeholder bundle identifiers in `app.json`
(see [docs/07-INTEGRATIONS.md](docs/07-INTEGRATIONS.md)).

## Configuration

Copy `.env.example` to `.env` to connect a backend:

| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | Supabase project URL (assistant and sync) |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key (public; row-level security protects data) |

AI provider keys are **never** in the app. They are secrets on the `ai-proxy` edge function
(`ANTHROPIC_API_KEY`, `OPENAI_API_KEY` with `AI_OPENAI_MODEL`). Online USDA FoodData Central
search is optional: either the `food-search` edge function holds a free key as a server secret
(`FDC_API_KEY`), or the user enters their own free key in Nutrition → Settings (device keychain
on iOS/Android, this browser's storage on the web).

## Project layout

```
src/app/         Screens (Expo Router). (tabs)/ holds Home, Training, Nutrition, Health, Profile
src/core/        Pure logic: units, dates, training maths, nutrition, health, parsing, import
src/db/          SQLite driver, migrations, repositories, change bus
src/features/    Feature components and app-level logic (workout, nutrition, assistant, reports…)
src/services/    Platform services: notifications, health stores, files, AI client, sync
src/state/       Zustand stores (active workout, assistant)
src/ui/          Design system: tokens, theme, primitives, inputs, charts
src/data/        Bundled exercise library and reference foods
supabase/        Migrations and the edge functions: ai-proxy, food-search, delete-account (Deno)
tests/           Unit and integration tests
```

## Documentation

1. [Product requirements](docs/01-PRD.md)
2. [Architecture](docs/02-ARCHITECTURE.md)
3. [Database schema](docs/03-DATABASE.md)
4. [Navigation map](docs/04-NAVIGATION.md)
5. [Design system](docs/05-DESIGN-SYSTEM.md)
6. [Roadmap and release tasks](docs/06-ROADMAP.md)
7. [Integrations: keys, accounts, entitlements and devices](docs/07-INTEGRATIONS.md)
8. [Phase 7 QA report: issues, tests, performance, security, hosting, costs](docs/08-QA-REPORT.md)
9. [Deployment: the installable web app on GitHub Pages](docs/09-DEPLOYMENT.md)
10. [Friends and the optional free backend](docs/10-FRIENDS-AND-BACKEND.md)
11. [Testing on a real phone, and reporting problems](docs/11-DEVICE-TESTING.md)
12. [Releases, updates and rollback](docs/12-RELEASES-AND-ROLLBACK.md)

Release notes: [CHANGELOG.md](CHANGELOG.md) (also in the app under Profile › Release notes).

QA detail: per-area findings, journeys, UI review and performance in [docs/qa/](docs/qa/);
screenshots of every major screen in [docs/screenshots/](docs/screenshots/README.md).

Feature-by-feature status: [CHECKLIST.md](CHECKLIST.md).

## Notes

- This app lives in a subfolder of a GitHub Pages site. Pages is set to "GitHub Actions"
  (docs/09): the workflow publishes the portfolio's root files plus the built app at
  `/forge/`, and no app source. If the source were ever switched back to a branch, Pages would
  build it with Jekyll and publish `forge/` as source too, so the Markdown here still avoids
  Liquid syntax.
- Health information is never sold or used for advertising, and the app includes no ad or
  analytics SDKs.
- Forge is not a medical device. Readiness, calorie and body-fat figures are estimates and are
  labelled as such.
