# Phase 12 · W1 training engine

**What changed**
- TR-12: one contribution model for every volume figure: direct 1, secondary ½, stabiliser/grip/bracing 0, warm-ups 0. Built-ins graded by rules; custom exercises unchanged. See `docs/training-volume.md`.
- TR-1, TR-3: each focus area beats the same plan without focus in at least two of four ways (sets, day, earlier, exercise), never later. Emphasis gets more than priority. Areas that lose sets and split changes are named.
- TR-2, TR-4, TR-7 to TR-9, TR-20: coverage minimums for all 12 major areas. Direct side delts and arms at 4+ days. Compounds before the isolation work they share. At most 2 exercises a session for small muscles. Short sessions and shortfalls are explained.
- TR-5, TR-6: home setups no longer assume a pull-up bar; there is a separate "bar at home" toggle. A pullover, band pulldown or row stands in for the vertical pull, and the plan says so.
- TR-10: progression method follows the lift on generate, swap and add. TR-17: the suggested split follows the answers until one is picked.
- TR-11: new breakdown with Direct / From other lifts / Estimated total, a bar per row, a typical-range line, minor areas only when relevant, one accessibility label per row.
- Reasons are shorter. The moved-sets line names focus areas only.

**Decisions**
- Requirements revised (the reason is in each file): U3, J5 (estimated total ≥ 6 for every major area, plus direct side delts/biceps/triceps, replacing 4 direct sets per listed row); J8 tightened (all five areas gain, emphasis +2); unit tests in focusSplit, planGenerator, splits and exercises.
- Hamstrings 12 vs chest 7 on a 60-min 4-day upper/lower is time-bound: upper days are full and lower-day room can't move to chest. It is stated in the reasons, not hidden.
- 1.5.1 saved plans and preferences are untouched; no columns added; `migrations.ts` not edited.

**Tests**
- Typecheck clean.
- vitest 3137 passed, 4 skipped (169 files). New: planQuality (135-plan matrix), focusGain 12, planHomeAndProgression 16, volumeBreakdown 3, contribution.
- `npm run test:db` 323 passed.
- Usability journeys 30/30 (1.5.1: 28/30). Training journeys 58/58 + 2 external (1.5.1: 54/58).
- Lint not run: there is no ESLint config, and `expo lint` would add one and install packages.

**Screenshots** (dpr 2): `docs/screenshots/phase12/w1/`, covering phone dark/light breakdown, desktop review, plan preview and reasons.

**Known issues**
- Low-volume plans and five-focus upper/lower can have no direct triceps. Upper/lower at 60 min leaves chest at 7 and side delts at 5.5. Both are named in the reasons.
- Home users from 1.5.1 must re-tick the pull-up bar when rebuilding.
