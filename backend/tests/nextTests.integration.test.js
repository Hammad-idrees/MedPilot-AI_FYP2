// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
// The model service is replaced by a fetch stub whose answers depend on the values it is sent.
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

const ENGINE_URL = "http://risk-engine.test";
const realFetch = global.fetch;

const model = { type: "logistic_regression", trainedOn: "test", cvAuc: 0.84, caveat: "test caveat" };
const ok = (condition, probability, imputed = []) => ({
  condition,
  status: "ok",
  probability,
  prevalence: 0.3,
  drivers: [],
  imputed: imputed.map((f) => f),
  imputedInputs: imputed.map((feature) => ({ feature, label: feature, estimate: 1 })),
  outOfRange: [],
  model,
});
const insufficient = (condition) => ({ condition, status: "insufficient_data", message: "Not enough data", missing: ["x"], model });

// Diabetes follows glucose, heart follows cholesterol, kidney follows urea (the other kidney inputs do not move it).
function engineAnswer(features) {
  const absent = (names) => names.filter((n) => features[n] == null);
  return [
    features.glucose == null ? insufficient("diabetes") : ok("diabetes", features.glucose >= 140 ? 0.75 : 0.15, absent(["bmi"])),
    features.totalCholesterol == null ? insufficient("heart") : ok("heart", 0.2),
    features.creatinine == null ? insufficient("kidney") : ok("kidney", features.urea == null ? 0.3 : features.urea >= 20 ? 0.7 : 0.1, absent(["urea", "sodium", "potassium", "hemoglobin"])),
  ];
}

describeDb("next-best-test (integration)", () => {
  let f;
  let calls;
  const stubEngine = (handler = (features) => ({ status: 200, body: { modelVersion: "t", ignoredFields: [], results: engineAnswer(features) } })) => {
    calls = [];
    global.fetch = jest.fn(async (url, init) => {
      const features = JSON.parse(init.body).features;
      calls.push(features);
      const answer = handler(features);
      if (answer.fail) throw new Error("connection refused");
      return { ok: answer.status === 200, status: answer.status, json: async () => answer.body };
    });
  };
  const get = (patientId, who = "doctor") => f.request.get(`/api/predictive/patients/${patientId}/next-tests`).set(f.auth(who));
  const itemOf = (res, key) => res.body.items.find((i) => i.key === key);

  let sparse; // glucose, creatinine, blood pressure; sodium, potassium and haemoglobin recorded; urea, cholesterol and BMI missing
  let empty; // nothing but age and sex
  let guideline; // very high creatinine: the kidney guideline already says high

  beforeAll(async () => {
    process.env.RISK_ENGINE_URL = ENGINE_URL;
    f = await require("./helpers/predictiveFixtures").createFixtures();

    sparse = await f.makePatient();
    await f.addLab(sparse.id, "GLU_F", 100, f.daysAgo(20));
    await f.addLab(sparse.id, "CREAT", 1.0, f.daysAgo(20));
    await f.addLab(sparse.id, "NA", 140, f.daysAgo(20));
    await f.addLab(sparse.id, "K", 4.1, f.daysAgo(20));
    await f.addLab(sparse.id, "HB", 14, f.daysAgo(20));
    await f.addVitals(sparse.id, f.daysAgo(20), { systolicBp: 130, diastolicBp: 80 });

    empty = await f.makePatient();
    guideline = await f.makePatient();
    await f.addLab(guideline.id, "GLU_F", 100, f.daysAgo(20));
    await f.addLab(guideline.id, "CREAT", 4.5, f.daysAgo(20));
    await f.addLab(guideline.id, "NA", 140, f.daysAgo(20));
    await f.addLab(guideline.id, "K", 4.1, f.daysAgo(20));
    await f.addLab(guideline.id, "HB", 9, f.daysAgo(20));
  });

  afterAll(async () => {
    global.fetch = realFetch;
    delete process.env.RISK_ENGINE_URL;
    await f.prisma.$disconnect();
  });

  describe("access", () => {
    beforeEach(() => stubEngine());

    test("the assigned doctor gets a ranking", async () => {
      const res = await get(sparse.id);
      expect(res.status).toBe(200);
      expect(res.body.patientId).toBe(sparse.id);
      expect(res.body.disclaimer).toMatch(/not a forecast/);
    });

    test("another doctor gets 403 and the model service is never called", async () => {
      const res = await get(sparse.id, "otherDoctor");
      expect(res.status).toBe(403);
      expect(calls).toHaveLength(0);
    });

    test.each(["reception", "student", "admin"])("%s gets 403", async (who) => {
      expect((await get(sparse.id, who)).status).toBe(403);
    });

    test("no token gets 401, an unknown patient 404, a bad id 400", async () => {
      expect((await f.request.get(`/api/predictive/patients/${sparse.id}/next-tests`)).status).toBe(401);
      expect((await get(999999)).status).toBe(404);
      expect((await get("abc")).status).toBe(400);
    });

    test("a patient under 18 is refused", async () => {
      const child = await f.makePatient({ dateOfBirth: new Date(Date.now() - 10 * 365 * 86_400_000) });
      const res = await get(child.id);
      expect(res.status).toBe(400);
      expect(calls).toHaveLength(0);
    });
  });

  describe("ranking with the model service answering", () => {
    let res;
    beforeAll(async () => {
      stubEngine();
      res = await get(sparse.id);
    });

    test("an input the model could change its band for is flagged, with the score range it produced", () => {
      const urea = itemOf(res, "urea");
      expect(urea).toMatchObject({ kind: "model", couldChangeCategory: true, target: "lab", labCode: "BUN" });
      expect(urea.expectedRange.input).toEqual({ low: 7, high: 24, unit: "mg/dL" });
      expect(urea.expectedRange.scores).toEqual([expect.objectContaining({ condition: "kidney", lowProbability: 0.1, highProbability: 0.7, lowCategory: "low", highCategory: "high" })]);
      expect(urea.why).toMatch(/Re-scored with 7 and 24 mg\/dL/);
    });

    test("an input the model ignores is reported as unable to change the category", () => {
      expect(res.body.items.find((i) => i.key === "bmi")).toMatchObject({ couldChangeCategory: false });
      const [score] = itemOf(res, "bmi").expectedRange.scores;
      expect(score.lowCategory).toBe(score.highCategory);
      expect(score.lowProbability).toBe(score.highProbability);
    });

    test("an input a model cannot run without ranks above one that could only move the band", () => {
      const cholesterol = itemOf(res, "totalCholesterol");
      expect(cholesterol.priority).toBe("unblocks");
      expect(cholesterol.rank).toBeLessThan(itemOf(res, "urea").rank);
      // Everything that unblocks a score or model ranks above an input that could only move a band. BMI now unblocks FINDRISC, so it is in the
      // first group here; the "ignored input ranks last" case is covered by the ranking unit tests in tests/nextBestTest.test.js.
      const unblockRanks = res.body.items.filter((i) => i.priority === "unblocks").map((i) => i.rank);
      expect(Math.max(...unblockRanks)).toBeLessThan(itemOf(res, "urea").rank);
    });

    test("BMI unblocks FINDRISC, and says so", () => {
      expect(itemOf(res, "bmi").blocks.map((b) => b.id)).toContain("findrisc");
    });

    test("inputs of published scores that are not calculated are listed with where to add them", () => {
      expect(itemOf(res, "waistCm")).toMatchObject({ kind: "published", target: "profile", priority: "unblocks" });
      expect(itemOf(res, "uacr")).toMatchObject({ kind: "published", target: "lab", labCode: "UACR" });
      expect(itemOf(res, "uacr").blocks.map((b) => b.id)).toContain("kfre");
    });

    test("it states plainly that this is a sensitivity analysis", () => {
      expect(res.body.disclaimer).toMatch(/sensitivity analysis of the risk model, not a forecast/);
      expect(res.body).toMatchObject({ engineAvailable: true, engineCallLimit: 12 });
    });

    test("it reads the record and writes nothing", async () => {
      const before = [await f.prisma.riskAssessment.count(), await f.prisma.alert.count(), await f.prisma.followUp.count()];
      await get(sparse.id);
      expect([await f.prisma.riskAssessment.count(), await f.prisma.alert.count(), await f.prisma.followUp.count()]).toEqual(before);
    });

    test("ranks are 1..n without gaps", () => {
      expect(res.body.items.map((i) => i.rank)).toEqual(res.body.items.map((_, i) => i + 1));
    });
  });

  test("a guideline that already puts the condition at high means no test could change the shown category", async () => {
    stubEngine();
    const res = await get(guideline.id);
    expect(itemOf(res, "urea")).toMatchObject({ couldChangeCategory: false });
    expect(itemOf(res, "urea").expectedRange.scores[0]).toMatchObject({ baselineCategory: "high", lowCategory: "high", highCategory: "high" });
  });

  describe("limits on the number of model calls", () => {
    test("a record with many missing inputs uses at most 12 calls and says how many inputs were not tested", async () => {
      stubEngine();
      const res = await get(empty.id);
      expect(calls.length).toBeLessThanOrEqual(12);
      expect(calls).toHaveLength(11);
      expect(res.body.testedInputs).toBe(5);
      expect(res.body.notTested).toBeGreaterThan(0);
      const untested = res.body.items.filter((i) => i.kinds.includes("model") && i.expectedRange == null);
      expect(untested.length).toBeGreaterThanOrEqual(res.body.notTested);
      expect(untested.every((i) => i.couldChangeCategory === null)).toBe(true);
    });

    test("a record with few missing inputs uses one call for the record plus two per input", async () => {
      stubEngine();
      await get(sparse.id);
      // urea, total cholesterol and BMI are missing from the model inputs
      expect(calls).toHaveLength(1 + 2 * 3);
    });

    test("the scenarios send the record with only that input changed, to the ends of its range", async () => {
      stubEngine();
      await get(sparse.id);
      const urea = calls.filter((c) => c.urea != null).map((c) => c.urea);
      expect(urea.sort((a, b) => a - b)).toEqual([7, 24]);
      const [scenario] = calls.filter((c) => c.urea === 7);
      expect(scenario).toMatchObject({ glucose: 100, creatinine: 1, sodium: 140 });
      expect(scenario.totalCholesterol).toBeUndefined();
    });
  });

  describe("when the model service does not answer", () => {
    test("the ranking comes from the record alone, with engineAvailable false and no effect claimed", async () => {
      stubEngine(() => ({ fail: true }));
      const res = await get(sparse.id);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ engineAvailable: false, testedInputs: 0, scenariosFailed: 0 });
      expect(res.body.engineReason).toMatch(/unreachable/);
      expect(calls).toHaveLength(1);
      expect(res.body.items.length).toBeGreaterThan(0);
      expect(res.body.items.every((i) => i.couldChangeCategory === null && i.expectedRange === null)).toBe(true);
      expect(itemOf(res, "urea").blocks[0].effect).toBe("missing_input");
      expect(itemOf(res, "waistCm")).toBeDefined();
    });

    test("with RISK_ENGINE_URL unset it behaves the same", async () => {
      delete process.env.RISK_ENGINE_URL;
      try {
        const res = await get(sparse.id);
        expect(res.body.engineAvailable).toBe(false);
        expect(res.body.items.length).toBeGreaterThan(0);
      } finally {
        process.env.RISK_ENGINE_URL = ENGINE_URL;
      }
    });

    test("if only the scenario calls fail, those inputs are left untested and the failure is counted", async () => {
      stubEngine((features) => (features.urea != null ? { fail: true } : { status: 200, body: { modelVersion: "t", ignoredFields: [], results: engineAnswer(features) } }));
      const res = await get(sparse.id);
      expect(res.body.engineAvailable).toBe(true);
      expect(res.body.scenariosFailed).toBe(1);
      expect(itemOf(res, "urea")).toMatchObject({ couldChangeCategory: null, expectedRange: null });
      expect(itemOf(res, "bmi").expectedRange).not.toBeNull();
    });

    test("an engine that rejects the values with 422 degrades the same way", async () => {
      stubEngine(() => ({ status: 422, body: { detail: "glucose out of range" } }));
      const res = await get(sparse.id);
      expect(res.body.engineAvailable).toBe(false);
      expect(res.body.engineReason).toMatch(/could not score/);
    });
  });

  describe("overdue care gaps and stale values", () => {
    test("an overdue care gap is listed with where to record the result, and merged with the input it belongs to", async () => {
      stubEngine();
      const diabetic = await f.makePatient();
      await f.prisma.riskProfile.create({ data: { patientId: diabetic.id, hasDiabetes: true } });
      await f.addLab(diabetic.id, "HBA1C", 7.9, f.daysAgo(300));
      await f.addLab(diabetic.id, "CREAT", 1.0, f.daysAgo(500));
      const res = await get(diabetic.id);

      const hba1c = itemOf(res, "gap:hba1c-monitoring");
      expect(hba1c).toMatchObject({ kind: "care_gap", priority: "overdue", labCode: "HBA1C", target: "lab" });
      expect(hba1c.why).toMatch(/Last done/);

      // creatinine is both stale for the model and an overdue annual kidney check: one line, both reasons
      const creatinine = itemOf(res, "creatinine");
      expect(creatinine.kinds).toEqual(expect.arrayContaining(["model", "care_gap"]));
      expect(creatinine.blocks.map((b) => b.effect)).toEqual(expect.arrayContaining(["stale", "overdue"]));
      expect(res.body.items.filter((i) => i.key.startsWith("gap:egfr-annual"))).toHaveLength(0);
    });

    test("a result a year old is stale, and a stale result is not re-scored", async () => {
      stubEngine();
      const old = await f.makePatient();
      await f.addLab(old.id, "GLU_F", 100, f.daysAgo(400));
      await f.addLab(old.id, "CREAT", 1.0, f.daysAgo(10));
      const res = await get(old.id);
      const glucose = itemOf(res, "glucose");
      expect(glucose.blocks.every((b) => b.effect === "stale")).toBe(true);
      expect(glucose.expectedRange).toBeNull();
      expect(glucose.priority).toBe("stale");
      expect(calls.every((c) => c.glucose === 100 || c.glucose === undefined)).toBe(true);
    });
  });
});
