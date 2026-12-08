# Nutrition calculations

How Forge estimates maintenance calories, turns it into a calorie target and macros for one or
several goals, and how the weekly check-in refines it. Code: `src/core/nutrition/energy.ts`
(maintenance and the activity suggestion), `src/core/nutrition/targets.ts` (calorie target and
macros), `src/core/nutrition/goals.ts` (several goals), `src/core/nutrition/targetEditor.ts`
(target options, rates, review comparison), `src/core/nutrition/adaptive.ts` (check-in),
`src/features/nutrition/plan.ts` (profile → plan, review). Tests: `tests/tdeeRegression.test.ts`,
`tests/multiGoal.test.ts` and `tests/nutritionAudit.test.ts` reproduce every number on this page.

## Summary

- **Standard method (default):** resting energy (Mifflin–St Jeor) × one activity multiplier.
  Nothing is added on top: the multiplier already covers walking, exercise and digestion.
- **Detailed method (optional):** resting energy + everyday movement (without walking) + walking
  + training + digestion, each counted once. It never uses an overall multiplier.
- **Activity level** is suggested from current training (weighted by effort), the work day and
  current steps. Six lifting sessions a week alone do not make someone "very active". The person
  can choose another level; plans they have not started are what-ifs only.
- **Targets:** maintenance, −100, −200, −300, −500, a custom deficit, a small surplus (+250) or a
  custom surplus, with the expected weekly rate.
- **Several goals:** calories follow the body-composition goals; protein follows the highest need
  of all goals; fat stays within 20–35 % of calories; carbs fill the rest within a range for the
  training; fiber is 14 g per 1,000 kcal and sits inside carbs.
- **Precision:** calculations use exact unit conversions; energy is shown to 10 kcal, maintenance
  with a ±10 % range, macros in whole grams.
- **Saved targets are never rewritten.** When the calculation now differs noticeably, Forge shows
  "Review your targets" with old and new numbers; nothing changes until the person chooses.

## Resting energy

Mifflin–St Jeor (Mifflin et al. 1990), weight in kg, height in cm, age in years:

```
men:   10 × weight + 6.25 × height − 5 × age + 5
women: 10 × weight + 6.25 × height − 5 × age − 161
```

With a plausible body-fat percentage (over 3 % and under 60 %), Katch–McArdle is used instead:
`370 + 21.6 × lean mass (kg)`. Mifflin–St Jeor predicted resting energy within 10 % of measured
in more non-obese and obese adults than other equations (Frankenfield et al. 2005); its overall
accuracy was about 82 %, lower in obesity (Frankenfield 2013). Forge says: "within ±10 % for about
4 in 5 adults; individual error can be larger".

## Standard method (default)

```
maintenance = resting energy × multiplier
```

| Level | Multiplier | Description shown |
| --- | ---: | --- |
| Sedentary | 1.2 | Desk day, few steps, little or no exercise |
| Lightly active | 1.375 | Some exercise, or an active job or many steps |
| Moderately active | 1.55 | Regular training most of the week |
| Very active | 1.725 | Lots of hard training plus an active day |
| Extremely active | 1.9 | Very hard daily training and physical work |

These are the conventional "Harris–Benedict activity coefficients" (described as such by
Ramirez-Marrero et al. 2014). **No primary validation was found**; Forge labels them
approximations. They behave like a physical activity level (PAL = total ÷ resting): the FAO/WHO/UNU
(2004) bands are 1.40–1.69 sedentary/light, 1.70–1.99 active, 2.00–2.40 vigorous, and NASEM (2023)
uses inactive 1.0–< 1.53, low active 1.53–< 1.68, active 1.68–< 1.85, very active 1.85–< 2.50. A
PAL total already includes digestion (FAO/WHO/UNU: "BMR times PAL is equal to TEE"), so Forge
never adds digestion, walking or training to a multiplier.

### Activity suggestion

From what the person does **now** (`suggestActivity`):

```
hard-equivalent hours  H = sessions a week × minutes ÷ 60 × effort weight
                           (light 0.5, moderate 0.7, hard 1.0)
exercise points          H < 1 → 0 · 1–< 3 → 1 · 3–< 6 → 2 · 6–< 9 → 3 · ≥ 9 → 4
work points              desk 0 · standing 1 · physical 2 · heavy 3
step points              < 7,500 → 0 · 7,500–12,499 → 1 · ≥ 12,500 → 2
daily-life points        max(work, steps)
level                    min(4, exercise + daily life) → sedentary … extremely active
```

- Effort weights reflect that much of a lifting session is rest between sets.
- Work and steps take the maximum, not the sum: a physical job and many steps are largely the same
  movement.
- Step bands follow Tudor-Locke & Bassett (2004): 7,500–9,999 "somewhat active", > 12,500 "highly
  active". The brief suggested 12,000 for the top band; Forge uses the published 12,500.
- Unknown steps count as under 7,500. Without a work-day answer, the older activity answer is
  mapped (sedentary and lightly active → desk, moderately active → standing, active → physical,
  very active → heavy).
- Planned sessions and the step goal never change the suggestion; they are what-ifs.
- A level the person picks (`profile.standard_activity`) wins; the suggestion stays visible.

## Detailed method (optional)

```
maintenance = (resting + everyday movement + walking + training) ÷ (1 − 0.10)
digestion   = maintenance − (resting + everyday movement + walking + training)
```

| Part | Formula | Basis |
| --- | --- | --- |
| Resting | Mifflin–St Jeor / Katch–McArdle | Mifflin et al. 1990 |
| Everyday movement (no walking, no exercise, no digestion) | resting × f; desk f = 0.28 | FAO/WHO/UNU 2004 office-worker day (derived below); other levels are **Forge assumptions** |
| Walking | steps × 0.00035 kcal × kg | ACSM walking equation, net 0.1 mL/kg/m ≈ 0.5 kcal/kg/km; 0.7 m step length is an **assumption** |
| Training | sessions × minutes × (MET − 1) × 3.5 × kg ÷ 200 ÷ 7 | Compendium: 3.5 MET (02054) for typical lifting, 6.0 MET (02050) for hard sessions; net of resting |
| Digestion | 10 % of intake | Westerterp 2004: 5–15 % of daily expenditure on a mixed diet; 10 % is the midpoint |

Everyday movement factors: desk 0.28 (derived), lightly active 0.35, standing 0.45, physical 0.60,
heavy 0.80 (assumptions chosen so a typical day without exercise lands inside the matching
FAO/WHO/UNU band). When the work-day answer is set, it chooses the factor in both methods.

Desk derivation: the FAO/WHO/UNU Table 5.1 office-worker day has PAL 36.7 ÷ 24 = 1.53 and
includes 1 h walking at PAR 3.2. Removing walking (2.2 ÷ 24 = 0.092) and digestion (≈ 10 % of the
total, 0.153) leaves 1.53 − 1 − 0.092 − 0.153 ≈ 0.28 × resting energy. Only the sitting/office,
walking, driving and light-leisure rows of that table were confirmed; the other rows were not
checked line by line.

Training uses net METs because resting energy is already counted. 1 MET is defined as 3.5
mL/kg/min; Byrne et al. (2005) measured a mean resting value of 2.6 mL/kg/min, so MET-based
energy can be overstated by about a third. Device "active calories" and logged cardio are not
added, so nothing is counted twice.

### Why standard is the default

| | Standard | Detailed |
| --- | --- | --- |
| Inputs | resting energy, one level | resting energy, work day, steps, sessions, minutes, effort |
| Assumptions | one conventional multiplier | factor per work day, step length, METs, 10 % digestion |
| Double counting risk | none (one number for the whole day) | avoided by design (each part once) |
| Validated? | multipliers are conventional, not validated | only the desk factor is derived; the rest are assumptions |
| Typical difference | — | within about 10 % of standard (example: +6 %) |

Both are estimates with about ±10 % uncertainty; the detailed one shows where energy goes but adds
assumptions rather than accuracy. The standard method is simpler to explain and matches what most
people expect. The weekly check-in replaces either one with the person's own data.

## Worked example (the reported case)

Male, 21 years, 5 ft 10 in, 195 lb, six 60-minute lifting sessions a week at moderate effort,
6,000 steps a day, desk day. Goals: consistent habits (primary), fat loss, muscle building.

Exact conversions: 195 × 0.45359237 = 88.45051215 kg; 70 × 2.54 = 177.8 cm. Resting energy:
10 × 88.45051215 + 6.25 × 177.8 − 5 × 21 + 5 = 1,895.76 kcal (shown as ≈ 1,900).

### Standard

H = 6 × 1 h × 0.7 = 4.2 → 2 exercise points; desk 0, 6,000 steps 0 → daily life 0. Level 2:
**moderately active**.

| Level | × | Maintenance |
| --- | ---: | ---: |
| Sedentary | 1.2 | 2,270 |
| Lightly active | 1.375 | 2,610 |
| **Moderately active (suggested)** | **1.55** | **2,940** (likely 2,640–3,230) |
| Very active | 1.725 | 3,270 |
| Extremely active | 1.9 | 3,600 |

### Detailed (desk day)

| Part | kcal (exact) | Shown |
| --- | ---: | ---: |
| Resting | 1,895.8 | 1,900 |
| Everyday movement 0.28 × resting | 530.8 | +530 |
| Walking 6,000 × 0.00035 × 88.45 | 185.7 | +190 |
| Training 6 × 60 × 2.5 × 3.5 × 88.45 ÷ 200 ÷ 7 | 199.0 | +200 |
| Digestion (10 %) | 312.4 | +310 |
| **Maintenance** (PAL 1.65) | 3,123.7 | **3,120** (likely 2,810–3,440) |

With the older "lightly active" answer and no work day saved, everyday movement is 0.35 × resting
(663.5) and maintenance ≈ 3,270 (PAL 1.73). Choosing "Desk" gives the numbers above.

### What Forge 1.2 showed, and why

Forge 1.2 (formula version 2, kept as `estimateTdeeV2`) used resting × 1.25 for everyday movement
plus every step, training and 10 % digestion: 1,896 + 474 + 186 + 199 + 306 = **3,061**, target
2,960 (−100). Its daily-life factors (1.2–1.5) were not calibrated to a reference day, and its
protein came from the primary goal only: consistent habits gave 1.4 g/kg = 124 g, carbs filled the
rest (456 g), fat 0.8 g/kg (71 g). The new default is ≈ 2,940, between the FAO/WHO/UNU-calibrated
detailed estimate (3,120) and the "lightly active" multiplier (2,610).

### Target options (standard maintenance 2,938.4)

| Option | Target | Expected change |
| --- | ---: | --- |
| Maintenance | 2,940 | about stable |
| −100 | 2,840 | about 0.1 kg (0.2 lb) a week |
| −200 | 2,740 | about 0.2 kg (0.4 lb) a week |
| −300 | 2,640 | about 0.3 kg (0.6 lb) a week |
| −500 | 2,440 | about 0.5 kg (1.0 lb) a week |
| Small surplus +250 | 3,190 | about 0.2 kg (0.5 lb) a week |
| Custom deficit / surplus | maintenance ± 25 kcal steps, within the safety limits | |

Rates use 7,700 kcal per kg (3,500 kcal per lb). That is a short-term approximation: over months it
overstates the change because expenditure adapts (Hall et al. 2011; Thomas et al. 2013).

### Macros for the three goals

Fat loss + muscle building → recomposition-style −100 kcal: **2,840 kcal**.

| | Grams | g/kg | % energy | Rule |
| --- | ---: | ---: | ---: | --- |
| Protein | 177 | 2.0 | 25 % | highest need: fat loss, 2.0 g/kg |
| Fat | 79 | 0.89 | 25 % | 25 % default, within 20–35 % |
| Carbs | 355 | 4.0 | 50 % | remainder; inside 3–5 g/kg for lifting |
| Fiber | 40 | — | (in carbs) | 14 × 2.84 |

4 × 177 + 4 × 355 + 9 × 79 = 2,839 kcal. The habits goal changes nothing here: it never lowers
protein or calories for someone who lifts.

## Several goals

**Calories** come from the body-composition goals only (`defaultStrategyForGoals`):

- fat loss + muscle building (any order) → recomposition-style small deficit (−100);
- otherwise the highest-ranked of fat loss (−500), muscle building (+250), recomposition (−100),
  maintenance (0);
- no body-composition goal → maintenance.

Conflicts (fat loss vs muscle building, fat loss vs strength, endurance vs muscle, deficits vs
performance) are explained with what Forge does about them. None is blocked.

**Protein** (g per kg of reference weight a day) is the highest need across all goals:

| Goal | Lifts | Doesn't lift |
| --- | ---: | ---: |
| Fat loss | 2.0 | 1.6 |
| Recomposition | 2.0 | 2.0 |
| Muscle building | 1.8 | 1.8 |
| Strength, athletic, endurance | 1.6 | 1.6 |
| Cardio fitness | 1.6 | 1.4 |
| Maintenance, general health, mobility, recovery, habits | 1.6 | 1.2 |

Any lifting deficit (adjustment ≤ −50 kcal) raises protein to at least 2.0 g/kg. Why: Morton et
al. (2018) found gains plateau around 1.62 g/kg (95 % CI 1.03–2.20), hence 1.6 for anyone who lifts;
1.8 for muscle building sits inside 1.6–2.2 (Iraki et al. 2019) and 1.4–2.0 (Jäger et al. 2017);
deficits need more (Jäger: 2.3–3.1 g/kg may be needed; Helms et al. 2014: 2.3–3.1 g/kg of lean
mass), so 2.0 g/kg of body weight is a conservative floor. 1.2 g/kg without lifting is Forge's
choice: above the 0.8 g/kg RDA and inside 1.2–2.0 for active people (Thomas et al. 2016).

**Reference weight.** With a known body-fat percentage, lean mass ÷ 0.85 (lean mass at a typical
15 % body fat) when lower than body weight. Without it, at BMI ≥ 30 an adjusted body weight:
ideal (BMI 25) + 0.25 × (actual − ideal) (Joslin 2018; Dobbie et al. 2026). The basis is shown.
Example: 140 kg, 178 cm → 79.2 + 0.25 × 60.8 = 94.4 kg → 189 g at 2.0 g/kg (1.35 g per kg of
actual weight). Joslin lists 1.0–1.5 g/kg adjusted for adults with obesity and no reliable data
above 2 g/kg adjusted; Forge's maximum is 2.0.

**Fat** starts at 25 % of calories, stays within the AMDR of 20–35 % (IOM 2005) and at least
0.5 g/kg (Iraki et al. 2019: 0.5–1.5 g/kg).

**Carbs** are the remainder, checked against a range: 3–5 g/kg for lifting (Thomas et al. 2016
"light"; Iraki et al. 2019 "≥ 3–5"), 5–7 g/kg with an endurance or athletic goal (Thomas et al.
2016 "moderate"), 45–65 % of calories without lifting. Above the range, the extra moves to fat (up
to 35 %); below it, fat is lowered toward 20 % first. Whatever cannot be fixed within those limits
is flagged, not hidden.

**Fiber** is 14 g per 1,000 kcal (the basis of the IOM Adequate Intake). Forge counts fiber inside
carbohydrate, as US labels and USDA data do, so `kcal = 4 × protein + 4 × carbs + 9 × fat` and the
fiber target adds nothing. Each of protein, fat, carbs and fiber can be edited; the others
rebalance to keep that equation.

### Five combinations (same person, standard maintenance 2,938.4)

| Goals | Calories | Protein | Fat | Carbs | Fiber |
| --- | --- | --- | --- | --- | --- |
| Consistency + fat loss + muscle building | recomposition −100 → 2,840 | 177 g · 2.0 g/kg (fat loss) · 25 % | 79 g · 25 % | 355 g · 4.0 g/kg · 50 % | 40 g |
| Strength + fat loss | fat loss −500 → 2,440 | 177 g · 2.0 g/kg (fat loss) · 29 % | 68 g · 25 % | 280 g · 3.2 g/kg · 46 % | 34 g |
| Muscle building + endurance | lean bulk +250 → 3,190 | 159 g · 1.8 g/kg (muscle) · 20 % | 87 g · 25 % | 443 g · 5.0 g/kg · 56 % | 45 g |
| Recomposition + general health | recomposition −100 → 2,840 | 177 g · 2.0 g/kg (recomposition) · 25 % | 79 g · 25 % | 355 g · 4.0 g/kg · 50 % | 40 g |
| Maintenance + strength | maintenance → 2,940 | 142 g · 1.6 g/kg (strength) · 19 % | 82 g · 25 % | 409 g · 4.6 g/kg · 56 % | 41 g |

With endurance, carbs at 25 % fat would fall just short of 5 g/kg, so fat is lowered slightly
(87 g, 24.5 %) to reach it.

## Calorie target and safety limits

Target = maintenance + adjustment, rounded to 10 kcal. Forge marks an adjustment **not suitable**
and explains why when the target is below the calorie floor (the higher of estimated resting
energy and 1,200 kcal for women / 1,500 kcal for men), the loss is faster than about 1 % of body
weight a week, the deficit is more than 25 % of maintenance, or the surplus is more than 500 kcal.
Garthe et al. (2011) found slower loss (0.7 % vs 1.4 % of body weight a week) preserved lean mass
better; Helms et al. (2014) suggest 0.5–1 % a week; Iraki et al. (2019) suggest gaining about
0.25–0.5 % a week, which the +250 kcal small surplus matches for most adults.

## Weekly check-in (adaptive)

Unchanged in approach: average logged intake (unlogged days skipped, not counted as zero) minus the
energy implied by the smoothed, gap-aware weight trend (lag-corrected) gives observed expenditure.
Phase 9.1 adds:

- **Enough data first:** at least 7 fully logged days and 3 weigh-ins before an observation can
  move maintenance; otherwise the check-in says what is missing and maintenance stays.
- **Confidence** in words (low < 0.4 ≤ moderate < 0.7 ≤ high). Maintenance moves 0.6 × confidence
  of the way toward the observation.
- **Implausible results** (more than 25 % from the current estimate, usually missed logging) count
  at half confidence.
- Changes are capped at 150 kcal a week and are **never applied without the person** (Apply or
  Keep current).

## Precision and rounding

Calculations keep full precision: unit conversions use 0.45359237 kg per lb and 2.54 cm per in,
and nothing is rounded before the last step. Display rounds energy to 10 kcal (including every
part of the breakdown), shows maintenance with a ±10 % range, macros in whole grams and rates to
0.1 kg / 0.1 lb.

## Existing users

- Saved targets (`nutrition_targets`) are never changed by a formula update. `targetsReview()`
  compares the target in effect with what the calculation gives now; it only reads.
- "Review your targets" appears (Nutrition › Targets, Nutrition settings, and as a short notice on
  Home once "What's new" has been dismissed) only when the target in effect was calculated (not
  set by hand, by a coach or by a check-in), there is no training/rest split, and the difference
  is noticeable (≥ 100 kcal and ≥ 4 %, or protein ≥ 15 g and ≥ 10 %). "Use new targets" saves a
  new calculated row from today (history kept); "Keep mine" hides that comparison until the
  numbers change.
- Profiles without `tdee_method` use the standard method; without `occupation`, the older activity
  answer is mapped; without `training_intensity`, moderate.
- The check-in starts from the latest adaptive estimate, else the maintenance stored with the
  targets, else the current plan, so a formula change never jumps an existing check-in.
- No schema change: Phase 9.1 uses the nullable profile fields added in migration v9 and the
  existing key-value table for a dismissed review.

## Assumptions and items not validated

| Item | Status |
| --- | --- |
| Standard multipliers 1.2–1.9 | conventional; no primary validation found |
| Activity suggestion points and effort weights | Forge's rule (brief's algorithm), not validated |
| Everyday movement factors except desk | Forge assumptions within FAO/WHO/UNU bands |
| Desk factor 0.28 | derived from FAO/WHO/UNU Table 5.1 (four rows confirmed) |
| 0.7 m step length | assumption; the 0.413/0.415 × height factor was not confirmed |
| Digestion 10 % of intake | midpoint of 5–15 % (Westerterp 2004) |
| 3.5 / 6.0 MET for lifting | Compendium values; 1 MET may overstate resting energy (Byrne 2005) |
| Protein 1.2 g/kg without lifting, 1.4 g/kg cardio | Forge choices within cited ranges |
| Reference weight lean mass ÷ 0.85 | Forge convention for lean-mass based targets |
| Barakat et al. 2020 protein figure | not confirmed; only the main argument is used |
| Iraki et al. 2019 surplus of 10–20 % | only partly confirmed; Forge uses +250 kcal |
| IOM 2005 PAL categories | seen only in secondary sources; NASEM 2023 bands are used instead |

## References

1. Mifflin MD, St Jeor ST, Hill LA, Scott BJ, Daugherty SA, Koh YO. A new predictive equation for
   resting energy expenditure in healthy individuals. Am J Clin Nutr. 1990;51(2):241–247.
   PMID 2305711.
2. Frankenfield D, Roth-Yousey L, Compher C. Comparison of predictive equations for resting
   metabolic rate in healthy nonobese and obese adults: a systematic review. J Am Diet Assoc.
   2005;105(5):775–789. PMID 15883556.
3. Frankenfield DC. Bias and accuracy of resting metabolic rate equations in non-obese and obese
   adults. Clin Nutr. 2013;32(6):976–982. PMID 23631843.
4. Ramirez-Marrero FA, Edens KL, Joyner MJ, Curry TB. Obes Control Ther. 2014.
   PMID 25844399; PMC4383286. (Describes the multipliers as conventional activity coefficients.)
5. FAO/WHO/UNU. Human energy requirements: Report of a Joint FAO/WHO/UNU Expert Consultation,
   Rome, 17–24 October 2001. Food and Nutrition Technical Report Series 1. Rome: FAO; 2004.
   https://www.fao.org/4/y5686e/y5686e00.htm (chapter 5: y5686e07.htm).
6. National Academies of Sciences, Engineering, and Medicine. Dietary Reference Intakes for
   Energy. Washington, DC: The National Academies Press; 2023.
   https://nap.nationalacademies.org/read/26818
7. Westerterp KR. Diet induced thermogenesis. Nutr Metab (Lond). 2004;1:5.
   doi:10.1186/1743-7075-1-5.
8. American College of Sports Medicine. ACSM's Guidelines for Exercise Testing and Prescription.
   11th ed. Wolters Kluwer; 2021. (Walking equation; the book text itself was not checked.)
9. Hall C, Figueroa A, Fernhall B, Kanaley JA. Energy expenditure of walking and running:
   comparison with prediction equations. Med Sci Sports Exerc. 2004;36(12):2128–2134.
   PMID 15570150.
10. Ainsworth BE, Haskell WL, Herrmann SD, et al. 2011 Compendium of Physical Activities: a second
    update of codes and MET values. Med Sci Sports Exerc. 2011;43(8):1575–1581.
    doi:10.1249/MSS.0b013e31821ece12.
11. Herrmann SD, Willis EA, Ainsworth BE, et al. 2024 Adult Compendium of Physical Activities: a
    third update of the energy costs of human activities. J Sport Health Sci. 2024;13(1):6–12.
    PMID 38242596.
12. Byrne NM, Hills AP, Hunter GR, Weinsier RL, Schutz Y. Metabolic equivalent: one size does not
    fit all. J Appl Physiol. 2005. PMID 15831804.
13. Tudor-Locke C, Bassett DR Jr. How many steps/day are enough? Preliminary pedometer indices for
    public health. Sports Med. 2004;34(1):1–8. doi:10.2165/00007256-200434010-00001.
14. Morton RW, Murphy KT, McKellar SR, et al. A systematic review, meta-analysis and
    meta-regression of the effect of protein supplementation on resistance training-induced gains
    in muscle mass and strength in healthy adults. Br J Sports Med. 2018;52(6):376–384.
    doi:10.1136/bjsports-2017-097608.
15. Jäger R, Kerksick CM, Campbell BI, et al. International Society of Sports Nutrition Position
    Stand: protein and exercise. J Int Soc Sports Nutr. 2017;14:20.
    doi:10.1186/s12970-017-0177-8.
16. Helms ER, Aragon AA, Fitschen PJ. Evidence-based recommendations for natural bodybuilding
    contest preparation: nutrition and supplementation. J Int Soc Sports Nutr. 2014;11:20.
    doi:10.1186/1550-2783-11-20.
17. Thomas DT, Erdman KA, Burke LM. American College of Sports Medicine Joint Position Statement:
    Nutrition and Athletic Performance. Med Sci Sports Exerc. 2016;48(3):543–568.
    doi:10.1249/MSS.0000000000000852. (Also J Acad Nutr Diet. 2016;116(3):501–528.)
18. Institute of Medicine. Dietary Reference Intakes for Energy, Carbohydrate, Fiber, Fat, Fatty
    Acids, Cholesterol, Protein, and Amino Acids. Washington, DC: The National Academies Press;
    2005. doi:10.17226/10490.
19. Hall KD, Sacks G, Chandramohan D, et al. Quantification of the effect of energy imbalance on
    bodyweight. Lancet. 2011;378(9793):826–837. PMID 21872751.
20. Thomas DM, Martin CK, Lettieri S, et al. Can a weight loss of one pound a week be achieved with
    a 3500-kcal deficit? Commentary on a commonly accepted rule. Int J Obes. 2013;37(12):1611–1613.
    doi:10.1038/ijo.2013.51.
21. Garthe I, Raastad T, Refsnes PE, Koivisto A, Sundgot-Borgen J. Effect of two different
    weight-loss rates on body composition and strength and power-related performance in elite
    athletes. Int J Sport Nutr Exerc Metab. 2011;21(2):97–104. PMID 21558571.
22. Barakat C, Pearson J, Escalante G, Campbell B, De Souza EO. Body recomposition: can trained
    individuals build muscle and lose fat at the same time? Strength Cond J. 2020;42(5):7–21.
    doi:10.1519/SSC.0000000000000584.
23. Iraki J, Fitschen P, Espinar S, Helms E. Nutrition recommendations for bodybuilders in the
    off-season: a narrative review. Sports (Basel). 2019;7(7):154. doi:10.3390/sports7070154.
24. Joslin Diabetes Center. Clinical Nutrition Guideline for Overweight and Obese Adults. 2018.
25. Dobbie LJ, et al. EASO/EFAD/ECPO consensus statement on incretin-based therapies. Lancet
    Diabetes Endocrinol. 2026. doi:10.1016/S2213-8587(26)00122-1.
