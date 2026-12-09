# Running MedPilot AI on your own machine

Everything below runs locally. **Nothing needs AWS**: the encryption keys live in your `.env`. (The code has an optional AWS KMS key provider; this project does not use it, so none of its variables appear in the env files.) The only things that
live outside this repository are the two AI notebooks (diagnosis model and MedGemma X-ray reader), which are optional: section 4.

## 1. What runs

| Part | Port | Needed? | What it does |
|---|---|---|---|
| PostgreSQL | 5432 | yes | all data (patient text is encrypted before it is stored) |
| Backend API (`backend/`, Express + Prisma) | 5000 | yes | everything the pages call; all safety logic |
| Frontend (`frontend/`, React + Vite) | 5173 | yes | the web app (in Docker it is served by nginx and proxies `/api`) |
| Model service (`ai-engine/`, FastAPI) | 8000 | for risk scores and the diagnosis | diabetes, heart and kidney scores with explanations, and the **statistical diagnosis model** (nine febrile and infectious illnesses). Without it the risk page shows guideline results only and the diagnosis page says the model is unavailable |
| OCR service (`ocr-service/`, local Ollama vision with optional PaddleOCR fallback) | 8002 | for scanned lab reports | allow several GB of free memory; CPU inference may be slow |
| X-ray heat-map service (`xray-service/`, PyTorch) | 8003 | optional | scores and heat map for a chest X-ray (CPU) |
| **Claude API** (`ANTHROPIC_API_KEY`) | internet | optional, paid per request | the optional "AI explanation" on the diagnosis page (section 4), and the other AI helpers |
| **Diagnosis model (Colab notebook)** | ngrok URL | optional, **not in this repo** | the older AI differential diagnosis, used only when `DIAGNOSIS_PROVIDER=external` (never as an automatic fallback) |
| **MedGemma X-ray reader (Colab notebook)** | ngrok URL | optional, **not in this repo** | the written X-ray findings |

The app works without the last four rows; the pages for those features say what is unavailable.

## 2. Option A: Docker Compose (recommended)

Needs Docker Desktop. Scanned-report OCR also needs a locally running Ollama model; see [ocr-service/README.md](../ocr-service/README.md).

```bash
# 1. secrets for a local stack (writes .env next to docker-compose.yml; never commit it)
cp .env.example .env
node -e "const c=require('crypto'),b=n=>c.randomBytes(n);console.log(['POSTGRES_PASSWORD='+b(18).toString('base64url'),'JWT_SECRET='+b(48).toString('hex'),'DATA_ENCRYPTION_KEYS=v1:'+b(32).toString('base64'),'BLIND_INDEX_KEY='+b(32).toString('base64'),'SYSTEM_ADMIN_PASSWORD=Adm1n-'+b(12).toString('base64url'),'ENGINE_API_KEY='+b(32).toString('base64url'),'OCR_API_KEY='+b(32).toString('base64url'),'XRAY_API_KEY='+b(32).toString('base64url')].join('\n'))"
#    paste those lines over the empty ones in .env, and set  XRAY_HEATMAP_URL=http://xray-service:8003

# 2. start everything you want (each profile is optional)
docker compose --profile ocr --profile xray up -d --build      # first build is slow: it installs PaddleOCR and PyTorch
# 3. demo data: 5 role accounts and 14 fictional patients (the container runs in production mode, hence --allow-production)
docker compose exec -T -e DEMO_PASSWORD='choose-a-password' backend node scripts/seedDemo.js --allow-production
# 4. open http://localhost:5173
```

**Accounts:** `doctor@demo.medpilot.local`, `receptionist@…`, `labadmin@…`, `researcher@…`, `student@…` (all `@demo.medpilot.local`, password = the `DEMO_PASSWORD` you
chose) and the administrator `admin@medpilot.local` with `SYSTEM_ADMIN_PASSWORD` from `.env`.

**Keep your `.env` safe.** Losing `DATA_ENCRYPTION_KEYS` or `BLIND_INDEX_KEY` makes the stored patient data unreadable.

Stop: `docker compose down` (data stays in volumes). Reset everything: `docker compose down -v` (deletes the database).
After `seedDemo.js --reset` run `docker compose restart backend` (it regenerates the overdue follow-up alerts).

## 3. Option B: without Docker

Needs Node 22+, PostgreSQL 14+. Optional Python services have separate requirements; use Python 3.10 for the OCR service.

```bash
cd backend   && cp .env.example .env     # fill in DATABASE_URL, JWT_SECRET, DATA_ENCRYPTION_KEYS, BLIND_INDEX_KEY, SYSTEM_ADMIN_PASSWORD
             npm install && npx prisma migrate deploy && npm run dev          # http://localhost:5000
cd frontend  && cp .env.example .env && npm install && npm run dev            # http://localhost:5173
# optional services, each in its own terminal:
cd ai-engine && pip install -r requirements.txt && python training/train.py && python training/train_diagnosis.py && uvicorn app:app --port 8000
cd ocr-service && pip install -r requirements-paddle.txt && uvicorn app:app --port 8002  # Windows CPU fallback; Python 3.10
cd xray-service && pip install -r requirements.txt && uvicorn app:app --port 8003
cd backend && npm run db:seed-demo                                             # prints the demo password once
```

Each service has a shared secret with the backend: set the same value on both sides (`ENGINE_API_KEY` ↔ `RISK_ENGINE_API_KEY`, `OCR_API_KEY` ↔ `OCR_SERVICE_API_KEY`,
`XRAY_API_KEY` ↔ `XRAY_HEATMAP_API_KEY`). A service with no key is open and logs a warning: fine on your own machine only.

### Local scanned-report OCR

The OCR service calls Ollama on the same machine; report images are not sent to a hosted model. Install Ollama, then run
`ollama pull qwen2.5vl:3b`. For a native Windows service, set the vision variables in the OCR terminal before starting it:

```powershell
$env:VISION_ENABLED = "true"
$env:VISION_URL = "http://127.0.0.1:11434"
$env:VISION_MODEL = "qwen2.5vl:3b"
$env:VISION_NUM_CTX = "8192"
$env:VISION_KEEP_ALIVE = "0"
$env:OCR_CROSSCHECK_ENABLED = "false"
$env:PADDLEOCR_ENABLED = "true"
```

Install `ocr-service/requirements-paddle.txt` on Windows to enable the fallback. On macOS, install only
`ocr-service/requirements.txt` and set `PADDLEOCR_ENABLED=false` if Paddle is unavailable; vision inference still works,
but a failed vision read will return a service error rather than an empty success. For Compose, configure
`VISION_URL=http://host.docker.internal:11434` and ensure Ollama is reachable from Docker without exposing it to an
untrusted network. If that cannot be done safely, run the OCR service natively. See [ocr-service/README.md](../ocr-service/README.md)
for the complete setup and hardware notes.

## 4. AI diagnosis and the AI notebooks

### The statistical diagnosis model (default, local)

"Run diagnosis" uses MedPilot's own statistical model in `ai-engine` (trained by `python training/train_diagnosis.py`, about 3 minutes; the
Docker image trains it while it is built). It needs only `RISK_ENGINE_URL` and the shared key, like the risk models; nothing leaves the system.
Check: as a doctor, `GET /api/ai-engine/health` answers `{"status":"ok","provider":"statistical-model","model":"<version>"}`.
How it was built and evaluated: `docs/diagnosis-model-evaluation.md`.

### Optional AI explanation with Claude

1. Create an API key at console.anthropic.com (Billing: add prepaid credit first) and put it in `backend/.env`
   (`ANTHROPIC_API_KEY=sk-ant-...`), or in the root `.env` for Docker. Never commit it.
2. Restart the backend. The report's "Add AI explanation" button then sends the de-identified case and the model's result to Claude
   (`claude-sonnet-5-5` unless `DIAGNOSIS_MODEL` says otherwise) on the doctor's request only. Without a key the button is disabled with the reason.
   `DIAGNOSIS_PROVIDER=anthropic` restores the older Claude-only diagnosis; `DIAGNOSIS_PROVIDER=external` uses the notebook below.
3. `GET /api/clinical-support/diagnosis/ai-explanation/status` checks the key without spending tokens; each explanation costs about $0.02-0.03.

What Claude receives is built in `backend/services/claudeDiagnosisService.js` (`buildCaseText`): age, sex, weight, height, chronic conditions,
allergies, current medicines, what the doctor typed, the latest recorded vitals (last 30 days) and the results of **the lab reports the doctor
attaches** on the diagnosis form (none by default; one, several or all: the latest value of each test, abnormal ones first, at most 50), with dates
given as "N days ago". A report id that is not the patient's rejects the request before anything is sent. **Never** a name, CNIC, phone, date of birth, blood group, record id, saved notes or
the laboratory's name. The answer is constrained to a JSON schema and bounded field by field before it is shown; a declined or cut-off answer is
reported as an error, never shown as a diagnosis. The page's "How this result was produced" panel lists exactly what was sent.
Tests never call the API: `tests/setupEnv.js` removes the key and the tests inject a fake client.

### Disease radar (local outbreak activity)

Diagnosis 2.0 can take into account what is spreading in the patient's city. The backend's radar (`backend/services/outbreak/`) collects,
per city:

| Source | What it gives | Cost | Refresh |
|---|---|---|---|
| WHO Disease Outbreak News API | official outbreak alerts naming Pakistan | free | automatic, once a day |
| Open-Meteo weather | 14 days of rain and temperature: dengue / malaria risk | free | automatic, once a day |
| MedPilot's own saved diagnoses | outbreak diseases seen more often than usual this week (clinic city only) | free | automatic, once a day |
| Claude with web search | NIH Pakistan's weekly report and trusted local news; every claim must quote a page Claude really read | paid, about $0.10 per run (Sonnet 5.5) | only when a doctor presses **Refresh now**, at most once per city every 12 hours (reused for 7 days) |

The levels become a factor for the diagnosis (HIGH x2.0, MEDIUM x1.5, capped at x2.5 in the engine, communicable diseases only).
The doctor picks the city on the Clinical Support form (default `OUTBREAK_DEFAULT_CITY`); the report shows a **Local outbreak context** box with
the sources and the result with and without the outbreak signal. Doctors see every city on **Disease radar** in the doctor menu (the Clinical Support form also has Refresh and Details).
Settings: `OUTBREAK_RADAR` (0 = off), `OUTBREAK_CLAUDE` (0 = never use Claude; Claude never runs automatically, only on
**Refresh now**), `OUTBREAK_MODEL` (default `claude-sonnet-5-5`), `OUTBREAK_DEFAULT_CITY` (default `islamabad`).
No patient data is used or sent: only the city name and public sources. Tests use fake sources and never call the APIs.

### The two AI notebooks (diagnosis model and MedGemma)

These two models were run from Google Colab notebooks through free ngrok tunnels. **The notebooks are not in this repository**: keep your copies with the project.
The backend only needs their public address.

**Every time you want them:**
1. Open each notebook in Colab and run it until it prints a public `https://….ngrok-free.app` (or `.dev`) address. Free ngrok addresses **change every time**, and the
   address stops working when the notebook stops.
2. Put the addresses in the backend's environment and restart the backend:

   | Variable | Notebook | The backend calls |
   |---|---|---|
   | `AI_ENGINE_URL` | the differential-diagnosis model | `GET /health`, then `POST /predict` (or `POST /api/diagnose`, the Colab format; set `AI_ENGINE_DIAGNOSIS_PATH` to force one) |
   | `XRAY_AI_URL` | MedGemma X-ray reader | `GET /health`, `POST /analyze` (multipart field `file`) |

   - Native run: edit `backend/.env`, then restart `npm run dev`.
   - Docker run: set the same two names in the root `.env` (compose passes them through), then `docker compose up -d backend`.
3. Check: sign in as the doctor. The X-ray page shows **AI · Online**, and `GET /api/ai-engine/health` (as a doctor) answers `online`.
   (`/api/xray/health` reports each X-ray service separately.)

**What the diagnosis notebook receives and must return.** It gets age, sex, weight, allergies, chronic conditions and what the doctor typed (symptoms, vitals,
notes). **Never** a name, CNIC, phone, date of birth or record id. It must answer JSON with a `differentials` list (each with `diagnosis`, `confidence`, optional
`urgency`, supporting and opposing features, recommended tests) plus optional `urgent_flags`, `treatment_guidance`, `follow_up` and `explanation`. The exact accepted
shapes are in `normalizeExternalDiagnosisResponse` in `backend/services/clinicalDecisionSupportService.js` and in `ai-engine/README.md`.
Generation can be slow: the backend waits up to `AI_ENGINE_TIMEOUT_MS` (default 15 minutes).

**Without the notebooks:** the diagnosis page reports that the engine is not configured; the X-ray page runs in "classifier only" mode (scores and heat map from
`xray-service`, no written findings). Everything else is unaffected.

**To time them:** with both running, `cd e2e && E2E_DEMO_PASSWORD=… node load/diagnosis-latency.js` measures the diagnosis against the 5 s budget.

## 5. Environment variables

Two files: **`.env`** next to `docker-compose.yml` (read by Compose) and **`backend/.env`** (read by the backend when you run it natively). `.env.example` and
`backend/.env.example` list every variable; the empty ones are optional or filled in later. An empty value means "not set".

| Variable | Used for | Required? |
|---|---|---|
| `POSTGRES_PASSWORD` (compose), `DATABASE_URL` (native) | the database | yes |
| `JWT_SECRET` | signs sign-in tokens | yes |
| `DATA_ENCRYPTION_KEYS`, `BLIND_INDEX_KEY` | encrypt patient data and look up by CNIC/phone | yes (the server will not start without them) |
| `SYSTEM_ADMIN_EMAIL`, `SYSTEM_ADMIN_PASSWORD` | the administrator account created at start | yes |
| `ENGINE_API_KEY` / `RISK_ENGINE_API_KEY`, `RISK_ENGINE_URL` | risk-model service | for risk scores |
| `OCR_API_KEY` / `OCR_SERVICE_API_KEY`, `OCR_SERVICE_URL`, `OCR_TIMEOUT_MS` | OCR service connection and request timeout | for scanned reports |
| `VISION_ENABLED`, `VISION_URL`, `VISION_MODEL`, `VISION_NUM_CTX`, `VISION_KEEP_ALIVE`, `VISION_MAX_IMAGE_SIDE` | local Ollama OCR reader | for scanned reports |
| `PADDLEOCR_ENABLED`, `OCR_CROSSCHECK_ENABLED`, `OCR_DET_LIMIT_SIDE`, `OCR_MEM_LIMIT` | Paddle fallback, optional second-reader check, and resource tuning | optional |
| `XRAY_API_KEY` / `XRAY_HEATMAP_API_KEY`, `XRAY_HEATMAP_URL` | X-ray heat-map service | optional |
| `ANTHROPIC_API_KEY`, `DIAGNOSIS_PROVIDER`, `DIAGNOSIS_MODEL`, `DIAGNOSIS_TIMEOUT_MS` | **AI diagnosis with Claude** (paid API) | optional |
| `OUTBREAK_RADAR`, `OUTBREAK_CLAUDE`, `OUTBREAK_MODEL`, `OUTBREAK_DEFAULT_CITY` | **disease radar** (local outbreaks; Claude part paid, only on a doctor's Refresh now) | optional |
| `AI_ENGINE_URL`, `AI_ENGINE_DIAGNOSIS_PATH`, `AI_ENGINE_TIMEOUT_MS` | **diagnosis notebook** (when Claude is not used) | optional |
| `XRAY_AI_URL` | **MedGemma notebook** | optional |
| `OPENFDA_API_KEY` | raises the FDA drug-label lookup limit (1,000 a day without a key). **Leave empty locally**; set it in a real deployment | optional |
| `NCBI_EMAIL`, `NCBI_API_KEY` | raises the PubMed search limit | optional |
| `CLIENT_URL`, `TRUST_PROXY` | only with HTTPS / a proxy in front | optional |
| `LOGIN_RATE_LIMIT`, `API_RATE_LIMIT`, `AI_RATE_LIMIT`, `RISK_ASSESS_MIN_INTERVAL_MS` | request limits (defaults: sign-in 20 per 15 min, API 600 per 15 min, AI 30 per min, one risk assessment per patient per 5 s). Raise them for browser or load tests only | test only |
| `BACKUP_INTERVAL_HOURS`, `BACKUP_KEEP` | the `backup` profile | optional |

## 6. Run the tests

```bash
cd backend      && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/medpilot_test npx jest --runInBand   # the database name must contain "test" and be migrated
cd frontend     && npm test && npm run lint && npm run build
cd ai-engine    && python -m pytest -q
cd ocr-service  && python -m pytest -q
cd xray-service && python -m pytest -q
cd e2e          && npm install && npx playwright install chromium            # browser tests need the whole stack running, see e2e/README.md
```

## 7. When something does not work

| Symptom | Fix |
|---|---|
| `docker compose` says it cannot reach the Docker API | open Docker Desktop and wait for "Engine running" (or `docker desktop restart`) |
| a container shows `Exited (137)` or OCR inference fails | out of memory or an unavailable reader: stop other heavy apps, check Ollama and OCR logs, or disable cross-checking |
| sign-in says too many attempts | the limiter is 20 per 15 minutes per address: `docker compose restart backend` |
| the diagnosis or X-ray written findings are unavailable | the notebook stopped or its ngrok address changed: section 4 |
| patient names look like `enc:v1:…` in the database | that is correct: they are encrypted; the API decrypts them |
| the server refuses to start about encryption keys | `DATA_ENCRYPTION_KEYS` and `BLIND_INDEX_KEY` must both be set (and must be the ones the data was written with) |
| PDF opens but Urdu text looks reversed when copied | PDFium (Chrome, Edge) copies correctly; some other viewers reverse the letters (a known limit) |
