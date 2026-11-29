// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
// Scale changes to outcome tracking and the clinic overview: chunked reads and a headline-only performance summary give the same answers.
const TEST_DB = process.env.TEST_DATABASE_URL;
const describeDb = TEST_DB ? describe : describe.skip;

if (TEST_DB && !/test/i.test(new URL(TEST_DB).pathname)) {
  throw new Error("TEST_DATABASE_URL must point at a database whose name contains 'test'");
}
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  process.env.CLIENT_URL = "http://localhost:5173";
}

const { summarisePerformance } = require("../utils/riskPerformance");

describe("summarisePerformance without inference", () => {
  // 120 synthetic patients: the probability rises with the label, so both classes have at least 50
  const samples = Array.from({ length: 120 }, (_, i) => {
    const y = i % 2;
    const raw = Math.min(0.95, Math.max(0.05, 0.3 + y * 0.3 + ((i * 37) % 17) / 100));
    return { y, raw, shown: raw, repeat: y && i % 4 === 1 ? 1 : 0 };
  });

  test("everything but the bootstrap figures is identical, and the status is the same", () => {
    const full = summarisePerformance(samples);
    const light = summarisePerformance(samples, { inference: false });
    expect(full.metrics.status).toBe("ok");
    expect(full.metrics.auroc).toBeDefined();
    expect(light.metrics).toEqual({ status: "ok" });
    const { metrics: fullMetrics, ...fullRest } = full;
    const { metrics: lightMetrics, ...lightRest } = light;
    expect(fullMetrics.status).toBe(lightMetrics.status);
    expect(lightRest).toEqual(fullRest);
  });

  test("below the sample rule the answer is the same message either way", () => {
    const few = samples.slice(0, 40);
    expect(summarisePerformance(few, { inference: false })).toEqual(summarisePerformance(few));
  });
});

describeDb("chunked outcome reads and the headline summary (integration)", () => {
  let f;
  let outcome;
  let dashboard;
  const NOW = new Date();

  const addAssessment = (patientId, probability, ageDays) =>
    f.prisma.riskAssessment.create({
      data: {
        patientId,
        doctorId: f.ids.doctor,
        createdAt: f.daysAgo(ageDays),
        inputs: JSON.stringify({ publishedInputs: { hasDiabetes: false } }),
        results: JSON.stringify({ conditions: [{ key: "diabetes", probability }, { key: "kidney", probability: probability / 2 }] }),
        topCategory: "medium",
        settingsVersion: 0,
      },
    });

  beforeAll(async () => {
    f = await require("./helpers/predictiveFixtures").createFixtures();
    outcome = require("../services/riskOutcomeService");
    dashboard = require("../services/clinicDashboardService");
    // seven patients with one or two assessments each and a later HbA1c
    for (let i = 0; i < 7; i += 1) {
      const patient = await f.makePatient();
      await addAssessment(patient.id, 0.2 + i * 0.1, 400);
      if (i % 2 === 0) await addAssessment(patient.id, 0.5, 300);
      await f.addLab(patient.id, "HBA1C", i % 3 === 0 ? 7.1 : 5.4, f.daysAgo(100));
    }
  });
  afterAll(async () => {
    await f.prisma.$disconnect();
  });

  const normalised = (context) => ({
    ...context,
    assessments: [...context.assessments].sort((a, b) => a.id - b.id),
    patients: [...context.patients].sort(([a], [b]) => a - b),
    labsByPatient: [...context.labsByPatient].sort(([a], [b]) => a - b),
  });

  test("reading in chunks of 2 patients gives exactly the context that one big read gives", async () => {
    const whole = await outcome.loadOutcomeContext({ doctorId: f.ids.doctor }, NOW, 30, { chunkSize: 1000 });
    const chunked = await outcome.loadOutcomeContext({ doctorId: f.ids.doctor }, NOW, 30, { chunkSize: 2 });
    expect(whole.assessments).toHaveLength(11);
    expect(normalised(chunked)).toEqual(normalised(whole));
  });

  test("the default chunk size and the full performance answer are unaffected", async () => {
    const full = await outcome.performance({ id: f.ids.doctor, role: "DOCTOR" }, NOW);
    expect(full.conditions.find((c) => c.key === "diabetes")).toMatchObject({ supported: true, n: 7 });
  });

  test("the headline performance has the same counts and status as the full one for every condition", async () => {
    const user = { id: f.ids.doctor, role: "DOCTOR" };
    const full = await outcome.performance(user, NOW);
    const headline = await outcome.performance(user, NOW, { headline: true });
    const strip = (c) => (c.supported ? { key: c.key, n: c.n, confirmed: c.confirmed, status: c.metrics.status } : { key: c.key, supported: false });
    expect(headline.conditions.map(strip)).toEqual(full.conditions.map(strip));
    expect(headline.followUpWindowDays).toBe(full.followUpWindowDays);
  });

  test("the clinic overview reports the same patient counts and status as the full performance answer", async () => {
    const user = { id: f.ids.doctor, role: "DOCTOR" };
    const full = await outcome.performance(user, NOW);
    const view = await dashboard.dashboard(user, NOW);
    for (const c of full.conditions.filter((x) => x.supported)) {
      const shown = view.modelPerformance.conditions.find((x) => x.key === c.key);
      expect(shown).toMatchObject({ supported: true, patientsWithFollowUp: c.n, status: c.metrics.status === "ok" ? "available" : "not_enough_data" });
    }
  });
});
