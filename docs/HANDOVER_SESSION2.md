# MedPilot AI: handover for the next session (written 2026-10-03)

Read this first, then `docs/HANDOVER.md` for background (the map of the code, conventions, the older known-issues list). **Where the two disagree,
this file is newer**: in `HANDOVER.md` the Unicode PDF work (4.1.1), "Docker never built", the X-ray overlay (4.1.2) and "KMS would be a new provider" are now
done (details below), and its verification table is out of date.

Branch: `feat/phase0-phase2-foundations-labs`, **37 commits ahead of `origin`, nothing pushed, no PR, CI has never run.** Working tree clean at commit `8bb10a0`.
The user asked, in order: (1) continue the remaining work in the handover, (2) read the *FYP Mid-I Report* PDF, implement what is missing for Mid-II,
(3) **test thoroughly with unit tests and the Playwright CLI after running everything**, (4) **write a report of how everything was implemented**, and mid-way
(5) use the openFDA drug-label lookup for medication safety (done). Items 3 and 4 are not finished: see section 4.

> **Update (later on 2026-10-03):** sections 4.1 items 1 to 4 are done, see `docs/IMPLEMENTATION_REPORT.md` (numbers, defects found, what is unproven) and `e2e/README.md`.
> Still open: 4.1 items 5 to 8 (TLS profile, from-scratch compose build, push and CI, independent review), 4.2 and the decisions in section 7.
> New this round: Playwright specs for X-ray, risk assessment, roles/administration, responsive, accessibility; `e2e/load/sessions.js` (50 sessions); fixes for the Urdu duplicate check,
> X-ray CPU threads (27 s to 3.4 s), risk service 500s (xgboost/shap), duplicate create-user form ids, and WCAG contrast/labels. After `seedDemo --reset` restart the backend and delete `e2e/.auth/`.

---

## 1. What was done this session (all committed)

| Commit | What | How it was checked |
|---|---|---|
| `bf4cecd`, `3f0ae55` | Dead frontend code removed; `sequelize` dropped (unused); `npm audit fix` | Both `npm audit` runs: 0 vulnerabilities; lint/build/tests re-run |
| `9dffd3a`, `74b0e3a` | **Urdu / Arabic-script text in the prescription and consultation-note PDFs** (finished the `wip/unicode-pdf-fonts` branch, which still exists unmerged and can be deleted). `utils/pdfBidi.js` now orders text with the `bidi-js` package (Unicode bidi algorithm); `utils/pdfLayout.js` draws pieces on one baseline, paginates long Urdu, drops a BOM, tags each Arabic word with `ActualText` | Rendered PDFs to PNG in a container (PyMuPDF) and looked at them; reviewed by the `code-reviewer` agent (4 HIGH found and fixed); 70 PDF tests |
| `980b31e`, `cda1b50` | **OCR container fixes**: a fresh named volume was root-owned (models could not download); then PaddleOCR ran out of memory. Default detection size is now 1024 px, container capped at 5 GB, tunable (`OCR_DET_LIMIT_SIDE`, `OCR_MEM_LIMIT`) | Real PaddleOCR on `ocr-service/samples/cbc report.jpg`: 6-11 s, about 4 GB peak; 13-14 rows read |
| `e0cb6de`, `eb855c4` | **X-ray abnormality highlighting** (Module 6 FR2): new `xray-service/` (torchxrayvision DenseNet-121 + Grad-CAM, CPU, compose profile `xray`); backend `services/xrayHeatmapService.js` + rewritten `controllers/xrayController.js` (runs MedGemma and the heat map side by side, either may be down); UI notices. Hardened after a `security-reviewer` pass (weights SHA-256 verified before unpickling, key/size checked before the body is parsed, queue limit, pixel limit, read-only container...) | 53 service tests incl. the real network; 38 backend tests; 9 frontend tests; real call through the API: 2.4 s |
| `9cdc129`, `eb855c4` | **AWS KMS key provider** (Module 8 FR6 / NFR5 / UC-18): `KEY_PROVIDER=aws-kms`, wrapped keys, encryption context, unwrapped once at start-up, server refuses to start if KMS is unreachable; `scripts/kmsWrapKeys.js` (`--generate` or `--wrap-env`, so existing data needs no re-encryption) | 39 unit tests; **end-to-end against moto (an AWS emulator) with a real database**, including migrating existing encrypted data and the fail-closed paths. The moto scenario script was in the scratchpad and is **not in the repo** (section 4) |
| `0bfa330` | **Backup and restore** (NFR2): compose profile `backup`, `deploy/backup/` | Took a backup, truncated `Patient` (cascade), restored, read patients back through the API with decrypted names |
| `dd21dc7` | **Safety defect found by the browser tests and fixed**: a made-up drug produced a green "No Safety Issues Found: appears safe". The backend now returns `unrecognised` drugs and `summary.safe=false`; the page shows "Not Fully Checked"; the prescription PDF says which drugs were not checked | Backend, frontend, PDF and Playwright tests |
| `8bb10a0` | **openFDA drug-label lookup** (requested by the user): `GET /api/medication-safety/label?drug=`, doctor only, only the drug name leaves the server, cached, shown as reference text for unrecognised drugs, never an all-clear | 41 backend tests; 7 frontend; live openFDA in the browser |
| (various) | Playwright suite in `e2e/` (auth, doctor workflow, medication safety, receptionist) | See section 3 |

Mid-I report gap analysis (done this session): the report's 8 modules were already built. The real gaps were X-ray highlighting, KMS, backup, and
measurement of the performance requirements; the first three are now built. Not built because the report lists them but they are out of scope or
undecided: a "nurse / clinical staff" role (the report lists it as a user class but no actor); PDF-only OCR upload is covered (PDF, JPG, PNG, WEBP).

## 2. State of the machine and the running stack

- **Docker Desktop is running** the compose stack: `db`, `backend`, `frontend` (:5173), `ai-engine`, `ocr-service`, `xray-service`. The `backup` profile is built but not
  running. **`taxstrat-redis` belongs to the user's other project: leave it alone.**
- The stack was started with a **throwaway env file in the session scratchpad** (`...\scratchpad\test.env`, plus `demo.env`, `e2e-env.sh`). The scratchpad is session-specific:
  **recreate it** (section 5). Demo data is seeded; the demo password is whatever was generated into `demo.env`.
- A throwaway **PostgreSQL 18 on port 5544** is running detached (data in `%TEMP%\pgdata544`; databases `medpilot_test`, `medpilot_kms`). Backend tests use `medpilot_test`.
  Start it, if gone, from PowerShell `Start-Process postgres.exe -D <dir> -p 5544` (never from a shell that waits for children; see `HANDOVER.md` section 2).
- **Memory is tight**: 15.6 GB host, Docker VM about 7.5 GB. OCR needs about 4 GB while processing. If the engine returns 500 or a container shows `Exited (137)`, it was
  OOM-killed: stop what you do not need, restart the container. Do not run the moto emulator or a second browser alongside a big OCR job.
- The sign-in limiter is 20 per 15 minutes per address. When Playwright says sign-in "did not complete", restart the backend container (`docker compose restart backend`) to reset it.

## 3. Playwright suite (`e2e/`): how it works and where it stands

Run (after the stack is up and seeded): `cd e2e && npm install && npx playwright install chromium`, set `E2E_DEMO_PASSWORD` and `E2E_ADMIN_PASSWORD`, then
`npx playwright test --project=desktop` (the `tablet` project only matches `responsive*.spec.js`). **There is no `e2e/README.md` yet.**

- `tests/fixtures.js`: `as(role)` gives an already signed-in page; sessions persist in `e2e/.auth/` (git-ignored) because Playwright restarts its worker after a failure
  and sign-in is rate limited. `freshLogin(role)` is for tests that end a session on purpose. `tests/roles.js` lists the accounts.
- Passing at last run: `auth.spec.js` 11/11 (incl. silent token refresh, logout, role-based redirects), `doctor-workflow.spec.js` 13/13, `medication-safety.spec.js` 7/7
  (allergy gate, override reason, full path to saved prescription and PDF, warfarin interaction, unrecognised drug, **live openFDA**, server-side gate bypass attempt),
  `receptionist.spec.js` 4/6 (including real PaddleOCR end to end).
- **The 2 failing receptionist tests are test bugs, not product bugs**:
  1. "a patient is registered with a height..." uses the same name and date of birth every run, so the app's duplicate-patient warning ("Create anyway") appears on reruns.
     Give the patient a unique name per run, as the Urdu test already does.
  2. "an Urdu name travels..." clicks `getByRole("button", { name: new RegExp(urdu) })` and matches patients left by earlier runs. Match the full unique name (`full`).
  The Urdu test's later steps (diagnosis saved through the API, consultation-note download, `NotoNaskhArabic` embedded, `ActualText` present) have **not yet run to the end**.
- Gotchas: in Git Bash set `MSYS_NO_PATHCONV=1` (paths like `/doctor/alerts` get rewritten); the shell tooling collapses backslashes in heredocs and `sed`, so put regexes in files
  written with the Write/Edit tools; `expect(...).toBeVisible()` on a text that appears twice is a strict-mode error, use `{ exact: true }` or a role.

## 4. Everything left, in priority order

### 4.1 Testing (the user's explicit request)

1. Fix the 2 receptionist tests above and get that file green.
2. **Write the missing specs** (pages and labels are in section 6):
   - Risk assessment: pick a patient, run it against the real model service, see results; what-if panel; assessment history; the per-patient throttle message.
   - X-ray: upload `e2e/fixtures/synthetic-chest.jpg` (committed), see the heat map toggle, scores as percentages, the notices and disclaimer; a synthetic image gives a *blank* map
     (all findings near 50%), which the page must say; save to the patient record. MedGemma (`XRAY_AI_URL`) and the diagnosis service (`AI_ENGINE_URL`) are **not configured** in this stack, so
     the page runs in "classifier only" mode and the diagnosis page cannot be exercised end to end.
   - Admin / lab admin / researcher / student: audit log viewer (no patient content in it), create/edit/delete a user of each role, de-identified research export, student sees only demo patients.
   - Responsive (`tests/responsive.spec.js`, runs under the `tablet` project, 768 px): no horizontal overflow on the main pages; the doctor navigation wraps to three rows at 1024 px.
   - Accessibility with `@axe-core/playwright` (already in `e2e/package.json`): key pages, report serious/critical violations.
   - Alert-to-follow-up flows are covered; calculators for a child / pregnant woman and guideline plans for special populations are not (the demo data has no child).
3. **Performance requirements from the report, measured**: OCR under 10 s (measured 6-11 s: borderline, see 4.2), differential diagnosis and risk assessment under 5 s, alerts under 2 s, X-ray under
   15 s (measured 2.4 s), 50 concurrent sessions. Only OCR and X-ray were measured. Use a load tool (k6 or autocannon) against login + a few read endpoints; raise `LOGIN_RATE_LIMIT`/`API_RATE_LIMIT` for the run.
4. **Run every suite once, together, from a clean state**, and record the numbers: backend `npx jest --runInBand` (last: **1224 pass, 52 suites**, needs `TEST_DATABASE_URL`);
   frontend `npm test && npm run lint && npm run build` (last full run before this session's later changes: 225 pass; only subsets were re-run since, **re-run the full suite**);
   `ai-engine` and `ocr-service` pytest (**not re-run this session**); `xray-service` pytest in the container (53 pass; command in `xray-service/README.md`); backend coverage thresholds (`package.json`, not re-checked).
5. **TLS profile never started** (`sh deploy/make-dev-cert.sh && docker compose --profile tls up`, with `TRUST_PROXY=2`, `CLIENT_URL=https://localhost`); the report requires HTTPS.
6. A **from-scratch `docker compose --profile ocr --profile xray --profile backup up --build`** on a clean checkout, to prove the documented commands work (everything so far was built incrementally).
7. **Push and open the PR**, then get CI green. The workflow now also has an `xray-service` job and `docker compose config` checks for the `xray` and `backup` profiles; none has run. The xray job downloads PyTorch.
8. Independent review of what has not had one: the medication-safety "unrecognised drug" change, the openFDA service/route, the OCR changes, the e2e fixtures. (`code-reviewer` covered the PDF work; `security-reviewer` covered X-ray and KMS.)

### 4.2 Hardening still open

- **OCR memory and time**: about 4 GB and 6-11 s per full-page scan on CPU; the report's budget is 10 s. A Docker VM with under about 6 GB free fails. Options: smaller default,
  a queue so only one scan runs at once (the service already serialises with a lock; the memory is Paddle's), or a lighter model. A real fix needs a decision.
- **KMS**: the moto end-to-end script (`kms_e2e.js`, was in the scratchpad) should be put in the repo (for example `backend/scripts/verifyKmsWithMoto.md` or a test gated on an env var). The unit tests' fake KMS
  compares the encryption context with `JSON.stringify` (key order dependent). Not tried against a real AWS account. Compose still passes static AWS keys; prefer a role.
- **xray-service**: weights verification is trust-on-first-use (the hash was read from the image that was built); no hashed lock file; no TLS between backend and service (documented); MedGemma's `heatmap`/`pathology_scores`
  were forwarded without validation until 2026-11-30; `backend/services/xrayWrittenCheck.js` now checks them (PNG or JPEG data URL of bounded size; scores 0 to 100 under plain names) and drops a failing part with a warning.
- **Safety logic**: the "unrecognised drug" check treats a drug as known if its name appears anywhere in the knowledge base (an interaction pair, class, allergy list, contraindication or dose table).
  A drug known only as a class member still gets no dose check. The knowledge base is unreviewed by a clinician (`HANDOVER.md` 6.3), and the openFDA text is US labelling.
- **PDF extraction**: `ActualText` gives correct copy/search in PDFium (Chrome/Edge); MuPDF and Poppler reverse the letters; Acrobat was not tried. Documented in the header of `utils/pdfLayout.js`.
- Items already listed in `HANDOVER.md` 4.3, 4.4 and 6 still stand (clinical review, encryption of OCR files, audit log in the same database, alert delivery, ownership failures answering 400, and so on).

### 4.3 Documents still to write

- **The report the user asked for: "how everything was implemented"** (not started). Suggested contents: per Mid-I module, what was built, how, where (use the feature-to-code table in `HANDOVER.md` section 3),
  how it was tested (numbers from 4.1.4), what is unproven; the architecture with the new services (`xray-service`, `backup`, KMS); the safety principles; the defects the tests and reviews found
  (this session: the "appears safe" bug, bidi ordering and number reversal, the X-ray blank map, KMS silent-fallback paths, OCR memory); the limits and open decisions. The ER diagram and sequence-diagram changes
  needed for the Mid-II report are listed in `HANDOVER.md` 4.3. Publish it as a doc/artifact if the user wants to share it.
- `e2e/README.md` (how to run, the env variables, the fixtures/session design, the gotchas in section 3).
- Update `docs/HANDOVER.md` (or replace it with a merge of both files): the Unicode, Docker, X-ray and KMS items, the verification table, section 4.1.

## 5. Recreating the working environment in a new session

```bash
# secrets for a throwaway local stack (never commit them)
node -e "const c=require('crypto'),b=n=>c.randomBytes(n);console.log(['POSTGRES_PASSWORD='+b(18).toString('base64url'),'JWT_SECRET='+b(48).toString('base64url'),'DATA_ENCRYPTION_KEYS=v1:'+b(32).toString('base64'),'BLIND_INDEX_KEY='+b(32).toString('base64'),'SYSTEM_ADMIN_PASSWORD=Adm1n-'+b(12).toString('base64url'),'ENGINE_API_KEY='+b(32).toString('base64url'),'OCR_API_KEY='+b(32).toString('base64url'),'XRAY_API_KEY='+b(32).toString('base64url'),'XRAY_HEATMAP_URL=http://xray-service:8003'].join('\n'))" > test.env   # keep it outside the repo
docker compose --env-file test.env --profile ocr --profile xray up -d --build
# demo data (the container runs in production mode, so it needs --allow-production)
docker compose --env-file test.env exec -T -e DEMO_PASSWORD='<choose one>' backend node scripts/seedDemo.js --allow-production
# browser tests
cd e2e && npm install && npx playwright install chromium
E2E_DEMO_PASSWORD='<same>' E2E_ADMIN_PASSWORD='<SYSTEM_ADMIN_PASSWORD from test.env>' npx playwright test --project=desktop
# backend tests need the throwaway Postgres on 5544 (see section 2) and:  TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5544/medpilot_test npx jest --runInBand
```

Re-seeding with `--reset` rebuilds the demo patients and invalidates the saved sessions in `e2e/.auth/` (delete that folder). The doctor is `doctor@demo.medpilot.local` (Dr. Sara Ahmed, 13 patients);
seed patients used by tests: Usman Tariq (glucose 520, critical alert), Mariam Aslam (penicillin allergy), Bilal Ahmed (warfarin), Hamza Raza (troponin alert), Muhammad Imran (CKD).

## 6. UI facts the specs rely on

Login: labels "Email address" / "Password", button "Sign In"; the page shows "Welcome back" until the app has navigated. Doctor home `/dashboard/doctor`. Alerts `/doctor/alerts`: buttons
"Acknowledge alert for <name>", "Create follow-up for <name>" (an inline form, label "What needs to happen", button "Save follow-up"), "Resolve alert for <name>". Medication safety `/doctor/medication-safety`:
first `<select>` is the patient ("Mariam Aslam — ID #9"), placeholders "Type drug name or disease…" and "e.g. 500mg", "Add to Prescription", "Run Safety Check", "Override" + reason box (5+ characters) + "Confirm",
"Continue to Dosage Review", "Generate Prescription", two confirmation checkboxes, "Save to Patient Record", "Export PDF". Predictive analytics `/doctor/predictive-analytics`: click a patient, "Run risk assessment".
X-ray `/doctor/xray-analysis`. Patient profile `/doctor/patient-profile`: click a patient, tab "Vitals & Labs", button "Download consultation note (PDF)" (needs a saved diagnosis, visit or prescription).
Receptionist: `/receptionist/patients/create` (labels end in `*`, button "Create patient"), `/receptionist/patients/assign`, `/receptionist/ocr` (the file input starts processing as soon as a patient is linked).
Selects are found with `getByRole("combobox", { name })`, not `getByLabel`.

## 7. Decisions that are still the user's

Whether the OCR memory footprint is acceptable for the demo machine; whether to run the optional KMS provider in the demo (it needs an AWS account); who clinically reviews the safety data and the openFDA-derived text;
whether to push the branch as one PR or split it (37 commits); everything in `HANDOVER.md` section 7.

---

## 8. The FDA drug-label lookup (openFDA), in full

**Why.** The browser tests showed that a drug MedPilot's rules had never heard of produced no flags and a green "appears safe". Fixing that (section 9.1) meant saying "not checked"; the user then asked for a
web-based source to check such drugs. A search-engine LLM (Perplexity or similar) was rejected as the basis for a clinical check (paid, non-deterministic, can invent); the **openFDA drug-label API**
(`https://api.fda.gov/drug/label.json`, free, no key needed) gives the manufacturer's real label text with a citation. NLM's old RxNav interaction API was discontinued in 2024, so it was not used.

**What exists.**

| Piece | File |
|---|---|
| Pure parsing and the name rule | `backend/utils/openFda.js` (`normalizeDrugName`, `buildLabelQuery`, `parseLabelResponse`) |
| Service (cache, timeout, error mapping) | `backend/services/drugLabelService.js` |
| Route / controller / validator | `GET /api/medication-safety/label?drug=` in `routes/medicationSafetyRoutes.js`, `controllers/medicationSafetyController.js` (`drugLabel`), `validators/medicationSafetyValidators.js` (`drugLabelValidator`) |
| UI | `frontend/src/pages/doctor/medicationSafety/components/DrugLabelLookup.jsx`, used by `Step2_SafetyCheck.jsx` under "Not Fully Checked" |
| Docs | `backend/docs/api-routes.md` (the endpoint and the `unrecognised` field), `backend/.env.example` (`OPENFDA_API_KEY`), `docker-compose.yml` (passes `OPENFDA_API_KEY`) |
| Tests | `backend/tests/drugLabel.test.js` (parser, name rule, service, cache, errors), `drugLabel.integration.test.js` (role gate, validation, audit log), `frontend/.../drugLabelLookup.test.jsx`, `e2e/tests/medication-safety.spec.js` (2 live-openFDA tests) |

**Behaviour to keep.** Doctor only; counted by the AI rate limiter (30 a minute). **Only the drug name leaves the server**: never a patient id, name, allergy or condition; the audit log records the route, not the
query (tested). It is **on request** (nothing is fetched until the doctor clicks "Look up the FDA label for X") and only offered for drugs in `unrecognised`. The name must be 2 to 60 characters of letters, digits, spaces and `. ' - / +`,
and the search is a quoted phrase over generic, brand and substance names. Sections shown (each cut to 2000 characters): boxed warning, contraindications, drug interactions, warnings and precautions. Label text is rendered
as plain text, never HTML. The DailyMed link is built only from a validated set id. Cached 24 h (no match: 1 h); a 404 from openFDA means "no label"; other failures are 502/503/504 with a plain message and are not cached.
The result is **reference text, never a flag and never an all-clear**: the drug stays "unchecked", and the label is US labelling that does not consider the patient.

**Not done / ideas.**
- Offered only for unrecognised drugs. Offering "FDA label" next to *every* drug on the safety step is a small change in `Step2_SafetyCheck.jsx`.
- The label text is not matched against the patient's allergies or conditions automatically (this can be done after the lookup without sending patient data anywhere).
- The lookup result is not stored with the prescription or printed in the PDF (the PDF lists only that the drug was not checked).
- Not exercised: openFDA rate limiting (HTTP 429) and outage in the real browser. Do it with Playwright `page.route` (section 10), not by hammering the real service.
- Names spelled differently from US generic names (for example "paracetamol" is "acetaminophen" in the US) may return no label.

## 9. Issues found during this session

### 9.1 Found and fixed (each has a regression test)

| # | Issue | Found by | Fixed in |
|---|---|---|---|
| 1 | **A drug unknown to the safety rules was shown as "No Safety Issues Found: appears safe"** (page and PDF). Now `unrecognised` + `summary.safe=false` + "Not Fully Checked" + "Not checked" in the PDF | Playwright (made-up drug) | `dd21dc7` |
| 2 | Urdu in PDFs: dotted letters mapped to the wrong characters when copied or searched (hah and khah share a glyph); fixed with `ActualText` per word. MuPDF/Poppler still reverse the letters (documented) | Extracting text from rendered PDFs with three tools | `9dffd3a` |
| 3 | Urdu in PDFs: values sat at the right margin away from their labels, baselines differed, rows were uneven, an ASCII comma and brackets were in the wrong place, **Arabic-Indic digits were reversed (48 printed as 84)** | Reading rendered PNGs of the PDFs | `9dffd3a` |
| 4 | Urdu in PDFs: hand-written bidi ordering was wrong for numbers with `.` `/` `:` between digits and for English-prefixed paragraphs with Urdu phrases split by digits; long Urdu text ran off the page; a BOM turned Latin text right to left; a lone joiner embedded a font | `code-reviewer` agent, each reproduced | `74b0e3a` (now uses `bidi-js`) |
| 5 | OCR container: a fresh volume was root-owned so PaddleOCR could not download its models | First Docker build and run | `980b31e` |
| 6 | OCR container: **killed for running out of memory on a full-page scan** (over 6 GB at the old 1600 px detection size), taking Docker's engine down with it | Playwright run and `docker stats` | `cda1b50` |
| 7 | X-ray: the top-scoring finding often has no Grad-CAM evidence, giving a blank overlay; it now falls back to the next findings and says when the map is blank | Looking at the real overlay image | `e0cb6de` |
| 8 | X-ray backend: a raw network error (`fetch failed`) could reach the doctor in a warning | A test written for it | `e0cb6de` |
| 9 | X-ray service (security review): weights unpickled with no integrity check; key and size checked only after the upload was parsed; inference blocked the event loop; oversized images decoded before refusal; API docs exposed; key strength not enforced; container not hardened; the module name `model` collided with torchxrayvision's own package | `security-reviewer` agent; a failing import | `eb855c4` |
| 10 | KMS (security review): `getKeyProvider()` could fall back to the hard-coded test key before init; a half-finished migration (KMS settings present, `KEY_PROVIDER` unset) ran on plaintext keys; a default parameter made the provider read `process.env.KMS_DEPLOYMENT` instead of its own env; some permanent AWS errors were retried | `security-reviewer` agent; a failing test | `eb855c4` |
| 11 | Unused code: `usePatientMedications` (called a missing endpoint), `PaStepIndicator`, the `sequelize` dependency; 14 npm advisories | The old handover list; `npm audit` | `bf4cecd`, `3f0ae55` |
| 12 | The old handover said token refresh, logout and role redirects were never exercised in a browser | Playwright | verified (11 tests) |

### 9.2 Found and NOT yet fixed or decided

1. **OCR misread a unit**: on `cbc report.jpg` the haemoglobin row came back with unit `"P/6"` (should be g/dL). The staff review screen lets a person correct it, but check whether `utils/ocrLabMapping.js` accepts or drops
   a result with an unreadable unit, and whether the OCR parser should prefer the catalogue's unit when the printed one is not a known unit. At 1024 px one extra spurious row (`WBC=1`) also appeared that the 1280 run did not have.
2. **X-ray scores near 50% on a synthetic image** are not a bug: torchxrayvision's calibrated outputs are 0.5 at each finding's operating point. But the page colours 30 to 60% as "Moderate" and shows bars for "scores": add a short
   explanatory line (0.5 is the model's own threshold) and consider not colouring. Real chest films were not tried; the DenseNet was only run on synthetic images and in unit tests.
3. **OCR memory and speed** (section 4.2): about 4 GB and 6 to 11 s, borderline against the 10 s requirement.
4. **PDFium returns Urdu words in screen order** (left to right) on copy; MuPDF/Poppler reverse the letters. Documented, not solvable from the generator's side.
5. **`50%` next to Urdu text prints as `%50`** (the Unicode bidi algorithm's rule; Chrome does the same). Accepted; not mentioned in user-facing docs.
6. The "known drug" test matches a name anywhere in the knowledge base, so a drug known only as a class member (no dose entry) gets no dose check but is not listed as unchecked.
7. **Test harness**: the e2e specs are not idempotent against a database that has been used (alerts already acknowledged, duplicate-patient warnings); there is no `prepare` script that reseeds and clears `.auth/`.
   The compose file does not pass `LOGIN_RATE_LIMIT`, `API_RATE_LIMIT` or `AI_RATE_LIMIT` through, which the load test (section 4.1.3) will need.
8. `HANDOVER.md` section 6.4 still says prescription PDFs print non-Latin text as `?` (no longer true for Arabic-script text) and that Docker images were never built.

## 10. Further testing through the Playwright CLI

Write these as specs in `e2e/tests/` (the harness is in section 3). Run one file with `npx playwright test <file> --project=desktop --reporter=list`; add `--headed` to watch, `--trace on` to record,
`npx playwright show-trace test-results/<folder>/trace.zip` to inspect a failure, and `npx playwright test --ui` to debug interactively. On a failure Playwright also writes `error-context.md` (a page snapshot) and a screenshot.

**Medication safety and the FDA lookup (extend `medication-safety.spec.js`)**
- Simulate openFDA being down, slow and rate limited with `page.route("**/medication-safety/label**", ...)` returning 502, 504 and 503: the page must show the alert "...still unchecked" and offer a retry; the drug must still read as not checked.
- Route a label whose text contains `<img src=x onerror=...>`: no script runs and no image appears.
- A prescription with both a known flagged drug and an unknown drug: the critical banner stays, the unknown drug is still listed, and lookup buttons appear for the unknown drug only.
- Save a prescription that contains an unrecognised drug, download its PDF through the UI and check it says "Not checked (not in the safety knowledge base): ..." (decode with the technique in `backend/tests/helpers/pdfText.js`).
- The pregnant, hepatic and manual-GFR paths on the dosage step, including the "GFR much higher than the lab value needs a reason" flag.
- Brand names (Brufen, Augmentin, Panadol) are recognised and not reported as unchecked.

**X-ray (new spec)**: upload the synthetic chest; the heat map toggle is enabled and shows the overlay image; scores are percentages sorted high to low; the blank-map notice; the research disclaimer; warnings when the heat-map service is stopped
(`docker compose stop xray-service`, or `page.route("**/xray/analyze", ...)`); file type and size refusals (a text file, a 20 MB file); doctor-only access; saving to the patient record.

**Risk assessment (new spec)**: run it for Usman Tariq (glucose 520) and for a patient with sparse data (expect "insufficient data", not a number); the guideline status next to the model score; what-if scenarios; the throttle and the stored-assessment cap messages;
the follow-up button on a result.

**Roles and administration (new spec)**: the audit log viewer shows rows for the actions the tests took and **no patient content** (search the page text for a patient's name); create, edit and delete a user of every role; the role dropdown includes LAB_ADMIN, RESEARCHER and STUDENT;
the research export is de-identified (no name, CNIC or phone in the downloaded file); the student sees only demo patients and has no write controls; lockout after 5 wrong passwords for a dedicated throwaway account (so the demo accounts are not locked).

**Cross-cutting checks**
- Screenshots at 320, 768, 1024 and 1440 px for login, doctor home, medication safety, X-ray results and the receptionist OCR page (`page.screenshot`, or `toHaveScreenshot`).
- No horizontal scroll at 768 and 375 px (`document.documentElement.scrollWidth <= innerWidth`) on every main page; the tablet project in `playwright.config.js` already runs `responsive*.spec.js`.
- A keyboard-only walk through login, alerts (acknowledge) and the medication safety flow; visible focus; the Override box reachable by Tab.
- An axe scan of the same pages (`@axe-core/playwright` is installed): fail on serious and critical, list the moderate ones.
- Reduced motion: `await page.emulateMedia({ reducedMotion: "reduce" })` and confirm the dashboard carousel and animations stop.
- Two tabs, one session: sign out in one, the other must go to the login page on its next request.
- Download checks for every PDF (prescription, consultation note): starts with `%PDF-`, size above a floor, and for Urdu names contains `NotoNaskhArabic`; for Latin-only documents contains **no** Noto font (the invariant the PDF code promises).
- Token lifetime: set `ACCESS_TOKEN_TTL_SECONDS=15` on the backend for a run and watch pages keep working across several refreshes.
- Console and network hygiene on every page: no `console.error` and no failed request except those a test causes on purpose (`page.on("console")`, `page.on("requestfailed")`).

**Backend and service tests still to run or add (not Playwright)**: `ai-engine` and `ocr-service` pytest (not re-run this session); the moto scenario for `scripts/kmsWrapKeys.js --wrap-env` (section 4.2);
a load test for the 50-session requirement; the TLS profile; and as the final gate `seedDemo.js --reset` followed by the whole Playwright suite from a clean database.
