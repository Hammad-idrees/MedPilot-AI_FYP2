## MedPilot AI Backend – Implemented API Routes (So Far)

This file is an up-to-date snapshot of all backend routes currently wired in `app.js`, including request bodies and role requirements.

### Base URL

- Local dev base: `/api`

### Auth

#### `POST /api/auth/login`

- **Auth**: Public
- **Body (JSON)**:
  - `email` (string, required, valid email)
  - `password` (string, required)
- **Success**: `200 OK`
  - `{ message: "Login successful", token: "<access JWT, 15 min>", refreshToken: "<opaque, 12 h sliding>", user: { ... } }`
- **Errors**
  - `400` validation: `{ message: "Validation failed", errors: [{ field, message }] }`
  - `401` invalid credentials: `{ message: "Invalid email or password" }`. The same answer is given for an unknown email, a wrong
    password and a locked account (after 5 wrong passwords the account is locked for 15 minutes).
  - `429` too many attempts from this address.

#### `POST /api/auth/refresh`

- **Auth**: Public (the refresh token is the credential)
- **Body**: `{ refreshToken }`
- **Success**: `200 OK` `{ token, refreshToken }`. The refresh token is rotated: the old one stops working.
- **Errors**: `401` unknown, expired or revoked token. Presenting an already-rotated token revokes the whole session.

#### `POST /api/auth/logout`

- **Auth**: Public and idempotent. Body `{ refreshToken }` and/or a `Bearer` access token identify the session to revoke.
- **Success**: `200 OK` `{ message: "Signed out" }` (also for unknown tokens)

#### `POST /api/auth/admin/create-staff`

- **Auth**: `Bearer <JWT>`, **Role**: `SYSTEM_ADMIN`
- **Body**: same fields as create-receptionist plus `role`: `LAB_ADMIN` | `RESEARCHER` | `STUDENT`
- **Success**: `201 Created` `{ message, user }`. **Errors**: `400`, `403`, `409` (email exists)

#### `POST /api/auth/admin/create-doctor`

- **Auth**: `Bearer <JWT>`
- **Role**: `SYSTEM_ADMIN`
- **Body (JSON)**:
  - `fullName` (string, required)
  - `email` (string, required, valid email)
  - `password` (string, required, min 8 chars)
  - `phoneNumber` (string, required)
  - `hospital` (string, required)
  - `specialization` (string, required)
  - `licenceNumber` (string, required, unique)
- **Success**: `201 Created`
  - `{ message: "Doctor account created successfully", user }`
- **Errors**
  - `400` validation: `{ message: "Validation failed", errors: [...] }`
  - `401` not signed in: `{ message: "Authentication required" }`; `403` not admin: `{ message: "System admin access required" }`
  - `409` email exists: `{ message: "An account with this email already exists" }`

#### `POST /api/auth/admin/create-receptionist`

- **Auth**: `Bearer <JWT>`
- **Role**: `SYSTEM_ADMIN`
- **Body (JSON)**:
  - `fullName` (string, required)
  - `email` (string, required, valid email)
  - `password` (string, required, min 8 chars)
  - `phoneNumber` (string, required)
  - `hospital` (string, required)
- **Success**: `201 Created`
  - `{ message: "Receptionist account created successfully", user }`
- **Errors**
  - `400` validation: `{ message: "Validation failed", errors: [...] }`
  - `401` not signed in: `{ message: "Authentication required" }`; `403` not admin: `{ message: "System admin access required" }`
  - `409` email exists: `{ message: "An account with this email already exists" }`

### Decision support (Doctor)

All routes need `Bearer <JWT>` and role `DOCTOR`, and are rule-based (no AI service is called, so they sit outside the AI rate limit). Patient routes need the
patient to be assigned to the doctor (`403` otherwise). **The guideline and lab-pattern content is curated from the cited public guidelines and has not been
clinically reviewed**; every response carries `reviewStatus` saying so.

- `GET /api/decision-support/calculators` returns `{ calculators: [{ id, name, description, inputs: [{ name, label, type: number|boolean|choice, unit, min, max, options, required }] }] }`.
  Calculators: `bmi`, `egfr` (CKD-EPI 2021), `cockcroft-gault`, `curb65`, `cha2ds2vasc`, `ascvd-10yr` (Pooled Cohort Equations, ages 40-79).
- `POST /api/decision-support/calculators/:id` body `{ inputs: {...} }` returns `{ result: { id, name, value, unit, category, interpretation, details, basis, notes[] } }`.
  `400` names the field that is missing or out of range (`Height must be between 50 and 260 cm`).
- `GET /api/decision-support/patients/:patientId/calculator-inputs` returns `{ inputs, provenance, hints, note }`: values from the record (age, sex, weight, height, BP, creatinine,
  cholesterol, HDL, BUN) with where each came from, and `hints` (diabetes, hypertension, heart failure, stroke/TIA, vascular disease) read from the free-text conditions for the doctor to confirm. No name is returned.
- `GET /api/decision-support/interviews` returns `{ interviews: [{ id, complaint, summary, questionCount }] }`: the guided clinical interview, one question tree per complaint
  (`chest-pain`, `shortness-of-breath`, `fever`, `abdominal-pain`, `headache`, `diabetes-symptoms`, `urinary-symptoms`, `back-pain`).
- `GET /api/decision-support/interviews/:id` returns `{ interview: { id, complaint, summary, sources, durationQuestion, questions: [{ id, text, type: yesno|choice|multi|number, options, unit, min, max, showIf }], reviewStatus } }`.
  The red-flag rules stay on the server.
- `POST /api/decision-support/interviews/:id/summary` body `{ answers: { <questionId>: "yes"|"no"|"<option>"|["<option>"]|<number> } }` (every question may be skipped) returns
  `{ summary: { chiefComplaint, symptoms[], symptomsText, notes, redFlags: [{ id, level: emergency|urgent, message }], hasEmergency, answered, totalQuestions, reviewStatus } }`.
  `chiefComplaint`, `symptomsText` and `notes` are in the shape the diagnosis form takes. Answers are checked against their question (`400` names it); answers to questions
  that were not shown are ignored. Red flags are prompts to follow the emergency pathway, not a diagnosis. Answers are never written to the audit log.
- `GET /api/decision-support/guidelines` returns `{ guidelines: [{ id, name, category, summary }], reviewStatus }`.
- `POST /api/decision-support/patients/:patientId/treatment-plan` body `{ conditionId }` or `{ diagnosis }` (2-200 characters), plus optional `isPregnant` (boolean) and
  `hepaticStatus` (`Normal`, `Mild impairment`, `Moderate impairment`, `Severe impairment`), which are passed to the safety check. Returns `{ plan }`:
  - matched: `{ matched: true, match: { by, matchedAlias }, otherMatches, guideline: { id, name, summary, nonDrug, monitoring, redFlags, followUp, relatedCalculators, sources }, patientContext: { age, sex, allergies, chronicDiseases, currentMedications, renal }, regimens: [{ id, label, line, when, drugs, cautions, status: clear|caution|blocked, safety: { summary, flags } }], reviewStatus, disclaimer }`.
    Every regimen is run through the same safety check as a prescription (allergies, interactions, duplicates, contraindications, renal and daily-maximum dosing). Blocked regimens are kept and marked, so the doctor sees why.
    `pregnancy: { askable, status }` says whether pregnancy should be asked (women aged 12-50) and what was given; `assumptions[]` lists what the check assumed because nothing was said (pregnancy status, normal liver function).
  - not matched: `{ matched: false, message, available, reviewStatus }` with `200`: the data set is small on purpose and the answer is "no curated guideline", never a guess. Near-misses such as pulmonary hypertension, diabetes insipidus, type 1 diabetes, malignant hypertension or pyelonephritis are excluded, and a negated or ruled-out mention ("no hypertension", "r/o pneumonia") does not match.
  - withheld: `{ matched: false, withheld: { code, guideline }, message, available, ... }` when the patient is outside the people the guideline was written for: `UNDER_AGE` (every guideline is for adults, 18 and over), `SEX` (cystitis is for women) or `PREGNANT` (diabetes, hypertension, lipid and cystitis guidelines). A child's dose is not an adult dose divided down, so nothing is adapted.
- `POST /api/decision-support/patients/:patientId/treatment-comparison` body `{ conditionId }` (only `type2-diabetes`, `hypertension` or `dyslipidaemia`; anything else is `400`), plus optional
  `isPregnant` (boolean). Doctor, assigned adult patient (`403`, `400` under 18, `404`, `401`). **Read-only: no AI call, nothing saved, no alert.** Shows each regimen of the guideline side by side:
  the **average** effect from published trials (`data/treatmentEffects.js`), where the patient's newest HbA1c, blood pressure or LDL would end up if that average held, whether the goal (HbA1c under 7%,
  blood pressure under 130/80) would be reached, and the regimen's safety status from the same check the treatment plan uses.
  - matched: `{ matched: true, guidelineId, guidelineName, measure: "hba1c"|"bp"|"ldl", goal: { text }, baseline: { value | systolic+diastolic, unit, date, label, ageDays, stale, staleNote } | null,
    missing: [{ name, label, where }], items: [...], notes, disclaimer, reviewStatus, asOf }`. A baseline is the newest recorded value, never typed or estimated; one that is missing or implausible
    (HbA1c outside 3 to 20, systolic 60 to 300 with diastolic 30 to 200, LDL 20 to 600 mg/dL) is listed in `missing` and nothing is projected. One older than 365 days is `stale` but used.
  - each item: `{ regimenId, label, drugs, estimate: { basis, approximate, source: { name, url, population, verification }, caveats } | null, unknownReason, expectedChange, projected, goal: { status, text },
    eventReduction, notes, safety: { status, flags } }`. `goal.status` describes the **average**, not the patient: `reaches` (the average is under goal; with a published interval, across all of it), `straddles` (the interval
    of the average straddles the goal), `misses`, `unknown` (no baseline, no estimate, or the average was withheld, see below) or `not_assessed` (LDL has no goal line here).
    `assumptions[]` says the starting value is taken as the patient's level without these drugs. **A projection is withheld** (`projected: null`, `goal.status: unknown`, the reason in `goal.text` and
    `notes`) when the patient already takes a drug of the regimen (matched by drug name, from the record's current medicines), when the baseline is already at goal (HbA1c under 7%, blood
    pressure under 130/80), or when the projected value would be implausible (HbA1c under 4.5, pressure under 90/50). A baseline with no usable date, or a date in the future, is treated as missing. `eventReduction` is a **relative** reduction in major cardiovascular
    events from trials (0.91 per 5 mmHg lower systolic pressure, BPLTTC 2021; 0.78 per 1 mmol/L lower LDL, CTT 2010), not this patient's absolute risk; it is left out when the projected systolic
    pressure is below 110 mmHg. `eventReduction.isLowerBound` is true for "at least 50%" statins.
  - **Only numbers read in a cited source are in the data file.** The two-drug blood pressure start has no estimate (`estimate: null`, `unknownReason`) because no combination value could be verified; so does
    any regimen added to the guideline library later, **and any regimen that keeps a verified id but has different drugs or doses** (each estimate records the exact drugs it was measured on, `verifiedFor`).
    LDL figures are the guideline's definition of statin intensity, not a trial result (`estimate.isBand`), and each LDL card says so. All sources were read through a summarising tool, not as page images (each source's `verification` says so).
  - withheld: `{ matched: false, withheld: { code, guideline }, message, reviewStatus }` with `200` when the guideline does not apply to the patient (for example `PREGNANT`), as in the treatment plan.
- `GET /api/decision-support/patients/:patientId/lab-interpretation` returns `{ patientId, resultCount, patterns: [{ id, title, urgency: urgent|soon|routine, findings: [{ testCode, testName, value, unit, flag, reportDate, stale }], suggestedTests, rationale, basis }], reviewStatus, disclaimer }`,
  most urgent first. Only the newest result per test is considered (the later entry wins on the same date); results older than 90 days are marked `stale`. A pattern with a recent critical-flagged result is always `urgent`; a pattern resting only on results older than 90 days is never `urgent` (`onlyOlderResults: true`). Paired results (haemoglobin with MCV) are only combined when reported within 14 days of each other.

`POST /api/clinical-support/diagnosis` now also returns `explainability: { method, inputsSent, inputsEmpty, notSent, recordedButNotSent, limitations }`
(what the external model was given and what it was not), and the patient data sent to the model is limited to age, sex, weight, allergies and chronic conditions.

### Alerts and follow-ups (Doctor)

All routes need `Bearer <JWT>` and role `DOCTOR`; everything is scoped to the signed-in doctor (someone else's alert or follow-up is a `404`).

Alerts are created by the system, never by the API: a **critical lab value** (`CRITICAL`), a prescription saved with an **overridden critical drug flag**
(`WARNING`), a **high-risk assessment** per high condition (`WARNING`) and an **overdue follow-up** (`WARNING`, hourly job). They go to the patient's assigned
doctor; for an unassigned patient they wait with no recipient and move to the doctor on assignment (and move again on reassignment).
One open, unacknowledged alert exists per patient + type + subject (test, drug flag, condition): repeats raise `occurrences` instead of adding rows. After
acknowledgement a new occurrence raises a fresh alert. A patient with 30 unacknowledged alerts gets no further non-critical ones.

- `GET /api/doctor/alerts?status=open|all&limit=` returns `{ alerts: [{ id, type, severity, patientId, patient: { id, fullName }, message, occurrences, lastRaisedAt, createdAt, acknowledgedAt, resolvedAt }], unreadCount }`,
  unacknowledged first, then by severity.
- `GET /api/doctor/alerts/unread-count` returns `{ unreadCount }` (the UI polls it every 30 s).
- `POST /api/doctor/alerts/:id/acknowledge`, `POST /api/doctor/alerts/:id/resolve` return `{ alert }` (resolving also acknowledges).
- `GET /api/doctor/follow-ups?status=OPEN|DONE|CANCELLED|ALL` returns `{ followUps: [{ id, patientId, patient, task, dueDate, status, overdue, sourceType, sourceId }] }`, soonest first.
- `POST /api/doctor/follow-ups` body `{ patientId, task (3-500 chars), dueDate (ISO date, today to 2 years ahead), sourceType?, sourceId? }`,
  `sourceType` one of `alert|diagnosis|risk|prescription|visit`. Only for your own patients (`403` otherwise). From an `alert` source it must be your alert for that
  patient (`404`) and the alert is acknowledged. `201 { followUp }`.
- `POST /api/doctor/follow-ups/:id/complete`, `.../cancel` return `{ followUp }`; completing or cancelling resolves the follow-up's overdue alert.

### Audit log, research export and demo data

- `GET /api/admin/audit-logs`: roles `SYSTEM_ADMIN`, `LAB_ADMIN`. Query: `action` (`READ|WRITE|DENIED|LOGIN_SUCCESS|LOGIN_FAILED|LOGIN_LOCKED`),
  `patientId`, `userId`, `from`, `to` (ISO dates; a bare `to` date includes that whole day), `page`, `limit` (max 200).
  Returns `{ total, page, limit, logs: [{ id, userId, userName, userRole, action, method, route, statusCode, entity, entityId, patientId, ip, userAgent, createdAt }] }`.
  Rows hold ids and route patterns only, never patient data.
- `GET /api/research/dataset`: role `RESEARCHER`. De-identified dataset of non-demo patients (see `docs/security.md`).
  `409` when fewer than `RESEARCH_MIN_COHORT` (default 10) patients exist.
- `GET /api/demo/patients`, `GET /api/demo/patients/:patientId/overview`: role `STUDENT`. Read-only, patients flagged `isDemo` only.

### Users

#### `GET /api/users/doctors`

- **Auth**: `Bearer <JWT>`
- **Role**: `RECEPTIONIST` or `SYSTEM_ADMIN`
- **Body**: None
- **Success**: `200 OK`
  - `{ doctors: [{ id, fullName, email, hospital, doctorProfile: { specialization } }] }`
- **Errors**
  - `401` not signed in: `{ message: "Authentication required" }`; `403` wrong role: `{ message: "Access denied" }`

### Admin – Users (System Admin)

All endpoints below require:

- `Authorization: Bearer <JWT>`
- Logged-in role: `SYSTEM_ADMIN`

#### `GET /api/admin/users`

- **Body**: None
- **Query (optional)**
  - `role`: `DOCTOR`, `RECEPTIONIST`, `LAB_ADMIN`, `RESEARCHER` or `STUDENT` (anything else, including `SYSTEM_ADMIN`, is `400`)
- **Success**: `200 OK`
  - `{ users: [...] }`

#### `GET /api/admin/users/:id`

- **Params**
  - `id` (user id, integer)
- **Body**: None
- **Success**: `200 OK`
  - `{ user: ... }`

#### `PATCH /api/admin/users/:id`

- **Params**
  - `id` (user id, integer)
- **Body (JSON)** (all optional; send only fields you want to change)
  - `fullName` (string)
  - `email` (string, valid email)
  - `password` (string, min 8 chars)
  - `phoneNumber` (string)
  - `hospital` (string)
  - Doctor-only fields (only applied if the target user is a `DOCTOR`)
    - `specialization` (string)
    - `licenceNumber` (string, unique)
- **Success**: `200 OK`
  - `{ message: "User updated successfully", user }`
- **Errors**
  - `400` validation/user errors (e.g. user not found): `{ message: "..." }` or `{ message: "Validation failed", errors: [...] }`
  - `401` not signed in: `{ message: "Authentication required" }`; `403` not admin: `{ message: "System admin access required" }`
  - `409` conflicts: `{ message: "An account with this email already exists" }` or `{ message: "Licence number is already in use" }`

#### `DELETE /api/admin/users/:id`

- **Params**
  - `id` (user id, integer)
- **Body**: None
- **Success**: `200 OK`
  - `{ message: "User deleted successfully" }`
- **Errors**
  - `400` cannot delete (referenced by patients, or system admin): `{ message: "..." }`
  - `401` not signed in: `{ message: "Authentication required" }`; `403` not admin: `{ message: "System admin access required" }`

### Admin – Dashboard Stats (System Admin)

#### `GET /api/admin/stats`

- **Auth**: `Bearer <JWT>`
- **Role**: `SYSTEM_ADMIN`
- **Body**: None
- **Success**: `200 OK`
  - `{ stats: { totalPatients, totalDoctors, totalReceptionists } }`

### Patients

#### `GET /api/patients`

- **Auth**: `Bearer <JWT>`
- **Role**: `RECEPTIONIST`
- **Body**: None
- **Success**: `200 OK`
  - `{ patients: [{ id, fullName, cnic, dateOfBirth, gender, bloodGroup, assignedDoctorId, createdAt }] }`
- **Errors**
  - `401` not signed in: `{ message: "Authentication required" }`; `403` wrong role: `{ message: "Access denied" }`

#### `POST /api/patients`

- **Auth**: `Bearer <JWT>`
- **Role**: `RECEPTIONIST`
- **Body (JSON)**:
  - `fullName` (string, required)
  - `dateOfBirth` (string, required, ISO date, e.g. `"1999-01-31"`)
  - `gender` (string, required: `"MALE" | "FEMALE" | "OTHER"`)
  - `phoneNumber` (string, required)
  - `cnic` (string, required, unique)
  - `bloodGroup` (string, required)
  - `allergies` (string, optional)
  - `chronicDiseases` (string, optional)
- **Success**: `201 Created`
  - `{ message: "Patient created successfully", patient }`
- **Errors**
  - `400` validation: `{ message: "Validation failed", errors: [...] }`
  - `401` not signed in: `{ message: "Authentication required" }`; `403` wrong role: `{ message: "Access denied" }`
  - `409` CNIC exists: `{ message: "A patient with this CNIC already exists" }`

#### `PUT /api/patients/:id/assign`

- **Auth**: `Bearer <JWT>`
- **Role**: `RECEPTIONIST`
- **Params**
  - `id` (patient id, integer)
- **Body (JSON)**:
  - `doctorId` (integer, required; must reference an existing `DOCTOR` user)
- **Success**: `200 OK`
  - `{ message: "Patient assigned successfully", patient }`
- **Errors**
  - `400` validation: `{ message: "Validation failed", errors: [...] }`
  - `400` patient not found: `{ message: "Patient not found" }`
  - `400` invalid doctor: `{ message: "doctorId must reference an existing DOCTOR user" }`
  - `401` not signed in: `{ message: "Authentication required" }`; `403` wrong role: `{ message: "Access denied" }`

#### `DELETE /api/patients/:id`

- **Auth**: `Bearer <JWT>`
- **Role**: `RECEPTIONIST`
- **Params**
  - `id` (patient id, integer)
- **Body**: None
- **Success**: `200 OK`
  - `{ message: "Patient deleted successfully" }`
- **Errors**
  - `400` validation/patient not found: `{ message: "..." }` or `{ message: "Validation failed", errors: [...] }`
  - `401` not signed in: `{ message: "Authentication required" }`; `403` wrong role: `{ message: "Access denied" }`

#### `GET /api/patients/my`

- **Auth**: `Bearer <JWT>`
- **Role**: `DOCTOR`
- **Body**: None
- **Success**: `200 OK`
  - `{ patients: [...] }` (only patients assigned to the logged-in doctor)
- **Errors**
  - `401` not signed in: `{ message: "Authentication required" }`; `403` wrong role: `{ message: "Access denied" }`

### Health

#### `GET /api/health`

- **Auth**: Public
- **Body**: None
- **Success**: `200 OK`
  - `{ status, timestamp }`
- Liveness: the process is up. It touches nothing else.

#### `GET /api/health/ready`

- **Auth**: Public. **Body**: None.
- Readiness: the database answers a trivial query within `HEALTH_DB_TIMEOUT_MS` (default 2000).
- **Success**: `200 OK` `{ status: "ready", checks: { database: "up" }, timestamp }`. **Not ready**: `503` `{ status: "not_ready", checks: { database: "down" }, timestamp }`. No error text.
- Both health routes are mounted before the rate limiters and the audit trail, send `Cache-Control: no-store`, and are used by the container healthchecks and the uptime probe (`docs/UPTIME.md`).
- The route is bounded because it is open: requests that arrive together share one database query, its answer is reused for `HEALTH_CACHE_MS` (default 1000), a query that has not answered is never joined by another, and a failing database is logged once, then at most once a minute. The AI, OCR and X-ray services are not part of readiness.

### Lab Reports (Report Digitalization & OCR)

Requires the local OCR service (`ocr-service/`, see its README) at `OCR_SERVICE_URL` (default `http://localhost:8002`).
Report response shape: `{ id, patientId, status, confidence, metadata: { reportType, labName, labDate, referringPhysician }, rows: [{ id, testCode, testName, value, numericValue, unit, referenceRange, refLow, refHigh, status, confidence }] }`
where `status` per row is `normal | low | high | unknown`.

#### `POST /api/lab-reports/extract`

- **Auth**: `Bearer <JWT>`, **Role**: `RECEPTIONIST`
- **Body (multipart)**: `file` (JPG/PNG/WEBP/PDF, max 15 MB), `patientId` (integer)
- Runs OCR and stores the file plus a draft report with status `PENDING_REVIEW`.
- **Success**: `201` `{ report }`
- **Errors**: `400` bad file / unknown patient / unreadable image, `502` OCR service unreachable, `504` OCR timeout

#### `PUT /api/lab-reports/:id`

- **Auth**: `Bearer <JWT>`, **Role**: `RECEPTIONIST`
- **Body (JSON)**: `rows` (array of `{ testName, value, unit?, referenceRange?, qualifier? }`, required; `qualifier` is `<`, `>`, `<=` or `>=` when the printed value is a bound), `patientId` (optional, re-links the report), `metadata` (optional)
- Replaces the results with the reviewed rows, re-computes flags, marks the report `VERIFIED`.
- Also writes the rows the clinical registry can judge into the patient's clinical labs as a `LabReport` with `source: "OCR"`
  (so flagging, trends, critical-lab alerts, lab interpretation and risk scoring see them). Units are converted only where the
  conversion is exact (for example mmol/L to mg/dL for glucose); anything else stays on the scanned report and is listed in
  `clinical.skipped` with the reason (a value that is only a bound, `>500` or `<0.3`, is skipped, never saved as exact). Verifying the same report again
  replaces its clinical report instead of adding a second one, and two verifications of one report at the same time run one after the other.
- **Report date:** read from forms such as `14/03/2026`, `14-03-26`, `12-Jan-2024`, `January 12, 2024`. A date that is printed but cannot be read (or is in the
  future) is **not** replaced by today's date: nothing is saved clinically and `clinical.dateProblem` is `"unreadable"` with `clinical.labDate` (correct the date and save again).
  A report with no printed date is dated today and `clinical.dateAssumed` is `true`.
- **Success**: `200` `{ message, report, clinical }` where `clinical` is
  `{ saved, skipped: [{ testName, reason }], reportId, alerts: { critical, failed, awaitingDoctor } | null }`
  (`reportId` is `null` and `alerts` is `null` when nothing could be saved clinically)

#### `DELETE /api/lab-reports/:id`

- **Auth**: `Bearer <JWT>`, **Role**: `RECEPTIONIST`. Deletes the report, its results, the stored file and the clinical report
  it created (a mistaken upload must not leave values in the patient's record). Alerts already raised are kept.

#### `GET /api/lab-reports/patient/:patientId`

- **Auth**: `Bearer <JWT>`, **Role**: `RECEPTIONIST` or `DOCTOR` (doctor: assigned patients only, and only `VERIFIED` reports)
- **Query (optional)**: `status` = `PENDING_REVIEW | VERIFIED` (receptionist only)
- **Success**: `200` `{ reports: [...] }`

#### `GET /api/lab-reports/:id/file`

- **Auth**: `Bearer <JWT>`, **Role**: `RECEPTIONIST` or `DOCTOR` (same access rules). Returns the original uploaded file (decrypted; a scan stored before encryption is returned as it is).

### Literature search

#### `GET /api/literature/search`

- **Auth**: `Bearer <JWT>`, **Role**: `DOCTOR`. Behind the AI rate limit (`AI_RATE_LIMIT`, default 30 a minute per address).
- **Query**: `q` (3 to 200 characters, required), `filter` (optional: `none`, `reviews`, `trials`, `guidelines`), `limit` (1 to 20, default 10)
- Searches PubMed through NCBI E-utilities (`esearch` then `esummary`). **Only `q` leaves the server** (plus the tool name and the
  optional `NCBI_EMAIL` and `NCBI_API_KEY`); no patient data is ever sent. Calls are spaced to stay under NCBI's 3 requests a second
  (10 with a key), time out after 8 seconds, and identical searches are cached in memory for 15 minutes (200 entries). A filter
  wraps the user's text in brackets first, so operators in `q` cannot escape it.
- Everything NCBI returns is reduced to a fixed set of plain-text fields.
- **Success**: `200` `{ query, total, results: [{ pmid, title, journal, published, year, authors, doi, types, url }], source: "PubMed", cached }`
- **Errors**: `400` bad parameters, `502` PubMed unreachable or unreadable, `503` PubMed is rate limiting, `504` PubMed timed out

#### `POST /api/literature/ask`

- **Auth**: `Bearer <JWT>`, **Role**: `DOCTOR`. Behind the AI rate limit (`AI_RATE_LIMIT`).
- **Body (JSON)**: `question` (3 to 500 characters, required), `allowPubmed` (boolean, optional, default `true`)
- Corrective RAG: the AI engine (`RISK_ENGINE_URL`, `/rag/answer`) retrieves StatPearls passages, grades them and searches PubMed
  when the library is not enough or recent evidence is asked for. When at least one passage is relevant, Claude
  (`DIAGNOSIS_MODEL`) writes a short summary from the numbered sources only; the engine (`/rag/verify`) checks every sentence
  against the source it cites and unsupported sentences are removed. Without `ANTHROPIC_API_KEY`, or if Claude or the check
  fails, the answer is the engine's quoted (extractive) summary. Claude is never called when the sources do not answer.
- Only the question leaves the server (emails, dates and long numbers are scrubbed before PubMed and Claude). Doctors are told
  not to include patient details. First request after the engine starts takes up to a minute (models load); later 10 to 50 s.
- **Success**: `200` `{ query, status: "answered"|"declined", mode: "generated"|"extractive", summary: [{ text, citations, verification }],
  quotedSummary?, removedSentences?, notCovered?, message, sources: [{ n, title, url, year, origin, authors, journal, licence, grade,
  passages }], retrieval: { action, reason, pubmed, timing }, aiSummary: { used, model?, note }, disclaimer }`
- **Errors**: `400` bad body, `502` unexpected engine answer, `503` engine not configured, unreachable, timed out or library missing

### Clinical Decision Support

#### `GET /api/clinical-support/patients/:id/differential`

- **Auth**: `Bearer <JWT>`
- **Role**: `DOCTOR`
- **Params**
  - `id` (patient id, integer; must be assigned to logged-in doctor)
- **Body**: None
- **Success**: `200 OK`
  - `{ support: { source, generatedAt, patientId, differentials: [...], explanation, disclaimer } }`
- **Errors**
  - `400` validation and request failures (e.g. invalid id, patient not assigned, ai-engine unavailable)
  - `401` not signed in; `403` wrong role

#### `POST /api/clinical-support/diagnosis`

- **Auth**: `Bearer <JWT>`
- **Role**: `DOCTOR`
- **Body (JSON)**:
  - `patientId` (integer, required; must be assigned to logged-in doctor)
  - `age` (integer, optional)
  - `gender` (`MALE|FEMALE|OTHER`, optional)
  - `chiefComplaint` (string, required)
  - `symptoms` (string array, required, non-empty)
  - `vitals` (string, optional; free text such as `"Temp 102 F, HR 110, BP 90/60, SpO2 92%, RR 28"`)
  - `additionalNotes` (string, optional)
  - `labReportIds` (integer array, optional; every id must be one of this patient's lab reports, `400` otherwise)
  - `daysOfIllness` (integer 0-365, optional) and `dangerSigns` (array, optional, of `bleeding`, `confusion`, `convulsions`, `prostration`,
    `unable_to_drink`, `severe_abdominal_pain`, `fluid_or_liver`, `previous_tb`, `pregnant`, `urinary_catheter`): used only to grade the
    **severity** of each diagnosis (`differentials[].severity`: `{ level, label, tone, criteria: [{ text, met: true | false | null }],
    notChecked, note, phase?, score?, source }`, by WHO dengue 2009, WHO severe malaria, CURB-65, WHO dehydration and similar criteria).
    They never change the probabilities.
- **Provider** (`DIAGNOSIS_PROVIDER`): empty = MedPilot's **local statistical model** (ai-engine `POST /predict/diagnosis`, via
  `RISK_ENGINE_URL`); `anthropic` = Claude alone (the older flow); `external` = the older external model (`AI_ENGINE_URL`). Never an automatic fallback.
- **Local model**: only symptom text (complaint and symptoms), vital-sign numbers (typed vitals, else the latest recorded within 3 days) and
  **every result of every selected report** are sent; nothing that identifies the patient. No language model is involved.
- **Success**: `200 OK`
  - `{ support: { source: "statistical-model", model (version), generatedAt, patientId, patientSnapshot, inputs, differentials (top 3:
    rank, diseaseId, diagnosis, probability, symptomProbability, confidence (percent), likelihoodBasis, reasoning, evidenceFor, evidenceAgainst,
    recommendedNextTests, urgency, guidelineId, redFlags, followUp, notifiable), investigations, urgentFlags, followUp, explanation, explainability,
    contentReview, statisticalModel: { available, status (ok | uncertain | insufficient_symptoms), abstained, abstentionThreshold, message,
    probabilities (all nine), symptoms: { used, negated, unrecognised, fromVitals }, evidence: { used, notUsed (each with its reason) },
    labReportsAttached, labResultsSent, modelVersion, modelType }, disclaimer } }`
  - When the model service is down: `200` with `differentials: []` and `statisticalModel: { available: false, reason }`.
- **Errors**
  - `400` validation (missing complaint or symptoms, a lab report of another patient)
  - `401` not signed in; `403` wrong role

#### `POST /api/clinical-support/diagnosis/ai-explanation`

- **Auth / Role / Body**: as `POST /diagnosis`. Run only when the doctor asks for it (paid API).
- Re-runs the local model, then sends Claude the de-identified case plus the model's top probabilities. Claude's answer never changes them.
- **Success**: `200` `{ explanation: { source: "anthropic", model, differentials (each with modelDisease and modelProbability, or null when the
  model does not cover it), agreement: { status: agrees | disagrees | outside_model | no_model, message }, investigations, urgentFlags,
  treatmentGuidance, followUp, explanation, explainability, statisticalModelShared } }`
- **Errors**: `400` validation; `503` no API key; `502` the AI's answer was unusable.

#### `GET /api/clinical-support/diagnosis/ai-explanation/status`

- **Role**: `DOCTOR`. Whether the AI explanation can run, without spending tokens: `200` `{ available, status, provider, model?, detail? }`.

#### `GET /api/clinical-support/diagnosis/model-card`

- **Role**: `DOCTOR`. The statistical model's card (data, selected model, nested cross-validation, model comparison, McNemar tests, calibration,
  abstention, cross-dataset tests, limitations): `200` `{ card }`; `503` `{ message }` when the model service is unavailable. Cached 10 minutes.


### Clinical data (vitals, labs, visits)

All routes require `Bearer <JWT>`. `DOCTOR` may only access patients assigned to them (`403` otherwise).
`RECEPTIONIST` (lab staff) may only *enter* vitals and lab results for any patient; every read route and visits are doctor-only.
Lab results for a registered test code must use the registry unit (`400` otherwise). Unknown patient: `404`. Validation failure: `400` with `errors: [{ field, message }]`.

#### `GET /api/clinical-data/reference-ranges`

- **Role**: `DOCTOR`, `RECEPTIONIST`
- **Success**: `200` — `{ ranges: [{ testCode, testName, unit, category, sex, ageMinYears, ageMaxYears, low, high, criticalLow, criticalHigh }] }`
- Adult ranges only. A patient under 18 gets `NO_REFERENCE` flags rather than adult limits.

#### `POST /api/clinical-data/vitals`

- **Role**: `DOCTOR`, `RECEPTIONIST`
- **Body**: `patientId` (required) plus at least one of `systolicBp`, `diastolicBp`, `heartRate`, `respiratoryRate`,
  `temperatureC`, `spo2`, `glucoseMgDl`, `weightKg`; optional `recordedAt` (ISO), `notes`
- **Success**: `201` — `{ vitals }`

#### `POST /api/clinical-data/labs`

- **Role**: `DOCTOR`, `RECEPTIONIST`
- **Body**: `patientId`, `results: [{ testCode, value, unit?, testName?, refLow?, refHigh? }]` (1–100), optional `reportDate`, `labName`, `notes`
- Flags are computed server-side (any client-supplied `flag` is ignored) from the patient's age at `reportDate` and sex:
  `NORMAL | LOW | HIGH | CRITICAL_LOW | CRITICAL_HIGH | NO_REFERENCE`.
  Unknown test codes must supply `unit` (and may supply `refLow`/`refHigh`); without a range they are `NO_REFERENCE`.
- **Success**: `201` — `{ report: { id, reportDate, source: "MANUAL", results: [...], summary: { abnormalCount, criticalCount, noReferenceCount } } }`

#### `GET /api/clinical-data/patient/:patientId/overview`

- **Success**: `200` — `{ vitals, labReports, visits, abnormalResults }` (one round trip for the patient timeline)

Also: `GET /patient/:patientId/vitals`, `GET /patient/:patientId/labs`, `GET /patient/:patientId/visits`.

#### `GET /api/clinical-data/patient/:patientId/labs/trend?testCode=GLU_F`

- **Success**: `200` — `{ testCode, testName, unit, points: [{ date, value, flag, refLow, refHigh }] }` oldest first

#### `POST /api/clinical-data/visits`

- **Role**: `DOCTOR` (others get `403`)
- **Body**: `patientId`, `summary` (required), `plan`, `visitDate`
- **Success**: `201` — `{ visit }`

#### `GET /api/clinical-data/patient/:patientId/consultation-note`

- **Role**: `DOCTOR`, assigned patients only (`403` otherwise); receptionists get `403`.
- **Query (optional)**: `diagnosisId`, `visitId`, `prescriptionId`. An id must belong to this patient (`404` otherwise). An omitted id
  selects that patient's most recent record, and every section prints its own date so an older record is visible.
- Builds a one-document PDF: patient details, latest vitals, presenting complaint, the AI differentials (labelled as AI suggestions,
  not a diagnosis), urgent flags, abnormal results from the last 180 days (critical first), the visit examination and plan, and the
  prescription with its safety review. Stored JSON is shape-checked and long text is capped, so a corrupt or oversized record cannot
  break the document. Non-Latin characters print as `?` (see Known issues in docs/HANDOVER.md).
- **Success**: `200` `application/pdf` attachment `consultation-note-<patientId>.pdf`, `Cache-Control: no-store`
- **Errors**: `404` unknown patient, a record that is not this patient's, or nothing to put in a note yet; `400` malformed ids

### Duplicate detection on patient creation

`POST /api/patients` returns `409` with `{ code: "POSSIBLE_DUPLICATE", duplicates: [{ id, fullName, cnic (masked), reason }] }`
when an existing patient has the same date of birth and a near-identical name, or the same phone number and a similar name.
Resend the same body with `confirmDuplicate: true` to create the patient anyway. A repeated CNIC is always a plain `409`.

### Patient records (Doctor)

All routes need `Bearer <JWT>` and role `DOCTOR` (others get `403`) and an assigned patient (otherwise a `4xx`; ownership failures are currently reported as `400`).

#### `POST /api/patient-records/diagnosis`

- **Body**: `patientId`, `chiefComplaint` (required, at most 500 characters), optional `symptomsText` (2000), `vitals` (500), `notes` (5000),
  `differentials` (list of at most 20 objects, 100 000 characters of JSON in total), `urgentFlags` (list of at most 20 texts of 300 characters).
- **Success**: `201` `{ report }`. **Errors**: `400` names the field that is missing or too large.

#### `POST /api/patient-records/xray`

- **Body**: `patientId`, `findings` (required, at most 10 000 characters), optional `imageName` (255) and `pathologyScores` (object of at most 60 numbers).
- **Success**: `201` `{ report }`.

#### `POST /api/patient-records/prescription`

See Medication safety below (the save gate re-runs the safety check on the server).

#### `GET /api/patient-records/patient/:patientId`

- **Success**: `200` `{ patient, diagnoses, prescriptions, xrayReports, labReports }`. Stored JSON is read defensively: a legacy or corrupt row
  returns an empty `differentials`, `urgentFlags` or `drugs` list (or `pathologyScores: null`) instead of failing the whole request.
  `labReports` are the scanned lab documents that a receptionist has **verified** (see Lab Reports); the clinical lab values are in `/api/clinical-data`.

### AI engine

#### `GET /api/ai-engine/health`

- **Role**: any authenticated role
- **Success**: `200` `{ status: "ok", ...upstream }`. Otherwise `502 { status: "degraded" }` or `503 { status: "offline", detail }`.

### Medication safety

All routes below this paragraph up to "Clinic settings": `Bearer <JWT>`, role `DOCTOR`, and the patient must be assigned to the logged-in doctor
(`403` otherwise, `404` if the patient does not exist). The patient's saved allergies, conditions and current
medications are read server-side; nothing the client sends can add to or hide them.

#### `POST /api/medication-safety/check`

- **Body**: `patientId`, `prescription: [{ drugName, dose?, frequency? }]` (1-30 items), optional `gfr` (mL/min, 0-250;
  a clinician-entered value that overrides the lab-derived one), optional `hepaticStatus`
  (`Normal | Mild impairment | Moderate impairment | Severe impairment`), optional `isPregnant` (boolean; pregnancy is
  not stored on the patient, so it is supplied per prescription and switches on the pregnancy contraindications)
- **Success**: `200` — `{ result: { interactions, allergyFlags, contraindications, duplicates, doseFlags, dosing, renal, unrecognised, flags, summary } }`
  - Every flag has an `id`, a `severity` (`critical | warning | info`) and a `message`. `flags` is all of them, most severe
    first. Interaction, allergy, contraindication and duplicate ids describe the drugs (`interaction:warfarin+aspirin`).
    Dose, renal and hepatic ids end in `@<position>:<hash of dose and frequency>`, so an acknowledgement for one dose cannot
    be reused for a different dose or a second line of the same drug.
  - Dose findings: a single dose outside the range, the daily total (dose x frequency) over the adult maximum, renal
    avoid/reduce rules, hepatic cautions, and `renal:<drug>:unknown` (a warning) when a kidney-restricted drug is prescribed
    with no clearance available. A manual `gfr` more than 25% above the lab-derived clearance raises a critical
    `renal:manual-gfr@...` flag that needs a reason.
  - `dosing` has one row per drug with reference data: `{ index, drugName, unit, proposed, recommended: { min, max }, status: ok|high|low|adult-only|unknown, worstStatus, renalAdjusted, note, ageNote?, perKg? }`. `worstStatus` is the worse of `status` and the per-kg status, which is what a screen should show. `adult-only` (with `ageNote`) means the patient is under 18, so the adult range is shown for reference and is not a check of a child's dose (a dose above the adult maximum is still `high`); the drug is also listed in `doseUnchecked`. `perKg` is present for the five drugs with a weight-based range: `{ mgPerKgDaily, min, max, status: ok|high|low, weightKg, weightAsOf, source }`, or `null` when the weight, the dose or the frequency could not be used (the drug is then in `doseUnchecked`). The weight is the newest one measured at a visit (vitals), with its date in `weightAsOf`, else the weight on the patient's profile (no date). A dose that is not an absolute amount (`5 mg/kg`, `250mg/5ml`, `10 mg/m2`) or a number that could be a thousand or one (`1.000`) is unreadable, and a frequency that mixes a daily rate with a duration (`Twice daily for 1 week`) is not read; both put the drug in `doseUnchecked`.
  - `renal`: `{ crcl, source: "lab" | "manual" | "unavailable", creatinineMgDl, asOf, stale }`. With `source: "lab"`, clearance is
    Cockcroft-Gault from the latest creatinine; `stale` is true after 90 days. Renal limits are skipped when unavailable.
  - Matching is whole-word and ignores negated mentions ("not pregnant"; negation only counts within the same comma or
    semicolon clause). Common brand names and spelling variants (Brufen, Augmentin, Panadol, sulpha, ...) map to the generic
    names, and an aspirin allergy also flags other NSAIDs.
  - **A drug with no entry in the knowledge base raises no flags and is listed in `unrecognised`** (also `summary.unrecognised`), and
    `summary.safe` is then `false`: an empty result means "nothing was known about it", never "proven safe". The page shows "Not Fully Checked"
    and the prescription PDF prints "Not checked (not in the safety knowledge base): ...". "Known" means the name matches any interaction pair,
    allergy class, contraindication, drug class or dose-table entry.

#### `GET /api/medication-safety/label?drug=<name>`

- **Role**: `DOCTOR`. Counted by the AI rate limiter (30 a minute).
- **Query**: `drug`, 2 to 60 characters of letters, digits, spaces and `. ' - / +` (`400` otherwise, and nothing is sent anywhere).
- **What it does**: looks the name up in the US FDA drug-label database (openFDA) and returns a few sections of the manufacturer's label. **Only the drug
  name leaves the server**: never a patient id, name, allergy or condition, and the audit log records the route, not the query. Results are cached
  for a day (a name with no label for an hour).
- **Success**: `200` — `{ drug, found, exactMatch, genericNames, brandNames, effectiveDate, url, sections: [{ key, title, text, truncated, fullLength }], missingSections: [{ key, title }], source, disclaimer, cached }`.
  Sections, when present: boxed warning, contraindications, drug interactions, warnings and precautions. Each is cut to 2000 characters, except the boxed
  warning (8000); a cut section has `truncated: true` and `fullLength` (the length of the whole section) so the page can say it is only the start.
  `missingSections` names the sections the label does not have, so their absence is shown rather than silently skipped. `url` is a DailyMed
  link built only from a validated set id. `found: false` means openFDA has no label for the name, which is not a finding of safety.
- **Which label**: the server asks openFDA for up to 10 labels and picks one whose generic, brand or substance name equals the name (case-insensitive),
  preferring one with a boxed warning or interactions section. With no exact match it returns the first result with `exactMatch: false`: a closest
  match, possibly a different product, shown as reference text only.
- **Errors**: `502` the service could not be reached or answered badly, `503` it is rate limiting, `504` it was too slow (including a timeout while the answer was being read). The page uses this only
  for drugs in `unrecognised`; the text is reference information and is never turned into a flag or an all-clear.
- Optional `OPENFDA_API_KEY` raises the limit from 240 requests a minute and 1000 a day per address.

#### Saving is gated: `POST /api/patient-records/prescription`

The body gains `overrides: { [flagId]: reason }`, plus optional `gfr`, `hepaticStatus` and `isPregnant`. It is validated:
at most 30 drugs, text fields at most 50 characters (`notes` 500, prescription `notes` 1000), at most 100 overrides with
reasons up to 500 characters. The server re-runs the check on the
final drugs and answers `409 { code: "UNACKNOWLEDGED_CRITICAL", flags: [...] }` unless every critical flag has a reason of at
least 5 characters. On success the record stores a `safetyReview` JSON (summary, renal basis, flags with their `overrideReason`).

#### `GET /api/medication-safety/prescriptions/:id/pdf`

- **Role**: `DOCTOR`, only for prescriptions they wrote (`403` otherwise)
- **Success**: `200 application/pdf` attachment `prescription-<id>.pdf` with patient details, the drug table, the safety review
  and any acknowledgements. Arabic-script text (Urdu names, notes) is printed with the bundled Noto Naskh font, laid out right to left; scripts
  no bundled font covers print as `?`. Drugs that were not in the safety knowledge base are listed as not checked.

### Predictive analytics

All routes: `Bearer <JWT>`, role `DOCTOR`, and the patient must be assigned to the logged-in doctor (`403` otherwise, `404`
if the patient does not exist). Patients under 18 are refused with `400` because the models were trained on adults.
Scores come from the local model service (`RISK_ENGINE_URL`, see `ai-engine/README.md`) and are shown together with
guideline-based statuses. If the service is down, slow, not configured, returns an error, rejects the values as out of
range (for example a crisis-range blood pressure) or returns a malformed answer, the assessment still succeeds with guideline
results only and `mlError` says why. The service's response is checked field by field and only whitelisted fields are kept.

#### `GET /api/predictive/patients/:patientId/inputs`

- **Success**: `200` — `{ patient, features, provenance, heightCm, weightKg, extraLabs }` (`extraLabs` now also holds the latest `UACR`, in mg/g)
  - `features` are the values the models will use, read from the record: age and sex, the latest vitals with both blood
    pressure numbers, and the newest value of each lab (a newer result always replaces an older, worse one; several
    reports on one day are ordered by entry).
  - `provenance[feature]` is `{ source: "lab" | "vitals" | "patient" | "derived" | "clinician", date }`.
  - BMI appears only once a height is known. Height is not stored on the patient, so the last height a doctor entered is
    offered again (`heightCm`).

#### `GET /api/predictive/patients/:patientId/profile` and `PUT` the same path

The structured risk profile of a patient (one per patient), for the risk factors the record does not hold elsewhere. Every field is nullable
and `null` means "not recorded", never "no". Nothing else on the patient is touched.

| Field | Values |
|---|---|
| `smokingStatus` | `NEVER`, `FORMER`, `CURRENT` |
| `familyHistoryDiabetes` | `NONE`, `ONE_PARENT`, `BOTH_PARENTS` (the Indian Diabetes Risk Score categories) |
| `familyHistoryPrematureCvd` | boolean (recorded for the doctor; no score uses it yet) |
| `waistCm` | number, 40 to 200 |
| `physicalActivity` | `VIGOROUS`, `MODERATE`, `MILD`, `SEDENTARY` (IDRS wording: vigorous exercise or strenuous work, moderate, mild, no exercise and sedentary work) |
| `onBpTreatment` | boolean, taking blood pressure medicine |
| `hasDiabetes` | boolean, known (diagnosed) diabetes |
| `familyHistoryDiabetesDegree` | `NONE`, `SECOND_DEGREE` (grandparent, aunt, uncle, cousin), `FIRST_DEGREE` (parent, sibling, child): FINDRISC |
| `everOnBpMedication` | boolean, ever taken regular blood pressure medicine (FINDRISC; asks about any time, not only now) |
| `everHighGlucose` | boolean, ever found to have high blood glucose (FINDRISC) |
| `activeThirtyMinDaily` | boolean, at least 30 minutes of physical activity every day (FINDRISC) |
| `fruitVegDaily` | boolean, vegetables, fruit or berries every day (FINDRISC) |

- `GET` -> `200` `{ patientId, profile, updatedAt, updatedById }`; a patient with no profile gets every field as `null`.
- `PUT` body: an object with at least one of the fields above. Keys that are absent are kept, `null` clears a field, unknown keys, wrong types, unknown
  values and an out-of-range waist are a `400`. Returns the saved profile in the same shape. Like every request it is recorded in the audit log
  (route and ids only, never the values).
- The profile feeds the published scores only. It is **not** sent to the model service.

#### `GET /api/predictive/patients/:patientId/published-scores`

- Doctor, assigned patient, adult (the same checks as the other patient routes: `403` other doctor or other role, `400` under 18, `404`, `401`).
- The four published scores (IDRS, KFRE, PCE, FINDRISC) from the patient's **current** record and risk profile, for the data-input step before any assessment.
  It calls no model service, **saves nothing and raises no alert**. It uses the same input builder and the same pure score functions as an assessment, so
  its `publishedScores` equal what an assessment of the same record would store.
- **Success**: `200` `{ asOf, saved: false, publishedInputs, publishedScores, note }`. Each score has the fields listed under `assess`, including the age fields below.
- The web page shows it under the risk profile and reads it again after the profile is saved.

#### `POST /api/predictive/patients/:patientId/assess`

- **Body**: optional `overrides` — numbers the doctor typed, which replace the record for this assessment:
  `heightCm` (100-230), `bmi`, `systolicBp`, `diastolicBp`, `glucose`, `totalCholesterol`, `creatinine`, `urea`, `sodium`,
  `potassium`, `hemoglobin`, `exerciseAngina` (0 or 1). Unknown keys, non-numbers and implausible values (for example a
  systolic BP of 0) are a `400`. The limits are wide on purpose, so a crisis-range reading can still be entered. A typed glucose
  replaces every recorded glucose, in the guideline rules as well as for the model.
- **Limits**: one assessment per patient every `RISK_ASSESS_MIN_INTERVAL_MS` (default 5000; judged on stored data, whoever asks) or `429`
  `Wait N seconds before running another assessment for this patient.`; after each save only the newest `RISK_ASSESS_MAX_STORED` (default 50)
  assessments of that patient are kept (the history screen shows the latest 20). Neither limit applies under `NODE_ENV=test` unless the variable is set.
- **Success**: `201` — `{ id, createdAt, patientId, mlAvailable, mlError, modelVersion, topCategory, conditions, publishedScores, inputs, disclaimer }`
  - `conditions`, each `{ key, label, category, probability, mlCategory, ml, guideline, summary, interventions }`:
    `diabetes`, `heart`, `kidney` (model score, plus a guideline for diabetes and kidney), `hypertension` and
    `dyslipidaemia` (guideline only). A condition with neither a score nor a guideline result is omitted, except that
    model-only conditions stay as `category: "unknown"` cards with the reason when the model service is down.
  - `mlCategory` is the model's own band (by default under 30% low, under 60% medium, otherwise high; the clinic can change the bands, see below), kept apart from the merged
    `category` so the score can be coloured honestly.
  - `category` is `low | medium | high | unknown`. It is the more severe of the model's score band (under 30% low, under 60%
    medium, otherwise high) and the guideline status, so a low score cannot hide a guideline-range result.
  - `ml` is the model service's result: `probability`, `probabilityInterval` (`{ low, high, level }`, model uncertainty only, or
    `null`), `prevalence`, `drivers` (what pushed the score up or down compared with a typical patient without the condition),
    `imputed` (labels of inputs that were not measured), `imputedInputs` (`[{ feature, label, estimate }]`), `imputationRange`
    (score range if the missing values were real, or `null`), `outOfRange`, `crossCheck`, `model` (now also `calibration` and
    `externalValidation`: one plain-language line per external test); or `status: "insufficient_data"`. `crossCheck` is a
    US-population (NHANES) model of prevalent disease with the fields `status`, `label`, `probability`, `probabilityInterval`,
    `prevalence`, `imputedInputs`, `imputationRange`, `drivers`, `model`, or `{ status: "insufficient_data", message }`; it is
    shown beside the main score and never takes part in the category merge. An interval that does not contain its own estimate, or
    a malformed cross-check, is dropped (set to `null`) without affecting the rest. All new fields are optional: an older engine
    simply yields `null` or empty lists.
  - `guideline` is `{ status, category, detail, basis, measuredOn?, stale? }` from ACC/AHA (blood pressure), ADA (HbA1c and
    glucose), ATP III (lipids) or CKD-EPI 2021 / KDIGO (eGFR and category). Low blood pressure (under 90/60) and low glucose
    (under 70; under 54 is high) are reported rather than called normal. `measuredOn` is the newest date among the inputs
    used, and `stale` is true after a year; values the doctor typed carry neither.
  - `interventions` are suggested next steps for the category; they are prompts, not orders.
  - `publishedScores` (array, always `idrs`, `kfre`, `pce`; `inputs.publishedInputs` records what they were calculated from). Each is
    `{ id, name, status, value, unit, category, level, inputsUsed, missingInputs, source, limits, notes, details }` and `status` is `ok`,
    `insufficient_data` (`missingInputs` names each missing input and where to add it; there is no value) or `not_applicable` (`reason`).
    - **IDRS** (Indian Diabetes Risk Score, the later MDRF-IDRS form of Mohan et al. 2005): age, waist (sex-specific), physical activity, parental diabetes; 0 to 100,
      under 30 low, 30 to 50 moderate, 60 or more high. The 2005 paper itself has a three-step activity item (0/20/30) and gives only 60 or more as its optimal cut-off
      (sensitivity 72.5%, specificity 60.1%); the four-step item and the 30 to 50 band are the later MDRF-IDRS, which is what is implemented. A screening score for
      undiagnosed diabetes, not applicable when `hasDiabetes` is true.
    - **KFRE** (Kidney Failure Risk Equation, 4-variable, Tangri 2011/2016): age, sex, eGFR and
      the newest `UACR` lab in mg/g. The eGFR is calculated from the newest (or typed) creatinine with **CKD-EPI 2009** (non-Black coefficients, Levey 2009), the equation the 2016
      multinational KFRE was derived with, and `details.egfrEquation` says so; it also decides the "only for eGFR under 60" test. The guideline card and everything else still use CKD-EPI 2021,
      which gives somewhat higher values, so the two eGFRs can differ. 2- and 5-year kidney failure risk using the baseline calibrated for non-North American populations.
    - **PCE** (ACC/AHA 2013 Pooled Cohort Equations, the existing `ascvd-10yr` calculator): needs age 40 to 79, total cholesterol, HDL, systolic BP, and the
      profile's `onBpTreatment`, `smokingStatus` and `hasDiabetes` (none is defaulted). Uses the white or other equations.
    - **FINDRISC** (Finnish Diabetes Risk Score, revised 0 to 26 form, Lindström and Tuomilehto 2003): a **forecast** of type 2 diabetes over 10 years. Points for age (under 45 / 45 to 54 /
      55 to 64 / 65 or more: 0/2/3/4), BMI (under 25 / 25 to 30 / over 30: 0/1/3; exactly 30 is the middle band), waist (men under 94 / 94 to 102 / over 102 cm: 0/3/4, women under 80 / 80 to 88 / over 88 cm: 0/3/4),
      no daily 30 minutes of activity (2), no daily vegetables or fruit (1), ever on blood pressure medicine (2), ever high glucose (5), relatives with diabetes (none / second-degree / first-degree: 0/3/5).
      Bands: under 7 (published 10-year risk 1%), 7 to 11 (4%), 12 to 14 (17%), 15 to 20 (33%), 21 or more (50%). `details` has `points`, `tenYearRiskPercent` and `riskBasis`
      ("Finnish published estimate"). BMI is derived from the newest weight and the recorded (or typed) height, never estimated. A parent with diabetes in `familyHistoryDiabetes` counts as first-degree and
      current blood pressure treatment counts as "ever"; "neither parent" and "not treated now" do not settle those questions, so they stay missing. Not applicable under 18 or with known diabetes; a note
      says when age is outside 35 to 64. **Shown for information: it never raises or lowers a condition's category.** The percentages are Finnish; a Norwegian cohort observed much lower rates
      and no prospective South Asian check of the 10-year figures was found (see `docs/PREDICTIVE_UPGRADE_PLAN.md`, "Incident-risk scores").
  - **Old inputs.** Every score also carries `inputDates` (per input that has a date: `{ date, ageDays, source: "lab" | "vitals" | "profile", stale }`), `oldestInputDate`,
    `stale` (true when any lab or vital input it used is more than 365 days old, the same threshold as the guideline cards), `staleInputs` (`[{ name, label, date, ageDays }]`)
    and `staleNote` (which input is old and that the score should be recomputed with a fresh result; `null` when not stale). Age and sex have no date, a value typed for the
    assessment is current and has none, and the risk profile is shown with its save date but never makes a score stale. A stale score **keeps its value and its role in the
    more-severe-wins merge**; the condition's `publishedScore` then carries `stale` and `staleNote` and its `summary` repeats the note.
  - A published score can only **raise** a condition's category through the "more severe wins" rule: IDRS high raises `diabetes` to `medium` (never `high`),
    KFRE 5-year risk of 5% or more raises `kidney` to `medium` and 15% or more to `high`. When one does, the condition carries `publishedScore`
    `{ id, name, value, unit, category }` and its `summary` says so. Low, missing or inapplicable scores change nothing and never make an unknown condition `low`.
  - Scores are written as `>99%` or `<1%` in text, never 0% or 100%. The assessment is stored for the history.

#### `POST /api/predictive/patients/:patientId/what-if`

- **Body**: `changes`, an object of at least one value to change, using the same names and limits as `overrides` above (`bmi`, `systolicBp`,
  `diastolicBp`, `glucose`, `totalCholesterol`, `creatinine`, `urea`, `sodium`, `potassium`, `hemoglobin`, `exerciseAngina`, `heightCm`).
  `null`, non-numbers, unknown names and out-of-range values are `400`. Age and sex always come from the patient.
- Scores the patient's record as it is and again with the changes (two calls to the model service, behind the AI rate limit), and returns the
  difference. **Nothing is saved and no alert is raised.** Models only: guideline statuses are not re-run. The record is read once for both sides, and the risk profile and UACR (which only the published scores use) are not read at all.
- **Success**: `200` `{ available, modelVersion, changes, unchanged, conditions: [{ key, label, before, after, delta, beforeCategory, afterCategory }], illustrative: true, disclaimer }`.
  `unchanged` lists changes that did not alter anything the model sees (for example a value equal to the record). When the model service cannot be
  used, `available` is `false` with a `reason` and no conditions: that is never presented as "no change".
- The disclaimer states the result is illustrative, not a forecast and not a prediction of a treatment's effect.

#### `GET /api/predictive/patients/:patientId/history`

- **Success**: `200` — `{ assessments: [{ id, createdAt, topCategory, modelVersion, mlAvailable, conditions: [{ key, label, category, probability }] }] }`, newest first, at most 20.

#### `GET /api/predictive/cohort`

- **Success**: `200` — `{ patients: [{ id, fullName, age, gender, latest }] }` for the doctor's assigned patients, ordered from
  highest to lowest latest `topCategory`; patients never assessed come last. `latest` is the newest history summary or `null`.

#### `GET /api/predictive/models`

- **Success**: `200` — `{ available, cards }` with the model cards (rows, cross-validation, calibration, caveats) from the model
  service, or `{ available: false, reason, cards: {} }` if it cannot be reached.

#### `GET /api/predictive/patients/:patientId/trajectories`

Where each measurement has been heading, from results already in the record. Read-only; same access rules as the other predictive routes
(assigned doctor, adult). Results of the last 5 years are used. The patient's name and identifiers are not in the response.

- **Success**: `200` — `{ patientId, asOf, caveat, measures: [...] }` with one entry each for `egfr`, `hba1c`, `systolicBp` and `weight`:
  - `status` `ok` or `insufficient_data` (with `reason`, `statement: null`, `fit: null`). A trend needs at least 3 results on 3 different days spread over at
    least 180 days; no number is ever guessed.
  - `ok`: `trend` (`rising`, `falling`, `no_clear_trend` when the 95% slope interval includes zero), `adverse` (a clear move in the worse direction: eGFR falling,
    HbA1c or systolic BP rising), `stale` (newest result over a year old), `series` (`[{ date, value }]`), `fit` (`slopePerYear`, `intervalPerYear`
    `[low, high]`, `nPoints`, `spanDays`, `firstDate`, `lastDate`, `fittedAtLast`, `projection` 12 months ahead with `valueRange`), `thresholds`
    (eGFR 60 / 30 / 15 below; HbA1c 6.5 / 8.0 and systolic 140 above; each `status`: `reaches` with `months` and `monthsRange`, `already_beyond`,
    `not_trending_towards` with a reason, `beyond_horizon` (over 10 years), `insufficient_data`), `statement` (plain language) and `caveat`.
  - eGFR is calculated per creatinine result with CKD-EPI 2021, using the patient's age on that result's date. It is not calculated when sex is not recorded.
- Method: Theil-Sen slope (median of all pairwise slopes) with Sen's rank-based 95% interval, the same as `scipy.stats.theilslopes`. The range
  around a threshold date comes from the slope interval only. It is a straight-line extrapolation of past results, not a prediction of a treatment's effect.

#### `GET /api/predictive/patients/:patientId/care-gaps`

Checks the record says are due, from the rules table in `backend/data/careGapRules.js` (id, applies-when signal, measure, longest interval, source).
Only structured data is used: the risk profile's `hasDiabetes`, lab results and vitals. A rule that applies and has no matching result in the last 5
years is `overdue` with `lastDone: null`, never `ok`.

- **Success**: `200` — `{ patientId, asOf, gaps: [{ ruleId, code, label, status, lastDone, dueBy, daysOverdue, why, appliesBecause, source, note, weight, openFollowUp }] }`,
  most urgent first. `status` is `overdue`, `due_soon` (within 30 days of the due date, or due today), `ok` or `unknown` (blood pressure control cannot be
  judged from one reading). `openFollowUp` is `{ id, dueDate }` when an open care-gap follow-up already covers the rule, else `null`. A patient with no rule that applies
  gets `gaps: []`. "Today" is the hospital's local day (`APP_UTC_OFFSET_MINUTES`).
- Rules: HbA1c (every 183 days, every 91 days when the last value is 7.0 or more, since the goal is under 7%), a blood pressure reading (every 183 days, ADA rec 10.1:
  at every routine visit or at least every 6 months), UACR, kidney function and lipid profile (each every 365 days) for patients with known diabetes or an HbA1c of 6.5 or more;
  blood pressure at or above 140/90 on the last two readings (a deliberately lenient signal against the ADA target of under 130/80); and a kidney function recheck when eGFR is falling and no diabetes signal is recorded
  (stage-aware, KDIGO 2024 Figure 13 minimum for the GFR category, albuminuria not considered: 365 days at eGFR 45 or more, 183 days from 30 to under 45, 91 days under 30; a clinic override changes the 365-day base and the shorter stage interval still applies). Each rule's `source` says where its interval comes from and what could not be verified.

#### `POST /api/predictive/patients/:patientId/care-gaps/follow-up`

- **Body**: `{ ruleId, dueDate? }`. `ruleId` must be a rule id from the list above; `dueDate` is an ISO date (not in the past, at most 2 years ahead) and defaults to a week from today.
- **Success**: `201` `{ created: true, followUp: { id, dueDate, patientId }, gap }` when a follow-up was created (assigned to the logged-in doctor, `sourceType: "careGap"`,
  `sourceId` = the rule's `code`); `200` with `created: false` and the existing follow-up when an open one already exists for this patient and rule, so a gap never gets two.
  Once that follow-up is done or cancelled, a new one can be created while the gap persists.
- **Errors**: `400` for an unknown rule, a bad date, or a check that is currently up to date ("This check is not currently a care gap for this patient"); `403`/`404`/`400` as the other predictive routes.
- The public `POST /api/follow-ups` does not accept `sourceType: "careGap"`.

#### `GET /api/predictive/cohort/triage`

The doctor's assigned **adult** patients ranked by a transparent priority score (patients under 18 are left out). Read-only, bounded to the same 500 patients as
`/cohort` (`truncated: true` when there are more). Four queries in total however many patients there are (patients with their latest assessment, lab results, vitals, profiles).

- **Success**: `200` — `{ asOf, truncated, scoring, patients: [{ id, fullName, age, gender, latest, score, components, overdueGaps, dueSoonGaps, adverseTrends }] }`, highest `score`
  first (ties by name). `components` is `[{ key, label, points, detail? }]` and `score` is exactly their sum:
  - `risk`: latest assessment high 40, medium 20, low 0; never assessed 5 (unknown is not treated as low).
  - `gap:<ruleId>`: an overdue care gap adds its rule's `weight` (5 to 12); due soon adds a quarter of it; `unknown` and `ok` add nothing.
  - `trend:<measure>`: a clear adverse trend adds eGFR 15, HbA1c 12, systolic BP 8.
  - `scoring` lists these weights. It orders a worklist; it is not a probability or a diagnosis.
- `/api/predictive/cohort` and its response are unchanged.

#### Clinic settings, local performance and recalibration (Phase 4)

These routes are matched before the doctor-only ones above. Guards are per route: `DOCTOR` or `SYSTEM_ADMIN` may read settings and performance; **only `SYSTEM_ADMIN`**
may change settings or recalibration or read their history (doctors, receptionists, students and lab admins get `403`). One settings row serves the whole deployment
(the hospital on a user is free text, so it is not a reliable clinic key). Without a saved row the settings are the shipped defaults at version `0`.

##### `GET /api/predictive/settings`

- **Success**: `200` — `{ version, bands: { diabetes|heart|kidney: { mediumFrom, highFrom } }, careGapIntervals: { <ruleId>: days }, followUpWindowDays, updatedAt, updatedById, limits }`.
  `careGapIntervals` holds only overridden rules. `limits` lists the bounds below and the adjustable rules with `defaultDays` and `maxDays`.

##### `PUT /api/predictive/settings` (administrator)

- **Body**: `reason` (required, 3 to 500 characters) and any of `bands` (per condition, partial allowed), `careGapIntervals` (`{ ruleId: days }`, `null` returns a rule to its default),
  `followUpWindowDays`, and optional `expectedVersion` (a stale one is a `409`). Unknown fields are refused. Bounds, all checked on the server and all reported at once in
  `errors` with a `400` (nothing is saved when any value is refused):
  - `mediumFrom` 0.10 to 0.50, `highFrom` 0.30 to 0.90, `highFrom` at least `mediumFrom` + 0.10, at most two decimals.
  - Care-gap interval: a whole number of days from 30 to 730 and not more than twice the shipped default (`bp-uncontrolled` has no interval and cannot be changed).
  - `followUpWindowDays` 30 to 730 (default 90). A change that equals the current settings is a `400`.
- **Success**: `200` with the new settings, `version` one higher. The old and new values, who, when and the reason are stored in `RiskSettingsHistory`; the audit row's action is `RISK_SETTINGS_CHANGE`.
- **What the bands move**: only the model's own score band. Guideline and published-score categories are untouched and the more severe category still wins, so a lower band cannot make a
  guideline-flagged result less severe. Defaults equal the old constants (0.30 / 0.60). Each stored assessment records `settingsVersion` (a column) and `results.settings` (version and bands);
  each condition card carries `thresholds`. `/cohort` and `/cohort/triage` do not recompute categories on read: `latest.settingsChangedSince` says the settings changed after that assessment.
  The care-gap intervals feed `care-gaps`, `care-gaps/follow-up` and `cohort/triage` (their responses carry `settingsVersion`).

##### `GET /api/predictive/settings/history` (administrator)

- Query `limit` (1 to 100). **Success**: `200` `{ history: [{ version, changedAt, changedBy: { id, fullName }, reason, oldValues, newValues }] }`, newest first.

##### `GET /api/predictive/performance`

Shadow-mode outcome tracking. For assessments at least `followUpWindowDays` old, later structured results in the same patient's record give an observed outcome, per condition, using lab values only:
diabetes: a later abnormal result is a later HbA1c >= 6.5% or fasting glucose >= 126 mg/dL; kidney: a later eGFR < 60 (CKD-EPI 2021) or UACR >= 30 mg/g; later results all below the cut-offs mean "no later abnormal result". The JSON keeps the names `confirmed`, `notConfirmed` and the status keys `confirmed` / `not_confirmed` for compatibility; they mean those two things. **A single later abnormal test is not a diagnosis: ADA requires confirmation and KDIGO requires abnormality for at least 3 months, so these rates overstate true disease.** No later
test is **excluded**, never counted as negative; a patient who already met the definition on or before the assessment (or had known diabetes in the risk profile then) is excluded; assessments with no
probability are excluded; heart has no structured outcome and returns `supported: false` with the reason. Any later abnormal result counts. The stricter `repeatAbnormal` (a top-level number on each condition, beside `confirmed`) (diabetes: at least two abnormal later HbA1c / fasting-glucose results; kidney: two abnormal later results at least 90 days apart) is reported beside the primary number and does not feed AUROC or recalibration. One usable assessment per patient (the earliest) is kept.
A doctor sees only assigned patients (`scope: "assigned"`), an administrator the whole clinic (`scope: "clinic"`); no patient identifier is returned.

- **Success**: `200` — `{ asOf, scope, followUpWindowDays, settingsVersion, caveats, conditions: [{ key, label, definition, supported, counts, n, confirmed, notConfirmed, bandsUsed, byBand, descriptive, metrics, shown }] }`.
  Figures are on the model's own (raw) probability. `byBand` is `[{ band, range, n, confirmed, observedRate?, observedInterval?, meanPredicted? }]` (rates only from 30 patients overall and 10 in the band).
  `descriptive` (mean predicted against observed, a Wilson interval, equal-size `bins` from 100 patients) needs 30 patients, otherwise it is `{ message }`.
  `metrics` (AUROC, calibration slope and intercept with 95% bootstrap intervals, Brier score) needs **at least 50 patients with a later abnormal result and 50 with none**, the same refusal rule as `ai-engine/risk_engine/metrics.py`;
  below it `{ status: "not_enough_data", message }` and no numbers. `shown` (what doctors saw) appears only when a local adjustment changed some scores and there are at least 30 patients.
  `caveats` states verification bias, ordering of tests because of the condition, small samples, follow-up length and that a single later abnormal test is not a diagnosis.

##### `GET /api/predictive/recalibration`, `POST /api/predictive/recalibration/propose`, `POST /api/predictive/recalibration/:id/activate`, `POST /api/predictive/recalibration/:id/retire` (administrator)

A recalibration adjusts the model probability on the logit scale, `logit(p') = intercept + slope * logit(p)`, per condition. At most one is `ACTIVE` per condition (a partial unique index in the migration).

- `GET` -> `200` `{ asOf, conditions: [{ condition, supported, reason, eligibility: { kinds, reason, counts, requirements }, active, proposed, recentlyRetired }] }`.
- `propose` body `{ condition: "diabetes"|"heart"|"kidney", kind? }`. Intercept-only needs at least 100 patients with a later abnormal result and 100 with none (borrowed from the model-validation literature, not an updating-specific rule: Collins 2016, Vergouwe 2005; the earlier 30 + 30 had no support); intercept and slope at least 200 of each (Snell 2021, Riley 2024: often 200 + 200 or more, tailor the calculation). Below that: `200`
  `{ proposed: false, reason, eligibility }` and nothing is stored. Otherwise `200` `{ proposed: true, recalibration }` with status `PROPOSED`, the fitted values, 95% bootstrap intervals, apparent (in-sample, optimistic) and
  cross-validated before/after numbers. A new proposal discards an older unused one. Heart is a `400` (no outcome to fit).
- `activate` body `{ confirm: true }` (anything else is a `400`); a `PROPOSED` row becomes `ACTIVE` and the previous active one for the condition is retired in the same transaction (`409` if already active or retired).
- `retire` body `{ notes? }`: an `ACTIVE` one stops applying, a `PROPOSED` one is discarded (`409` if already retired).
- Each success is audit-logged with the actions `RISK_RECALIBRATION_PROPOSE`, `_ACTIVATE` and `_RETIRE`; the row also keeps who and when.
- **Effect on assessments**: an ACTIVE adjustment is applied after the model service answers, to the model probability, its interval ends and the imputation range, never to guideline or published-score categories
  or the cross-check model. The condition keeps `rawProbability` and `rawProbabilityInterval` (in `ml`), is flagged `locallyAdjusted: true` with `recalibration: { id, kind, intercept, slope }`, and the bands use the adjusted value.
  The assessment lists `recalibrations: [{ condition, id }]`; `what-if` applies the same adjustment before and after (`rawBefore`, `rawAfter`, `recalibrationId`); history rows carry `locallyAdjusted` and `rawProbability`.

#### Next-best-test, medication review flags and clinic overview (Phase 5)

##### `GET /api/predictive/patients/:patientId/next-tests`

"What data would change this most." Read-only (nothing is stored, no alert is raised); doctor, assigned patient, adult, the same errors as the other patient routes
(`403` for another doctor, receptionist, student or administrator, `400` under 18). Like `what-if` it has no 5-second throttle, but it is covered by the same AI rate limiter and
makes **at most 12 calls** to the model service per request (one for the record as it is, then a low and a high scenario for up to 5 inputs), in parallel, with the same 15-second timeout.

- **Success**: `200` — `{ patientId, asOf, engineAvailable, engineReason, engineCallLimit, testedInputs, notTested, scenariosFailed, settingsVersion, items, disclaimer }`.
  `items` is ranked (`rank` from 1), each `{ rank, key, label, kind, kinds, priority, blocks, couldChangeCategory, expectedRange, where, target, labCode, lastMeasured, unit, why }`:
  - `kind` / `kinds`: `model` (a model input that was estimated, missing or stale), `published` (an input IDRS, KFRE or PCE needs), `care_gap` (an overdue check). An input that is several things is one item
    (for example creatinine: stale for the model and an overdue annual kidney check; an overdue UACR check is merged into the missing UACR input).
  - `blocks`: `[{ id, name, effect }]` with `effect` `not_calculated` (the model or score cannot run without it), `estimated` (the model filled it in; from the engine's `imputedInputs`), `stale` (result over 365 days old),
    `overdue` (care gap), or `missing_input` (the model service did not answer, so the effect is not known).
  - `priority`: `unblocks` (a result is not calculated without it), `could_change`, `overdue`, `stale`, `minor`, in that order; ties by number of results affected, then width of the score range, then name.
  - `couldChangeCategory`: `true` or `false` when the input was re-scored, `null` when it was not (stale, not a model input, call limit reached, service down or failed). The category is the one a doctor would see
    (model, guideline and published score merged under the clinic's bands), so a guideline that already says "high" keeps it high and the test is reported as unable to change it. It is true when the current, low-end and
    high-end categories are not all the same.
  - `expectedRange`: `{ input: { low, high, unit }, basis, scores: [{ condition, label, baselineProbability, lowProbability, highProbability, baselineCategory, lowCategory, highCategory, couldChangeCategory }] }` or `null`.
  - `where`, `target` (`profile`, `lab`, `vitals`, `patient`) and `labCode` say where to add the value.
- **Plausible range**: the 5th to 95th percentile of the NHANES 2011-2018 adults file in `ai-engine/data/nhanes/nhanes_adults.csv` (glucose: fasting values), rounded and inside the model service's hard limits;
  `backend/data/nextBestTestInputs.js`, checked against the CSV by `tests/nextBestTest.test.js`. It describes typical US adults, not this clinic and not people who are ill: "cannot change the category" means within that range.
- Which inputs are re-scored when more than 5 are missing: those a model cannot run without, then those used by most models, then by name. `notTested` says how many were left.
- **Engine down** (or it returns 422): `engineAvailable: false` with `engineReason`, one call at most, and the list comes from the record alone with `couldChangeCategory: null` everywhere. If only some scenario calls fail,
  `scenariosFailed` counts them and those items are left untested.
- The published scores are not recomputed in a scenario (they do not use the model's inputs), so an input that feeds both a model and a score is judged on the model only.
- `disclaimer` states that this is a sensitivity analysis of the model, not a forecast.

##### `GET /api/predictive/patients/:patientId/medication-risks`

Prescriptions joined with structured results. Read-only; same access rules. Only prescriptions saved in MedPilot in the last 180 days are read (`windowDays`), the newest prescription per distinct drug.
Free-text medicines (`currentMedications`, `chronicDiseases`) are never read. Drug names are matched with the curated drug database the prescription safety check uses (`utils/drugMatching.js`, `data/drugDatabase.js`, `data/renalRules.js`),
including brand aliases.

- **Success**: `200` — `{ patientId, asOf, windowDays, flags, notChecked, reviewed, signalsNotEvaluated, knownLimits, unreadable, prescriptionsTruncated, maxPrescriptions }`. `unreadable` is `{ prescriptions, entries }`: stored drug lists (or entries in them) that could not be parsed are counted and reported, never treated as "no medicines"; `prescriptionsTruncated` is true when more than `maxPrescriptions` (50) were saved in the window.
  - `flags`: `[{ id, drug, prescribedOn, signal, severity, message, evidence: [{ measure, value, unit, date }], source }]`, critical first. Every `message` begins "Review"; nothing says to stop or change a drug. `signal`:
    - `renal_threshold_crossed`: the latest creatinine clearance (Cockcroft-Gault, with the latest weight, from a result at most a year old) is under a limit in the renal dosing rules. Whether a limit is crossed and its severity come from the existing dosing check (`evaluateDosing`), not a second rule table; the message attributes the limit to the drug rules and quotes the rule's note.
    - `renal_threshold_approaching` (`info`): the clearance trend (Theil-Sen, at least 3 results over 180 days, today's weight for every date) reaches the drug's avoid or reduce limit within 24 months. The thresholds are creatinine clearance, so the trend is built in
      the same unit rather than from eGFR; the latest eGFR is shown as extra evidence.
    - `potassium_high`: latest potassium (within a year) flagged above range by the laboratory reference (or, when the result has no reference range, above 5.0 mmol/L, critical from 6.5, the registry range), on an ACE inhibitor, ARB or spironolactone (`warning`, `critical` for a critical-high result).
    - `bp_uncontrolled_on_treatment` (`info`): the last two readings, both at least 28 days after the drug was first prescribed in the window, are both at or above 140/90, on an ACE inhibitor, ARB, beta-blocker or calcium channel blocker.
    - `hba1c_above_goal` (`info`): the latest HbA1c, at least 90 days after the drug was first prescribed in the window, is 7% or more, on a sulfonylurea. A repeat prescription does not restart that clock.
  - `notChecked`: `[{ drug, prescribedOn, unrecognised, reason }]` for every prescribed drug (or part of a combination) the database does not know, including names with no Latin letters. Never left out, and not a finding of safety.
  - `reviewed`: every distinct recent drug with whether it was recognised, which classes it matched, which signals were considered and whether it was flagged. A recognised drug with no flag is only one no rule found a signal for.
  - `signalsNotEvaluated`: `[{ signal, reason }]` when data a signal needs is missing or unusable: no weight or creatinine, creatinine over a year old, no potassium in a year, no HbA1c or one too soon after the prescription, fewer than two usable blood pressure readings or readings too soon after the prescription.
  - `knownLimits`: what is not covered (see docs/PREDICTIVE_UPGRADE_PLAN.md, Phase 5).
- Not implemented because the drug database does not support it: NSAID with eGFR under 60 (it only restricts NSAIDs below a clearance of 30, which `renal_threshold_crossed` covers); HbA1c for metformin or insulin (no antidiabetic class).

##### `GET /api/predictive/dashboard`

Clinic overview. Guards per route: `DOCTOR` (own assigned adult patients, `scope: "assigned"`, bounded to 500 patients) or `SYSTEM_ADMIN` (the whole clinic, `scope: "clinic"`, bounded to 2000, `truncated` says when more exist);
everyone else `403`. **No patient name, identifier, date of birth or phone number appears in either response.** A fixed number of batched queries (patients with their latest assessment, lab results, vitals, profiles, open follow-ups) plus the Phase 4 outcome
queries, however many patients there are. All dates use the request's clock.

- **Success**: `200` — `{ asOf, scope, limit, truncated, excludedUnderAge: { value, suppressed }, suppression: { applied, minimumGroup }, settingsVersion, patientCount, riskCategories, glycaemia, bloodPressure, lipids, careGaps, adverseTrends, overdueFollowUps, modelPerformance, recalibration, caveats }`.
  - A **rate** is `{ label, basis, suppressed, numerator, denominator, rate, newestResult, oldestResult, note? }`: numerator and denominator are both given, `basis` says what was measured, and the two dates bound the results used.
  - `riskCategories`: counts of the latest stored category (`high`, `medium`, `low`, `unknown`, `never_assessed`).
  - `glycaemia`, `bloodPressure`: each has a `denominator` (group size) that follows the same hiding rule as the rates beside it (`null` in the administrator view when the group or the rest of the clinic is under 5).
  - `glycaemia`: among patients with a diabetes signal (known diabetes in the risk profile, or an HbA1c of 6.5 or more): HbA1c below 7 and below 8 on the latest result of the last 12 months, and `noRecentHbA1c`. The denominator is every patient with the signal; a patient with no HbA1c in the
    last 12 months is in `noRecentHbA1c` and never in "below".
  - `bloodPressure`: among patients with a reading in the last 12 months, latest below 140/90 and below 130/80 (both numbers must be under), and `noRecentReading` against all patients.
  - `lipids`: an LDL, or total cholesterol with HDL on one day, in the last 12 months, among patients with a diabetes signal and among all.
  - `careGaps`: per rule, how many patients it applies to, how many are overdue and due soon. `adverseTrends`: eGFR falling, HbA1c rising, systolic rising, among patients with enough results for a trend.
  - `overdueFollowUps`: `{ followUps: { value, suppressed }, patients: { value, suppressed } }` for open follow-ups past due.
  - `modelPerformance`: per condition whether Phase 4 tracking has enough data (`status`: `available` or `not_enough_data`; heart is `supported: false`) and the number of patients with a usable later result. `recalibration`: `{ anyActive, active }`.
  - Model-versus-guideline agreement is not included: it needs every stored assessment decrypted and parsed, which is not cheap.
- **Small cells** (administrator only): a rate is hidden (`suppressed: true`, numbers `null`) when its numerator, its denominator or the rest of its group (denominator minus numerator) is under 5, so a hidden group cannot be recovered by subtraction. Counts under 5
  (patient total, under-18 count, per-rule counts, follow-ups, patients with a later result) are hidden, and so is the number of patients with an overdue follow-up when the patients without one are a group under 5. In the risk-category table the smallest shown cell is hidden as well until the hidden cells add up to at least 5 and are not a single cell (the patient total would otherwise let a reader subtract). Hidden is reported as hidden, never as zero. Doctors see their own patients unsuppressed.
  **The rest of every printed group is checked too** (the administrator view): a shown group size (a rate denominator, a care-gap `applies`, a trend's group) is hidden when the clinic total minus it is 1 to 4;
  the falling-eGFR rule's group (which excludes the diabetes group) is also hidden when clinic minus diabetes minus that group is 1 to 4, and the blood pressure rule's group (anyone with a reading) when it exceeds the 12-month
  group by 1 to 4; the 130/80 count inside the 140/90 count, HbA1c below 7 inside below 8, the HbA1c group minus its shown parts, and a rule's overdue / due-soon parts against its group each hide a part until no
  difference of 1 to 4 can be worked out; the two lipid rates and the diabetes group make a two-by-two table whose cells are all checked. A group of the same size as its parent (a rest of 0) is shown.
  `modelPerformance.conditions[].patientsWithFollowUp` follows the same rule against the adult count.
