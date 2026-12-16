# Phase 12 · W3 nutrition engine

**What changed** (audit `phase12-audit/nutrition-calc.md`; maths in `docs/nutrition-calculations.md`)

- **Maintenance (NC-1–5, 17–19):** the Forge estimate is resting energy × a work-day base, plus steps above 2,500, plus each kind of training by type and minutes. Each part is counted once, with an 80 % range built from the parts. Training is what you do now (`current_activity_json`); the plan is only a what-if. Owner example at 0, 3 and 6 sessions now: 2,940, 3,070 and 3,210 kcal (1.5 gave 3,270).
- **Adaptive expenditure (NC-6–9):** a 28-day window of complete days, a Theil–Sen slope and a Kalman filter, with calibration days left out and honest refusals. Auto-adjust is optional, off by default, at most 100 kcal and undoable. The coach repeats the stored check-in.
- **Macros (NC-10–14):** one reference weight; protein → fat floor → carbs → fiber; energy within ±10 kcal. g/kg, g/lb and % formats; optional limits; simple and advanced modes. The split follows actual training with a 15 % rest-day cap and keeps the weekly total. Weekday targets have locks.
- **Safety (NC-15, 16, 20):** limits under 18 and below BMI 18.5; target weights below BMI 18.5 are blocked. Below the floor, "talk to a professional". Projections widen with the horizon. There is a coverage note.
- **Check-in and insights:** NU-14 questions; today is left out (NU-4); insights use complete days; one suggestion at a time (NU-8).
- **Phone UI:**
  - The check-in leads with what you burn (estimate, range, confidence, intake, trend), then the suggestion. Details sit behind a disclosure; actions are in a footer.
  - Targets shows the daily target first. Training and method fold into summaries.

**Key decisions**

- A null or `'advanced'` method reads as the Forge estimate, and `'standard'` as the classic multiplier. Stored values are never rewritten.
- Unknown training counts as none: the range reaches up to the plan, the app asks once, and the review waits.
- The first adaptive observation is inflated ×4 and needs at least 60 % complete days. While calibrating, it never moves up during a deficit or down during a surplus.
- The Targets screen shows its own review card. Elsewhere the review waits behind the check-in (NU-8).

**Tests:** full vitest 3,021 passed, 4 skipped (164 of 168 files; 4 skipped); typecheck clean; `test:db` 323 passed; PWA build OK. New files: `forgeEstimate` 14, `adaptiveKalman` 17 (25 seeds), `nutritionPlanning` 25, `nutritionRepo16` 10. Revised, each with its reason in the file: `onboarding` (redo needs current training), `nutrition.repo` (28-day check-in), `nutrition.calc`, `multiGoal`, `tdeeRegression`, `nutritionAudit`, `coach`.

**Screenshots** (Chromium emulation, 390×844 at 2× and 1280×800): `docs/screenshots/phase12/w3-*.png`. There are no console errors.

**Open:** `runDueAutoAdjust` is not yet called at app start (W4). A day's type for the split falls back to the training weekdays when a week has no schedule or log. One strong first check-in can move a poor formula guess most of the way (84 % in the demo data).
