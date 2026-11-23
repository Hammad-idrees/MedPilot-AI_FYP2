# Predictive analytics upgrade plan

Goal: make the risk module more accurate and customisable using only free, local methods. No paid APIs, no
hosted model services, no non-commercial model weights (for example TabPFN v2.5+). Everything runs offline.

Work happens on branch `feat/predictive-upgrade`. Each phase is built, tested and committed separately.

## Ground rules for every phase

- Never remove or weaken an existing safeguard: "no flag is never shown as safe", the more severe of model and
  guideline wins, adults only (18+), assigned-doctor check, 5 s throttle, `insufficient_data` handling.
- A result built from a published score must name the score, its source and its known limits (population it was
  derived in, whether it has been checked on South Asians). No claim of Pakistan validation unless it is true.
- Missing data is shown as missing. It is never silently replaced by a healthy value in anything a doctor reads.
- Free text is never parsed into risk factors by guesswork. New risk factors are explicit structured fields.
- Do not log, return or store anything beyond what the feature needs. No secrets in the repo or in replies.
- Tests first for new logic. Run the existing suites before and after; report real numbers, including failures.
- Commit only that phase's files (`git add <paths>`), never `git add -A`. The working tree already has unrelated
  uncommitted changes (`backend/database/demoData.js`, `backend/package-lock.json`, `docs/DEMO_GUIDE.md`): leave them.
- Commit message format: `<type>: <description>`; end with the Co-Authored-By line given by the harness.
  Do not push.

## Phases

| # | Phase | Main area |
|---|-------|-----------|
| 1 | Structured risk profile + published scores (IDRS, KFRE, UACR) | backend, Prisma, frontend |
| 2 | Trajectories, care gaps and cohort triage | backend, frontend |
| 3 | ML upgrade: imputation, calibration, external validation, uncertainty | ai-engine, backend |
| 4 | Clinic customisation: thresholds, shadow-mode outcome tracking, recalibration | backend, frontend |
| 5 | Next-best-test, medication-linked risk, clinic dashboard | backend, frontend |

## Phase log

Each phase appends a short entry here when it finishes: what changed, test counts, known gaps.

### Phase 1: structured risk profile and published scores

Built on `feat/predictive-upgrade`. API reference: `backend/docs/api-routes.md` (Predictive analytics).

- **Risk profile.** New `RiskProfile` table (one row per patient, migration `20261124120000_risk_profile`) with smoking status, parental diabetes history,
  early family heart disease, waist circumference, physical activity (IDRS wording), blood pressure treatment and known diabetes. All nullable; null means
  not recorded. `GET`/`PUT /api/predictive/patients/:patientId/profile` (doctor, assigned patient, validated, audited by the existing audit trail).
  The profile and UACR are read by the published scores only; they are not in the model's `features` and are not sent to the model service.
- **Published scores** (`backend/utils/publishedScores.js`, pure and unit-tested): IDRS, KFRE 4-variable, and the existing Pooled Cohort Equations.
  Missing inputs give `insufficient_data` naming what to add; inapplicable cases give `not_applicable` with a reason.
- **Merge** (`backend/utils/riskReport.js`): IDRS high raises diabetes to medium at most; KFRE 5-year risk of 5% / 15% raises kidney to medium / high.
  Scores only ever raise a category.
- **Frontend**: a "Risk profile" editor in the data input step, and a "Published scores" panel with the results.
- **Constants and where they were verified.** IDRS points: the MDRF-IDRS table as reproduced in PMC10438401 (age 0/20/30, waist 0/10/20 by sex, activity
  0/10/20/30 in four steps, family 0/10/20, cut-offs under 30, 30 to 50, 60 or more), age/waist/family also matched in PMC8154344. The original 2005 paper
  used a three-step activity item (0/20/30), which is why the MDRF four-step version is named as the source. KFRE coefficients and centring constants
  (-0.2201, 0.2467, -0.5567, 0.4510; 7.036, 0.5642, 7.222, 5.137) come from a public reproduction citing the JAMA 2011/2016 papers and the CDC supplement,
  and agree across the sources searched; the non-North American baselines (0.9832 at 2 years, 0.9365 at 5 years) are also stated in a peer-reviewed
  open-access paper (PLOS Medicine 2019, UK primary care validation). The primary JAMA papers were not directly readable. North American baselines
  (0.9750 / 0.9240) are in the code and tests but not used; one source gives 0.9751 for the 2-year value.
- **Known gaps.** Nothing here is validated on Pakistani patients. KFRE uses CKD-EPI 2021 eGFR although it was derived with MDRD. PCE and KFRE need profile
  and lab values that many records will not have yet, so most scores will read "not calculated" until the profile is filled in. The editor and scores do
  not yet show a score before an assessment is run.
- **Tests.** Backend before: 1622 passed, 1 failed (`decisionSupport.integration` "treatment plans > validates the request", 404 instead of 400, present
  before this phase). After: 1686 passed, the same 1 failed, 73 suites (+64 tests: published scores, profile validation, merge rules, profile and assessment
  integration). Frontend before: 331 passed; after: 352 passed (34 files), eslint clean. `vite build` fails in this checkout because
  `@fontsource-variable/inter` is not installed, with or without these changes. Run against a throwaway Postgres on port 5544 (Docker's engine did not
  respond), migrations applied with `prisma migrate deploy`.

### Phase 2: trajectories, care gaps and cohort triage

API reference: `backend/docs/api-routes.md` (Predictive analytics). No schema change, no migration.

- **Trajectories** (`backend/utils/trajectory.js`, `trajectoryMeasures.js`, pure). Theil-Sen slope with Sen's rank-based 95% interval (the same as
  `scipy.stats.theilslopes`, including its tie correction and half-to-even rank rounding). At least 3 results on 3 different days spanning at least 180 days, otherwise
  `insufficient_data` with the reason. `timeToThreshold` returns months with a range taken from the slope interval, and says "not trending towards" when the slope points
  away or the interval includes zero. Applied to eGFR (CKD-EPI 2021 per creatinine result at the patient's age on that date; thresholds 60, 30, 15), HbA1c (6.5, 8.0),
  systolic BP (140) and weight (no thresholds). BMI was not added: height is not stored with the vitals. Every statement carries the caveat that it is a straight-line
  extrapolation and not a prediction of a treatment's effect. The range covers slope uncertainty only (not the intercept), and a trend over 10 years is reported as "beyond horizon".
  `utils/labTrends.js` and its consumer are untouched.
- **Care gaps** (`backend/data/careGapRules.js` table, `backend/utils/careGaps.js`). A rule has an id, a stable numeric `code`, a named applies-when signal, a measure, an interval,
  a weight and a source. Intervals can be overridden per rule (`overrides`) for Phase 4. Signals use structured data only: risk profile `hasDiabetes`, or a latest HbA1c of 6.5 or more.
  A rule that applies with no result in the last 5 years is overdue with `lastDone: null`.
- **Endpoints**: `GET .../trajectories`, `GET .../care-gaps`, `POST .../care-gaps/follow-up`, `GET /cohort/triage`. The follow-up uses `followUpService.create` with
  `sourceType: "careGap"` (added to its allowed list; the public route's validator does not allow it) and `sourceId` = the rule `code`, so no table change was needed. One open follow-up
  per patient and rule: the check reads stored rows and runs one at a time per patient and rule inside a process, so simultaneous requests do not duplicate; two server processes at the same
  instant could still race (no unique index, because the table was not changed). Triage is four queries for any cohort size and bounded by `COHORT_LIMIT` (500, now exported). `/cohort` is unchanged.
- **Triage score** (`utils/triage.js`): risk category (high 40, medium 20, low 0, never assessed 5) + overdue gaps by rule weight (due soon a quarter) + clear adverse trends (eGFR 15, HbA1c 12, systolic 8).
  Components are returned for every patient and shown in the UI. The weights are judgement calls, not validated against outcomes.
- **Frontend**: "Trends" panel (SVG chart with fitted line, 12-month projection with range bar, thresholds, a values table and a text title for each chart; no new library), "Care gaps" panel with "Add follow-up",
  and a "Priority" ordering mode in the patient list with a "Why this rank" breakdown. Triage loads only when Priority is chosen.
- **Rule intervals and where they were verified** (web search and page reads, 2026-11-24):
  - HbA1c: ADA Standards of Care section 6, rec 6.2, read in both the 2025 and 2026 text: at least twice a year; more often (for example every 3 months) when goals are not met or treatment has
    changed. Goal under 7% (6.3a, 2025). Implemented as 183 days, and 91 days when the last HbA1c is above 7%. Not implemented: "recent therapy change" (not structured), and individualised goals.
  - UACR and eGFR yearly in diabetes: rec 11.1a. Verified from the 2024 text via search snippets and the ADA 2025 summary sheet; the 2025 and 2026 numbered text was not read directly. Established CKD
    1 to 4 checks a year (11.1b) and referral when eGFR falls continuously (11.9) were read the same way. Diabetes type is not recorded, so type 1 under 5 years is treated like the rest.
  - Lipids: 2026 section 10 recs 10.16 (diabetes: at diagnosis, initial evaluation, annually or more often) and 10.17 (on lipid-lowering therapy: 4 to 12 weeks after a start or dose change, then annually) read in the 2026 text.
    The 2025 numbering was not read. The "on a statin" signal is not used because medicines are free text in this app.
  - Blood pressure at every routine visit: confirmed only in older ADA summaries (2006 and an IHS table), not in the 2025 or 2026 text. Vitals are not linked to visits, so it is applied as a 12-month longest gap, and only
    for patients with a diabetes signal. No rule is applied to adults without diabetes because none was verified.
  - Blood pressure 140/90 on two consecutive readings: the ACC/AHA 2017 stage 2 cut already used by the risk module; ADA's lower individualised targets are not applied.
  - Kidney function recheck while eGFR is falling: 365 days, the floor of ADA 11.1b. The KDIGO 2024 monitoring heat map was not read. The rule only applies to patients without a diabetes signal, so a diabetic patient is not counted twice.
- **Known gaps**: nothing here is validated on Pakistani patients or against outcomes. The spec's "diabetes by recorded diagnosis text" was not done (free text is never parsed). Patients with `hasDiabetes: false` and an
  HbA1c of 6.5 or more still get the diabetes rules (the lab value wins; the reason is shown). Series are read for the last 5 years only. The charts were checked in unit tests (geometry, text alternatives)
  but not looked at in a browser: `vite` cannot start in this checkout because `@fontsource-variable/inter` is missing.
- **Tests**: backend before 1686 passed, 1 failed (the same `decisionSupport.integration` failure); after 1786 passed, the same 1 failed, 78 suites (+100 tests: trajectory maths against scipy, measures and statements, care gaps incl. boundary days,
  triage score, endpoint integration incl. other-doctor 403, student and receptionist 403, under 18, follow-up de-duplication). Frontend before 352 (34 files); after 383 (36 files), eslint clean.

### Phase 3: ML upgrade (imputation, calibration, uncertainty, external validation)

Full numbers and tables: `docs/ML_VALIDATION_REPORT.md` (generated from `models/model_cards.json` by `ai-engine/training/validate_external.py`).
API: `backend/docs/api-routes.md` (Predictive analytics), `ai-engine/README.md`.

- **Imputation.** The healthy-reference fill is gone. Missing inputs are estimated by `IterativeImputer` (first step of every pipeline, so it is refitted inside each
  cross-validation fold; no missing-indicator columns because in the kidney data missingness tracks the label). Each result lists `imputedInputs` (label and
  estimate) and an `imputationRange` (80% spread of the score using real values from the 30 most similar training patients, deterministic).
  The UI says which inputs were estimated and that the score may be less reliable. `insufficient_data` rules are unchanged.
- **Calibration** (`risk_engine/calibration.py`): none or a two-parameter sigmoid, chosen by cross-fitted Brier score with a minimum gain of 0.0005. Isotonic is not offered
  (too little data). All three current models were already close to calibrated and the sigmoid did not pass the gain rule, so the deployed calibrator is the identity;
  the cards still carry slope, intercept, Brier and max gap before and after. The diagnosis engine's calibrator is multiclass, so only the idea was reused.
- **Uncertainty** (`risk_engine/uncertainty.py`): `probabilityInterval {low, high, level: 0.8}` = percentile spread of 60 bootstrap refits of everything after the imputer.
  Model uncertainty only; no coverage guarantee (a synthetic test checks about 80% coverage of the true risk for a logistic model). No conformal prediction.
- **Models.** Candidates per condition: logistic (log/scale), spline logistic, monotone XGBoost, compared by repeated 5-fold CV, accuracy by nested CV (small sets).
  A linear candidate that is not monotone along a clinically obvious direction is not eligible (it is why diabetes stays on boosted trees: the linear model gave
  diastolic BP a negative effect). **The Pima, statlog and UCI models were all kept** (same model families as before); no replacement was better on external validation
  and clinically sensible. Three NHANES models were added as `crossCheck` beside each condition (they never change the category): diabetes without glucose/HbA1c,
  heart (self-reported CHD/angina/MI) without hypertension variables, CKD (ACR >= 30 or CKD-EPI 2021 eGFR < 60) without creatinine, urea or ACR. Fitted unweighted
  (survey weights were not used and the design effects are ignored, so intervals are somewhat too narrow). They predict PREVALENT disease in US adults.
- **Data.** `ai-engine/data/nhanes/nhanes_adults.csv` (22,807 adults, 2,935 non-Hispanic Asian, 2.3 MB, SEQN and weights dropped) built by `training/fetch_nhanes.py` from CDC
  NHANES 2011-12 to 2017-18 XPT files (public domain; raw files and their SHA-256 are in `data/nhanes/PROVENANCE.json`). Docker builds stay offline.
- **Internal numbers, first release vs this release** (same metrics, out-of-fold, average of 3 repeated 5-fold runs; "first release" = median imputation, no calibration):
  diabetes AUROC 0.838 / 0.839, Brier 0.155 / 0.154, cal. slope 0.86 / 0.87, max bin gap 0.035 / 0.043 (equal-sized fifths); heart 0.795 / 0.795, 0.183 / 0.183, 0.97 / 0.97, 0.022 / 0.022;
  kidney 0.993 / 0.989, 0.033 / 0.040, 1.62 / 1.42, 0.083 / 0.039. Headline nested AUC: diabetes 0.826 -> 0.832, heart 0.793 -> 0.781, kidney 0.993 -> 0.988 (within the
  fold-to-fold SD of 0.03 for the first two; the heart change is the larger candidate set and monotone check, not a real loss). So imputation and calibration changed accuracy very little: their value
  is honesty (missing inputs are visible) rather than discrimination. The kidney figure fell slightly because the median fill let the model exploit informative missingness.
- **External validation (headline).** Pima model on NHANES adults with a fasting glucose (label: diagnosed or HbA1c >= 6.5): AUROC 0.87 (0.86 to 0.88), better than an age+BMI
  baseline (0.78), but probabilities far too high (calibration intercept -0.73): the OGTT-trained model does not transport in absolute terms. In the non-Hispanic Asian subgroup
  (n=1,342, 201 events) AUROC 0.87, intercept -0.05 (CI -0.22 to 0.12): calibration looked good there but with wide intervals and it is not Pakistani data. NHANES diabetes model on Pima:
  AUROC 0.73, no better than age+BMI. **Statlog heart model (refit without exertional angina) on NHANES: AUROC 0.74, worse than an age+sex baseline (0.78); NHANES heart model on statlog 0.61.**
  UCI kidney model on NHANES: AUROC 0.69 for albuminuria (independent label) and 0.82 for eGFR < 60 (circular: eGFR is computed from creatinine); probabilities far too high.
  The 0.99 internal kidney AUC does not transport; treat kidney scores as weak. Where the ML did not clearly beat a simple score is listed in the report.
- **Gaps.** No Pakistani data, no incident-disease outcomes, no external test of the deployed heart model's exertional-angina input (NHANES does not record it). Published scores (IDRS, KFRE, PCE)
  were not compared (their inputs and outcomes do not match the prevalent-disease labels). Survey weights unused. NHANES labels are single measurements or self-report. Bootstrap CIs ignore the
  survey clustering. Refit "proxy" models (the NHANES models on shared inputs, the statlog model without angina) are evaluated instead of the deployed ones where inputs differ.
  Training now takes about 4 minutes (3 minutes 45 seconds here) because of the bootstrap and validation; the Docker image build was not run here (Docker's engine does not work in this checkout).
- **Verified where.** NHANES file names (`DEMO_J.xpt` etc. at `https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/<year>/DataFiles/`) returned HTTP 200 for all 13 files in all four cycles and the
  variable names were checked against the codebook pages (RIDRETH3 code 6 = non-Hispanic Asian, DIQ010 codes, MCQ160C/D/E, LBXSCR/LBXSBU/LBXSGL/LBXSNASI/LBXSKSI, LBXGLU, URDACT) and by the
  download script failing on any missing column. Label thresholds (HbA1c 6.5, fasting glucose 126, ACR 30 mg/g, eGFR 60, CKD-EPI 2021 formula) are standard definitions written from memory and checked with
  a hand calculation for the equation; they were not re-read from KDIGO or ADA text in this phase.
- **Tests.** ai-engine (scikit-learn 1.9.1, so the diagnosis tests also run): before 167 passed in 13.5 min; after 211 passed in 18.8 min (+44 tests: metrics, calibration, bootstrap coverage, imputation, NHANES labels, response contract, validation report, API). Backend before 1786 passed / 1 failed (the same
  `decisionSupport.integration` failure); after 1803 passed, the same 1 failed, 78 suites (+17 tests: sanitiser for interval, estimated inputs, cross-check, calibration and validation lines; report summary). One earlier run under heavy CPU load from the Python suite showed a second failure in the same decisionSupport file, which did not recur on a quiet machine. Frontend before 383 (36 files); after 395 (37 files), eslint clean.
