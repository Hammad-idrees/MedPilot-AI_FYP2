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

const { tokenFor } = require("./helpers/session");

describeDb("decision support: calculators, treatment plans, lab interpretation (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const base = "/api/decision-support";

  const calc = (id, inputs, who = "doctor") => request.post(`${base}/calculators/${id}`).set(auth(who)).send({ inputs });
  const plan = (body, patientId = ids.patient, who = "doctor") => request.post(`${base}/patients/${patientId}/treatment-plan`).set(auth(who)).send(body);
  const labs = (patientId, results, who = "doctor") => request.post("/api/clinical-data/labs").set(auth(who)).send({ patientId, results });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    const { seedReferenceRanges } = require("../database/seedReferenceRanges");
    await prisma.$executeRawUnsafe(
      'TRUNCATE "Alert","FollowUp","AuditLog","Session","RiskAssessment","PrescriptionRecord","LabResult","LabReport","Vitals","Visit","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    await seedReferenceRanges();

    const mk = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
    const users = {
      doctor: await mk({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" }),
      otherDoctor: await mk({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" }),
      reception: await mk({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" }),
      student: await mk({ fullName: "Stu", email: "s@t.io", role: "STUDENT" }),
    };
    ids.doctor = users.doctor.id;
    ids.otherDoctor = users.otherDoctor.id;
    for (const [key, user] of Object.entries(users)) tokens[key] = await tokenFor(prisma, user.id);

    const mkPatient = (data) =>
      prisma.patient.create({
        data: { dateOfBirth: new Date("1970-04-02"), gender: "MALE", bloodGroup: "A+", phoneNumber: "0300-0000000", createdByReceptionistId: users.reception.id, weight: 82, ...data },
      });
    ids.patient = (
      await mkPatient({ fullName: "Plan Patient", cnic: "11111-1111111-1", assignedDoctorId: ids.doctor, allergies: "penicillin", currentMedications: "warfarin", chronicDiseases: "Type 2 diabetes, hypertension" })
    ).id;
    ids.clean = (await mkPatient({ fullName: "Clean Patient", cnic: "22222-2222222-2", assignedDoctorId: ids.doctor })).id;
    ids.stranger = (await mkPatient({ fullName: "Other Doctors Patient", cnic: "33333-3333333-3", assignedDoctorId: ids.otherDoctor })).id;

    await prisma.vitals.create({ data: { patientId: ids.patient, recordedById: ids.doctor, systolicBp: 152, diastolicBp: 96 } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("access", () => {
    test("every route is for doctors only", async () => {
      const paths = [
        ["get", `${base}/calculators`],
        ["get", `${base}/guidelines`],
        ["get", `${base}/patients/${ids.patient}/calculator-inputs`],
        ["get", `${base}/patients/${ids.patient}/lab-interpretation`],
        ["post", `${base}/calculators/bmi`],
        ["post", `${base}/patients/${ids.patient}/treatment-plan`],
      ];
      for (const [method, path] of paths) {
        expect((await request[method](path)).status).toBe(401);
        for (const who of ["reception", "student"]) {
          expect([method, path, (await request[method](path).set(auth(who))).status]).toEqual([method, path, 403]);
        }
      }
    });

    test("patient tools refuse another doctor's patient", async () => {
      expect((await request.get(`${base}/patients/${ids.stranger}/calculator-inputs`).set(auth("doctor"))).status).toBe(403);
      expect((await request.get(`${base}/patients/${ids.stranger}/lab-interpretation`).set(auth("doctor"))).status).toBe(403);
      expect((await plan({ conditionId: "hypertension" }, ids.stranger)).status).toBe(403);
      expect((await request.get(`${base}/patients/99999/lab-interpretation`).set(auth("doctor"))).status).toBe(404);
    });

    test("no match or an unknown condition still checks who is asking", async () => {
      expect((await plan({ diagnosis: "xyzzy" }, ids.stranger)).status).toBe(403);
    });
  });

  describe("calculators", () => {
    test("lists them with their inputs", async () => {
      const res = await request.get(`${base}/calculators`).set(auth("doctor"));
      expect(res.status).toBe(200);
      expect(res.body.calculators.map((c) => c.id)).toContain("ascvd-10yr");
      expect(res.body.calculators.find((c) => c.id === "bmi").inputs.map((i) => i.name)).toEqual(["weightKg", "heightCm"]);
    });

    test("runs one", async () => {
      const res = await calc("bmi", { weightKg: 70, heightCm: 175 });
      expect(res.status).toBe(200);
      expect(res.body.result).toMatchObject({ id: "bmi", value: 22.9, category: "Normal weight" });
      expect(res.body.result.basis).toBeTruthy();
    });

    test("rejects bad inputs with a message naming the field", async () => {
      const res = await calc("bmi", { weightKg: 70, heightCm: 5 });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Height must be between 50 and 260 cm/);
      expect((await calc("curb65", {})).body.message).toMatch(/Blood urea nitrogen is required/);
    });

    test("rejects an unknown calculator and a body that is not an object", async () => {
      expect((await calc("nope", {})).status).toBe(400);
      expect((await request.post(`${base}/calculators/bmi`).set(auth("doctor")).send({ inputs: [1] })).status).toBe(400);
      expect((await request.post(`${base}/calculators/bmi`).set(auth("doctor")).send({})).status).toBe(400);
    });

    test("running one is audited, with the calculator named by pattern and no values", async () => {
      await calc("bmi", { weightKg: 70, heightCm: 175 });
      let rows = [];
      for (let i = 0; i < 50 && rows.length === 0; i += 1) {
        rows = await prisma.auditLog.findMany({ where: { route: "/api/decision-support/calculators/:id", userId: ids.doctor } });
        if (rows.length === 0) await new Promise((r) => setTimeout(r, 40));
      }
      expect(rows[0]).toMatchObject({ action: "WRITE", method: "POST", statusCode: 200 });
      expect(JSON.stringify(rows)).not.toMatch(/175|weightKg/);
    });

  });

  describe("calculator inputs from the record", () => {
    beforeAll(async () => {
      await labs(ids.patient, [
        { testCode: "CREAT", value: 1.4 },
        { testCode: "CHOL", value: 232 },
        { testCode: "HDL", value: 38 },
        { testCode: "BUN", value: 24 },
      ]);
    });

    test("offers values with where they came from, and condition hints to confirm", async () => {
      const res = await request.get(`${base}/patients/${ids.patient}/calculator-inputs`).set(auth("doctor"));
      expect(res.status).toBe(200);
      expect(res.body.inputs).toMatchObject({ sex: "MALE", weightKg: 82, systolicBp: 152, diastolicBp: 96, creatinine: 1.4, totalCholesterol: 232, hdl: 38, bun: 24 });
      expect(res.body.inputs.age).toBeGreaterThan(50);
      expect(res.body.hints).toEqual({ diabetes: true, hypertension: true });
      expect(res.body.provenance.systolicBp.source).toBe("vitals");
    });

    test("omits what is not on record and never includes the patient's name", async () => {
      const res = await request.get(`${base}/patients/${ids.clean}/calculator-inputs`).set(auth("doctor"));
      expect(res.body.inputs.systolicBp).toBeUndefined();
      expect(res.body.inputs.creatinine).toBeUndefined();
      expect(res.body.hints).toEqual({});
      expect(JSON.stringify(res.body)).not.toMatch(/Clean Patient|Plan Patient/);
    });

    test("the prefilled values run straight through a calculator", async () => {
      const { inputs } = (await request.get(`${base}/patients/${ids.patient}/calculator-inputs`).set(auth("doctor"))).body;
      const res = await calc("cockcroft-gault", { age: inputs.age, weightKg: inputs.weightKg, creatinine: inputs.creatinine, sex: inputs.sex });
      expect(res.status).toBe(200);
      expect(res.body.result.value).toBeGreaterThan(0);
    });
  });

  describe("treatment plans", () => {
    test("lists the guideline catalogue with its review status", async () => {
      const res = await request.get(`${base}/guidelines`).set(auth("doctor"));
      expect(res.body.guidelines.length).toBeGreaterThanOrEqual(10);
      expect(res.body.reviewStatus.reviewed).toBe(false);
    });

    test("matches a diagnosis, runs every regimen through the patient's safety check, and marks blocked ones", async () => {
      const res = await plan({ diagnosis: "Community-acquired pneumonia" });
      expect(res.status).toBe(200);
      const { plan: p } = res.body;
      expect(p.matched).toBe(true);
      expect(p.match).toEqual({ by: "diagnosis", matchedAlias: expect.any(String) });
      expect(p.guideline.id).toBe("community-acquired-pneumonia");
      expect(p.guideline.sources.length).toBeGreaterThan(0);
      expect(p.reviewStatus.reviewed).toBe(false);
      expect(p.disclaimer).toMatch(/not from a language model/);

      // penicillin allergy blocks the amoxicillin regimen; warfarin + azithromycin is flagged on the other
      const healthy = p.regimens.find((r) => r.id === "cap-healthy");
      expect(healthy.status).toBe("blocked");
      expect(healthy.safety.flags.some((f) => f.severity === "critical" && /penicillin|amoxicillin/i.test(f.message))).toBe(true);
      const comorbid = p.regimens.find((r) => r.id === "cap-comorbid");
      expect(comorbid.safety.flags.some((f) => /warfarin/i.test(f.message))).toBe(true);
      expect(["blocked", "caution"]).toContain(comorbid.status);
    });

    test("shows the patient facts that explain the flags", async () => {
      const { plan: p } = (await plan({ conditionId: "hypertension" })).body;
      expect(p.patientContext).toMatchObject({ sex: "MALE", allergies: "penicillin", currentMedications: ["warfarin"] });
      expect(p.patientContext.age).toBeGreaterThan(50);
      expect(p.patientContext.renal).toHaveProperty("crcl");
      expect(JSON.stringify(p)).not.toMatch(/Plan Patient/);
    });

    test("without a kidney result, metformin asks for one; with a normal result everything is clear", async () => {
      const unknown = (await plan({ conditionId: "type2-diabetes" }, ids.clean)).body.plan;
      const metformin = unknown.regimens.find((r) => r.id === "metformin-first-line");
      expect(metformin.status).toBe("caution");
      expect(metformin.safety.flags[0].message).toMatch(/no creatinine clearance is available/);

      const fresh = (
        await prisma.patient.create({
          data: { fullName: "Fresh Patient", cnic: "55555-5555555-5", dateOfBirth: new Date("1980-01-01"), gender: "MALE", bloodGroup: "A+", phoneNumber: "0300-2", weight: 75, assignedDoctorId: ids.doctor, createdByReceptionistId: 1 },
        })
      ).id;
      await labs(fresh, [{ testCode: "CREAT", value: 0.9 }]);
      const { plan: p } = (await plan({ conditionId: "type2-diabetes" }, fresh)).body;
      // empagliflozin is not in the safety knowledge base: it is "unchecked", never "clear"
      expect(p.regimens.map((r) => r.status)).toEqual(["clear", "unchecked", "clear"]);
      expect(p.regimens[1].safety.summary.unrecognised).toEqual(["empagliflozin"]);
      expect(p.regimens[0].drugs[0]).toMatchObject({ drugName: "Metformin", dose: "500 mg" });
      expect(p.guideline.relatedCalculators).toContain("egfr");
    });

    test("kidney function changes the verdict on renally cleared drugs", async () => {
      const kidney = (
        await prisma.patient.create({
          data: { fullName: "Kidney Patient", cnic: "44444-4444444-4", dateOfBirth: new Date("1950-01-01"), gender: "FEMALE", bloodGroup: "B+", phoneNumber: "0300-1", weight: 60, assignedDoctorId: ids.doctor, createdByReceptionistId: 1 },
        })
      ).id;
      await labs(kidney, [{ testCode: "CREAT", value: 3.2 }]);
      const { plan: p } = (await plan({ conditionId: "type2-diabetes" }, kidney)).body;
      const metformin = p.regimens.find((r) => r.id === "metformin-first-line");
      expect(p.patientContext.renal.crcl).toBeLessThan(30);
      expect(["blocked", "caution"]).toContain(metformin.status);
      expect(metformin.safety.flags.length).toBeGreaterThan(0);
    });

    test("an explicit conditionId needs no matching and reports how it was chosen", async () => {
      const { plan: p } = (await plan({ conditionId: "gerd" }, ids.clean)).body;
      expect(p.match).toEqual({ by: "conditionId", matchedAlias: null });
      expect(p.guideline.name).toMatch(/reflux/i);
    });

    test("an unmatched diagnosis says so and offers the catalogue instead of guessing", async () => {
      const { plan: p } = (await plan({ diagnosis: "Acute appendicitis" })).body;
      expect(p).toMatchObject({ matched: false });
      expect(p.message).toMatch(/No guideline covers this diagnosis/);
      expect(p.aiSuggestionAvailable).toBe(true);
      expect(p.available.length).toBeGreaterThanOrEqual(10);
      expect(p.regimens).toBeUndefined();
    });

    test("near-misses such as pulmonary hypertension are not treated as hypertension", async () => {
      expect((await plan({ diagnosis: "Pulmonary hypertension" })).body.plan.matched).toBe(false);
    });

    test("validates the request", async () => {
      expect((await plan({})).status).toBe(400);
      expect((await plan({ diagnosis: "" })).status).toBe(400);
      expect((await plan({ diagnosis: "x".repeat(201) })).status).toBe(400);
      // a malformed id is refused by the validator; a well-formed id the library does not have is answered by the service
      expect((await plan({ conditionId: "Not A Valid Id!" })).status).toBe(400);
      expect((await plan({ conditionId: "made-up" })).status).toBe(404);
      expect((await plan({ diagnosis: ["a"] })).status).toBe(400);
      expect((await request.post(`${base}/patients/abc/treatment-plan`).set(auth("doctor")).send({ conditionId: "gerd" })).status).toBe(400);
    });

    test("generating a plan is audited against the patient", async () => {
      let rows = [];
      for (let i = 0; i < 50 && rows.length === 0; i += 1) {
        rows = await prisma.auditLog.findMany({ where: { route: "/api/decision-support/patients/:patientId/treatment-plan", patientId: ids.patient } });
        if (rows.length === 0) await new Promise((r) => setTimeout(r, 40));
      }
      expect(rows.length).toBeGreaterThanOrEqual(1);
      expect(rows[0]).toMatchObject({ action: "WRITE", userId: ids.doctor });
    });
  });

  describe("who the plan is written for", () => {
    const born = (years) => new Date(Date.now() - years * 365.25 * 86400000);
    const make = (data) =>
      prisma.patient
        .create({ data: { gender: "FEMALE", bloodGroup: "A+", phoneNumber: "0300-3", createdByReceptionistId: 1, assignedDoctorId: ids.doctor, ...data } })
        .then((p) => p.id);
    let child;
    let woman;

    beforeAll(async () => {
      child = await make({ fullName: "Child Patient", cnic: "66666-6666666-6", dateOfBirth: born(9), weight: 28 });
      woman = await make({ fullName: "Woman Patient", cnic: "77777-7777777-7", dateOfBirth: born(30), weight: 60 });
    });

    test("a child is not given the adult regimen, whatever the diagnosis says", async () => {
      for (const body of [{ diagnosis: "Community-acquired pneumonia" }, { conditionId: "asthma" }, { diagnosis: "Streptococcal pharyngitis" }]) {
        const { plan: p } = (await plan(body, child)).body;
        expect(p.matched).toBe(false);
        expect(p.withheld.code).toBe("UNDER_AGE");
        expect(p.message).toMatch(/adults \(18 and over\)/);
        expect(p.regimens).toBeUndefined();
        expect(p.available.length).toBeGreaterThanOrEqual(10);
      }
    });

    test("a man is not given the women-only cystitis plan", async () => {
      const { plan: p } = (await plan({ diagnosis: "UTI" }, ids.clean)).body;
      expect(p.matched).toBe(false);
      expect(p.withheld).toMatchObject({ code: "SEX", guideline: { id: "uncomplicated-cystitis" } });
    });

    test("a pregnant woman is not given plans written without pregnancy in mind", async () => {
      for (const conditionId of ["hypertension", "dyslipidaemia", "type2-diabetes", "uncomplicated-cystitis"]) {
        const { plan: p } = (await plan({ conditionId, isPregnant: true }, woman)).body;
        expect([conditionId, p.matched, p.withheld?.code]).toEqual([conditionId, false, "PREGNANT"]);
      }
    });

    test("pregnancy is asked about for a woman of child-bearing age, and the plan says what it assumed", async () => {
      const { plan: unknown } = (await plan({ conditionId: "asthma" }, woman)).body;
      expect(unknown.pregnancy).toEqual({ askable: true, status: "unknown" });
      expect(unknown.assumptions.join(" ")).toMatch(/Pregnancy status was not given/);
      expect(unknown.assumptions.join(" ")).toMatch(/Liver function was assumed normal/);

      const { plan: notPregnant } = (await plan({ conditionId: "asthma", isPregnant: false, hepaticStatus: "Normal" }, woman)).body;
      expect(notPregnant.pregnancy.status).toBe("no");
      expect(notPregnant.assumptions).toEqual([]);

      const { plan: man } = (await plan({ conditionId: "asthma" }, ids.clean)).body;
      expect(man.pregnancy.askable).toBe(false);
    });

    test("pregnancy and liver status reach the safety check", async () => {
      // dyslipidaemia is withheld in pregnancy, so use a guideline that is allowed and check the flag path directly
      const medSafety = require("../services/medicationSafetyService");
      const { results } = await medSafety.checkPrescriptions(ids.doctor, woman, [[{ drugName: "Atorvastatin", dose: "20 mg", route: "Oral", frequency: "Once daily" }]], { isPregnant: true });
      expect(results[0].flags.some((f) => /pregnan/i.test(f.message))).toBe(true);
      const liver = await medSafety.checkPrescriptions(ids.doctor, woman, [[{ drugName: "Atorvastatin", dose: "20 mg", route: "Oral", frequency: "Once daily" }]], { hepaticStatus: "Severe impairment" });
      expect(liver.results[0].flags.length).toBeGreaterThan(0);
    });

    test("the request validates the new fields", async () => {
      expect((await plan({ conditionId: "gerd", isPregnant: "maybe" }, woman)).status).toBe(400);
      expect((await plan({ conditionId: "gerd", hepaticStatus: "Terrible" }, woman)).status).toBe(400);
    });

    test("a negated diagnosis is not matched", async () => {
      expect((await plan({ diagnosis: "No hypertension" }, ids.clean)).body.plan.matched).toBe(false);
    });
  });

  describe("lab interpretation", () => {
    test("a patient with no results has no patterns", async () => {
      const res = await request.get(`${base}/patients/${ids.clean}/lab-interpretation`).set(auth("doctor"));
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ patterns: [], resultCount: 0 });
      expect(res.body.reviewStatus.reviewed).toBe(false);
    });

    test("low Hb with low MCV gives the microcytic anaemia work-up, with the triggering results", async () => {
      await labs(ids.clean, [
        { testCode: "HB", value: 9.2 },
        { testCode: "MCV", value: 68 },
      ]);
      const res = await request.get(`${base}/patients/${ids.clean}/lab-interpretation`).set(auth("doctor"));
      const pattern = res.body.patterns.find((p) => p.id === "anaemia-microcytic");
      expect(pattern).toBeDefined();
      expect(pattern.suggestedTests.join(" ")).toMatch(/Ferritin/);
      expect(pattern.findings.map((f) => [f.testCode, f.value, f.flag])).toEqual([
        ["HB", 9.2, "LOW"],
        ["MCV", 68, "LOW"],
      ]);
      expect(pattern.findings[0].stale).toBe(false);
      expect(res.body.resultCount).toBe(2);
    });

    test("only the newest result counts: a corrected value clears the pattern", async () => {
      await new Promise((r) => setTimeout(r, 20));
      await request
        .post("/api/clinical-data/labs")
        .set(auth("doctor"))
        .send({ patientId: ids.clean, reportDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10), results: [{ testCode: "HB", value: 14.5 }, { testCode: "MCV", value: 88 }] });
      const res = await request.get(`${base}/patients/${ids.clean}/lab-interpretation`).set(auth("doctor"));
      expect(res.body.patterns.find((p) => p.id.startsWith("anaemia"))).toBeUndefined();
    });

    test("two samples on the same day resolve to the later entry, every time", async () => {
      const same = (
        await prisma.patient.create({
          data: { fullName: "Same Day Patient", cnic: "88888-8888888-8", dateOfBirth: new Date("1980-01-01"), gender: "MALE", bloodGroup: "A+", phoneNumber: "0300-4", assignedDoctorId: ids.doctor, createdByReceptionistId: 1 },
        })
      ).id;
      const date = "2026-09-25";
      await request.post("/api/clinical-data/labs").set(auth("doctor")).send({ patientId: same, reportDate: date, results: [{ testCode: "K", value: 6.9 }] });
      await request.post("/api/clinical-data/labs").set(auth("doctor")).send({ patientId: same, reportDate: date, results: [{ testCode: "K", value: 4.1 }] });
      for (let i = 0; i < 3; i += 1) {
        const res = await request.get(`${base}/patients/${same}/lab-interpretation`).set(auth("doctor"));
        expect(res.body.patterns.find((p) => p.id === "hyperkalaemia")).toBeUndefined();
      }
    });

    test("old results do not crowd out the rest: more than 100 reports still interpret every test", async () => {
      const many = (
        await prisma.patient.create({
          data: { fullName: "Many Reports", cnic: "99999-9999999-9", dateOfBirth: new Date("1975-01-01"), gender: "MALE", bloodGroup: "A+", phoneNumber: "0300-5", assignedDoctorId: ids.doctor, createdByReceptionistId: 1 },
        })
      ).id;
      await request.post("/api/clinical-data/labs").set(auth("doctor")).send({ patientId: many, reportDate: "2024-01-01", results: [{ testCode: "TSH", value: 9 }] });
      const base2 = new Date("2025-01-01").getTime();
      for (let i = 0; i < 101; i += 1) {
        const report = await prisma.labReport.create({ data: { patientId: many, enteredById: ids.doctor, reportDate: new Date(base2 + i * 86400000) } });
        await prisma.labResult.create({ data: { labReportId: report.id, testCode: "K", testName: "Potassium", value: 4.2, unit: "mmol/L", flag: "NORMAL" } });
      }
      const res = await request.get(`${base}/patients/${many}/lab-interpretation`).set(auth("doctor"));
      expect(res.body.resultCount).toBe(102);
      expect(res.body.patterns.find((p) => p.id === "high-tsh")).toBeDefined();
    });

    test("patterns come most urgent first", async () => {
      await labs(ids.patient, [
        { testCode: "K", value: 6.7 },
        { testCode: "TSH", value: 8.5 },
      ]);
      const res = await request.get(`${base}/patients/${ids.patient}/lab-interpretation`).set(auth("doctor"));
      const order = res.body.patterns.map((p) => p.urgency);
      expect(order[0]).toBe("urgent");
      expect(order).toEqual([...order].sort((a, b) => ({ urgent: 0, soon: 1, routine: 2 })[a] - ({ urgent: 0, soon: 1, routine: 2 })[b]));
      expect(res.body.patterns.map((p) => p.id)).toEqual(expect.arrayContaining(["hyperkalaemia", "high-tsh"]));
    });
  });
});
