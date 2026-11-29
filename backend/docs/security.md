# Security design

What protects patient data, where it lives in the code, and what it does not cover.

## Audit log

- **What:** every request that reaches a route is recorded once the response is sent: `READ`, `WRITE`, `DENIED` (401/403),
  `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGIN_LOCKED`. Unmatched routes (404) and `/api/health` are skipped; the rate limiter covers scanners.
- **Denials from router-level guards** (before any route matched, e.g. a student calling `/api/patient-records/...`) are recorded too, with numeric
  path segments masked. Requests stopped by the rate limiter (429) and unmatched 404s are not recorded.
- **Content:** user id and role, method, route *pattern* (`/api/patients/:id`), status, the entity and ids involved, patient id,
  IP and user agent. No query strings, bodies, names, emails or values. Reading the audit log is itself logged.
- **Code:** `middleware/auditMiddleware.js` (mounted in `app.js`), `utils/auditEntry.js` (pure, unit-tested), `AuditLog` table,
  viewer at `GET /api/admin/audit-logs` and `/admin/audit-log` in the UI (`SYSTEM_ADMIN`, `LAB_ADMIN`).
- **Failure mode:** a failed audit write is logged to the server log and never breaks the request. Hard guarantees (block the request if it
  cannot be audited) would need a transactional write in each service; the current design favours availability.
- **Not covered:** the log is in the same database as the data, so a database administrator can edit it. Ship it to write-once storage for that.
- **Retention:** set `AUDIT_RETENTION_DAYS` (30 to 36500) to delete older rows daily, in batches; unset keeps the log for ever. Shorter or invalid
  values are ignored, so a typo cannot wipe the log. Pick the period with whoever owns compliance: it is a policy decision, not a technical one.

## Field-level encryption (AES-256-GCM)

- **Columns:** see `utils/encryption/encryptedFields.js` (including alert messages and follow-up tasks, which name tests, drugs and diagnoses; alert
  de-duplication keys are stored only as a hash). Patient name, phone, CNIC, allergies, chronic diseases, current medications; diagnosis,
  prescription, X-ray, visit, risk-assessment text and JSON; free-text notes on vitals and lab reports.
- **Scanned lab reports:** the OCR text, lab name, referring physician and original file name (`LabDocument`) are encrypted columns, and the scan itself is
  stored as an `enc:` string (context `LabDocument.file`) in the `lab-uploads` volume. They print the patient's name, CNIC and phone. Scans and rows stored
  before this change stay readable as they are; `scripts/encryptExistingData.js` converts the rows (not the old files: re-upload or encrypt them separately).
- **Text that starts with `enc:`** typed by a user is encrypted like any other text; only the migration script treats such values as ciphertext.
- **Not bound to the row:** the authenticated data is `Model.field`, not the row id, so someone with database write access could swap a value between
  two patients of the same column and it would still decrypt. Binding the id needs a two-step create and is left out.
- **Left plaintext on purpose:** `Patient.dateOfBirth` (duplicate detection and risk scoring need it), blood group, gender, numeric vitals and
  lab values (trends and flagging query them), staff accounts. Protect these with disk encryption and database access controls.
- **How:** `utils/prisma.js` returns a Prisma client extended by `utils/encryption/prismaEncryption.js`. Services read and write plain values; the
  extension encrypts on the way in and decrypts on the way out, including through relations and nested writes. Stored form is
  `enc:<keyId>:<iv>:<tag>:<ciphertext>` with a fresh IV per value, and the column name is bound in as authenticated data, so a ciphertext copied
  into another column fails to decrypt. Tampering makes decryption throw; it never returns garbage.
- **Searching:** CNIC and phone keep a keyed hash (`Patient.cnicHash`, `Patient.phoneHash`, HMAC-SHA256 of the digits). `where: { cnic }` is
  answered from the hash, so uniqueness ignores formatting (`35202-1111111-1` equals `3520211111111`). The hashes never leave the data layer.
  Any other search or sort on an encrypted column throws (`Cannot filter on Patient.fullName: it is stored encrypted`) rather than returning
  wrong rows. Do that work in application code on the decrypted rows, as the duplicate check does.
- **Keys:** `DATA_ENCRYPTION_KEYS=v1:<base64>[,v2:<base64>]` (32 bytes each; the last one, or `DATA_ENCRYPTION_KEY_ID`, encrypts new data) and
  `BLIND_INDEX_KEY` (32 bytes, **never rotated**, or every stored hash stops matching). The server refuses to start without them.
  `utils/encryption/keyProvider.js` defines the provider interface (`currentKeyId`, `getKey`, `blindIndexKey`).
- **AWS KMS (optional, `KEY_PROVIDER=aws-kms`):** the keys are not in the environment in the clear. `DATA_ENCRYPTION_KEYS_WRAPPED`
  (`v1:<base64>[,v2:...]`) and `BLIND_INDEX_KEY_WRAPPED` hold ciphertexts that only the KMS key `KMS_KEY_ID` can open. At start-up
  `utils/encryption/kmsKeyProvider.js` asks KMS to decrypt each once (retrying a brief outage) and keeps the plaintext in memory, so no request
  waits on KMS. Each blob is bound to its purpose with an encryption context (`app=medpilot`, `purpose=data-key:<id>` or `blind-index`), so a blob
  cannot be used in another slot; `KMS_KEY_ID` is required in production so a blob wrapped under any other key is refused. The plaintext
  `DATA_ENCRYPTION_KEYS` and `BLIND_INDEX_KEY` must then be absent (start-up refuses to run with both).
  - **New installation:** `node scripts/kmsWrapKeys.js --key-id alias/medpilot --generate --ids v1` makes the keys inside KMS and prints only
    ciphertext. **Existing installation:** `--wrap-env` wraps the current keys byte for byte, so nothing in the database is re-encrypted; then remove
    the two plaintext variables. The server's role needs only `kms:Decrypt` on that key.
  - **If KMS is unreachable, refuses or the key is disabled, the server does not start** (report UC-18, alternate flow A2): it never runs without keys.
    Already running, it keeps working from memory, so revoking the KMS key takes effect at the next restart. Rotating a data key works as before
    (add `v2`, `--rotate`), with `kmsWrapKeys.js --generate --ids v2` producing the new blob.
  - **Hardening settings:** pin `KMS_KEY_ID` to the key's **ARN**, not an alias (whoever can update an alias can repoint it). Set `KMS_DEPLOYMENT`
    (for example `prod`) on the server and when running `kmsWrapKeys.js`: it is added to the encryption context, so blobs wrapped for staging do
    not open in production even if both share a KMS key. Prefer an instance or task role to the static `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`
    that compose can pass. In production, KMS settings present while `KEY_PROVIDER` is not `aws-kms` stop the start-up (a half-finished migration
    would otherwise run on the plaintext keys), and asking for a key before `initKeyProvider()` has run throws instead of falling back.
  - **Not covered:** the keys are plaintext in the Node process's memory once loaded, like any application-level encryption. Checked against moto
    (an AWS emulator) and the unit tests; not against a live AWS account.
- **Existing data:** `node scripts/encryptExistingData.js --dry-run`, then without the flag. Back up first and try it on a copy. It is idempotent
  and reports CNICs that collide once formatting is ignored. Until it has run, plaintext rows are still readable.
- **Rotating a key:** add `v2` to `DATA_ENCRYPTION_KEYS` (keep `v1`), restart, run `node scripts/encryptExistingData.js --rotate`, then remove `v1`.
- **If a key is lost, the data it protects is gone.** Back the keys up separately from the database.
- **Limits:** encryption happens in the Node process, so anyone who can run code there (or read its environment) can read the data. Logs,
  backups of the running container's memory and the AI services (which receive patient text for diagnosis) are outside this boundary.

## Login, sessions and rate limits

- **Lockout:** 5 consecutive wrong passwords from one address lock *that address out of that account* for 15 minutes (`MAX_FAILED_LOGINS`,
  `LOCKOUT_SECONDS`; table `LoginFailure`, counted atomically). It is per (account, address) on purpose: a lock on the account alone would let
  anyone who knows an email keep the real user out, including the admin. People behind one shared NAT address share a counter. An unknown email,
  a wrong password and a locked address all return the identical `401 Invalid email or password`, and a password check runs in every case so timing does
  not reveal which accounts exist.
- **Rate limits** (`middleware/rateLimiters.js`, per client address): login 20 per 15 min, refresh 60 per 15 min, AI-backed routes 30 per minute,
  everything else 600 per minute. Behind a proxy set `TRUST_PROXY` to the number of hops, otherwise every client shares the proxy's address.
  Counters are in memory, so they reset on restart and are per process; use a shared store if the API is ever scaled out.
- **Sessions:** login creates a `Session` row. The access token (15 min) carries its id and `requireAuth` checks the row on every request, so
  logout revokes immediately. The refresh token (12 h sliding, 7 days absolute: `SESSION_ABSOLUTE_TTL_SECONDS`) is opaque, stored only as a SHA-256
  hash, and rotated on every use. Presenting an already-rotated token more than 10 seconds later (`REFRESH_GRACE_SECONDS`) means it was stolen
  or replayed: the whole session is revoked. Within the grace window it is only refused, because it is almost certainly a second browser tab or a
  lost response. Changing your password, or an admin resetting it or changing the email, signs out every other session. Expired and revoked
  sessions are purged daily. Tokens issued before sessions existed are refused. If the network drops after the server rotated a token but
  before the browser stored the reply, the next refresh is rejected and the user signs in again.
- **Client:** `frontend/src/services/httpClient.js` renews the access token on a 401 (one refresh shared by concurrent requests) and retries. A
  rejected refresh ends the session; an unreachable server does not.
- **Tokens live in `localStorage`,** so an XSS bug would expose them. `frontend/nginx.conf` sends a CSP (same-origin scripts only) to limit that;
  httpOnly cookies would be the next step.

## Data sent to the AI services

The diagnosis model is an external host outside this system, so `clinicalDecisionSupportService` sends it only what a diagnosis needs: age, sex, weight, allergies,
chronic conditions and what the doctor typed (symptoms, vitals, notes). Name, CNIC, phone number, date of birth, blood group and the record id are never sent
(tests in `diagnosisPrivacy.integration.test.js` assert this for both endpoint shapes). Lab results are not sent either unless typed into the notes, and the
diagnosis response lists exactly what was and was not given (`explainability`). The doctor's free text is sent as typed: do not put identifiers in it.

## Roles

| Role | Can do |
|---|---|
| `SYSTEM_ADMIN` | create and manage users, dashboard stats, audit log, and a read-only patient overview list (`/api/admin/patients`) |
| `DOCTOR` | assigned patients: clinical data, diagnosis, medication safety, risk analytics |
| `RECEPTIONIST` | register and assign patients, enter vitals and labs |
| `LAB_ADMIN` | audit log, lab reference ranges. No patient data |
| `RESEARCHER` | de-identified export only |
| `STUDENT` | read-only view of patients flagged `isDemo` |

Wrong role now returns **403** (was 401, which the frontend could mistake for an expired session). The `isDemo` flag is not exposed in any UI yet:
set it in the database (or the demo seed script) on fictional patients only.

### De-identified export

`utils/deidentify.js`: no names, contact details, CNIC, blood group, free text or system ids; a keyed pseudonym instead of the patient id; age in
5-year bands (90+ pooled); dates reduced to year-month. Numeric values are kept, since they are the point of the export. Refuses to run below
`RESEARCH_MIN_COHORT` patients. This reduces re-identification risk; it is not a formal anonymisation guarantee. A determined person with outside
knowledge (rare combinations of age band, sex and lab values) could still narrow down individuals, so treat the file as confidential.

## Startup checks and transport

- `utils/startupChecks.js` runs before the server listens. Always: encryption keys present and well-formed. In production: `JWT_SECRET` of at least 32
  characters and not a placeholder, a real `SYSTEM_ADMIN_PASSWORD`, `CLIENT_URL` set, and database credentials other than `postgres:postgres`.
- Containers: backend, ai-engine and (now) frontend run as non-root. The frontend image is `nginx-unprivileged` on port 8080 and proxies `/api`
  to the backend, so the browser uses a single origin.
- TLS: `docker compose -f docker-compose.yml -f docker-compose.tls.yml --profile tls up` adds an nginx terminator (`deploy/tls-proxy/nginx.conf`): TLS 1.2/1.3 only,
  forward-secret AEAD ciphers, HSTS on every response, HTTP redirected. Use `deploy/make-dev-cert.sh` locally; mount a real certificate for anything shared.
  The second file sets `TRUST_PROXY=2` (frontend nginx + TLS proxy) and unpublishes the frontend and backend ports: with 1 every user is recorded as the proxy,
  and with 2 a client that reaches the frontend's own port can forge its address. Measured and verified: `docs/TLS.md`, `deploy/tls-proxy/verify-tls.sh`.
- `Postgres` is not published to the host. Database connections inside the compose network are unencrypted; enable `sslmode=require` if the
  database moves to another host.

## Risk-model service key

The API calls the model service (`ai-engine/`) with a shared secret in `X-Engine-Key` (`RISK_ENGINE_API_KEY` on the API, `ENGINE_API_KEY` on the
service). The service compares it in constant time and refuses scoring requests without it; only `/health` is open. The key is read from the
environment per request and is never logged, returned to the browser or stored with an assessment. Without a key the service is open, which is meant
for local development only (it logs a warning). The key is not rotated automatically: change both variables and restart both processes.

## Known gaps

- Passwords: only a length check (8+). No breach list or complexity rules.
- No multi-factor authentication.
- `ensureSystemAdmin` seeds from environment variables; there is no forced first-login password change.
- Staff accounts (`User` table) are not field-encrypted.
- No per-request CSRF protection is needed while tokens travel in the `Authorization` header, but that changes if cookies are adopted.
