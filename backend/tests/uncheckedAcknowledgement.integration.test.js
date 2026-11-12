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
const zlib = require("zlib");
const { pdfText } = require("./helpers/pdfText");

// The served PDF has compressed page content: inflate every stream, then read the text the way pdfText does.
function inflatedPdfText(buffer) {
  const raw = Buffer.from(buffer);
  const source = raw.toString("latin1");
  let out = "";
  let cursor = 0;
  for (const match of source.matchAll(/stream\r?\n/g)) {
    const start = match.index + match[0].length;
    const end = source.indexOf("endstream", start);
    if (end < 0 || start < cursor) continue;
    out += source.slice(cursor, start);
    try {
      out += zlib.inflateSync(raw.subarray(start, end)).toString("latin1");
    } catch {
      out += source.slice(start, end);
    }
    cursor = end;
  }
  return pdfText(Buffer.from(out + source.slice(cursor), "latin1"));
}

const binaryParser = (res, callback) => {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
};

// Drugs the safety rules cannot fully check must be acknowledged by the prescriber, on the server, before they are saved.
describeDb("saving a prescription with drugs that could not be fully checked (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const save = (body) => request.post("/api/patient-records/prescription").set(auth("doctor")).send({ patientId: ids.patient, ...body });
  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });

  const unknown = { drugName: "Zzzfakedrugol", dose: "10 mg", frequency: "Once daily" };
  const noDoseRange = { drugName: "Methotrexate", dose: "10 mg", frequency: "Once weekly" };
  const fullyChecked = { drugName: "Atorvastatin", dose: "20 mg", frequency: "Once daily" };

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe('TRUNCATE "Alert","PrescriptionRecord","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE');
    const doctor = await makeUser({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const reception = await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    tokens.doctor = await tokenFor(prisma, doctor.id);
    ids.doctor = doctor.id;
    const patient = await prisma.patient.create({
      data: {
        fullName: "Muhammad Ali Khan", dateOfBirth: new Date("1975-01-01"), gender: "MALE", phoneNumber: "0300-1234567", cnic: "35202-1111111-1",
        bloodGroup: "O+", weight: 70, createdByReceptionistId: reception.id, assignedDoctorId: doctor.id,
      },
    });
    ids.patient = patient.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("an unknown drug is refused with a conflict that lists what was not checked, and nothing is stored", async () => {
    const before = await prisma.prescriptionRecord.count();
    const res = await save({ drugs: [unknown] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("UNACKNOWLEDGED_UNCHECKED");
    expect(res.body.unchecked.unrecognised).toEqual(["zzzfakedrugol"]);
    expect(await prisma.prescriptionRecord.count()).toBe(before);
  });

  test("a drug with no dose range is refused the same way, naming the dose", async () => {
    const res = await save({ drugs: [noDoseRange] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("UNACKNOWLEDGED_UNCHECKED");
    expect(res.body.unchecked.doseUnchecked[0]).toMatchObject({ drug: "Methotrexate" });
  });

  test("acknowledging saves it, and the record says who acknowledged what and when", async () => {
    const res = await save({ drugs: [unknown, noDoseRange], uncheckedAcknowledged: true });
    expect(res.status).toBe(201);
    const review = JSON.parse(res.body.record.safetyReview);
    expect(review.summary.safe).toBe(false);
    expect(review.uncheckedAcknowledgement).toMatchObject({
      acknowledged: true,
      byDoctorId: ids.doctor,
      items: { unrecognised: ["zzzfakedrugol"], doseUnchecked: [expect.objectContaining({ drug: "Methotrexate" })] },
    });
    expect(Number.isNaN(Date.parse(review.uncheckedAcknowledgement.at))).toBe(false);
  });

  test("the acknowledgement must be a real true: 'yes', 1 and false are refused", async () => {
    for (const value of ["yes", 1, false, "true"]) {
      const res = await save({ drugs: [unknown], uncheckedAcknowledged: value });
      expect([400, 409]).toContain(res.status);
    }
    expect((await save({ drugs: [unknown], uncheckedAcknowledged: "yes" })).status).toBe(400);
    expect((await save({ drugs: [unknown], uncheckedAcknowledged: false })).status).toBe(409);
  });

  test("a prescription that was fully checked needs no acknowledgement and stores none", async () => {
    const res = await save({ drugs: [fullyChecked] });
    expect(res.status).toBe(201);
    const review = JSON.parse(res.body.record.safetyReview);
    expect(review.summary.safe).toBe(true);
    expect(review.uncheckedAcknowledgement).toBeUndefined();

    const withTick = await save({ drugs: [fullyChecked], uncheckedAcknowledged: true });
    expect(withTick.status).toBe(201);
    expect(JSON.parse(withTick.body.record.safetyReview).uncheckedAcknowledgement).toBeUndefined();
  });

  test("a critical flag is still refused first, and acknowledging the unchecked drugs does not clear it", async () => {
    await prisma.patient.update({ where: { id: ids.patient }, data: { allergies: "Penicillin" } });
    const drugs = [{ drugName: "Amoxicillin", dose: "500 mg", frequency: "Three times daily" }, unknown];
    const res = await save({ drugs, uncheckedAcknowledged: true });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("UNACKNOWLEDGED_CRITICAL");
    await prisma.patient.update({ where: { id: ids.patient }, data: { allergies: null } });
  });

  test("the prescription PDF says the unchecked drugs were acknowledged by the prescriber", async () => {
    const saved = await save({ drugs: [unknown], uncheckedAcknowledged: true });
    const pdf = await request.get(`/api/medication-safety/prescriptions/${saved.body.record.id}/pdf`).set(auth("doctor")).buffer(true).parse(binaryParser);
    expect(pdf.status).toBe(200);
    // long paragraphs wrap into one text operation per line: join them before looking for a phrase
    const text = inflatedPdfText(pdf.body).replace(/\s+/g, " ");
    expect(text).toContain("Acknowledged by the prescriber");
    expect(text).toContain("zzzfakedrugol");
    expect(text).toContain("checked in another reference");
  });
});
