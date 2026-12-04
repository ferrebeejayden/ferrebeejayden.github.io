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

On a phone:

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
supabase/        Migrations and the ai-proxy edge function (Deno)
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

Feature-by-feature status: [CHECKLIST.md](CHECKLIST.md).

## Notes

- This app lives in a subfolder of a GitHub Pages site whose root has no `_config.yml`, so
  Pages builds it with Jekyll defaults and publishes `forge/` too. The Markdown here avoids
  Liquid syntax so that build keeps working. To keep the app out of the published site, add a
  root `_config.yml` with `exclude: [forge]`; the site's root files were left unchanged.
- Health information is never sold or used for advertising, and the app includes no ad or
  analytics SDKs.
- Forge is not a medical device. Readiness, calorie and body-fat figures are estimates and are
  labelled as such.
