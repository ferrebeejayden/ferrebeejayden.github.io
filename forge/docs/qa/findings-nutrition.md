# QA findings: nutrition (workstream E)

Scope: food search and logging, custom foods, serving units, recipes, saved meals, copying,
targets and adaptive check-ins, dietary and allergy checks, barcode scanning and online food
data, all judged in the web build (react-native-web PWA).

Browser checks ran in Chromium with Playwright's `iPhone 13` emulation (viewport, touch, user
agent). That is **not** real iOS Safari or a real Android phone; items that need one are listed
under "Remaining limitations".

## Findings

| # | Issue found | Severity | Fix | Status |
|---|---|---|---|---|
| 1 | Adaptive expenditure was badly underestimated on the first check-in (true 2,550 kcal → 2,247 with daily weigh-ins, 2,140 with weigh-ins every 2–3 days) and off by one day once settled (2,497). A first weigh-in on day 3 of the window gave no estimate at all. | high | Trend change measured over the span it really covers, lag correction for the smoothed trend, weigh-ins anywhere in the window used. Table-driven tests with hand-computed values. | fixed |
| 2 | Weekly check-in worked out the goal adjustment (deficit cap) from the previous maintenance estimate instead of the new one. | med | Goal target computed from the new estimate. | fixed |
| 3 | A fat-loss goal could produce a surplus when the calorie floor was above maintenance (e.g. maintenance 1,450, floor 1,500 → target 1,500 labelled as a deficit). | high | No deficit suggested in that case, with an explanation to talk to a professional. | fixed |
| 4 | Rounding could put a target under the floor (1,784 → 1,780). | low | Floor applied after rounding. | fixed |
| 5 | Training/rest split ignored the floor: rest days could go below it, on the targets screen and when a check-in was applied. | med | Split limited so rest days stay at or above the floor; the targets screen says when the shift was limited and shows the weekly-average arithmetic. | fixed |
| 6 | Fat target used 0.8 g per kg of total body weight, so very heavy users got very high fat (130 kg → 104 g). | med | Uses a reference weight at high BMI; the explanation says which weight was used. | fixed |
| 7 | Targets screen and onboarding plan showed totals but not how they were worked out. | med | Collapsible "How this was worked out" with the real numbers (BMR formula, daily life, steps, training, goal arithmetic, rounding, protein/fat/carbs). Check-in "Why" lines show intake, trend, stored-energy and blending arithmetic. Verified in the web build: 1,780 + 445 + 70 + 120 = 2,415; 2,415 + 250 = 2,665 → 2,670 kcal (matches a hand calculation). | fixed |
| 8 | Training vs rest day came only from profile weekdays: a logged workout on another day, or a program rest day, still showed the wrong target. Home/Nutrition didn't refresh when a workout was saved. | med | Day type = workout logged that day, else the day's schedule (program or planned), else profile weekdays. Hooks also listen to workouts and the schedule. The Nutrition tab says why ("Training day · workout logged"). Verified Home and Nutrition show the same day type with a split. | fixed |
| 9 | Search chip "Fits Vegetarian" implied the foods shown fit the diet. | high | Now "Hide likely conflicts", with a caption that the remaining foods are not confirmed safe; "Every match is hidden → Show them" when the filter hides everything. | fixed |
| 10 | Allergies were never checked anywhere in nutrition (Milk allergy → milk products unflagged). | high | Allergy findings on search rows, food detail, scan review, recipes and plan rows. Warnings only: no screen says a food is free of an allergen, and the copy says Forge can't confirm that (also added under the allergy pickers in onboarding and profile). | fixed |
| 11 | Diet checks were name/category guesses only, with no stored product data. | med | Migration v6 adds `foods.diet_json`: Open Food Facts allergens, traces, ingredients and vegan/vegetarian analysis, USDA ingredients, or the user's own "contains" tags on custom foods and recipes. Copy separates "Contains milk (from the product's allergen info)" from "Might contain meat (guess from the name — check the label)". | fixed |
| 12 | Plan rows only showed "May not fit: …" for diets, never allergies or where the warning came from. | low | Plan rows use the same findings summary (allergy warnings in red). | fixed |
| 13 | ml was offered only for the "beverages" category at 1 g/ml: milk had no ml option, while protein powder offered ml. | med | Liquids detected from category, name and servings; density from the food's own volume serving (USDA whole milk: 1 cup = 244 g → 1.03 g/ml, so 237 ml = 244 g, verified in the web build); fl oz plus derived cup/tbsp/tsp. The 1 g/ml fallback is labelled as an assumption. | fixed |
| 14 | USDA results with ml servings were labelled in grams. | low | Serving label uses ml. | fixed |
| 15 | Editing or copying a custom food dropped its category and raw/cooked state. | med | Form keeps them; validation logic moved to a pure, tested module. | fixed |
| 16 | No raw vs cooked guidance on meat, fish, grains, legumes, potatoes. | low | Food detail shows a hint for these foods. | fixed |
| 17 | "My foods" tab only searched the first 2,000 foods. | med | Searches all of them. | fixed |
| 18 | Search re-read and re-scored every stored food on each keystroke: ~56 ms per keystroke with a large database (see Measurements). | med | Candidate pools cached and invalidated by table version, light rows for scoring, full rows only for hits: ~6 ms per keystroke. | fixed |
| 19 | Recently logged foods ranked below popular staples at equal text relevance. | low | Stronger recency boost (+400 → +250 across the recent pool). | fixed |
| 20 | Online USDA search did not exist on web (key storage was native-only). | med | Two optional ways: Supabase Edge Function `food-search` (key is a server secret; requires the app session, anonymous is fine; input validation; per-user per-minute/day limits; upstream limit; 10-minute cache; trimmed results), or the user's own free key kept only in this browser and sent only to api.nal.usda.gov. Clear messages when neither is set up; offline search unaffected. Tests with mocked fetch for both clients and the function. | fixed (mocked; see limitations) |
| 21 | Open Food Facts and USDA failures (offline, 429, bad key, blocked request) gave generic errors. | low | Specific, plain messages; offline detected before sending. | fixed |
| 22 | Web barcode scanning loaded its ~0.95 MB WebAssembly decoder from a third-party CDN at runtime (privacy, offline, third-party dependency). | med | Forge serves its own copy from `public/vendor/zxing-wasm-3.1.8/`; a test checks it is byte-identical (SHA-256) to what the installed polyfill expects. Verified: no requests to other hosts while scanning. | fixed |
| 23 | Web scan screen: decoder failures were silent (camera shows, nothing scans), the permission state could spin forever where the Permissions API is missing, "Open Settings" did nothing in a browser, no camera → blank. | med | Scanner prepared before scanning, with retry; plain messages for no camera, blocked camera, camera in use, insecure page, unsupported browser and offline decoder; "Start camera" fallback; manual barcode entry in every state. | fixed |
| 24 | Scan review didn't show allergens or diet issues from the product data. | med | Shown before saving. | fixed |
| 25 | "Day fully logged" flags live in per-device storage, so they don't sync between devices. | low | — | not fixed: needs a synced table and sync changes; check-ins still work per device |
| 26 | Tapping the label of a `SwitchRow` doesn't toggle it (only the switch does), e.g. "Different targets on training days". | low | — | verified in the mobile UI review: the whole row is one `role="switch"` target with `aria-checked` (56 pt), so tapping the label toggles it |
| 27 | `tests/foods.test.ts` "searches all foods in well under 50 ms" failed once (264 ms) while the shared machine had load ~8; passes when run again. | low | — | fixed at integration: best of 3 runs per query (see health #30) |

## Measurements

### Search speed (as-you-type)

Node 22 + sql.js in the dev container (phones are roughly 3–5× slower). Database: the 5.8k
bundled USDA foods + 3,000 custom foods + 20,000 diary entries (3,400 stored foods). 13
keystrokes "c" … "chicken breast", 5 repetitions, two runs each.

| Case | Before | After |
|---|---|---|
| All tab, average per keystroke | 56.8 / 56.2 ms | 6.0 / 5.3 ms |
| All tab, worst keystroke | 71 / 75 ms | 12 / 7.7 ms |
| My foods, average | 37.2 / 39.7 ms | 2.1 / 2.9 ms |
| Recent, average | 4.7 / 5.3 ms | 1.0 / 1.5 ms |
| Empty query (All) | 3.3 / 4.2 ms | 0.8 ms |
| First keystroke after logging (cache rebuild) | 58.5 ms | 20.6 ms |
| Empty database, All average | 5.1 / 4.1 ms | 3.3 / 5.3 ms (noise) |

### Web bundle size (expo export, baseline 7c70043 → this branch)

| Chunk | Before raw / gzip | After raw / gzip |
|---|---|---|
| `__common` (all nutrition changes in this phase) | 2,050,465 / 576,573 | 2,089,214 / 589,426 (+38.7 KB / +12.9 KB) |
| `scan` route | 35,950 / 11,805 | 42,523 / 13,876 |
| `targets` route (now its own chunk) | — | 21,427 / 8,178 |
| barcode-detector polyfill (lazy; only without a usable built-in detector) | 46,707 / 15,149 | unchanged |
| `vendor/zxing-wasm-3.1.8/zxing_reader.wasm` (static file, fetched only when the polyfill is used) | from a CDN | 946,307 / 411,122 |

Total export: 6.25 MB → 7.25 MB, almost all of it the WebAssembly file. Browsers with a
built-in detector that reads EAN/UPC (Chrome on Android and macOS) never download it.

## Verification

- Tests: 540 passing (26 files) at the final commit. Nutrition tests added this phase cover
  the calculations (table-driven, hand-computed), servings and density, diet findings and
  migration v1 → v6 with data, search ranking and caching, the online clients and the edge
  function with mocked fetch, scanner set-up, and day type.
- Web build at phone size (Chromium, iPhone 13 emulation), checked by script and screenshots:
  - Barcode scan with Chromium's fake camera playing an EAN-13 video: decoded by the zxing
    polyfill from Forge's own file (Linux Chromium has no built-in detector), Open Food Facts
    response mocked; the review shows "Contains milk (from the product's allergen info).
    Relevant to: Milk allergy." and the can't-confirm caption; saved; re-scanning finds the
    saved food with the network blocked. 1.7 s from opening the screen to the review.
  - Decoder download blocked → "couldn't load" message, Try again, manual entry → not-found
    screen. No camera → "No camera was found on this device." with manual entry.
  - Targets explanation numbers; split with floor and weekly average; Home and Nutrition show
    the same day type.
  - Search with Vegetarian + Milk allergy: likely conflicts hidden with the not-confirmed-safe
    caption; showing them labels each row ("Might contain milk (guess)").
  - Milk: ml, fl oz, 1 cup, g, oz offered; 237 ml = 244 g.
  - Custom food: an empty save shows specific errors (name, calories, serving size).
  - Quick log → save as a meal → copy to tomorrow → saved meals list.
  - Nutrition settings explain online search when no server is configured.
  - No requests to any external host during the audit (apart from the mocked Open Food Facts
    call).

## Remaining limitations

- **Real devices not tested.** Camera scanning on real iOS Safari (including the home-screen
  PWA) and Android Chrome, torch support and low-light scanning need physical phones.
- **Online services are mocked.** Open Food Facts, USDA and Supabase are blocked here. The
  `food-search` function is type-checked and unit-tested but not deployed. Whether
  api.nal.usda.gov and world.openfoodfacts.org accept browser (CORS) requests is not verified
  here ("unverified here"); the app explains a blocked request instead of assuming it works.
- The function's rate limits and cache are in memory, per instance (best effort). A shared
  limit would need a database table.
- The user's own USDA key on the web lives in this browser's localStorage (the settings
  screen says so). It is a free key the user can replace.
- Diet and allergy checks are only as good as product data, the user's tags and name
  guesses; the app says so wherever they appear and never says a food is safe.
- If the PWA service worker precaches every exported file, the 0.95 MB decoder is downloaded
  at install by everyone, including browsers that never need it. Excluding
  `vendor/zxing-wasm-*` from precache would keep installs smaller, but scanning on iOS would
  then need the network the first time.
