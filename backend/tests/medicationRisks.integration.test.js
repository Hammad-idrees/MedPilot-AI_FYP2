// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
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

const drug = (drugName, dose, frequency) => ({ drugName, dose, route: "Oral", frequency, duration: "30 days" });

describeDb("medication-linked risk flags (integration)", () => {
  let f;
  let declining; // metformin, losartan, gliclazide, an unknown drug; falling kidney function, high potassium, rising HbA1c, high BP
  let plain; // a recognised drug and nothing in the record that links to it
  let unlisted; // only a drug the database does not know
  let noRx; // results but no prescription

  const get = (patientId, who = "doctor") => f.request.get(`/api/predictive/patients/${patientId}/medication-risks`).set(f.auth(who));
  const flag = (res, signal, drugName) => res.body.flags.find((x) => x.signal === signal && x.drug === drugName);

  beforeAll(async () => {
    f = await require("./helpers/predictiveFixtures").createFixtures();
    const { daysAgo } = f;

    declining = await f.makePatient({ weight: 80, gender: "MALE", dateOfBirth: new Date("1958-05-01") });
    // creatinine climbing steadily over two years: clearance falling towards the metformin limit
    const creatinine = [1.1, 1.2, 1.3, 1.45, 1.55, 1.7, 1.85, 2.0];
    for (const [i, value] of creatinine.entries()) await f.addLab(declining.id, "CREAT", value, daysAgo(700 - i * 95));
    await f.addLab(declining.id, "K", 5.8, daysAgo(14), "HIGH");
    await f.addLab(declining.id, "HBA1C", 8.4, daysAgo(30));
    await f.addVitals(declining.id, daysAgo(60), { systolicBp: 152, diastolicBp: 96, weightKg: 80 });
    await f.addVitals(declining.id, daysAgo(20), { systolicBp: 149, diastolicBp: 94, weightKg: 80 });
    await f.addPrescription(declining.id, [drug("Metformin", "500 mg", "Twice daily"), drug("Losartan", "50 mg", "Once daily"), drug("Gliclazide", "80 mg", "Twice daily"), drug("Zorbex 10 mg", "1 tab", "Once daily")], daysAgo(120));
    await f.addPrescription(declining.id, [drug("Amlodipine", "5 mg", "Once daily")], daysAgo(110));

    plain = await f.makePatient({ weight: 70 });
    await f.addLab(plain.id, "CREAT", 0.9, daysAgo(30));
    await f.addPrescription(plain.id, [drug("Paracetamol", "500 mg", "Three times daily")], daysAgo(10));

    unlisted = await f.makePatient({ weight: 70 });
    await f.addPrescription(unlisted.id, [drug("Qwertyol", "5 mg", "Once daily")], daysAgo(5));

    noRx = await f.makePatient({ weight: 70 });
    await f.addLab(noRx.id, "CREAT", 3.0, daysAgo(10));
  });

  afterAll(async () => {
    await f.prisma.$disconnect();
  });

  describe("access", () => {
    test("another doctor gets 403, a student and a receptionist 403, no token 401, unknown patient 404", async () => {
      expect((await get(declining.id, "otherDoctor")).status).toBe(403);
      expect((await get(declining.id, "student")).status).toBe(403);
      expect((await get(declining.id, "reception")).status).toBe(403);
      expect((await f.request.get(`/api/predictive/patients/${declining.id}/medication-risks`)).status).toBe(401);
      expect((await get(999999)).status).toBe(404);
    });

    test("a patient under 18 is refused", async () => {
      const child = await f.makePatient({ dateOfBirth: new Date(Date.now() - 12 * 365 * 86_400_000) });
      expect((await get(child.id)).status).toBe(400);
    });
  });

  describe("a patient with several signals", () => {
    let res;
    beforeAll(async () => {
      res = await get(declining.id);
    });

    test("responds with the flags, the not-checked list, what was reviewed and the known limits", () => {
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ patientId: declining.id, windowDays: 180 });
      expect(res.body.knownLimits.length).toBeGreaterThan(3);
      expect(res.body.reviewed.map((r) => r.drug).sort()).toEqual(["Amlodipine", "Gliclazide", "Losartan", "Metformin", "Zorbex 10 mg"]);
    });

    test("falling kidney function with metformin: the clearance trend is joined with the drug rule", () => {
      const approaching = flag(res, "renal_threshold_approaching", "Metformin");
      const crossed = flag(res, "renal_threshold_crossed", "Metformin");
      expect(approaching || crossed).toBeDefined();
      const item = approaching || crossed;
      expect(item.message).toMatch(/^Review Metformin/);
      expect(item.evidence[0]).toMatchObject({ measure: "Creatinine clearance (Cockcroft-Gault)", unit: "mL/min" });
    });

    test("a raised potassium on losartan", () => {
      expect(flag(res, "potassium_high", "Losartan")).toMatchObject({ severity: "warning", evidence: [expect.objectContaining({ value: 5.8 })] });
    });

    test("an HbA1c above 7% after the sulfonylurea was prescribed", () => {
      expect(flag(res, "hba1c_above_goal", "Gliclazide")).toMatchObject({ severity: "info" });
    });

    test("two readings at or above 140/90 after amlodipine was prescribed", () => {
      const item = flag(res, "bp_uncontrolled_on_treatment", "Amlodipine");
      expect(item.evidence.map((e) => e.value)).toEqual(["152/96", "149/94"]);
    });

    test("the drug the database does not know is listed as not checked, not left out", () => {
      expect(res.body.notChecked).toEqual([expect.objectContaining({ drug: "Zorbex 10 mg" })]);
      expect(res.body.reviewed.find((r) => r.drug === "Zorbex 10 mg")).toMatchObject({ recognised: false, flagged: false });
    });

    test("every message is worded as a review and carries evidence and a source", () => {
      for (const item of res.body.flags) {
        expect(item.message).toMatch(/^Review /);
        expect(item.evidence.length).toBeGreaterThan(0);
        expect(item.source).toBeTruthy();
      }
    });

    test("it writes nothing", async () => {
      const before = [await f.prisma.alert.count(), await f.prisma.prescriptionRecord.count(), await f.prisma.followUp.count()];
      await get(declining.id);
      expect([await f.prisma.alert.count(), await f.prisma.prescriptionRecord.count(), await f.prisma.followUp.count()]).toEqual(before);
    });
  });

  describe("no flag where there is no signal", () => {
    test("a recognised drug with nothing in the record that links to it gives no flag and no not-checked entry", async () => {
      const res = await get(plain.id);
      expect(res.body.flags).toEqual([]);
      expect(res.body.notChecked).toEqual([]);
      expect(res.body.reviewed).toEqual([expect.objectContaining({ drug: "Paracetamol", recognised: true, flagged: false })]);
    });

    test("a patient with poor kidney function but no prescription gets nothing", async () => {
      const res = await get(noRx.id);
      expect(res.body).toMatchObject({ flags: [], notChecked: [], reviewed: [] });
    });

    test("a prescription older than 180 days is not read", async () => {
      const old = await f.makePatient({ weight: 70 });
      await f.addPrescription(old.id, [drug("Qwertyol", "5 mg", "Once daily")], f.daysAgo(200));
      const res = await get(old.id);
      expect(res.body).toMatchObject({ flags: [], notChecked: [], reviewed: [] });
    });
  });

  test("a drug only the database does not know is the whole answer, and the doctor is told", async () => {
    const res = await get(unlisted.id);
    expect(res.body.flags).toEqual([]);
    expect(res.body.notChecked).toEqual([expect.objectContaining({ drug: "Qwertyol" })]);
    expect(res.body.notChecked[0].reason).toMatch(/not a finding that it is safe/);
  });

  test("a stored drug list that is damaged is skipped without breaking the answer", async () => {
    const odd = await f.makePatient({ weight: 70 });
    await f.prisma.prescriptionRecord.create({ data: { patientId: odd.id, doctorId: f.ids.doctor, drugs: "{not json" } });
    await f.prisma.prescriptionRecord.create({ data: { patientId: odd.id, doctorId: f.ids.doctor, drugs: JSON.stringify([{ dose: "5 mg" }, "text", null, drug("Qwertyol", "5", "daily")]) } });
    const res = await get(odd.id);
    expect(res.status).toBe(200);
    expect(res.body.notChecked.map((n) => n.drug)).toEqual(["Qwertyol"]);
    // what could not be read is counted and reported, not treated as "no medicines"
    expect(res.body.unreadable).toEqual({ prescriptions: 2, entries: 4 });
    expect(res.body.prescriptionsTruncated).toBe(false);
  });

  test("more prescriptions than the read limit is reported, not silently cut", async () => {
    const many = await f.makePatient({ weight: 70 });
    await f.prisma.prescriptionRecord.createMany({
      data: Array.from({ length: 52 }, (_, i) => ({ patientId: many.id, doctorId: f.ids.doctor, createdAt: f.daysAgo(1 + i), drugs: JSON.stringify([drug("Qwertyol", "5 mg", "Once daily")]) })),
    });
    const res = await get(many.id);
    expect(res.body).toMatchObject({ prescriptionsTruncated: true, maxPrescriptions: 50 });
  });

  test("without a recorded weight the renal limits are reported as not evaluated", async () => {
    const heavy = await f.makePatient({ weight: null });
    await f.addLab(heavy.id, "CREAT", 3.0, f.daysAgo(10));
    await f.addPrescription(heavy.id, [drug("Metformin", "500 mg", "Twice daily")], f.daysAgo(10));
    const res = await get(heavy.id);
    expect(res.body.flags).toEqual([]);
    expect(res.body.signalsNotEvaluated).toEqual([expect.objectContaining({ signal: "renal_threshold" })]);
  });
});
