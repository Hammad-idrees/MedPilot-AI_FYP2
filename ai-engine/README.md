# AI engine

A small FastAPI service with two parts:

1. **Risk models** (real, trained here): scores for type 2 diabetes, heart disease and chronic kidney disease, with an
   explanation of what drove each score. Used by the predictive analytics page.
2. **Stand-in for the diagnosis model**: the diagnosis LLM and the X-ray model run elsewhere (Colab or a GPU host).
   `POST /predict` here only satisfies the contract the backend expects so the stack boots without them.

## Risk models

| Condition | Trained on | Rows | Model | CV AUC | Inputs |
|---|---|---|---|---|---|
| Type 2 diabetes | Pima Indians Diabetes (NIDDK) | 768 | gradient boosting, monotone | 0.83 | glucose, diastolic BP, BMI, age |
| Heart disease | Heart disease, statlog (UCI) | 270 | logistic regression | 0.79 | age, sex, systolic BP, total cholesterol, exertional angina |
| Chronic kidney disease | Chronic kidney disease (UCI) | 381 adults | logistic regression | 0.99 | age, diastolic BP, glucose, urea, creatinine, sodium, potassium, haemoglobin |

AUC is a **nested** cross-validation estimate (figures from training on 2026-09-30; retrain to refresh them): the model is
chosen using only each training fold, so the score is not flattered by the choice. For each condition a simple logistic
regression and a small gradient-boosted model are compared and the simpler one wins unless the boosted model is clearly better.
The exact numbers, calibration table and caveats are in each model card: `GET /risk/cards`, or `models/model_cards.json`
after training.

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
- Missing inputs are filled with the **healthy reference** (a typical patient without the condition) and listed with the
  result, so a missing value can never push a score up unseen. Too few measurements returns `insufficient_data` instead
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
python training/train.py          # writes models/*.joblib and models/model_cards.json
uvicorn app:app --port 8000
```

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
| `GET /risk/cards` | model cards: rows, cross-validation, calibration, caveats |
| `POST /predict/risk` | body `{ "features": { age, sex, bmi, systolicBp, ... } }` (at most 64 keys); 422 with a reason for out-of-range values |
| `POST /predict` | stand-in diagnosis response (see below) |

`POST /predict/risk` returns, per condition, `probability`, `prevalence` (share of training patients with the condition),
`drivers` (top five inputs with direction and size), `imputed`, `outOfRange`, `applicabilityNotes`, and `model` details, or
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
