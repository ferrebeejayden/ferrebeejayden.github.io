# Integrations: keys, accounts, entitlements and devices

All core features work without any of these: logging, timers, templates, programs, nutrition
with the bundled food database, analytics, export and import. Each integration below is
optional, and the app explains in place when one isn't set up.

## Summary

| Integration | Needs | Where it's configured | Without it |
|---|---|---|---|
| Development build | Expo account (free), Xcode / Android Studio or EAS Build | `eas build --profile development` | Expo Go can't load HealthKit, Health Connect, Live Activities or the camera plugin |
| Apple Health (HealthKit) | Paid Apple Developer account, HealthKit capability, **physical iPhone** | `app.json` plugin `@kingstinct/react-native-healthkit` (adds the entitlement and usage strings) | Manual steps, sleep and weight entry |
| Health Connect | Android 9+ with the Health Connect app (built into Android 14+); **physical device** recommended | `app.json` plugin `react-native-health-connect` and permissions | Manual entry |
| Google Play health data | Privacy policy and the Play Console health-apps declaration | Play Console | Can't publish with Health Connect permissions |
| Live Activities (rest timer on Lock Screen) | iOS 16.2+, App Group, **physical iPhone** | `app.json` plugin `expo-widgets` (`group.app.forge.fitness`) | In-app timer plus a local notification |
| Notifications | User permission; **physical device** for reliable testing | `expo-notifications` plugin | Reminders are silently skipped |
| Barcode scanning | Camera permission; physical device | `expo-camera` plugin | Type the barcode, or enter the food from the label |
| Open Food Facts | Nothing (no key); needs internet | — | Offline: previously scanned foods still work |
| USDA FoodData Central | Either the optional `food-search` edge function with a free api.data.gov key as a server secret, or the user's own free key entered in Nutrition → Settings (device keychain on iOS/Android, this browser's storage on the web) | `supabase secrets set FDC_API_KEY=…`, or in-app | The bundled USDA-derived reference database is used |
| Backend (AI and sync) | Supabase project | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Assistant and sync show "not configured" |
| AI: Anthropic | API key (server-side secret) | `supabase secrets set ANTHROPIC_API_KEY=…` | Provider unavailable |
| AI: OpenAI | API key **and** a model id (server-side secrets) | `OPENAI_API_KEY`, `AI_OPENAI_MODEL` | Provider unavailable |

## Identifiers to change before release

`app.json` uses placeholder identifiers. Replace them with ones you own:
`ios.bundleIdentifier` and `android.package` (`app.forge.fitness`), the widget bundle id
(`app.forge.fitness.widgets`) and the App Group (`group.app.forge.fitness`). Register the App
Group and HealthKit capability for the App ID in the Apple Developer portal.

## Backend setup (Supabase)

The complete, current owner guide (all migrations, both edge functions, auth and email
settings, GitHub Actions variables, free-plan limits and how to invite friends) is
[`10-FRIENDS-AND-BACKEND.md`](10-FRIENDS-AND-BACKEND.md). The summary below predates Friends.

1. Create a project. Copy the project URL and the anon (public) key into the app environment,
   for example in `.env`:
   `EXPO_PUBLIC_SUPABASE_URL=…` and `EXPO_PUBLIC_SUPABASE_ANON_KEY=…`. The anon key is
   public by design; row-level security protects the data.
2. Apply the migrations in `supabase/migrations` (`supabase db push`):
   - `*_ai_usage.sql`: per-user daily request counter used for rate limiting.
   - `*_sync.sql`: the `sync_rows` table with row-level security and the `sync_push` function.
3. Authentication settings:
   - **Anonymous sign-ins: on.** The assistant can then be used without creating an account;
     each install gets its own anonymous user for rate limiting. Anonymous users cannot sync.
   - **Email sign-in with one-time codes: on.** Sync uses a 6-digit code rather than a magic
     link. Edit the "Magic Link" email template so it shows the token variable (see the
     Supabase docs on email OTP). Configure custom SMTP for production volumes.
4. Deploy the edge function: `supabase functions deploy ai-proxy`. Set its secrets:
   - `ANTHROPIC_API_KEY`, and optionally `AI_ANTHROPIC_MODEL` (default `claude-opus-5-5`).
   - `OPENAI_API_KEY` and `AI_OPENAI_MODEL` if you offer OpenAI (there is no default model).
   - `AI_DAILY_REQUEST_LIMIT` (default 300 model calls per user per day).
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided by
     Supabase automatically.

5. Optional online food search: `supabase functions deploy food-search`, then
   `supabase secrets set FDC_API_KEY=…` (a free key from api.data.gov). Optional limits:
   `FOOD_SEARCH_PER_MINUTE` (default 20 per user), `FOOD_SEARCH_PER_DAY` (default 500 per
   user) and `FOOD_SEARCH_UPSTREAM_PER_MINUTE` (default 15 calls to USDA per instance). The
   function requires the app's session (anonymous is fine), validates the query, caches
   results for 10 minutes and returns only the fields the app reads. Without it the app
   still searches its bundled foods offline, and users can add their own key instead.

AI keys are never shipped in the app bundle. The app sends the user's session token to the
edge function. The function verifies it, enforces the quota, adds the system prompt and tool
definitions, and calls the provider.

## How the assistant is built

- **API:** the Claude Messages API (and OpenAI Chat Completions), not a hosted agent runtime.
  The assistant's tools read the user's local SQLite database, so the tool loop has to run on
  the device. It also has to work with two providers, and health data should not persist in
  hosted session history. The proxy is stateless: conversation history lives on the device.
- **Model:** `claude-opus-5-5` with adaptive thinking and `effort` set per task (chat:
  medium, logging and insight cards: low), streaming, prompt caching and server-side model
  fallback (`fallbacks: "default"`), so overloaded requests are retried on a fallback model
  instead of failing.
- **Data access:** read tools are filtered by the categories the user allows (Settings → AI
  assistant) and are re-checked on the device for every call.
- **Writes:** the model has no write tools. It can only propose actions, which appear as cards
  the user confirms. The app validates each card (calorie floors, value ranges, known
  exercises, no back-dated history beyond a week) and rejects unsafe ones with a reason. An
  applied card can be undone from the conversation.
- **Photos:** the user can attach a meal or nutrition-label photo. The app shrinks it to
  1024 px JPEG and sends it with that one message. The proxy passes it to the model, and once
  the turn's tool loop ends the app replaces it in history with a placeholder, so photos are
  not stored or resent. Photo estimates are proposed as `log_food` cards marked "Estimate".

## Physical-device test plan

Simulators and emulators can't fully exercise these; test them on hardware:

- **HealthKit:** grant read and write, check that steps, sleep, weight, resting heart rate,
  HRV and workouts import, that re-sync doesn't duplicate, and that write-back of weight,
  water and cardio works.
- **Health Connect:** the permission rationale screen, the same import and export checks, and
  revoking permission from system settings.
- **Rest timer:** background the app mid-rest and check the notification fires on time and the
  Live Activity counts down. Kill the app mid-workout, reopen it, and check the draft is
  restored.
- **Notifications:** quiet hours, workout reminders only on planned training days, and that
  tapping a reminder opens the right screen.
- **Camera:** barcode scanning in low light, and the manual-entry fallback.
