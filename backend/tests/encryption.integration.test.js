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

describeDb("field-level encryption (integration)", () => {
  let request;
  let prisma;
  let basePrisma;
  let receptionToken;
  let doctorToken;
  const ids = {};

  const newPatient = (overrides = {}) => ({
    fullName: "Muhammad Ali Khan",
    dateOfBirth: "1985-05-01",
    gender: "MALE",
    phoneNumber: "0300-1234567",
    cnic: "35202-1111111-1",
    bloodGroup: "A+",
    allergies: "penicillin",
    chronicDiseases: "hypertension",
    currentMedications: "amlodipine",
    ...overrides,
  });

  const rawPatient = async (id) => (await basePrisma.$queryRaw`SELECT * FROM "Patient" WHERE id = ${id}`)[0];

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    basePrisma = prisma.basePrisma;

    await prisma.$executeRawUnsafe(
      'TRUNCATE "Visit","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    const mk = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
    const doctor = await mk({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const reception = await mk({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    Object.assign(ids, { doctor: doctor.id, reception: reception.id });
    receptionToken = await tokenFor(prisma, reception.id);
    doctorToken = await tokenFor(prisma, doctor.id);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const bearer = (t) => ({ Authorization: `Bearer ${t}` });

  test("a patient created through the API is ciphertext in the database and plaintext in the response", async () => {
    const res = await request.post("/api/patients").set(bearer(receptionToken)).send(newPatient());
    expect(res.status).toBe(201);
    const { patient } = res.body;
    ids.patient = patient.id;

    expect(patient).toMatchObject({ fullName: "Muhammad Ali Khan", cnic: "35202-1111111-1", allergies: "penicillin" });
    expect(patient.cnicHash).toBeUndefined();
    expect(patient.phoneHash).toBeUndefined();

    const raw = await rawPatient(patient.id);
    for (const field of ["fullName", "phoneNumber", "cnic", "allergies", "chronicDiseases", "currentMedications"]) {
      expect(raw[field]).toMatch(/^enc:/);
    }
    expect(JSON.stringify(raw)).not.toMatch(/Muhammad|35202|0300-1234567|penicillin|amlodipine/);
    expect(raw.cnicHash).toMatch(/^[0-9a-f]{64}$/);
    expect(raw.dateOfBirth).toBeInstanceOf(Date); // deliberately plaintext
  });

  test("text that looks like ciphertext is encrypted like anything else and cannot break reads", async () => {
    const res = await request
      .post("/api/patients")
      .set(bearer(receptionToken))
      .send(newPatient({ fullName: "Hostile Input", cnic: "35202-7777777-7", dateOfBirth: "1999-09-09", phoneNumber: "0377-1234567", allergies: "enc:a:b:c:d" }));
    expect(res.status).toBe(201);
    expect(res.body.patient.allergies).toBe("enc:a:b:c:d");
    expect((await rawPatient(res.body.patient.id)).allergies).not.toBe("enc:a:b:c:d");
    expect((await request.get("/api/patients").set(bearer(receptionToken))).status).toBe(200);
  });

  test("re-formatting a patient's own CNIC is not a conflict", async () => {
    const created = await request
      .post("/api/patients")
      .set(bearer(receptionToken))
      .send(newPatient({ fullName: "Format Person", cnic: "35202-8888888-8", dateOfBirth: "1971-01-01", phoneNumber: "0388-1234567" }));
    const res = await request
      .put(`/api/patients/${created.body.patient.id}`)
      .set(bearer(receptionToken))
      .send(newPatient({ fullName: "Format Person", cnic: "3520288888888", dateOfBirth: "1971-01-01", phoneNumber: "0388-1234567" }));
    expect(res.status).toBe(200);
  });

  test("reads return plaintext", async () => {
    const res = await request.get(`/api/patients/${ids.patient}`).set(bearer(receptionToken));
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toContain("Muhammad Ali Khan");
    expect(JSON.stringify(res.body)).not.toContain("enc:");
  });

  test("CNIC uniqueness still works, whatever the formatting", async () => {
    const same = await request.post("/api/patients").set(bearer(receptionToken)).send(newPatient({ cnic: "3520211111111", fullName: "Someone Else" }));
    expect(same.status).toBe(409);
    expect(same.body.message).toMatch(/CNIC already exists/);
  });

  test("duplicate detection still finds the same person by name and date of birth", async () => {
    const res = await request
      .post("/api/patients")
      .set(bearer(receptionToken))
      .send(newPatient({ cnic: "35202-2222222-2", phoneNumber: "0311-0000000", fullName: "Mohammad Ali Khan" }));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("POSSIBLE_DUPLICATE");
    expect(res.body.duplicates[0]).toMatchObject({ id: ids.patient, fullName: "Muhammad Ali Khan" });
  });

  test("duplicate detection still finds a matching phone number through the blind index", async () => {
    const res = await request
      .post("/api/patients")
      .set(bearer(receptionToken))
      .send(newPatient({ cnic: "35202-3333333-3", dateOfBirth: "1990-01-01", phoneNumber: "03001234567", fullName: "Muhammad Ali Kan" }));
    expect(res.status).toBe(409);
    expect(res.body.duplicates[0].reason).toMatch(/phone/i);
  });

  test("updating a patient re-encrypts and keeps the hashes in step", async () => {
    const before = await rawPatient(ids.patient);
    const res = await request
      .put(`/api/patients/${ids.patient}`)
      .set(bearer(receptionToken))
      .send(newPatient({ cnic: "35202-4444444-4", phoneNumber: "0322-7654321", allergies: "sulfa" }));
    expect(res.status).toBe(200);
    const after = await rawPatient(ids.patient);
    expect(after.cnicHash).not.toBe(before.cnicHash);
    expect(after.phoneHash).not.toBe(before.phoneHash);
    expect(after.allergies).toMatch(/^enc:/);
    expect(JSON.stringify(after)).not.toMatch(/sulfa|35202/);

    // the old CNIC is free again, the new one is taken
    const reuseOld = await request.post("/api/patients").set(bearer(receptionToken)).send(newPatient({ cnic: "35202-1111111-1", fullName: "Different Person", dateOfBirth: "1970-02-02", phoneNumber: "0333-1111111" }));
    expect(reuseOld.status).toBe(201);
    const takeNew = await request.post("/api/patients").set(bearer(receptionToken)).send(newPatient({ cnic: "35202-4444444-4", fullName: "Third Person", dateOfBirth: "1960-03-03", phoneNumber: "0344-2222222" }));
    expect(takeNew.status).toBe(409);
  });

  test("clinical text is stored encrypted and returned decrypted", async () => {
    await request.put(`/api/patients/${ids.patient}/assign`).set(bearer(receptionToken)).send({ doctorId: ids.doctor });
    const res = await request
      .post("/api/clinical-data/visits")
      .set(bearer(doctorToken))
      .send({ patientId: ids.patient, summary: "Chest pain on exertion", plan: "Refer to cardiology" });
    expect(res.status).toBe(201);

    const [raw] = await basePrisma.$queryRaw`SELECT summary, plan FROM "Visit" WHERE "patientId" = ${ids.patient}`;
    expect(raw.summary).toMatch(/^enc:/);
    expect(raw.plan).toMatch(/^enc:/);
    expect(JSON.stringify(raw)).not.toMatch(/Chest pain|cardiology/);

    const list = await request.get(`/api/clinical-data/patient/${ids.patient}/visits`).set(bearer(doctorToken));
    expect(JSON.stringify(list.body)).toContain("Chest pain on exertion");
  });

  test("the data layer refuses to search or sort by an encrypted column", async () => {
    await expect(prisma.patient.findMany({ where: { fullName: { contains: "Ali" } } })).rejects.toThrow(/stored encrypted/);
    await expect(prisma.patient.findMany({ orderBy: { fullName: "asc" } })).rejects.toThrow(/stored encrypted/);
  });

  describe("scripts/encryptExistingData", () => {
    const { encryptExistingData } = require("../scripts/encryptExistingData");
    let legacyId;

    beforeAll(async () => {
      const legacy = await basePrisma.patient.create({
        data: {
          fullName: "Legacy Plain",
          dateOfBirth: new Date("1950-01-01"),
          gender: "FEMALE",
          phoneNumber: "0355-9999999",
          cnic: "35202-5555555-5",
          bloodGroup: "O+",
          allergies: "latex",
          createdByReceptionistId: ids.reception,
        },
      });
      legacyId = legacy.id;
    });

    test("legacy plaintext is still readable through the extension", async () => {
      const row = await prisma.patient.findUnique({ where: { id: legacyId } });
      expect(row.fullName).toBe("Legacy Plain");
    });

    test("a dry run changes nothing", async () => {
      const summary = await encryptExistingData({ prisma: basePrisma, dryRun: true });
      expect(summary.rowsUpdated).toBeGreaterThanOrEqual(1);
      expect((await rawPatient(legacyId)).fullName).toBe("Legacy Plain");
    });

    test("encrypts plaintext rows, fills hashes, and is idempotent", async () => {
      const first = await encryptExistingData({ prisma: basePrisma });
      expect(first.conflicts).toEqual([]);
      const raw = await rawPatient(legacyId);
      expect(raw.fullName).toMatch(/^enc:/);
      expect(raw.cnic).toMatch(/^enc:/);
      expect(raw.cnicHash).toMatch(/^[0-9a-f]{64}$/);
      expect(raw.phoneHash).toMatch(/^[0-9a-f]{64}$/);
      expect((await prisma.patient.findUnique({ where: { cnic: "35202-5555555-5" } })).fullName).toBe("Legacy Plain");

      const second = await encryptExistingData({ prisma: basePrisma });
      expect(second.rowsUpdated).toBe(0);
    });

    test("rotation re-encrypts rows written with an older key", async () => {
      const { createEnvKeyProvider, setKeyProvider } = require("../utils/encryption/keyProvider");
      const k = (n) => Buffer.alloc(32, n).toString("base64");
      // t1 is the key the test environment already used for the rows above
      const blind = Buffer.alloc(32, 9).toString("base64");
      try {
        setKeyProvider(createEnvKeyProvider({ DATA_ENCRYPTION_KEYS: `t1:${k(7)},v1:${k(1)}`, DATA_ENCRYPTION_KEY_ID: "v1", BLIND_INDEX_KEY: blind }));
        const v1 = await basePrisma.patient.create({
          data: {
            ...(await (async () => {
              const { encryptData } = require("../utils/encryption/prismaEncryption");
              return encryptData("Patient", {
                fullName: "Rotate Me",
                phoneNumber: "0366-1212121",
                cnic: "35202-6666666-6",
              });
            })()),
            dateOfBirth: new Date("1940-01-01"),
            gender: "MALE",
            bloodGroup: "B+",
            createdByReceptionistId: ids.reception,
          },
        });
        expect((await rawPatient(v1.id)).fullName).toMatch(/^enc:v1:/);

        setKeyProvider(createEnvKeyProvider({ DATA_ENCRYPTION_KEYS: `t1:${k(7)},v1:${k(1)},v2:${k(2)}`, BLIND_INDEX_KEY: blind }));
        expect((await encryptExistingData({ prisma: basePrisma })).rowsUpdated).toBe(0); // no --rotate: untouched
        await encryptExistingData({ prisma: basePrisma, rotate: true });
        expect((await rawPatient(v1.id)).fullName).toMatch(/^enc:v2:/);
        expect((await prisma.patient.findUnique({ where: { id: v1.id } })).fullName).toBe("Rotate Me");
      } finally {
        setKeyProvider(null);
      }
    });
  });
});
