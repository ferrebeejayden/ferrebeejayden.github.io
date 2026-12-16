# Forge 1.5.1 — Daily nutrition experience audit (UI / flows)

Scope: Nutrition tab, food search, bundled DB, Open Food Facts / USDA lookups, barcode, custom foods, servings/units, quick add, recipes, saved meals, copy/undo, meal sections, date navigation, meal plans, grocery, insights, weekly check-in UI, Home nutrition widget. Calorie/TDEE/macro methodology was NOT audited (other agent).

How it was tested: built 1.5.1 (`p12/dist-151`) served under `/forge/`, Playwright Chromium, iPhone 13 emulation (en-GB, metric) plus one desktop 1280x800 pass. Profiles: (a) fresh fat-loss beginner via real onboarding (F 34, 165 cm, 82 kg, target 72 kg, no training; plan 1,590 kcal); (b) fresh muscle-gain via onboarding (M 24, 180 cm, 70 kg, 4 sessions; plan 2,600 kcal); (c) mature profile restored from `e2e/seed.cjs` with `weeks: 104` (2,634 food entries over 2 years) plus 2,000 extra custom foods (300 recently used, 25 favourites) and the nutrition widget turned on. Search ranking was also run in Node over the real `assets/data/foods.json` (5,822 foods) with the app's own `foodSearch.ts`.

Everything lives in `$OUT = <scratch>/p12/audit/nutrition-ui/`:
scripts `h.cjs a2-tasks.cjs a3-scan.cjs a3b-scan.cjs a4-recipe.cjs a5-mature.cjs a7-muscle.cjs search-quality.cjs`; logs `*.log`, `search-quality.txt`, `search-quality-2.txt`; screenshots `shots/*.png` (written `S/<name>` below).

No P0 (broken flow / data loss of logged history / corrupted data) was found. Logged history is safe: entries snapshot nutrients, and editing a recipe left an already-logged 908 kcal entry unchanged (verified, `a4-recipe.log`).

---

## 1. Prioritised issues

| ID | Sev | Screen | Evidence (steps, numbers, screenshot) | Root cause (file:line) | Suggested fix | Effort |
|---|---|---|---|---|---|---|
| NU-1 | P1 | Food search | Misspellings return nothing: "chiken breast", "chicken brest", "bananna", "brocoli", "mozarella", "humus" = 0 hits (`search-quality.txt`, S/a04-search-chiken_breast.png). The empty state's main button is "Create this food", which steers people into making a duplicate "chiken breast" custom food with made-up numbers. | `src/core/nutrition/foodSearch.ts:274-279`: every query token must prefix/compound-match (`tokenMatch` returns 0 → `continue outer`); no edit-distance fallback. Empty state in `src/app/nutrition/search.tsx`. | When a query has 0 (or few) hits, run a second pass with edit distance 1–2 on tokens of length 4 or more, and show "Showing results for chicken breast". Put "Did you mean" above "Create this food". | M |
| NU-2 | P1 | Food search | Common abbreviations, UK names and quantity-style queries fail: "pb", "oj", "pbj", "pb sandwich" = 0; "yoghurt", "porridge", "beef mince", "minced beef", "wholemeal bread", "semi skimmed milk", "oat milk", "oats milk", "crisps"(→ candy), "coke", "latte", "spag bol" = 0 or wrong. "2 eggs" returns only "Egg custards, dry mix, prepared with 2% milk" (S/a04-search-2_eggs.png); "1 cup rice", "100g chicken", "2 slices bread" = 0. The app ships with en-GB locale support but the search only knows US SR Legacy wording. | `foodSearch.ts:28` (stop words only), `:258` (numeric tokens must match exactly unless last); no synonym or alias table; no quantity parser. | Add a small alias map (yoghurt→yogurt, mince→ground, porridge→oatmeal, wholemeal→whole wheat, semi skimmed→2%, crisps→potato chips, pb→peanut butter, oj→orange juice, coke→cola…). Remove leading `<number> [unit]` from the query, search the rest, and pre-fill amount/unit on the food detail (or the quick-log). | M |
| NU-3 | P1 | Search → Recent | One-tap "+" on a Recent row logs the food's default serving, not what you last ate. Logged "Chicken rice bowl" as 750 g (908 kcal); the Recent row then offers "1 serving · 514 kcal" and + logs 514 (S/a49-search-recent-after-recipe.png, `a4-recipe.log`). Repeating your usual portion, the most common action, needs 4 taps + 1 field instead of 1. | `src/app/nutrition/search.tsx:84-89` `quickLog` uses `portionOf(f)` → `defaultPortion` (`src/features/nutrition/components.tsx:332-336`, `src/core/nutrition/servings.ts:251-254`). The last amount is never stored on `foods`. | Store `last_quantity`/`last_unit` on the food in `recordFoodUse` (`src/db/repos/nutrition/common.ts:228-230`) and use it for Recent rows and quick-log; show "Last time: 750 g". | S |
| NU-4 | P1 | Insights | 7-day "Avg calories 1,760" includes today's half-logged day (924 kcal at time of test). Without today it is 1,900 (computed from the restored backup). "On target 0 of 7 days" also counts today as a miss. The "Day fully logged" switch, which the owner wants to separate incomplete logging from low intake, is ignored. 30/90-day views have the same issue (S/a54-insights-7.png, `a5-mature.log`). The weekly check-in correctly uses only completed days (Dec 2–15), so the two screens disagree. | `src/app/nutrition/insights.tsx:38-41` (`to = today()`); `src/features/nutrition/analytics.ts:21-36`; `src/core/nutrition/adherence.ts:81-86` (`entries > 0` is the only test). `COMPLETE_DAYS_TABLE` is only a `useLive` dependency (`insights.tsx:41`), never read. | Leave today out of averages and adherence (show it separately as "so far today"). When any day is marked complete, judge adherence on complete days only and show "N days not marked complete". | S |
| NU-5 | P1 | Search provenance | Bundled USDA rows have no source badge in lists, only "Raw"/"Cooked" (S/a04-search-chicken_breast.png). Branded SR items such as "Chicken breast, fat-free, mesquite flavor, sliced" look the same as generic ones. OFF products are labelled "Scanned" in lists, which does not say "community data". The food detail does explain the source (good), but the list, where people choose, does not separate a reference value, a manufacturer label, crowd data and user-created data. | `src/features/nutrition/components.tsx:326-329` (`SourceBadge` returns only state for `usda`); `src/db/repos/nutrition/common.ts:17-23` (`FOOD_SOURCE_LABELS`, `off: 'Scanned'`). | Always show a provenance chip: "USDA reference", "Community (OFF)", "Mine", "Recipe", "USDA branded (FDC)", and keep the Raw/Cooked chip as a second chip. Add a one-line legend in the search screen's info. | S |
| NU-6 | P2 | Nutrition tab (iPhone 13) | Above the fold: date, summary card, check-in banner and 4-button action bar. Only the Breakfast header and first entry are visible. Lunch, Dinner, Snacks and their + buttons need a scroll (S/a51-nutrition.png; "Food diary" header at about 72% of the viewport). Desktop two-column layout is fine (S/a61-nutrition.png). | `src/app/(tabs)/nutrition.tsx:100-112` (check-in banner inside summary), `:115-132` (action bar), diary after them. | On phones, collapse the summary to one row (kcal left + P/C/F mini bars) once anything is logged and the user scrolls. Move the check-in banner below the diary, or make it a dismissible chip. | M |
| NU-7 | P2 | Home | Nutrition widget is hidden by default for every goal, fat-loss and muscle-gain included. Neither onboarding profile had any calorie info on Home (S/a01b-home-tall.png, S/a70-home-muscle.png). When enabled, its ring shows eaten / target ("924 / 2,300 kcal") while the Nutrition tab ring shows remaining ("1,376 kcal left"). The same visual means opposite numbers (S/a50-home.png vs S/a51-nutrition.png). The Home card has no fiber and no warning colour on the ring when over. | `src/db/repos/settings.ts:120` (`nutrition` `visible: false`); `src/features/home/widgets/NutritionWidget.tsx:110-117` vs `src/features/nutrition/components.tsx:132`. | Turn the widget on by default when the goal is fat loss, muscle building or recomposition (or offer it at the end of onboarding). Use one ring meaning everywhere: centre = left, sub = eaten/target. | S |
| NU-8 | P2 | Nutrition tab / Home | Two conflicting target suggestions are shown at the same time on the mature profile. Home: "Review your targets — about 1,850 kcal and 108 g protein (you have 2,300 kcal and 170 g)". Nutrition tab: "Weekly check-in ready", which recommends 2,300 → 2,150 kcal (S/a50-home.png, S/a55-checkin.png). The maths is another agent's job; the UX problem is two cards competing for the same decision. | `src/features/app/HomeNotices.tsx`, `src/features/nutrition/targetsUi.tsx` vs `src/features/nutrition/checkin.ts:169-178`. | Show only one pending target change at a time (the check-in should take priority). Suppress the Home review card while a check-in is pending or due. | S |
| NU-9 | P2 | Saved meals | No whole-meal quantity scaling (no "x 1.5" or "half"), no way to edit an item's amount, and quick-add entries are silently dropped when saving ("1 quick-add entry skipped" toast). Removing an item is one tap with no confirm and no undo. | `src/app/nutrition/saved-meals.tsx:104` (remove item), `src/db/repos/nutrition/savedMeals.ts:76-88` (skips quick adds), no scale parameter in `logSavedMeal(id, date, meal)` (`savedMeals.ts:116`). | Add a portion stepper (0.5x–3x) on the log action and tap-to-edit amounts. Keep quick adds as fixed-nutrient items. Add undo to item removal. | M |
| NU-10 | P2 | Recents / Frequent | No "Frequent" list. `use_count` is stored and incremented but never used for ranking or a tab. Recents are ordered only by time (`last_used_at`). | `src/db/repos/nutrition/common.ts:228-230` (written); `src/db/repos/nutrition/foods.ts:147` (Recent = `last_used_at DESC`); `foodSearch.ts` uses only `recentIds`. | Add a "Frequent" section (top `use_count` in the last 30 days) to the empty search, or merge it into Recent. Optionally offer meal-aware suggestions ("you usually have X at breakfast"). | S |
| NU-11 | P2 | Date navigation | Only previous/next arrows. Reaching last week took 7 taps (`a5-mature.log`). No calendar or jump-to-date. "Back to today" is a hidden tap on the title (the label only says it to screen readers). The date is local state, so after midnight a tab left open stays on yesterday. | `src/features/nutrition/components.tsx:48-74` (`DateSwitcher`); `src/app/(tabs)/nutrition.tsx:37` (`useState(today())`). | Tap the title to open a week strip or calendar sheet. Show a visible "Today" pill when not on today. Re-sync to today on focus when the day changed. | S |
| NU-12 | P2 | Grocery list | Quantities are the planned cooked weights, not purchase amounts: "Potatoes ≈ 11.5 cup · 1.75 kg" (boiled potatoes in cups), "Salmon fillet 1.26 kg" from cooked salmon. No raw/cooked conversion, no package sizes, no pantry ("I already have this"), and cost shows "0.00" with no currency symbol. Prices and budget are user-entered (good, nothing invented). | `src/core/nutrition/grocery.ts:105-117` (`groceryQuantityLabel` uses the cooked food's first household serving); no cooked→raw factor anywhere in `grocery.ts`/`plans.ts`. | Map cooked reference foods to their raw counterpart (SR has both) or apply yield factors, then show "buy ≈ 2.2 kg raw". Add optional package size per item and a pantry flag that excludes items. Show the user's currency symbol. | M |
| NU-13 | P2 | Meal planning | Plans are fully manual (1–28 days, templates, copy day, log a day). There is no generator: no budget, meals/day, cooking skill, time, restrictions/allergy exclusions, dislikes, protein preferences, diet pattern, people count, leftovers or "replace this meal". | `src/app/nutrition/plans.tsx:76-84` (create sheet: name, days, template); `src/app/nutrition/plan/[id].tsx` (manual add/copy). | Out of scope for a quick fix. If built, start with "fill a day from my recipes/saved meals within kcal and protein targets, excluding tagged allergens" and say "excludes ingredients you tagged", never "allergen-safe". | L |
| NU-14 | P2 | Weekly check-in | Only weight trend vs intake. No subjective questions (hunger, energy, training performance, recovery, sustainability, goal change), so a recommendation can't be held back when the user is starving or under-recovering. The "Weekly check-in ready" banner can't be dismissed or turned off on the tab (only the reminder notification can). | `src/app/nutrition/checkin.tsx` (233 lines, no question inputs); `src/app/(tabs)/nutrition.tsx:100-112`; `src/features/nutrition/checkin.ts:169-178`. | Add 4–6 one-tap 1–5 questions before the recommendation, store them with the check-in, and let them soften or hold the change. Add a "Hide check-in prompts" switch in Nutrition settings. | M |
| NU-15 | P2 | Insights | No meal-distribution view (kcal/protein by meal). No logging-consistency trend beyond "Days logged N of M". | `src/app/nutrition/insights.tsx` sections: Calories, Average macros, Adherence, Weight trend, Weekly averages. | Add a stacked bar by meal slot and a "logged / complete / missing" day strip. | M |
| NU-16 | P2 | Undo coverage | Undo exists for entry delete, meal clear, copy, quick log and saved-meal log (good). There is no undo for removing a saved-meal item (one tap, no confirm) or a grocery item (one tap, no confirm). Deleting a custom food, recipe or saved meal has a confirm but no undo. | `src/app/nutrition/saved-meals.tsx:104`; `src/app/nutrition/grocery.tsx:86`; `src/app/nutrition/custom.tsx:41`. | Use the same `toast(…, {label:'Undo'})` + soft-delete restore pattern used for entries. | S |
| NU-17 | P2 | Toasts | Toasts survive navigation and cover primary buttons: "Added … to Breakfast · Undo" sits over "Save food" on Create food (S/a14b-create-food-tall.png) and over list rows (S/a21-search-recent-popular-after-logging.png). Logging to a past day says "Added … to Breakfast" without the day. The food name is cut at the first comma ("Added 1 medium (7" to 7-7/8" long) Bananas"). | `src/app/nutrition/search.tsx:89` (message), toast host in `src/ui/toastStore.ts:46`. | Dismiss or move toasts on route change, or raise them above the footer. Include the day when it isn't today ("…to Breakfast, yesterday"). Use a shorter display name and portion. | S |
| NU-18 | P2 | Recipes | Edit, duplicate, delete, method/notes, contains-tags, cooked weight and log by weight all work. Missing: favourite on the recipe list (only via the star on the food detail), categories (breakfast/batch/snack), an optional local photo, and "Log a serving" is the only menu log action (no "log by weight" shortcut). | `src/app/nutrition/recipe/[id].tsx:298-317` (menu); `src/app/nutrition/recipes.tsx:39-47`. | Add a star and a category chip on the list. In the menu, add "Log an amount…" that opens the food detail with the g unit selected. Photo is optional (local blob). | M |
| NU-19 | P3 | Fiber | The fiber bar is always shown (summary card, insights); there is no toggle for people who don't track it. | `src/features/nutrition/components.tsx:110`. | Add a "Show fiber" switch in Nutrition settings (default on). | S |
| NU-20 | P3 | Food detail | Redundant caption "40 g = 40 g" (also "750 g = 750 g") when the unit is g (S/a45-recipe-750g.png, S/a13-food-detail-oats.png). | `src/app/nutrition/food/[id].tsx:194-197`. | Hide the caption when the unit is g. | S |
| NU-21 | P3 | Diary rows | A quick-add without macros shows "Quick add · P 0 · C 0 · F 0" next to an "Est." badge (S/a11-after-quickadd.png). This looks like zero protein rather than "not entered". | `src/features/nutrition/components.tsx:43` and entry subtitle macro line. | Omit macros that were not entered ("Quick add · 500 kcal"). | S |
| NU-22 | P3 | Barcode | A GS1 restricted-circulation code (in-store/weighed items, prefix 20–29, e.g. 2000000000015) was looked up on OFF and matched an unrelated Bulgarian milk ("Прясно мляко 3%"), with no warning (`a3-scan.log`). Only the checksum is validated. | `src/core/nutrition/foodApis.ts:31-45` (`cleanBarcode`/checksum only); `src/app/nutrition/scan.tsx:108`. | For 02x/20–29 prefixes, skip OFF and say "Store-printed label — enter it from the label". | S |
| NU-23 | P3 | Custom food | The serving size field is grams only. For a drink you can't enter "250 ml"; the app infers ml for liquids by assuming 1 g/ml (it does say "assumes 1 g per ml — weigh it for accuracy", which is honest). | `src/features/nutrition/FoodForm.tsx:75` (`Size`); `src/core/nutrition/servings.ts:141-144`. | Allow g or ml for the serving size and store density when both are known. | S |

Not counted as issues (checked): the camera preview with a fake device looked mirrored in Chromium (S/a39-scan-granted-fake-camera.png). This needs a real-device check before it's treated as a bug.

---

## 2. Tap counts (iPhone 13, from the Nutrition tab, verified with Playwright unless marked "code")

| Task | Path | Taps | Typed fields |
|---|---|---|---|
| Log a food eaten yesterday again, same amount | Previous day → long-press entry → "Copy to today" (+1 tap on title to return) | 3 (+1) | 0 | 
| …same, via search (looks shorter) | Search food → + on Recent row | 2 | 0, but logs the default serving, not yesterday's amount (NU-3) |
| …same amount via search | Search food → tap row → unit → amount → Add | 4 | 1 |
| Copy yesterday's whole lunch | Lunch ••• → Copy from yesterday | 2 | 0 |
| Copy all of yesterday | "Copy yesterday" (confirm only if today has entries) | 1–2 | 0 |
| Log a saved meal | Saved meals → + | 2 | 0 |
| Save a meal for later | Meal ••• → Save as a meal → Save | 3 | 0 (default name "Breakfast · Wed, Dec 16") |
| Quick-add 500 kcal | Quick add → kcal → Add to <meal> | 2 | 1 |
| Search and log default portion | Search food → type → + | 2 | 1 (stays on search, Undo toast) |
| Search, log custom grams | Search food → type → row → g → amount → Add | 4 | 2 |
| Scan/enter barcode, product new to the device (OFF) | Scan → type code → Look up → Save & continue → Add | 4 | 1 (camera replaces typing) |
| Enter a barcode already on the device | Scan → type → Look up → Add | 3 | 1 |
| Barcode not on OFF | Scan → type → Look up → Enter from label → (barcode pre-filled) … Save | 4+ | label fields |
| Create a custom food and log it | Search food → Create food → Save food → Add | 4 | 8 (name, brand, serving, size, kcal, P, C, F) |
| Create a recipe (2 ingredients by weight, 4 servings, cooked weight) | Recipes → New → add ingredient x2 (search, row, g, amount, Add to recipe) → Save | 11 | 7 |
| Log half a recipe by cooked weight (750 of 1,500 g) | Search food → type → recipe → g → 750 → Add → Close | 5 | 2 |
| Delete an entry | Long-press → Delete (Undo toast) | 2 | 0 |
| Go to a day last week | Previous day x7 | 7 | 0 |

Performance (mature profile, 2,000 custom + 5,822 bundled foods): each search keystroke updated in about 95–135 ms (fill to rows painted, including Playwright overhead). There were no long tasks over 50 ms while typing 14 characters. Ranking alone takes 2–3 ms a query in Node. Restoring 2 years of data took about 7 s.

---

## 3. What works well

- Fast core logging: quick add, one-tap + with Undo, per-meal + and ••• (add, quick add, saved meal, copy from yesterday, copy to tomorrow/today, save as meal, clear with Undo), long-press entry sheet (move, edit, copy, delete with Undo). The search screen has a meal chip row and stays open for multi-logging.
- Logged history is protected: entries snapshot nutrients. Editing a recipe after logging left the 908 kcal entry unchanged. Recipe screen states "Changing an ingredient food later updates this recipe for future logs only".
- Recipes: cooked weight gives "1 serving · 375 g" and "Whole recipe (4 servings) · 1500 g" units plus g/oz, so logging by weight is exact (750 g = 908 kcal = half of 1,815). Includes duplicate, discard-changes guard, method, notes and contains-tags.
- Barcode handling is thorough: permission prompt, denied state with iPhone-specific instructions, unsupported browser, offline ("foods you scanned before still work"), not-found with pre-filled barcode, invalid checksum hint. Manual entry is always visible. OFF results go through a "Check & save" form that warns "community data can contain mistakes" and lists missing nutrients.
- Honest data language throughout: "Calories and nutrients are estimates", the 1 g/ml approximation is labelled, the raw/cooked hint appears on food detail, USDA SR Legacy + CC-BY attribution, budget and prices are only user-entered, and diet findings never claim a food is safe.
- Search is fast and handles plurals, prefixes and compounds ("greek yog" works, "mac and cheese" works), and boosts recents and favourites.
- Meal sections are customisable (rename, reorder, add custom like Pre-workout; the four standard ones can't be removed).
- Desktop layout puts the diary left and summary/tools right. `measure()` found no overflow, small targets, contrast or truncation problems on the Nutrition tab (iPhone 13 and 1280x800).
- Insights and check-in explain their rules in plain language. Neither shames the user: no red failure language, and unlogged days are "left out rather than counted as misses".

---

## 4. Owner goals: exists / partial / missing

| Goal | Status | Where / notes |
|---|---|---|
| Very easy to log several times a day | Partial | Fast paths exist (tap counts above). Held back by NU-1/2/3 (search misses, default-portion quick log) and NU-6 (diary below the fold). |
| Top: kcal consumed / target / remaining | Exists | `components.tsx:116-179` DaySummary (ring = left, Eaten, Target). |
| P/C/F vs target, fiber if enabled | Partial | Bars exist (`components.tsx:105-110`); fiber always on, no toggle (NU-19). |
| Clean hierarchy | Partial | Good on desktop; on phones the banner and action bar push the diary down (NU-6). |
| Customisable meal sections incl. pre/post-workout/custom | Exists | `src/app/nutrition/settings.tsx` Meals; `src/db/repos/nutrition/slots.ts`. |
| Fast Add per section | Exists | MealCard + and ••• (`nutrition.tsx:137-150`). |
| Simple date change | Partial | Arrows only, no picker (NU-11). |
| Recents | Partial | Recent tab and "Recent & popular"; quick log ignores last amount (NU-3). |
| Frequent | Missing | `use_count` unused (NU-10). |
| Favourites | Exists | Star on food detail, Favorites tab (`foods.ts` `toggleFavorite`). |
| Saved meals | Partial | Save/log/rename/delete; no scaling or amount edit (NU-9). |
| Recipes in search/log | Exists | Recipe foods appear in search with a "Recipe" badge. |
| Barcode | Exists | `src/app/nutrition/scan.tsx`. |
| Quick calorie entry | Exists | `src/app/nutrition/quick-add.tsx`. |
| Custom foods | Exists | `src/features/nutrition/FoodForm.tsx` (name, brand, barcode, serving, kcal, P/C/F, fiber, sugar, sat fat, sodium, more servings, contains); serving size grams only (NU-23). |
| Copy previous meal / day | Exists | Meal ••• "Copy from yesterday", header "Copy yesterday" (`nutrition.tsx:61-74, 243-252`). |
| Undo deletes | Partial | Entries/meals yes; saved-meal items, grocery items, foods/recipes no (NU-16). |
| Few screens | Exists | Most logging takes 1–2 screens. |
| Search: partial names | Exists | Prefix matching (`foodSearch.ts`). |
| Search: abbreviations, misspellings, synonyms | Missing | NU-1, NU-2. |
| Search: brands | Partial | Only SR brand rows (e.g. CHEERIOS, BIG MAC) and own/scanned foods; no OFF text search; USDA branded only with own key. |
| Search: generic names | Partial | US wording only (NU-2). |
| Search: serving descriptions ("2 eggs") | Missing | NU-2. |
| Provenance clearly shown, external not implied accurate | Partial | Detail notes are good (`food/[id].tsx:24-30`); list badges missing for USDA (NU-5). |
| Units g, oz, ml, cups, tbsp, pieces, custom | Exists | `servings.ts:183-210` (`unitOptions`); volume only for liquids or foods with a volume serving; approximation labelled. |
| Volume↔mass only with valid conversion | Exists (with labelled approximation) | `servings.ts:131-144`. |
| Raw vs cooked explained | Partial | `cookStateHint` notice on detail, Raw/Cooked chips; grocery ignores it (NU-12). |
| Quick macro logging | Exists | Quick add takes P/C/F/fiber. |
| Barcode: permission / failure / manual / unsupported | Exists | Verified all four states (S/a30, a33, a35, a36, a37, a38). |
| Recipes: ingredients, servings, cooked weight, log serving or weight, duplicate, edit, instructions | Exists | `recipe/[id].tsx`. |
| Recipes: favourite, categorise, photo | Partial / Missing | Favourite only via food detail star; no categories or photo (NU-18). |
| Editing recipe doesn't change history | Exists | Verified. |
| Saved meals with whole-meal scaling | Missing | NU-9. |
| Meal plan generator with budget, skill, time, restrictions, allergies, dislikes, protein prefs, diet, people | Missing | NU-13 (manual plans exist). |
| Generate day/week, replace meal, servings, leftovers | Partial | Manual days, copy day, servings per item; no generate/replace/leftovers. |
| Save plans | Exists | Plans + templates + duplicate. |
| Consolidated grocery list | Exists | Rebuild keeps checks and prices. |
| User-entered prices, package sizes | Partial | Prices and budget yes; package sizes no (NU-12). |
| Pantry | Missing | NU-12. |
| Analytics: daily/weekly averages | Exists (with today bias) | NU-4. |
| Protein & macro adherence | Exists | `adherence.ts`. |
| Logging consistency (incomplete vs low intake) | Partial | "Day fully logged" exists but insights ignore it (NU-4). |
| Meal distribution | Missing | NU-15. |
| Weekly check-in subjective questions | Missing | NU-14. |
| No shaming | Exists | Neutral wording throughout. |
| Coaching/reminders can be disabled | Partial | Meal and check-in notifications have switches (`settings.ts` `DEFAULT_NOTIFICATIONS`, meals off by default); the check-in banner and Home target-review card can't be turned off (NU-8, NU-14). |
| Home widget consistent with Nutrition tab | Partial | Same numbers, opposite ring meaning, hidden by default (NU-7). |

---

## 5. Relevant existing tests

Unit (vitest, `tests/`):
- `foods.test.ts` (26): bundled DB decoding, nutrient sanity, servings, popular staples, search (tokenise/stem, every token must match, "chicken breast"/"egg" ranking, plurals/compounds, prefix typing, recents, <50 ms). No typo, synonym or quantity cases. The "every token must match" test locks in the NU-1 behaviour.
- `nutrition.search.test.ts` (5): cached search pools, recents/favourites ranking, "My foods" beyond 2,000.
- `nutrition.repo.test.ts` (16): logging snapshots, "editing a food never changes past entries", move/units, quick add, copy meal/day, per-meal totals, recipes (cooked per-100 g, recompute on ingredient edit), saved meals (skip quick adds), plans and grocery aggregation, adherence, check-ins.
- `nutrition.servings.test.ts` (9): servingVolumeMl, liquid detection, USDA portion weights, raw vs cooked.
- `nutrition.core.test.ts` (20): servings, recipe nutrition, grocery aggregation, adherence, online parsers.
- `nutrition.online.test.ts` (16): OFF lookup, USDA own key/server, food-search function.
- `nutrition.scanner.test.ts` (5): zxing WASM, detector choice.
- `nutrition.diet.test.ts` (23): verified vs guessed diet findings, OFF data, dishes.
- `nutrition.calc.test.ts`, `nutrition.test.ts`, `nutritionAudit.test.ts`: methodology (out of scope here).

E2E (`e2e/`):
- `journeys.cjs` `logMeal` (L690) / `nutritionEaten` (L747): search and quick-add logging, weekly check-in journey (#11).
- `prod.cjs` (L303, L470–L595, L680, L739): deep links to `nutrition/search?date=…`, scan route.
- `perf.cjs` (L307, L599): Nutrition tab load mark.
- `usability-journeys.cjs`, `ui-audit.cjs`, `tab-shots.cjs`: generic screen checks.

Gaps: no tests for insights excluding partial days, last-portion quick log, misspelling/synonym search, grocery raw/cooked amounts, saved-meal scaling, or Home/Nutrition ring consistency.
