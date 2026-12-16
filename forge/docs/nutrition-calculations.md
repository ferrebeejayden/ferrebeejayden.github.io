# Nutrition calculations

How Forge 1.6 estimates maintenance calories, refines it from logged food and weight, turns it
into a calorie target and macros, and keeps the result safe. It replaces the 1.5 page after the
phase 12 nutrition audit (`docs/qa/phase12-audit/nutrition-calc.md`, issues NC-1 to NC-21).

Code lives in `src/core/nutrition/` (`rmr`, `forgeEstimate`, `energy`, `days`, `expenditure`,
`checkinDecision`, `targets`, `macroFormats`, `weekly`, `safety`) and
`src/features/nutrition/plan.ts` / `checkin.ts`.
Tests pin the numbers on this page (`tests/forgeEstimate.test.ts`, `adaptiveKalman`,
`nutritionPlanning`, `nutritionRepo16`, `nutritionAudit`, `tdeeRegression`, `onboarding`), with
expected values worked out independently of the code.

Values marked **engineering default** are Forge's assumptions. They are reasonable, explained
and editable where it matters, but they are not verified constants.

## Summary

- **Current, not planned (NC-2).** Maintenance counts what the person does now; a planned routine
  is a what-if. An older profile that never said how it trains now counts as "unknown": no
  training, a range reaching up to the plan, and one question.
- **Forge estimate (default):** RMR × a base for the work day (no walking) + steps above 2,500 +
  each kind of training by type and minutes, each counted once, with an 80 % range from the parts.
- **Adaptive expenditure:** complete days and weigh-ins over 28 days, a robust slope and a Kalman
  filter; calibration days left out; honest refusals.
- **Consent:** targets never change without the person, except an optional auto-adjust (off by
  default, at most 100 kcal a week, undoable).
- **Macros:** protein → fat floor → carbs → fiber on one reference weight; 4P + 4C + 9F within
  ±10 kcal.
- **Safety:** no deficit under 18 or below BMI 18.5, no target weight below BMI 18.5, a floor, and
  "talk to a professional" when maintenance is under it. Pregnancy, breastfeeding and eating
  disorders are not covered, and the app says so.
- **Precision:** exact unit conversions, nothing rounded before the last step; energy shown to
  10 kcal, macros in whole grams.

## What is asked (current vs planned)

| Group | Stored in | Used for maintenance? |
| --- | --- | --- |
| Body: sex, age, height, weight, optional body fat | profile, body measurements | yes |
| Work day now: desk, on your feet, physical, heavy | `profile.occupation` | yes (base) |
| Steps now: average a day, or "not sure" with a daily-life level | `profile.avg_steps`, `nutrition_json.notSureLevel` | yes |
| Training now: per type (weights, circuits, running, cycling, swimming, sport, walking), times a week, minutes; effort for cardio only; "do your steps include workouts?" | `profile.current_activity_json` (with `current_sessions_per_week` kept in step) | yes |
| Plans: training days, session length, step goal | `profile.training_days`, `session_minutes`, `preferences.step_goal` | **never**: what-ifs only |

With 4 or more weeks of logged workouts, the targets screen offers them as a suggestion for
"what you do now". The person accepts it; it is never applied by itself.

## Resting energy

Mifflin–St Jeor (Mifflin et al. 1990), weight in kg, height in cm, age in years:

```
men:   10 × weight + 6.25 × height − 5 × age + 5
women: 10 × weight + 6.25 × height − 5 × age − 161
```

Katch–McArdle (`370 + 21.6 × lean mass in kg`) is used only when body fat is between 5 % and
50 % (NC-17), with the note "estimated body fat is not exact". Outside that range Forge uses
Mifflin–St Jeor and says why. Mifflin–St Jeor was within 10 % in more adults than other equations,
but individual errors remain (Frankenfield et al. 2005).

## The Forge estimate (default)

```
Base      = RMR × base PAL for the work day
Steps     = max(0, steps − 2,500) × kcal per step
            kcal per step = (3.5 × 3.5 × kg ÷ 200 − 1.4 × RMR ÷ 1,440) ÷ 100 ÷ 0.9
Exercise  = Σ sessions a week × minutes × (MET × 3.5 × kg ÷ 200 − 1.4 × RMR ÷ 1,440) ÷ 0.9 ÷ 7
Maintenance = Base + Steps + Exercise
```

**Base PAL.** It includes digestion and incidental movement but not walking.

- Desk: the FAO/WHO/UNU office-worker day is 36.7 PAR-hours ÷ 24 = 1.53 and includes 1 hour of
  walking at PAR 3.2 (FAO/WHO/UNU 2004, chapter 5). Replacing that hour with 1 hour at PAR 1.4
  gives 34.9 ÷ 24 = **1.454**.
- On your feet +0.10, physical work +0.15, heavy work +0.275 (**engineering defaults**). They
  cover non-walking work only, because walking comes from steps. This fixes NC-5, where a heavy
  job's walking was counted twice.
- Check: a desk base with 6,000 steps gives 1.527 × RMR, close to the FAO office day's 1.53.

**Steps.** Walking at 3.5 MET and 100 steps a minute (the moderate-intensity floor in
Tudor-Locke et al. 2011). The 1.4 × RMR already inside the base is subtracted, and
the result is divided by 0.9 so the food eaten to fuel it is counted too. The 2,500-step baseline
is an **engineering default**. Unknown steps use a typical number for the work day (desk 6,000,
on your feet 9,000, physical 11,000, heavy 12,000); "not sure" uses the daily-life level picked
(4,000, 6,500, 9,000, 11,500 or 14,000). Both widen the range.

**Exercise.** Net METs (MET above the resting energy already in the base). This is the reason
for net rather than gross METs (Kozey et al. 2010). The MET values are **engineering defaults**
taken from the Compendium of Physical Activities; the values themselves were not re-verified.

| Type | Easy | Moderate | Hard |
| --- | ---: | ---: | ---: |
| Weights (traditional sets) | 3.5–5.0 band, no effort question | | |
| Circuits | 4.3 | 6.0 | 8.0 |
| Running | 8.3 | 9.8 | 11.0 |
| Cycling | 5.8 | 7.5 | 10.0 |
| Swimming | 5.8 | 7.0 | 9.8 |
| Sport | 6.0 | 7.0 | 8.0 |
| Walking (as a workout) | 3.0 | 3.5 | 5.0 |

- Weights use the middle of the band (4.25). The band's spread goes into the range. Effort is not
  asked for weights: a lifting session's cost depends little on how close the sets are to failure
  (NC-3).
- When the step count includes workouts, walks and runs are counted through steps only (NC-4).
  Weights, cycling, swimming and sport are still costed as sessions.
- Training adds its own cost only. It never moves the whole day to a higher activity tier, so
  heavy lifting does not imply high expenditure outside the gym (Pontzer et al. 2016 also argue
  against stacking activity tiers).

### Uncertainty

Each part's standard deviation is combined:

```
SD   = √((0.08 × Base)² + (0.06 × Base)² + SD_steps² + SD_training² + SD_bodyfat²)
SD_steps    = 0.15 × Steps when known, else 2,500 × kcal per step
SD_training = Σ sessions × (cost at high MET − cost at low MET) ÷ 2 ÷ √3 ÷ 7
80 % range  = Maintenance ± (1.2816 × SD + extra × Maintenance)
```

The 8 % and 6 % are **engineering defaults**: Mifflin–St Jeor is within about 10 % for most
adults (Frankenfield et al. 2005), and the audit put activity error at about 5–8 %. Extra width
(**engineering defaults**, each added to the half-width as a share of maintenance):

| Reason | Extra |
| --- | ---: |
| Steps not known | 4 % |
| Training self-reported, not from logs | 3 % |
| BMI 35 or more | 3 % |
| Age 65 or more | 3 % |
| Body fat used and outside 10–40 % | 3 % |

When current training is unknown, the range also reaches up to what the planned sessions would add.

### Plausibility warnings (NC-17)

- Weight, height or age not positive: no estimate.
- Total over 2.4 × RMR: "people rarely sustain this for long". FAO/WHO/UNU put sustainable PAL at
  2.40 or less, and Black et al. (1996) found limits of about 1.2–4.5 × BMR.
- More than 20 hours of exercise a week, or more than 40,000 steps a day: "check the number".
- Body fat outside 5–50 %: not used.
- Under 18: the equations were built for adults.

## Method choices

The targets screen offers five choices. The basis switch "Estimate / Check-ins / Your number" is
kept.

1. **Forge estimate** (default, above).
2. **Classic multiplier:** RMR × 1.2, 1.375, 1.55, 1.725 or 1.9, labelled approximate. These are
   conventional coefficients without primary validation; their bands are wide.
3. **Adjust assumptions:** the base PAL for the work day (1.3–2.0), the step baseline (0–6,000),
   one MET for weights (2.5–8) and a scale for cardio METs (0.5–1.5). Edits outside these bounds
   are ignored. They are saved in `preferences.nutrition_json` and can be switched off without
   losing them.
4. **Known maintenance:** a number from a metabolic test or past tracking
   (`goals.maintenance_override_kcal`).
5. **Custom calories:** macros set by hand, with the same safety checks.

With the classic multiplier, Forge suggests a level from current training (hours a week weighted
light 0.5, moderate 0.7, hard 1.0), the work day and steps, as in 1.5. Planned sessions and the
step goal never change it.

## Worked example: the owner

Male, 21, 5 ft 10 in (177.8 cm), 195 lb (195 × 0.45359237 = 88.4505 kg), desk job, about 7,000
steps a day that do not include gym time, no regular cardio, weights in 60-minute sessions.
Six sessions are **planned**; how many are done now was not given, so 0, 3 and 6 are shown.

| Part | Calculation | kcal a day |
| --- | --- | ---: |
| RMR | 10 × 88.4505 + 6.25 × 177.8 − 5 × 21 + 5 | 1,895.76 |
| Base (desk) | 1,895.76 × 34.9 ÷ 24 | 2,756.74 |
| Steps | (7,000 − 2,500) × 0.0397167 | +178.72 |
| **Maintenance, 0 sessions now** | | **2,935.47 → 2,940 (likely 2,580–3,290)** |
| One session | 3.5 MET 238.3 · 4.25 MET 315.7 · 5.0 MET 393.1 | per session |
| 3 sessions now | + 3 × 315.69 ÷ 7 = +135.30 | **3,070.77 → 3,070** |
| 6 sessions now | + 6 × 315.69 ÷ 7 = +270.60 | **3,206.06 → 3,210** |
| What-if: plan 6 while doing 3 | shown, never applied | +135 |

1.5 showed BMR ≈ 1,900, multiplier 1.725 and maintenance ≈ 3,270 because the six planned
sessions were read as six current ones. The audit's expected bands are 2,940 with none, 3,040–3,100
with three and 3,140–3,270 with six. All three results above fall inside them.

Calorie targets from these (recomposition −100, rounded to 10): 2,840 with none, 2,970 with three
and 3,110 with six. A lean bulk (+250) gives 3,190, 3,320 and 3,460.

Macros at 2,840 kcal (fat loss and muscle building together, a recomposition): protein 2.0 g/kg ×
88.45 = 177 g; fat 25 % = 79 g; carbs (2,840 − 708 − 711) ÷ 4 = 355 g; fiber min(14 × 2.84 = 40,
0.25 × 355 = 88) = 40 g. Check: 4 × 177 + 4 × 355 + 9 × 79 = 2,839 kcal.

In onboarding, the same person answering "six weight sessions now, 6,000 steps" gets 3,166 →
3,170 (likely 2,710–3,620, the range wider because training is self-reported).

## Adaptive expenditure (weekly check-in)

| Step | Rule |
| --- | --- |
| Calibration | Days 1–10 after a diet start, the first target, or a target change of 300 kcal or more are left out. Early weight change is mostly water and glycogen (glycogen is stored with about 3–4 parts water, Kreitzman et al. 1992). |
| Window | The latest 28 days after any calibration days. Needs at least 14 complete days, at least 60 % of usable days complete, and 8 weigh-ins. Otherwise Forge says exactly what is missing and keeps the estimate. |
| Complete days | Marked "Yes" or "Fasted" on "Was this day fully logged?", or not marked but at least 90 % of the usual day with food in 3+ meals (**engineering defaults**). The usual day is the median of marked days when there are 5 or more, else of all logged days. Other days are left out, never counted as zero. The share of complete days is shown. |
| Intake | Mean of complete days. |
| Slope | Theil–Sen: the median of every pairwise slope of the daily weigh-ins, so one salty meal can't swing it. |
| Observation | expenditure = mean intake − slope × 7,700 kcal/kg. SE² = SD_intake² ÷ n + (7,700 × SE_slope)², SE_slope = residual SD ÷ √Σ(t − t̄)², at least 60 kcal. |
| Filter | Kalman, state = maintenance. Starts at the formula ± 9 %; drifts 75 kcal a week. Each observation's variance is SE² × 28 ÷ 7, because weekly windows overlap (the first observation is treated the same way, which is conservative). |
| Gates | An observation outside 1.1–4.5 × RMR is not used (Black et al. 1996). While calibrating (the 10 + 28 days after a start), an observation more than 25 % from the estimate is rejected, and a move up while eating below the estimate, or down while eating above it, waits for clean data. |
| Output | Starting estimate, current estimate with its 80 % range, confidence (high under ± 150 kcal, moderate under ± 300, else low), trend, average intake, share of complete days, recommendation and a plain explanation. |

The 7,700 kcal/kg rule is a short-term approximation; over months it overstates change because
expenditure adapts (Hall 2008; Thomas et al. 2013; Hall et al. 2011). It is only used here to turn
a 4-week slope into energy.

Worked Kalman step: start 2,800 ± 9 % (SD 252), observation 3,125 with SE 60 inflated × 4
(variance 14,400). Gain = 252² ÷ (252² + 14,400) = 0.815; estimate 2,800 + 0.815 × 325 ≈ 3,065;
SD ≈ 108, 80 % range ± 139.

### Synthetic scenario results

`tests/adaptiveKalman.test.ts` simulates people with a known true maintenance (weight follows
energy balance plus seeded day-to-day water noise) and runs weekly check-ins. Over 25 seeds:

| Scenario | Result |
| --- | --- |
| Maintenance, formula 300 low | within ± 150 of the truth from day 55 (worst seen 95) |
| Gain, formula 200 high | within ± 150 from day 55 (worst 100) |
| 30 % of days half-logged | within ± 150 from day 55; counting every day would read about 310 kcal low |
| A third of days not logged | within ± 150 from day 55 (worst 122) |
| Audit scenario A (start 2,900, truth 2,600 then 2,400, 1.5 kg water drop, ± 0.58 kg noise) | never above 2,900 while calibrating (1.5 went to 3,108); error ≤ 175 by day 69 (mean 87), ≤ 150 by day 90 |
| Water drop with an exact formula | never pushed up during the cut |
| Formula too low during a cut | waits at the formula until calibration ends, then catches up by day 55 |
| Surplus start with water gain | never pushed down |
| One weigh-in a week | refuses (needs 8 in 28 days); two a week works |
| Under 60 % complete days, or 10 days of data | refuses and says what is missing |

The 80 % range held the truth in at least 80 % of check-ins from day 55.

### Check-in decision (NU-14)

- Five one-tap 1–5 questions (hunger, energy, training performance, recovery, how doable the plan
  is) and "my goal changed". They are stored with the check-in (`answers_json`); the estimate's
  details are stored in `details_json`.
- Not enough data or an unused observation: keep the target.
- Goal changed: hold, and review targets for the new goal.
- In a deficit, any strain signal (hunger 4–5, or energy, performance or recovery 1–2) stops
  further cuts. A plan that is hard to keep up (1–2) eases the deficit by up to 100 kcal, never
  above the estimate.
- Otherwise move toward the goal target by at most 150 kcal a week. Changes under 50 are ignored.
  Never below the floor.
- Maintenance under the floor: hold, and suggest a doctor or dietitian.
- Optional auto-adjust (`preferences.nutrition_json`): off by default. It applies at most 100 kcal
  a week, only when the 80 % half-width is under 200 kcal, with 21 or more complete days, no strain
  signal and within the safety limits. Each change is logged in the check-in history and can be
  undone.
- The coach shows the last stored check-in between check-ins. It does not re-run it daily (NC-9).
- One suggestion at a time (NU-8). Priority: an automatic adjustment from the last week (so it can
  be undone), then a pending check-in, a due check-in, the one-time "how do you train now?" question,
  and a targets review only when no check-in is waiting. Check-in prompts and nutrition coaching
  can each be turned off in Nutrition settings.

## Goals and macros

**Order:** protein → fat floor → carbs as the remainder → fiber.

**Reference weight (NC-12).** Actual weight below BMI 30. At BMI 30 or more, an adjusted weight:
ideal (BMI 25) + 0.25 × (actual − ideal). With a known body fat, lean mass ÷ 0.85 when lower. The
same reference is used for protein, the fat floor, carb ranges and the editor's checks.

**Calories** follow the body-composition goals. Fat loss −500, muscle gain +250, recomposition (or
fat loss with muscle gain) −100, maintenance 0. With no body-composition goal (strength,
endurance, general athletic, general health), calories stay at maintenance. Custom deficits and
surpluses are allowed with warnings, within the safety limits below.

**Protein** (g per kg of reference weight) is the highest need of all selected goals:

| Goal | Lifts | Doesn't lift |
| --- | ---: | ---: |
| Fat loss | 2.0 | 1.6 |
| Recomposition | 2.0 | 2.0 |
| Muscle building | 1.8 | 1.8 |
| Strength, general athletic, endurance | 1.6 | 1.6 |
| Cardio fitness | 1.6 | 1.4 |
| Maintenance, general health and others | 1.6 | 1.2 |

Any lifting deficit raises protein to at least 2.0 g/kg. Gains plateau around 1.62 g/kg (Morton
et al. 2018). 1.4–2.0 g/kg is the general range for exercising people, with more in a deficit
(Jäger et al. 2017; Helms et al. 2014). 1.6–2.2 g/kg is the off-season bodybuilding range (Iraki
et al. 2019).

**Fat** starts at 25 % of calories, within 20–35 % and at least 0.5 g/kg (Iraki et al. 2019:
0.5–1.5 g/kg). General athletic keeps fat at 25 % or more.

**Carbs** fill the rest, checked against a range:

- lifting: 3–5 g/kg (Iraki et al. 2019: at least 3–5);
- endurance: 5–7 g/kg (from Thomas et al. 2016; the figure was not re-checked in 1.6);
- general athletic (not endurance, NC-11): 4–6 g/kg, the band moving from 4–5 at 120 training
  minutes a week or less to 5–6 at 600 or more (**engineering default**);
- no lifting: 45–65 % of calories.

Outside the range, Forge moves energy between carbs and fat within fat's limits and flags what it
cannot fix.

**Fiber** = min(14 g per 1,000 kcal, 0.25 × carbs) (NC-13). Fiber sits inside carbs, so it adds no
calories of its own.

**Energy check.** 4 × protein + 4 × carbs + 9 × fat must be within ±10 kcal of the calorie target.
Whole-gram rounding moves it by at most about 6.5 kcal. A logged day can differ for other reasons,
and the app explains them: alcohol has 7 kcal per g but no macro of its own, labels often count
fiber at about 2 kcal per g, and each label number is rounded.

**Formats.** Macros can be entered in g/day, g/kg, g/lb or % of calories. Grams are stored, with
the entry in `basis_json`. Per-kg and per-lb entries follow body weight: carbs refill the same
calories, and the change is shown as a review, never applied silently.

**Optional limits** (`extras_json`): a sodium range, a sugar limit and a saturated fat limit (g or
% of calories). Food data has total sugar only, not added sugar, so the sugar limit is compared
with total sugar and the app says so. Lower sodium is never praised. Forge sets no default numbers.

**Simple and advanced.** Simple shows calories and protein. Advanced adds carbs, fat, fiber,
formats, the training/rest split, weekday targets and the optional limits.

**Training and rest days (NC-10).** The split is built from the actual training days: sessions
scheduled in the next 4 weeks, else workouts logged in the last 4 weeks. The planned weekdays are
never used to size it. Each week the split is rebuilt for that week's training days (a logged
workout, else the schedule, else the training weekdays), so the week always adds up to 7 × the
daily target. The rest-day cut is capped at 15 % of the daily target and never goes below the floor.

**Weekday targets.** Seven numbers with locks. Locked days keep their number. The rest of the
weekly total is shared among the open days in proportion, rounded to 10, with the rounding put on
the largest open day, so the week adds up exactly. They are saved as `day_type = 'weekday'` rows,
which 1.5 ignores.

**Saved targets are never changed silently.** When the calculation now differs noticeably (100
kcal or more and 4 % or more, or a big protein change), a review shows old and new numbers and
why. Nothing changes until the person chooses. The review is paused while current training is
unknown.

## Calorie target and safety limits

Target = maintenance + adjustment, rounded to 10 kcal.

- **Under 18:** maintenance only, with a note that a doctor or dietitian can help with weight
  goals. Weight-loss target weights are not accepted.
- **Adult BMI under 18.5:** no deficit and a supportive note. A target weight under BMI 18.5 can't
  be set; one saved earlier shows the note.
- **Deficit cap:** the smaller of 25 % of maintenance and about 1 % of body weight a week. The
  surplus is capped at 500.
- **Floor:** the higher of estimated resting energy and 1,200 kcal (women) or 1,500 kcal (men).
- **Maintenance under the floor:** no target is suggested. The app says to talk to a doctor or
  dietitian (NC-16).
- Very low intake is never rewarded. Adherence counts ±10 % around the target, never "the lower
  the better".
- **Projections (NC-20)** come from the adaptive estimate when there is one. The 80 % band combines
  the estimate's uncertainty carried into the rate, 0.4 kg of trend noise and 2 % rate drift per
  week (**engineering defaults**), so it widens with the horizon. A goal date is shown as a range;
  when the slow end does not reach the goal, Forge does not give a latest date.
- Not covered: pregnancy, breastfeeding and eating disorders. The targets, check-in and onboarding
  screens say so and point to a doctor or dietitian. This is general information, not medical
  advice.

## Insights (NU-4)

- The period ends yesterday. Today is shown on its own as "so far today".
- When any day in the period is marked complete, averages and adherence use complete days only
  (the same rule as the check-in). Days marked "not fully logged" are always left out, and the app
  counts them.
- Days under target are split into "under target on complete days" and "may just be partly
  logged", so incomplete logging is not read as eating less.

## Existing users (upgrade from 1.5.1)

- Saved targets are never rewritten. New behaviour appears as a review.
- `tdee_method` null or `'advanced'` (the 1.5 detailed method) is read as the Forge estimate, its
  corrected successor. `'standard'` stays the classic multiplier. Stored values are not changed.
- `current_sessions_per_week` null means "unknown", never "same as planned". It is counted as no
  training with a wider range, and the app asks once. A number saved in 1.5 is read as that many
  weight sessions of the saved length.
- The 1.5 "Day fully logged" list (kv `nutrition.complete_days`) still reads as complete. Marking
  a day complete or fasted still writes it, so a backup opened in 1.5 shows the same days.
- The first 1.6 check-in starts from the last 1.5 estimate (± 9 %) if there is one.
- New storage uses migration v12 only: `nutrition_days`, `profile.current_activity_json`,
  `preferences.nutrition_json`, `nutrition_targets.weekday / basis_json / extras_json`,
  `nutrition_checkins.answers_json / details_json`. All are nullable and ignored by 1.5.

## Engineering defaults

Work-day adders (+0.10 / +0.15 / +0.275), the 2,500-step baseline, typical and "not sure" steps,
the MET table, the weights band 3.5–5.0, the ±15 % cardio spread, the 8 % / 6 % SDs and the
widening amounts, the complete-day rule, the Kalman start (±9 %), drift (75 kcal a week) and SE
floor (60 kcal), the calibration direction rule, check-in caps (150, 50, ease 100), auto-adjust
limits, the 15 % rest-day cap, general athletic carbs, projection noise and drift, and protein
of 1.2 g/kg without lifting (1.4 for cardio fitness).

## References

Statuses are from the phase 12 audit (`docs/qa/phase12-audit/nutrition-calc.md`, section 6):
**read** means the claim used here was checked in the full text or abstract; **record** means only
the citation was confirmed.

1. FAO/WHO/UNU. *Human energy requirements*. FAO Food and Nutrition Technical Report Series 1,
   2004, chapter 5. **Read** (office day 1.53 with 1 h walking at PAR 3.2; PAL ≤ 2.40).
2. Mifflin MD et al. *Am J Clin Nutr* 1990;51:241–7. PMID 2305711. **Record.**
3. Frankenfield D et al. *J Am Diet Assoc* 2005;105:775–89. PMID 15883556. **Read.**
4. Black AE et al. *Eur J Clin Nutr* 1996;50:72–92. PMID 8641250. **Read** (about 1.2–4.5 × BMR).
5. Hall KD, Chow CC. *Am J Clin Nutr* 2011;94:66–74. PMID 21562087. **Read.**
6. Hall KD. *Int J Obes* 2008;32:573–6. PMID 17848938. **Read.**
7. Thomas DM et al. *Int J Obes* 2013;37:1611–3. PMID 23628852. **Read.**
8. Hall KD et al. *Lancet* 2011;378:826–37. PMID 21872751. **Record.**
9. Kreitzman SN et al. *Am J Clin Nutr* 1992;56(1 Suppl):292S–293S. PMID 1615908. **Read**
   (glycogen with 3–4 parts water).
10. Morton RW et al. *Br J Sports Med* 2018;52:376–84. PMID 28698222. **Read.**
11. Jäger R et al. *J Int Soc Sports Nutr* 2017;14:20. PMID 28642676. **Read.**
12. Helms ER et al. *J Int Soc Sports Nutr* 2014;11:20. PMID 24864135. **Read.**
13. Iraki J et al. *Sports* 2019;7:154. PMID 31247944. **Read.**
14. Tudor-Locke C et al. *Int J Behav Nutr Phys Act* 2011;8:79. PMID 21798015. **Read**
    (100 steps a minute).
15. Pontzer H et al. *Curr Biol* 2016;26:410–7. PMID 26832439. **Read.**
16. Kozey S et al. *J Phys Act Health* 2010;7:508–16. PMID 20683093. **Read.**
17. Thomas DT, Erdman KA, Burke LM. ACSM position statement. *Med Sci Sports Exerc*
    2016;48:543–68. PMID 26891166. **Record** (source of the 5–7 g/kg endurance carbs).
18. Herrmann SD et al. 2024 Adult Compendium of Physical Activities. *J Sport Health Sci*
    2024;13:6–12. PMID 38242596. **Record** (MET values not verified).

**Not verified, not used for any number here:** NASEM 2023 *Dietary Reference Intakes for Energy*
(equations and PAL bands; the source could not be opened during the audit), IOM 2005 PAL
categories, Byrne et al. 2005, the Compendium MET values themselves, and the Joslin 2018 adjusted
body weight (carried over from 1.5, not re-checked).
