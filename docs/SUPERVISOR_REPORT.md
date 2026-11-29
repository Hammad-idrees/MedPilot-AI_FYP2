# MedPilot AI: Predictive Analytics Upgrade — Progress Report

Branch: `feat/predictive-upgrade` (on top of `dev-ocr-improvements`). Date: 27 November 2026.

## 1. What was asked

Make the predictive analytics module more accurate and more customisable, using only free and local methods (no paid APIs, no hosted models, no
non-commercial model weights), and find better uses for it than a single risk score.

## 2. Short summary

The module started as three small machine-learning models (diabetes, heart disease, kidney disease) trained on 270–768 patients each, taking 4–8 inputs.
It now has five layers, built and tested one phase at a time:

1. **Structured risk profile and published scores.** Smoking, family history, waist, activity, blood-pressure treatment and known diabetes are now explicit
   fields. Three published, free, interpretable scores use them: the Indian Diabetes Risk Score (IDRS), the Kidney Failure Risk Equation (KFRE) and the
   Pooled Cohort Equations for 10-year heart risk (PCE). A missing input is listed as missing, never assumed.
2. **Trends, care gaps and triage.** Straight-line projections of a patient's own eGFR, HbA1c and blood pressure ("eGFR may fall below 30 in about 10
   months"), a rules table of overdue checks (HbA1c, kidney tests, lipids, blood pressure) taken from the ADA and KDIGO guidelines, and a ranked patient list
   that shows why each patient ranks where they do.
3. **Better machine-learning plumbing.** Proper imputation instead of filling gaps with healthy values, bootstrap uncertainty ranges on every score, a list
   of which inputs were estimated, and three extra models trained on about 22,800 US adults (CDC NHANES 2011–2018) shown beside the main scores as
   cross-checks. Full external validation is in `docs/ML_VALIDATION_REPORT.md`.
4. **Clinic customisation.** An administrator can move the model-score bands and the care-gap intervals within safe, enforced limits, with every change
   recorded and a reason required. A tracker compares past scores with what later happened to each patient, and a local recalibration can be proposed,
   activated and retired once enough follow-up data exist.
5. **Extra uses.** "What would sharpen this?" (which missing result would change the picture most), medication review flags linked to kidney function and
   blood pressure, and a clinic overview with control rates (small groups are hidden for privacy).

## 3. Evidence

| Check | Result |
|---|---|
| Backend tests | 2240 passed, 1 failed (an older, unrelated test: `decisionSupport.integration`, "treatment plans > validates the request") |
| Frontend tests | 490 passed, lint clean |
| ai-engine tests | 253 passed, 0 failed |
| Production build and Docker | frontend, backend and ai-engine images build; the backend container applies all 25 database migrations and answers its health check |
| Browser check | doctor pages (profile, trends, care gaps, medication flags, "what would sharpen this", clinic overview, assessment with real model service) and the two admin pages checked by hand |

## 4. Honest findings about the models

- **Accuracy did not change much.** Better imputation and calibration moved headline accuracy very little. What improved is transparency: missing inputs
  are visible and each score has an uncertainty range.
- **The kidney model's 0.99 AUC does not transport.** On an independent label in NHANES (albuminuria) its AUC falls to about 0.69. The 0.99 came from the
  original dataset's selection of cases and controls.
- **The machine-learning models did not beat simple baselines everywhere.** The heart model refit on NHANES (0.74) was worse than an age-and-sex baseline
  (0.78), and the NHANES diabetes model did no better than age+BMI on the Pima data. The main diabetes model (Pima) does well on NHANES (AUC 0.87), but its
  probabilities run too high (calibration intercept -0.74). The full list is in the validation report.
- **Published scores are real forecasts; the machine-learning scores are not.** See section 6.
- **No Pakistani validation.** I looked for open Pakistani data with glucose or blood pressure and found none. The one open dataset (KP-IPHS 2016-17) has
  self-reported diabetes only: on it, the model scored AUC 0.68, the same as an age+BMI baseline. That is a weak sanity check, not validation.

## 5. Mistakes found and fixed while verifying (all fixed)

Verification against primary sources and a live end-to-end run found real problems in the work itself:

- NHANES non-fasting glucose was being used as fasting glucose (affected 50 diabetes labels). Fixed and models retrained.
- The backend dropped the NHANES cross-check exactly when the main model had too little data. Fixed.
- The blood-pressure check interval was 12 months; ADA says at least every 6 months. Fixed.
- A local recalibration could start from 30 + 30 patients, which has no published support. Raised to 100 + 100 (borrowed from the validation literature; no
  updating-specific rule exists).
- A single later abnormal test was labelled "confirmed", but ADA and KDIGO require repeat results. Wording changed to "later abnormal result", with a
  stricter repeat-abnormal count beside it.
- An admin overview leak let hidden small counts be inferred by subtraction. Fixed and tested.
- Several smaller items (KFRE now uses the eGFR equation it was derived with, HbA1c of exactly 7.0 counts as not at goal, source citations corrected).

## 6. What "not a future-disease prediction" means

The NHANES models and the three original models learn from data collected at one moment: each person was measured once and their disease status recorded at
that same time. They learn to recognise people who **already have** a condition from other measurements (age, BMI, blood pressure, cholesterol). That is
**prevalent** disease. A forecast of who will **develop** a condition over the next 5 to 10 years (**incident** disease) needs people followed over years with
outcomes recorded, such as a cohort study.

So a model score of 26% means "this patient's measurements resemble those of patients who have the condition" and not "26% chance of developing it". The app
says so in its disclaimer. What does look forward:

- PCE (10-year heart disease risk) and KFRE (2- and 5-year kidney failure risk) are genuine forecasts, derived from follow-up cohorts. Neither was validated
  on Pakistani patients, and PCE is known to underestimate risk in South Asians.
- FINDRISC (10-year type 2 diabetes risk) is a third genuine forecast, added later. It was built on Finnish adults; a Norwegian study found its percentages too high, and no prospective
  check in South Asian people was found, so the app calls its percentage an upper estimate and does not let it change a risk category. Details: `docs/PREDICTIVE_UPGRADE_PLAN.md` ("Incident-risk scores").
- Trend projections extrapolate a patient's own past results in a straight line. They are not a forecast of disease and ignore any treatment.

Real forward-looking models for this clinic need follow-up data. The shadow-mode tracker records it from now on.

## 6b. What "no real outcome data yet" means

To know whether a model works for **this clinic's** patients, you have to compare what it said with what later happened to them. The module does this
automatically ("shadow mode"):

1. Every time a doctor runs an assessment, the model's score is saved with it.
2. After a follow-up window (90 days by default), the system looks at later results already in the patient's record. For diabetes, a later HbA1c of 6.5%
   or more, or a fasting glucose of 126 mg/dL or more, counts as a later abnormal result. For kidney disease, a later eGFR under 60, or a UACR of 30 mg/g
   or more. Heart disease has no structured outcome in the record, so it cannot be checked.
3. Patients with no later test are left out, never counted as negative, and patients who already met the definition at assessment are excluded.
4. Once there are enough patients (at least 50 with and 50 without a later abnormal result for accuracy and calibration figures, at least 30 for simple
   rates), the screen shows how well the scores matched. With at least 100 and 100 it can propose a local correction, which an administrator must activate.

Right now no patient has an assessment old enough with a later test, because this module is new and the demo patients are fictional. So the screens
honestly say "not enough data yet". I did not invent outcomes to make the screens look full. The accuracy figures in this report come from public datasets
(Pima, NHANES and others), which are different populations, not from this clinic.

Even when data arrive, the result is a rough check, not proof: tests are ordered when a doctor already suspects the condition, one abnormal test is not a
diagnosis (ADA and KDIGO require a repeat), and the later test is often the same kind of test that fed the score. The screens say so.

## 7. Limits that remain

- No validation on Pakistani patients, and no real outcome data yet. The performance and recalibration screens say "not enough data yet" until it exists.
- All machine-learning scores describe current disease in US adults (and three small foreign datasets), not Pakistani patients or future risk.
- Several guideline values come from guideline summaries or mirrors, not the publishers' own pages (listed in `docs/PREDICTIVE_UPGRADE_PLAN.md`).
- The drug database has no antidiabetic classes beyond sulfonylureas and no NSAID rule below eGFR 30, so some medication flags are skipped and listed as such.
- Triage weights and several clinical cut-offs are judgement calls, not validated against outcomes.
- Docker compose startup and container health checks were not verified.

## 8. How the work was done

The work was done with an AI coding assistant (Claude Code), in five phases, each in a fresh session with its own tests, followed by independent read-only
verification passes against primary sources and a real end-to-end run. Every number above comes from a test run, a validation run or a document read in this
work; items I could not verify are listed as unverified in the plan. All code is on the branch with a commit per phase.

## 9. Where to look

- Plan, phase log and limitations: `docs/PREDICTIVE_UPGRADE_PLAN.md`
- Model validation: `docs/ML_VALIDATION_REPORT.md`
- Admin settings guide: `docs/PREDICTIVE_SETTINGS_GUIDE.md`
- Demo steps (five fictional patients with 12–24 months of history): `docs/PREDICTIVE_DEMO.md`
- API reference: `backend/docs/api-routes.md`
