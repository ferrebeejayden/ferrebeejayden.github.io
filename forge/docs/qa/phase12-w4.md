# Phase 12 · W4 nutrition daily use

**What changed** (audit `phase12-audit/nutrition-ui.md`, NU-1–23 and NC-14)

- **Tab layout (NU-6):** Nutrition is now Diary / Recipes / Plan. The Diary opens on a day bar, one summary card (ring with kcal left, eaten and target, four macro columns, one suggestion), a search pill with scan and quick add, then the food diary. On a phone the first meal is above the fold; on desktop the summary and search sit in a side column.
- **One day model (NU-7, NU-8):** `features/nutrition/daySummary.ts` builds the numbers, labels and the single suggestion for both the tab and the Home widget. The widget leaves the target review to Home's notice, so the two never disagree.
- **Calendar (NU-11):** the date opens a month sheet with dots on logged days. The day re-syncs at midnight on focus.
- **Search (NU-1, NU-2, NU-10):** typos are corrected against the food names ("chiken brest" shows "Showing results for “chicken breast”"), common abbreviations and synonyms are expanded, and a typed amount ("2 eggs", "150 g rice") is carried to the result and the food screen. Before typing: saved meals (one-tap log), "Often at {meal}", Recent, and Popular foods for new users. A Frequent tab was added.
- **Last amounts (NU-3):** each row shows what you logged last time (history icon); "+" logs that amount. Typed amount > last amount > default serving > 100 g.
- **Provenance (NU-5):** rows and the food screen say where data came from (USDA, Open Food Facts, Your food, Your recipe) and raw/cooked; nothing unverified is called verified.
- **Undo (NU-16, NU-17):** deleting or moving an entry, editing an entry or quick add, deleting a saved meal, recipe, custom food or saved-meal item all offer Undo. Toasts name the food and amount and sit above footers and the tab bar.
- **Saved meals (NU-9):** ½×–2× portion, scaled totals, favorites, and inline editing of an item's amount.
- **Recipes (NU-18):** favorites and categories with chips and search; log or star from the list.
- **Display (NU-19–21):** "Show fiber" in nutrition settings; amounts in grams no longer read "40 g = 40 g"; quick adds show a flash icon and only the macros entered.
- **Barcodes (NU-22):** in-store, coupon and internal GS1 codes get a clear screen (search, enter from label, scan again) instead of a failed lookup. Local foods are checked first.
- **Custom foods (NU-23):** a serving can be in ml (stored 1 g/ml, labelled "1 bottle (250 ml)").
- **Auto-adjust:** `runDueAutoAdjust` now runs once per app start (only for people who turned it on; the change is shown in the check-in with undo).
- **Targets (NC-14):** W3's editor already covers g/kg, g/lb, %, simple/advanced, weekday targets and sodium/sugar limits; no change.

**Data:** no migration. Recipe category/favorite, saved-meal favorite and the fiber preference use v12 columns. A backup round-trip test confirms they survive restore.

**Tests:** full vitest 3,393 passed, 4 skipped (192 files; 4 skipped). New: `nutrition.smartSearch` 38, `nutrition.dailyUse` 17, `nutrition.daySummary` 6. Typecheck clean. `e2e/journeys.cjs` `logMeal` now waits for "For N g" because the "N g = N g" line it used was removed on purpose (NU-20); the e2e journeys were not run.

**Verified in a simulated browser** (Chromium, 390×844 at 2× and 1440×900, light and dark): diary, calendar, recipes and plan views, the Home widget, search home, typo, amount and history rows, food screen prefill, saved meal scaling and item edit, restricted barcode screen, quick add, undo toasts. No console errors. Screenshots: `docs/screenshots/phase12/w4-*.png`. Not tested on a physical device.

**Known gaps**

- Custom foods by the piece with unknown weight are not supported (it would mean guessing grams).
- Short typos can correct to the wrong word ("chik" → "chip"); the banner shows what was searched.
- On short screens a toast can briefly cover the last search row.
- Photo logging is unchanged.
