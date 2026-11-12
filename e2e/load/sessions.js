// Concurrent-session load test (the report asks for 50 simultaneous sessions and response-time budgets).
// No dependencies: node load/sessions.js, with the stack running and the demo data seeded.
//   E2E_DEMO_PASSWORD=...  SESSIONS=50  ROUNDS=10  BASE_URL=http://localhost:5173
// The sign-in limiter allows 20 per 15 minutes per address: start the backend with LOGIN_RATE_LIMIT and API_RATE_LIMIT raised.
const BASE = process.env.BASE_URL || "http://localhost:5173";
const SESSIONS = Number(process.env.SESSIONS || 50);
const ROUNDS = Number(process.env.ROUNDS || 10);
const PASSWORD = process.env.E2E_DEMO_PASSWORD;
const BUDGET_MS = { login: 10000, patients: 2000, alerts: 2000, medSafety: 5000, risk: 5000 };

if (!PASSWORD) throw new Error("Set E2E_DEMO_PASSWORD");

const REJECTED_LIMIT = 0.05; // share of risk assessments the limiters may refuse before the run is not a measurement of the model
let riskRejected = 0;
const samples = {};
const errors = {};
const record = (name, ms, ok, status) => {
  (samples[name] ??= []).push(ms);
  if (!ok) (errors[`${name} ${status}`] = (errors[`${name} ${status}`] || 0) + 1);
};

async function timed(name, url, options, expect = (r) => r.ok, onBody) {
  const started = performance.now();
  let response;
  try {
    response = await fetch(BASE + url, options);
    if (onBody) await onBody(response.clone());
    await response.arrayBuffer();
  } catch (error) {
    record(name, performance.now() - started, false, error.cause?.code || error.message);
    return null;
  }
  record(name, performance.now() - started, expect(response), response.status);
  return response;
}

async function signIn() {
  let body = null;
  const login = await timed(
    "login",
    "/api/auth/login",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "doctor@demo.medpilot.local", password: PASSWORD }) },
    undefined,
    async (response) => {
      body = await response.json().catch(() => null);
    },
  );
  if (!login?.ok || !body) return null;
  return body.token || body.accessToken || body.data?.token || body.data?.accessToken;
}

async function work(index, token, patientIds) {
  const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };

  for (let round = 0; round < ROUNDS; round += 1) {
    await timed("patients", "/api/patients/my", { headers: auth });
    await timed("alerts", "/api/doctor/alerts", { headers: auth });
    const patientId = patientIds[(index + round) % patientIds.length];
    await timed("medSafety", "/api/medication-safety/check", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ patientId, prescription: [{ drugName: "warfarin", dose: "5mg", frequency: "daily" }, { drugName: "aspirin", dose: "75mg", frequency: "daily" }] }),
    });
    // A 429 here is a limiter answering instantly, not the risk model working: it is counted apart and kept out of the timings,
    // and the run fails if more than a few percent were refused (see REJECTED_LIMIT).
    const started = performance.now();
    const response = await fetch(BASE + `/api/predictive/patients/${patientId}/assess`, { method: "POST", headers: auth, body: "{}" }).catch(() => null);
    await response?.arrayBuffer().catch(() => {});
    const elapsed = performance.now() - started;
    if (response?.status === 429) riskRejected += 1;
    else record("risk", elapsed, Boolean(response?.ok), response?.status ?? "network");
  }
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

(async () => {
  const first = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "doctor@demo.medpilot.local", password: PASSWORD }),
  }).then((r) => r.json());
  const token = first.token || first.accessToken || first.data?.token || first.data?.accessToken;
  const mine = await fetch(BASE + "/api/patients/my", { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json());
  const list = Array.isArray(mine) ? mine : Object.values(mine).find(Array.isArray);
  const patientIds = list.map((p) => p.id);

  const started = performance.now();
  // every session signs in together (a burst of password hashing), then all work together: the two are timed apart
  const tokens = await Promise.all(Array.from({ length: SESSIONS }, () => signIn()));
  await Promise.all(tokens.map((token, i) => (token ? work(i, token, patientIds) : null)));
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  console.log(`\n${SESSIONS} concurrent sessions x ${ROUNDS} rounds in ${seconds} s against ${BASE}\n`);
  console.log("request".padEnd(12), "count".padStart(6), "p50 ms".padStart(8), "p95 ms".padStart(8), "max ms".padStart(8), "budget ms".padStart(10), "  verdict");
  let failed = false;
  for (const [name, values] of Object.entries(samples)) {
    const sorted = [...values].sort((a, b) => a - b);
    const p95 = percentile(sorted, 95);
    const budget = BUDGET_MS[name];
    const verdict = p95 <= budget ? "within budget" : "OVER BUDGET";
    if (p95 > budget) failed = true;
    console.log(name.padEnd(12), String(sorted.length).padStart(6), percentile(sorted, 50).toFixed(0).padStart(8), p95.toFixed(0).padStart(8), sorted.at(-1).toFixed(0).padStart(8), String(budget).padStart(10), " ", verdict);
  }
  const riskAttempts = (samples.risk?.length ?? 0) + riskRejected;
  const refusedShare = riskAttempts ? riskRejected / riskAttempts : 0;
  console.log(`\nrisk assessments refused by a limiter (HTTP 429, not timed): ${riskRejected} of ${riskAttempts}`);
  if (refusedShare > REJECTED_LIMIT) {
    failed = true;
    console.log("TOO MANY REFUSED: the risk timings above are not a measurement of 50 concurrent sessions. Start the backend with");
    console.log("  AI_RATE_LIMIT=100000 RISK_ASSESS_MIN_INTERVAL_MS=0   (the per-patient 5 s throttle and the 30 a minute AI limit)");
    console.log("for this run only, then restore the defaults.");
  }
  console.log("\nerrors:", Object.keys(errors).length ? JSON.stringify(errors) : "none");
  process.exit(failed || Object.keys(errors).length ? 1 : 0);
})();
