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

// What the OCR service returns for a scanned CBC + lipid + vitamin D report.
const extractedRows = [
  { testCode: "HGB", testName: "Hemoglobin", value: "6.5", numericValue: 6.5, unit: "g/dL", status: "low", confidence: 0.9 },
  { testCode: "TRIG", testName: "Triglycerides", value: "2.0", numericValue: 2.0, unit: "mmol/L", status: "high", confidence: 0.9 },
  { testCode: "T3", testName: "Total T3", value: "90", numericValue: 90, unit: "ng/dL", status: "normal", confidence: 0.8 },
];

function ocrStub(rows, rawText = "") {
  return jest.fn(async (url) => {
    const body = String(url).endsWith("/extract")
      ? { metadata: { labName: "City Lab", labDate: "14/03/2026" }, confidence: 0.9, source: "pdf", rawText, rows }
      : { rows };
    return { ok: true, status: 200, json: async () => body };
  });
}

describeDb("OCR lab documents flow into the clinical record (integration)", () => {
  let request;
  let prisma;
  let seedReferenceRanges;
  const tokens = {};
  const ids = {};
  const realFetch = global.fetch;

  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const makeUser = (data) =>
    prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });

  async function uploadAndVerify(rows = extractedRows, { labDate = "14/03/2026" } = {}) {
    global.fetch = ocrStub(rows);
    const extracted = await request
      .post("/api/lab-reports/extract")
      .set(auth("reception"))
      .field("patientId", String(ids.patient))
      .attach("file", Buffer.from("%PDF-1.4 fake"), { filename: "cbc.pdf", contentType: "application/pdf" });
    expect(extracted.status).toBe(201);
    const documentId = extracted.body.report.id;
    const verified = await request
      .put(`/api/lab-reports/${documentId}`)
      .set(auth("reception"))
      .send({
        metadata: { labName: "City Lab", labDate },
        rows: rows.map((r) => ({ testName: r.testName, value: r.value, unit: r.unit })),
      });
    return { documentId, verified };
  }

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    ({ seedReferenceRanges } = require("../database/seedReferenceRanges"));

    await prisma.$executeRawUnsafe(
      'TRUNCATE "Alert","LabDocumentResult","LabDocument","LabResult","LabReport","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    await seedReferenceRanges();

    const doctor = await makeUser({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const reception = await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    tokens.doctor = await tokenFor(prisma, doctor.id);
    tokens.reception = await tokenFor(prisma, reception.id);
    Object.assign(ids, { doctor: doctor.id, reception: reception.id });

    const patient = await prisma.patient.create({
      data: {
        fullName: "Muhammad Ali Khan",
        dateOfBirth: new Date("1985-05-01"),
        gender: "MALE",
        phoneNumber: "0300-1234567",
        cnic: "35202-1111111-1",
        bloodGroup: "O+",
        createdByReceptionistId: reception.id,
        assignedDoctorId: doctor.id,
      },
    });
    ids.patient = patient.id;
  });

  afterEach(() => {
    global.fetch = realFetch;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("verifying saves convertible rows as a clinical OCR report, flagged from the registry", async () => {
    const { verified } = await uploadAndVerify();
    expect(verified.status).toBe(200);

    expect(verified.body.clinical.saved).toBe(2);
    expect(verified.body.clinical.skipped).toEqual([
      { testName: "Total T3", reason: "not tracked in the clinical record" },
    ]);

    const report = await prisma.labReport.findUnique({
      where: { id: verified.body.clinical.reportId },
      include: { results: { orderBy: { testCode: "asc" } } },
    });
    expect(report.source).toBe("OCR");
    expect(report.patientId).toBe(ids.patient);
    expect(report.reportDate.toISOString().slice(0, 10)).toBe("2026-03-14");
    expect(report.results.map((r) => [r.testCode, r.unit])).toEqual([
      ["HB", "g/dL"],
      ["TG", "mg/dL"],
    ]);
    // 2.0 mmol/L triglycerides is about 177 mg/dL; the registry flags it HIGH (limit 149).
    const tg = report.results.find((r) => r.testCode === "TG");
    expect(tg.value).toBeCloseTo(177.1, 0);
    expect(tg.flag).toBe("HIGH");
    expect(report.results.find((r) => r.testCode === "HB").flag).toBe("CRITICAL_LOW");
  });

  test("a critical OCR value raises the same alert a manual entry would", async () => {
    await prisma.alert.deleteMany({});
    await uploadAndVerify();
    const alerts = await prisma.alert.findMany({ where: { patientId: ids.patient, type: "CRITICAL_LAB" } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].recipientId).toBe(ids.doctor);
  });

  test("the doctor sees the OCR result in the clinical lab list and trend", async () => {
    const list = await request.get(`/api/clinical-data/patient/${ids.patient}/labs`).set(auth("doctor"));
    expect(list.status).toBe(200);
    expect(list.body.reports.some((r) => r.source === "OCR")).toBe(true);

    const trend = await request.get(`/api/clinical-data/patient/${ids.patient}/labs/trend?testCode=HB`).set(auth("doctor"));
    expect(trend.status).toBe(200);
    expect(JSON.stringify(trend.body)).toContain("6.5");
  });

  test("verifying the same document again replaces its clinical report instead of duplicating it", async () => {
    const before = await prisma.labReport.count({ where: { patientId: ids.patient, source: "OCR" } });
    const { documentId, verified } = await uploadAndVerify();
    const afterFirst = await prisma.labReport.count({ where: { patientId: ids.patient, source: "OCR" } });
    expect(afterFirst).toBe(before + 1);

    const again = await request
      .put(`/api/lab-reports/${documentId}`)
      .set(auth("reception"))
      .send({ rows: [{ testName: "Hemoglobin", value: "14.0", unit: "g/dL" }] });
    // the stub still returns the original extraction, which is fine: the point is the count and the link
    expect(again.status).toBe(200);
    expect(await prisma.labReport.count({ where: { patientId: ids.patient, source: "OCR" } })).toBe(afterFirst);
    expect(again.body.clinical.reportId).not.toBe(verified.body.clinical.reportId);
    const doc = await prisma.labDocument.findUnique({ where: { id: documentId } });
    expect(doc.clinicalReportId).toBe(again.body.clinical.reportId);
  });

  test("a document with nothing convertible still verifies and says nothing was saved clinically", async () => {
    const { verified } = await uploadAndVerify([
      { testCode: "T3", testName: "Total T3", value: "90", numericValue: 90, unit: "ng/dL", status: "normal" },
    ]);
    expect(verified.status).toBe(200);
    expect(verified.body.clinical).toMatchObject({ saved: 0, reportId: null });
    expect(verified.body.report.status).toBe("VERIFIED");
  });

  test("when the OCR service is down staff are told to contact the administrator, without the internal address", async () => {
    process.env.OCR_SERVICE_URL = "http://ocr-internal.example:8002";
    global.fetch = jest.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    try {
      const res = await request
        .post("/api/lab-reports/extract")
        .set(auth("reception"))
        .field("patientId", String(ids.patient))
        .attach("file", Buffer.from("%PDF-1.4 fake"), { filename: "cbc.pdf", contentType: "application/pdf" });
      expect(res.status).toBe(502);
      expect(res.body.message).toMatch(/administrator/i);
      expect(res.body.message).not.toMatch(/http|ocr-internal|8002|localhost/i);
    } finally {
      delete process.env.OCR_SERVICE_URL;
    }
  });

  test("an OCR service that refuses the key is reported as a set-up problem, not as the service's own words", async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 401, json: async () => ({ detail: "Missing or invalid OCR service key" }) }));
    const res = await request
      .post("/api/lab-reports/extract")
      .set(auth("reception"))
      .field("patientId", String(ids.patient))
      .attach("file", Buffer.from("%PDF-1.4 fake"), { filename: "cbc.pdf", contentType: "application/pdf" });
    expect(res.status).toBe(502);
    expect(res.body.message).toMatch(/administrator/i);
    expect(res.body.message).not.toMatch(/key/i);
  });

  test("sends the shared key to the OCR service on both calls when one is configured", async () => {
    process.env.OCR_SERVICE_API_KEY = "ocr-shared-secret";
    try {
      await uploadAndVerify();
      const calls = global.fetch.mock.calls;
      expect(calls.length).toBe(2);
      for (const [, init] of calls) expect(init.headers["X-OCR-Key"]).toBe("ocr-shared-secret");
    } finally {
      delete process.env.OCR_SERVICE_API_KEY;
    }
  });

  test("sends no key header when none is configured, and never puts the key in a response", async () => {
    const { verified } = await uploadAndVerify();
    for (const [, init] of global.fetch.mock.calls) expect(init.headers || {}).not.toHaveProperty("X-OCR-Key");
    process.env.OCR_SERVICE_API_KEY = "ocr-shared-secret";
    try {
      const again = await uploadAndVerify();
      expect(JSON.stringify(again.verified.body)).not.toContain("ocr-shared-secret");
      expect(JSON.stringify(verified.body)).not.toContain("ocr-shared-secret");
    } finally {
      delete process.env.OCR_SERVICE_API_KEY;
    }
  });

  test("deleting a mistaken upload also removes the clinical results it created", async () => {
    const { documentId, verified } = await uploadAndVerify();
    const del = await request.delete(`/api/lab-reports/${documentId}`).set(auth("reception"));
    expect(del.status).toBe(200);
    expect(await prisma.labReport.findUnique({ where: { id: verified.body.clinical.reportId } })).toBeNull();
  });
  describe("what the bridge refuses to guess", () => {
    const hb = { testCode: "HGB", testName: "Hemoglobin", value: "13.2", numericValue: 13.2, unit: "g/dL", status: "normal", confidence: 0.9 };
    const olderReports = () => prisma.labReport.count({ where: { patientId: ids.patient, source: "OCR" } });

    test("a printed date in the form the OCR service really returns (12-Jan-2024) dates the clinical report", async () => {
      const { verified } = await uploadAndVerify([hb], { labDate: "12-Jan-2024" });
      expect(verified.body.clinical.saved).toBe(1);
      const report = await prisma.labReport.findUnique({ where: { id: verified.body.clinical.reportId } });
      expect(report.reportDate.toISOString().slice(0, 10)).toBe("2024-01-12");
    });

    test("a date that is printed but cannot be read is not replaced by today's date: nothing is saved and the reviewer is told", async () => {
      const before = await olderReports();
      const { verified } = await uploadAndVerify([hb], { labDate: "last tuesday" });
      expect(verified.status).toBe(200);
      expect(verified.body.clinical.saved).toBe(0);
      expect(verified.body.clinical.reportId).toBeNull();
      expect(verified.body.clinical.dateProblem).toBe("unreadable");
      expect(verified.body.clinical.labDate).toBe("last tuesday");
      expect(await olderReports()).toBe(before);
    });

    test("a report with no date at all is dated today, and says the date was assumed", async () => {
      const { verified } = await uploadAndVerify([hb], { labDate: "" });
      expect(verified.body.clinical.saved).toBe(1);
      expect(verified.body.clinical.dateAssumed).toBe(true);
    });

    test("a value that is only a bound ('<' or '>') is left out with a reason instead of being saved as exact", async () => {
      const bound = { ...hb, qualifier: ">", numericValue: 500, value: "500" };
      const { verified } = await uploadAndVerify([bound]);
      expect(verified.body.clinical.saved).toBe(0);
      expect(verified.body.clinical.skipped).toEqual([{ testName: "Hemoglobin", reason: expect.stringMatching(/bound|exact/i) }]);
    });

    test("verifying one document twice at once leaves exactly one clinical report", async () => {
      global.fetch = ocrStub([hb]);
      const extracted = await request
        .post("/api/lab-reports/extract")
        .set(auth("reception"))
        .field("patientId", String(ids.patient))
        .attach("file", Buffer.from("%PDF-1.4 fake"), { filename: "double.pdf", contentType: "application/pdf" });
      const documentId = extracted.body.report.id;
      const before = await olderReports();
      const send = () =>
        request.put(`/api/lab-reports/${documentId}`).set(auth("reception")).send({ metadata: { labName: "City Lab", labDate: "14/03/2026" }, rows: [{ testName: "Hemoglobin", value: "13.2", unit: "g/dL" }] });
      const [first, second] = await Promise.all([send(), send()]);
      expect([first.status, second.status]).toEqual([200, 200]);
      expect(await olderReports()).toBe(before + 1);
      const document = await prisma.labDocument.findUnique({ where: { id: documentId } });
      expect(await prisma.labReport.findUnique({ where: { id: document.clinicalReportId } })).not.toBeNull();
    });
  });

  describe("scanned reports are encrypted at rest", () => {
    const original = Buffer.from("%PDF-1.4 the scan of Muhammad Ali Khan, CNIC 35202-1111111-1");
    const rawText = "Patient: Muhammad Ali Khan CNIC 35202-1111111-1 Phone 0300-1234567";

    async function upload() {
      global.fetch = ocrStub([], rawText);
      const extracted = await request
        .post("/api/lab-reports/extract")
        .set(auth("reception"))
        .field("patientId", String(ids.patient))
        .attach("file", original, { filename: "Muhammad Ali Khan CBC.pdf", contentType: "application/pdf" });
      expect(extracted.status).toBe(201);
      return extracted.body.report.id;
    }

    test("the OCR text, lab name, physician and original file name are ciphertext in the database, plaintext through the API", async () => {
      const id = await upload();
      const [row] = await prisma.$queryRawUnsafe(`SELECT "rawText", "labName", "originalFileName" FROM "LabDocument" WHERE id = ${id}`);
      for (const column of ["rawText", "labName", "originalFileName"]) expect(row[column]).toMatch(/^enc:/);
      expect(JSON.stringify(row)).not.toMatch(/Muhammad|35202|City Lab/);

      const stored = await prisma.labDocument.findUnique({ where: { id } });
      expect(stored.rawText).toBe(rawText);
      expect(stored.originalFileName).toBe("Muhammad Ali Khan CBC.pdf");
    });

    test("the stored scan is ciphertext on disk, and 'view original' still returns the original bytes", async () => {
      const id = await upload();
      const { storedFileName } = await prisma.labDocument.findUnique({ where: { id }, select: { storedFileName: true } });
      const onDisk = await require("fs/promises").readFile(require("path").join(__dirname, "..", "uploads", "lab-reports", storedFileName));
      expect(onDisk.equals(original)).toBe(false);
      expect(onDisk.toString("utf8")).not.toContain("Muhammad");
      expect(onDisk.toString("utf8")).toMatch(/^enc:/);

      const served = await request.get(`/api/lab-reports/${id}/file`).set(auth("reception")).buffer(true).parse((res, done) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => done(null, Buffer.concat(chunks)));
      });
      expect(served.status).toBe(200);
      expect(served.body.equals(original)).toBe(true);
    });

    test("a scan stored before encryption existed is still served", async () => {
      const id = await upload();
      const { storedFileName } = await prisma.labDocument.findUnique({ where: { id }, select: { storedFileName: true } });
      await require("fs/promises").writeFile(require("path").join(__dirname, "..", "uploads", "lab-reports", storedFileName), original);
      const served = await request.get(`/api/lab-reports/${id}/file`).set(auth("reception")).buffer(true).parse((res, done) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => done(null, Buffer.concat(chunks)));
      });
      expect(served.status).toBe(200);
      expect(served.body.equals(original)).toBe(true);
    });
  });
});
