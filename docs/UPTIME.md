# Uptime: how MedPilot AI measures the 99.5% requirement

The Mid-I report (Reliability, NFR1) asks for **99.5% uptime**. This page says what that allows, what the project now does to stay up, how to measure it,
and what the measurement cannot show.

**Status: not measured yet.** The tools exist and were tested (see "What was verified"), but no multi-day soak run has been done, so there is no uptime
figure to quote. Do not state one until the results table at the bottom has a real row.

## What 99.5% allows

| Window | Allowed downtime |
|---|---|
| 7 days | 50.4 minutes |
| 30 days | 3.6 hours |
| 1 year | 43.8 hours |

A single Docker or Windows restart, a laptop going to sleep, or an update that reboots the machine can use the whole 7-day allowance. The figure is only
as good as the machine it runs on: this stack is **one host, no failover**.

## What keeps it up

- **Restart policies** (`restart: unless-stopped`) on every long-running service: the database, backend, frontend, risk engine, OCR, X-ray, backup, TLS proxy and the probe. A crashed
  container comes back by itself. They do not start the stack after the host reboots unless Docker itself starts at login or boot (a Docker Desktop setting).
  `docker stop` and `docker kill` count as a **deliberate stop**: the container stays down until you start it. Only a real crash (the process dying) is restarted.
- **Healthchecks** on the backend (`GET /api/health/ready`, ready = the database answers within 2 s) and the frontend (nginx answers). `docker compose ps` shows
  `healthy` or `unhealthy`. An `unhealthy` container is **reported, not restarted** (plain Docker Compose does not act on it), and it takes about a minute of failed
  checks to turn `unhealthy`; the probe below sees an outage sooner.
- **Two health routes**, outside the rate limit and the audit log so a monitor polling often is neither throttled (a 429 would look like downtime) nor fills the log:
  - `GET /api/health` is liveness: the process is up. It touches nothing else.
  - `GET /api/health/ready` is readiness: the database answers. `503` when it does not. It carries no error text and no uptime. Because the route is open to anyone who
    can reach the API, it is bounded: requests that arrive together share **one** database query, its answer is reused for a second, a query that has not answered is
    never joined by another, and a failing database is logged once (then once a minute), not once per probe.
- **Optional services cannot take the system down.** The risk engine, OCR and X-ray services are not part of readiness: when one is down the pages say so
  and the rest works (NFR3). A database outage does make the system not ready, because nothing useful works without it.
- **The frontend proxy re-resolves the backend** every 5 seconds. It used to look the name up once at start-up, so a recreated backend container with a new
  address would have caused errors until nginx was restarted.

## How to measure it

Start the probe (it is in a compose profile so it is off by default). Every 30 seconds it asks three targets for a healthy answer and appends the result to a log in the
`uptime-data` volume: `backend` (the API directly, ready = database reachable), `frontend` (the page) and `proxy` (the API **through** the frontend, which is the path users
take; a broken proxy is invisible to the other two). The system counts as up only when all three answer. The probe depends on nothing else, so it keeps recording while the
others are down.

```powershell
docker compose --profile uptime up -d uptime-probe
```

After the soak (7 days is the usual window), read the figure:

```powershell
docker compose --profile uptime exec uptime-probe node /app/report.js --days 7 --expect backend,frontend,proxy
```

`--expect` names the targets that must be in the log. Without it the report expects the targets it finds, so a target that was never logged at all would go unnoticed.
Add `--json` for machine-readable output. The exit code is `0` when it meets 99.5%, `1` when it does not, `2` when it cannot say (not established, inconclusive or no data),
and `3` when the report itself failed; a crash is never `1`, which means "does not meet".

To watch from outside the machine that hosts the stack (better: it sees power cuts, restarts and sleep as real downtime), run the probe on a second computer with
Node 22 or newer and point it at the stack's address:

```powershell
$env:PROBE_URLS = "frontend=http://HOST:5173/,proxy=http://HOST:5173/api/health/ready"; $env:PROBE_LOG = "uptime.jsonl"; node deploy/uptime/probe.js
node deploy/uptime/report.js --file uptime.jsonl --days 7 --expect frontend,proxy
```

Only the frontend port is needed: the `proxy` target reaches the API through it. By default `docker-compose.yml` binds that port to `127.0.0.1` (the `ports:` line of the
`frontend` service); change it to the host's address only on a network you trust. The backend port (5000) is not needed and should stay bound to `127.0.0.1`.
`PROBE_URLS` is trusted configuration: the probe fetches whatever it is given, so never let untrusted input set it.

### How to read the report

- **Uptime** is up time as a share of the *monitored* time. The system counts as up in a cycle only when **every** expected target answered. If a target has two lines in one
  cycle they are ANDed, and a cycle in which an expected target has no line counts as unmonitored, not as up.
- **Coverage** is how much of the window was monitored. Time with no probe samples (the probe was off, or the whole machine was off) is **unmonitored**: it is never
  counted as up and never as an outage. The report also prints the worst case, in which every unmonitored minute was an outage.
- **The verdict** is one of: **Meets 99.5%** (even the worst case meets it), **Does not meet 99.5%**, **Inconclusive** (the monitored time meets it, but the unmonitored
  time could have pushed the figure under: for example 98.1% coverage in a 7-day window is 3.2 hours nobody watched, which is more than the whole 50-minute allowance),
  **Not established** (under 98% of the window was monitored) or **No data**. "Meets" is therefore only possible with nearly complete coverage.
- The gap allowed between two cycles comes from the interval each line records, never from the report's `--interval-seconds`, which is only a fallback for old lines.
- **Outages** lists each stretch of failed cycles with its length and which target failed.
- The probe sees what answers on the network from where it runs. If it runs on the same machine as the stack, a host power cut or restart shows up as unmonitored time,
  not as downtime, which flatters the result: say so when you quote it, or use the second-computer option above.

The log grows by about 0.9 MB a day for three targets (a 30-day log is about 260,000 lines). Nothing rotates it; for a long run, copy it off and start a new one. The report
reads the whole log into memory (about 230 MB for 30 days), which is why the probe container is allowed 256 MB.

### What the probe does not cover

- **The TLS proxy** (`--profile tls`) is not probed by default. It has a restart policy and a healthcheck of its own (`docs/TLS.md`), and it re-resolves the frontend like the
  frontend's own proxy does. If you serve users through it, add a probe target at its address, for example `tls=https://HOST/healthz` (the proxy answers that path itself;
  the probe must trust the certificate, so a development certificate needs a real one first).
- **The optional services** (risk engine, OCR, X-ray) are not probed: they are not needed for the system to be up, by design.
- **The host itself.** See above: probe from a second computer to count power cuts and restarts.

## What was verified

- `backend/tests/health.test.js`: liveness and readiness answers, 503 when the database fails or does not answer in time, recovery, no error text, no caching, no AI or OCR
  call, not rate limited, not audited.
- `deploy/uptime/uptime.test.js` and `review.test.js` (`node --test deploy/uptime/uptime.test.js deploy/uptime/review.test.js`, no dependencies): the arithmetic (7 days: 45 minutes of failures pass and 55 fail),
  unmonitored time is never counted as up, all-targets-must-be-up, outages, latency percentiles, and the real probe and report programs run end to end against a server that
  goes up and down.
- Docker behaviour, run on 2026-11-29 against real containers built from this configuration (database, backend, frontend and the probe): see the table below.

## Results

| Date | Window | Where the probe ran | Uptime | Coverage | Outages | Notes |
|---|---|---|---|---|---|---|
| none recorded yet | | | | | | |

### Container checks (2026-11-29, one machine, a few minutes, not a soak)

| Check | Result |
|---|---|
| All services start; backend and frontend healthchecks | both `healthy` about 20 s after start |
| `GET /api/health/ready`, directly and through the frontend proxy | 200, `Cache-Control: no-store` |
| The probe container writes its log with a read-only filesystem and a fresh volume | yes; `report.js` runs inside it with the documented command |
| The Node process inside the backend killed (a real crash) | restarted by Docker (restart count 1), ready again **5 s** later; proxy kept answering |
| `docker kill` on the backend | stayed down (a deliberate stop: **not** restarted). The first test used this and showed it |
| Database stopped, then started | readiness `503`, liveness `200`, proxy passes the 503; after the database was back the backend was ready within **1 s** with no restart |
| Backend recreated with a **different IP address** | old nginx config (control): **502**; new config: **200**, neither restarted |
| Report on a 2-second host probe over the whole session | one 3.83-minute outage (the `docker kill` above) and four short ones (crash, database stop, the two recreations), each with the failed targets |

These numbers show the pieces work; they say nothing about 99.5% over a week.
