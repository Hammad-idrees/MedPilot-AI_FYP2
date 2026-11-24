// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
// Shadow-mode outcomes, performance and local recalibration. All outcome data below are SYNTHETIC fixtures created
// inside this test; nothing like it exists in the demo database.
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

const { tokenFor } = require("./helpers/session");
const { makeRng } = require("../utils/riskMetrics");

const ENGINE_URL = "http://risk-engine.test";
const realFetch = global.fetch;
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY_MS);
const RANK = { low: 0, medium: 1, high: 2 };

const mlOk = (condition, probability) => ({
  condition,
  status: "ok",
  probability,
  prevalence: 0.35,
  drivers: [],
  imputed: [],
  outOfRange: [],
  model: { type: "logistic_regression", trainedOn: "test", cvAuc: 0.84, caveat: "test" },
});

describeDb("shadow-mode outcomes and local recalibration (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  let cnic = 0;

  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
  const makePatient = (assignedDoctorId, data = {}) =>
    prisma.patient.create({
      data: {
        fullName: "Synthetic",
        gender: "MALE",
        phoneNumber: "0300",
        bloodGroup: "O+",
        dateOfBirth: new Date("1970-04-01"),
        cnic: `35202-8${String((cnic += 1)).padStart(6, "0")}-1`,
        createdByReceptionistId: ids.reception,
        assignedDoctorId,
        ...data,
      },
    });
  const addLab = (patientId, testCode, value, when) =>
    prisma.labReport.create({
      data: { patientId, enteredById: ids.doctor, reportDate: when, results: { create: [{ testCode, testName: testCode, value, unit: "", flag: "NORMAL" }] } },
    });
  const addAssessment = (patientId, probability, { ageDays = 200, knownDiabetes = null, rawProbability } = {}) =>
    prisma.riskAssessment.create({
      data: {
        patientId,
        doctorId: ids.doctor,
        createdAt: daysAgo(ageDays),
        inputs: JSON.stringify({ publishedInputs: { hasDiabetes: knownDiabetes } }),
        results: JSON.stringify({
          conditions: [{ key: "diabetes", probability, ...(rawProbability !== undefined ? { rawProbability } : {}) }],
        }),
        topCategory: "medium",
        settingsVersion: 0,
      },
    });

  // One synthetic diabetes patient: scored `probability`, then a later HbA1c that is abnormal (7.0) or not (5.4).
  async function seedDiabetesPatient(doctorId, probability, confirmed) {
    const patient = await makePatient(doctorId);
    await addAssessment(patient.id, probability);
    await addLab(patient.id, "HBA1C", confirmed ? 7.0 : 5.4, daysAgo(100));
    return patient;
  }
  const inBatches = async (count, make, size = 20) => {
    for (let i = 0; i < count; i += size) await Promise.all(Array.from({ length: Math.min(size, count - i) }, (_, k) => make(i + k)));
  };

  const get = (path, who) => request.get(`/api/predictive${path}`).set(auth(who));
  const post = (path, body, who = "admin") => request.post(`/api/predictive${path}`).set(auth(who)).send(body);
  const diabetesOf = (res) => res.body.conditions.find((c) => c.key === "diabetes");
  const engineWith = (probabilities) => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ modelVersion: "t", ignoredFields: [], results: Object.entries(probabilities).map(([c, p]) => mlOk(c, p)) }),
    }));
  };
  const clearSettings = () => prisma.$executeRawUnsafe('TRUNCATE "RiskSettingsHistory","RiskSettings","RiskRecalibration" RESTART IDENTITY CASCADE');

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe(
      'TRUNCATE "AuditLog","FollowUp","Alert","RiskProfile","RiskAssessment","LabResult","LabReport","Vitals","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    const users = {
      admin: await makeUser({ fullName: "Admin", email: "admin@t.io", role: "SYSTEM_ADMIN" }),
      doctor: await makeUser({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" }),
      otherDoctor: await makeUser({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" }),
      reception: await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" }),
      student: await makeUser({ fullName: "Stu", email: "s@t.io", role: "STUDENT" }),
    };
    for (const [key, user] of Object.entries(users)) {
      ids[key] = user.id;
      tokens[key] = await tokenFor(prisma, user.id);
    }

    // Doctor A: 200 usable diabetes patients, 90 with a later abnormal result. Scores run too high: both groups score 0.3-0.9.
    // With doctor B's 10 the clinic has 100 and 110, enough for an intercept-only proposal (100 each is the minimum).
    const rng = makeRng(17);
    await inBatches(200, (i) => seedDiabetesPatient(ids.doctor, Math.round((0.3 + rng() * 0.6) * 1000) / 1000, i < 90));
    // Doctor B: 10 usable patients, all with a later abnormal result.
    await inBatches(10, () => seedDiabetesPatient(ids.otherDoctor, 0.7, true));

    // Doctor A's patients that must be excluded, one reason each (kept distinct so every branch is counted once).
    const prevalent = await Promise.all([makePatient(ids.doctor), makePatient(ids.doctor), makePatient(ids.doctor)]);
    await Promise.all(
      prevalent.map(async (p, i) => {
        await addAssessment(p.id, 0.8);
        if (i < 2) await addLab(p.id, "HBA1C", 7.4, daysAgo(300)); // met the definition before the assessment
        await addLab(p.id, "HBA1C", 7.6, daysAgo(100));
        if (i === 2) await prisma.riskAssessment.updateMany({ where: { patientId: p.id }, data: { inputs: JSON.stringify({ publishedInputs: { hasDiabetes: true } }) } });
      }),
    );
    const noFollowUp = await makePatient(ids.doctor);
    await addAssessment(noFollowUp.id, 0.6);
    await addLab(noFollowUp.id, "HBA1C", 5.2, daysAgo(400)); // earlier normal result only
    const noProbability = await makePatient(ids.doctor);
    await addAssessment(noProbability.id, null);
    await addLab(noProbability.id, "HBA1C", 7.2, daysAgo(100));
    const tooRecent = await makePatient(ids.doctor);
    await addAssessment(tooRecent.id, 0.9, { ageDays: 30 });
    await addLab(tooRecent.id, "HBA1C", 8, daysAgo(5));
  }, 120000);

  beforeEach(async () => {
    process.env.RISK_ENGINE_URL = ENGINE_URL;
    await prisma.riskRecalibration.deleteMany();
    await prisma.riskSettingsHistory.deleteMany();
    await prisma.riskSettings.deleteMany();
  });

  afterEach(() => {
    global.fetch = realFetch;
  });

  afterAll(async () => {
    delete process.env.RISK_ENGINE_URL;
    await clearSettings();
    await prisma.$disconnect();
  });

  describe("GET /performance", () => {
    test("a doctor sees only their own patients, as aggregates, with every exclusion counted", async () => {
      const res = await get("/performance", "doctor");
      expect(res.status).toBe(200);
      expect(res.body.scope).toBe("assigned");
      expect(res.body.followUpWindowDays).toBe(90);
      const diabetes = res.body.conditions.find((c) => c.key === "diabetes");
      expect(diabetes).toMatchObject({ supported: true, n: 200, confirmed: 90, notConfirmed: 110, repeatAbnormal: 0 });
      expect(diabetes.counts).toMatchObject({ already_diagnosed: 3, no_follow_up: 1, no_probability: 1, confirmed: 90, not_confirmed: 110 });
      expect(diabetes.metrics.status).toBe("ok");
      expect(diabetes.metrics.auroc.interval).toMatchObject({ level: 0.95 });
      expect(diabetes.descriptive.meanPredicted).toBeGreaterThan(diabetes.descriptive.observedRate);
      expect(diabetes.bandsUsed).toEqual({ mediumFrom: 0.3, highFrom: 0.6 });
      expect(res.body.caveats.join(" ")).toMatch(/Verification bias/);
      expect(res.body.caveats.join(" ")).toMatch(/single later abnormal test is not a diagnosis.*KDIGO requires abnormality for at least 3 months/);
      expect(diabetes.definition).toMatch(/Later abnormal result.*not a diagnosis/);
      expect(JSON.stringify(res.body.conditions.map((c) => c.definition))).not.toMatch(/[Cc]onfirmed by/);
    });

    test("another doctor sees their own small sample and is refused numbers", async () => {
      const other = await get("/performance", "otherDoctor");
      const diabetes = other.body.conditions.find((c) => c.key === "diabetes");
      expect(diabetes).toMatchObject({ n: 10, confirmed: 10, notConfirmed: 0 });
      expect(diabetes.metrics.status).toBe("not_enough_data");
      expect(diabetes.metrics.message).toMatch(/Not enough data yet/);
      expect(diabetes.metrics).not.toHaveProperty("auroc");
      expect(diabetes.descriptive.message).toMatch(/at least 30/);
    });

    test("an administrator sees the whole clinic and no patient identifiers", async () => {
      const res = await get("/performance", "admin");
      expect(res.status).toBe(200);
      expect(res.body.scope).toBe("clinic");
      expect(res.body.conditions.find((c) => c.key === "diabetes")).toMatchObject({ n: 210, confirmed: 100 });
      const text = JSON.stringify(res.body);
      expect(text).not.toMatch(/patientId|fullName|cnic|Synthetic/);
    });

    test("heart has no structured outcome and says so; kidney has no data yet", async () => {
      const res = await get("/performance", "doctor");
      const heart = res.body.conditions.find((c) => c.key === "heart");
      expect(heart).toMatchObject({ supported: false });
      expect(heart.reason).toMatch(/No structured outcome/);
      expect(heart).not.toHaveProperty("metrics");
      const kidney = res.body.conditions.find((c) => c.key === "kidney");
      expect(kidney).toMatchObject({ supported: true, n: 0 });
      expect(kidney.metrics.status).toBe("not_enough_data");
    });

    test("the follow-up window comes from the settings: a longer window leaves these assessments too young", async () => {
      await request.put("/api/predictive/settings").set(auth("admin")).send({ reason: "longer window", followUpWindowDays: 365 });
      const res = await get("/performance", "doctor");
      expect(res.body.followUpWindowDays).toBe(365);
      expect(res.body.conditions.find((c) => c.key === "diabetes").n).toBe(0);
    });

    test.each(["reception", "student"])("%s is refused", async (who) => {
      expect((await get("/performance", who)).status).toBe(403);
    });
  });

  describe("recalibration", () => {
    test("only an administrator may look at or change it", async () => {
      for (const who of ["doctor", "reception", "student"]) {
        expect((await get("/recalibration", who)).status).toBe(403);
        expect((await post("/recalibration/propose", { condition: "diabetes" }, who)).status).toBe(403);
        expect((await post("/recalibration/1/activate", { confirm: true }, who)).status).toBe(403);
        expect((await post("/recalibration/1/retire", {}, who)).status).toBe(403);
      }
      expect(await prisma.riskRecalibration.count()).toBe(0);
    });

    test("the status lists what the data allow, with the reason when they do not", async () => {
      const res = await get("/recalibration", "admin");
      expect(res.status).toBe(200);
      const byKey = Object.fromEntries(res.body.conditions.map((c) => [c.condition, c]));
      expect(byKey.diabetes.eligibility).toMatchObject({ kinds: ["intercept"], counts: { confirmed: 100, notConfirmed: 110 } });
      expect(byKey.diabetes.eligibility.reason).toMatch(/slope adjustment needs at least 200/);
      expect(byKey.kidney.eligibility.kinds).toEqual([]);
      expect(byKey.kidney.eligibility.reason).toMatch(/needs at least 100 patients with a later abnormal result/);
      expect(byKey.heart).toMatchObject({ supported: false });
    });

    test("a proposal is refused with the reason when there are too few outcomes, and nothing is stored", async () => {
      const res = await post("/recalibration/propose", { condition: "kidney" });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ proposed: false, condition: "kidney" });
      expect(res.body.reason).toMatch(/needs at least 100 patients with a later abnormal result and 100 with none/);
      expect(await prisma.riskRecalibration.count()).toBe(0);
    });

    test("heart cannot be recalibrated, and bad requests are rejected", async () => {
      const heart = await post("/recalibration/propose", { condition: "heart" });
      expect(heart.status).toBe(400);
      expect(JSON.stringify(heart.body)).toMatch(/No structured outcome|condition must be/);
      expect((await post("/recalibration/propose", { condition: "asthma" })).status).toBe(400);
      expect((await post("/recalibration/propose", { condition: "diabetes", kind: "intercept_slope" })).body.proposed).toBe(false);
      expect((await post("/recalibration/abc/activate", { confirm: true })).status).toBe(400);
      expect((await post("/recalibration/999/activate", { confirm: true })).status).toBe(404);
    });

    test("propose, activate, use, replace and retire: the full path", async () => {
      // propose
      const proposal = await post("/recalibration/propose", { condition: "diabetes" });
      expect(proposal.status).toBe(200);
      expect(proposal.body.proposed).toBe(true);
      const first = proposal.body.recalibration;
      expect(first).toMatchObject({ condition: "diabetes", kind: "intercept", slope: 1, status: "PROPOSED", nEvents: 100, nNonEvents: 110 });
      expect(first.outcomeCaveat).toMatch(/single later abnormal test is not a diagnosis/);
      expect(first.intercept).toBeLessThan(-0.2); // scores run too high, so the shift is downwards
      expect(first.interval.intercept.low).toBeLessThan(first.intercept);
      expect(first.apparent.after.meanPredicted).toBeCloseTo(first.apparent.after.observedRate, 2);
      expect(Math.abs(first.crossValidated.interceptAfter)).toBeLessThan(Math.abs(first.crossValidated.interceptBefore));

      // a proposal changes nothing a doctor sees
      engineWith({ diabetes: 0.72, heart: 0.4, kidney: 0.4 });
      const patient = await makePatient(ids.doctor, { fullName: "Assess Me" });
      await addLab(patient.id, "HBA1C", 8.4, daysAgo(2)); // guideline: diabetes range
      let res = await post(`/patients/${patient.id}/assess`, {}, "doctor");
      expect(diabetesOf(res).locallyAdjusted).toBeUndefined();
      expect(diabetesOf(res).probability).toBe(0.72);

      // activation needs the explicit confirmation
      for (const body of [{}, { confirm: false }, { confirm: "yes" }]) {
        expect((await post(`/recalibration/${first.id}/activate`, body)).status).toBe(400);
      }
      expect((await prisma.riskRecalibration.findUnique({ where: { id: first.id } })).status).toBe("PROPOSED");
      const activated = await post(`/recalibration/${first.id}/activate`, { confirm: true });
      expect(activated.status).toBe(200);
      expect(activated.body.recalibration).toMatchObject({ id: first.id, status: "ACTIVE", activatedById: ids.admin });
      expect(activated.body.recalibration.activatedAt).toBeTruthy();
      expect((await post(`/recalibration/${first.id}/activate`, { confirm: true })).status).toBe(409);

      // audit-logged
      let audit = null;
      for (let i = 0; i < 20 && !audit; i += 1) {
        audit = await prisma.auditLog.findFirst({ where: { action: "RISK_RECALIBRATION_ACTIVATE" } });
        if (!audit) await new Promise((r) => setTimeout(r, 50));
      }
      expect(audit).toMatchObject({ userId: ids.admin, statusCode: 200 });

      // the next assessment is adjusted, keeps the raw score, and still respects the guideline
      {
        res = await post(`/patients/${patient.id}/assess`, {}, "doctor");
        const diabetes = diabetesOf(res);
        const expected = 1 / (1 + Math.exp(-(first.intercept + Math.log(0.72 / 0.28))));
        expect(diabetes).toMatchObject({ locallyAdjusted: true, rawProbability: 0.72, recalibration: { id: first.id } });
        expect(diabetes.probability).toBeCloseTo(expected, 8);
        expect(diabetes.probability).toBeLessThan(0.72);
        expect(diabetes.ml.rawProbabilityInterval).toBeDefined();
        expect(diabetes.summary).toMatch(/locally adjusted from the original 72%/);
        expect(RANK[diabetes.category]).toBeGreaterThanOrEqual(RANK[diabetes.guideline.category]);
        expect(diabetes.guideline.category).not.toBe("low");
        const heart = res.body.conditions.find((c) => c.key === "heart");
        expect(heart.locallyAdjusted).toBeUndefined();
        expect(heart.probability).toBe(0.4);
        expect(res.body.recalibrations).toEqual([{ condition: "diabetes", id: first.id }]);
        const stored = JSON.parse((await prisma.riskAssessment.findUnique({ where: { id: res.body.id } })).results);
        expect(stored.recalibrations).toEqual([{ condition: "diabetes", id: first.id }]);
        expect(stored.conditions.find((c) => c.key === "diabetes")).toMatchObject({ rawProbability: 0.72, locallyAdjusted: true });
      }

      // history shows both numbers
      const history = await get(`/patients/${patient.id}/history`, "doctor");
      expect(history.body.assessments[0].conditions.find((c) => c.key === "diabetes")).toMatchObject({ locallyAdjusted: true, rawProbability: 0.72 });

      // what-if uses the same adjustment for before and after
      const whatIf = await post(`/patients/${patient.id}/what-if`, { changes: { systolicBp: 120 } }, "doctor");
      expect(whatIf.status).toBe(200);
      const wd = whatIf.body.conditions.find((c) => c.key === "diabetes");
      expect(wd).toMatchObject({ locallyAdjusted: true, rawBefore: 0.72, rawAfter: 0.72, recalibrationId: first.id });
      expect(wd.before).toBeCloseTo(diabetesOf(res).probability, 8);
      expect(wd.after).toBeCloseTo(wd.before, 8);

      // a second proposal, activated, retires the first: only one ACTIVE per condition
      const second = (await post("/recalibration/propose", { condition: "diabetes" })).body.recalibration;
      expect(second.id).not.toBe(first.id);
      expect((await post(`/recalibration/${second.id}/activate`, { confirm: true })).status).toBe(200);
      const rows = await prisma.riskRecalibration.findMany({ where: { condition: "diabetes" }, orderBy: { id: "asc" } });
      expect(rows.map((r) => r.status)).toEqual(["RETIRED", "ACTIVE"]);
      expect(rows[0].deactivatedAt).toBeTruthy();
      expect(rows[0].notes).toMatch(/Replaced by recalibration/);
      await expect(
        prisma.riskRecalibration.create({ data: { condition: "diabetes", kind: "intercept", intercept: -0.1, slope: 1, nEvents: 30, nNonEvents: 30, details: "{}", status: "ACTIVE" } }),
      ).rejects.toMatchObject({ code: "P2002" });
      expect((await post(`/recalibration/${first.id}/activate`, { confirm: true })).status).toBe(409); // a retired one is not reactivated

      // retire: the model's own score comes back
      const retired = await post(`/recalibration/${second.id}/retire`, { notes: "Back to the model's own scores" });
      expect(retired.status).toBe(200);
      expect(retired.body.recalibration).toMatchObject({ status: "RETIRED", notes: "Back to the model's own scores" });
      expect((await post(`/recalibration/${second.id}/retire`, {})).status).toBe(409);
      res = await post(`/patients/${patient.id}/assess`, {}, "doctor");
      expect(diabetesOf(res).locallyAdjusted).toBeUndefined();
      expect(diabetesOf(res).probability).toBe(0.72);
      expect(res.body.recalibrations).toEqual([]);

      const status = await get("/recalibration", "admin");
      const diabetesStatus = status.body.conditions.find((c) => c.condition === "diabetes");
      expect(diabetesStatus.active).toBeNull();
      expect(diabetesStatus.recentlyRetired.length).toBe(2);
    });

    test("a newer proposal replaces an unused one, and a proposal can be discarded", async () => {
      const a = (await post("/recalibration/propose", { condition: "diabetes" })).body.recalibration;
      const b = (await post("/recalibration/propose", { condition: "diabetes" })).body.recalibration;
      const rows = await prisma.riskRecalibration.findMany({ orderBy: { id: "asc" } });
      expect(rows.map((r) => [r.id, r.status])).toEqual([[a.id, "RETIRED"], [b.id, "PROPOSED"]]);
      expect((await post(`/recalibration/${b.id}/retire`, {})).status).toBe(200);
      expect((await prisma.riskRecalibration.findUnique({ where: { id: b.id } })).notes).toBe("Discarded");
    });

    test("when the model service is down nothing is adjusted and no probability is invented", async () => {
      const proposal = (await post("/recalibration/propose", { condition: "diabetes" })).body.recalibration;
      await post(`/recalibration/${proposal.id}/activate`, { confirm: true });
      global.fetch = jest.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }));
      const patient = await makePatient(ids.doctor, { fullName: "Engine Down" });
      const res = await post(`/patients/${patient.id}/assess`, {}, "doctor");
      expect(res.status).toBe(201);
      expect(res.body.mlAvailable).toBe(false);
      expect(res.body.recalibrations).toEqual([]);
      expect(res.body.conditions.every((c) => c.locallyAdjusted === undefined)).toBe(true);
    });
  });

  describe("outcomes use the stored raw probability", () => {
    test("an assessment that was itself locally adjusted is judged on the model's own probability", async () => {
      const doctor = await makeUser({ fullName: "Dr C", email: "c@t.io", role: "DOCTOR" });
      const doctorToken = await tokenFor(prisma, doctor.id);
      const p = await makePatient(doctor.id);
      await addAssessment(p.id, 0.4, { rawProbability: 0.8 });
      await addLab(p.id, "HBA1C", 7.1, daysAgo(100));
      const res = await request.get("/api/predictive/performance").set({ Authorization: `Bearer ${doctorToken}` });
      const diabetes = res.body.conditions.find((c) => c.key === "diabetes");
      expect(diabetes.n).toBe(1);
      expect(diabetes.shown).toBeNull(); // below the descriptive minimum there is nothing to show, and no number is invented
    });
  });
});
