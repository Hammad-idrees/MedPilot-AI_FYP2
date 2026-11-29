# MedPilot AI: handover

Written 2026-10-01 and brought up to date on 2026-10-02 (after merging the OCR work and finishing most of the earlier to-do list) for whoever continues the
project towards FYP Mid-II. It covers what exists, how to run it, and what is still to do, in enough detail to start each item without asking the previous
author. It replaces the first handover (phases 0-4); the phase numbers below continue that numbering.

Reference document: *FYP Mid-I Report* (8 modules, use cases UC-01 to UC-18). All 8 modules now have working code; what is unproven is listed in section 1.

---

## 1. Where things stand

Everything below is committed on branch `feat/phase0-phase2-foundations-labs`, which also contains the OCR work from `origin/latest/fyp2`
(merged on 2026-10-02; the conflicting lab models were reconciled, see 6.2). Nothing from the commits after the merge has been pushed. The
branch has **never been built under Docker** and **never run in CI**. First actions: push, open or update the PR, build the images (section 2),
get CI green.

### Done

| Phase | Area | Report module | What exists |
|---|---|---|---|
| 0-1 | Foundations | - | Dockerfiles and `docker-compose.yml`, GitHub Actions CI, `.env.example` files, README, test setups (Jest+Supertest, Vitest, pytest) |
| 2 | Patient data | 2 | Vitals, lab entry with automatic flagging (age/sex-specific ranges) and trends, visit summaries, abnormal-results banner, duplicate-patient detection, **patient height (BMI without typing)** |
| 3 | Medication safety | 5 | Server-side interaction/allergy/contraindication/duplicate checks, renal and hepatic dosing, daily-maximum checks, save gate needing a written reason for critical flags, prescription PDF |
| 4 | Predictive analytics | 4 | Three trained models (diabetes, heart, kidney) with explanations, guideline statuses, suggested next steps, assessment history, risk-ranked list, **what-if scenarios, per-patient throttle and cap** |
| 6 | Security and data protection | 8 | Audit log and viewer (**with optional retention**); AES-256-GCM field encryption; login lockout; rate limits; sessions with rotating refresh tokens; roles (`LAB_ADMIN`, `RESEARCHER`, `STUDENT`, **now manageable in the admin edit and delete pages**); de-identified export; startup checks; TLS proxy profile; non-root containers; **shared-secret authentication for the risk-model and OCR services**. Design: `backend/docs/security.md` |
| 7 | Alerts and follow-ups | 7 | Critical-lab, drug-conflict, high-risk and overdue-follow-up alerts; in-app bell and page; follow-ups from alerts, **saved diagnoses, risk results** or by hand; hourly overdue job that respects the hospital time zone |
| 8 | Clinical decision support | 3 | Six clinical calculators; 10 curated treatment guidelines whose regimens run through the prescription safety check; 29 lab-pattern rules; diagnosis explainability and data minimisation for the external AI |
| 9 | Advanced tools | 6 | **PubMed literature search** (page and a link on each differential), **guided clinical interview** (8 complaints, server-side red flags, fills the diagnosis form), **consultation-note PDF** |
| 11 | Report digitalisation / OCR | 1 | Receptionist upload, PaddleOCR service, review and verify screen. **Verified results are saved as clinical `LabReport`s (`source: OCR`)**, so flagging, trends, alerts and risk scoring see them. Dockerfile and compose `ocr` profile |
| 12 (part) | Hardening | - | Demo seed script, frontend lint cleared and blocking in CI, jest coverage thresholds, validation on the diagnosis and X-ray saves, defensive parsing of stored JSON, test-suite robustness |
| before this work | Diagnosis and X-ray | 3, 6 | AI differential diagnosis (external LLM) and X-ray analysis (external MedGemma), patient management, role dashboards |

Every phase up to 8 had an independent code review, and phases 6 and 8 also a security or clinical-content review. **Work added after the OCR merge
(9, 10, 11 bridge, the hardening items) was developed test-first and checked by the full automated suites, but has not had an independent review.**
What was accepted or left is in section 6.

### Verification status (what has and has not been proven)

Measured on 2026-10-02 after the last commit, against a throwaway PostgreSQL 18 on Windows:

| Check | Result |
|---|---|
| Backend tests | 1043 pass in 46 suites (Jest; the integration suites use a real Postgres, and all 19 migrations apply cleanly to an empty database) |
| Backend coverage | 90.9% statements, 80.9% branches, 94.2% functions, 91.9% lines; thresholds in `package.json` fail CI below 85/75/88/85 |
| Schema drift | none: `prisma migrate diff` from the migrated database to `schema.prisma` is empty |
| Python tests | 90 pass for the risk engine (they train models into a temporary folder), 12 for the OCR service (engine stubbed) |
| Frontend tests | 225 pass (Vitest), 14 consecutive full runs clean after the timeouts were raised (see 8) |
| Frontend lint | 0 problems, and the CI step is blocking |
| Frontend build | pass |
| Compose file | parses with placeholder values, with and without the `ocr` profile; required secrets are required |
| Unicode text in PDFs | **Not on this branch.** Urdu and other non-Latin text still prints as `?`. A partly finished implementation is on the local branch `wip/unicode-pdf-fonts` with 3 failing tests and no visual check (4.1) |
| **Docker images built** | **No.** There is no Docker daemon on the machine used. The Dockerfiles (including the new OCR one) have never been built |
| **TLS proxy profile** | **No.** Never started |
| **CI run on GitHub** | **No** |
| UI walked through in a browser | **Partly, on 2026-10-02/03.** The real stack (Postgres, API, risk engine with its key, Vite) was driven through the UI as doctor, receptionist, administrator and student with the demo seed: alerts, guided interview into the diagnosis form, live PubMed search, risk assessment, what-if and follow-up creation against the real model service, consultation-note download (a real 4 KB PDF; its pages were not looked at, only its text is tested), patient registration with a height, admin edit page for every role, the audit log (no patient content in it) and the student's restricted view. It found and fixed four problems (see the commit). **Not covered:** token refresh after 15 minutes, logout, the calculators and guideline plans, the medication-safety screens, X-ray, the TLS profile, small screens, and real OCR |
| **OCR end to end** | **No.** The backend flow is tested with the OCR service stubbed; PaddleOCR was not installed on the machine used, so real reports have not been read in this environment |
| PubMed | Tested with a stubbed `fetch`, and called live once in the browser walk-through (relevant, current results) |

---

## 2. Run it

Prerequisites: Node 22+, PostgreSQL 14+, Python 3.11+ (3.12 in Docker).

**New since the first handover: the server will not start without encryption keys.** Generate them once and keep them:

```bash
node -e "console.log('v1:'+require('crypto').randomBytes(32).toString('base64'))"   # DATA_ENCRYPTION_KEYS
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"         # BLIND_INDEX_KEY (never rotate)
```

**Losing these keys makes the encrypted patient data unreadable.** Back them up apart from the database.

```bash
# everything in containers (first build is slow: the ai-engine image trains the models)
cp .env.example .env             # fill in every value; the file says how to generate each one
docker compose up --build        # frontend :5173 (proxies /api), API :5000, models :8000
# with HTTPS: sh deploy/make-dev-cert.sh && docker compose -f docker-compose.yml -f docker-compose.tls.yml --profile tls up -d --build   (see docs/TLS.md)
```

```bash
# without Docker
cd backend    && cp .env.example .env && npm install && npx prisma migrate deploy && npm run dev   # :5000
cd ai-engine  && pip install -r requirements.txt && python training/train.py && uvicorn app:app --port 8000
cd frontend   && cp .env.example .env && npm install && npm run dev                               # :5173
```

Set `RISK_ENGINE_URL=http://localhost:8000` in `backend/.env`. On first start the API creates the system admin from
`SYSTEM_ADMIN_*`, seeds the lab reference ranges, purges expired sessions (and, if `AUDIT_RETENTION_DAYS` is set, old audit rows) and checks overdue follow-ups.

**Shared secrets between services (new).** The risk-model service and the OCR service refuse requests without a key. Generate one for each
(`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`) and set it on both sides: `ENGINE_API_KEY` (service) = `RISK_ENGINE_API_KEY` (API),
`OCR_API_KEY` (service) = `OCR_SERVICE_API_KEY` (API). With Docker Compose put `ENGINE_API_KEY` (required) and `OCR_API_KEY` (only for the `ocr` profile) in `.env`.
Without a key a service is open and logs a warning: acceptable only on a developer's machine.

**Lab report OCR (new).** `cd ocr-service`, Python 3.10, `pip install -r requirements.txt`, `uvicorn app:app --port 8002`, or `docker compose --profile ocr up --build`
(details in `ocr-service/README.md`). The API reaches it at `OCR_SERVICE_URL`.

**Demo data (new).** `cd backend && npm run db:seed-demo` creates one account per working role and 14 fictional patients with vitals, flagged labs, a visit, a
diagnosis, prescriptions and follow-ups (including a critical result that waits for a doctor and an overdue follow-up). It prints a random password once, or uses
`DEMO_PASSWORD`. `-- --reset` rebuilds it, `-- --remove` deletes only what it created, and it refuses `NODE_ENV=production` without `--allow-production`.

**Optional settings (new).** `APP_UTC_OFFSET_MINUTES=300` makes follow-ups turn overdue at Pakistan's local midnight (default UTC); `AUDIT_RETENTION_DAYS` (30 to 36500)
deletes older audit rows daily; `NCBI_EMAIL` and `NCBI_API_KEY` raise PubMed's request limit; `RISK_ASSESS_MIN_INTERVAL_MS` and `RISK_ASSESS_MAX_STORED` tune the
assessment throttle and cap.
Existing data from before encryption existed: `node backend/scripts/encryptExistingData.js --dry-run`, then without the flag
(back up first; details in `backend/docs/security.md`).

### Tests

```bash
cd backend   && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/medpilot_test npm test
cd ai-engine && python -m pytest -q
cd ocr-service && python -m pytest -q       # the OCR engine is stubbed; needs fastapi, httpx, pytest, numpy, opencv-python-headless
cd frontend  && npm test && npm run lint
```

- The backend integration tests **truncate tables** and refuse to run unless the database name contains `test`. Create that
  database and run `npx prisma migrate deploy` against it first. Without `TEST_DATABASE_URL` only the unit tests run, which skips
  the encryption, audit, session, role, alert and decision-support behaviour.
- On Windows, a scoop Postgres has no running service. A throwaway instance on another port works:
  `initdb -D <dir> -U postgres --auth=trust`, then `pg_ctl -D <dir> -o "-p 5544" start`, then `createdb`. Stop it with `pg_ctl stop`.
  **Do not start it from a shell tool that waits for its children** (Git Bash under an agent, for example): `pg_ctl start` keeps the shell attached, and when
  that shell is killed Postgres crashes into a recovery loop it cannot leave. Start `postgres.exe -D <dir> -p 5544` from a detached process instead
  (`Start-Process` in PowerShell); if it is already wedged, stop the `postgres` processes and start it again, it replays its log and keeps the data.
- Backend tests run with `--runInBand` (they share one database). The first Vitest run is slow.
- After any change to `schema.prisma`: create a migration **and** run `npx prisma generate`. `prisma migrate dev` refuses to run
  non-interactively and is wary of the drops in this schema's history, so migrations here were generated with
  `prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script` into a new
  `prisma/migrations/<timestamp>_<name>/migration.sql`. **`Alert_one_open_per_key` (a partial unique index) exists only in
  `20261003140000_alerts_and_follow_ups/migration.sql`** because Prisma cannot express it: keep it when squashing or regenerating.
- Backend integration tests that touch encrypted columns cannot filter or sort on them (`where: { fullName: ... }` throws by design).
  Fetch the rows and filter in the test.

---

## 3. Map of the code

```
backend/   Express 5 + Prisma 5 + Postgres          docs: backend/docs/api-routes.md (API reference), backend/docs/security.md (security design). Keep both current.
  routes/ controllers/ services/ validators/         one set per feature
  middleware/                                        authMiddleware (sessions, roles), auditMiddleware, rateLimiters, validation, errors
  utils/                                             pure logic: labFlagging, guidelines, medicationSafety, dosing, drugMatching, renalFunction,
                                                     riskReport, engineResponse, duplicateDetection, calculators, treatmentPlan, labInterpretation,
                                                     diagnosisExplainability, deidentify, auditEntry, startupChecks, authConfig, pubmed, interview,
                                                     consultationNote, pdfLayout, ocrLabMapping, localDay
  utils/encryption/                                  keyProvider, fieldCrypto, encryptedFields (what is encrypted), prismaEncryption (the client extension)
  data/                                              knowledge bases: referenceRanges, drugDatabase, renalRules, interactions, interventions,
                                                     treatmentGuidelines, labPatterns, interviewTrees, demoData
  scripts/encryptExistingData.js                     migration and key rotation for encrypted columns
  scripts/seedDemo.js, database/seedDemo.js          demo accounts and fictional patients (npm run db:seed-demo)
  prisma/schema.prisma, prisma/migrations/           20 models
  tests/                                             unit tests + *.integration.test.js (need TEST_DATABASE_URL); helpers/session.js signs test users in
ai-engine/ FastAPI risk service (+ a stub /predict for the external diagnosis model)       docs: ai-engine/README.md
ocr-service/ FastAPI + PaddleOCR lab-report reader, rule-based parser and catalogue                docs: ocr-service/README.md
frontend/  React 19 + Vite + Tailwind 4 + Recharts
  src/features/<name>/   services + hooks + components per feature (auth, alerts, auditLog, decisionSupport, demo, research, ...)
  src/pages/doctor|receptionist|admin|auth|research|demo/
  src/services/httpClient.js                         one fetch wrapper: bearer token, silent refresh on 401, single shared refresh
deploy/    TLS proxy config and a dev-certificate script (profile "tls" in docker-compose.yml)
docs/      README-ARCHITECTURE.md (frontend structure, older), this file
```

Feature to where to look:

| Feature | Backend | Frontend |
|---|---|---|
| Sign-in, sessions, lockout | `authService`, `sessionService`, `authMiddleware`, `utils/authConfig.js` | `features/auth/*`, `services/httpClient.js` |
| Audit log | `middleware/auditMiddleware.js`, `utils/auditEntry.js`, `auditLog*` | `pages/admin/audit`, `features/auditLog` |
| Encryption | `utils/encryption/*`, `utils/prisma.js` | none (transparent) |
| Roles: lab admin, researcher, student | `researchExportService`, `utils/deidentify.js`, `demoController`, `routes/*` | `pages/research`, `pages/demo`, create-user cards |
| Vitals, labs, visits | `clinicalData*`, `utils/labFlagging.js` | `pages/doctor/patientProfile/*` |
| Medication safety | `medicationSafety*`, `utils/{medicationSafety,dosing,drugMatching,renalFunction}.js`, `prescriptionPdfService.js` | `pages/doctor/medicationSafety/*` |
| Predictive analytics | `riskAssessment*`, `riskInputService.js`, `utils/{guidelines,riskReport,engineResponse}.js` | `pages/doctor/predictiveAnalytics/*` |
| Alerts and follow-ups | `alertService.js`, `followUpService.js`, `alertRoutes.js` | `features/alerts/*`, `pages/doctor/alerts` |
| Calculators, guidelines, lab patterns | `decisionSupport*`, `utils/{calculators,treatmentPlan,labInterpretation}.js`, `data/{treatmentGuidelines,labPatterns}.js` | `features/decisionSupport/*`, `pages/doctor/decisionSupport/*` |
| Diagnosis explainability | `clinicalDecisionSupportService.js`, `utils/diagnosisExplainability.js` | `ExplainabilityPanel` in the diagnosis results |
| Literature search | `literatureService.js`, `utils/pubmed.js`, `literatureRoutes.js` | `features/literature`, `pages/doctor/literature`, a link in `DiagnosisCard` |
| Guided interview | `data/interviewTrees.js`, `utils/interview.js`, the `/interviews` routes in `decisionSupportRoutes.js` | `features/interview`, `pages/doctor/interview`; fills the diagnosis form |
| Consultation note PDF | `consultationNoteService.js`, `utils/consultationNote.js`, `consultationNotePdfService.js`, `utils/pdfLayout.js` (shared with the prescription PDF) | `ConsultationNoteButton` in the Vitals & Labs tab |
| OCR of lab reports | `labReportService.js` (talks to `ocr-service/`), `utils/ocrLabMapping.js` (scan to clinical lab report), `LabDocument` models | `pages/receptionist/reportDigitalization/*`, `features/labReports` |
| What-if scenarios | `riskAssessmentService.whatIf` | `WhatIfPanel` in the risk results |

### Conventions worth keeping

- **Safety logic lives on the server**, in pure functions with tests; the UI only displays and collects. The medication save gate
  re-runs the check on the server, so it cannot be bypassed from the browser.
- **Fail safe, say why.** Degraded modes return partial results plus a reason, never a silent omission or a fake number. "No flag" must
  never be presented as "proven safe". A guideline is **withheld, not adapted**, when the patient is outside who it was written for.
- **Validate at the boundary** with express-validator, bounded lengths, allow-lists; responses from other services are whitelisted field by field.
- **Patient text is encrypted columns:** add a column to `utils/encryption/encryptedFields.js` and run the migration script; never query it in SQL.
- **PHI never goes where it is not needed:** audit rows hold ids and route patterns only; alert keys are hashed; the external AI gets age, sex,
  weight, allergies, conditions and what the doctor typed, never a name or identifier.
- Errors: `AppError` subclasses in `utils/errors.js` (wrong role is **403**, not signed in is 401).
- Every new endpoint needs: a route test for auth/role/ownership, validation tests, an entry in `api-routes.md`.
- Clinical content (guidelines, lab rules, drug data) cites its source in the data and carries `reviewStatus`; keep that when editing.

---

## 4. Work still to do

Sizes are rough: S under a day, M 2-4 days, L about a week or more. Items finished since the first version of this document were removed;
`git log` has the detail.

### 4.1 Needs a decision or an input before it can be done

1. **Non-Latin text in PDFs (Urdu and other scripts), M. Started and unfinished: the work is saved on the local branch `wip/unicode-pdf-fonts` (commit `13644e6`),
   not on this branch and not pushed.** Today the prescription and the consultation note print Urdu and other non-Latin names as `?`.
   - **Fonts.** The owner approved downloading Noto Sans and Noto Naskh Arabic (regular and bold) and their SIL OFL licence texts from the Noto Project
     (`github.com/notofonts/notofonts.github.io`, `fonts/NotoSans/full/ttf/` and `fonts/NotoNaskhArabic/full/ttf/`, about 2.3 MB). They are in that branch under
     `backend/assets/fonts/` with a README giving each file's source, size and SHA-256, and a test that checks the checksums.
   - **What the branch has.** `utils/pdfBidi.js` (pure functions: split text into Arabic and other runs, wrap in logical order, order each line visually),
     a rewritten `utils/pdfLayout.js` that uses a Noto font only for the text that needs it (so a Latin-only document embeds no font), `tests/pdfFonts.test.js` and
     `tests/helpers/pdfUnicode.js` (decodes a finished PDF's glyph stream back to characters in the order they are drawn). 44 tests pass, **3 fail** (below).
   - **Why a custom layout.** pdfkit lays text out one space-separated piece at a time, in logical order, and puts the trailing space on the wrong side of each
     reversed piece, so a phrase of two Urdu words came out with the words swapped. fontkit itself shapes and reverses a single word correctly (initial, medial and
     final letter forms were confirmed), so the layout reorders words per line and draws each word at a computed position. Right-to-left paragraphs are right-aligned.
   - **Open problems.**
     1. Two of the failing tests assert the old output shape (a phrase as one drawn line). Words are now drawn one by one, so they should expect `["دمحا", "یلع"]`-style
        separate words in swapped order. The third asserts an exact letter-by-letter decode and fails for a real reason, next.
     2. **Copy-paste and text search of the PDF are wrong for some Urdu letters.** Noto Naskh draws dotted letters as a base glyph plus a separate dot glyph that carries
        no character (for example the letter khah is a dot-above glyph followed by the init form of hah), and pdfkit's character map for the font then goes out of step.
        The page renders correctly, but extracted text does not. Options: accept and document it; correct the map after rendering; or find a font or feature setting that
        keeps dotted letters as single glyphs. The decoder test must not assert exact letters until this is decided.
     3. **Nothing has been looked at.** The built-in browser pane downloads PDFs instead of showing them and the machine has no PDF rasteriser, so the shapes of the
        glyphs, the dot positions, right alignment, and line spacing (Naskh lines are 1.7 times the font size) are unchecked. **A person must open sample PDFs.** To make
        them, on the branch: build a note with `buildConsultationNote` (`utils/consultationNote.js`) and write the result of `renderConsultationNotePdf` (compression on)
        and `renderPrescriptionPdf` to files, using an Urdu name, complaint and notes mixed with English.
     4. Latin-only documents changed internally too: label and value rows no longer use pdfkit's `continued` text, and a long wrapped value now hangs under the value
        instead of the label. The database-backed suites that cover the prescription PDF and the consultation-note route **have not been run** on the branch.
     5. Scripts beyond Latin Extended, Greek, Cyrillic and Arabic script still print as `?` on purpose. Noto Sans holds a few Devanagari glyphs, but drawing them unshaped
        would look wrong, so the layout only trusts it for the scripts it is bundled for. Urdu is drawn in Naskh; many Urdu readers prefer Nastaliq, which needs
        `Noto Nastaliq Urdu` and a taller line height.
   - **To resume:** `git switch wip/unicode-pdf-fonts`, then `cd backend && npx jest tests/pdfFonts tests/consultationNote`. **To drop it:** `git branch -D wip/unicode-pdf-fonts`
     (the fonts can be fetched again from the addresses above). Merge only after problems 1 to 4 are dealt with and the full suites pass with the database running.
2. **X-ray heat-map overlay, L, optional.** Grad-CAM in `ai-engine` with a chest X-ray classifier (for example `torchxrayvision`), overlaid in
   `frontend/.../xrayAnalysis/components/XrayViewer.jsx`. PyTorch is a heavy dependency: check image size and CPU time first; keep MedGemma for the written findings;
   label the output research-grade.
3. **Clinical review, the largest open item for any claim of clinical use** (see 6.3). It now also covers `data/interviewTrees.js` (8 complaints and their
   red-flag rules).

### 4.2 Verification that could not be done here

- **Build and start the Docker images**, including the `tls` and `ocr` profiles. Expect surprises: the OCR image has never been built and PaddlePaddle wheels are
  large; the frontend image is `nginx-unprivileged` on port 8080.
- **Run CI on a pull request.** The workflow now also runs the OCR tests, validates the compose file, and treats lint as an error.
- **Finish the browser walk-through** (the first pass is described in section 1): token refresh after 15 minutes and logout, create and delete for every role, calculators,
  guideline plans for a child, a pregnant woman and a penicillin-allergic patient, the medication-safety and X-ray screens, the lab entry form, the new buttons on a saved
  diagnosis, the OCR upload and verify screen with a real scanned report, and the pages at phone width (the doctor navigation already wraps onto three rows at 1024 px).
- **End-to-end test** (Playwright): login, patient, vitals/labs, alert appears, diagnosis, treatment plan, medication check, prescription PDF, risk assessment, OCR
  upload. Not started; the demo seed (`npm run db:seed-demo`) provides the data it needs.
- **PubMed spacing**: the live service answered correctly in the walk-through; the 3 requests a second spacing with and without an API key is only tested with a fake clock.

### 4.3 Report and process

- **Report updates for Mid-II:** the ER diagram must show the new tables (`Vitals`, `LabReport`, `LabResult`, `ReferenceRange`, `Visit`, `RiskAssessment`, `AuditLog`,
  `Session`, `LoginFailure`, `Alert`, `FollowUp`, **`LabDocument`, `LabDocumentResult`**, plus `PrescriptionRecord.safetyReview` and the `Patient` hash, `isDemo` and
  **`heightCm`** columns, and `LabDocument.clinicalReportId` linking a scan to its clinical report); update the sequence diagrams for sign-in with refresh, prescription safety,
  alerts, predictive assessment, treatment plans and **OCR verification into the clinical record**; describe the model cards and their limits (6.1) and the security design
  honestly (what is and is not protected).
- **Dependency and secret review** before any demo on a shared network (`npm audit` reports advisories that were not triaged).
- **Decide who reviews the pull request.** The work after the OCR merge has had no independent review.

### 4.4 Smaller follow-ups

- **OCR results the registry does not know** (vitamin D, thyroid hormones other than TSH, and so on) stay on the scanned report only and do not raise alerts or feed risk scoring.
  Adding a test means a reference range in `data/referenceRanges.js` and a mapping in `utils/ocrLabMapping.js` (its consistency test will check the unit).
- **OCR files and text are stored unencrypted on disk and in `LabDocument.rawText`.** The clinical values that matter are in the encrypted-at-rest tables only as far as the existing
  rules cover them (lab values are numeric and deliberately not encrypted, 6.4); the uploaded file under `backend/uploads/lab-reports/` and the OCR text are not. Decide whether
  that is acceptable or encrypt them (`utils/encryption`).
- **Model improvements if time allows:** a hypertension and dyslipidaemia model needs a dataset (NHANES). Calibration on local data is the most valuable thing.
- **Pin the ai-engine and OCR dependencies with hashes** and hash-check model files.
- **Alert delivery:** in-app polling only. No email, push or server-sent events. There is no periodic job that re-checks critical results that never got an alert (only the
  response reports a failure; the OCR screen now shows it).
- **Audit log:** it lives in the same database as the data, so an administrator of that database can edit it: ship it to write-once storage if that matters.
- **`/api/admin/patients`** (a read-only patient list for the system admin) returns name, CNIC and phone: decide if the admin should see that.
- **Treatment guidelines:** content for 10 conditions only; the matcher is deliberately strict. Adding a condition means a data entry plus its aliases, excludes and
  `appliesTo`, and the "all regimens are clear for a clean adult" test will tell you if the drug database disagrees with the guideline.
- **Calculators:** the cardiovascular risk equations are not validated for Pakistani patients (the result says so). A South Asian-specific score (QRISK or a WHO regional chart) would be better.
- **Ownership failures on the record saves are reported as 400**, not 403, and patient records of unassigned patients answer with a 4xx that reveals the id exists (6.4).

---

## 5. Suggested order

1. **Push, open or update the PR, build the Docker images, get CI green.** It will surface things; half a day.
2. **Browser walk-through and a first end-to-end test** (4.2), started early because they find bugs. Use the demo seed.
3. **Decide the open questions in 7**, above all clinical review and whether OCR files need encryption.
4. **Unicode fonts** (4.1) once a font is chosen, then the report updates (4.3).
5. **X-ray overlay** last and only if time allows.

---

## 6. Known issues and accepted limitations

### 6.1 The risk models (read before presenting them)

- Trained on three **small public datasets** (Pima diabetes n=768, statlog heart n=270, UCI kidney n=381 adults). Labels mean "has the condition
  now". A score is resemblance to patients with the condition, **not a forecast**; nothing was validated on local patients. Accuracy (nested
  cross-validation) is about 0.83, 0.79 and 0.99 AUC.
- Diabetes: trained on Pima women aged 21+, on 2-hour OGTT glucose; MedPilot has fasting or random glucose. Heart: referral population, cannot see chest
  pain, ECG or stress tests, a low score does not exclude disease. Kidney: one Indian hospital; missing sodium/potassium/haemoglobin was itself a signal.
- Inputs were deliberately removed where the data taught something misleading (chest pain type, fasting sugar, the hypertension and diabetes flags). The
  reasons are in each model card (`GET /risk/cards`, `ai-engine/README.md`). Do not re-add them without re-checking the direction of their effect.
- Everything shown next to a score (guideline status, dates, "assumed typical" lists, caveats) exists on purpose. Keep it.

### 6.2 Merged OCR work and earlier team work not merged

**OCR (merged 2026-10-02).** `origin/latest/fyp2` (Hammad Idrees) added an OCR upload flow whose `LabReport` and `LabResult` models collided with the clinical ones on this
branch. They were kept apart: the clinical models keep their names (alerts, flagging and risk read them), and the OCR intake models were renamed `LabDocument` and
`LabDocumentResult` (his migration `20261001153955_add_lab_reports` was rewritten to create them, so **anyone who had applied the original needs `prisma migrate reset`**). His
`/api/lab-reports` routes and response shapes are unchanged. Verifying a document now also writes the convertible rows as a clinical `LabReport` with `source: "OCR"`.

**Not merged.**
Remote branches `origin/feature/explainable-diagnosis` and `origin/fyp-new-module` contain a rule-based explainable-diagnosis module
(`Medpilotai/backend/modules/explainable/{engine,rules,agent}.js`, by Abdullah) in an older folder layout. It was not integrated. The real diagnosis and
X-ray AI code (Colab notebooks) is **not in any branch**; `ai-engine/README.md` documents the contract the backend expects (`AI_ENGINE_URL`,
`XRAY_AI_URL`). Get those notebooks or services into the repo or document where they live.

### 6.3 Clinical content: unreviewed

- `data/treatmentGuidelines.js`, `data/labPatterns.js`, `utils/calculators.js`, `data/drugDatabase.js`, `data/renalRules.js`, `data/interventions.js` and the
  guideline thresholds are curated teaching sets. **No clinician has reviewed them.** The API and UI say so (`reviewStatus`) wherever guideline plans or lab
  suggestions appear. An independent reviewer found and the team fixed a number of errors in phase 8 (children and pregnant women shown adult regimens,
  prediabetes labelled diabetes, a one-dose azithromycin course, mismatching diagnoses): expect more until a clinician goes through them.
- A drug or condition the knowledge bases do not cover raises no flag. An empty result means "nothing known", never "safe".
- The cardiovascular risk equations (US-derived Pooled Cohort Equations) are not validated in Pakistani patients and tend to under-estimate risk in
  South Asians; the result states this.
- Doses in the guidelines are typical adult doses for normal kidney and liver function.
- Lab reference ranges are adult-only; patients under 18 get "Reference not available" on purpose, and every treatment guideline refuses patients under 18.

### 6.4 Security: accepted or open

- `Patient.dateOfBirth`, blood group, gender, numeric vitals and lab values, and staff accounts are **not** field-encrypted (they are queried or compared in SQL).
- Ciphertext is bound to its column but not to its row, so someone with write access to the database could swap a value between two patients.
- Access and refresh tokens are stored in the browser's `localStorage`; the frontend sets a CSP to make script injection hard, and httpOnly cookies would be the next step.
- Rate-limit counters are in memory (reset on restart, per process). Lockout is per (account, address), so people behind one shared NAT address share a counter.
- No multi-factor authentication, no forced first-login password change, passwords only checked for length (8 to 200 characters).
- The audit write is best effort: a failure is logged and never blocks the request.
- Medication override reasons need only 5 characters; this is a prompt, not a real control.
- 404 vs 403 on unassigned patients reveals which ids exist (alerts and follow-ups use 404 for foreign ids, which does not).
- Prescription PDF: the original prescriber keeps access after a patient is reassigned; non-Latin text prints as `?`.
- Ownership failures on the diagnosis, X-ray and prescription saves answer `400` (a `ValidationError`), not `403`, and a missing patient is a `400` too.
- A reassigned patient's follow-ups and open alerts move to the new doctor; **acknowledged** alerts keep their acknowledgement.
- The uploaded OCR file (`backend/uploads/lab-reports/`) and `LabDocument.rawText` are not encrypted; the OCR and risk services are protected by a shared secret, not by TLS between containers.
- The audit retention job is off unless `AUDIT_RETENTION_DAYS` is set; any retention period is a policy decision nobody has made.
- Docker Compose database traffic inside the network is unencrypted; the Postgres port is not published.

### 6.5 Code cleanliness

- The frontend lint backlog is cleared and CI treats lint as an error. Two of the fixes are configuration rather than code: `<motion.div>` and `({ icon: Icon })` count as uses of their imports,
  and `AuthContext.jsx` may export its provider and hook together.
- `features/medicationSafety/hooks/usePatientMedications` calls an endpoint that does not exist (the page does not use it); delete or implement.
- `pages/doctor/predictiveAnalytics/components/PaStepIndicator.jsx` is unused.
- `docs/README-ARCHITECTURE.md` is older and does not describe the newer pages.
- Several Phase 6 migrations add and later drop things (`failedLoginCount` on `User` became the `LoginFailure` table). They are correct in order but could be squashed before release.

---

## 7. Decisions still open (need an owner)

1. **Branch strategy.** Phases 6-8 went in as one commit on top of the earlier work. Is one pull request acceptable, or should the history be split by phase? (The migration names group naturally.)
2. ~~Is OCR (Module 1) required for Mid-II?~~ It is built and connected to the clinical record; what is missing is a real end-to-end run (4.2).
3. **What counts as "explainable AI" for the diagnosis model.** Phase 8 chose: show exactly what the external model was given and not given, plus the model's own evidence for and against. SHAP does not apply to an LLM. Confirm with the supervisor.
4. **Who reviews the clinical content** (drug interactions, renal rules, guideline plans, lab patterns, calculators) before the demo? This is more content than before and the most important open item for any claim of clinical use.
5. **Encryption keys.** Phase 6 used keys from environment variables behind a `keyProvider` interface; AWS KMS would be a new provider, not a rewrite. Is that acceptable for the demo, and where will the keys be backed up?
6. Can the Colab AI services stay online for the demo, and who owns restarting the tunnels (free ngrok URLs change on restart)?
7. **Alerts for patients with no assigned doctor** wait with no recipient until someone is assigned. Should an administrator or receptionist see them meanwhile?
8. **Retention** for the audit log (`AUDIT_RETENTION_DAYS`, off by default) and for expired sessions (purged daily). Who decides the period?
H. **Should OCR uploads and OCR text be encrypted at rest?** The clinical lab values are not field-encrypted by design; the scanned file and its raw text contain the patient's name and
    identifiers as printed by the laboratory (4.4).
11. **Which time zone is the hospital in?** Set `APP_UTC_OFFSET_MINUTES` (300 for Pakistan). It decides when a follow-up is overdue.
12. **Which clinician signs off the guided-interview questions and red flags** (`data/interviewTrees.js`)? They are curated teaching content like the guidelines.

## 8. Environment gotchas

- The backend refuses to start without `DATA_ENCRYPTION_KEYS` and `BLIND_INDEX_KEY`; in production it also refuses placeholder or short secrets and the default `postgres:postgres` database credentials.
- Behind a proxy set `TRUST_PROXY` to the number of hops (1 for the frontend nginx, 2 with the TLS proxy), otherwise every client shares the proxy's address in the rate limiter and the audit log.
- Free ngrok URLs for `AI_ENGINE_URL` and `XRAY_AI_URL` change on every restart; update `backend/.env` and restart the backend.
- The model service must be trained before it starts (`python training/train.py`); the Docker image does this at build time. `models/` is git-ignored on purpose.
- Datasets are fetched from OpenML by `ai-engine/training/fetch_data.py`; the CSVs are committed, so training works offline.
- Old `.env` files from before phase 6 lack the new variables: copy the new keys from `backend/.env.example`.
- Existing access tokens from before phase 6 are refused (they have no session id): everyone signs in again after the upgrade.
- New variables since phase 6: `ENGINE_API_KEY` / `RISK_ENGINE_API_KEY`, `OCR_API_KEY` / `OCR_SERVICE_API_KEY`, `OCR_SERVICE_URL`, `NCBI_*`, `AUDIT_RETENTION_DAYS`, `APP_UTC_OFFSET_MINUTES`; copy them from the `.env.example` files.
- Docker Compose checks every service's variables even when its profile is off, so a variable cannot be marked required for an optional profile (that is why the OCR container, not compose, refuses to start without its key).
- The frontend test suite renders heavy pages in parallel; vitest and Testing Library timeouts were raised (30 s and 10 s) after intermittent failures. If a test fails once and passes alone, suspect load before logic.
- The built-in browser pane cannot display PDFs (it saves them as downloads, and shows a save dialog to the user), and there is no PDF rasteriser on the machine used; check PDF layout by opening the file yourself.
- pdfkit lays text out per space-separated piece in logical order. That is fine for left-to-right text and wrong for multi-word right-to-left text (see 4.1).
- Writing a file that an editor or the app's file viewer has open can fail intermittently with `EINVAL` on Windows; retrying the write succeeds.
- On Windows, Git Bash mangles backslashes and long heredocs in inline Python; put scripts in files. Line endings: the repo is checked out with CRLF in the working tree, so editing tools that match multi-line text should normalise first.
