# MedPilot AI

**Run it on your own machine: [docs/RUN_LOCALLY.md](docs/RUN_LOCALLY.md)** (what is required, the environment variables, and how to plug in the two AI notebooks).

Clinical decision support and diagnostic assistant for doctors: patient records, vitals and lab results with automatic
abnormal-value flagging, lab-report OCR, differential diagnosis from a locally trained statistical model, guideline-based
treatment recommendations, medication safety checks, chest X-ray analysis and predictive risk analytics.
It supports clinicians; it does not replace their judgement, and it is built for academic demonstration with synthetic data.

| Part | Stack | Folder |
|---|---|---|
| Web app | React 19, Vite, Tailwind 4, Recharts | `frontend/` |
| API | Node 22, Express 5, Prisma 5, PostgreSQL, JWT | `backend/` |
| Risk and diagnosis models | Python, FastAPI, scikit-learn, XGBoost, SHAP (trained locally) | `ai-engine/` |
| X-ray heat map | PyTorch (DenseNet-121 and Grad-CAM, CPU), Compose profile `xray` | `xray-service/` |
| Written X-ray findings, optional AI explanations | External MedGemma host and the Claude API, both optional | configured by env vars |
| Lab report OCR | Local Ollama Qwen vision reader with optional PaddleOCR fallback | `ocr-service/` |

Roles: `DOCTOR`, `RECEPTIONIST`, `NURSE` (records vitals and labs, edits the risk profile and runs risk assessments for the patients of the doctors it is linked to), `SYSTEM_ADMIN`, `LAB_ADMIN` (audit log), `RESEARCHER` (de-identified export), `STUDENT` (demo patients). The nurse role is described in [docs/NURSE_ROLE.md](docs/NURSE_ROLE.md).
Security design (encryption, audit log, sessions, lockout): [backend/docs/security.md](backend/docs/security.md).

## Quick start (Docker)

```bash
cp .env.example .env     # then fill in every value; the file explains how to generate each secret
docker compose up --build
```

Keep the `DATA_ENCRYPTION_KEYS` value safe: patient data is stored encrypted and cannot be read without it.
For HTTPS run `sh deploy/make-dev-cert.sh` and then `docker compose -f docker-compose.yml -f docker-compose.tls.yml --profile tls up -d --build` (the second file sets `TRUST_PROXY=2` and unpublishes the frontend and backend ports; read `docs/TLS.md`).

Optional services are Compose profiles: `ocr`, `xray`, `backup`, `tls` and `uptime`, for example
`docker compose --profile ocr --profile xray up --build`. How uptime is measured: [docs/UPTIME.md](docs/UPTIME.md).

Frontend: http://localhost:5173 · API liveness: http://localhost:5000/api/health · readiness (database reachable): http://localhost:5000/api/health/ready ·
risk models: http://localhost:8000/health · log in as `admin@medpilot.local` with the password above, then create doctor, receptionist and
nurse accounts (a nurse is linked to one or more doctors when it is created).
The first build is slow because the `ai-engine` image trains the risk models.

## Run without Docker

Prerequisites: Node 22+, PostgreSQL 14+.

```bash
# API
cd backend
cp .env.example .env          # set DATABASE_URL, JWT_SECRET, SYSTEM_ADMIN_PASSWORD, DATA_ENCRYPTION_KEYS, BLIND_INDEX_KEY
npm install
npx prisma migrate deploy
npm run dev                   # http://localhost:5000

# Risk models (another terminal; needs Python 3.11+)
cd ai-engine
pip install -r requirements.txt
python training/train.py      # about 10 seconds
uvicorn app:app --port 8000   # and set RISK_ENGINE_URL=http://localhost:8000 in backend/.env

# Web app (another terminal)
cd frontend
cp .env.example .env
npm install
npm run dev                   # http://localhost:5173
```

On startup the API creates the system admin from `.env` (if missing) and refreshes the lab reference ranges
from `backend/data/referenceRanges.js`.

## AI services

- **Differential diagnosis** uses MedPilot's own **statistical model** in the local `ai-engine` service (`RISK_ENGINE_URL`): calibrated
  probabilities for 19 common infectious and febrile illnesses from the doctor's symptoms (free text, English or Roman Urdu, matched to 62
  symptoms), vital signs and selected lab reports, with every factor shown, and an "uncertain" answer when no disease is likely enough. An
  explanation from Claude is optional, on the doctor's request, and never changes the probabilities. Implementation and evaluation:
  [docs/diagnosis-model-evaluation.md](docs/diagnosis-model-evaluation.md).
- **Treatment recommendations** come from guidelines: 26 curated in `backend/data/treatmentGuidelines.js`, plus a library of guidelines that
  are drafted (optionally with AI) and become usable only after a doctor approves them. Every regimen goes through the medication safety
  check. The optional AI regimen advice can only choose among a guideline's approved regimens, and the average effect of each regimen
  (HbA1c, blood pressure, LDL) is shown only where a published trial or meta-analysis is cited.
- **Predictive analytics** uses the same `ai-engine` service. Without it the page still works and shows guideline results and published
  scores only. For diabetes, heart disease and kidney disease it shows a model score with an uncertainty range and the factors behind it, a
  guideline status, and four published scores worked out from recorded values (IDRS, FINDRISC, KFRE and the ACC/AHA Pooled Cohort Equations),
  plus trends, overdue care gaps, a risk-ranked patient list, what-if scenarios, next-best-test suggestions and a clinic overview. Read
  [ai-engine/README.md](ai-engine/README.md) for what the models were trained on and [docs/ML_VALIDATION_REPORT.md](docs/ML_VALIDATION_REPORT.md)
  for how they were checked. Clinic-adjustable bands, shadow-mode performance checks and local recalibration:
  [docs/PREDICTIVE_SETTINGS_GUIDE.md](docs/PREDICTIVE_SETTINGS_GUIDE.md).
- **X-ray analysis** has two optional parts: the local `xray-service` (Compose profile `xray`) scores common findings and draws a heat map, and an
  external model server configured by `XRAY_AI_URL` writes the findings. If either is down, the page says what is missing and everything else works.
- **Lab-report OCR** uses a local Ollama model (`qwen2.5vl:3b` by default) for scanned pages/images, with PaddleOCR as an
  optional fallback. Digital PDFs use their embedded text. Setup, privacy boundaries, and low-memory settings are in
  [ocr-service/README.md](ocr-service/README.md).

## Tests

```bash
# Backend: unit tests always run; integration tests run when TEST_DATABASE_URL points at a migrated database
cd backend
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/medpilot_test npm test
npm run test:coverage

# Risk models (trains fresh models into a temporary folder first)
cd ai-engine && python -m pytest -q

# OCR and X-ray services
cd ocr-service && python -m pytest -q
cd xray-service && python -m pytest -q

# Frontend
cd frontend && npm test && npm run lint

# Uptime tool and TLS configuration
node --test "deploy/uptime/*.test.js" "deploy/tls-proxy/*.test.js"
```

Browser tests (Playwright) and the load script need the stack running: see [e2e/README.md](e2e/README.md).

CI (`.github/workflows/ci.yml`) runs the backend (with a Postgres service), risk-engine, OCR, X-ray, frontend, uptime-tool and TLS-config
jobs and checks that every Compose profile parses. The integration tests truncate tables, so never point `TEST_DATABASE_URL` at a database
you care about.

## Documentation

- How everything was built, tested and what is still unproven: [docs/IMPLEMENTATION_REPORT.md](docs/IMPLEMENTATION_REPORT.md)
- Presenting it: [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md) and [docs/PREDICTIVE_DEMO.md](docs/PREDICTIVE_DEMO.md)
- API routes: [backend/docs/api-routes.md](backend/docs/api-routes.md)
- Frontend structure: [docs/README-ARCHITECTURE.md](docs/README-ARCHITECTURE.md)
- HTTPS: [docs/TLS.md](docs/TLS.md) · availability: [docs/UPTIME.md](docs/UPTIME.md) · nurse role: [docs/NURSE_ROLE.md](docs/NURSE_ROLE.md)
- Code map, conventions and handover notes: [docs/HANDOVER.md](docs/HANDOVER.md)
- Patients and auth notes: `backend/docs/`

## Project status

Implemented: authentication and the seven roles; patient management with duplicate detection; vitals; lab entry with automatic flagging and
trends; lab-report OCR with a review screen; visit summaries; differential diagnosis from a locally trained statistical model (with an optional AI
explanation); guideline-based treatment recommendations with an approval workflow for new guidelines; server-side medication safety
(interactions, allergies, contraindications, duplicate therapy, renal and hepatic dosing, a save gate that requires a reason for critical flags,
printable prescription PDFs including Urdu text); X-ray analysis with a heat map; predictive risk analytics (trained models for diabetes, heart
disease and kidney disease, four published scores, uncertainty ranges, care gaps, triage, clinic-adjustable bands, shadow-mode tracking and local
recalibration); alerts and follow-ups; an audit log; PubMed literature search; field-level encryption with an optional AWS KMS key provider;
backup and restore; a TLS proxy profile; and uptime measurement tooling.

Not done:

- **No uptime figure.** The 99.5% target needs a multi-day run of the probe; the tools exist and were tested ([docs/UPTIME.md](docs/UPTIME.md)).
- **TLS** was run and checked with a development certificate only; there is no certificate from a certificate authority and nothing renews
  certificates ([docs/TLS.md](docs/TLS.md)).
- **No clinician sign-off** on the guidelines, drug data, lab rules or label text, and no run on real clinic hardware or real patients.
- Hospital integration (HL7/FHIR) is not built, and alerts are delivered in the application only.

The drug knowledge base (`backend/data/drugDatabase.js`, `interactions.js`, `renalRules.js`: 159 interaction rules, 50 drugs with dose guidance) is a
curated teaching set, not a licensed formulary. A drug it does not list is reported as "not fully checked", never as safe. The risk models were
trained on small public datasets and label "has the condition now" rather than a future outcome; the 10-year figures (FINDRISC, PCE) and the KFRE
2- and 5-year figures come from published equations, not from these models. None of it has been validated on local patients.
