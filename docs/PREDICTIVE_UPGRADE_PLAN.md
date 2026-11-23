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
