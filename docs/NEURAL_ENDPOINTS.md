# Neural model endpoints (ai-engine + backend)

Status: integrated and tested on 2026-12-06 in the working checkout (nothing committed). Everything below describes the code as written. Section 7 lists what is not done.

Two research models are now reachable from the application's server side:

| Model | ai-engine endpoint | Backend route | Roles |
|---|---|---|---|
| Neural partial-answer diagnosis ensemble (49 diseases, DDXPlus) | `POST /predict/neural-diagnosis` (+ `GET /predict/neural-diagnosis/status`) | `POST /api/clinical-support/neural-diagnosis` | DOCTOR |
| Monotone multi-head neural risk model (NHANES) | `POST /predict/neural-risk` | `POST /api/predictive/neural-risk` | DOCTOR, NURSE (same as the existing `assess` route) |

The backend is the only caller of the ai-engine. The ai-engine routers are `ai-engine/neural_diagnosis/api.py` and `ai-engine/neural_risk/api.py`, included from `ai-engine/app.py` (two imports, two `include_router` lines).

## 1. Auth and de-identification

- ai-engine: the same `require_engine_key` dependency as the other scoring endpoints (`X-Engine-Key` header compared in constant time against `ENGINE_API_KEY`; 401 on a missing/wrong key; open only when `ENGINE_API_KEY` is unset, as for the existing endpoints).
- Request models use `extra="forbid"`: any field that is not listed below (name, CNIC, phone, date of birth, record id, `patientId`...) is refused with HTTP 422 and never ignored silently. Only age, sex, evidence codes and measurements are accepted.
- backend: `requireAuth` + `requireRoles`, an express-validator whitelist (unknown fields → 400, `validators/neuralModelValidators.js`), then `services/neuralModelService.js` sends only the whitelisted fields with `X-Engine-Key` (`RISK_ENGINE_URL`, `RISK_ENGINE_API_KEY`, as the existing diagnosis bridge). The routes take no patient id at all.
- Audit: the global `auditTrail` middleware (applied to every `/api` route) writes one audit row per request (user, route, status; it never stores bodies or patient values). The Jest tests check that a row is written and that it contains no request values. No route-specific audit code was added.
- Rate limit: `/api/clinical-support/*` is already under `aiLimiter`; `/api/predictive/neural-risk` was added to the `aiLimiter` list in `backend/app.js`.

## 2. `POST /predict/neural-diagnosis`

Request (JSON):
- `age` number 0–120 (required); `sex` `M|F|male|female`, case-insensitive (required)
- `initialComplaint` evidence code, e.g. `E_91` (required; `[A-Za-z0-9_@]`, max 60)
- `answers` object evidence code → boolean (present / absent), at most 60 entries (optional)

Evidence codes are the 504 DDXPlus evidence strings of `neural_diagnosis/data.py` (e.g. `E_91`, `E_54_@_V_161`). An unknown code gives 422.

Response:
- `probabilities.top`: top 5 `{disease, probability, severity}`; `probabilities.all`: all 49 probabilities (temperature-scaled ensemble mean).
- `differential`: `{alpha: 0.10, method: "class-conditional split conformal", list, size, topDiseaseAddedBecauseListWasEmpty, alwaysListed}`. A disease is listed when `1 − p ≤ q_disease` using the saved per-disease thresholds. Bronchiolitis has too few calibration patients (<10) and is therefore always listed (`alwaysListed`). If the list would be empty the top disease is added (same rule as the evaluation) and the flag is set. The top-1 disease is NOT guaranteed to be on the list otherwise.
- `ensembleDisagreement`: mean over diseases of the standard deviation across the 3 networks.
- `nextQuestion`: `{code, question, value, method: "greedy_expected_information_gain"}` chosen by the greedy expected-information-gain rule of `neural_diagnosis/interview.py` (`greedy_pick`, network 0, 48 candidate questions), or `null`.
- `stopReason`: `confident` (top probability ≥ τ = 0.90), `question_limit` (30 answered questions beyond the initial complaint, or nothing left to ask), or `continue`. The stopping rule uses only the ensemble posterior and the question count; the conformal thresholds play no part (tested: replacing all thresholds changes the list but not the next question or stop reason).
- `questionsAnswered`, `model` (`networks`, `temperature`, `tau`, `qMax`).

Errors: 401 bad key; 422 validation / unknown evidence code; 503 with a plain message when artifacts are missing or unreadable (never a made-up result).

## 3. `POST /predict/neural-risk`

Request: all optional; `extra="forbid"`. `age` 18–110, `sex`, `bmi` 10–80 (kg/m²), `systolicBp` 60–260, `diastolicBp` 30–160 (mmHg), `totalCholesterol` 60–700, `hdl` 10–200, `fastingGlucose` 30–800, `serumGlucose` 30–800, `creatinine` 0.2–20, `urea` 1–400 (mg/dL), `hba1c` 3–20 (%), `sodium` 100–180, `potassium` 1.5–9 (mmol/L), `hemoglobin` 3–22 (g/dL), `acr` 0–10000 (mg/g). Missing values are replaced by the training-set median, exactly as in training (no missingness indicators).

Response: `heads.{diabetes, heart, kidney}` each with `probability`, `conformalSet` (subset of `["present","absent"]`: binary split conformal at α = 0.10), `conformalAlpha`, `inputsUsed`, `inputsImputed` (per head: the measurements that head may read minus those imputed); `statement` (plain statement that these are screening scores for PREVALENT disease, not forecasts or a diagnosis, trained on US adults 2011–2014); `model` (type, training data, calibration source, `nCalibration`, imputation rule). The leakage exclusions of training hold at serving time (diabetes ignores HbA1c/glucose; kidney ignores creatinine/ACR/urea), and the monotone constraints hold by construction (tested for age and HDL).

## 4. Artifacts (where they are, how to produce them)

The training scripts did not save everything the endpoints need (evaluate.py computed the temperature and conformal thresholds in memory; run.py did not save the risk network). Two small scripts were added to produce the serving artifacts; the endpoints return 503 until these exist.

Neural diagnosis (`ai-engine/neural_diagnosis/checkpoints/`):
- `net0.pt`, `net1.pt`, `net2.pt` (3 networks, ~1.1 MB each) were produced earlier by `python -m neural_diagnosis.train --k 3 --epochs 10` (seeds 1000–1002; `meta.json`).
- `serving.json` (68 KB) is produced by `python -m neural_diagnosis.calibrate` (new). It follows the greedy-EIG protocol of `evaluate.py` with split seed 0: temperature refit on the interview-visited states of a natural-mix validation sample (T = 1.50), then class-conditional conformal thresholds (α = 0.10) from greedy interviews of a class-stratified calibration sample (≤150 per disease, 6,904 patients). It also stores the vocabulary and question texts, so serving needs neither the raw DDXPlus files nor GPU. Ran on CPU; took on the order of tens of minutes (not timed precisely).
- Calibration scope: thresholds were calibrated on interview states reached by the greedy policy, so they match the endpoint's use inside the suggested-question loop. They are not a guarantee for arbitrary hand-picked answer sets, and the evaluation (RUNLOG.md) reports worst-disease coverage of about 0.76 under the interview, below the 0.90 target; overall coverage was about 0.90.

Neural risk (`ai-engine/neural_risk/artifacts/`):
- `risk_model.pt` (16 KB) and `serving.json` (3 KB) are produced by `python -m neural_risk.export` (new; about one minute on CPU). It trains the validation-selected configuration (init scale 0.3, lr 1e-2, seed 0, split seed 0), which reproduced the published run exactly (295 epochs, best validation loss 0.68987), then calibrates one conformal threshold per head on the validation fold (diabetes 0.606, heart 0.309, kidney 0.689; 2,220 / 2,081 / 2,073 calibration rows). Training-set medians and standardisation constants are stored in `serving.json` (`neural_risk/data.py` `load_splits` now also returns them in `info["scaler"]`).

Loading is lazy and on CPU (2 threads). Measured on this machine: warm diagnosis request about 7 ms (including the greedy question selection); first request loads the artifacts. No load test was run.

## 5. Backend behaviour

`services/neuralModelService.js` checks and copies known fields of the engine answer only (everything else, e.g. unexpected extra keys, is dropped; wrong shape → "unexpected response"). When the ai-engine is not configured, unreachable, times out (20 s), answers 503 (artifacts missing) or another error, the route returns HTTP 503 `{available: false, message}` with a plain reason (degraded mode). Success returns `{result: ...}`.

## 6. Tests and measured results (run 2026-12-06)

| Suite | File | Result |
|---|---|---|
| ai-engine neural diagnosis endpoint | `ai-engine/tests/test_neural_diagnosis_api.py` | 23 tests (503 missing/corrupt artifacts, key header, 13 validation/identifier cases, unknown code, response shape, next question, interview converges, stopping rule independent of thresholds, status) — all passed with the real artifacts |
| ai-engine neural risk endpoint | `ai-engine/tests/test_neural_risk_api.py` | 19 tests (503, key header, identifier/range validation, full and empty request, leakage exclusions, monotone in age, HDL protective) — all passed with the real artifacts |
| backend route tests, ai-engine stubbed | `backend/tests/neuralModels.route.test.js` | 25 tests (auth/roles, identifier and range rejection, de-identified hand-off, field sanitising, audit row, degraded mode) — all passed |
| backend related suites | diagnosisV2, literatureAsk.route, rateLimiters, health, aiEngineHealth, engineResponse, auditEntry + the new file | 8 suites, 116 tests passed |
| backend all non-integration suites | `npx jest --testPathIgnorePatterns integration` | 72 suites, 1,875 tests passed |
| ai-engine regression | see the line below | |

ai-engine regression run (`tests/test_diagnosis_v2_api.py`, `test_neural_diagnosis_core.py`, `test_neural_risk_conformal.py`, `test_neural_risk_model.py`, `test_api.py`, `test_auth.py`, `test_risk_engine.py` plus the two new files): **129 passed, 35 errors**. The 35 errors are fixture-setup errors in tests that depend on `tests/conftest.py`'s `model_dir` fixture (seen in `test_auth.py`; the output kept only the tail, so the per-file split of the other errors was not captured). That fixture trains the legacy risk models, and training fails with `TypeError: ufunc 'isnan' not supported` inside scikit-learn's `MLPClassifier` early-stopping score (scikit-learn 1.8.0, Python 3.14.4 on this machine). That code (`risk_engine/`, `training/`) was not modified (`git status` shows no change there), so this looks like an environment incompatibility that exists independently of this work, but the same tests were NOT run before the change to prove it. The tests that do not need that fixture passed, including `test_diagnosis_v2_api.py`, `test_neural_diagnosis_core.py` and the two neural risk suites.

Not run: the backend `*.integration.test.js` suites (they need the project's PostgreSQL; a database container belonging to another session was running and was deliberately not touched). The edited backend files (`app.js` rate-limit list, `riskAssessmentRoutes.js`, `clinicalDecisionSupportRoutes.js`) are exercised by the non-integration suites above, but `riskAssessment.integration.test.js` and the other integration suites were not run after the edit.

## 7. NOT done

- Frontend: only the neural RISK route has a screen (`/neural-risk`, doctors and nurses; `frontend/src/features/neuralRisk`, `pages/neuralRisk`; 15 vitest tests with the service mocked). Not checked in a real browser against the running stack. The neural DIAGNOSIS route still has no screen.
- Docker packaging (changed, partly verified): `ai-engine/Dockerfile` now installs CPU torch (it was missing from requirements.txt, which `app.py` needs at import), copies `diagnosis_v2`, `rag`, `neural_diagnosis` (with `checkpoints/`) and `neural_risk` (with `artifacts/`), and fails the build if the four artifact files are absent; `.dockerignore` drops the other checkpoint sets, `artifacts_quick` and result folders. Verified only that a build of the COPY steps puts the artifacts in the image. The full image (torch download, training steps, container start, endpoints through compose) was NOT built or run.
- No end-to-end test through the real backend → real ai-engine (the backend tests stub the engine; the ai-engine tests call the engine app directly). No load/latency test beyond the single warm-request timing above.
- `/health` now reports `neuralModels.{diagnosis,risk}.ready` (tested with the real artifacts, `tests/test_neural_health.py`); it never makes the engine "degraded". The backend health route was not changed to pass this field through.
- No `/api` route exposes the diagnosis status or a model card for the neural models.
- Calibration is for prevalent-disease screening (risk) and for greedy-interview states (diagnosis); no prospective or external validation exists.
- Nothing was committed or pushed.

## 8. Files changed or added

ai-engine: `app.py` (+4 lines), `neural_diagnosis/{api,service,serving_io,calibrate}.py` (new), `neural_diagnosis/checkpoints/serving.json` (new artifact), `neural_risk/{api,service,export}.py` (new), `neural_risk/data.py` (+2 lines: scaler in `info`), `neural_risk/artifacts/*` (new artifacts), `tests/test_neural_diagnosis_api.py`, `tests/test_neural_risk_api.py`.
backend: `services/neuralModelService.js`, `controllers/neuralModelController.js`, `validators/neuralModelValidators.js`, `tests/neuralModels.route.test.js` (new); `routes/clinicalDecisionSupportRoutes.js`, `routes/riskAssessmentRoutes.js`, `app.js` (edited).
