# Forge 1.5.1: nutrition calculation audit

This was a read-only audit of the branch `claude/fitness-health-app-dev-6ei7av` with a clean working tree. Nothing in the repository was changed.

Every Forge number below comes from running the real modules through vitest probes. The reference numbers come from an independent model, written in the probes and not imported from Forge. The probes, scripts, raw outputs and fetched sources are in `<scratch>/p12/audit/nutrition-calc/` (called `$OUT` below):

- `results/*.txt|json|md`
- `scripts/proposed_adaptive.py`
- `scripts/worked.py`
- `refs/`

## Summary

1. **The reported 3,270 kcal reproduces exactly.** Forge computes BMR 1,895.8 × 1.725 ("very active"). That is close to an FAO-anchored factorial estimate (3,280) **only if the six 60-minute "hard" sessions are happening now**.
   - With 0 current sessions, Forge's default method gives 2,270. The reference gives 2,940.
   - With 3 current sessions, Forge gives 2,610 at moderate effort or 2,940 at hard. The reference gives 3,040–3,100.
2. **Planned training is still counted as current training** in three code paths (NC-2). A legacy profile with 6 planned days and no "now" value gets maintenance 3,270 and a lean-bulk target of 3,520. With "0 now" the same profile gets 2,270.
3. **The default "standard" ladder is miscalibrated.**
   - Its base tiers (×1.2 and ×1.375) sit below FAO/WHO/UNU free-living PALs. As a result it underestimates low-activity users by 14–23%.
   - Each training point adds a whole tier (+0.175 × BMR). Three hard hours a week add 670 kcal/day.
   - It has cliffs: 7,499 → 7,500 steps adds +330 kcal, and so does going from 45 to 60 minutes.
4. **The adaptive check-in misreads early water loss.** In 25 simulated fat-loss starts it moved the estimate the wrong way: at day 14 it recommended **+150 kcal** to a dieter. It stayed worse than the untouched formula prior until about day 49.
   - Days logged at only 70% bias the estimate by up to −507 kcal.
   - The coach card re-blends a new suggestion every day.
5. **Macros are internally consistent.** 4P+4C+9F is within 2 kcal, and there are no negative grams. There are three main gaps:
   - "Athletic" is treated as endurance.
   - Forge's own low-calorie output is flagged "unsuitable" by its own checker.
   - The training/rest split uses the planned day count, not the actual schedule, so the weekly total drifts by −3,570 to +1,050 kcal.
6. **Safety gaps.**
   - Ages 13–17 get adult deficits.
   - Underweight users (BMI 16.5–17.6) get fat-loss targets with no warning.
   - Two paths produce sub-floor targets: 940 kcal, and 1,000 kcal from a custom maintenance.
   - 8,100 kcal (PAL about 4.3) is accepted silently.

---

## 1. Prioritized issues

Severity scale:

- **P0:** a wrong number most users will see, or a core requirement violated.
- **P1:** wrong for a sizeable group, or a safety gap.
- **P2:** moderate.
- **P3:** minor or documentation.

Effort: S ≤ 1 day, M ≈ 2–5 days, L > 1 week.

| ID | Sev | Module | Evidence (exact, from running the code) | Root cause (file:line) | Fix | Effort |
|---|---|---|---|---|---|---|
| NC-1 | P0 | Maintenance, standard method (the default) | **Underestimates low activity.** Desk job, 7,000 steps, 0 sessions: **2,270** (×1.2) vs reference 2,940 (−22.6%). Other profiles: F45 sedentary −19.0%; F25 runner (5×45 min) −23.1%; F60 and M60 walkers −14.5% and −14.0%; 400 lb man −17.9%; F 120 lb −12.6%. **Over-credits training.** 0 → 3 hard 60-minute sessions adds +670 kcal/day, about 1,560 kcal per session-hour; the reference adds +100 to +170/day (238–393 kcal per session). **Cliffs.** Desk, 6×60 moderate: 7,499 steps → 2,940, 7,500 → 3,270. 45 vs 60 minutes hard: 2,940 vs 3,270. 42 different desk-job input combinations give exactly 3,270. **Knock-on.** F45 "moderate deficit" target 1,350 is a 640 kcal (32%) deficit against the reference maintenance, above the intended 25% cap. | `src/core/nutrition/energy.ts:52`: Harris–Benedict coefficients used as PAL; 1.2 is below FAO's sedentary band of 1.40–1.69. `:65` and `:92–95`: hours turned into step-function points. `:98–101`: step bands. `:154–183`: `suggestActivity` index = exercise + max(occupation, steps), one tier per point. | Replace the default with the continuous factorial model in section 3. Keep the multipliers as an optional "classic" method, but suggest no tier below PAL 1.4 for adults and stop mapping training hours to whole tiers. | M |
| NC-2 | P0 | Activity inputs: current vs planned | `currentSessionsPerWeek({current:null, training_days:[0..5]})` = **6**. A legacy profile (current null, 6 planned weekdays, hard, desk, 7,000 steps) gets `computePlan` → very active, maintenance **3,270**, lean-bulk target **3,520**. With `current_sessions_per_week = 0` it gets 2,270. A Forge 1.2-era profile (activity "light", 6 planned days) on the detailed method gives 3,270. **Settings.** Picking a "now" count equal to the planned count stores `null`, so later edits to the Training days chips (in the "Plans" section) silently change maintenance. **One session length.** A single "Typical session (minutes)" field, in "Plans", is used as the current session length. | `src/features/nutrition/plan.ts:80–83` falls back to `training_days.length`. `src/app/settings/goals.tsx:233` uses `null` as a sentinel. `goals.tsx:252` holds the Plans day chips and `goals.tsx:258` the shared `session_minutes`. `src/features/onboarding/form.ts:154` pre-fills "now" from planned days on a redo. | Store current training explicitly and never infer it from plans. Migration: `null` → "unknown", and ask once. Prefer logged workouts from the last 28 days when there are ≥ 4 weeks of logs. Split the field into `current_session_minutes` and `planned_session_minutes`. Planned activity appears only in `planWhatIfs`. | M |
| NC-3 | P1 | Training intensity | "Hard" is defined as "Heavy, near-failure sets, **short rests**". Hard gives effort weight 1.0 (vs 0.7) and detailed MET 6.0 (vs 3.5). Standard, 6×60: moderate 2,940 vs hard 3,270 (+330/day). Detailed: 3,160 vs 3,380 (+220/day). Being close to failure and lifting heavy does not raise average session energy much; rest length is an unreliable proxy. The "Very active" label ("Lots of hard training plus an active day") also implies that hard lifting means an active day outside the gym. | `energy.ts:70` (hint), `:65` (weights), `:249` (`RESISTANCE_MET_BY_INTENSITY`), `:56–62` (labels). | Make resistance training a session **type** with a fixed default cost (traditional sets: low 3.5, high 5.0 MET; a band, not a choice). Model circuit or conditioning work as a separate type, not as "hard lifting". Ask effort only for cardio. Show the kcal per session so the user can sanity-check it. | S |
| NC-4 | P1 | Exercise type and step overlap | There is no exercise type, so running is costed as lifting. F25 runner, 5×45 min: standard **1,850** (−23.1% vs 2,410), detailed 2,170 (−9.8%). `CARDIO_METS` is defined but used by neither estimate. With watch steps of 12,500, which already include the runs, standard becomes "very" 2,320. Nothing stops the same running being counted as both steps and sessions. | `energy.ts:251–267` (unused), `:320–331`, `:406–412`. | Add a session type (resistance, run, cycle, swim, sport, HIIT/circuit, walk) with METs by type. If the step source includes workouts, either cost walking and running only through steps, or subtract cadence × minutes from the step count. | M |
| NC-5 | P1 | Maintenance, detailed method | Heavy or physical jobs are double counted. M30 construction (heavy, 12,000 steps): detailed **4,060** vs reference 3,390 (+19.8%). With 3 lifts: 4,270 (+20.4%). The whole-day factor for a heavy job (1.8) already contains that job's walking, and every step is then added on top. | `energy.ts:198–204` (`LIFESTYLE_FACTOR`), `:418` (occupation → `very_active`), `:320–331` (steps added on top). | Base PAL should exclude walking (a step baseline). Occupation adders should cover only non-walking work (section 3.2). | S |
| NC-6 | P0 | Adaptive check-in | **Early water and glycogen loss is read as fat.** Scenario A: prior 2,900, truth 2,600 then 2,400 from day 35, 1.5 kg water drop. The first usable check-in (day 14) **observes 4,138**. It is flagged implausible but still moves the estimate the **wrong way** (2,900 → 3,108) and recommends **2,400 → 2,550 kcal to a fat-loss user**; by day 21, 2,580. **Over 25 seeds**, mean estimate error is +486 (d14), +515 (d21), +415 (d28), +327 (d35), +374 (d42), +250 (d49), +148 (d56), +100 (d63), +61 (d70). It is **worse than the untouched prior (+300) until about day 49**. Raw observation error: +1,210 at d14, +557 at d21. With clean data and no water drop (scenario C) it does converge: +173, +84, +43, +18. **Statistics.** With ±0.58 kg daily scale noise, a 14-day slope alone has an SE of about 295 kcal/day (95% CI about ±600). | `adaptive.ts:205`: all scale change × 7,700 kcal/kg. `adaptive.ts:284–285`: implausible observations still used at half weight. `src/features/nutrition/checkin.ts:17–18`: 14-day window, minimum 7 days. No calibration phase. | Exclude days 1–10 after a diet start or a target change of ≥ 300 kcal. Use a 28-day window with ≥ 14 usable days and a robust slope. During calibration, **reject** observations more than 25% from the prior rather than halving them. Combine observations by variance with a Kalman filter (section 3.6). In the prototype this never moved the wrong way; MAE was 197 (d28), 117 (d35), 100 (d70) and 42–44 (d98–112). | M–L |
| NC-7 | P1 | Adaptive: partial days | A day counts as fully logged when kcal ≥ 50% of target. Scenario D (half of logged days only 70% logged) drifts to **−507** by day 108 (estimate 1,893 vs 2,400), and the target falls to 1,870. In the prototype, filtering days below 70% of the median logged day still left −254 (Kalman), so a heuristic alone is not enough. | `adaptive.ts:159–160` (threshold = 0.5 × target). | Count only days marked complete. Or auto-complete only when a day is ≥ 90% of the user's median and ≥ 3 meals are logged, and ask "Was today fully logged?" Show the share of complete days next to the estimate. | S |
| NC-8 | P2 | Adaptive: statistics | Weekly check-ins on 14-day windows reuse 7 days each time and are chained as if independent. The prior is the latest estimate with **any** status, including skipped or pending ones. Confidence is a weighted count, not a variance. The range shown is a fixed 4–10%. Scenario E (weigh-ins every third day) gives errors up to +621. | `adaptive.ts:208` (confidence), `:230–234` (blend 0.6 × conf), `src/db/repos/nutrition/checkins.ts:101–103`, `checkin.ts:66`, `src/core/nutrition/targetEditor.ts:36`. | Use a Kalman filter with observation variance from the data, inflated by window/7 to account for overlap. Show the 80% interval in kcal. | M |
| NC-9 | P2 | Coach card | Between check-ins the coach re-runs `previewCheckin` daily on the same overlapping window, using the already-updated estimate as the prior. The day after applying 2,270 it shows **"−80 kcal → 2,190"**, and the suggestion changes every day (−100, −110, −120 …). | `src/features/coach/data.ts:168–187` (`gatherNutrition`), `src/core/coach/wellbeing.ts:181–182`. | Between check-ins, show the last applied or pending result; preview only when one is due. | S |
| NC-10 | P1 | Training/rest split | The split size uses **planned** days, while the day type is resolved from logged → scheduled → planned workouts. Weekly total drift when the actual count differs: 6 planned, 3 actual → **−3,570 kcal/week**; 3 planned, 6 actual → **+1,050/week**. With 6 planned days and a 200 kcal shift, the rest day falls to **1,920** (−1,020 vs base 2,940; carbs 137 g). | `src/app/nutrition/targets.tsx:73–74, 163`, `checkin.ts:152`, `src/core/nutrition/targets.ts:419–435`. | Compute the shift from the active program's scheduled sessions per week, or from logged sessions over the last 4 weeks. Re-balance when the schedule changes. Cap the rest-day cut at about 15% of base, with the remainder going to training days. | M |
| NC-11 | P2 | Macros by goal | "Athletic" is handled exactly like endurance: carbs 5 g/kg (endurance basis) and fat cut to 21% (67 g) at 2,940 kcal. Its goal text says "5–7 g per kg". | `targets.ts:244` (`ENDURANCE_CARB_GOALS`), `src/core/nutrition/goals.ts:262, 294`. | Give "general athletic" its own basis: carbs 4–6 g/kg scaled by weekly training minutes, fat ≥ 25%. Scale endurance carbs by volume. | S |
| NC-12 | P2 | Macro checks | Forge's own recommendation fails its own check. At 1,500 kcal, 140 kg, fat loss, the generated fat is 43 g and the checker flags it **"fat_very_low" (unsuitable)**: the generator floors fat at 0.5 g/kg of the *reference* weight (86 kg), but the checker uses *actual* weight. On the 1,000–5,000 kcal × 45–160 kg grid, fat is below 0.5 g/kg actual weight in 1,322 cases. | `targets.ts:349` vs `targetEditor.ts:395`. | Use the same reference weight in both places. | S |
| NC-13 | P3 | Fiber | Generated fiber exceeds carbs in 126 grid cases (low kcal, high protein). The checker warns, but the generator does not prevent it. | `targets.ts:253–254`. | Fiber = min(14 g per 1,000 kcal, 0.25 × carbs), with a note. | S |
| NC-14 | P2 | Target formats and modes | Input is grams only (% and g/kg appear only as hints). There is no g/lb, %, or g/kg entry, no simple mode, and no sodium, sugar or micronutrient targets, although foods store sugar and sodium. There are no weekday-specific targets (only all / training / rest) and no alcohol explanation. | `src/features/nutrition/editor.tsx` (`MacroEditor`); `nutrition_targets` schema at `src/db/migrations.ts:564–575`; foods have `sugar`, `sodium` at `migrations.ts:430–431`. | See sections 3.7–3.9. | L |
| NC-15 | P1 | Safety: adolescents | Onboarding accepts age 13. Age 13 → maintenance 1,800 and fat-loss target 1,510. Age 15 → 1,650. A 15-year-old male → standard 2,750 and lean-bulk 3,000. Adult equations and deficits are applied with no warning. | `src/features/onboarding/form.ts:325–327`; no age branch in `targets.ts` `calorieTarget` (`:109–143`). | Under 18: no deficit or surplus strategy by default (maintenance plus a "growth needs more; see a professional" note), no adaptive cuts, and protein from adolescent references. | S |
| NC-16 | P1 | Safety: floors and underweight | A 99-year-old 50 kg woman gets maintenance 938 and **target 940** (below the 1,200 floor; `no_deficit_room` keeps maintenance). A custom maintenance of 1,000 gives target 1,000. Women with BMI 17.6 and 16.5 and a fat-loss goal get 1,230 and 1,200 with **no underweight warning**. A target weight of 40 kg at 165 cm (BMI 14.7) is accepted. | `targets.ts:129–135`; `form.ts` `canContinue` (no BMI check on target weight). | BMI < 18.5 (adult) blocks fat-loss strategies and target weights below BMI 18.5, with a supportive message. If maintenance is below the floor, show "talk to a professional" and do not present it as a normal target. Never celebrate under-target days. | S |
| NC-17 | P2 | Input plausibility | **Weight.** −5 kg → a plan with protein −8 g. **Training volume.** 14 × 300 min hard (detailed) → **8,100 kcal** (PAL about 4.3) with no warning; FAO says PAL > 2.40 is hard to sustain, and Black 1996 puts the limits at about 1.2–4.5 × BMR. 60,000 steps are accepted. **Body fat.** 59% → Katch 1,150 → target 1,380 for an 88 kg man; 3.5% → Katch 2,210 vs Mifflin 1,900. | `energy.ts:320–331`, `bmr` (Katch applied for body fat 3–59%). | Core validation (weight > 0). Warn when PAL > 2.4. Use Katch only for body fat 5–50%, otherwise Mifflin. | S |
| NC-18 | P2 | Initial uncertainty | The formula range is a fixed ±10% for everyone, whether steps are measured or "Not sure", and whatever the training volume, BMI or age. | `targetEditor.ts:29–37` (`FORMULA_SPREAD`). | Compute the range from its parts (section 3.4). | S |
| NC-19 | P3 | "Not sure" path | When steps are "Not sure", the user picks a level whose hints mix training and daily life (e.g. "Lots of hard training plus an active day"). This invites counting training twice, once in the level and again when sessions are entered. | `energy.ts:56–62`; `src/features/onboarding/ActivityStep.tsx:82–92`. | Describe daily life only (job, steps, chores) in these levels and keep training separate. | S |
| NC-20 | P3 | Projections | Projections are linear at 7,700 kcal/kg with a fixed ±35% band. For 90 → 70 kg in 12 weeks the "required" adjustment is −1,830 kcal (correctly flagged too_fast), but the projected dates never account for falling expenditure. | `targets.ts:92`; `adaptive.ts:356` (`projectGoal`). | Widen the band with horizon, re-project from adaptive estimates, and state that the 3,500 kcal/lb rule overestimates loss (Hall 2008; Thomas 2013). | M |
| NC-21 | P3 | Docs and tests | The docs' worked example uses 6,000 steps at moderate effort (2,940) while the owner sees 3,270. The NASEM 2023 PAL bands cited at `docs/nutrition-calculations.md:62` could not be verified in this audit. `tests/nutritionAudit.test.ts:192` locks in "10,000 steps → one full tier". | docs and tests as cited. | Update the docs and tests with the new model; mark unverified bands. | S |

---

## 2. Reference comparisons

### 2.1 Reproducing the owner's 3,270

Inputs: male, 21, 70 in (177.8 cm), 195 lb (88.4505 kg), desk job, 7,000 steps.

Mifflin–St Jeor gives 10 × 88.4505 + 6.25 × 177.8 − 5 × 21 + 5 = **1,895.8**.

| Standard tier | × | Forge kcal |
|---|---:|---:|
| Sedentary | 1.2 | 2,270 |
| Lightly | 1.375 | 2,610 |
| Moderately | 1.55 | 2,940 |
| **Very** | **1.725** | **3,270** |
| Extremely | 1.9 | 3,600 |

**How 3,270 is reached for a desk job with 6 sessions:** H = sessions × hours × effort weight.

- 6 × 60 min **hard** gives H = 6.0, which is exactly the 3-point threshold. With 0 step points (any steps < 7,500), that makes "very".
- 41 other combinations reach the same tier:
  - 6 × 60 moderate with ≥ 7,500 steps;
  - 6 × 90 moderate at any steps;
  - 6 × 30 hard with ≥ 7,500 steps;
  - and so on.

Full list in `results/reproduce.txt`.

**Sensitivity of the owner's number to what is current:**

| Current sessions (60 min) | Forge standard, moderate | Forge standard, hard | Reference (section 3, 3.5–5.0 MET) |
|---|---:|---:|---:|
| 0 | 2,270 | 2,270 | 2,935 |
| 3 | 2,610 | 2,940 | 3,040–3,100 |
| 6 | 2,940 | 3,270 | 3,140–3,270 |

**Conclusion:** 3,270 is defensible only if six hard 60-minute sessions are already happening.

- If they are only *planned*, the true current figure is about 2,940 (no lifting yet) or 3,070 (3 sessions).
- The default lean-bulk target of 3,520 would then be a surplus of 450–580 kcal over the reference, not +250.

### 2.2 Profile matrix: Forge vs the independent reference

**Reference model**, written in `energy.probe.ts`:

- RMR: Mifflin, or Katch when body fat is given.
- Base PAL by occupation, including TEF: desk 1.53 at 6,000 steps (the FAO office day); standing 1.64 at 9,000; physical 1.75 at 11,000; heavy 1.85 at 12,000.
- Steps above that baseline: net 3.5 MET at 100 steps/min, ÷ 0.9 for TEF.
- Exercise: net kcal/min = MET × 3.5 × kg/200 − 1.4 × RMR/1440, × minutes, ÷ 0.9.
- Lifting at 3.5 / 5.0 / 6.0 MET (low / mid / high); running at 8.3 / 9.8 / 11.0.

The MET values themselves are assumptions taken from Forge's docs; they were not verified here (see section 6).

| Profile | RMR | Forge standard (level ×) | Forge detailed | Reference low–mid–high (PAL) | Std vs ref | Det vs ref |
|---|---:|---|---:|---|---:|---:|
| Owner, 0 sessions | 1,896 | 2,270 (sedentary 1.2) | 2,940 | 2,940 (1.55) | −22.6% | −0.1% |
| Owner, 3 × 60 hard | 1,896 | 2,940 (moderately) | 3,160 | 3,040–3,110–3,150 | −5.5% | +1.6% |
| Owner, 3 × 60 moderate | 1,896 | 2,610 (lightly) | 3,050 | 3,040–3,110–3,150 | −16.1% | −2.0% |
| Owner, 6 × 60 hard | 1,896 | 3,270 (very) | 3,380 | 3,140–3,280–3,370 | −0.2% | +3.1% |
| Owner, 6 × 60 moderate | 1,896 | 2,940 (moderately) | 3,160 | 3,140–3,280–3,370 | −10.3% | −3.6% |
| Owner, 6 moderate, 7,500 steps | 1,896 | 3,270 (very) | 3,180 | 3,160–3,300–3,390 | −0.8% | −3.7% |
| Owner, body fat 15% (Katch) | 1,994 | 3,440 (very) | 3,520 | 3,290–3,420–3,510 | +0.5% | +2.9% |
| Owner, body fat 28% (Katch) | 1,746 | 3,010 (very) | 3,170 | 2,920–3,060–3,150 | −1.5% | +3.5% |
| Owner, metric entry | 1,898 | 3,270 (very) | 3,380 | 3,150–3,280–3,370 | −0.2% | +3.1% |
| F45 sedentary | 1,345 | 1,610 (sedentary) | 2,020 | 1,990 (1.48) | −19.0% | +1.5% |
| M30 construction (heavy) | 1,830 | 3,160 (very) | **4,060** | 3,390 (1.85) | −6.8% | **+19.8%** |
| M30 construction + 3 lifts | 1,830 | 3,480 (extremely) | **4,270** | 3,480–3,550–3,590 | −2.0% | **+20.4%** |
| F25 runner 5 × 45 min | 1,345 | 1,850 (lightly) | 2,170 | 2,350–2,410–2,450 (1.79) | **−23.1%** | −9.8% |
| F25 runner, "hard" | 1,345 | 2,090 (moderately) | 2,260 | 2,350–2,410–2,450 | −13.3% | −5.9% |
| F25 runner, watch steps 12,500 | 1,345 | 2,320 (very) | 2,300 | 2,490–2,550–2,590 | −9.0% | −9.9% |
| F60 walker | 1,208 | 1,660 (lightly) | 1,950 | 1,940 (1.61) | −14.5% | +0.2% |
| M60 walker | 1,599 | 2,200 (lightly) | 2,550 | 2,560 (1.60) | −14.0% | −0.1% |
| M15 teen | 1,593 | 2,750 (very) | 2,650 | 2,560–2,620–2,660 | +4.7% | +1.0% |
| M 400 lb | 2,756 | 3,310 (sedentary) | 4,200 | 4,030 (1.46) | −17.9% | +4.3% |
| F 120 lb cut | 1,228 | 1,690 (lightly) | 1,900 | 1,900–1,930–1,950 | −12.6% | −1.5% |

Default targets against the reference maintenance, from `results/matrix.md`:

| Profile | Default target | Real deficit or surplus vs reference |
|---|---|---|
| F45 sedentary (moderate deficit) | 1,350 | **−640 kcal (−32%)** |
| F 120 lb cut | 1,270 | −660 |
| Owner, 0 sessions (lean bulk) | 2,520 | **−420**, a "bulk" that is really a deficit |
| Owner, 6 hard (lean bulk) | 3,520 | +240 |

**Reading:**

- Forge's **detailed** method is within about ±4% of the reference for desk and walking profiles. It fails mainly where it double counts (heavy jobs, +20%) or ignores exercise type (runners, −10%).
- The **standard** method, which is the default, is low by 12–23% for anyone without lots of training. It is accurate only where the over-credited training cancels out the too-low base.

### 2.3 Adaptive check-in: current engine vs proposed estimator

Synthetic model, identical for both engines:

- True TDEE 2,600, stepping to 2,400 at day 35.
- Intake 2,100 ± 300.
- 30% of days unlogged.
- Uniform ±1 kg scale noise.
- 1.5 kg water drop with τ = 3 days.
- Prior 2,900.

Error = estimate − true TDEE today. Forge figures come from the real DB-backed code (`adaptive.probe.ts`); proposed figures from `scripts/proposed_adaptive.py`. Each cell is a 25-seed mean; "MAE" is mean absolute error.

| Day | Forge 1.5.1 (mean error) | Proposed: formula prior + observation, 28 d (MAE) | **Proposed Kalman, 28 d** (MAE) |
|---:|---:|---:|---:|
| 14 | +486 (target raised +150) | +300 (prior held: calibration) | +300 (prior held) |
| 21 | +515 | +300 | +300 |
| 28 | +415 | 157 | 197 |
| 35 | +327 | 102 | 117 |
| 42 (true value just dropped) | +374 | 220 | 255 |
| 49 | +250 | 185 | 217 |
| 56 | +148 | 128 | 166 |
| 70 | +61 (MAE 69) | 111 | 100 |
| 84 | +28 (MAE 67) | 117 | 84 |
| 98–112 | −14 to +19 (MAE 60–62) | 91–107 | **42–44** |

**Other scenarios:**

| Scenario | Forge 1.5.1 | Proposed Kalman |
|---|---|---|
| C: clean data, no water drop | +173 (d14), +84 (d21), +43 (d28), +18 (d35); after the step change +192, then < 100 by d56 | — |
| D: half of logged days only 70% logged | **−507** by d108; target cut to 1,870 | −254 at d112 (MAE); still biased, so an explicit completeness flag is needed (NC-7) |
| E: weigh-ins every third day | up to +621 | MAE 66–83 by d91–112 |
| F: closed loop, user eats target ± 300 | target raised 2,400 → 2,700 in weeks 2–3, later cut to 1,890 | — |
| A2: user skips every check-in | target never changes (consent works) | — |

**Analytic precision.** Scale noise SD 0.58 kg, intake SD 300, 70% of days logged:

| Window | SE from weight slope | SE from intake | Total SE | 95% half-width |
|---|---:|---:|---:|---:|
| 14 d, daily weigh-ins | 295 | 95 | 309 | **±607** |
| 21 d, daily | 160 | 77 | 178 | ±349 |
| 28 d, daily | 104 | 67 | 124 | **±242** |
| 28 d, every third day | 163 | 67 | 176 | ±346 |
| 42 d, daily | 57 | 56 | 79 | ±156 |

This matches Hall & Chow 2011: they found daily weights over more than 28 days are needed for a 95% CI under 300 kcal/day.

### 2.4 Macros (real `macroTargets`, 88.45 kg, base 2,940)

| Goal | Lifts | kcal | Protein g (g/kg) | Fat g (% kcal) | Carbs g (g/kg, basis) | Fiber |
|---|---|---:|---|---|---|---:|
| Fat loss | yes / no | 2,440 | 177 (2.0) / 142 (1.6) | 68 (25%) | 280 (3.2) / 315 (3.6) | 34 |
| Muscle gain | either | 3,190 | 159 (1.8) | 89 (25%) | 438 (5.0, training) | 45 |
| Recomposition | either | 2,840 | 177 (2.0) | 79 (25%) | 355 (4.0) | 40 |
| Maintenance / general health | yes / no | 2,940 | 142 (1.6) / 106 (1.2) | 82 (25%) | 409 / 445 | 41 |
| Strength | either | 2,940 | 142 (1.6) | 82 (25%) | 409 (4.6) | 41 |
| **Athletic** | either | 2,940 | 142 (1.6) | **67 (21%)** | **442 (5.0, endurance)** | 41 |
| Endurance | either | 2,940 | 142 (1.6) | 67 (21%) | 442 (5.0) | 41 |

**Grid:** 1,000–5,000 kcal × 45–160 kg × 4 goals.

- Worst \|4P+4C+9F − kcal\| = **2 kcal**; negative grams: 0.
- Fiber > carbs in 126 cases.
- Fat < 0.5 g/kg actual weight in 1,322 cases.

**Training/rest split** (`trainingRestSplit`):

- With the planned count it holds the weekly total within ≤ 40 kcal.
- Against an actual count it drifts (NC-10).
- In the probe's hand-made base the macro energy was off by −54 kcal per day. The re-run with a real base was within ≤ 4 kcal.

### 2.5 Edge inputs (`results/edge.txt`, `results/edge2.txt`)

| Input | Result |
|---|---|
| weight 0 / NaN | no plan (correct) |
| weight −5 kg | plan with protein −8 g |
| age 13 / 15 | adult deficits: 1,510 / 1,650 |
| 99 y, 50 kg woman | target 940 (below the 1,200 floor) |
| custom maintenance 1,000 | target 1,000 |
| 999 | ignored (correct) |
| 14 × 300 min hard, detailed | 8,100 kcal, no warning |
| standard, same input | 3,600 |
| body fat 59% | Katch 1,150 → target 1,380 (88 kg man) |
| body fat 60% | falls back to Mifflin, 2,270 |
| body fat 3.5% | Katch 2,210 |
| body fat 3.0% | Mifflin 1,900 |
| BMI 16.5 woman, fat loss | 1,200, no underweight warning |
| target weight BMI 14.7 | accepted |
| metric vs imperial | identical (correct) |

---

## 3. Proposed methodology

### 3.1 Inputs: current and planned are separate

| Group | Fields | Used in maintenance? |
|---|---|---|
| Body | sex, age, height, weight, optional body fat (5–50%) | yes (RMR) |
| Occupation now | desk / standing / physical / heavy | yes, the non-walking part only |
| Movement now | average daily steps (from a device over the last 14 days if available, else self-report), plus "do your steps include workouts?" | yes |
| Training now | per session type: sessions per week, minutes, type (traditional resistance, circuit/conditioning, run, cycle, swim, field/court sport, walk); effort only for cardio | yes; logged workouts from the last 28 days override self-report once there are ≥ 4 weeks of logs |
| Plans | planned days, session length and type, step goal | **never**; shown as what-ifs |

### 3.2 Initial estimate

```
RMR  = Mifflin–St Jeor: 10·kg + 6.25·cm − 5·age + 5 (male) / −161 (female)
       (Katch–McArdle 370 + 21.6·LBM only when body fat is 5–50 %)

Base = RMR × PAL_base(occupation)       PAL_base includes TEF and incidental movement
       desk 1.45 · standing 1.55 · physical 1.60 · heavy 1.72–1.75
       (desk = FAO office day 36.7/24 with its walking hour replaced by 1 h at PAR 1.4
        → 34.9/24 = 1.454; the other adders cover non-walking work only)

Steps    = max(0, steps − 2,500) × net_kcal_per_step ÷ 0.9
           net_kcal_per_step = (3.5 MET × 3.5 × kg / 200 − 1.4 × RMR / 1440) / 100

Exercise = Σ_types sessions/wk × minutes × (MET × 3.5 × kg / 200 − 1.4 × RMR / 1440) ÷ 0.9 ÷ 7
           (walk/run sessions: 0 here if the step count already includes them)

Maintenance = Base + Steps + Exercise
```

**Checks:**

- **Calibration.** Desk base plus 3,500 steps (2,500 → 6,000) = 1.527 × RMR, which matches the FAO office day (1.53).
- **The base is not stretched by lifting.** Training adds only its own session cost, never a whole tier. That is the requirement "heavy lifting does not imply high expenditure outside the gym".
- **No double counting.** Walking is counted once, through steps. Occupation adders are for non-walking work only. Workouts already inside the step count are not costed again.

**Assumptions to flag in the UI:**

- the 2,500-step baseline;
- the occupation adders (+0.10 / +0.15 / +0.27 PAL);
- the session METs, from the Compendium.

These are engineering defaults, not verified constants.

### 3.3 Worked example: the owner, with current assumptions spelled out

**Assumed current day:**

- desk job, about 8 h sitting;
- measured average of 7,000 steps, which do **not** include gym time;
- no regular cardio;
- resistance training is traditional sets of about 60 minutes. Because the current count was not given, it is shown for 0, 3 and 6 sessions.
- The six **planned** sessions appear only as a what-if.

| Part | Calculation | kcal/day |
|---|---|---:|
| RMR | 10 × 88.45 + 6.25 × 177.8 − 105 + 5 | 1,895.8 |
| Base (desk) | 1.4542 × 1,895.8 | 2,756.7 |
| Steps | (7,000 − 2,500) × 0.03574 ÷ 0.9 | +178.7 |
| **Maintenance, 0 current sessions** | | **2,935 → shown 2,940 (80% range 2,580–3,290)** |
| One 60-minute lifting session | 3.5 MET: 238 kcal; 5.0 MET: 393 kcal | per session |
| + 3 sessions now | 3 × 238–393 ÷ 7 = +102 to +168 | **3,040–3,100** |
| + 6 sessions now | +204 to +337 | **3,140–3,270** |
| What-if: plan 6 while doing 3 now | shown, not applied | +100 to +170 |

**Targets:** muscle gain at +0.25% of body weight a week, i.e. 0.22 kg/week ≈ +240 kcal/day.

- With 0 current sessions: about **3,190**.
- With 3 current sessions: about **3,320**.
- Forge today shows 3,520 when the six planned sessions are counted as current (NC-2).

### 3.4 Uncertainty

- **Sources.** RMR error is about ±10% for most individuals (Frankenfield 2005: Mifflin was the most reliable equation, "within 10%" in more people than any other). PAL error is about ±5–8%.
- **Combined.** SD is about 9%, so the 80% interval is about ±12%.
- **Widen the range by +3–5 points** when:
  - steps are "Not sure";
  - training is self-reported but not logged;
  - BMI ≥ 35;
  - age ≥ 65;
  - body fat is outside 10–40%.

Always show it as "2,940 (likely 2,580–3,290)".

### 3.5 Method choice (keep what exists and add a little)

The user can choose:

1. **Forge estimate** (section 3.2): the default.
2. **Classic multiplier:** today's standard method, labelled as approximate.
3. **Adjust assumptions:** edit the base PAL, step baseline and session METs, with live recalculation.
4. **Known maintenance:** an exact number, e.g. from a metabolic test or past tracking.
5. **Custom calories:** with the same safety checks.

The basis switch "Estimate / Check-ins / Your number" already exists in `src/app/nutrition/targets.tsx` and should be kept.

### 3.6 Adaptive expenditure

| Step | Rule |
|---|---|
| Calibration | Days 1–10 after a diet start or a target change of ≥ 300 kcal are excluded from the weight slope. They can show the trend, but say "early weight change is mostly water and glycogen" (Kreitzman 1992: glycogen is stored with about 3–4 parts water). |
| Window | Most recent 28 days (minimum 14 usable days, ≥ 8 weigh-ins and ≥ 60% complete days); weekly cadence. |
| Intake | Mean of **complete** days only (explicitly marked, or ≥ 90% of median with ≥ 3 meals). Show the completeness share. |
| Slope | Theil–Sen slope (median of pairwise slopes) of the weigh-ins; robust to single outliers such as salty meals or travel. |
| Observation | TDEE_obs = mean intake − slope × 7,700. SE² = SD_intake²/n_complete + (7,700 × SE_slope)²; SE_slope = residual SD / √Σ(t − t̄)². |
| Combination | Kalman filter: state = TDEE. Process noise is 75 kcal per week, so expenditure can drift. Observation variance is SE² × window/7, because consecutive windows overlap. Initial state = formula ± 9%. |
| Gate | During calibration, observations > 25% from the prior are rejected. After it, they are accepted with their own variance. |
| Output | Initial estimate, current estimate with 80% interval, confidence word from the interval width, trend (kg/week), average intake, rate, recommendation and a plain-language explanation. |
| Consent | A new target is shown as a suggestion; nothing changes until the user applies it. Optional **bounded auto-adjust**: off by default; ≤ 100 kcal per week; only when the 80% half-width < 200 kcal, ≥ 21 complete days, and the result stays within safety limits; always logged and undoable. |
| Coach | Show the last check-in result between check-ins; do not re-blend daily (NC-9). |

**Worked Kalman step:**

- Prior 2,935 ± 264; observation 2,650 ± 140.
- Gain K = 264² / (264² + 140²) = 0.78.
- Posterior **2,713 ± 124**, 80% interval 2,554–2,871.

### 3.7 Goals and macros

Order: protein → fat floor → carbs as the remainder → fiber.

**Reference weight:**

- Use actual weight if BMI < 30.
- Otherwise use the existing adjusted weight (keep `referenceWeight`).
- Use this same reference for every check (NC-12).

| Goal | Energy | Protein (g/kg ref) | Fat | Carbs | Notes |
|---|---|---|---|---|---|
| Fat loss | −0.5 to −1.0% BW/week (Helms 2014); cap 25% deficit | 1.8–2.2 if lifting (default 2.0); 1.6 otherwise | ≥ max(20% kcal, 0.6 g/kg); default 25% | remainder; warn < 3 g/kg if training hard | Jäger 2017: 2.3–3.1 g/kg may help in a hypocaloric state for lean lifters (offer as an option) |
| Muscle gain | +0.25 to +0.5% BW/week (Iraki 2019) | 1.6–2.2 (default 1.8) | 0.5–1.5 g/kg, 20–30% | ≥ 3–5 g/kg | Morton 2018: no further gain beyond about 1.62 g/kg on average |
| Maintenance | 0 | 1.6 lifting / 1.2 not | 25–30% | remainder | |
| Recomposition | 0 to −10% | 2.0 | 25% | remainder | |
| Strength | 0 or a small surplus | 1.6–2.0 (default 1.8) | 25% | 3–5 g/kg | **not** endurance |
| Endurance | from logged volume | 1.4–1.8 | ≥ 20% | scaled with daily training hours (Forge's 5–7 g/kg from Thomas 2016 not re-verified here) | Burke 2011: 30–60 g/h during sessions > 1 h, up to 90 g/h if > 2.5 h |
| General athletic | 0 | 1.6–2.0 (default 1.8) | 25% | 4–6 g/kg by weekly minutes | separate from endurance (NC-11) |
| General health | 0 | 1.2–1.6 (default 1.4) | 25–35% | remainder | |

**Applies to every goal:**

- Fiber = min(14 g per 1,000 kcal, 0.25 × carbs).
- Rounding: protein and carbs to 5 g, fat to 1 g, and adjust carbs so 4P+4C+9F is within ±10 kcal of the target.
- Alcohol: 7 kcal/g, counted inside total calories but outside the three macros. Say this when a logged day contains alcohol.

**Input formats:** each macro can be entered as g/day, g/kg, g/lb, % kcal or "custom". Store the gram value plus the original mode, so the target can follow body-weight changes when entered per kg or per lb.

**Optional targets (advanced mode):**

- sodium: show a range, do not reward minimising;
- added sugar: upper bound, e.g. < 10% kcal;
- saturated fat;
- key micronutrients, if the food database supports them.

These are tracked, not scored.

**Owner examples** (88.45 kg, computed in `results/worked.txt` and the inline check):

| Goal | kcal | Protein | Fat | Carbs | Fiber | 4/4/9 check |
|---|---:|---|---|---|---:|---:|
| Muscle gain | 3,190 | 159 g (1.8 g/kg, 20%) | 89 g (25%, 1.0 g/kg) | 438 g (5.0 g/kg) | 45 g | −1 |
| Fat loss (−0.5%/wk) | 2,450 | 177 g (2.0 g/kg) | 68 g (25%, 0.77 g/kg) | 282 g (3.2 g/kg) | 34 g | −2 |
| Maintenance / strength | 2,940 | 159 g (1.8 g/kg) | 82 g (25%) | 392 g (4.4 g/kg) | 41 g | +2 |
| General health | 2,940 | 124 g (1.4 g/kg) | 98 g (30%) | 390 g | 41 g | −2 |

### 3.8 Training vs rest days, weekday targets, calorie cycling

- **Day type** comes from the actual schedule: a logged workout, then the active program's scheduled workout, then rest. This already exists.
- **Split size** comes from the **actual** sessions per week: the active program's schedule, or logged sessions over the last 4 weeks.
- **Weekly total conserved:** rest = base − shift × td / (7 − td), with the rest-day cut capped at 15% of base. Recompute whenever the schedule changes.
- **Example** (owner, muscle gain base 3,190, 3 actual training days, +250 shift):
  - training days 3,440;
  - rest days 3,000;
  - week 22,320 vs 7 × 3,190 = 22,330 (rounding −10).
- **Weekday-specific targets:** the user can lock any days. The editor shares the remainder of 7 × base across the unlocked days, and the weekly total is shown and kept.

### 3.9 Simple and advanced modes

- **Simple:** calories and protein only, the method fixed to the Forge estimate, check-ins on.
- **Advanced:** all macros, fiber and optional targets, input formats, method choice and assumptions, split and weekday cycling, and auto-adjust settings.

### 3.10 Safety and realism warnings

| Situation | Behaviour |
|---|---|
| Age < 18 | Maintenance only by default; no deficits; suggest professional support |
| BMI < 18.5, or target BMI < 18.5 | Block fat-loss strategies; suggest maintenance or gain |
| Maintenance below the floor (1,200 / 1,500 or RMR) | Show "talk to a professional"; never present it as a normal target |
| Rate > 1% BW/week loss or > 0.5%/week gain | Existing warnings (keep) |
| PAL > 2.4 or exercise > 20 h/week | "Check your inputs"; ask for a known maintenance |
| Pregnancy or lactation, eating-disorder flags | Not covered by these formulas; route to professional advice |
| Logged intake persistently below 80% of target or below the floor | Check in gently; never award streaks or badges for it |

---

## 4. What already works and should be kept

- **Mifflin–St Jeor as the default RMR**, with exact unit conversion: metric and imperial give the same result.
- **The detailed method's structure:** RMR, lifestyle, steps, net exercise MET, then ÷ 0.9 for TEF. It is within ±4% of the reference for desk and walking profiles. NC-4 and NC-5 are targeted fixes, not a rewrite.
- **The "current vs planned" data model and `planWhatIfs`** (`plan.ts:188–223`), plus the onboarding copy "Answer for what you do now, not what you plan to do" (`ActivityStep.tsx:40`). Only the fallbacks (NC-2) are wrong.
- **The step goal is not counted until walked** (`goals.tsx:259`).
- **Safety rails:**
  - deficit capped at 25% of maintenance and ~1% of body weight a week (`targets.ts:92–96`);
  - surplus ≤ 500 kcal;
  - a fat-loss goal never turns into a surplus;
  - `evaluateAdjustment` levels (`targetEditor.ts:201–221`);
  - pace levels.
- **Consent.** Check-ins always need confirmation; when the user skips, targets never change (scenario A2).
- **Adaptive building blocks:**
  - gap-aware trend with lag correction (`adaptive.ts:44`, `:156–227`), which converges well on clean data (scenario C);
  - the sufficiency gates;
  - the weekly cap and the ignore threshold for changes under 30 kcal;
  - the explanation text (`adaptive.ts:312`).
- **Macro order (protein → fat → carbs) and the arithmetic:**
  - 4/4/9 within 2 kcal over the whole grid, with no negative grams;
  - adjusted reference weight at BMI ≥ 30;
  - higher protein in a deficit;
  - fiber at 14 g/1,000 kcal;
  - adherence counted only within ±10% kcal and ≥ 90% protein (`src/core/nutrition/adherence.ts`), so under-eating is not rewarded.
- **The basis switch** (Estimate / Check-ins / Your number) and custom maintenance validation (1,000–7,000).
- **Transparent docs** (`docs/nutrition-calculations.md`) that already label the multipliers as unvalidated approximations.

---

## 5. Brief requirements: exists / partial / missing

| Requirement | Status | Where / why |
|---|---|---|
| Separate current movement, current training (frequency, duration, type, intensity), occupation, steps, planned | **Partial** | Separate fields exist (`form.ts`, `ActivityStep.tsx`, `goals.tsx`). There is no exercise type, one `session_minutes` serves both current and planned (`goals.tsx:258`), and current falls back to planned (`plan.ts:80–83`). |
| Planned is only a what-if | **Partial** | `planWhatIfs` exists (`plan.ts:188–223`), but there are three fallbacks: `plan.ts:82`, `goals.tsx:233`, `form.ts:154` (NC-2). |
| Heavy lifting ≠ high expenditure outside the gym | **Missing** | Training points move the whole multiplier tier; "Very active … plus an active day" (`energy.ts:56–62`, `:154–183`). |
| Intensity not classified by short rests | **Missing** | `energy.ts:70`. |
| No double counting | **Partial** | Standard adds nothing on top of the multiplier. Detailed double counts heavy job + steps (NC-5) and runs + watch steps (NC-4). |
| Initial estimate with uncertainty range | **Partial** | Fixed ±10% (`targetEditor.ts:29–37`). |
| Pick Forge's method / another method / adjust assumptions / known maintenance / custom calories | **Mostly exists** | MethodPicker, ActivityLevelPicker, basis switch, custom strategy (`targetsUi.tsx`, `targets.tsx`). Assumptions (METs, PAL) are not editable. |
| Adaptive TDEE robust to missing days, noise, water/carb swings, initial water loss, inconsistent logging | **Partial** | Gap-aware EWMA with lag correction exists. It fails on initial water loss (NC-6) and partial days (NC-7). |
| 14–28-day calibration window | **Partial** | 14-day window, minimum 7 (`checkin.ts:17–18`); no calibration phase. |
| Shows initial estimate, current estimate, confidence, trend, average intake, rate, recommendation, explanation | **Partial** | All except a kcal interval. Confidence is heuristic (`adaptive.ts:208`). |
| No target change without consent; optional bounded auto-adjust | **Consent: exists; auto-adjust: missing** | `requiresConfirmation`; scenario A2. |
| Goals: fat loss, muscle gain, maintenance, recomposition, strength, endurance, general athletic, general health | **Partial** | All exist (`targets.ts:206–235`), but athletic = endurance (NC-11). |
| Protein, carbs, fat, fiber, plus optional micros, sodium, sugar | **Partial** | P/C/F/fiber targets exist. Sodium and sugar are tracked on foods only (`migrations.ts:430–431`); no micronutrient targets. |
| Targets as g/day, g/kg, g/lb, % or custom | **Partial** | g/day input only; % and g/kg shown as hints (`editor.tsx`). |
| Evidence-informed protein, sufficient fat | **Exists (one bug)** | `targets.ts:206–250`. The fat check is inconsistent (NC-12). |
| Protein and fat first, then carbs | **Exists** | `targets.ts:347–353`. |
| Explain 4P+4C+9F, fiber, alcohol, rounding | **Partial** | 4/4/9 (`targetEditor.ts:270`) and fiber notes exist; alcohol and rounding are not explained. |
| Training vs rest targets from the ACTUAL schedule | **Partial** | Day type uses the actual schedule; split amounts use the planned count (NC-10). |
| Weekday-specific targets | **Missing** | `nutrition_targets.day_type` is all / training / rest only. |
| Calorie cycling with a consistent weekly total | **Partial** | Consistent only when actual days = planned days. |
| Simple and advanced modes | **Missing** | No nutrition UI mode. Standard vs detailed is a calculation choice, not a mode. |
| Warnings for unrealistic timelines and unsafe targets | **Partial** | Pace and adjustment levels exist. Under-18, underweight, sub-floor maintenance and extreme PAL are missing (NC-15 to NC-17). |
| Never reward very low intake | **Partial** | Adherence ±10% does not reward it, but 940- and 1,000-kcal targets are presented as normal (NC-16). |

---

## 6. References

**Verified** means the record (title, journal, year, PMID or DOI) was confirmed through PubMed E-utilities or the FAO site. "Abstract read" means the specific claim used here was checked in the abstract text, saved in `$OUT/refs/`.

| # | Reference | Verified | Used for |
|---|---|---|---|
| 1 | FAO/WHO/UNU. *Human energy requirements*. Report of a Joint Expert Consultation, Rome 2001 (FAO Food and Nutrition Technical Report Series 1, 2004), chapter 5, www.fao.org/3/y5686e/y5686e07.htm | **Full text read** | Office-worker day 36.7/24 = 1.53, with 1 h walking at PAR 3.2 and 8 h sitting at 1.5. Moderately active day 1.76; vigorous 2.25. Bands 1.40–1.69 / 1.70–1.99 / 2.00–2.40. One hour of daily moderate-to-vigorous exercise raises PAL from 1.55 to 1.75. Masons and construction workers are classed as moderately active. Modal PAL 1.60 (Black 1996). |
| 2 | Mifflin MD et al. A new predictive equation for resting energy expenditure in healthy individuals. *Am J Clin Nutr* 1990;51:241–7. PMID 2305711 | Record | RMR equation |
| 3 | Frankenfield D et al. Comparison of predictive equations for RMR in healthy nonobese and obese adults: a systematic review. *J Am Diet Assoc* 2005;105:775–89. PMID 15883556 | **Abstract read** | Mifflin is the most reliable, within 10% in more people than any other equation; errors in individuals remain |
| 4 | Black AE et al. Human energy expenditure in affluent societies: an analysis of 574 doubly-labelled water measurements. *Eur J Clin Nutr* 1996;50:72–92. PMID 8641250 | **Abstract read** | Limits of daily expenditure about 1.2 and 4.5 × BMR |
| 5 | Hall KD, Chow CC. Estimating changes in free-living energy intake and its confidence interval. *Am J Clin Nutr* 2011;94:66–74. PMID 21562087 | **Abstract read** | Daily weights over > 28 days needed for a 95% CI < 300 kcal/day |
| 6 | Hall KD. What is the required energy deficit per unit weight loss? *Int J Obes* 2008;32:573–6. PMID 17848938 | **Abstract read** | The 3,500 kcal/lb rule is not constant |
| 7 | Thomas DM et al. Can a weight loss of one pound a week be achieved with a 3500-kcal deficit? *Int J Obes* 2013;37:1611–3. PMID 23628852 | **Abstract read** | The 3,500-kcal rule overestimates loss |
| 8 | Hall KD et al. Quantification of the effect of energy imbalance on bodyweight. *Lancet* 2011;378:826–37. PMID 21872751 | Record | Dynamic weight-change model |
| 9 | Kreitzman SN et al. Glycogen storage: illusions of easy weight loss… *Am J Clin Nutr* 1992;56(1 Suppl):292S–293S. PMID 1615908 | **Abstract read** | Glycogen bound with 3–4 parts water; explains early loss |
| 10 | Morton RW et al. Protein supplementation and resistance training-induced gains… meta-analysis. *Br J Sports Med* 2018;52:376–84. PMID 28698222 | **Abstract read** | No further fat-free-mass gain beyond about 1.62 g/kg/day |
| 11 | Jäger R et al. ISSN position stand: protein and exercise. *J Int Soc Sports Nutr* 2017;14:20. PMID 28642676 | **Abstract read** | 1.4–2.0 g/kg/day; 2.3–3.1 g/kg/day in a hypocaloric state |
| 12 | Helms ER et al. Evidence-based recommendations for natural bodybuilding contest preparation. *J Int Soc Sports Nutr* 2014;11:20. PMID 24864135 | **Abstract read** | Loss of 0.5–1% BW/week; 2.3–3.1 g/kg LBM protein; 15–30% fat |
| 13 | Iraki J et al. Nutrition recommendations for bodybuilders in the off-season. *Sports* 2019;7:154. PMID 31247944 | **Abstract read** | Gain of 0.25–0.5% BW/week; protein 1.6–2.2 g/kg; fat 0.5–1.5 g/kg; carbs ≥ 3–5 g/kg |
| 14 | Burke LM et al. Carbohydrates for training and competition. *J Sports Sci* 2011;29 Suppl 1:S17–27. PMID 21660838 | **Abstract read** | 30–60 g/h during longer sessions; up to 90 g/h for > 2.5 h |
| 15 | Tudor-Locke C et al. How many steps/day are enough? For adults. *Int J Behav Nutr Phys Act* 2011;8:79. PMID 21798015 | **Abstract read** | 100 steps/min as the moderate-intensity floor; 7,000–8,000 steps/day |
| 16 | Tudor-Locke C et al. A step-defined sedentary lifestyle index: < 5000 steps/day. *Appl Physiol Nutr Metab* 2013;38:100–14. PMID 23438219 | Record | Sedentary step threshold |
| 17 | Pontzer H et al. Constrained total energy expenditure and metabolic adaptation to physical activity. *Curr Biol* 2016;26:410–7. PMID 26832439 | **Abstract read** | Total expenditure plateaus at high activity; argues against stacking tiers |
| 18 | Kozey S et al. Errors in MET estimates… using 3.5 ml/kg/min as the baseline. *J Phys Act Health* 2010;7:508–16. PMID 20683093 | Abstract in refs | Why net METs are relative to the person's own RMR |

**Records only; content not checked in this audit:**

- Thomas DT, Erdman KA, Burke LM. ACSM joint position statement: Nutrition and athletic performance. *Med Sci Sports Exerc* 2016;48:543–68 (PMID 26891166), and the JAND version (PMID 26920240). Forge cites these for its 5–7 g/kg endurance carbs.
- Herrmann SD et al. 2024 Adult Compendium of Physical Activities. *J Sport Health Sci* 2024;13:6–12 (PMID 38242596). The MET values themselves were not verified.
- Pontzer H et al. *Science* 2021;373:808–12 (PMID 34385400).
- Westerterp KR. Diet induced thermogenesis. *Nutr Metab* 2004;1:5 (PMID 15507147).
- Slater G, Phillips SM. *J Sports Sci* 2011;29 Suppl 1:S67–77 (PMID 21660839). The abstract gives no numeric ranges.
- Kerksick CM et al. ISSN nutrient timing. 2017 (PMID 28919842).

**Not verified:**

- NASEM 2023 *Dietary Reference Intakes for Energy*: equations and PAL bands. nap.nationalacademies.org redirects to a blocked host.
- IOM 2005 PAL categories.
- Byrne 2005: no PubMed hit.
- Compendium MET values.

---

### Files

Probes in `$OUT`:

- `energy.probe.ts`
- `adaptive.probe.ts`
- `coach.probe.ts`
- `macros.probe.ts`
- `split.probe.ts`
- `edge2.probe.ts`

Results in `$OUT/results/`:

- `reproduce.txt`
- `all_combinations.json`
- `matrix.md` / `matrix.json`
- `edge.txt`, `edge2.txt`
- `adaptive.txt` / `adaptive.json`
- `coach_preview.txt`
- `macros.txt`, `split.txt`
- `proposed_adaptive.txt`
- `worked.txt`

Scripts in `$OUT/scripts/`:

- `pubmed.sh`
- `proposed_adaptive.py`
- `worked.py`

Sources in `$OUT/refs/`:

- `fao_ch5.htm`, `fao_ch5.txt`
- `abstracts*.txt`
- `pubmed_check*.txt`
