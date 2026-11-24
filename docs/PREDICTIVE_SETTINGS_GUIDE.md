# Predictive settings and local calibration: what they do

For clinic administrators and doctors. The API reference is in `backend/docs/api-routes.md` (Predictive analytics, Phase 4); the
design notes and the test record are in `docs/PREDICTIVE_UPGRADE_PLAN.md`. The models themselves are described in `ai-engine/README.md`
and `docs/ML_VALIDATION_REPORT.md`.

## Why this exists

The risk models were trained on public datasets and checked on US survey data. `docs/ML_VALIDATION_REPORT.md` shows that on a different
population their probabilities can be badly off (too high, in the cases tested), even when they rank patients sensibly. A fixed 30% and 60%
cut is therefore arbitrary for a new clinic. These tools let the clinic move the cut-offs within hard limits, see how the models are doing on
its own patients, and, when there is enough data, correct a model's scores in a recorded and reversible way.

## Administrator: Predictive settings (sidebar, administrators only)

- **Model score bands** for diabetes, heart disease and kidney disease: the score at which a result becomes "medium" and "high". Allowed range
  10 to 50 for medium and 30 to 90 for high, with high at least 10 above medium. Defaults are 30 and 60, so nothing changes until you edit.
  The bands move **only the model's own category**. A guideline result (for example a diabetic HbA1c) or a published score (IDRS, KFRE) is never
  made less severe by them: the more severe of the two is always shown.
- **Care-gap check intervals**: the longest gap between two results before a check shows as overdue, per rule. 30 days up to twice the default,
  never above 730. Leave empty for the default. Defaults: HbA1c and blood pressure readings 183 days (HbA1c is checked every 91 days while the last value is
  7.0% or more), the annual kidney, UACR and lipid checks 365 days. For the kidney recheck while eGFR is falling the default of 365 days is the interval for an
  eGFR of 45 or more; the guideline minimum is shorter below that (183 days from 30 to under 45, 91 days under 30, KDIGO 2024 Figure 13), and a change here
  can shorten but never loosen those shorter intervals.
- **Follow-up window** (30 to 730 days, default 90): how old an assessment must be before it is compared with later results.
- Every change needs a **reason** and is kept in the history with your name, the time and the old and new values. Assessments store the settings
  version they were made under, so an old result stays readable after a change. Lists do not recompute old categories: they say "settings changed
  since" so a new assessment can be run.

## Doctor: "How well is this model doing here?"

A collapsed panel at the bottom of the predictive page. For your assigned patients it compares each model score with what a **later structured
lab result** in the record showed (diabetes: HbA1c 6.5% or more, or fasting glucose 126 mg/dL or more; kidney: eGFR under 60 or UACR 30 mg/g or
more). Heart disease has no structured outcome in the record, so nothing is reported for it. **A single later abnormal test is not a diagnosis:
ADA requires confirmation and KDIGO requires abnormality for at least 3 months, so these rates overstate true disease.** The panel also counts the
stricter group with a repeat abnormal result (diabetes: at least two abnormal later results; kidney: two at least 90 days apart) beside the main number.

Read it with its limits in mind, which the panel repeats:

- Only patients who were tested again are included (verification bias). A patient with no later test is left out, never counted as negative.
- Patients who already met the definition when assessed are left out, so existing diagnoses are not counted as correct predictions.
- Tests are often ordered because of the condition, and the later result may come from the same test that fed the score, so agreement looks better
  than it would for screening.
- Samples are small. Rates need at least 30 patients; AUROC and the calibration line need at least 50 patients with a later abnormal result and 50 with none, otherwise
  the panel says "Not enough data yet" and shows counts only.

Condition cards show a **locally adjusted** badge when an adjustment is active (the original score is one click away) and the bands that the
category was judged against.

## Administrator: Local calibration

When the clinic has at least 100 patients with a later abnormal result and 100 with none for a condition, you can **propose** an intercept adjustment (one shift
of the scores). With at least 200 of each, a slope adjustment is also possible. The 100 + 100 floor is borrowed from the literature on validating a
model (Collins 2016, Vergouwe 2005; Snell 2021 and Riley 2024 say 200 + 200 is often needed for precise calibration), not from an updating-specific rule,
and even 100 + 100 leaves the shift uncertain by roughly a third in odds either way (about 22% at 200 + 200). Because a single later abnormal test is
not a diagnosis, the "events" overstate true disease and the shift inherits that bias, so read the proposal with that in mind. The bootstrap interval shown
with each proposal is the measure of how precise it is. A proposal shows the fitted values with intervals, and before and
after figures on the same patients (apparent, so optimistic) and cross-validated (the fairer guide). Below the minimum the page says exactly why
nothing can be proposed. **Activating** needs a confirmation: from the next assessment doctors see adjusted scores, with the original kept.
**Retiring** returns to the model's own scores. Only one adjustment per condition is active at a time; each is audit-logged and versioned.
An adjustment changes the model score only, never guideline or published-score results.

There is no real outcome data in the demo database, so the performance panel will show "Not enough data yet" there. Nothing is fabricated.
