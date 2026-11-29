# TLS (HTTPS) for MedPilot AI

The Mid-I report (Security, NFR2) requires data in transit to be protected with TLS/HTTPS. The stack ships an optional TLS terminator (an nginx container) in front of
the frontend. This page says how to run it, what it guarantees, how that was checked, and the two ways the client address can go wrong if it is set up differently.

**Status:** run and verified against real containers on 2026-11-29 with a development certificate (details below). It has **not** been run with a real certificate from a
certificate authority, and nothing here renews certificates.

## Run it

```powershell
sh deploy/make-dev-cert.sh
docker compose -f docker-compose.yml -f docker-compose.tls.yml --profile tls up -d --build
```

Then open `https://localhost`. The development certificate is self-signed, so the browser warns once. **`deploy/make-dev-cert.sh` is for development only** (its key is made
world-readable so the proxy's unprivileged user can read it on Linux); `deploy/certs/` is git-ignored and must stay that way.

Use the second file, `docker-compose.tls.yml`. It sets two things that keep the client address trustworthy (next section) and removes the direct ports of the frontend and
backend, so the only way in is port 443 (port 80 only redirects). **It needs Docker Compose 2.24 or newer** (`docker compose version`): an older version may ignore the
port removal and leave those ports published, which is unsafe with `TRUST_PROXY=2`. `verify-tls.sh` fails in that case.

`deploy/make-dev-cert.sh` needs OpenSSL 1.1.1 or newer (or LibreSSL 3.1+; the macOS system `openssl` is older, install a newer one). It will not overwrite a certificate or key that
is already in `deploy/certs/` (set `FORCE=1` to replace it with a new development certificate).

For anything other than your own machine:

- Put a real certificate in `deploy/certs/` as `fullchain.pem` and `privkey.pem` (for example from Let's Encrypt), with a key only the proxy can read (mode 640, group of the
  proxy's user, or mount it as a secret). Renewal is **not** automated here: when the files change, `docker compose restart tls-proxy`.
- Set `CLIENT_URL` to the address users type, for example `https://clinic.example` (it defaults to `https://localhost`).
- The proxy publishes 443 and 80 on all interfaces. Restrict them with your firewall as needed.

## What the proxy guarantees

| | |
|---|---|
| Protocols | TLS 1.2 and 1.3 only. TLS 1.0 and 1.1 are refused. |
| Ciphers (TLS 1.2) | Only `ECDHE` with AES-GCM or ChaCha20-Poly1305 (forward secrecy, authenticated encryption). CBC suites are refused. TLS 1.3 uses its own suites. |
| HSTS | `Strict-Transport-Security: max-age=31536000; includeSubDomains` on **every** response, including errors. |
| Plain HTTP | Answers `301` to the same path and query on HTTPS, and serves nothing else. |
| Version disclosure | `server_tokens off`: the `Server` header names nginx without a version. |
| The application's own headers | The frontend's CSP, `nosniff`, frame and referrer headers and the API's `Cache-Control` pass through unchanged. |
| Client address | The proxy writes `X-Forwarded-For` itself from the connection; a client's own header is discarded. |
| Recovery | The proxy asks Docker's DNS again every 5 seconds, so a recreated frontend with a new address does not cause 502s (checked below). It restarts by itself and is healthchecked over HTTPS. |

It does **not** encrypt the traffic between containers (proxy to frontend to backend to database). Those links stay on the private Docker network of one host. If the
containers run on different machines, encrypt those links too.

## The client address: two ways to get it wrong

The API rate-limits sign-in and records an address in the audit log by `req.ip`. With the TLS proxy there are two proxies in front of the API (this one and the frontend's
nginx), and `TRUST_PROXY` tells the API how many to trust. Measured on the running stack, by sending a login and reading the audit log:

| Setting | Login over HTTPS | Forged `X-Forwarded-For: 6.6.6.6` over HTTPS | Frontend's own port, forged header |
|---|---|---|---|
| `TRUST_PROXY=1` | recorded as the **TLS proxy** | recorded as the TLS proxy | the real client |
| `TRUST_PROXY=2` | the address the TLS proxy saw | the address the TLS proxy saw (header ignored) | **6.6.6.6** (forged address accepted) |

On **Docker Desktop** (Windows and macOS) every connection reaches the proxy NATed from the bridge's gateway address (`172.x.0.1` here), local or remote, so what the audit log records
there is that gateway address for everyone: the test shows the API records exactly what the proxy saw and ignores a forged header, not that individual users can be told apart. On a
Linux host with the proxy's ports published, the proxy sees each client's real address.

- With **`TRUST_PROXY=1`** behind the TLS proxy, every user is recorded under the same address, the proxy's own. All users then share one sign-in rate limit (20 attempts per 15 minutes
  between all of them), and the audit log cannot tell people apart.
- With **`TRUST_PROXY=2`**, anyone who can reach the frontend's own port can forge any address and be recorded as it, which defeats the per-address rate limit and falsifies
  the audit log. That is only a problem if that port is reachable.

`docker-compose.tls.yml` fixes both: `TRUST_PROXY=2` and no published frontend or backend port. If you do not use it, set `TRUST_PROXY=2` yourself **and** make sure the frontend
(5173) and backend (5000) ports are not reachable by anyone you do not trust: the plain `--profile tls` publishes them on `127.0.0.1` only, which is safe against other
machines but not against other users of the same machine.

## Verify it

```powershell
bash deploy/tls-proxy/verify-tls.sh <compose-project-name>
```

(default project name `medpilot`; Git Bash on Windows is fine). It checks, against the running stack: the page and API over HTTPS, the redirect and that it keeps path and query,
HSTS on pages, API routes, 404s and static files, no version in `Server`, TLS 1.3 and 1.2 accepted, TLS 1.1 and 1.0 and CBC suites refused (with a control that proves the test
client *can* speak TLS 1.1, so a refusal is the server's), which ports are published, and the address recorded for a login with a forged header. It exits non-zero on any failure.
`node --test "deploy/tls-proxy/*.test.js"` checks the configuration files themselves, the scripts' checks (with a fake server response) and, if Docker is installed, the merged override file.

Browser tests over HTTPS (`e2e/tests/tls.spec.js` plus the normal suites): the development certificate is self-signed, so tell the browser to trust that certificate only, by its
public-key hash, and Node to trust it as an authority, instead of turning certificate checks off:

```powershell
$env:E2E_BASE_URL = "https://localhost"
$env:E2E_CERT_SPKI = (node deploy/tls-proxy/cert-spki.js)
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path deploy/certs/fullchain.pem).Path
cd e2e; npx playwright test tests/tls.spec.js tests/auth.spec.js --project=desktop
```

`cert-spki.js` computes the hash in Node on purpose: piping the binary key between `openssl` commands in Windows PowerShell 5.1 re-encodes the bytes and gives a wrong hash (every test
then fails with a certificate error). Also set `E2E_DEMO_PASSWORD` and `E2E_ADMIN_PASSWORD` as in `e2e/README.md`.

## What was checked (2026-11-29, real containers, development certificate)

| Check | Result |
|---|---|
| `verify-tls.sh` on the stack started with `docker-compose.tls.yml` | 30 passed, 0 failed (exit 0) |
| The same script pointed at an address where nothing listens | every HTTPS and header check fails, exit 1 (an earlier version passed its HSTS and `Server` checks on empty output) |
| TLS 1.0 / 1.1 / CBC | refused by the proxy; three control servers, with the same client, negotiated TLS 1.1, TLS 1.0 and a CBC suite, so the refusals are the proxy's |
| Frontend recreated with a **different IP address** | the old proxy configuration (control) returned **502**; the new one returned **200**, neither restarted |
| Address recorded with `TRUST_PROXY` 1 and 2, with and without a forged header | the table above |
| Browser (Chromium via Playwright) over HTTPS | `tls.spec.js` 4 of 4 (stable over 15 runs): sign-in page over HTTPS with HSTS and no mixed content or failed request from this site, redirect, API headers, negotiated TLS 1.2 or 1.3; `auth.spec.js` 11 of 11; `doctor-workflow.spec.js` and `roles-admin.spec.js` 20 of 20 |

Problems this found and fixed along the way: the certificate script failed in Git Bash on Windows (it rewrote `/CN=localhost` into a path); the proxy had the stale-address problem; it had
no healthcheck, cipher list or version hiding; and the first version of the protocol check read `openssl`'s output wrongly (a refused TLS 1.1 handshake still prints "Protocol: TLSv1.1"),
which would have reported TLS 1.0 and 1.1 as accepted.

## Things to know

- **HSTS and `localhost`.** The header includes `includeSubDomains` and lasts a year. A browser that has seen it from a certificate it trusts will, for that year, refuse plain
  `http://localhost` (any port) and `*.localhost`. Chromium started with the Playwright certificate pin counts as trusting it, so a test profile can pick this up; use a fresh
  browser profile (Playwright does by default) and do not trust the development certificate in your everyday browser if you also run other local sites over HTTP.
- **The HTTP redirect always goes to port 443.** If you remap the published HTTPS port, change the redirect in `nginx.conf` (and `TLS_HOST` in `verify-tls.sh`).
- **The proxy's health path.** `https://HOST/healthz` is answered by the proxy itself (`ok`), not passed to the frontend, so the proxy's healthcheck says whether the proxy works.
- **The sign-in page and the dashboards load stock photos from Unsplash** (`images.unsplash.com`, `plus.unsplash.com`; about a dozen images in `AuthVisualPanel.jsx` and the dashboard carousels). Every
  visitor's browser therefore contacts a third party, including on the sign-in page of a clinical system, and the page's content security policy allows images from any https host. The images
  are not part of this TLS work and were not changed. Hosting them yourself would remove the dependency (and a source of occasional failed requests in the browser tests).
- **One HSTS header.** The API sends its own (helmet); the proxy hides that copy and sends one, so a response carries exactly one.

## Not covered

- A real certificate from a certificate authority, and renewal.
- Encryption between the containers (see above), and between the application and external services (those use their own HTTPS: openFDA, PubMed, the AI provider).
- HTTP/3, OCSP stapling, certificate pinning and HSTS preload: not configured.
- The uptime probe does not watch the TLS proxy. If users reach the system through it, point a probe target at its address (`docs/UPTIME.md`).
