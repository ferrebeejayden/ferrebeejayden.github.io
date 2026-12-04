# QA findings: Health, body and recovery (workstream F)

Scope: Health tab, Sleep, Steps & activity, Cardio, Recovery, Water, Habits, Supplements, Connections, Import, Body, Weight, Measurements, Progress photos, and the health widgets on Home. Checked on the web build (`expo export --platform web`) in **Chromium with Playwright 1.63 device emulation** (iPhone 13: 390×664 viewport, Pixel 7: 412×839). This is Chromium, not WebKit/Safari and not a physical phone, so Safari-only behaviour (storage eviction, file pickers, input zoom) is not covered by these measurements.

Baseline: commit `7c70043`. Migration version: 7.

## Findings

| # | Issue found | Severity (high/med/low) | Fix | Status (fixed / partial / not fixed + why) |
|---|---|---|---|---|
| 1 | Confirm dialogs opened from inside a sheet were drawn **behind** the sheet on web, so every "Delete" in an edit sheet (photos, water, heart readings, sleep, measurements, supplement doses) looked dead. Cause: react-native-web appends a Modal's portal to `<body>` when it first renders, and the always-mounted dialog host was mounted before any sheet. | high | `DialogHost` mounts its Modal only while a dialog is open (`src/ui/inputs.tsx`). | fixed — deletes verified in photos, heart and water flows on both devices |
| 2 | Readiness showed a number from a single input (one night of sleep, or two check-in answers), with no confidence and no hint of what was missing. | high | Core gating: at least 2 components and 35 of 110 weight, plus a check-in or sleep on 3 of the last 7 nights. Otherwise "Not enough data yet" with what is missing, how to add it, and buttons. Score shows "Based on: Check-in (Manual), Resting HR (Apple Health)…", a confidence badge and "An estimate to guide training, not medical advice." Home and the coach use the same gate. | fixed (tested) |
| 3 | Readiness could say "High confidence" with no sleep duration, the largest single input. | med | Confidence is capped at medium without sleep duration; the card lists "Not included yet: last night’s sleep". | fixed (tested) |
| 4 | Progress photos on web were base64 `data:` URIs inside the SQLite file. Each photo added megabytes to the database, which is re-exported to IndexedDB in full after every write. | high | Web photos are Blobs in a separate IndexedDB database (`forge-photos`), and the row holds `idb:<key>` (`src/features/body/photoStore.web.ts`, `photoBlobs.ts`). Older rows are moved on first open of Body/Photos: write blob → read back and compare size → conditional `UPDATE … WHERE uri = <old>`. A failure leaves the row untouched and retries later; rows already deleted are scrubbed to `deleted:`; then `VACUUM`. Delete removes the blob; "Delete all data" clears the store. Photos stay out of sync and backups (`PORTABLE_TABLES`). | fixed — seeded legacy rows: 2 inline payloads in `forge.db` → 0; 2 blobs; comparison works; delete leaves 1 blob; reload still shows the photo |
| 5 | The photo blob store could not recover if its IndexedDB database existed without the object store (an interrupted first open). | low | Open at the current version and upgrade in place when the store is missing; close on `versionchange`. | fixed |
| 6 | No manual way to enter resting HR / HRV; active energy could not be entered; water rows were deleted by a single tap; supplement doses could not be edited; naps did not exist. | high | New Heart sheet (Recovery), steps + active energy card (Activity), water edit sheet (amount in the user's unit, drink, day, time, electrolytes, delete), supplement dose sheet (day, time, dose, delete), nap mode in the sleep sheet and a Naps row. Integer fields use `inputMode="numeric"` and decimals use `decimal`; values are validated with ranges. | fixed (tested; flows verified) |
| 7 | Values had no data source shown anywhere, and on web you could not tell a typed value from a synced one. | med | Text badges ("Manual", "Assistant", "File import", "Apple Health", "Health Connect") with `Source: …` accessibility labels on list rows; "Sources: …" captions under charts; "Apple Health · goal 10k" on Health-tab and Home tiles; sources in readiness inputs. Not colour-only. | fixed |
| 8 | Water logs had no source column, so assistant-logged drinks could not be labelled or deduplicated. | med | Migration 7: `hydration_logs.source` (default `manual`) and `source_id`. | fixed (migration test with v1 data) |
| 9 | Weigh-ins logged by the assistant were stored as `manual` with a note. | low | Assistant actions write `source = 'assistant'`; migration 7 relabels old rows by their note. Assistant ranks with manual in priority. | fixed (tested) |
| 10 | The assistant's `log_sleep` computed bedtime with fixed 24-hour offsets, so nights across a DST change were an hour off. | med | Uses `nightFromClock` (local clock on the wake date and the evening before). | fixed (tested in America/New_York on both DST dates) |
| 11 | Naps were counted as the night's sleep, and a re-sync could overwrite a user's nap choice. | med | `sleep_records.is_nap`; naps excluded from nightly totals and readiness, shown separately; imports set the flag only on insert. | fixed (tested) |
| 12 | A dose logged for a past day was stamped with the current time, so it landed on today. | med | Past-day doses default to midday of that day. | fixed (tested) |
| 13 | Daily weigh-in ignored the source priority (first reading of the day regardless of source). | med | `dailyWeighIns` picks the highest-priority source, then the earliest reading; Weight screen shows "Weigh-ins from: Manual · File import · Apple Health". | fixed (tested) |
| 14 | The weight trend (an EMA) showed different numbers on the Health tab/Home tile (120-day window) and the Weight screen (full history). | low | Today summary and Health tab use full history. | fixed at integration: Home and the coach card now use full history too |
| 15 | Rowing and swimming pace shown per km/mi. | low | Pace per 500 m (rowing), per 100 m or 100 yd (swimming), per km/mi otherwise; implausible pace hidden. | fixed (tested) |
| 16 | Estimates not consistently labelled. | low | "(est.)" on cardio kcal, step energy, trend weight, projected goal range ("Jan 27 – Feb 23 (est.). The range moves as your trend changes."). Walking energy from steps shown as "≈ N kcal from walking (est., from steps and your weight)" when no tracker energy exists. | fixed |
| 17 | Connections on web was a dead end: no explanation and no route to another way of adding data. | med | Web card "Not available in the web app" explains that a native development or store build (not Expo Go) is needed, with "Import a file" and a list of manual-entry screens. | fixed |
| 18 | Habit and supplement reminders silently did nothing on web. | med | Reminders report "unsupported" on web, and the switch hint and toast say they only fire in the iPhone or Android app. | fixed |
| 19 | No way to bring health data into the web app. | med | New `/health/import`: CSV (wide or long layout, comma or semicolon, decimal comma, dd.mm.yyyy), kg/lb and cm/in choice for unit-less columns, per-metric preview, idempotent apply with source "File import", skips echoes of Forge's own export, deleted rows stay deleted. | fixed (tested; import twice → "Nothing new to import") |
| 20 | CSV header matching problems found while testing: "Body fat percentage" was dropped (matched "age"), "Sleep score" would import as minutes, and "Resting HR" was read as hours. | med | Excludes derived columns (trend, goal, BMI, muscle, score…); header units are read only for the matching metric. | fixed (table-driven tests) |
| 21 | Section header actions ("All habits", "Manage", "All", "Open") were 19 pt tall. | med | Action Pressable is at least 44×44 with negative margin, so the layout is unchanged (`src/ui/layout.tsx`). | fixed |
| 22 | Segmented controls (Weight/Body fat, 30D/90D/1Y/All, Trend/7-day avg, …) were 38 pt tall. | med | Medium Segmented uses `touch.min` (44). | fixed |
| 23 | On web, SwitchRow's switch was the only hit target (react-native-web's default switch, below 44 pt) and a separate focus stop from its label. | med | The whole row is the control (`role="switch"`, checked state, label and hint); on web the track is drawn and hidden from accessibility; native keeps the system Switch. | fixed |
| 24 | Sheet close button 26×28 and toast "Undo" 36×19 on web (`hitSlop` is ignored there). | med | Real 44×44 boxes with negative margins. | fixed |
| 25 | Text inputs could not shrink below about 20 characters on web, which pushed the unit suffix ("kcal") out of narrow fields. | low | `minWidth: 0` on the input. | fixed |
| 26 | Truncated text: tile subtitles ("Apple Health · trend 185…", "−1.1 lb vs previous we…"), "Resting heart r…", "HRV vs bas…", and the nap marker in sleep history. | low | Optional `subLines` on StatTile (Home tiles wrap to 2 lines); short labels in the readiness bar chart; "Nap" moved into the row subtitle; shorter dates. | fixed |
| 27 | Today's readiness used the previous day's RHR/HRV without saying so. | low | Subtitle shows "Previous day’s reading · 30-day baseline 57 bpm". | fixed |
| 28 | Home dashboard (not a Health/Body screen): "Add 8 oz of water" is 28×28; "Log food", "Scan", "Quick add" and "All" are 36 pt tall. | med | — | fixed in the mobile UI review: water, Log food, Scan, Quick add and All are ≥ 44 pt at every phone size (`docs/qa/ui-review.md`) |
| 29 | Sleep stages bar values wrap ("1h / 10m") because `HBars` has a 36 pt value column. | low | — | fixed at integration: the value column has `minWidth` and one line instead of a fixed 36 pt |
| 30 | `tests/foods.test.ts › searches all foods in well under 50 ms` failed once in a full parallel run on a loaded machine, then passed alone and in later full runs. | low | — | fixed at integration: the test takes the best of 3 runs per query, so it measures the search instead of machine load |

## Measurements

Touch targets: every visible element with role button/link/tab/radio/switch/checkbox, `input`, `textarea` and `select`, measured with `getBoundingClientRect()` at device scale. The seeded database has 45 days of weigh-ins from three sources, sleep with stages and a nap, steps/HR/HRV, cardio, water from manual and assistant, habits, supplements and two legacy base64 photos.

Before (baseline `7c70043`, iPhone 13, four screens measured): `/health` 2 under 44 ("All habits" 62.6×19, "Manage" 54.6×19); `/body/weight` 8 under 44 (all Segmented tabs at 38 pt). Inside sheets (measured during this work before the fix): Close 26×28 in every sheet, toast "Undo" 36×19.

After (final build, both devices, identical counts):

| Screen | Interactive | Under 44 (iPhone 13) | Under 44 (Pixel 7) |
|---|---|---|---|
| /health | 39 | 0 | 0 |
| /health/sleep | 30 | 0 | 0 |
| /health/activity | 19 | 0 | 0 |
| /health/cardio | 14 | 0 | 0 |
| /health/cardio/new | 31 | 0 | 0 |
| /health/recovery | 35 | 0 | 0 |
| /health/water | 23 | 0 | 0 |
| /health/habits | 15 | 0 | 0 |
| /health/supplements | 8 | 0 | 0 |
| /health/connections | 11 | 0 | 0 |
| /health/import | 2 (before a file is chosen) | 0 | 0 |
| /body | 11 | 0 | 0 |
| /body/weight | 38 | 0 | 0 |
| /body/measurements | 17 | 0 | 0 |
| /body/photos | 15 | 0 | 0 |
| Photo detail sheet | 23 | 0 | 0 |
| Heart rate & HRV sheet | 14 | 0 | 0 |
| Water edit sheet | 43–47 | 0 | 0 |
| Nap sheet / sleep edit sheet | 48 / 52 | 0 | 0 |

Photo storage (seeded legacy rows, Chromium): inline `data:image/` payloads in `forge.db` went from 2 to 0 after opening Photos, and 2 blobs were created in `forge-photos`. After deleting one photo there was 1 blob, and after a reload the remaining photo still showed from a `blob:` URL.

## Verification

- `npm run typecheck`: pass. `npx vitest run`: 21 files, 507 tests, all passing at the workstream's final commit (baseline 399). There are 108 new table-driven tests in `tests/healthData.test.ts`:
  - migration 7 on a v1 database with data (nothing lost, defaults applied, assistant relabel, re-run is a no-op);
  - source labels, priority and dedupe;
  - readiness gating and confidence;
  - sleep across midnight and both DST changes, and naps;
  - hydration validation, re-filing and oz totals;
  - cardio pace (run/row/swim, km/mi) and kcal ranges, and steps → energy;
  - baselines and load ratio, habit streaks, dose adherence and supplement edits;
  - manual activity validation, clear and resurrect;
  - CSV header and number parsing, units and idempotent import;
  - photo migration with an in-memory blob backend: success, failure, retry, scrubbing, idempotence.
- Playwright flows on the web build (iPhone 13 and Pixel 7, no page errors or console errors on either). All passed on both devices:
  - legacy photo migration, comparison, delete and reload;
  - "Not enough data yet" on the Health tab;
  - a check-in giving a score with "Medium confidence" and the not-medical note;
  - add and delete RHR/HRV;
  - add, edit and delete water;
  - log a nap, and edit a night;
  - manual steps and energy, then clear;
  - CSV import twice (15 readings, then "Nothing new to import");
  - Home widgets showing sources.
- `src/services/health/*` adapters still compile and their tests pass.

## Remaining limitations

- All measurements are from Chromium device emulation. Safari/WebKit and physical devices were not tested: on-screen keyboard type from `inputMode`, the file picker with `capture`, and IndexedDB quotas can behave differently there.
- Safari can evict script-writable storage (IndexedDB) for a site that is not added to the Home Screen after 7 days without use. That would remove the database and the photo blobs together. The app asks for persistent storage (`navigator.storage.persist()`), but Safari may ignore it. Installing the PWA is the mitigation.
- Older browsers without the file input `cancel` event leave the photo picker's buttons enabled rather than stuck. Busy state starts only once a file is chosen.
- CSV dates like `03/04/2026` are read month-first. Day-first files need `31.03.2026` or ISO dates, as the import screen says.
- The Weight screen's "latest" is the day's chosen weigh-in (highest-priority source, then earliest). The Health tab shows the latest reading of the day, so they can differ when someone weighs in twice.
- Scheduled reminders do not fire on web (no background notifications), and the UI says so.
- Apple Health and Health Connect still need a native development or store build. They were not exercised here (no device).
- Migration ordering: `migrate()` skips any version at or below the database's `user_version`, so released migrations must only ever be added above the last one. The runner now sorts the list and `tests/migrationsOrder.test.ts` fails if the list is unsorted or has duplicates.
