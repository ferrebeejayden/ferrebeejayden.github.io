# Roadmap

Status as of this branch. "Done" means implemented, type-checked and covered by unit tests
where the logic is testable, and checked in the web build. It does not mean verified on a
physical device. See [CHECKLIST.md](../CHECKLIST.md) for the item-by-item list and
[07-INTEGRATIONS.md](07-INTEGRATIONS.md) for what needs accounts or hardware.

| Phase | Scope | Status |
|---|---|---|
| 0 | PRD, architecture, database, navigation, design system, integrations docs | Done |
| 1 | Core app, navigation, local database, onboarding, 962-exercise library, workout logging, rest timer, templates, history | Done |
| 2 | Calendar, programs, rest days, equipment and gym profiles, progression engine, PRs, analytics | Done |
| 3 | Nutrition targets, food search, barcode scanning, custom foods, recipes, saved meals, meal plans, grocery list, adaptive check-ins | Done |
| 4 | Body metrics, progress photos, sleep, hydration, cardio, steps, recovery and readiness, habits, supplements, Apple Health and Health Connect | Done; native adapters need on-device testing |
| 5 | AI assistant (server proxy, on-device tools, confirm-to-apply actions), conversational and voice logging | Done; needs a deployed backend |
| 6 | Cloud sync, export and import, reports, notifications, tests, web preview, production configuration | Done; release tasks below |

## Before a store release

1. Replace the placeholder bundle identifiers and App Group in `app.json` and register
   capabilities (HealthKit, App Groups) for the App ID.
2. Create the Supabase project, run the migrations, deploy `ai-proxy` and set its secrets
   (see 07-INTEGRATIONS.md). Add `EXPO_PUBLIC_SUPABASE_URL` and
   `EXPO_PUBLIC_SUPABASE_ANON_KEY` to the EAS build profiles.
3. Run the physical-device test plan: HealthKit, Health Connect, notifications, Live
   Activity, camera, and crash recovery mid-workout.
4. Store paperwork: privacy policy, App Store privacy labels (health and fitness data, not
   used for tracking), the Google Play health-apps declaration and the Data safety form.
5. Final app icon and splash artwork (the template assets are placeholders).
6. Add crash reporting with a privacy-respecting provider, configured not to send health
   values.

## Next improvements

- Anchored HealthKit queries, so deletions made in Apple Health are reflected.
- Gym and program filters on the Progress charts (period, exercise and muscle exist).
- Home-screen widgets (today's calories, next workout) using the `expo-widgets` target
  already configured for the Live Activity.
- On-device speech recognition for hands-free logging. Keyboard dictation works today.
- Per-field merge for sync conflicts. Currently the whole row is last-writer-wins.
- Coach and trainer sharing, built on the read-only report export.
- Localisation. All strings and month names are English today; numbers use the device locale.
