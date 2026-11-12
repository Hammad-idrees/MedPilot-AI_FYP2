# MedPilot AI: how everything was implemented

Written 2026-10-03 for the FYP Mid-II report. It says, module by module, what was built, how, where in the code, how it was tested (with measured numbers),
what the tests and reviews found, and what is still unproven. Companion documents: `docs/HANDOVER.md` (map of the code, conventions, older issue list),
`docs/HANDOVER_SESSION2.md` (state of the last working session), `backend/docs/api-routes.md`, `backend/docs/security.md`, `e2e/README.md`.

Reference: *FYP Mid-I Report*, 8 modules, use cases UC-01 to UC-18. Branch `feat/phase0-phase2-foundations-labs`; nothing has been pushed and CI has never run.

---

## 1. Architecture

```
                         browser (React 19, Vite, Tailwind 4)  ->  nginx (frontend container, :5173, proxies /api)
                                                    |
                                       API: Express 5 + Prisma 5  (:5000)  ----  PostgreSQL
              +-------------------+-----------------+-------------------+------------------+
              |                   |                 |                   |                  |
   ai-engine (FastAPI)   ocr-service (FastAPI)  xray-service      openFDA / PubMed    AWS KMS (optional)
   risk models + SHAP    PaddleOCR + parser     DenseNet-121        (only a drug name   wraps the data keys
   :8000                 :8002                  + Grad-CAM :8003     or search terms
                                                                     leave the server)
   backup (compose profile): scheduled pg_dump with retention, and a restore script
```

Each model service is its own container with a shared-secret key, a non-root user and a memory cap; the API reaches it over the compose network and treats it as
untrusted (responses are whitelisted field by field; any service may be down and the page says so instead of failing).

Design rules that run through everything (from `HANDOVER.md` section 3, all tested):

1. **Safety logic is on the server**, in pure functions with unit tests. The UI only collects and displays. The prescription save gate re-runs the safety check
   server-side, so it cannot be bypassed from the browser (a Playwright test tries).
2. **Fail safe and say why.** Degraded modes return partial results plus a reason. "No flag" is never shown as "proven safe": a drug the knowledge base does not know is
   "Not fully checked", a guideline is withheld when the patient is outside who it was written for, a heat map that is blank says so.
3. **Validate at the boundary** (express-validator, bounded lengths, allow-lists); responses from other services are whitelisted.
4. **Patient text is encrypted at rest** (AES-256-GCM, per-column, key versions, blind indexes for lookup); the audit log holds ids and route patterns, never content;
   the external AI and openFDA receive no identifiers.

---

## 2. The eight modules

### Module 1: lab report digitalisation (OCR), UC-01/02
- **Built:** receptionist uploads a PDF, JPG, PNG or WEBP lab report; the OCR service (PaddleOCR, rule-based parser, a catalogue of lab tests and units) extracts rows;
  staff review and correct them on a verify screen; verified results are saved as clinical `LabReport`s (`source: OCR`) so flagging, trends, alerts and risk scoring all see them.
- **Where:** `ocr-service/`, `backend/services/labReportService.js`, `utils/ocrLabMapping.js`, `frontend/src/pages/receptionist/reportDigitalization/`.
- **Container work:** a fresh named volume was root-owned so models could not download (fixed); PaddleOCR then ran out of memory on a full page at the old 1600 px detection size
  (over 6 GB, it killed Docker's engine). The default is now 1024 px, the container is capped at 5 GB, both tunable (`OCR_DET_LIMIT_SIDE`, `OCR_MEM_LIMIT`).
- **Measured:** 6 to 11 s per full-page scan on CPU, about 4 GB resident. The report's budget is 10 s: **borderline** (an open decision, section 6).
- **Tests:** 12 service tests (engine stubbed), backend integration tests of the bridge, and a Playwright test that runs the real engine end to end.

### Module 2: patient data and monitoring, UC-03/04
- Vitals, lab entry with automatic flagging by age and sex, trends, visit summaries, abnormal-results banner, height with automatic BMI, duplicate-patient detection.
- **Found this session:** the duplicate check removed every character outside a-z, so an Urdu name became empty (never flagged) or reduced to its Latin fragment (two different
  Urdu patients with a shared tag were flagged as the same person). It now compares Unicode letters. Found by the Urdu workflow browser test; regression tests added.

### Module 3: clinical decision support, UC-05/06/07
- AI differential diagnosis (external model, minimised input), six calculators, 10 curated treatment guidelines whose regimens run through the safety check, 29 lab-pattern rules,
  explainability, PubMed literature search (UC-13), guided clinical interview, consultation-note PDF.
- **Urdu/Arabic-script PDFs (this session):** the prescription and consultation note now print Urdu correctly. `utils/pdfBidi.js` orders text with the Unicode bidi algorithm (`bidi-js`);
  `utils/pdfLayout.js` draws pieces on one baseline, paginates long Urdu, and tags each Arabic word with `ActualText` so copy and search return the stored letters. Noto fonts (SIL OFL)
  are embedded only for the text that needs them: a Latin-only document embeds no font (an invariant a test checks). Rendered to PNG and read by eye; reviewed by a code-reviewer agent,
  which found four HIGH bugs (number reversal, ordering with digits, overflow, BOM) that were fixed. Known limit: PDFium (Chrome/Edge) copies correctly; MuPDF and Poppler reverse letters.

### Module 4: predictive analytics, UC-08/09
- Three trained models (diabetes, heart, kidney; XGBoost or logistic regression) with SHAP explanations, guideline statuses shown next to every model score, suggested next steps,
  assessment history, what-if scenarios, per-patient throttle (5 s) and a cap on stored assessments.
- **Found this session (important):** the risk service **answered 500 to every request** in the container. xgboost 3.x defaults `enable_categorical` to True and shap 0.52 refuses to
  explain such a model; the unpinned requirements pulled both in. The page degraded as designed ("Guideline results only") so nobody was told a wrong number, but no one could be scored.
  Fixed: categorical support is off in training and when a model loads (all inputs are numeric); a unit test builds the failing state.
- **Measured:** 0.37 s for one assessment in the browser; **p50 0.56 s, p95 1.06 s, max 1.5 s over 500 assessments from 50 concurrent sessions, none refused by a limiter** (an earlier figure of p95 0.36 s was wrong: most of those requests were refused instantly by the per-patient throttle and the AI rate limit and were counted as fast successes; the load script now counts refusals apart and fails above 5%).

### Module 5: medication safety, UC-10/11
- Server-side interaction, allergy, contraindication and duplicate checks; renal and hepatic dosing; daily-maximum checks; a save gate that needs a written reason for critical flags; prescription PDF.
- **Found this session (a safety defect):** a made-up drug produced a green "No Safety Issues Found: appears safe" on the page and the PDF. The server now returns `unrecognised` drugs and
  `summary.safe = false`; the page says "Not Fully Checked", the PDF says which drugs were not checked.
- **openFDA drug-label lookup (requested):** `GET /api/medication-safety/label?drug=`, doctor only, on request. Only the drug name leaves the server; the label is shown as plain-text reference
  (boxed warning, contraindications, interactions, warnings), cached 24 h, and never becomes a flag or an all-clear. A search-engine LLM was rejected as a clinical source (non-deterministic,
  can invent); NLM's RxNav interaction API was discontinued in 2024.

### Module 6: advanced tools, UC-12/13/14
- **X-ray abnormality highlighting (new this session):** `xray-service/` (torchxrayvision DenseNet-121 + Grad-CAM, CPU, compose profile `xray`). The backend runs MedGemma (written findings)
  and the heat map side by side; either may be down and the page says what is missing. Security review (a `security-reviewer` agent) found nine issues, all fixed: weights are checksum-verified before
  unpickling, key and size are checked before the body is parsed, a queue limit, a pixel limit, no API docs, read-only container, key strength enforced.
- **Found this session:** (a) the top-scoring finding often has no Grad-CAM evidence, giving a blank overlay; it now tries the next findings and the page says when the map is blank.
  (b) **A scan took 15 to 27 s in the container**: PyTorch sized its thread pool from the host's 12 cores while the container is limited to 2 CPUs. Threads now follow the cgroup quota
  (`XRAY_TORCH_THREADS` overrides). A blank-map scan went from 27 s to 3.4 s; the report's budget is 15 s.

### Module 7: alerts and follow-ups, UC-15/16
- Critical-lab, drug-conflict, high-risk and overdue-follow-up alerts, bell and page, follow-ups from alerts, diagnoses and risk results, an hourly overdue job that respects the hospital time zone.

### Module 8: security and data protection, UC-17/18, NFR 2/5
- Audit log and viewer (ids and routes only), AES-256-GCM field encryption, login lockout (5 failures, per account and address, identical failure message so accounts are not revealed),
  rate limits, rotating refresh tokens, roles (doctor, receptionist, administrator, lab administrator, researcher, student), de-identified research export, TLS proxy profile, non-root containers.
- **AWS KMS key provider (new this session, FR6/NFR5):** `KEY_PROVIDER=aws-kms`; data keys are wrapped, bound to an encryption context, unwrapped once at start-up, and the server **refuses to start**
  if KMS is unreachable. `scripts/kmsWrapKeys.js` wraps existing keys so stored data needs no re-encryption. Verified against an AWS emulator (moto) with a real database, including migration.
  A security review found silent-fallback paths (a hard-coded test key before init; plaintext keys when `KEY_PROVIDER` was unset in a half-finished migration); both now fail closed.
- **Backup and restore (new, NFR2):** compose profile `backup`, `deploy/backup/`; verified by taking a backup, truncating `Patient` (cascade), restoring and reading patients back through the API with decrypted names.

---

## 3. How it was tested (measured 2026-10-03)

| Suite | Result |
|---|---|
| Backend (Jest + Supertest, real Postgres, `--runInBand --coverage`) | **1307 pass, 55 suites** (coverage 92.7% statements, 82.8% branches, 95.2% functions, 93.8% lines was measured at 1227 tests and not re-measured; CI thresholds 85/75/88/85) |
| Frontend (Vitest) | **295 pass, 25 files**; ESLint 0 problems |
| Risk engine (pytest; trains models into a temp folder) | **91 pass** |
| OCR service (pytest, engine stubbed) | **104 pass** (12 before the review fixes) |
| X-ray service (pytest, includes the real network) | **59 pass, 1 skipped** |
| Browser tests (Playwright, real stack, reseeded from clean) | **90 pass, 0 fail** in 3.8 min (desktop and tablet projects, rebuilt containers, after `seedDemo --reset`, a backend restart and cleared sessions): auth 11, doctor workflow 13, medication safety 10, receptionist 6 (real OCR), risk assessment 6, X-ray 7, roles and administration 7, accessibility 15, responsive 15 |
| Load (50 concurrent doctor sessions, 10 rounds) | see below |

**Response times against the report's budgets** (this machine: 12 cores, Docker VM about 7.5 GB; run with no other heavy job):

| Requirement | Budget | Measured |
|---|---|---|
| Risk assessment | under 5 s | p50 0.56 s, p95 1.06 s, max 1.5 s: 500 assessments, 50 concurrent sessions, 0 refused (run with `AI_RATE_LIMIT=100000 RISK_ASSESS_MIN_INTERVAL_MS=0`) |
| Medication safety check | under 5 s (differential diagnosis class) | p95 0.58 s with 50 concurrent sessions |
| Alerts | under 2 s | p95 0.50 s |
| Patient list | under 2 s | p95 0.52 s |
| X-ray analysis | under 15 s | about 3.4 s worst case (blank map, three Grad-CAM passes) after the thread fix; 27 s before it |
| OCR | under 10 s | 6.6 to 7.7 s for a full-page scan (3 runs, no other load; earlier runs 6 to 11 s); about 4 GB resident: within budget here, still sensitive to the machine |
| 50 concurrent sessions | no errors | 50 sessions, 2550 requests, **0 errors** |
| Sign-in burst | not in the report | 50 simultaneous sign-ins: p50 3.4 s, p95 5.9 s (password hashing); a design note, not a requirement |

Not measured: the external differential-diagnosis model (not configured in this stack), and any run on the real clinic hardware.

### Defects the tests and reviews found this session (each fixed with a regression test)
1. A drug unknown to the rules was called "safe" (page and PDF).
2. Risk service 500 on every request with current xgboost/shap.
3. X-ray 15 to 27 s because of thread oversubscription.
4. Duplicate-patient check blind to Urdu names.
5. The five create-user forms shared input ids: every label pointed at the first form's field (a screen-reader and click-target defect).
6. Accessibility (axe, WCAG 2.1 A/AA), 13 of 15 pages failing: low contrast text (slate-400 on white at 2.5:1 and similar), unnamed selects and file inputs, an ARIA tab pointing at a missing panel,
   unnamed pagination buttons, no `main` landmark on the OCR page. All 15 pages now pass for serious and critical violations.
7. Urdu PDFs: wrong glyph mapping on copy, values far from labels, reversed Arabic-Indic digits, wrong bidi order, text running off the page, BOM flipping direction.
8. OCR container ownership and memory; X-ray blank map; raw network errors reaching the doctor; X-ray service hardening (nine items); KMS silent fallbacks (four).
9. Dead code and 14 npm advisories removed (`npm audit`: 0).

### Independent reviews done afterwards (three reviewers; findings reproduced where possible, then fixed with tests)
- **Medication safety, "unrecognised drug" change (healthcare reviewer: BLOCK).** Reproduced by running the check: methotrexate 10 mg once daily, rivaroxaban + clopidogrel, an Urdu-script "warfarin",
  losartan/HCTZ, co-amoxiclav and a "3 times daily" frequency all came back `safe = true`. Fixed: the result now also reports `doseUnchecked` (no dose range, unreadable dose, unreadable frequency),
  `interactionUnchecked` (a prescribed drug no interaction rule mentions, when the patient takes anything else) and `unrecognisedExisting` (current medicines the rules do not know); `safe` needs all of them empty.
  A name with no Latin letters is reported as written; every part of a combination ("A/B", "A + B") must be known; HCTZ, Xarelto, Eliquis, Pradaxa, Septrin are aliased; "3 times daily" and "every 8 hours" are read;
  co-amoxiclav inherits the amoxicillin rules; the page, the prescription PDF (including old saved reviews) and the guideline treatment plans (new status "Not fully checked") use the server's `safe`, not their own arithmetic.
  Also done on the owner's decision: saving a prescription with unchecked drugs needs a tick ("I have checked these in another reference") on the save step, enforced on the server (409 `UNACKNOWLEDGED_UNCHECKED` unless `uncheckedAcknowledged` is a real `true`); the acknowledgement (who, when, what) is stored in the safety review and printed on the PDF.
- **openFDA lookup (reviewer: approve for security; two presentation issues).** Fixed: label sections are no longer silently shortened (a shortened section says so and points to DailyMed; the boxed warning allows 8000 characters;
  missing sections are shown as "Not present in this label"); the label is chosen by exact name match (amoxicillin no longer returns amoxicillin/clavulanate; insulin no longer returns a homeopathic product), otherwise "closest match" is stated;
  a timeout while reading the body is reported as a timeout; the lookup button only appears for names the server will accept. Open: the 30-a-minute limiter is per address and shared with other AI routes; one doctor can use up the
  1000-a-day anonymous openFDA quota (set `OPENFDA_API_KEY` in production).
- **OCR service (reviewer: no critical issues).** Fixed: an unreadable printed unit ("P/6", "N/A") is replaced by the catalogue's unit and marked for the reviewer to confirm; `>` and `<` are kept as a qualifier and shown;
  `nan`/`inf`/`1_000` are refused with 422; a decoded-pixel cap (40 MP) and a PDF dpi clamp; the scan runs off the event loop with a bounded queue; PDFs over the page limit say they were truncated; filenames are no longer logged.
- **Also found while reading the X-ray controller:** an error message was "tidied" with `/s+/` instead of `/\s+/`, which collapsed the letter "s" in the service's message instead of whitespace. Fixed with a test.

---

## 4. Unproven or limited (be honest in the report)

- **Never run in CI; branch not pushed.** The workflow gained an `xray-service` job and compose checks; none has run.
- **The TLS profile was never started** and a **clean from-scratch `docker compose ... up --build`** was not done (everything was built incrementally).
- **Clinical content has no clinician sign-off:** guidelines, drug data, lab rules and the openFDA-derived text. The knowledge base treats a drug as known if its name appears anywhere in it,
  so a drug known only as a class member gets no dose check but is not listed as unchecked.
- **Models** were trained on public datasets (women only for diabetes), not validated on local patients; the page says so and warns for out-of-range inputs.
- **X-ray:** the network was only exercised on synthetic images and in unit tests, never on real chest films; scores near 50% on a synthetic image are the model's own operating point, and the page does not yet say so.
- **OCR:** haemoglobin's unit was read as "P/6" on the sample report (staff can correct it on the review screen; whether a mangled unit should fall back to the catalogue's is undecided); about 4 GB and 6 to 11 s.
- **AWS KMS** is an optional deployment hardening step (keys held in a managed service instead of `.env`). It is **not used and not needed** for a local run; the project runs on the default
  `KEY_PROVIDER=env`. The option was verified once against an AWS emulator (script in `backend/scripts/verifyKmsWithMoto.js`), never against a real account.
- **PDF text extraction** is exact in PDFium only; Acrobat was not tried.
- Alert delivery is in-app only; the audit log lives in the same database as the data it audits.

## 5. Not built (and why)

A "nurse / clinical staff" role (listed as a user class in the Mid-I report, no use case or actor); anything needing real hospital integration (HL7/FHIR); an external diagnosis model in this stack.

## 6. Decisions that are the owner's

Whether 4 GB and 6 to 11 s for OCR is acceptable on the demo machine (options: a smaller default, a lighter model); (AWS KMS is out of scope: the demo runs on the default environment key provider);
who clinically reviews the safety data; whether to push as one PR of about 55 commits or split it.

## 7. How to reproduce every number

```bash
cd backend    && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5544/medpilot_test npx jest --runInBand --coverage
cd frontend   && npm test && npm run lint && npm run build
cd ai-engine  && python -m pytest -q
cd ocr-service && python -m pytest -q
cd xray-service && python -m pytest -q
cd e2e && npx playwright test --project=desktop && npx playwright test --project=tablet && node load/sessions.js     # needs the stack up: see e2e/README.md
```
