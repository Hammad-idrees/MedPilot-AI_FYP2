// Response time of the differential diagnosis through the API (the report's budget: under 5 s), against the REAL external model.
// The backend must be started with AI_ENGINE_URL pointing at it (and the model must be up). No dependencies.
//   E2E_DEMO_PASSWORD=...  RUNS=20  CONCURRENCY=1  BASE_URL=http://localhost:5173  node load/diagnosis-latency.js
// CONCURRENCY above 1 sends that many requests at once (the AI rate limit is 30 a minute per address: raise AI_RATE_LIMIT for it).
const BASE = process.env.BASE_URL || "http://localhost:5173";
const RUNS = Number(process.env.RUNS || 20);
const CONCURRENCY = Number(process.env.CONCURRENCY || 1);
const BUDGET_MS = 5000;
const PASSWORD = process.env.E2E_DEMO_PASSWORD;
if (!PASSWORD) throw new Error("Set E2E_DEMO_PASSWORD");

const CASES = [
  { chiefComplaint: "Fever and productive cough for 3 days", symptoms: ["fever", "cough", "shortness of breath"], additionalNotes: "Smoker, no known allergies" },
  { chiefComplaint: "Chest pain on exertion", symptoms: ["chest pain", "sweating", "left arm pain"], additionalNotes: "" },
  { chiefComplaint: "Increased thirst and weight loss", symptoms: ["polyuria", "polydipsia", "fatigue"], additionalNotes: "Random glucose high" },
  { chiefComplaint: "Severe headache with neck stiffness", symptoms: ["headache", "neck stiffness", "photophobia", "fever"], additionalNotes: "" },
];

const json = { "content-type": "application/json" };

(async () => {
  const login = await fetch(BASE + "/api/auth/login", { method: "POST", headers: json, body: JSON.stringify({ email: "doctor@demo.medpilot.local", password: PASSWORD }) }).then((r) => r.json());
  const token = login.token || login.accessToken || login.data?.token || login.data?.accessToken;
  const auth = { ...json, authorization: `Bearer ${token}` };
  const mine = await fetch(BASE + "/api/patients/my", { headers: auth }).then((r) => r.json());
  const patients = Array.isArray(mine) ? mine : Object.values(mine).find(Array.isArray);

  const health = await fetch(BASE + "/api/ai-engine/health", { headers: auth }).then((r) => r.json()).catch(() => ({}));
  console.log("model health:", JSON.stringify(health));
  if (health.status && health.status !== "online") throw new Error("The external model is not reachable: set AI_ENGINE_URL on the backend first.");

  const times = [];
  const failures = {};
  let next = 0;
  const worker = async () => {
    while (next < RUNS) {
      const i = next++;
      const patient = patients[i % patients.length];
      const started = performance.now();
      const response = await fetch(BASE + "/api/clinical-support/diagnosis", {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ patientId: patient.id, age: 45, gender: "MALE", ...CASES[i % CASES.length] }),
      }).catch((error) => ({ ok: false, status: error.cause?.code || "network" }));
      const ms = performance.now() - started;
      if (response.ok) times.push(ms);
      else failures[response.status] = (failures[response.status] || 0) + 1;
      console.log(`run ${String(i + 1).padStart(2)}: ${response.ok ? "ok" : "FAILED " + response.status}  ${(ms / 1000).toFixed(2)} s`);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const sorted = [...times].sort((a, b) => a - b);
  const pick = (p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
  console.log(`\n${times.length}/${RUNS} succeeded at concurrency ${CONCURRENCY}; failures: ${JSON.stringify(failures)}`);
  if (sorted.length) console.log(`p50 ${(pick(50) / 1000).toFixed(2)} s   p95 ${(pick(95) / 1000).toFixed(2)} s   max ${(sorted.at(-1) / 1000).toFixed(2)} s   budget ${BUDGET_MS / 1000} s -> ${pick(95) <= BUDGET_MS ? "within budget" : "OVER BUDGET"}`);
  process.exit(sorted.length === RUNS && pick(95) <= BUDGET_MS ? 0 : 1);
})();
