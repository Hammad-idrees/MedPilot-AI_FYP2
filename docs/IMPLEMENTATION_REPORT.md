# MedPilot AI: how everything was implemented

Written 2026-10-03 for the FYP Mid-II report and **updated 2026-11-30** after the predictive upgrade, the nurse role, uptime tooling and TLS were merged. It says, module by module,
what was built, how, where in the code, how it was tested (with measured numbers), what the tests and reviews found, and what is still unproven. Where a number was
measured on 2026-10-03 and not measured again, it says so. Companion documents: `docs/HANDOVER.md` (map of the code, conventions, older issue list; written before
the November work, so parts of it are out of date), `docs/HANDOVER_SESSION2.md` (state of an earlier working session), `backend/docs/api-routes.md`, `backend/docs/security.md`,
`e2e/README.md`, and the newer guides `docs/TLS.md`, `docs/UPTIME.md`, `docs/NURSE_ROLE.md`, `docs/ML_VALIDATION_REPORT.md`, `docs/diagnosis-model-evaluation.md` and
`docs/PREDICTIVE_SETTINGS_GUIDE.md`.

Reference: *FYP Mid-I Report*, 8 modules, use cases UC-01 to UC-18. All of the work is on `main` of `Hammad-idrees/MedPilot-AI_FYP2`, merged through pull requests #1 to #6
on 2026-11-29 and 2026-11-30. CI (`.github/workflows/ci.yml`) ran on those pull requests; this page does not record its results, look at the Actions tab.

---

## 1. Architecture

```
                         browser (React 19, Vite, Tailwind 4)  ->  nginx (frontend container, :5173, proxies /api)
                                                    |
                                       API: Express 5 + Prisma 5  (:5000)  ----  PostgreSQL
              +-------------------+-----------------+-------------------+------------------+
              |                   |                 |                   |                  |
   ai-engine (FastAPI)   ocr-service (FastAPI)  xray-service      openFDA / PubMed    AWS KMS (optional)
   risk models + SHAP,   local vision reader    DenseNet-121        (only a drug name   wraps the data keys
   diagnosis model       (Ollama), PaddleOCR    + Grad-CAM :8003     or search terms
   :8000                 fallback, parser :8002                      leave the server)
   compose profiles: ocr, xray, backup (scheduled pg_dump with retention, and a restore script), tls (nginx TLS terminator in front of the frontend),
   uptime (a probe that records readiness and a report that turns the record into an availability figure)
```

Each model service is its own container with a shared-secret key, a non-root user and a memory cap; the API reaches it over the compose network and treats it as
untrusted (responses are checked field by field, for all three services since 2026-11-30, including the optional MedGemma answer; any service may be down and the page says so instead of failing).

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
- **Since 2026-10-03:** the primary reader for scanned pages is now a local Ollama vision model (`qwen2.5vl:3b` by default) with PaddleOCR as an optional fallback; digital PDFs still use
  their embedded text. A plausibility validator computes a trust score for every row in the service's answer (the back end does not store it and the review screen does not show it yet), preprocessing is optional, and there is a benchmark harness (`ocr-service/benchmark/`). The service now
  has 144 tests (measured 2026-11-30). **The timings and memory figures above were measured with PaddleOCR and have not been measured again for the vision reader.**
  Setup and privacy boundaries: `ocr-service/README.md`.

### Module 2: patient data and monitoring, UC-03/04
- Vitals, lab entry with automatic flagging by age and sex, trends, visit summaries, abnormal-results banner, height with automatic BMI, duplicate-patient detection.
- **Found this session:** the duplicate check removed every character outside a-z, so an Urdu name became empty (never flagged) or reduced to its Latin fragment (two different
  Urdu patients with a shared tag were flagged as the same person). It now compares Unicode letters. Found by the Urdu workflow browser test; regression tests added.

### Module 3: clinical decision support, UC-05/06/07
- **Differential diagnosis** is now MedPilot's own statistical model, run locally in `ai-engine`: calibrated probabilities for 19 diseases from the doctor's symptoms (free text, English or Roman Urdu,
  62 symptoms, with negation and spelling correction), vital signs and the lab reports the doctor selects, with every contributing factor shown and an "uncertain" answer below 40% for the
  top disease. No identifiers leave the server and no external model is needed; an explanation from Claude is optional, on request, and never changes the probabilities. Method, data and
  results: `docs/diagnosis-model-evaluation.md` (model version `2026-11-17-e2e113a6`). `DIAGNOSIS_PROVIDER=anthropic` restores the older Claude-only flow and `=external` the older external model; neither is ever an automatic fallback.
- **Treatment recommendations:** 26 curated guidelines in code (`backend/data/treatmentGuidelines.js`; there were 10 on 2026-10-03) plus a database-backed library: a guideline is drafted (optionally
  by AI), edited, and becomes usable only when a doctor approves it; it can be rejected or retired, and every version is kept. All regimens run through the medication safety check. The optional AI
  regimen advice can only choose among a guideline's approved regimens (an id from an allow-list; anything else is discarded) and receives case text with the direct identifiers removed.
  A treatment comparison shows the published average effect of each regimen (HbA1c, blood pressure, LDL) only where a cited trial or meta-analysis matches the drug and dose; the two statin entries show the cholesterol guideline's own definition of statin intensity (30 to 49% and at least 50% LDL reduction), flagged as a band and not a trial result, and the two-drug blood-pressure start has no estimate and says so.
- Six calculators, 41 lab-pattern rules (29 on 2026-10-03), explainability, PubMed literature search (UC-13), guided clinical interview, consultation-note PDF.
- **Urdu/Arabic-script PDFs (this session):** the prescription and consultation note now print Urdu correctly. `utils/pdfBidi.js` orders text with the Unicode bidi algorithm (`bidi-js`);
  `utils/pdfLayout.js` draws pieces on one baseline, paginates long Urdu, and tags each Arabic word with `ActualText` so copy and search return the stored letters. Noto fonts (SIL OFL)
  are embedded only for the text that needs them: a Latin-only document embeds no font (an invariant a test checks). Rendered to PNG and read by eye; reviewed by a code-reviewer agent,
  which found four HIGH bugs (number reversal, ordering with digits, overflow, BOM) that were fixed. Known limit: PDFium (Chrome/Edge) copies correctly; MuPDF and Poppler reverse letters.

### Module 4: predictive analytics, UC-08/09
- **Models:** three trained models (diabetes, heart, kidney; XGBoost or logistic regression) with explanations of the main drivers (SHAP values for the boosted model, coefficient contributions for the logistic ones). Missing inputs are imputed and the page says which; a model score comes with a
  bootstrap uncertainty range; a second model trained on US survey data (NHANES) is shown for comparison and never changes the category. What a model score is: how closely the patient's
  measurements match patients who have the condition now, not a forecast. How they were checked, including external validation on NHANES: `docs/ML_VALIDATION_REPORT.md`.
- **Category:** the more severe of the model band (low below 30%, medium 30 to 60%, high 60% or more by default; each clinic can change the bands within bounds), the guideline status (blood
  pressure, glycaemia, lipids, eGFR) and two of the published scores below: IDRS can raise diabetes to medium (never to high) and KFRE can raise kidney to medium or high. The Pooled Cohort Equations and FINDRISC are shown but never change a category.
- **Published scores** worked out from recorded values: IDRS (screening points), KFRE (2- and 5-year kidney failure risk), the ACC/AHA Pooled Cohort Equations (10-year cardiovascular risk) and
  FINDRISC (0 to 26 points, with the published 10-year type 2 diabetes risk for the band, taken from the table, not calculated per patient). Each says which input is missing and where to enter it.
  The inputs are entered in the vitals form, the lab entry form and the structured risk profile (waist, activity, smoking, family history, blood-pressure medicine and the FINDRISC questions).
- **Around the score:** trends, overdue care gaps (7 rules) and follow-ups, a risk-ranked patient list, a what-if scenario, next-best-test suggestions, medication review flags, a clinic overview,
  assessment history with a per-patient throttle (5 s) and a cap on stored assessments.
- **Clinic settings (administrator):** bands per condition, shadow-mode tracking of how past scores compare with what happened (performance figures need at least 50 patients with a later
  abnormal result and 50 without), and local recalibration, which can be proposed at 100 + 100 patients (intercept) and 200 + 200 (slope). Guide: `docs/PREDICTIVE_SETTINGS_GUIDE.md`.
- **Screens:** the limitation wording was removed from the predictive screens on 2026-11-30 at the owner's request; notices about a particular patient (estimated or out-of-range values, a stale
  result, the women-only note for the diabetes model) and "no review flag does not mean every medicine is safe" stay. The limitations are still in the API responses, the PDF report and the docs.
- **Found 2026-10-03 (important):** the risk service **answered 500 to every request** in the container. xgboost 3.x defaults `enable_categorical` to True and shap 0.52 refuses to
  explain such a model; the unpinned requirements pulled both in. The page degraded as designed ("Guideline results only") so nobody was told a wrong number, but no one could be scored.
  Fixed: categorical support is off in training and when a model loads (all inputs are numeric); a unit test builds the failing state.
- **Measured 2026-10-03, before the November upgrade and not measured again:** 0.37 s for one assessment in the browser; p50 0.56 s, p95 1.06 s, max 1.5 s over 500 assessments from 50 concurrent
  sessions, none refused by a limiter (an earlier figure of p95 0.36 s was wrong: most of those requests were refused instantly by the per-patient throttle and the AI rate limit and were
  counted as fast successes; the load script now counts refusals apart and fails above 5%). Bootstrap ranges, the cross-check models and the extra panels have been added since.

### Module 5: medication safety, UC-10/11
- Server-side interaction, allergy, contraindication and duplicate checks; renal and hepatic dosing; daily-maximum checks; a per-kg check for five drugs (adults); a patient under 18 gets no adult dose verdict (the drug is listed as not checked), and there are no paediatric dose tables; a save gate that needs a written reason for critical flags; prescription PDF.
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
- Critical-lab, drug-conflict, high-risk and overdue-follow-up alerts, bell and page, follow-ups from alerts, diagnoses and risk results, an hourly overdue job that respects the hospital time zone. A high-risk alert raised by a nurse's assessment goes to the assigned doctor.

### Module 8: security and data protection, UC-17/18, NFR 2/5
- Audit log and viewer (ids and routes only), AES-256-GCM field encryption, login lockout (5 failures, per account and address, identical failure message so accounts are not revealed),
  rate limits, rotating refresh tokens, roles (doctor, receptionist, nurse, administrator, lab administrator, researcher, student), de-identified research export, TLS proxy profile, non-root containers.
- **Nurse role (new, 2026-11-30):** a nurse records vitals, enters lab results, edits the risk profile and runs risk assessments, only for patients whose assigned doctor the nurse is linked to
  (`NurseDoctorLink`; the link counts only while the account is still a nurse). Doctor-only work (diagnosis, prescriptions, treatment plans, what-if, the doctor's worklist) and patient registration
  stay closed to it. An assessment run by a nurse belongs to the assigned doctor, the nurse is recorded as who ran it, and the alert goes to the doctor. Only the administrator creates nurses and
  changes their doctors. 37 integration tests cover access, ownership, alerts, role change and accounts; the flow was also run once in a browser against a local database (sign-in, patient
  list, recording vitals, saving a risk profile, running an assessment, a doctor-only address sending the nurse back). The AI engine was not running in that browser check. Details: `docs/NURSE_ROLE.md`.
- **TLS (NFR2 data in transit, verified 2026-11-29):** an nginx terminator (TLS 1.2 and 1.3 only, forward-secret AEAD ciphers, one HSTS header, HTTP redirect, no version in `Server`, healthcheck) and a
  second compose file that sets `TRUST_PROXY=2` and unpublishes the frontend and backend ports. Checked against real containers with a development certificate (30 of 30 script checks, browser tests
  4 of 4); the checks have controls so a refused handshake is the server's doing. Not run with a real certificate; nothing renews certificates; traffic between containers is not encrypted. `docs/TLS.md`.
- **Uptime (NFR1, tooling only):** a readiness route (`GET /api/health/ready`), restart policies on every long-running service, healthchecks, and a probe and report that say how much of the window was
  measured and how much was not. **There is no 99.5% figure**: that needs a multi-day run. `docs/UPTIME.md`.
- **AWS KMS key provider (new this session, FR6/NFR5):** `KEY_PROVIDER=aws-kms`; data keys are wrapped, bound to an encryption context, unwrapped once at start-up, and the server **refuses to start**
  if KMS is unreachable. `scripts/kmsWrapKeys.js` wraps existing keys so stored data needs no re-encryption. Verified against an AWS emulator (moto) with a real database, including migration.
  A security review found silent-fallback paths (a hard-coded test key before init; plaintext keys when `KEY_PROVIDER` was unset in a half-finished migration); both now fail closed.
- **Backup and restore (new, NFR2):** compose profile `backup`, `deploy/backup/`; verified by taking a backup, truncating `Patient` (cascade), restoring and reading patients back through the API with decrypted names.

---

## 3. How it was tested

Measured on **2026-11-30** on the merged `main` unless the row says otherwise.

| Suite | Result |
|---|---|
| Backend (Jest + Supertest, real Postgres, `--runInBand`) | **2480 pass, 106 suites, 0 fail** (run on 2026-11-30 against PostgreSQL 16; 2400 in 103 suites before the X-ray response check and the age and weight dosing were added). Coverage was last measured on 2026-10-03 (92.7% statements, 82.8% branches, 95.2% functions, 93.8% lines, at 1227 tests) and has not been measured again; CI enforces thresholds of 85/75/88/85 |
| Frontend (Vitest) | **551 pass, 50 files** (545 before the dosing work); ESLint 0 problems; production build succeeds |
| Uptime tool and TLS configuration (`node --test`) | **89 pass** |
| OCR service (pytest, engine stubbed) | **144 pass** |
| Risk engine (pytest; trains models into a temp folder) | 91 pass on 2026-10-03. **Not re-measured:** a local run on 2026-11-30 failed with a numpy `TypeError` in the first test on Python 3.14 (the project targets 3.11, and CI runs it on its own interpreter); not investigated further |
| X-ray service (pytest, includes the real network) | 59 pass, 1 skipped on 2026-10-03. Not re-measured |
| Browser tests (Playwright, real stack) | 90 pass, 0 fail on 2026-10-03 in 3.8 min (desktop and tablet projects): auth 11, doctor workflow 13, medication safety 10, receptionist 6 (real OCR), risk assessment 6, X-ray 7, roles and administration 7, accessibility 15, responsive 15. `tls.spec.js` (4 of 4) was added on 2026-11-29 and run alone with `auth.spec.js` (11 of 11), `doctor-workflow.spec.js` and `roles-admin.spec.js` (20 of 20). **The whole suite was not re-run after the predictive upgrade, nurse role and the wording change**, and there is no Playwright spec for the nurse screens |
| Load (50 concurrent doctor sessions, 10 rounds) | 2026-10-03, see below |

**Response times against the report's budgets, measured 2026-10-03** (this machine: 12 cores, Docker VM about 7.5 GB; run with no other heavy job; before the predictive upgrade, the vision OCR reader and the diagnosis model, none of which was re-measured):

| Requirement | Budget | Measured |
|---|---|---|
| Risk assessment | under 5 s | p50 0.56 s, p95 1.06 s, max 1.5 s: 500 assessments, 50 concurrent sessions, 0 refused (run with `AI_RATE_LIMIT=100000 RISK_ASSESS_MIN_INTERVAL_MS=0`) |
| Medication safety check | under 5 s (differential diagnosis class) | p95 0.58 s with 50 concurrent sessions |
| Alerts | under 2 s | p95 0.50 s |
| Patient list | under 2 s | p95 0.52 s |
| X-ray analysis | under 15 s | about 3.4 s worst case (blank map, three Grad-CAM passes) after the thread fix; 27 s before it |
| OCR | under 10 s | 6.6 to 7.7 s for a full-page scan with PaddleOCR (3 runs, no other load; earlier runs 6 to 11 s); about 4 GB resident. Not measured for the vision reader |
| 50 concurrent sessions | no errors | 50 sessions, 2550 requests, **0 errors** |
| Sign-in burst | not in the report | 50 simultaneous sign-ins: p50 3.4 s, p95 5.9 s (password hashing); a design note, not a requirement |

Not measured: any run on the real clinic hardware, and the external differential-diagnosis model (no longer the default).

### Defects the tests and reviews found on 2026-10-03 (each fixed with a regression test)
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

### Defects found in November (each fixed with a regression test)
1. FINDRISC: a defect in the blood-pressure rule, and a crash on an unknown enum value in the profile.
2. Treatment comparison: wording, the drug-fingerprint matching, and the case of a patient already at goal.
3. Uptime report: a verdict that overstated what had been shown, and a crash in the report.
4. TLS: the HSTS and `Server` header checks passed on an empty response; the first protocol probe read `openssl`'s output wrongly (a refused TLS 1.1 handshake still prints `Protocol: TLSv1.1`) and would
   have reported TLS 1.0 and 1.1 as accepted; after a container was recreated with a new address the proxy kept the old one and answered 502; the certificate script failed in Git Bash on Windows.
5. A backend test (`decisionSupport`, "validates the request") expected 400 for a well-formed condition id the library does not have, while the service deliberately answers 404; the test was stale.

### Independent reviews done on 2026-10-03 (three reviewers; findings reproduced where possible, then fixed with tests)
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

- **No 99.5% figure.** The uptime tools exist and were tested; a multi-day run has not been done (`docs/UPTIME.md`). The stack is one host with no failover.
- **TLS** was verified with a development certificate only. There is no certificate from a certificate authority, nothing renews certificates, and traffic between containers is not encrypted.
- **CI:** it ran on the six pull requests; check the Actions tab for the outcome. The Playwright suite and the load script are not part of CI.
- **The full stack has not been brought up since the November changes.** It was last brought up in full on 2026-10-08 with the `ocr` and `xray` profiles. The risk-engine and X-ray test suites and the
  load figures above were not re-measured, and the nurse screens were checked in a browser without the AI engine running.
- **Clinical content has no clinician sign-off:** guidelines (curated and the approved library), drug data, lab rules, care-gap rules and the openFDA-derived text. The knowledge base treats a drug as known
  if its name appears anywhere in it, so a drug known only as a class member gets no dose check, and the page reports it as not fully checked rather than safe.
- **Models** were trained on public datasets (women only for diabetes), not validated on local patients; the page warns for out-of-range inputs. The model scores describe patients who have the condition now,
  not a forecast. The 10-year figures (FINDRISC, PCE) and the KFRE figures are published equations applied to this clinic's records, and FINDRISC's percentage is a table lookup built on a Finnish population.
  Shadow-mode tracking and local recalibration need a clinic's own outcome data, which does not exist yet.
- **Diagnosis model:** trained on two public symptom datasets for 19 diseases; its evaluation is in `docs/diagnosis-model-evaluation.md`. It has not been tested on real patients.
- **X-ray:** the network was only exercised on synthetic images and in unit tests, never on real chest films; scores near 50% on a synthetic image are the model's own operating point, and the page does not yet say so.
- **OCR:** with the vision reader, timings and memory have not been re-measured; staff correct values on the review screen.
- **AWS KMS** is an optional deployment hardening step. It is **not used and not needed** for a local run; the project runs on the default `KEY_PROVIDER=env`. It was verified once against an AWS emulator
  (`backend/scripts/verifyKmsWithMoto.js`), never against a real account.
- **PDF text extraction** is exact in PDFium only; Acrobat was not tried.
- **Third-party images:** the sign-in page and dashboards load stock photos from Unsplash, so every visitor's browser contacts a third party (`docs/TLS.md`).
- Alert delivery is in-app only; the audit log lives in the same database as the data it audits.

## 5. Not built (and why)

Anything needing real hospital integration (HL7/FHIR). The nurse role that was listed here on 2026-10-03 has since been built (module 8). There is no ward or team concept: a nurse's access follows the
doctor link only, and only the administrator links a nurse to a doctor.

## 6. Decisions that are the owner's

Whether the local vision OCR reader's speed and memory are acceptable on the demo machine (they have not been measured; the earlier PaddleOCR figure was 6 to 11 s and about 4 GB); who clinically reviews the safety
data and the guideline library; whether and when to run the multi-day uptime measurement; and whether to obtain a real certificate for any use beyond a demonstration. (AWS KMS is out of scope: the demo
runs on the default environment key provider.)

## 7. How to reproduce every number

```bash
cd backend    && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5544/medpilot_test npx jest --runInBand --coverage
cd frontend   && npm test && npm run lint && npm run build
node --test "deploy/uptime/*.test.js" "deploy/tls-proxy/*.test.js"
cd ai-engine  && python -m pytest -q
cd ocr-service && python -m pytest -q
cd xray-service && python -m pytest -q
cd e2e && npx playwright test --project=desktop && npx playwright test --project=tablet && node load/sessions.js     # needs the stack up: see e2e/README.md
bash deploy/tls-proxy/verify-tls.sh <compose-project>                                                          # needs the TLS stack up: see docs/TLS.md
```
