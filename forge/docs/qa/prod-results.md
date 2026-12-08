# Production checks (live site)

`e2e/prod.cjs` tests **https://ferrebeejayden.github.io/forge/** as GitHub Pages serves it,
not a local build. All browser checks run in Chromium with iPhone 13 and Pixel 7 emulation
on Linux, through this environment's network proxy. **None of this is a test on a physical
phone or in Safari**; those checks are in [../11-DEVICE-TESTING.md](../11-DEVICE-TESTING.md).

How to re-run: `node e2e/prod.cjs` (fresh visitor). Before a deploy, `--keep DIR` saves the
two browser profiles with their data; after the deploy, `--after-update DIR` reopens them.

## Summary (8 December 2026): 1.3.0

| Run | Site | Result |
|---|---|---|
| The two phone profiles saved on 1.2.0 (a workout with 2 sets, a food entry and 16 oz of water) reopened after 1.3.0 was deployed: update offered, Restart, data checked | 1.3.0, build `20261208.170305-64c3751` | 18 of 18 passed |
| A 1.2.0 profile with the Light theme and a rearranged Home (`e2e/upgrade.cjs --verify`) | same | 5 of 5 passed: look, lime accent, Habits-first Home and every row kept |
| Fresh visitor on the new version | same | 42 of 42 passed |

This update moved the saved data from format v8 to v9 (migration 9). Both phone profiles kept
their workout, sets, food entry and water, Home showed "What's new in Forge 1.3.0" once, and
Profile showed the new version. First load for a fresh visitor: Welcome visible in 1,468 ms
(iPhone 13 emulation) and 1,303 ms (Pixel 7 emulation). The automatic "pages build and
deployment" run for the release commit was cancelled by the Pages guard before it published.
Details: [phase9.1.md](phase9.1.md), section 14.

## Summary (7 December 2026): 1.2.0

| Run | Site | Result |
|---|---|---|
| The two phone profiles saved on 1.1.0 (a workout with 2 sets, a food entry and 16 oz of water) reopened after 1.2.0 was deployed: update offered, Restart, data checked | 1.2.0, build `20261207.220221-2832c84` | 18 of 18 passed |
| Fresh visitor on the new version | 1.2.0, build `20261207.220221-2832c84` | 42 of 42 passed |

This update also moved the saved data from format v7 to v8 (the Phase 9 migration). Both
profiles kept their workout, sets, food entry and water, Home showed "What's new in Forge 1.2.0"
once, and Profile showed the new version. First load for a fresh visitor: Welcome screen visible
in 1,405 ms (iPhone 13 emulation) and 1,395 ms (Pixel 7 emulation), through this environment's proxy.

Before the deploy, GitHub's automatic "pages build and deployment" run for the release commit
was cancelled before it published (by the Pages guard workflow), so raw source never reached
the site; the static checks above confirm that no source, docs or config paths are served and
the portfolio page is byte-identical.

## Update on the live site: 1.1.0 → 1.2.0 with existing data

- URL: https://ferrebeejayden.github.io/forge/
- Started: 2026-12-07T22:04:16.267Z (UTC)
- Site version: 1.2.0; previous build 20261205.163532-cda779b
- Build: 20261207.220221-2832c84
- Result: **18 of 18 passed**
- Environment: Chromium phone emulation on Linux, through the session proxy. Not Safari/WebKit and not a physical phone.


**Static (HTTP)**

| | Check | Result |
|---|---|---|
| ✓ | app shell: HTTPS, 200, build stamp, CSP and phone meta tags | build 20261207.220221-2832c84; cache-control max-age=600; connect-src 'self' https://world.openfoodfacts.org https://api.nal.usda.gov |
| ✓ | manifest: standalone, scope and start_url under the app, PNG icons match their declared sizes, SVG icon valid | "Forge", standalone, scope /forge/, icons 192, 512, 192 maskable, 512 maskable, svg, apple-touch-icon 200 |
| ✓ | service worker: same build as the page; every precached file served with the expected SHA-256 and size | 119 files, 8.37 MB, all match |
| ✓ | no development-only URLs, placeholder keys or source maps in the shipped files | 88 text files scanned |
| ✓ | deep links: /forge redirects, unknown app paths get the 404 hand-off, other paths a plain 404 | /forge → 301 https://ferrebeejayden.github.io/forge/; deep link → 404.html with hand-off; other paths → plain 404 |
| ✓ | no app source, docs or config published | 8 source/config paths → 404 |
| ✓ | portfolio root unchanged (byte-identical to the repository index.html) | HTTP 200, 16764 bytes, identical |
| ✓ | version.json names the same build (and the release version) | version 1.2.0, build 20261207.220221-2832c84, commit 2832c84 |

**iPhone 13 profile, after the update**

| | Check | Result |
|---|---|---|
| ✓ | reopening keeps the installed version and offers "Update ready" | still 20261205.163532-cda779b; pill shown for 20261207.220221-2832c84 |
| ✓ | Restart switches to the new build | page and service worker on 20261207.220221-2832c84; old cache still present |
| ✓ | every workout, food and water entry is still there | Water 16 oz, Manual · Goal 100 oz; 1 workout, 2 sets, 1 food entries, same as before the update |
| ✓ | after the update: Home says what is new once, Profile shows the new version | "What's new in Forge 1.2.0" shown, dismissed, stays dismissed; Profile: Forge 1.2.0 · build 20261207.220221-2832c84 |
| ✓ | no console errors or failed requests | none |

**Pixel 7 profile, after the update**

| | Check | Result |
|---|---|---|
| ✓ | reopening keeps the installed version and offers "Update ready" | still 20261205.163532-cda779b; pill shown for 20261207.220221-2832c84 |
| ✓ | Restart switches to the new build | page and service worker on 20261207.220221-2832c84; old cache still present |
| ✓ | every workout, food and water entry is still there | Water 16 oz, Manual · Goal 100 oz; 1 workout, 2 sets, 1 food entries, same as before the update |
| ✓ | after the update: Home says what is new once, Profile shows the new version | "What's new in Forge 1.2.0" shown, dismissed, stays dismissed; Profile: Forge 1.2.0 · build 20261207.220221-2832c84 |
| ✓ | no console errors or failed requests | none |

## Live site, fresh visitor (1.2.0)

- URL: https://ferrebeejayden.github.io/forge/
- Started: 2026-12-07T22:04:50.464Z (UTC)
- Site version: 1.2.0
- Build: 20261207.220221-2832c84
- Result: **42 of 42 passed**
- Environment: Chromium phone emulation on Linux, through the session proxy. Not Safari/WebKit and not a physical phone.


**Static (HTTP)**

| | Check | Result |
|---|---|---|
| ✓ | app shell: HTTPS, 200, build stamp, CSP and phone meta tags | build 20261207.220221-2832c84; cache-control max-age=600; connect-src 'self' https://world.openfoodfacts.org https://api.nal.usda.gov |
| ✓ | manifest: standalone, scope and start_url under the app, PNG icons match their declared sizes, SVG icon valid | "Forge", standalone, scope /forge/, icons 192, 512, 192 maskable, 512 maskable, svg, apple-touch-icon 200 |
| ✓ | service worker: same build as the page; every precached file served with the expected SHA-256 and size | 119 files, 8.37 MB, all match |
| ✓ | no development-only URLs, placeholder keys or source maps in the shipped files | 88 text files scanned |
| ✓ | deep links: /forge redirects, unknown app paths get the 404 hand-off, other paths a plain 404 | /forge → 301 https://ferrebeejayden.github.io/forge/; deep link → 404.html with hand-off; other paths → plain 404 |
| ✓ | no app source, docs or config published | 8 source/config paths → 404 |
| ✓ | portfolio root unchanged (byte-identical to the repository index.html) | HTTP 200, 16764 bytes, identical |
| ✓ | version.json names the same build (and the release version) | version 1.2.0, build 20261207.220221-2832c84, commit 2832c84 |

**iPhone 13 profile**

| | Check | Result |
|---|---|---|
| ✓ | first load: Welcome screen, no errors | Welcome visible 1405 ms after navigation (FCP 660 ms), cold cache over the network |
| ✓ | service worker: active, controls the app, whole app precached | build 20261207.220221-2832c84, scope https://ferrebeejayden.github.io/forge/, 119 files in forge-precache-20261207.220221-2832c84 |
| ✓ | installable (Chromium criteria): manifest parsed, no installability errors | no errors (iPhone itself uses Share → Add to Home Screen, checked on the device) |
| ✓ | onboarding completes and Home shows the plan | Nutrition: 0 of 3050 calories; no "What's new" or backup reminder for a new install |
| ✓ | Profile shows the version and build | Forge 1.2.0 · build 20261207.220221-2832c84 |
| ✓ | mobile viewport: no sideways scrolling on any tab | 390×664: Home, Training, Nutrition, Health, Profile fit |
| ✓ | deep link opens the right screen inside the installed app | /forge/nutrition/search?date=2026-12-07 → food search; /forge/progress → Progress |
| ✓ | workout: start, add an exercise, log a set; rest timer counts down | Bench Press 135 lb × 8 ticked; rest 150s → 147s three seconds later; set 2 typed (135 × 7), not ticked |
| ✓ | food: bundled database search and logging | "banana": 28 results; Bananas, raw logged |
| ✓ | food: barcode lookup on Open Food Facts (typed barcode) | 3017620422003 found (only the barcode number is sent) |
| ✓ | water: add a glass from Home | Water 0 oz, Goal 100 oz → Water 8 oz, Manual · Goal 100 oz |
| ✓ | data kept after closing and relaunching the browser | workout in progress (1/3 sets, set 2 still 135 × 7), banana and Water 8 oz, Manual · Goal 100 oz all there |
| ✓ | offline: app opens, every tab works, a change made offline is kept | network off: all 5 tabs open; water Water 8 oz, Manual · Goal 100 oz → Water 16 oz, Manual · Goal 100 oz, kept after an offline reload |
| ✓ | finish the workout; it appears in history | 2 sets logged; summary shown; nothing left in progress |
| ✓ | backup: Full backup (JSON) downloads with the workout, food and water | forge-backup-2026-12-07.json (8 KB): 1 workout, 2 sets, 1 food entries |
| ✓ | restore: a fresh browser profile restores the backup from the Welcome screen | Home: Water 16 oz, Manual · Goal 100 oz; banana in today's food log |
| ✓ | no console errors or failed requests during the run | none |

**Pixel 7 profile**

| | Check | Result |
|---|---|---|
| ✓ | first load: Welcome screen, no errors | Welcome visible 1395 ms after navigation (FCP 560 ms), cold cache over the network |
| ✓ | service worker: active, controls the app, whole app precached | build 20261207.220221-2832c84, scope https://ferrebeejayden.github.io/forge/, 119 files in forge-precache-20261207.220221-2832c84 |
| ✓ | installable (Chromium criteria): manifest parsed, no installability errors | no errors: Chrome can offer Install app |
| ✓ | onboarding completes and Home shows the plan | Nutrition: 0 of 3050 calories; no "What's new" or backup reminder for a new install |
| ✓ | Profile shows the version and build | Forge 1.2.0 · build 20261207.220221-2832c84 |
| ✓ | mobile viewport: no sideways scrolling on any tab | 412×839: Home, Training, Nutrition, Health, Profile fit |
| ✓ | deep link opens the right screen inside the installed app | /forge/nutrition/search?date=2026-12-07 → food search; /forge/progress → Progress |
| ✓ | workout: start, add an exercise, log a set; rest timer counts down | Bench Press 135 lb × 8 ticked; rest 150s → 147s three seconds later; set 2 typed (135 × 7), not ticked |
| ✓ | food: bundled database search and logging | "banana": 28 results; Bananas, raw logged |
| ✓ | food: barcode lookup on Open Food Facts (typed barcode) | 3017620422003 found (only the barcode number is sent) |
| ✓ | water: add a glass from Home | Water 0 oz, Goal 100 oz → Water 8 oz, Manual · Goal 100 oz |
| ✓ | data kept after closing and relaunching the browser | workout in progress (1/3 sets, set 2 still 135 × 7), banana and Water 8 oz, Manual · Goal 100 oz all there |
| ✓ | offline: app opens, every tab works, a change made offline is kept | network off: all 5 tabs open; water Water 8 oz, Manual · Goal 100 oz → Water 16 oz, Manual · Goal 100 oz, kept after an offline reload |
| ✓ | finish the workout; it appears in history | 2 sets logged; summary shown; nothing left in progress |
| ✓ | backup: Full backup (JSON) downloads with the workout, food and water | forge-backup-2026-12-07.json (8 KB): 1 workout, 2 sets, 1 food entries |
| ✓ | restore: a fresh browser profile restores the backup from the Welcome screen | Home: Water 16 oz, Manual · Goal 100 oz; banana in today's food log |
| ✓ | no console errors or failed requests during the run | none |

## Summary (5 December 2026): 1.0.0 and 1.1.0

| Run | Site | Result |
|---|---|---|
| First visit, then saved two phone profiles with a workout, sets, a food entry and water | 1.0.0, build `20261205.155323-ebd5cb6` | 39 of 39 passed |
| Same two profiles reopened after 1.1.0 was deployed: update offered, Restart, data checked | 1.1.0, build `20261205.163532-cda779b` | 18 of 18 passed |
| Fresh visitor on the new version | 1.1.0, build `20261205.163532-cda779b` | 42 of 42 passed |

The update check is the one that matters for "a new version keeps my data": both profiles
still had their workout (2 sets), food entry and 16 oz of water after the update, Home showed
"What's new in Forge 1.1.0" once, and Profile showed the new version.

## Update on the live site: 1.0.0 → 1.1.0 with existing data

- URL: https://ferrebeejayden.github.io/forge/
- Started: 2026-12-05T16:36:49.601Z (UTC)
- Site version: 1.1.0; previous build 20261205.155323-ebd5cb6
- Build: 20261205.163532-cda779b
- Result: **18 of 18 passed**
- Environment: Chromium phone emulation on Linux, through the session proxy. Not Safari/WebKit and not a physical phone.


**Static (HTTP)**

| | Check | Result |
|---|---|---|
| ✓ | app shell: HTTPS, 200, build stamp, CSP and phone meta tags | build 20261205.163532-cda779b; cache-control max-age=600; connect-src 'self' https://world.openfoodfacts.org https://api.nal.usda.gov |
| ✓ | manifest: standalone, scope and start_url under the app, PNG icons match their declared sizes, SVG icon valid | "Forge", standalone, scope /forge/, icons 192, 512, 192 maskable, 512 maskable, svg, apple-touch-icon 200 |
| ✓ | service worker: same build as the page; every precached file served with the expected SHA-256 and size | 114 files, 7.65 MB, all match |
| ✓ | no development-only URLs, placeholder keys or source maps in the shipped files | 83 text files scanned |
| ✓ | deep links: /forge redirects, unknown app paths get the 404 hand-off, other paths a plain 404 | /forge → 301 https://ferrebeejayden.github.io/forge/; deep link → 404.html with hand-off; other paths → plain 404 |
| ✓ | no app source, docs or config published | 8 source/config paths → 404 |
| ✓ | portfolio root unchanged (byte-identical to the repository index.html) | HTTP 200, 16764 bytes, identical |
| ✓ | version.json names the same build (and the release version) | version 1.1.0, build 20261205.163532-cda779b, commit cda779b |

**iPhone 13 profile, after the update**

| | Check | Result |
|---|---|---|
| ✓ | reopening keeps the installed version and offers "Update ready" | still 20261205.155323-ebd5cb6; pill shown for 20261205.163532-cda779b |
| ✓ | Restart switches to the new build | page and service worker on 20261205.163532-cda779b; old cache still present |
| ✓ | every workout, food and water entry is still there | Water 16 oz, Manual · Goal 100 oz; 1 workout, 2 sets, 1 food entries, same as before the update |
| ✓ | after the update: Home says what is new once, Profile shows the new version | "What's new in Forge 1.1.0" shown, dismissed, stays dismissed; Profile: Forge 1.1.0 · build 20261205.163532-cda779b |
| ✓ | no console errors or failed requests | none |

**Pixel 7 profile, after the update**

| | Check | Result |
|---|---|---|
| ✓ | reopening keeps the installed version and offers "Update ready" | still 20261205.155323-ebd5cb6; pill shown for 20261205.163532-cda779b |
| ✓ | Restart switches to the new build | page and service worker on 20261205.163532-cda779b; old cache still present |
| ✓ | every workout, food and water entry is still there | Water 16 oz, Manual · Goal 100 oz; 1 workout, 2 sets, 1 food entries, same as before the update |
| ✓ | after the update: Home says what is new once, Profile shows the new version | "What's new in Forge 1.1.0" shown, dismissed, stays dismissed; Profile: Forge 1.1.0 · build 20261205.163532-cda779b |
| ✓ | no console errors or failed requests | none |

## Live site, fresh visitor (1.1.0)

- URL: https://ferrebeejayden.github.io/forge/
- Started: 2026-12-05T16:37:17.485Z (UTC)
- Site version: 1.1.0
- Build: 20261205.163532-cda779b
- Result: **42 of 42 passed**
- Environment: Chromium phone emulation on Linux, through the session proxy. Not Safari/WebKit and not a physical phone.


**Static (HTTP)**

| | Check | Result |
|---|---|---|
| ✓ | app shell: HTTPS, 200, build stamp, CSP and phone meta tags | build 20261205.163532-cda779b; cache-control max-age=600; connect-src 'self' https://world.openfoodfacts.org https://api.nal.usda.gov |
| ✓ | manifest: standalone, scope and start_url under the app, PNG icons match their declared sizes, SVG icon valid | "Forge", standalone, scope /forge/, icons 192, 512, 192 maskable, 512 maskable, svg, apple-touch-icon 200 |
| ✓ | service worker: same build as the page; every precached file served with the expected SHA-256 and size | 114 files, 7.65 MB, all match |
| ✓ | no development-only URLs, placeholder keys or source maps in the shipped files | 83 text files scanned |
| ✓ | deep links: /forge redirects, unknown app paths get the 404 hand-off, other paths a plain 404 | /forge → 301 https://ferrebeejayden.github.io/forge/; deep link → 404.html with hand-off; other paths → plain 404 |
| ✓ | no app source, docs or config published | 8 source/config paths → 404 |
| ✓ | portfolio root unchanged (byte-identical to the repository index.html) | HTTP 200, 16764 bytes, identical |
| ✓ | version.json names the same build (and the release version) | version 1.1.0, build 20261205.163532-cda779b, commit cda779b |

**iPhone 13 profile**

| | Check | Result |
|---|---|---|
| ✓ | first load: Welcome screen, no errors | Welcome visible 1872 ms after navigation (FCP 964 ms), cold cache over the network |
| ✓ | service worker: active, controls the app, whole app precached | build 20261205.163532-cda779b, scope https://ferrebeejayden.github.io/forge/, 114 files in forge-precache-20261205.163532-cda779b |
| ✓ | installable (Chromium criteria): manifest parsed, no installability errors | no errors (iPhone itself uses Share → Add to Home Screen, checked on the device) |
| ✓ | onboarding completes and Home shows the plan | Nutrition: 0 of 2670 calories; no "What's new" or backup reminder for a new install |
| ✓ | Profile shows the version and build | Forge 1.1.0 · build 20261205.163532-cda779b |
| ✓ | mobile viewport: no sideways scrolling on any tab | 390×664: Home, Training, Nutrition, Health, Profile fit |
| ✓ | deep link opens the right screen inside the installed app | /forge/nutrition/search?date=2026-12-05 → food search; /forge/progress → Progress |
| ✓ | workout: start, add an exercise, log a set; rest timer counts down | Bench Press 135 lb × 8 ticked; rest 150s → 147s three seconds later; set 2 typed (135 × 7), not ticked |
| ✓ | food: bundled database search and logging | "banana": 28 results; Bananas, raw logged |
| ✓ | food: barcode lookup on Open Food Facts (typed barcode) | 3017620422003 found (only the barcode number is sent) |
| ✓ | water: add a glass from Home | Water 0 oz, Goal 100 oz → Water 8 oz, Manual · Goal 100 oz |
| ✓ | data kept after closing and relaunching the browser | workout in progress (1/3 sets, set 2 still 135 × 7), banana and Water 8 oz, Manual · Goal 100 oz all there |
| ✓ | offline: app opens, every tab works, a change made offline is kept | network off: all 5 tabs open; water Water 8 oz, Manual · Goal 100 oz → Water 16 oz, Manual · Goal 100 oz, kept after an offline reload |
| ✓ | finish the workout; it appears in history | 2 sets logged; summary shown; nothing left in progress |
| ✓ | backup: Full backup (JSON) downloads with the workout, food and water | forge-backup-2026-12-05.json (8 KB): 1 workout, 2 sets, 1 food entries |
| ✓ | restore: a fresh browser profile restores the backup from the Welcome screen | Home: Water 16 oz, Manual · Goal 100 oz; banana in today's food log |
| ✓ | no console errors or failed requests during the run | none |

**Pixel 7 profile**

| | Check | Result |
|---|---|---|
| ✓ | first load: Welcome screen, no errors | Welcome visible 1496 ms after navigation (FCP 592 ms), cold cache over the network |
| ✓ | service worker: active, controls the app, whole app precached | build 20261205.163532-cda779b, scope https://ferrebeejayden.github.io/forge/, 114 files in forge-precache-20261205.163532-cda779b |
| ✓ | installable (Chromium criteria): manifest parsed, no installability errors | no errors: Chrome can offer Install app |
| ✓ | onboarding completes and Home shows the plan | Nutrition: 0 of 2670 calories; no "What's new" or backup reminder for a new install |
| ✓ | Profile shows the version and build | Forge 1.1.0 · build 20261205.163532-cda779b |
| ✓ | mobile viewport: no sideways scrolling on any tab | 412×839: Home, Training, Nutrition, Health, Profile fit |
| ✓ | deep link opens the right screen inside the installed app | /forge/nutrition/search?date=2026-12-05 → food search; /forge/progress → Progress |
| ✓ | workout: start, add an exercise, log a set; rest timer counts down | Bench Press 135 lb × 8 ticked; rest 150s → 147s three seconds later; set 2 typed (135 × 7), not ticked |
| ✓ | food: bundled database search and logging | "banana": 28 results; Bananas, raw logged |
| ✓ | food: barcode lookup on Open Food Facts (typed barcode) | 3017620422003 found (only the barcode number is sent) |
| ✓ | water: add a glass from Home | Water 0 oz, Goal 100 oz → Water 8 oz, Manual · Goal 100 oz |
| ✓ | data kept after closing and relaunching the browser | workout in progress (1/3 sets, set 2 still 135 × 7), banana and Water 8 oz, Manual · Goal 100 oz all there |
| ✓ | offline: app opens, every tab works, a change made offline is kept | network off: all 5 tabs open; water Water 8 oz, Manual · Goal 100 oz → Water 16 oz, Manual · Goal 100 oz, kept after an offline reload |
| ✓ | finish the workout; it appears in history | 2 sets logged; summary shown; nothing left in progress |
| ✓ | backup: Full backup (JSON) downloads with the workout, food and water | forge-backup-2026-12-05.json (8 KB): 1 workout, 2 sets, 1 food entries |
| ✓ | restore: a fresh browser profile restores the backup from the Welcome screen | Home: Water 16 oz, Manual · Goal 100 oz; banana in today's food log |
| ✓ | no console errors or failed requests during the run | none |

## Live site, first visit (1.0.0, before the 1.1.0 release)

- URL: https://ferrebeejayden.github.io/forge/
- Started: 2026-12-05T16:05:10.843Z (UTC)
- Site version: n/a (built before 1.1.0)
- Build: 20261205.155323-ebd5cb6
- Result: **39 of 39 passed**
- Environment: Chromium phone emulation on Linux, through the session proxy. Not Safari/WebKit and not a physical phone.


**Static (HTTP)**

| | Check | Result |
|---|---|---|
| ✓ | app shell: HTTPS, 200, build stamp, CSP and phone meta tags | build 20261205.155323-ebd5cb6; cache-control max-age=600; connect-src 'self' https://world.openfoodfacts.org https://api.nal.usda.gov |
| ✓ | manifest: standalone, scope and start_url under the app, icons served as PNG at their sizes | "Forge", standalone, scope /forge/, icons 192, 512, 192 maskable, 512 maskable, svg, apple-touch-icon 200 |
| ✓ | service worker: same build as the page; every precached file served with the expected SHA-256 and size | 111 files, 7.62 MB, all match |
| ✓ | no development-only URLs, placeholder keys or source maps in the shipped files | 80 text files scanned |
| ✓ | deep links: /forge redirects, unknown app paths get the 404 hand-off, other paths a plain 404 | /forge → 301 https://ferrebeejayden.github.io/forge/; deep link → 404.html with hand-off; other paths → plain 404 |
| ✓ | no app source, docs or config published | 8 source/config paths → 404 |
| ✓ | portfolio root unchanged (byte-identical to the repository index.html) | HTTP 200, 16764 bytes, identical |

**iPhone 13 profile**

| | Check | Result |
|---|---|---|
| ✓ | first load: Welcome screen, no errors | Welcome visible 1587 ms after navigation (FCP 720 ms), cold cache over the network |
| ✓ | service worker: active, controls the app, whole app precached | build 20261205.155323-ebd5cb6, scope https://ferrebeejayden.github.io/forge/, 111 files in forge-precache-20261205.155323-ebd5cb6 |
| ✓ | installable (Chromium criteria): manifest parsed, no installability errors | no errors (iPhone itself uses Share → Add to Home Screen, checked on the device) |
| ✓ | onboarding completes and Home shows the plan | Nutrition: 0 of 2670 calories |
| ✓ | mobile viewport: no sideways scrolling on any tab | 390×664: Home, Training, Nutrition, Health, Profile fit |
| ✓ | deep link opens the right screen inside the installed app | /forge/nutrition/search?date=2026-12-05 → food search; /forge/progress → Progress |
| ✓ | workout: start, add an exercise, log a set; rest timer counts down | Bench Press 135 lb × 8 ticked; rest 150s → 147s three seconds later; set 2 typed (135 × 7), not ticked |
| ✓ | food: bundled database search and logging | "banana": 28 results; Bananas, raw logged |
| ✓ | food: barcode lookup on Open Food Facts (typed barcode) | 3017620422003 found (only the barcode number is sent) |
| ✓ | water: add a glass from Home | Water 0 oz, Goal 100 oz → Water 8 oz, Manual · Goal 100 oz |
| ✓ | data kept after closing and relaunching the browser | workout in progress (1/3 sets, set 2 still 135 × 7), banana and Water 8 oz, Manual · Goal 100 oz all there |
| ✓ | offline: app opens, every tab works, a change made offline is kept | network off: all 5 tabs open; water Water 8 oz, Manual · Goal 100 oz → Water 16 oz, Manual · Goal 100 oz, kept after an offline reload |
| ✓ | finish the workout; it appears in history | 2 sets logged; summary shown; nothing left in progress |
| ✓ | backup: Full backup (JSON) downloads with the workout, food and water | forge-backup-2026-12-05.json (8 KB): 1 workout, 2 sets, 1 food entries |
| ✓ | restore: a fresh browser profile restores the backup from the Welcome screen | Home: Water 16 oz, Manual · Goal 100 oz; banana in today's food log |
| ✓ | no console errors or failed requests during the run | none |

**Pixel 7 profile**

| | Check | Result |
|---|---|---|
| ✓ | first load: Welcome screen, no errors | Welcome visible 1705 ms after navigation (FCP 804 ms), cold cache over the network |
| ✓ | service worker: active, controls the app, whole app precached | build 20261205.155323-ebd5cb6, scope https://ferrebeejayden.github.io/forge/, 111 files in forge-precache-20261205.155323-ebd5cb6 |
| ✓ | installable (Chromium criteria): manifest parsed, no installability errors | no errors: Chrome can offer Install app |
| ✓ | onboarding completes and Home shows the plan | Nutrition: 0 of 2670 calories |
| ✓ | mobile viewport: no sideways scrolling on any tab | 412×839: Home, Training, Nutrition, Health, Profile fit |
| ✓ | deep link opens the right screen inside the installed app | /forge/nutrition/search?date=2026-12-05 → food search; /forge/progress → Progress |
| ✓ | workout: start, add an exercise, log a set; rest timer counts down | Bench Press 135 lb × 8 ticked; rest 150s → 147s three seconds later; set 2 typed (135 × 7), not ticked |
| ✓ | food: bundled database search and logging | "banana": 28 results; Bananas, raw logged |
| ✓ | food: barcode lookup on Open Food Facts (typed barcode) | 3017620422003 found (only the barcode number is sent) |
| ✓ | water: add a glass from Home | Water 0 oz, Goal 100 oz → Water 8 oz, Manual · Goal 100 oz |
| ✓ | data kept after closing and relaunching the browser | workout in progress (1/3 sets, set 2 still 135 × 7), banana and Water 8 oz, Manual · Goal 100 oz all there |
| ✓ | offline: app opens, every tab works, a change made offline is kept | network off: all 5 tabs open; water Water 8 oz, Manual · Goal 100 oz → Water 16 oz, Manual · Goal 100 oz, kept after an offline reload |
| ✓ | finish the workout; it appears in history | 2 sets logged; summary shown; nothing left in progress |
| ✓ | backup: Full backup (JSON) downloads with the workout, food and water | forge-backup-2026-12-05.json (8 KB): 1 workout, 2 sets, 1 food entries |
| ✓ | restore: a fresh browser profile restores the backup from the Welcome screen | Home: Water 16 oz, Manual · Goal 100 oz; banana in today's food log |
| ✓ | no console errors or failed requests during the run | none |
