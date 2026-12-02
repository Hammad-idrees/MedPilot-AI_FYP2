# MedPilot AI: demo guide

How to present the project: the story, a click-by-click script (about 15 minutes), the numbers, and the honest limits. Details behind every claim are in
`docs/IMPLEMENTATION_REPORT.md` (what was built, how, how it was tested), `docs/HANDOVER.md` and `docs/HANDOVER_SESSION2.md` (map of the code, decisions, known issues)
and `docs/RUN_LOCALLY.md` (how to run it).

## 1. The 30-second pitch

MedPilot AI is a clinical decision-support system for doctors in a hospital or clinic. A receptionist registers patients and digitises scanned lab reports; a doctor sees
flagged results and alerts, checks prescriptions against safety rules, gets risk scores with explanations, and reads chest X-rays with a heat map; administrators, lab staff,
researchers and students each get a restricted view. **Safety logic runs on the server and never says "safe" unless every check was actually made. Patient data is encrypted at
rest.** It supports the clinician; it does not replace their judgement, and it runs on synthetic data.

## 2. How it is put together

```
browser (React)  ->  nginx  ->  API (Express + Prisma)  ->  PostgreSQL (patient text encrypted AES-256-GCM)
                                   |-- risk-model service  (FastAPI: diabetes, heart, kidney models + SHAP explanations)   local
                                   |-- OCR service         (FastAPI + PaddleOCR + rule-based lab parser)                    local
                                   |-- X-ray service       (PyTorch DenseNet-121 + Grad-CAM heat map)                       local
                                   |-- openFDA / PubMed    (only a drug name or search words leave the server)
                                   `-- two Colab notebooks (diagnosis model, MedGemma X-ray reader)  <- optional, outside this repo
```

## 3. How the work happened (the story to tell)

Reference document: the *FYP Mid-I Report* (8 modules, use cases UC-01 to UC-18).

| When | What was built | Where to read |
|---|---|---|
| Start (30 Sep) | Compared the repo with the Mid-I report: what was done and what was missing for Mid-II; planned the phases | memory, `HANDOVER.md` |
| Phase 2 | Patient data: vitals, lab entry with automatic flagging by age and sex, trends, visits, duplicate-patient detection, height and BMI | `HANDOVER.md` section 1 |
| Phase 3 | Medication safety: interactions, allergies, contraindications, dosing (renal, hepatic, daily maximum), a save gate that needs a written reason for critical flags, prescription PDF | report, Module 5 |
| Phase 4 | Predictive analytics: three trained models (diabetes, heart, kidney) with explanations, guideline status, history, what-if | report, Module 4 |
| Phases 6-9 | Security (audit log, encryption, lockout, roles), alerts and follow-ups, clinical decision support (calculators, guidelines, lab patterns), literature search, guided interview, consultation note | `HANDOVER.md` |
| Phase 11 | OCR of scanned lab reports, merged from a teammate's branch, bridged into the clinical record | report, Module 1 |
| Last stretch (2-6 Oct) | Urdu/Arabic text in PDFs; X-ray heat map service; backup and restore; FDA drug-label lookup; Docker for every service; 90 browser tests; three independent reviews and the fixes they led to | report, sections 2-4 |

What makes the work credible: it was built test-first, then **tested through the real UI against the real services** (Playwright), then **reviewed by independent reviewers**, and
each review found real defects that were fixed (section 6).

## 4. Before the demo (10 minutes)

1. Start **Docker Desktop** and wait for "Engine running" (if it hangs: `docker desktop restart`).
2. From the project folder:
   ```bash
   docker compose --profile ocr --profile xray up -d
   ```
   (needs the root `.env`, see `RUN_LOCALLY.md` section 2). First start after a reboot: wait about a minute for the services to become healthy.
3. Reset to clean demo data, then restart the backend so the alerts regenerate:
   ```bash
   docker compose exec -T -e DEMO_PASSWORD='choose-one' backend node scripts/seedDemo.js --allow-production --reset
   docker compose restart backend
   ```
4. Open http://localhost:5173. Accounts (all `@demo.medpilot.local`, password = the one you chose): `doctor@`, `receptionist@`, `labadmin@`, `researcher@`, `student@`;
   administrator `admin@medpilot.local` with `SYSTEM_ADMIN_PASSWORD` from `.env`.
5. Have open: the OCR sample `ocr-service/samples/cbc report.jpg` and the X-ray sample `e2e/fixtures/synthetic-chest.jpg`.
6. Do **not** run OCR while other heavy programs are open (it needs about 4 GB for a few seconds).

## 5. The script (about 15 minutes)

Use two browser windows (or a private window) so you can swap between roles without signing out.

**A. Receptionist: registration and OCR (3 min)** `receptionist@`
1. *Register patient*: fill the form (try an Urdu name, e.g. فاطمہ بی بی). Say: duplicates are detected, CNIC and phone are validated, text is stored encrypted.
2. *Report OCR*: upload `cbc report.jpg`, link it to a patient, let it read (about 7 seconds). Show the review table: values, units, ranges, low-confidence "Verify" tags, and the amber note if a printed unit was unreadable
   ("the usual unit is shown, confirm it"). Edit one value, click save. Say: verified rows go into the **clinical record**, so flags, trends, alerts and risk scoring all see them; a value such as `>500`
   is never saved as exact, and an unreadable date is never replaced by today's date.

**B. Doctor: dashboard, alerts, patient record (3 min)** `doctor@`
1. *Dashboard*: 13 assigned patients, flags, known allergies, age groups.
2. *Alerts*: Usman Tariq has a critical glucose (520). Acknowledge it, create a follow-up from the alert, show the follow-ups tab and the overdue warnings.
3. *Patient profile* (Usman): vitals and labs tab, flagged values, trend chart. Click **Download consultation note (PDF)**. Say: the PDF handles Urdu correctly (right-to-left, digits, fonts embedded only when needed).

**C. Medication safety: the part to dwell on (4 min)**
1. Patient *Mariam Aslam* (penicillin allergy), drug *Amoxicillin 500mg*, **Run Safety Check**: a critical allergy flag; you cannot continue until you write a clinical reason (at least 5 characters). Continue to dosage review, generate, tick the two approvals, save, **Export PDF**.
2. Patient *Usman Tariq*, drug *Methotrexate 10mg*: banner **"Not Fully Checked"**, "Dose not checked: Methotrexate (no reference dose range)". Walk to the last step: the **tick box "I have checked these in another reference"** is required; saving without it is refused by the server (409), the acknowledgement is stored and printed on the PDF.
3. Type a made-up drug (*Zzzfakedrugol*): "Not checked", and the page does **not** say safe. Click **Look up the FDA label**: real manufacturer label text from openFDA, shown as reference only (never a flag, never an all-clear). Say: only the drug name leaves the server.
4. Say the key sentence: **"No flag" is never presented as "safe".** (Before the independent review, methotrexate once daily and an Urdu-script "warfarin" came back "safe"; that is fixed.)

**D. Risk analytics (2 min)** *Predictive analytics*, Usman Tariq → **Run risk assessment**
Show: model score with the guideline result beside it (ADA diabetes range), the drivers ("glucose raises it"), what the model could not judge ("not enough data"), cautions (trained on women only, value outside the training range),
the **What-if** panel (change glucose to 110 and compare), suggested actions and history.

**E. Decision support (2 min)** calculators (BMI refuses nonsense input), *Guidelines* for Mariam with pneumonia (the penicillin regimens are blocked by the safety check), the guided interview, literature search (live PubMed).

**F. X-ray (1 min)** upload `synthetic-chest.jpg`: percentage scores, heat map toggle, the note that **classifier scores are not probabilities (50% is the model's own cut-off)**, the blank-map notice, the research disclaimer.
Say: the written findings from MedGemma need the Colab notebook; without it the page runs in "classifier only" mode.

**G. Other roles (2 min)**
- `admin@`: create a user of every role, the audit log (ids and routes only, never patient names), lockout after 5 wrong passwords (the failure message is identical so accounts are not revealed).
- `researcher@`: download the de-identified dataset (no names, CNIC or phone; ages in 5-year bands).
- `student@`: only fictional demo patients, read-only.

**Security talking points:** open the database and show a patient name stored as `enc:v1:…` (the API decrypts); roles enforced on the server; audit log; rate limits; non-root containers; nightly backup and restore profile; scanned lab files encrypted too.

## 6. Numbers to quote

| Check | Result |
|---|---|
| Backend tests | 1307 pass (55 suites), coverage 92.7% statements at last measurement |
| Frontend tests | 295 pass; lint clean |
| Service tests | risk models 91, OCR 104, X-ray 59 |
| Browser tests on the real stack | **90 pass, 0 fail** (desktop + tablet) |
| Accessibility | all 15 main pages pass the axe WCAG 2.1 AA scan for serious and critical issues |
| 50 concurrent sessions | 2,550 requests, no errors; risk assessment p95 **1.06 s** (budget 5 s); alerts and patient list p95 about 0.5 s (budget 2 s) |
| X-ray | about 3.4 s worst case (budget 15 s); was 27 s before a CPU-thread fix |
| OCR | 6.6-7.7 s for a full-page scan (budget 10 s), about 4 GB of memory |

**Defects the testing and reviews found and fixed** (good to mention: it shows the process works):
a drug unknown to the rules was called "safe"; the risk service answered an error to every request with current library versions; X-ray scans took up to 27 s; the duplicate-patient check ignored Urdu names;
five forms shared input ids; 13 of 15 pages failed accessibility; scanned lab dates and bounds were guessed; scans were stored unencrypted; methotrexate once daily, rivaroxaban + clopidogrel and an Urdu-script drug were reported as safe.

## 7. Be upfront about the limits

- **The two Colab notebooks** (differential diagnosis and MedGemma X-ray reader) are **not part of this repository** and were offline: the diagnosis page reports "not configured" and the X-ray page shows scores and heat map only.
  Their addresses go in `AI_ENGINE_URL` and `XRAY_AI_URL` (`RUN_LOCALLY.md` section 4). The diagnosis model's 5 s budget has therefore not been measured.
- **No clinician has reviewed** the drug, guideline and lab-rule data; the page says so ("Draft: not yet reviewed by a clinician"). The risk models were trained on public datasets (diabetes on women only), not on local patients.
- **X-ray** was only run on a synthetic image, never on real chest films.
- **Continuous integration has never run** (the branch is not pushed yet); the deployment over HTTPS (the TLS profile) was never started.
- OCR is accurate on the sample but can misread digits: that is why every row goes through a human review screen.
- AWS KMS key storage is an optional feature that is **not used**; keys live in the `.env` file.

## 8. Likely questions

| Question | Answer |
|---|---|
| Is it safe to rely on? | No: it is a decision-support prototype on synthetic data. It is built so it says what it could not check instead of guessing. |
| What stops a doctor saving a dangerous prescription? | Critical flags need a written reason; unchecked drugs need the acknowledgement. Both are enforced on the server, so changing the browser does not bypass them (a browser test tries). |
| Where does patient data go? | Only your own database. The external AI gets age, sex, weight, allergies, conditions and the typed symptoms, never a name or ID. openFDA gets only a drug name; PubMed only search words. |
| What if a service is down? | Each feature degrades with a plain message: no risk model gives guideline results only; no heat-map service gives written findings only. |
| How was it tested? | Unit and integration tests, 90 browser tests, a 50-user load test, an accessibility scan, and independent reviews (clinical safety, security, code). |
| What is left? | Push and CI, a clinician's review of the knowledge base, real chest films, and the two notebooks' timing. |
