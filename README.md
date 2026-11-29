# MedPilot AI

**Run it on your own machine: [docs/RUN_LOCALLY.md](docs/RUN_LOCALLY.md)** (what is required, the environment variables, and how to plug in the two AI notebooks).

Clinical decision support and diagnostic assistant for doctors: patient records, vitals and lab results with
automatic abnormal-value flagging, AI-assisted differential diagnosis, medication safety checks and chest X-ray analysis.
It supports clinicians; it does not replace their judgement, and it is built for academic demonstration with synthetic data.

| Part | Stack | Folder |
|---|---|---|
| Web app | React 19, Vite, Tailwind 4, Recharts | `frontend/` |
| API | Node 22, Express 5, Prisma 5, PostgreSQL, JWT | `backend/` |
| Risk models | Python, FastAPI, scikit-learn, XGBoost, SHAP (trained locally) | `ai-engine/` |
| Diagnosis and X-ray AI | External LLM and MedGemma hosts | configured by env vars |
| Lab report OCR | Local Ollama Qwen vision reader with optional PaddleOCR fallback | `ocr-service/` |

Roles: `DOCTOR`, `RECEPTIONIST`, `NURSE` (records vitals and labs, edits the risk profile and runs risk assessments for the patients of the doctors it is linked to), `SYSTEM_ADMIN`, `LAB_ADMIN` (audit log), `RESEARCHER` (de-identified export), `STUDENT` (demo patients).
Security design (encryption, audit log, sessions, lockout): [backend/docs/security.md](backend/docs/security.md).

## Quick start (Docker)

```bash
cp .env.example .env     # then fill in every value; the file explains how to generate each secret
docker compose up --build
```

Keep the `DATA_ENCRYPTION_KEYS` value safe: patient data is stored encrypted and cannot be read without it.
For HTTPS run `sh deploy/make-dev-cert.sh` and then `docker compose -f docker-compose.yml -f docker-compose.tls.yml --profile tls up -d --build` (the second file sets `TRUST_PROXY=2` and unpublishes the frontend and backend ports; read `docs/TLS.md`).

Frontend: http://localhost:5173 · API health: http://localhost:5000/api/health · risk models: http://localhost:8000/health ·
log in as `admin@medpilot.local` with the password above, then create doctor and receptionist accounts.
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
  probabilities for nine common febrile and infectious illnesses from the doctor's symptoms, vital signs and selected lab reports, with every
  factor shown. An explanation from Claude is optional, on the doctor's request, and never changes the probabilities. Implementation and
  evaluation: [docs/diagnosis-model-evaluation.md](docs/diagnosis-model-evaluation.md).
- **Predictive analytics** uses the same `ai-engine` service. Without it the page still works and shows
  guideline results only. Read [ai-engine/README.md](ai-engine/README.md) for what the models were trained on and their limits. Clinic-adjustable bands, shadow-mode performance checks and local recalibration:
  [docs/PREDICTIVE_SETTINGS_GUIDE.md](docs/PREDICTIVE_SETTINGS_GUIDE.md).
- **X-ray analysis** calls an external model server configured by `XRAY_AI_URL`. It is
  optional: without it that page reports that the service is unavailable, and everything else works.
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

# Frontend
cd frontend && npm test
```

CI (`.github/workflows/ci.yml`) runs all three, with a Postgres service for the backend. The integration tests truncate tables, so never
point `TEST_DATABASE_URL` at a database you care about.

## Documentation

- API routes: [backend/docs/api-routes.md](backend/docs/api-routes.md)
- Frontend structure: [docs/README-ARCHITECTURE.md](docs/README-ARCHITECTURE.md)
- Patients and auth notes: `backend/docs/`

## Project status

Implemented: auth and roles, patient management with duplicate detection, vitals, lab entry with automatic flagging and
trends, visit summaries, differential diagnosis from a locally trained statistical model (with an optional AI explanation), X-ray analysis, saved diagnosis/prescription/X-ray records, and
server-side medication safety (interactions, allergies, contraindications, duplicate therapy, renal and hepatic dosing from
labs, a save gate that requires a reason for critical flags, and printable prescription PDFs), and predictive risk
analytics (trained models for diabetes, heart disease and kidney disease with explanations, guideline statuses for blood
pressure, glycaemia, lipids and eGFR, suggested next steps, and a history and risk-ranked patient list).
Still to build: alerts and follow-ups, audit logging, literature search.

The drug knowledge base (`backend/data/drugDatabase.js`, `renalRules.js`) is a curated teaching set, not a licensed
formulary. A drug it does not list raises no flags. The risk models were trained on small public datasets, label "has the
condition now" rather than a future outcome, and have not been validated on local patients.
