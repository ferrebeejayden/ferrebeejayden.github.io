# Nutrition calculations

How Forge estimates maintenance calories, builds a calorie target and macros on top of it, and
what changed in the Phase 9 audit. Code: `src/core/nutrition/energy.ts` (maintenance),
`src/core/nutrition/targets.ts` (calorie target and macros), `src/core/nutrition/targetEditor.ts`
(the target editor), `src/features/nutrition/plan.ts` (profile → plan). Tests:
`tests/nutritionAudit.test.ts` reproduces every number on this page.

## The model

Maintenance (total daily energy expenditure, TDEE) has five parts, each counted once:

| Part | How it's estimated |
| --- | --- |
| Resting (BMR) | Mifflin–St Jeor; Katch–McArdle when body fat is known |
| Everyday movement | BMR × (activity factor − 1). Activity factors 1.2 / 1.25 / 1.3 / 1.4 / 1.5 describe movement that is **not** walking, workouts or digestion: standing, chores, fidgeting, a physical job |
| Walking | every step × 0.00035 kcal × body weight (kg), from the first step (≈ 0.03 kcal a step at 88 kg) |
| Training | net MET energy: (MET − 1) × 3.5 × kg ÷ 200 per minute. Resistance training 3.5 MET. Weekly total ÷ 7 |
| Digestion (thermic effect of food) | about 10 % of what is eaten at maintenance |

Because digestion is a share of the total, the total is solved rather than added:

```
maintenance = (BMR + everyday movement + walking + training) ÷ (1 − 0.10)
digestion   = maintenance − (BMR + everyday movement + walking + training)
```

The estimate is shown as a range of about ±10 % (rounded to 10 kcal), because equations like
these are typically within ±10 % for most people. Weekly check-ins replace it with an adaptive
estimate from logged intake and the weight trend once there is enough data; their range narrows
from about ±10 % to ±4 % as confidence grows.

## Audit: what was wrong

Before the audit the formula was:

```
maintenance = BMR × activity factor + (steps − 3,500) × 0.00035 × kg + training
```

The 1.2 sedentary factor had to cover digestion **and** the first 3,500 steps of the day. That
undercounted both:

- **Digestion alone is ≈ 10 % of intake** (≈ 0.15 × BMR at maintenance), and 3,500 steps are
  another ≈ 0.05–0.06 × BMR for an average adult. Together they need about 0.21 × BMR, while the
  factor provided 0.20 × BMR for digestion, steps **and** all other daily movement.
- **The resulting physical activity levels were too low.** A sedentary person with a few thousand
  steps and regular training came out at PAL ≈ 1.2–1.3. FAO/WHO/UNU (2004) put sedentary or
  light-activity lifestyles at PAL 1.40–1.69, and the IOM (2005) estimated energy requirement
  for the example below is 2,827 kcal even at its "sedentary" level.
- **It disagreed with Health.** Health counts walking energy from every step
  (`walkingKcalFromSteps`), while maintenance ignored the first 3,500.

Nothing was double counted before or after: training and walking were already separate from the
activity factor. The error was an omission (digestion and the first 3,500 steps), so the fix adds
those two terms explicitly instead of inflating the activity factors.

## Worked example

21 years, male, 178 cm, 88.3 kg (shown as 195 lb), sedentary job, about 4,000 steps a day, six
60-minute weight-training sessions a week, goal body recomposition (−100 kcal).

| | Before the audit | After the audit |
| --- | ---: | ---: |
| BMR: 10 × 88.3 + 6.25 × 178 − 5 × 21 + 5 | 1,895.5 | 1,895.5 |
| Everyday movement: 1,895.5 × 0.2 | 379.1 | 379.1 |
| Walking | (4,000 − 3,500) × 0.00035 × 88.3 = 15.5 | 4,000 × 0.00035 × 88.3 = 123.6 |
| Training: 6 × (2.5 × 3.5 × 88.3 ÷ 200 × 60) ÷ 7 | 198.7 | 198.7 |
| Digestion | not counted | 2,596.9 ÷ 0.9 − 2,596.9 = 288.5 |
| **Maintenance** | **2,489** | **2,885** (likely 2,600–3,170) |
| Physical activity level (maintenance ÷ BMR) | 1.31 | 1.52 |
| Recomposition target (−100, rounded to 10) | 2,390 | 2,790 |
| Macros (protein · carbs · fat · fiber) | 177 · 261 · 71 · 33 g | 177 · 361 · 71 · 39 g |

For comparison, the same person with common calculator multipliers: Mifflin × 1.375 ("lightly
active") = 2,606, × 1.55 ("moderately active") = 2,938, × 1.725 = 3,270. IOM 2005 estimated
energy requirement: 2,827 ("sedentary") to 3,087 ("low active"). The new estimate of 2,885 sits
inside that band; the old 2,489 sat below all of them.

Protein, fat and fiber are unchanged in method: protein 2.0 g/kg for recomposition
(88.3 × 2.0 ≈ 177 g), fat the larger of 20 % of calories and 0.8 g/kg (71 g), carbs the rest,
fiber 14 g per 1,000 kcal.

## Current vs target steps, current vs planned training

Maintenance describes what the person does **now**:

- **Steps** come from `profile.avg_steps` (what they walk now; Nutrition › Targets offers to use
  the last two weeks of synced step data). When it is empty, a typical count for the activity
  level is used and labelled as such. The **step goal** (`preferences.step_goal`) is never part of
  maintenance; it is shown as a what-if.
- **Training** uses `profile.current_sessions_per_week`. When it is empty (every profile created
  before Phase 9), the planned training days are used, exactly as before. Planned days that differ
  from current sessions are shown as a what-if.

What-ifs (`whatIf`, `planWhatIfs`) compute a scenario next to the unchanged base and never change
targets. In the example:

- walking 8,000 steps a day instead of 4,000: +137 kcal (4,000 × 0.00035 × 88.3 ÷ 0.9);
- training 4 times a week instead of 6: −74 kcal (2 × 231.8 ÷ 7 ÷ 0.9).

## Your own maintenance

`goals.maintenance_override_kcal` (1,000–7,000 kcal) replaces the estimate when set, for example
from a coach or months of tracking. Order of precedence in the target editor: the person's own
number, then the check-in (adaptive) estimate, then the formula; the person can switch between
them. The override is kept when the primary goal changes or setup is redone.

## Calorie target and safety limits

Target = maintenance + adjustment (quick choices: maintenance, −100, −200, −300, −500, +150,
+200, +300, or custom). The editor marks an adjustment **not suitable** and explains why when:

- the target is below the calorie floor: the higher of estimated BMR and 1,200 kcal (women) /
  1,500 kcal (men);
- the loss rate is faster than 1 % of body weight a week;
- the deficit is more than 25 % of maintenance;
- the surplus is more than 500 kcal.

It adds a **caution** when the target is within 10 % of BMR, the surplus is over 300 kcal, or the
direction works against the primary goal. The custom control only allows adjustments within the
limits. Expected weekly change uses 7,700 kcal per kg and is an estimate.

Macro edits keep calories equal to 4 × protein + 4 × carbs + 9 × fat: changing protein or fat
moves carbs, changing carbs moves fat, changing calories moves carbs first, then fat, then
protein. Fiber follows 14 g per 1,000 kcal when it was on that guideline. Not suitable: protein
under 0.8 g/kg, fat under 15 % of calories or 0.5 g/kg. Caution: protein under 1.6 g/kg with a
lifting goal, fat under 20 % of calories, carbs under 50 g, fiber under 10 g per 1,000 kcal, or
macros that don't add up to the calories.

## Compatibility

- Stored targets are not recalculated automatically. Existing people keep their saved numbers
  until they choose "Update targets", redo setup, or accept a check-in.
- The weekly check-in starts from the latest adaptive estimate, else the stored maintenance on
  the active targets, else the formula, so a formula change never jumps an existing check-in.
- No columns were renamed or removed; Phase 9 only added nullable columns and JSON fields.
