# AI engine

A small FastAPI service with three parts:

1. **Risk models** (real, trained here): scores for type 2 diabetes, heart disease and chronic kidney disease, with an
   explanation of what drove each score. Used by the predictive analytics page.
2. **Statistical diagnosis model** (real, trained here, `diagnosis_engine/`): calibrated probabilities for nine common
   febrile and infectious illnesses from the doctor's free-text symptoms, vital signs and lab results. See
   [Diagnosis model](#diagnosis-model) and the full evaluation in `docs/diagnosis-model-evaluation.md`.
3. **Stand-in for the external diagnosis model**: `POST /predict` only satisfies the contract of the older external
   diagnosis service so the stack boots without it.

## Diagnosis model

Diseases: dengue, malaria, typhoid, pulmonary tuberculosis, pneumonia, acute viral hepatitis, urinary tract infection,
acute gastroenteritis, common cold. Training data: Kaggle *Disease Symptom Prediction* (`data/raw/dataset.csv`) and
*Symptom2Disease* (`data/raw/Symptom2Disease.csv`); sources in `data/raw/DIAGNOSIS_PROVENANCE.json`.

| File | What it does |
|---|---|
| `diagnosis_engine/vocabulary.py` | the nine diseases, ~50 symptoms with English and Roman Urdu patterns |
| `diagnosis_engine/matcher.py` | free text to symptoms: spelling correction, clause splitting, negation ("no cough", "khansi nahi") |
| `diagnosis_engine/data.py` | loads both datasets, removes duplicates, converts the sentences with the matcher |
| `diagnosis_engine/modeling.py` | augmentation (simulated doctor entries), candidate models, cross-fitted calibration |
| `diagnosis_engine/evaluation.py` | nested cross-validation, McNemar test, abstention curve, cross-dataset tests |
| `diagnosis_engine/evidence.json`, `evidence.py` | lab and vital-sign likelihood ratios and the Bayes update (**approximate, pending clinical review**) |
| `diagnosis_engine/predict.py` | answers one case; every lab result sent is reported as used or not used with the reason |

```bash
python training/train_diagnosis.py     # full training and evaluation (about an hour on a 4-core laptop); --quick for a smoke test
python training/diagnosis_report.py    # writes docs/diagnosis-model-evaluation.md and its charts
```

The model is trained while the Docker image is built, like the risk models.

## Medical literature RAG (optional)

`rag/` retrieves passages from a medical literature library for the doctor's literature page (MedCPT embeddings
and a FAISS index; corrective grading and cited answers come in later phases). It needs extra packages
(`requirements-rag.txt`) and a built library; without them the rest of the engine runs as before. See
[rag/README.md](rag/README.md).

## Risk models

| Condition | Trained on | Rows | Model | CV AUC | Inputs |
|---|---|---|---|---|---|
| Type 2 diabetes | Pima Indians Diabetes (NIDDK) | 768 | gradient boosting, monotone | 0.83 | glucose, diastolic BP, BMI, age |
| Heart disease | Heart disease, statlog (UCI) | 270 | logistic regression | 0.79 | age, sex, systolic BP, total cholesterol, exertional angina |
| Chronic kidney disease | Chronic kidney disease (UCI) | 381 adults | logistic regression | 0.99 | age, diastolic BP, glucose, urea, creatinine, sodium, potassium, haemoglobin |

AUC is a **nested** cross-validation estimate (retrain to refresh the figures; they are in `models/model_cards.json` and in
`docs/ML_VALIDATION_REPORT.md`): the model is chosen using only each training fold, so the score is not flattered by the
choice. For each condition a logistic regression, a spline logistic regression and a monotone gradient-boosted model are
compared; the simpler one wins unless a later one is better by more than 0.01 AUC, and a candidate that is not monotone along
a clinically obvious direction (for example diabetes risk falling as BMI rises) cannot be chosen. The exact numbers,
calibration tables and caveats are in each model card: `GET /risk/cards`, or `models/model_cards.json` after training.

### Phase 3 upgrade: imputation, calibration, uncertainty, external validation

- **Imputation.** A missing input is estimated from the supplied ones (`IterativeImputer`, the first step of every pipeline, so it
  is refitted inside each cross-validation fold and cannot leak). There are no missing-indicator columns, because in the kidney
  data missingness tracks the diagnosis. The response lists `imputedInputs` (label and estimate) and, when anything was
  estimated, `imputationRange`: the 80% spread of the score when the missing values are replaced by real values from the 30
  most similar training patients.
- **Calibration.** `risk_engine/calibration.py` offers no calibration or a two-parameter sigmoid map, chosen by cross-fitted Brier
  score and only used if it gains at least 0.0005. Isotonic is not offered: a few hundred patients are too few. The cards report
  calibration slope, intercept, Brier and the largest gap between predicted and observed risk in five equal-sized risk groups,
  before and after, and which calibrator was deployed.
- **Uncertainty.** `probabilityInterval: { low, high, level: 0.8 }` is the spread of 60 models refitted on bootstrap resamples (for the
  NHANES cross-checks the survey's PSUs are resampled within strata). It
  is model uncertainty only and not a coverage guarantee. Conformal prediction is not used (too little calibration data).
- **NHANES cross-check models** (`diabetes_nhanes`, `heart_nhanes`, `kidney_nhanes`): trained on CDC NHANES 2011-2018 adults
  (`data/nhanes/nhanes_adults.csv`, rebuilt with `training/fetch_nhanes.py`). They estimate PREVALENT disease in a US
  sample and are returned as `crossCheck` beside the main result. They never change the category. Predictors exclude every input
  that defines the label (diabetes: no glucose or HbA1c; kidney: no creatinine, urea or ACR). Weighted or unweighted fitting is
  decided per model by a rule fixed in advance (`risk_engine/weighted.py`: the weighted fit must match the weighted US prevalence
  better, and not lose more than 0.01 AUROC); the model card says which was used (`card.weighting`, and a sentence appended to the
  caveat) and `docs/ML_VALIDATION_REPORT.md` has the comparison. A weighted model's probabilities and the `prevalence` returned
  beside them refer to US adults; an unweighted one's refer to the sampled adults. The CSV carries the survey design (`weight` =
  WTMEC2YR / 4, `fastingWeight` = WTSAF2YR / 4, `stratum` = SDMVSTRA, `psu` = SDMVPSU; strata and PSUs are unique only within a
  cycle). Diabetes uses a fasting glucose only for the fasting subsample (WTSAF2YR > 0). Serum creatinine is Jaffe in 2011-2016 and
  enzymatic in 2017-18 (NCHS bridging equation not applied; small effect, see `docs/ML_VALIDATION_REPORT.md`). The existing
  Pima, statlog and UCI models were kept: the cross-check models need different inputs and describe a different population.
  Data licence: NHANES public-use data, CDC/NCHS, used under the NCHS Data User Agreement (statistical reporting and analysis only; no
  attempt to identify any person; no linking to identifiable data). CDC-authored material is public domain under CDC's agency
  materials policy; the Data User Agreement is the governing terms of use. Citation: Centers for Disease Control and Prevention
  (CDC). National Center for Health Statistics (NCHS). National Health and Nutrition Examination Survey Data. Hyattsville, MD:
  U.S. Department of Health and Human Services, Centers for Disease Control and Prevention, 2011-2018.
- **External validation.** `risk_engine/validation.py` tests each model on a source it was not developed on (Pima model on NHANES
  women and the NHANES Asian subgroup, NHANES models on Pima, statlog and UCI) with bootstrap intervals, sex and ethnicity
  subgroups where there are at least 50 events (unweighted counts), and a simple-baseline comparison. Where the test data is NHANES
  the intervals are design-based (`risk_engine/survey.py`: PSUs resampled with replacement within (cycle, stratum), Rao-Wu version with
  n - 1 draws per stratum because the plain n-draw version is noisy and biased narrow with 2 to 3 PSUs per stratum; the plain and the
  naive patient-bootstrap widths are kept beside them). Clustering widens Brier and calibration-intercept intervals but hardly AUROC. The report also has weighted estimates, the weighted-versus-unweighted fitting comparison and a
  prevalence check: survey-weighted, age-standardised (2000 US standard population, groups 20-39 / 40-59 / 60+) diabetes
  prevalence per cycle against NCHS Data Brief 516 (`risk_engine/prevalence.py`). `python training/validate_external.py`
  writes `docs/ML_VALIDATION_REPORT.md`; `training/train.py` embeds the same numbers in the model cards.

- **Pakistani sanity check (weak).** `training/kp_iphs_sanity.py` scores the NHANES diabetes cross-check family, refitted on age, sex
  and BMI, against the open KP-IPHS 2016-17 survey (Figshare doi 10.6084/m9.figshare.26364112.v1, CC BY 4.0; the raw file stays outside
  the repository, only aggregates are kept in `data/external/kp_iphs_sanity.json`). The label is self-reported diabetes, 28% of adults
  did not answer, there is no blood pressure or glucose, the sample is not weighted, and waist units are mixed (cleaning rule in the
  script). It is a sanity check of the age, sex and BMI behaviour, not a validation for Pakistani patients; the report says so.

### What the score means, and what it does not

- The datasets label **"has the condition now"**. A score is how closely a patient's measurements resemble patients
  with the condition. It is **not** a forecast over a time horizon, and nothing here was validated on local patients.
- Everything is small (270-768 rows) and from specific populations (Pima Indian women, cardiac referrals, one Indian
  hospital). Each card states its own caveat, and the UI shows it.
- The backend shows scores next to **guideline rules** (ACC/AHA blood pressure, ADA glycaemia, ATP III lipids, CKD-EPI
  eGFR) and displays the more severe of the two, so a low model score can never hide a guideline-range result.
- **Explanations** compare each value with a typical patient *without* the condition. Comparing with the average training
  patient misled: the kidney data's average creatinine is pulled up by extreme cases, so an abnormal 1.9 mg/dL looked
  protective.
- Inputs were removed when they hurt more than they helped. Chest pain type was dropped from the heart model because in
  a referral population patients with *no* chest pain had the highest disease rate, so the model would have told a
  doctor that an absent symptom raises risk (about 0.05 AUC lost). Fasting blood sugar had a slightly negative
  coefficient and no benefit. Known hypertension and diabetes were dropped from the kidney model because every patient
  *without* kidney disease in that dataset had neither (a selection artifact), so the model read either as near-proof of
  disease and scored such patients above 99% (about 0.003 AUC lost). The reasons are recorded in each card under
  `excluded_features`.
- Diabetes scores are constrained so that more glucose, BMI, age or blood pressure never lowers the score.
- Missing inputs are **estimated** from the supplied ones, never replaced silently by a healthy value, and are listed with the
  result together with the score range if they had been measured. (The first release filled them with a healthy reference, which
  could hide a missing result.) Too few measurements returns `insufficient_data` instead
  of a number: kidney needs creatinine plus at least three other measurements, and age alone never counts. Values outside
  the training range are flagged, and so are patients outside the trained population (the diabetes model saw only women
  aged 21 and over), through `applicabilityNotes`.
- Sodium, potassium and haemoglobin were missing far more often in kidney patients than in others. The model cannot use
  that, so its accuracy is optimistic for a real clinic and scores are less reliable when those labs are missing.

## Setup

```bash
cd ai-engine
pip install -r requirements-dev.txt
python training/fetch_data.py     # only needed to refresh data/raw/*.csv (they are committed)
python training/fetch_nhanes.py --raw-dir <empty folder outside the repo>   # only to rebuild data/nhanes/ (committed)
python training/train.py          # writes models/*.joblib and models/model_cards.json (a few minutes)
python training/validate_external.py   # rewrites docs/ML_VALIDATION_REPORT.md from the cards
uvicorn app:app --port 8000
```

`requirements.txt` needs scikit-learn 1.9.1 or later: 1.7.2 and 1.8.0 raise an error in `MLPClassifier(early_stopping=True)` with string
class labels, which the diagnosis engine's models use (fixed upstream by scikit-learn PR #33774, in the 1.9.0 release notes).

Then set `RISK_ENGINE_URL=http://localhost:8000` in `backend/.env`. With Docker the image trains the models while it is
built: `docker compose up --build`.

**Authentication.** Set `ENGINE_API_KEY` for the service and the same value as `RISK_ENGINE_API_KEY` in `backend/.env`. With a key set,
`POST /predict/risk`, `GET /risk/cards` and `POST /predict` need the header `X-Engine-Key` (constant-time comparison, `401` otherwise);
`GET /health` stays open for container health checks. With no key the service is open and logs a warning at startup: only acceptable on a
developer's machine. Docker Compose requires the key. A backend that is refused degrades the assessment to guideline results with a reason.

Tests (they train into a temporary folder, so no model files are needed): `python -m pytest -q`

## API

| Endpoint | Purpose |
|---|---|
| `GET /health` | `{ status, riskModels, missingModels, riskModelVersion }`; `degraded` if any model is missing |
| `GET /risk/cards` | model cards: rows, cross-validation, reliability before/after, provenance, external validation, the NHANES `crossCheck` card, caveats |
| `POST /predict/risk` | body `{ "features": { age, sex, bmi, systolicBp, ... } }` (at most 64 keys); 422 with a reason for out-of-range values |
| `POST /predict/diagnosis` | body `{ "symptoms": [text, ...], "vitals": { temperatureC, heartRate, respiratoryRate, spo2, systolicBp, daysAgo }, "labs": [{ code, name, value, unit, daysAgo }] }`; returns all nine probabilities, the top three with their symptom factors (odds ratios) and lab/vital factors, the symptoms understood, and every lab result as used or not used with the reason. 503 when the model is not trained |
| `GET /diagnosis/card` | the diagnosis model's card: data, selected model, nested cross-validation, comparison, McNemar, calibration, abstention, limitations |
| `POST /predict` | stand-in diagnosis response (see below) |

`POST /predict/risk` returns, per condition, `probability`, `prevalence` (share of training patients with the condition),
`probabilityInterval`, `drivers` (top five inputs with direction and size), `imputed` (labels), `imputedInputs` (label and
estimate), `imputationRange`, `outOfRange`, `applicabilityNotes`, `crossCheck` (the NHANES model result, same shape, or
`insufficient_data`), and `model` details (now with `calibration` and `externalValidation`), or
`status: "insufficient_data"` with what is missing. Features use clinical units: mg/dL for glucose, cholesterol,
creatinine and urea; mmHg; g/dL; mmol/L. See `risk_engine/schema.py` for the limits.

## Data

`data/raw/*.csv` are copies of public datasets fetched from OpenML (which mirrors the UCI and NIDDK originals) by
`training/fetch_data.py`; `data/raw/PROVENANCE.json` records where each came from. They are about 95 KB together and
committed so training is reproducible offline. The raw files have quirks that the loaders handle and the tests cover:
zero used for "not measured" in the Pima data, implausible values (sodium 4.5, potassium 47) and stray tabs and quote marks
in the kidney labels.

## Diagnosis and X-ray services (external)

| Backend env var | Service | Endpoints the backend calls |
|---|---|---|
| `AI_ENGINE_URL` | Differential diagnosis LLM | `GET /health`, `POST /predict` (or `POST /api/diagnose`, see `AI_ENGINE_DIAGNOSIS_PATH`) |
| `XRAY_AI_URL` | Chest X-ray (MedGemma) | `GET /health`, `POST /analyze` (multipart field `file`) |

`GET /health` must return HTTP 200 JSON; the backend exposes it to the UI as `GET /api/ai-engine/health` and
`GET /api/xray/health`. Long generations are expected (the backend waits up to `AI_ENGINE_TIMEOUT_MS`, 15 minutes by
default), and free ngrok URLs change on every restart, so update the variable and restart the backend when they do.
