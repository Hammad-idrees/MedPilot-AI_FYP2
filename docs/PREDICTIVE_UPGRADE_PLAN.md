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
  used a three-step activity item (0/20/30; confirmed against the paper in limitations round 2), which is why the MDRF four-step version is named as the source. KFRE coefficients and centring constants
  (-0.2201, 0.2467, -0.5567, 0.4510; 7.036, 0.5642, 7.222, 5.137) come from a public reproduction citing the JAMA 2011/2016 papers and the CDC supplement,
  and agree across the sources searched; the non-North American baselines (0.9832 at 2 years, 0.9365 at 5 years) are also stated in a peer-reviewed
  open-access paper (PLOS Medicine 2019, UK primary care validation). The primary JAMA papers were not directly readable. North American baselines
  (0.9750 / 0.9240) are in the code and tests but not used (verified in limitations round 2, below).
- **Known gaps.** Nothing here is validated on Pakistani patients. KFRE was fed a CKD-EPI 2021 eGFR here, whereas the multinational 2016 equations used the CKD-EPI 2009 creatinine eGFR (fixed in limitations round 2). PCE and KFRE need profile
  and lab values that many records will not have yet, so most scores will read "not calculated" until the profile is filled in. The editor and scores do
  did not show a score before an assessment was run (fixed in limitations round 2: `GET .../published-scores`).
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
  instant could race at that point (closed in limitations round 2 by a partial unique index in the database). Triage is four queries for any cohort size and bounded by `COHORT_LIMIT` (500, now exported). `/cohort` is unchanged.
- **Triage score** (`utils/triage.js`): risk category (high 40, medium 20, low 0, never assessed 5) + overdue gaps by rule weight (due soon a quarter) + clear adverse trends (eGFR 15, HbA1c 12, systolic 8).
  Components are returned for every patient and shown in the UI. The weights are judgement calls, not validated against outcomes.
- **Frontend**: "Trends" panel (SVG chart with fitted line, 12-month projection with range bar, thresholds, a values table and a text title for each chart; no new library), "Care gaps" panel with "Add follow-up",
  and a "Priority" ordering mode in the patient list with a "Why this rank" breakdown. Triage loads only when Priority is chosen.
- **Rule intervals and where they were verified** (web search and page reads, 2026-11-24):
  - HbA1c: ADA Standards of Care section 6, rec 6.2, read in both the 2025 and 2026 text: at least twice a year; more often (for example every 3 months) when goals are not met or treatment has
    changed. Goal under 7% (6.3a, 2025), so exactly 7.0% is not at goal. Implemented as 183 days, and 91 days when the last HbA1c is 7.0% or more (corrected from "above 7%", see Post-verification corrections). Not implemented: "recent therapy change" (not structured), and individualised goals.
  - UACR and eGFR yearly in diabetes: rec 11.1a. Verified from the 2024 text via search snippets and the ADA 2025 summary sheet; the 2025 and 2026 numbered text was not read directly. Established CKD
    1 to 4 checks a year (11.1b) was read the same way. The referral recommendation is 11.12a in the 2026 edition (referral for rapidly increasing urinary albumin and/or rapidly decreasing eGFR and/or eGFR under 30; it was 11.9 in 2025). Diabetes type is not recorded, so type 1 under 5 years is treated like the rest.
  - Lipids: 2026 section 10 recs 10.16 (diabetes: at diagnosis, initial evaluation, annually or more often) and 10.17 (on lipid-lowering therapy: 4 to 12 weeks after a start or dose change, then annually) read in the 2026 text.
    The same recommendations are 10.17 and 10.18 in the 2025 edition. The "on a statin" signal is not used because medicines are free text in this app.
  - Blood pressure: ADA rec 10.1 (same in 2025 and 2026): "measured at every routine clinical visit, or at least every 6 months". Vitals are not linked to visits, so the 6-month cap is applied as a 183-day longest gap (it was
    12 months before the verification pass), and only for patients with a diabetes signal. No rule is applied to adults without diabetes because none was verified.
  - Blood pressure 140/90 on two consecutive readings: the ACC/AHA 2017 stage 2 cut already used by the risk module. ADA 2025/2026 rec 10.4 targets under 130/80 mmHg and rec 10.6 starts drug treatment at a confirmed office pressure of 130/80 or more, so 140/90 is a deliberately lenient signal.
  - Kidney function recheck while eGFR is falling: stage-aware, from KDIGO 2024 Figure 13 (monitoring frequency by GFR and albuminuria category) and Practice Points 2.1.1 (assess albuminuria and GFR at least annually in CKD) and 2.1.2 (more often for higher risk). Figure 13 gives per year, for A1/A2/A3: G1-G2 1/1/3, G3a 1/2/3, G3b 2/3/3, G4 3/3/4+, G5 4+/4+/4+. Because the rule fires only while eGFR is already falling and albuminuria is not used, the minimum for the GFR category is applied: 365 days at an eGFR of 45 or more, 183 days from 30 to under 45, 91 days under 30. A clinic override replaces the 365-day base; the shorter stage interval still applies below it. The rule only applies to patients without a diabetes signal, so a diabetic patient is not counted twice.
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
  NHANES 2011-12 to 2017-18 XPT files (NHANES public-use data, CDC/NCHS, used under the NCHS Data User Agreement: statistical reporting and analysis only, no attempt to identify any person, no linking to identifiable data; raw files and their SHA-256 are in `data/nhanes/PROVENANCE.json`). Docker builds stay offline.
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
  Training now takes about 4 minutes (3 minutes 45 seconds here) because of the bootstrap and validation; the Docker image build was first not run here (Docker's engine did not work in this checkout) and was later done in the limitations rounds: the ai-engine, backend and frontend images build, and the backend container applies all migrations and answers its health check.
- **Verified where.** NHANES file names (`DEMO_J.xpt` etc. at `https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/<year>/DataFiles/`) returned HTTP 200 for all 13 files in all four cycles and the
  variable names were checked against the codebook pages (RIDRETH3 code 6 = non-Hispanic Asian, DIQ010 codes, MCQ160C/D/E, LBXSCR/LBXSBU/LBXSGL/LBXSNASI/LBXSKSI, LBXGLU, URDACT) and by the
  download script failing on any missing column. Label thresholds (HbA1c 6.5, fasting glucose 126, ACR 30 mg/g, eGFR 60, CKD-EPI 2021 formula) are standard definitions written from memory and checked with
  a hand calculation for the equation; they were not re-read from KDIGO or ADA text in this phase.
- **Tests.** ai-engine (scikit-learn 1.9.1, so the diagnosis tests also run): before 167 passed in 13.5 min; after 211 passed in 18.8 min (+44 tests: metrics, calibration, bootstrap coverage, imputation, NHANES labels, response contract, validation report, API). Backend before 1786 passed / 1 failed (the same
  `decisionSupport.integration` failure); after 1803 passed, the same 1 failed, 78 suites (+17 tests: sanitiser for interval, estimated inputs, cross-check, calibration and validation lines; report summary). One earlier run under heavy CPU load from the Python suite showed a second failure in the same decisionSupport file, which did not recur on a quiet machine. Frontend before 383 (36 files); after 395 (37 files), eslint clean.
- **Post-verification fixes (read-only check against the CDC codebooks, then fixed).**
  1. *Non-fasting glucose was treated as fasting.* `LBXGLU` is present for 710 adults outside the fasting subsample (`WTSAF2YR` is 0 or missing). `fetch_nhanes.py` now fetches `WTSAF2YR` and blanks
     `fastingGlucose` unless it is > 0 (10,433 -> 9,723 non-missing values). Rows are unchanged (22,807); diabetes positives fell 3,987 -> 3,937 (50 adults were positive only through a non-fasting glucose
     of 126 or more) and labelled rows stayed 21,806. The `glucose` model input is still serum glucose (biochemistry profile, all adults) and is still excluded for the diabetes model, so no predictor leaks the label.
     The Pima-on-NHANES test now only uses rows with a real fasting glucose (n 10,388 -> 9,683), which is also more faithful to what that input means.
  2. *Creatinine assay.* 2011-12 to 2015-16 are Jaffe (DxC800), 2017-18 is enzymatic (Cobas 6000). The NCHS bridging equation (DxC = 1.051 x Cobas - 0.06945 mg/dL) is NOT applied (decision: effect is small, 15 kidney-label
     flips and 21 eGFR < 60 flips among 5,533 adults of 2017-18; pooled eGFR < 60 7.75% -> 7.65%). It is documented in `fetch_nhanes.py`, `PROVENANCE.json`, the NHANES kidney model card and the validation report.
  3. *Survey weights.* The CSV now carries `weight` (WTMEC2YR / 4) but nothing uses it. All NHANES figures are unweighted and are not US population prevalences (diabetes label 18.1% unweighted vs about 13.6% weighted;
     non-Hispanic Asian 12.9% of the sample vs about 5.5% weighted); bootstrap CIs ignore the survey design. This is now stated on the model cards and in the report.
  4. *Licence wording.* "Public domain" replaced by the NCHS Data User Agreement wording plus the NCHS suggested citation (PROVENANCE.json, ai-engine README, report). CDC-authored material is public domain under CDC's
     agency policy, but the Data User Agreement is the governing terms.
  5. *Effect on the numbers (retrained, same seeds).* Diabetes NHANES cross-check: AUROC 0.807 -> 0.809, Brier 0.121 -> 0.120, calibration slope 1.07 -> 1.07 (n 21,806, events 3,987 -> 3,937). Heart and kidney cross-check
     models and all three main (Pima, statlog, UCI) models are unchanged to the printed precision. External validation: Pima model on NHANES AUROC 0.87 (0.86 to 0.88) -> 0.87 (0.86 to 0.88), intercept -0.73 -> -0.74 (n 10,388 -> 9,683);
     non-Hispanic Asian subgroup n 1,342 (201 events) -> 1,259 (187), AUROC 0.87 -> 0.86, intercept -0.05 -> -0.04; Asian women versus baseline difference +0.050 (+0.011 to +0.092) -> +0.043 (-0.003 to +0.093), i.e. its
     interval now includes 0. NHANES diabetes model on Pima: AUROC 0.73 (unchanged), intercept +2.02 -> +2.05. No conclusion in the earlier entries changes. Tests: 4 new tests cover the fasting rule (synthetic frames through `fetch_nhanes.derive`), the weight column and the committed table.

#### Limitations round 2 (2026-11-27)

Numbers and tables: `docs/ML_VALIDATION_REPORT.md` (regenerated). Code: `ai-engine/risk_engine/survey.py`, `weighted.py`, `prevalence.py`, `training/kp_iphs_sanity.py`.

- **scikit-learn floor.** `requirements.txt` now says `scikit-learn>=1.9.1,<2`. 1.7.2 and 1.8.0 fail `MLPClassifier(early_stopping=True)` with string labels (the diagnosis engine tests). Upstream fix: scikit-learn PR #33774 (merged 2026-04-17, "FIX handling nan during scoring of early-stopping in MLPClassifier", listed in the 1.9.0 release notes); 1.9.1 is the version tested here and `repro_sk.py` passes on it. A fresh Python 3.12 venv installs the whole file cleanly (`pip check` clean: numpy 2.5.5, pandas 2.3.3, scipy 1.18.1, xgboost 3.4.1, shap 0.54.1, fastapi 0.165.0).
- **Design-aware intervals.** The NHANES table now carries `stratum` (SDMVSTRA), `psu` (SDMVPSU) and `fastingWeight` (WTSAF2YR / 4); strata and PSUs are unique only within a cycle, so (cycle, stratum) and (cycle, stratum, psu) are the units (59 strata, 56 with 2 PSUs and 3 with 3). Intervals on NHANES test data resample PSUs within strata. **Deviation from the brief:** the plain n-draw method is biased narrow (variance of a mean is (n-1)/n of the design variance, half for 2 PSUs; it came out 0.7 to 0.9 times the naive width for AUROC, slope and intercept, which would have made intervals narrower than before), so the reported intervals use the Rao-Wu version (n-1 draws, counts scaled by n/(n-1)); the plain widths are in the report. Result: clustering widens prevalence-like metrics and barely touches rank-based ones. Rao-Wu versus naive width, all adults: AUROC 1.0 to 1.2 times, Brier 1.1 to 2.0 times, calibration slope about 1.0 to 1.1 times, calibration intercept 1.1 to 1.7 times. So the earlier "too narrow" statement is true mainly for Brier and the intercept. The refusal rule (50 events and 50 non-events) counts unweighted events and says so. The cross-check models' 80% probability interval also resamples PSUs now (wider: for the example full-data patient the diabetes cross-check interval went from 0.254-0.297 to 0.179-0.264).
- **Weighted fitting.** Rule fixed before running (`weighted.py`): adopt weighted only if the mean prediction is closer to the weighted prevalence, the weighted calibration intercept is closer to 0, and neither weighted nor unweighted AUROC falls by more than 0.01. All three NHANES cross-checks pass it and are now fitted with survey weights (imputer unweighted; model family still chosen unweighted): weighted-basis intercept -0.29 -> 0.00 (diabetes), -0.02 -> 0.00 (heart), -0.12 -> 0.00 (kidney); weighted AUROC change +0.000 / -0.001 / -0.001. The card's probabilities and `prevalence` now refer to US adults (13.6%, 6.1%, 14.4%) and the card text says so. The mean-matches-prevalence result is partly built in for a weighted fit, hence the slope and AUROC columns.
- **Prevalence check.** Age-standardised (2000 US standard population, groups 20-39 / 40-59 / 60+, weights 0.396579 / 0.371795 / 0.231626 from NCHS Statistical Notes No. 20 Table 2; the 0.420263 / 0.357202 / 0.222535 set suggested in the brief is the 18-and-over version and is not the one the diabetes briefs use) weighted diabetes prevalence per cycle agrees with NCHS Data Brief 516 within 0.4 points in all 12 comparisons and every estimate lies inside the published interval (total 12.4 / 12.8 / 14.9 / 14.4 against 12.5 / 13.0 / 14.9 / 14.8; diagnosed 8.5 / 9.4 / 10.1 / 10.5 against 8.5 / 9.3 / 10.0 / 10.6; undiagnosed 3.8 / 3.5 / 4.8 / 3.9 against 4.0 / 3.7 / 4.8 / 4.2). Not removed: NCHS's fasting-glucose assay adjustment, its pregnancy exclusion, and 2017-March 2020 versus our 2017-2018. Crude kidney figures (albuminuria 9.9%, CKD 13.8%) are close to the CDC surveillance numbers (10.2%, 13.9%).
- **Pakistani sanity check (weak).** KP-IPHS 2016-17 (Figshare doi 10.6084/m9.figshare.26364112.v1, CC BY 4.0; raw file not in the repository, only aggregates committed): the NHANES diabetes family refitted on age, sex and BMI gives AUROC 0.68 (0.66 to 0.70) for SELF-REPORTED diabetes on 10,763 complete-case adults (567 events), the same as the age+BMI baseline (0.68) and as a model fitted inside the survey (0.69); calibration slope 0.54, mean predicted 6.9% against 5.3% reported. Limits: self-report misses undiagnosed diabetes, 28% did not answer, BMI missing for many more, no blood pressure or glucose (so it cannot validate the glucose model), no weights or design, waist units mixed (rule: under 60 read as inches), not representative. It is not a validation for Pakistani patients.
- **Docker recipe, verified twice.** (1) While the engine was down: a simulation in a fresh venv (`pip install --no-cache-dir -r requirements.txt` 589 s on a slow link, then the Dockerfile RUN steps with HTTP(S) proxies pointed at an unreachable address, so training was proven offline; `train.py` 932 s, `train_diagnosis.py` 4,559 s on a CPU shared with other jobs and a machine that was busy, so those wall times are upper bounds), then `uvicorn app:app` on port 8011. (2) Once Docker responded: the real `docker build -t medpilot-ai-engine:verify ai-engine` succeeded (2,968 s: pip 98 s, `train.py` about 1,083 s, `train_diagnosis.py` about 1,741 s, export 39 s; image 1.43 GB; models 32 MB, data 23 MB), a container on host port 8012 (`-e ENGINE_API_KEY=<throwaway>`) answered `/health` with status ok, 401 without the key and 200 with it, ran as the non-root user `app`, and was removed afterwards (the image tag stays). The Docker-trained cards agree with the Windows ones on every model family and weighted/unweighted decision; individual numbers differ slightly across platforms (for example the main diabetes model's probability for the example patient 0.833 against 0.839, nested AUROC identical to 4 places), so "deterministic" holds per platform only. `.dockerignore` does not exclude `data/nhanes`, `data/external` or `training/`. Finding, not changed: on Linux the xgboost 3.4.1 wheel pulls in `nvidia-nccl-cu13` (about 207 MB, GPU only); `xgboost-cpu` has the same import name and would avoid it, but cannot be installed beside `xgboost`, so only a comment was added to `requirements.txt`. The validation report was regenerated from the Docker-trained cards.
- **Latency.** `/predict/risk`, 20 timed calls after a warm-up, full patient (all inputs, 6 models plus 60 bootstraps each): p50 310 ms and p95 460 ms on the simulated instance (port 8011), p50 294 ms and p95 331 ms in the real container (port 8012), p50 274 ms and p95 339 ms on the running service (port 8000, models from before this round). A sparse patient: p50 65 to 69 ms. Under the 1.5 s line, so nothing was changed.
- **Tests.** ai-engine full suite on scikit-learn 1.9.1: 253 passed, 0 failed (19 min 8 s), up from 211 (+42: PSU resampling stays inside strata and per (cycle, stratum), Rao-Wu versus plain variance ratio, cluster interval wider than naive on cluster-correlated outcomes and about equal without clustering, refusal rule on unweighted counts, weighted metrics against replicated rows, age standardisation on a known synthetic case, the weighted-fit helper and decision rule, design columns in the committed table and in `fetch_nhanes.derive`, agreement with the published NCHS figures, report sections and card text, the KP-IPHS cleaning rules and a reader that refuses crafted headers). An earlier full run (14 h wall, including a machine sleep) found 3 failures that I had caused: three existing `derive` tests used synthetic frames without the new SDMVSTRA and SDMVPSU columns; the helper was fixed and the full suite re-run. An independent read-only review also led to: Rao-Wu in the weighted-AUROC-change interval, no fake spread (`nested_auc_std` is null for the NHANES models), survey-based intervals on the baseline rows, and a bounds-checked `.sav` reader.

### Phase 4: clinic customisation (thresholds, shadow-mode outcomes, local recalibration)

API: `backend/docs/api-routes.md` (Predictive analytics, "Clinic settings, local performance and recalibration"). User-facing explanation: `docs/PREDICTIVE_SETTINGS_GUIDE.md`.
Migration `20261125100000_risk_settings_recalibration` (generated with `prisma migrate diff`, reviewed: only this change, plus the hand-added partial unique index
`RiskRecalibration_one_active_per_condition`, which Prisma cannot express; keep it when squashing). Applied to the throwaway test database and to `medpilot_dev`.

- **Settings** (`utils/riskThresholds.js`, `services/riskSettingsService.js`, tables `RiskSettings` and `RiskSettingsHistory`). **One global row**, not per hospital: the hospital on a user is free text with no
  Hospital table, so it would fragment on spelling, and a deployment is one clinic. Model-score bands per condition (diabetes, heart, kidney), care-gap interval overrides by rule id, and the outcome
  follow-up window. Bounds enforced on the server and reported all at once: mediumFrom 0.10-0.50, highFrom 0.30-0.90 and at least mediumFrom + 0.10 (two decimals), care-gap days 30-730 and at most twice the
  default (the `bp-uncontrolled` rule has no interval and cannot be changed), window 30-730. A reason is required; every change keeps who, when, why, old and new values; optional `expectedVersion` gives a `409` on a stale edit.
  Defaults equal the old constants, so behaviour is unchanged until someone edits (the existing `riskReport` tests pass untouched). `probabilityCategory` and `buildConditions` take the bands as parameters with the old
  constants as defaults. **Bands move only the model's own category**; the more-severe-wins merge is unchanged (tested: a guideline or KFRE result stays at its severity under the loosest bands).
  Each assessment stores `settingsVersion` (new column) and `results.settings` (version and bands); each condition carries `thresholds`. Care-gap intervals feed care gaps, the care-gap follow-up check and triage.
- **Not recomputed on read.** `/cohort` and `/cohort/triage` use the stored category (as before), not a recomputation from the stored probability; `latest.settingsChangedSince` flags an assessment made under
  earlier settings. It also turns true for a change that did not touch the bands (any version bump), so it over-warns slightly.
- **Shadow-mode outcomes** (`utils/riskOutcomes.js`, `riskPerformance.js`, `riskMetrics.js`, `services/riskOutcomeService.js`; `GET /performance`). Only structured labs: diabetes "later abnormal result" = a later HbA1c >= 6.5 or
  fasting glucose >= 126, kidney a later eGFR < 60 (CKD-EPI 2021, `egfrCkdEpi2021` in `utils/guidelines.js`; `renalFunction.js` has only Cockcroft-Gault) or UACR >= 30. No later test is excluded, never negative;
  already-met-the-definition (a prior positive lab, or `hasDiabetes` stored in that assessment's published inputs) is excluded; null probability excluded; heart is reported as unsupported. A later positive
  wins when results disagree. **One assessment per patient (the earliest usable one) is counted**, so a patient assessed ten times does not count ten times (a deviation from "n assessments": it is n patients).
  Metrics are on the model's raw probability. AUROC, calibration slope and intercept with 95% bootstrap intervals only at >= 50 patients with a later abnormal result and >= 50 with none (the `metrics.py` rule); below that only counts.
  The API keeps the field names `confirmed` / `notConfirmed` and status keys `confirmed` / `not_confirmed`; they mean "later abnormal result" / "no later abnormal result". **A single later abnormal test is not a diagnosis: ADA requires confirmation and KDIGO requires abnormality for at least 3 months, so these rates overstate true disease.**
  A stricter second tier, `repeatAbnormal` (diabetes: at least two abnormal later HbA1c / fasting-glucose results; kidney: two abnormal later results at least 90 days apart), is a top-level number on each condition beside `confirmed` and is shown in the doctor panel; AUROC and recalibration do not use it.
  Descriptive rates (mean predicted vs observed with a Wilson interval, by band, equal-size bins from 100) need 30 patients overall (10 per band). AUROC, Newton-Raphson logistic fits and the bootstrap are written in
  JS (seeded, no dependency) and checked against scikit-learn and `risk_engine/metrics.py` on a synthetic set (fixture `tests/fixtures/riskMetricsReference.json`, produced by a throwaway script, not kept).
  A doctor sees assigned patients only, an administrator the clinic; no patient identifier is in the response. Caveats (verification bias, tests ordered because of the condition, small samples, follow-up length) are in the response and the UI.
- **Local recalibration** (`utils/riskRecalibration.js`, `riskAdjustment.js`, `services/riskRecalibrationService.js`, table `RiskRecalibration`). Admin propose / activate (needs `confirm: true`) / retire, one ACTIVE per
  condition (database index, activation retires the previous one in the same transaction). Intercept-only from 100 + 100 (was 30 + 30), intercept and slope from 200 + 200; below that the reason is returned and nothing stored.
  A proposal carries bootstrap intervals, apparent (in-sample) before/after numbers and 5-fold cross-validated numbers. When ACTIVE, the adjustment is applied to the engine's model probability, its interval ends and the
  imputation range, never to guideline or published-score categories or the cross-check model; `rawProbability` is kept, the condition is `locallyAdjusted` with the recalibration id, the bands use the adjusted value,
  `what-if` uses the same adjustment before and after, and the stored assessment lists the recalibrations used. Actions are audit-logged (`RISK_SETTINGS_CHANGE`, `RISK_RECALIBRATION_PROPOSE/ACTIVATE/RETIRE`).
  No outcome data is created in any database: the full path is tested with synthetic fixtures inside tests only.
- **Sample-size citation (corrected after verification, see Post-verification corrections).** The original 30 + 30 floor had no published support and is replaced by 100 + 100. None of the papers is about model
  updating; they concern validating a model, so 100 + 100 is borrowed from the validation literature and is not an updating-specific citation. Collins, Ogundimu and Altman (Stat Med 2016;35:214): at least 100 events,
  ideally 200 or more (events only). Vergouwe et al. (J Clin Epidemiol 2005;58:475): at least 100 events and 100 non-events, a power argument (111 events to detect predictions 1.5 times too high on the odds scale).
  Snell et al. (J Clin Epidemiol 2021;135:79-89): more than 200 events and non-events are often needed for precise calibration estimates, tailor the calculation. Riley et al. (BMJ 2024;384:e074821): 200 + 200 is the
  common rule of thumb for calibration curves (100 + 100 for the c-statistic and slope), fixed rules are problematic, tailored calculations exist (for example 408 events for a slope interval of width 0.3). Abstracts, and
  full text for some, were read. Steyerberg 2004 (Stat Med 23:2567) supports parsimonious (intercept-only) updating at small samples but gives no number; Janssen 2008 (J Clin Epidemiol 61:76) found simple recalibration works
  about as well as revision. Su 2018 and any updating-specific sample-size rule were searched for and not found. Arithmetic with the slope fixed at 1: SE(intercept) = sqrt(1/E + 1/NE), so the 95% interval of the shift is
  +/-0.51 logits at 30 + 30 (odds off by a factor of 1.66 either way), +/-0.28 at 100 + 100 (1.32) and +/-0.20 at 200 + 200 (1.22). 200 each is kept as the floor for adjusting the slope; tailored calculations often need 400 or more events.
- **Frontend.** Admin page "Predictive settings" (`/admin/predictive-settings`, sidebar for administrators): bands and intervals with the bounds shown, required reason, history, and a "Local calibration" section
  (performance, eligibility reasons, propose, activate with a confirmation dialog, retire). Doctor: a collapsed "How well is this model doing here?" panel on the predictive page (loads only when opened), a
  "locally adjusted" badge with the original score, and the bands used on each condition card. Not looked at in a browser: `vite` still cannot start here (missing `@fontsource-variable/inter`), so layout and focus
  behaviour are covered by tests only.
- **Tests.** Backend before 1803 passed, 1 failed (the same `decisionSupport.integration` failure); after 1966 passed, the same 1 failed, 85 suites (+163 tests: bounds for every rejected case, defaults unchanged,
  bands vs guideline/published scores, 403 for doctor/receptionist/student/lab admin, history and audit, every outcome branch with injected `now`, refusal below the sample rule, fit vs an independent bisection and
  scikit-learn, activation uniqueness, `rawProbability`, what-if consistency, stored settings version, doctor sees only their patients). Frontend before 395 (37 files); after 438 (41 files), eslint clean.
- **Known gaps.** Outcomes are single later abnormal results with no confirmation (ADA: two abnormal results; KDIGO: at least 3 months; a single low eGFR may be acute kidney injury); the later test often comes from the same measurement that fed the score (kidney especially), so performance looks better than it would
  for screening. Heart cannot be checked at all. Outcomes follow no fixed horizon: any later result up to now counts, so older assessments have had longer to show a later abnormal result. Performance and proposals load the whole
  clinic's matching assessments and labs (since limitations round 2 in chunks of 250 patients, which bounds memory but not the total work; fine for one clinic, not for very large ones). Bootstrap intervals ignore that patients are not a random sample. Settings changes do not re-categorise old assessments.

### Phase 5: next-best-test, medication-linked review flags, clinic overview, demo seed

API: `backend/docs/api-routes.md` (Predictive analytics, Phase 5). Demo data: `docs/PREDICTIVE_DEMO.md`. No schema change, no migration.

- **Next-best-test** (`utils/nextBestTest.js`, `data/nextBestTestInputs.js`, `services/nextBestTestService.js`, `GET .../next-tests`). Lists the measurable inputs that are missing or stale and what they block: model inputs the
  engine estimated (its own `imputedInputs`) or could not run without, published-score inputs (IDRS, KFRE, PCE `missingInputs`), overdue care gaps (merged into the input they ask for, for example UACR, creatinine), and results over a year
  old. Each missing model input is re-scored at the low and high end of a plausible range (5th and 95th percentile of the NHANES adults file, recomputed from the CSV by a test), through the same `scoreWithEngine` as what-if (same
  clinic bands, same local adjustment, same timeout), in parallel, with at most 12 engine calls per request (1 + 2 x 5 inputs; the rest are reported as `notTested`). "Could change the category" is judged on the category a doctor would see
  (model, guideline and published score merged), so a guideline that already says high keeps it high. Engine down gives `engineAvailable: false` and a list from the record alone. Ranking: unlocks a not-calculated result, could change a category,
  overdue care gap, stale, then the rest. Read-only; no throttle (what-if has none) but the AI rate limiter covers it. It is stated everywhere as a sensitivity analysis, not a forecast.
- **Medication review flags** (`utils/medicationRiskLinks.js`, `services/medicationRiskService.js`, `GET .../medication-risks`). Saved prescriptions of the last 180 days matched with the existing curated drug database (aliases, classes, `RENAL_RULES`)
  and joined with structured results: (a) kidney: the latest Cockcroft-Gault clearance against the renal dosing rules (existing `evaluateDosing` decides "crossed"), and a Theil-Sen clearance trend projected to the avoid or reduce limit within 24 months;
  (b) potassium above the lab range on ACE inhibitors, ARBs, spironolactone; (c) two readings at or above 140/90 at least 28 days after an antihypertensive; (d) HbA1c at or above 7% at least 90 days after a sulfonylurea. Unrecognised drugs, and the
  unknown part of a combination, are always listed under `notChecked`; names with no Latin letters are kept; a damaged stored drug list is counted as unreadable, never as "no medicines". A signal that cannot be judged (no weight, old creatinine, no HbA1c,
  too few readings) is listed under `signalsNotEvaluated`. Wording is always "Review ..." with the evidence and the source; the renal message attributes the limit to the drug rules. Free text is never read.
  **Deviation from the brief:** the drug rules' thresholds are creatinine clearance, not eGFR, so the trend is built in clearance (same formula, today's weight for every date) and the latest eGFR is shown as extra evidence. **Skipped for lack of data in
  the drug database** (listed in `knownLimits`): NSAID with eGFR under 60 (the rules only restrict NSAIDs below a clearance of 30, which the renal signal covers), HbA1c for metformin or insulin (no antidiabetic class beyond sulfonylureas), other
  potassium-raising drugs.
- **Clinic overview** (`utils/clinicDashboard.js`, `services/clinicDashboardService.js`, `GET /api/predictive/dashboard`). A doctor sees their own adult patients; the system administrator the clinic, with no patient name or identifier in either response.
  Latest risk category counts; among patients with a diabetes signal, HbA1c below 7 and below 8 and no HbA1c in 12 months (denominator is everyone with the signal); blood pressure below 140/90 and 130/80 among patients with a reading in 12 months (the
  rest counted separately against everyone); lipid coverage; open care gaps by rule; eGFR, HbA1c and systolic trends; overdue follow-ups; the Phase 4 headline ("not enough data yet" until it is true) and whether a recalibration is active. Every rate has
  numerator, denominator, basis and the dates of the results used. Administrator view: counts under 5 are hidden, a rate is hidden when its numerator, denominator or remainder is under 5, group sizes follow the same rule, the risk-category table hides further cells so the
  total cannot be subtracted, and the overdue-follow-up patient count has a remainder rule. **Not done:** model-versus-guideline agreement (it needs every stored assessment decrypted and parsed). Bounded to 500 (doctor) or 2000 (clinic) patients.
- **Frontend.** "What would sharpen this?" (collapsed, loads only on opening because it re-runs the model) and "Medication review flags" panels in the patient view; a "Clinic overview" toggle on the predictive page and an administrator page and sidebar link
  (`/admin/predictive-overview`). Charts are SVG bars that repeat a number written in text, with tables, hatched "hidden" boxes and words and marks beside every colour; no new library. Not looked at in a browser (`vite` still cannot start here: missing `@fontsource-variable/inter`).
- **Demo seed** (`scripts/seedPredictiveDemo.js`, `database/seedPredictiveDemo.js`, `npm run db:seed-predictive-demo`). Five fictional patients (CNIC prefix 99998): declining kidney function, worsening HbA1c, stable control, overdue care gaps, sparse record, with risk profiles,
  UACR and 12 to 24 months of creatinine, HbA1c and blood pressure, built through the real services. Idempotent per part of a record (see the script header for what a half-finished run does), refuses to run or remove in production, touches only its own patients, creates no
  assessments, outcomes or recalibrations.
- **Review.** Two read-only reviews of the first version found real problems that were fixed before the tests below: group sizes printed beside suppressed rates (the total minus them recovered a hidden count), the under-18 count, a missing HbA1c or
  systolic value that compared as "below" a target, a high potassium with no lab flag ignored, silent "no flag" states, the renal message quoting the dosing imperatives, and a repeat prescription hiding older evidence.
- **Tests.** Backend before 1966 passed, 1 failed (the same `decisionSupport.integration` "treatment plans > validates the request"), 85 suites; after 2149 passed, the same 1 failed, 92 suites (+183 tests: ranking and call cap with a stubbed engine, 403 and under-18 on both patient routes, every medication flag branch and its no-flag and not-evaluated cases, dashboard denominators with missing data, small-cell suppression and role enforcement, seed idempotence). Frontend before 438 (41 files); after 481 (45 files), eslint clean.

#### Post-verification corrections (2026-11-24)

A read-only check of the rules and sample-size claims against primary sources (ADA Standards of Care 2025 and 2026, KDIGO 2024, the sample-size papers) found the points below. Earlier entries above are
unchanged except for the wording fixes marked in them. Behaviour changes are listed.

- **Blood pressure reading** (`bp-measured`): ADA rec 10.1 says "at every routine clinical visit, or at least every 6 months" in both editions; the earlier "not confirmed in 2025 or 2026" remark was wrong. Longest gap is now 183 days (was 365).
- **CKD referral number:** 11.12a in 2026 (11.9 in 2025). The "KDIGO heat map not read" remark is gone: KDIGO 2024 Figure 13 and Practice Points 2.1.1 and 2.1.2 are cited.
- **`egfr-declining-recheck` is stage-aware:** 365 days at eGFR 45 or more, 183 days from 30 to under 45, 91 days under 30 (minimum for the GFR category, albuminuria not considered). A clinic override changes the 365-day
  base; the shorter stage interval still applies below it. The "never more than twice the default" ceiling is measured against the 365-day base.
- **HbA1c:** the goal is under 7% (ADA 6.3a), so exactly 7.0 is not at goal; the 91-day interval now applies from 7.0 (was above 7.0).
- **Lipid source** now also gives the 2025 numbers (10.17 and 10.18). **`bp-uncontrolled`** note says 140/90 is lenient against ADA 10.4 (under 130/80) and 10.6 (treat at 130/80 or more).
- **Outcome wording:** one later abnormal result was called "confirmed". ADA requires confirmatory testing and KDIGO abnormality for at least 3 months, so every user-facing and documentation phrase now says "later
  abnormal result" / "no later abnormal result" and carries the caveat that a single later abnormal test is not a diagnosis and these rates overstate true disease. API field names are unchanged. A stricter
  `repeatAbnormal` count (diabetes: two abnormal later results; kidney: two at least 90 days apart) is reported beside the primary number; AUROC and recalibration do not use it.
- **Recalibration floor:** intercept-only now needs 100 + 100 (was 30 + 30, which had no support); the slope floor stays 200 + 200. 100 + 100 is borrowed from the validation literature (Collins 2016, Vergouwe 2005,
  Snell 2021, Riley 2024), none of which is about model updating; see the sample-size citation above.
- **KFRE wording:** the 2016 multinational equations used the CKD-EPI 2009 eGFR (not MDRD); MedPilot then fed CKD-EPI 2021 (fixed in limitations round 2: KFRE now uses CKD-EPI 2009).
- **Tests.** Backend before 2151 passed, 1 failed (the same `decisionSupport.integration` "treatment plans > validates the request"), 92 suites; after 2182 passed, the same 1 failed. Frontend 481 passed in 45 files before and after, eslint clean.
  New or changed cases: BP at 183 vs 184 days, eGFR 45 / just under 45 / 30 / just under 30 intervals and status, override semantics, HbA1c exactly 7.0, repeat-abnormal tiers (diabetes two results; kidney exactly 90 vs 89 days),
  recalibration refused at 99 + 99 and accepted at 100 + 100.

#### Known limitations across all five phases

What is and is not validated:

- **Nothing is validated on Pakistani patients.** The models were trained on public datasets (Pima women, a UCI referral population, 400 patients from one hospital in India) and checked against US survey data (NHANES), where the Pima model ranks well but its probabilities run far too
  high, the heart model is worse than an age-and-sex baseline, and the kidney model's 0.99 internal AUC does not transport. The published scores (IDRS, KFRE, PCE) have not been checked on South Asians here, and no published score was compared with the models.
- **There is no outcome data yet.** Shadow-mode tracking and local recalibration need real later results; a new installation says "not enough data yet", and the demo seed deliberately creates none. Heart disease cannot be tracked at all (no structured outcome). When data exists, outcomes are single measurements,
  the later test often comes from the same result that fed the score, only re-tested patients count (verification bias), and there is no fixed horizon. Recalibration sample sizes (100 + 100 for an intercept shift, 200 + 200 for a slope) are floors borrowed from the model-validation literature, not updating-specific rules; the earlier 30 + 30 floor was removed because it had no support.
- **Uncertainty is model uncertainty only** (bootstrap of the fitted model, an 80% range with no coverage guarantee), and imputation ranges use similar training patients; neither covers measurement error or a different population. Trend ranges cover slope uncertainty only, and a trend is a straight line through past results, not a prediction of treatment.
- **Thresholds and weights are judgement calls:** the 30% / 60% bands (adjustable within hard limits), the triage score weights, the KFRE 5% / 15% bands, the 7% HbA1c and 140/90 lines, the 90-day and 28-day lags and the 24-month projection limit in the medication flags, and the next-best-test ranges, which are typical US adults and not this clinic's patients.
- The next-best-test and the clinic overview describe sensitivity and records, not quality of care: the overview's rates use only structured results and can be wrong simply because the record is incomplete.

Features that depend on structured fields records may lack:

- Most published scores read "not calculated" until the risk profile (smoking, family history, waist, activity, BP treatment, known diabetes) and a UACR are recorded. Free-text diagnoses and medicines are never parsed, so a patient whose diabetes is only written in free text is not counted as diabetic in care gaps or the overview.
- Care gaps, trends and the overview use results of the last 5 years (12 months for the control rates); height is not stored with vitals, so BMI trends do not exist.
- Medication flags read only prescriptions saved in MedPilot in the last 180 days. The app does not record whether a patient takes a medicine, since when, or why it was prescribed, so every flag says "prescribed", and the blood pressure flag cannot tell a blood pressure indication from another one. The drug database covers about 60 drugs: anything else is listed as not checked.
  Clearance trends use today's weight for every date.
- Single-clinic assumptions: one global settings row (the hospital on a user is free text), whole-clinic queries for performance and proposals, and cohort lists bounded to 500 (doctor) or 2000 (clinic) patients.
- Operational: the throttle for assessments is judged on stored rows. `vite build` and the browser were not available in this checkout, so layouts and focus behaviour were first covered by tests only (later checked in a browser for the doctor and admin pages). The ai-engine, backend and frontend Docker images were built later; compose startup and container healthchecks were not checked.

### Limitations round 2 (2026-11-26)

Fixes for known limitations of the five phases. API reference: `backend/docs/api-routes.md`. One migration, `20261126120000_followup_one_open_care_gap`.

- **KFRE eGFR equation (fixed).** The eGFR that goes into KFRE, and its eGFR under 60 test, is now CKD-EPI 2009 (non-Black coefficients: 141 x min(Scr/k,1)^a x max(Scr/k,1)^-1.209 x 0.993^age x 1.018 [female]; k 0.7 / 0.9, a -0.329 / -0.411), the equation the 2016
  multinational equations were derived with. Constants checked against Levey et al., Ann Intern Med 2009;150:604 (PMC2763564). Everything else (guideline cards, staging, trajectories, care gaps, medicines) still uses CKD-EPI 2021, which gives values about 1 to 4 units higher, so the KFRE
  eGFR and the card's eGFR can differ; `details.egfrEquation` and the `limits` text say so. A patient whose 2021 eGFR is just above 60 can now get a KFRE (for example a 60-year-old man with creatinine 1.3: 62.9 by 2021, 59.3 by 2009). Tests use independent Python values.
- **Published scores flag old inputs (fixed).** Each score carries `inputDates`, `oldestInputDate`, `stale`, `staleInputs` and `staleNote`; stale means a lab or vital input older than 365 days (the guideline cards' rule). The value and the more-severe-wins role are unchanged, the condition card's summary repeats the note, and the
  panel names the old input and says to recompute with a fresh result. A value typed for the assessment is current (no date); the risk profile is dated but never makes a score stale.
- **Published scores before an assessment (fixed).** `GET /api/predictive/patients/:patientId/published-scores` (no model call, nothing saved, no alert), shown in the data-input step and read again after the profile is saved; the old "run a new assessment" text is gone.
- **what-if extra queries (fixed).** The record is read once for both sides and the risk profile and UACR queries are skipped (`loadRecord`); the features, provenance and guideline inputs are tested equal to a fresh build.
- **Care-gap follow-up race (fixed).** A partial unique index on open care-gap follow-ups per patient and rule (hand-written, not in `schema.prisma`; keep it when squashing, and do not accept a `migrate dev` offer to drop it); the service turns the unique violation (P2002) into the existing follow-up with `created: false`.
  The migration first cancels older duplicates (none existed in the dev database). Tested with two and five parallel creations against the real test database, bypassing the in-process lock.
- **Dashboard and cohort scale (measured, partly optimised).** 2,000 synthetic adults, 4,241 stored assessments (about 12 KB of JSON each), 8 k lab results, on a throwaway database. Before: overview 2.5 to 2.8 s, heap growth about 220 MB (peak RSS growth 328 MB on the first call), almost all in outcome tracking (loading all assessment JSON, then 300-repeat bootstrap
  intervals the overview does not print). After: overview 1.1 to 1.9 s (2.5 s on the very first, cold call of a process), heap growth 36 to 95 MB. Cohort 40 to 90 ms and triage 160 to 260 ms needed nothing. The full `/performance` answer takes 1.7 to 2.4 s (3.0 s once) because of the bootstrap and was left alone (the panel loads it only when opened); its heap growth fell from about 195 MB to 100 MB. The
  overview now asks for a headline-only summary (same counts and status), and assessments are read and reduced 250 patients at a time. Outputs of all six calls are identical before and after on the bench data (hashes of the JSON). The doctor's overview reads at most 500 patients and the administrator's 2,000, so those limits, not the speed, set the scale.
- **Clinic overview small-cell inference (fixed).** In the administrator view, a shown group size, rate denominator or care-gap "applies to" count could leave a group of 1 to 4 patients when subtracted from the clinic total (reported case: 27 patients, 26 with a blood pressure reading). Now hidden when the rest is 1 to 4, and the nested and partitioned cells (130/80 inside 140/90, HbA1c below 7 inside below 8, overdue and due soon inside "applies", the falling-eGFR rule beside the diabetes group,
  the blood pressure rule beside the 12-month group, the lipid two-by-two table) are checked as well. A random-clinic test (500 clinics) checks that no shown number gives a group of 1 to 4. The doctor's view is unchanged.
- **Source wording verified (no scoring change).** IDRS: the 2005 paper itself has a three-step activity item and gives only 60 or more as its optimal cut-off (72.5% sensitivity, 60.1% specificity); the four-step item and the 30 to 50 band are the later MDRF-IDRS, which is what is implemented, and the source and `limits` text now say so. KFRE: the North American baselines 0.9750 and 0.9240 are verified
  (official kidneyfailurerisk.com source and back-calculation from Tangri 2016); 0.9751 is not supported and is not used. PCE: coefficients, means and baseline survival verified against Goff 2013 Table A; the age range 40 to 79 and the use of the white equations for other races are in the guideline, but the total cholesterol 130 to 320, HDL 20 to 100 and systolic 90 to 200 ranges come from ACC
  risk-tool implementations, not the guideline text (secondary). ACC/AHA 2017 blood pressure categories verified against the guideline's Table 6; the over-180/120 label stays a hedged "range" because the guideline's emergency needs target-organ damage.
- **Still not done or still true.** KFRE is still not validated on Pakistani patients; the two eGFR equations now coexist, which a reader of the cards can notice. Outcome tracking still reads every matching assessment (chunked, not indexed or summarised): a clinic far beyond a few thousand assessed patients would need a stored summary column, which was not added (schema change). The full performance
  answer is bootstrap-bound and not cached. A stale score is only flagged, never recomputed or lowered. The small-cell rules still do not cover differences between two cells of unrelated groups, and a rate of 100% or 0% inside a group is hidden by the existing rule. The follow-up index covers only care-gap follow-ups; two simultaneous manual follow-ups are still allowed. The browser was still not available, so the new panel is covered by tests only.
- **Tests.** Backend before 2182 passed and 1 failed (the same `decisionSupport.integration` "treatment plans > validates the request"), 92 suites; after 2240 passed, the same 1 failed, 97 suites (+58 tests: KFRE 2009, stale flags, preview endpoint and what-if reads, race and index, complement suppression incl. a random-clinic check, chunked and headline outcome reads). Frontend before 481 (45 files); after 490 (46 files), eslint clean.

### Incident-risk scores (2026-11-29): FINDRISC, and why not QRISK3

Branch `feat/incident-risk-scores`. Why: the three machine-learning models describe **current** disease, not future disease (see "What 'not a future-disease prediction' means" in
`docs/SUPERVISOR_REPORT.md`). The only forward-looking scores were PCE and KFRE. This adds a third genuine forecast, for type 2 diabetes. One migration,
`20261129120000_findrisc_profile_answers` (five nullable columns on `RiskProfile`).

- **FINDRISC** (`computeFindrisc` in `backend/utils/publishedScores.js`): the revised 0 to 26 Finnish Diabetes Risk Score, 10-year risk of drug-treated type 2 diabetes. Five new profile answers
  (relatives with diabetes by degree, ever on blood pressure medicine, ever high glucose, 30 minutes of daily activity, daily vegetables or fruit) and a BMI derived from weight and height. It is
  **shown for information only**: it does not raise or lower any condition card. Missing answers are listed, never assumed. The existing "parents with diabetes" and "taking blood pressure medicine
  now" answers are reused only where they settle the FINDRISC question (a parent is first-degree; treated now means ever treated); "neither parent" and "not treated now" stay missing.
- **How the points were checked.** Three independent copies agree on every point: the Finnish Diabetes Association form as hosted by the IDF, the Canadian Task Force on Preventive Health Care
  page and Jølle et al. 2019 (PMC6887494). **The 2003 paper itself could not be opened** (publisher and PMC refused automated access), so the 0 to 26 form is cited through those copies. Boundary wording
  differs in one place: the Task Force prints BMI "25.0 to 29.9 / 30.0 or more", the Finnish form "25 to 30 / over 30"; the code follows the Finnish form (exactly 30 is the middle band).
- **The 10-year percentages are the weak part.** 1% / 4% / 17% / 33% / 50% for bands under 7 / 7 to 11 / 12 to 14 / 15 to 20 / 21 or more come from the Finnish form. A Norwegian population study
  (HUNT, Jølle 2019) observed much lower 10-year rates at the same scores (about 12% at 15 to 19 and 25% at 20 to 26, read through a summarising tool, not checked against the paper's tables), and the
  authors say the official figures over-state risk. South Asian evidence is small and cross-sectional (Kerala n=451 AUC 0.81 for existing dysglycaemia; Mysore n=160 poor; a Rawalpindi feasibility
  study with no accuracy figures). **No prospective validation of the 10-year figures in South Asian people was found.** The card therefore says "treat it as an upper estimate" and the limits text says so.
- **Licence not confirmed.** No usage terms were found on any page; it is widely reused and credited to Lindström and Tuomilehto. Before any release outside a university project, ask the Diabetes
  Association of Finland.
- **QRISK3 was investigated and not built.** The algorithm is LGPL v3 or later (ClinRisk, 2017) and runs offline, but: it needs a Townsend deprivation score (a UK postcode measure with no
  Pakistani equivalent), the standard deviation of repeated systolic readings and several conditions this record does not hold in structured form, so most patients could not be scored; the
  only copy of its source is third-party (the official page returns 404); its test vectors are in a binary `.RData` file, so a transcription of about 110 coefficients could not be checked here;
  ClinRisk's disclaimer must accompany every score and QRISK is a trademark; and in UK Biobank QRISK3 and PCE both under-estimated South Asian risk by a similar amount, so it would not fix the
  problem it was meant to fix. Revisit only if a clinic records those inputs.
- **Still not a trained incident model.** No free, local dataset with real follow-up for diabetes or kidney disease was identified. A 10-year heart-disease model on the Framingham teaching data was
  considered and **not started**: it needs a downloaded dataset, and PCE already covers that outcome. The shadow-mode tracker keeps collecting this clinic's own later results.

### Treatment comparison (2026-11-29)

Why: the Mid-I report (Module 4, FR5 and research gap 5) asks for predicted treatment outcomes compared across regimens. MedPilot has no outcome data of its own, so this cannot be a prediction.
What was built instead is an honest, label-everything comparison from **published average effects**. No new migration. API: `POST /api/decision-support/patients/:patientId/treatment-comparison`
(`backend/docs/api-routes.md`). Shown under the guideline treatment plan on the Guidelines page, collapsed until asked for.

- **Scope: three guidelines only** (type 2 diabetes, hypertension, dyslipidaemia): the only ones whose regimens have a measurable outcome the record already holds (HbA1c, blood pressure, LDL).
- **Effect sizes actually used** (`backend/data/treatmentEffects.js`; each carries its source, population, what was read and what could not be checked):
  HbA1c, change against placebo: metformin about -1.0 (Sherifali, Diabetes Care 2010; a rounded figure with no interval); empagliflozin added to metformin -0.69 (-0.81 to -0.57) and gliclazide
  added to metformin -0.70 (-0.85 to -0.56) (Mearns, PLoS One 2015, Table 2). Blood pressure: one drug at standard dose about -9.1/-5.5 mmHg from an average starting pressure of 154/97, the five
  main classes similar (Law, BMJ 2009 and 2003). LDL: high-intensity statin lowers it by 50% or more, moderate-intensity by 30% to 49% (2018 AHA/ACC guideline). Events: 0.91 per 5 mmHg lower
  systolic pressure (BPLTTC, Lancet 2021, people without prior cardiovascular disease) and 0.78 per 1 mmol/L lower LDL (CTT, Lancet 2010).
- **Deliberately left empty.** The two-drug blood pressure start shows "no verified estimate": the sources say class effects add up, but the combination values could not be read. No per-class blood
  pressure value was used (the per-class table could not be read). The ADA Standards of Care efficacy table (Table 9.2) and the ADA/EASD 2022 report give only qualitative ratings, so they are not used
  for numbers. Simvastatin, rosuvastatin and other per-drug LDL values were not verified and are not used.
- **Verification limits.** Every number was read through a summarising tool, not as a page image. Table 2 values (Mearns) and the intensity bands should be re-checked against the papers before any
  clinical use. The statin intensity table (which dose is high or moderate intensity) is an image that could not be re-read; the page says so.
- **What the page says.** Population averages, not a prediction for this patient; the effect size of one measure only (not weight, hypoglycaemia, heart or kidney benefit, cost); the guideline's draft,
  not-reviewed status; the regimen's safety status beside the numbers; an old starting value flagged; "if the average held" rather than "will".
- **Not built.** The clinic's own outcomes (prescription followed by the later HbA1c, blood pressure or LDL), from the shadow-mode tracker: it needs a decrypted prescription parser, a minimum group size
  and a confounding-by-indication warning, and would read "not enough data yet" until real patients exist. Absolute event risk (needs a baseline risk, for example PCE) is also not shown.

- **Review fixes (independent code review, same day).** The reviewer found no critical or high problems; five medium ones were fixed:
  (1) goal wording described the patient ("likely"), now it describes the average ("Average reaches goal", "Average close to goal", "Average does not reach goal"), and says when no interval was published;
  (2) numbers were matched by regimen id only, so a library edit that kept the id but changed the drug would have kept the old number; each estimate now records the exact drugs and doses it was measured on
  and any other regimen shows "no verified estimate"; (3) the average fall was applied whether or not the patient already takes the drug, is already at goal, or would be pushed to an implausible value:
  none of these is projected any more, and every result states that the starting value is taken as untreated; (4) the LDL range is a guideline band, now labelled as such on the card; (5) a blocked
  regimen now has a distinct border, a "shown for comparison only" line, no goal chip or event estimate, and is listed last. Also fixed: an undated or future baseline is treated as missing, loading is announced,
  the toggle names the panel it controls. Left as it was: one 365-day stale threshold for every measure (a clinical call; an HbA1c over a year old is flagged, one at 11 months is not).
