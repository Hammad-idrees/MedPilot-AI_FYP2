// Shared set-up for the integration tests of the predictive endpoints: users with real sessions and small builders for patients,
// results, vitals and prescriptions. Everything is invented. The caller must already have pointed DATABASE_URL at the test database.
const { tokenFor } = require("./session");

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY_MS);

const TABLES =
  '"AuditLog","FollowUp","Alert","RiskProfile","RiskAssessment","PrescriptionRecord","LabResult","LabReport","Vitals","Patient","Session","User","DoctorProfile","ReceptionistProfile","RiskSettingsHistory","RiskSettings","RiskRecalibration"';

async function createFixtures() {
  const request = require("supertest")(require("../../app"));
  const prisma = require("../../utils/prisma");
  await prisma.$executeRawUnsafe(`TRUNCATE ${TABLES} RESTART IDENTITY CASCADE`);

  const ids = {};
  const tokens = {};
  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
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

  let counter = 0;
  const makePatient = (data = {}) => {
    counter += 1;
    return prisma.patient.create({
      data: {
        fullName: `Patient Number ${counter}`,
        gender: "MALE",
        phoneNumber: "0300",
        bloodGroup: "O+",
        dateOfBirth: new Date("1966-03-01"),
        cnic: `35202-${String(counter).padStart(7, "0")}-3`,
        createdByReceptionistId: ids.reception,
        assignedDoctorId: ids.doctor,
        ...data,
      },
    });
  };
  const addLab = (patientId, testCode, value, when, flag = "NORMAL") =>
    prisma.labReport.create({
      data: { patientId, enteredById: ids.doctor, reportDate: when, results: { create: [{ testCode, testName: testCode, value, unit: "", flag }] } },
    });
  const addVitals = (patientId, when, fields) => prisma.vitals.create({ data: { patientId, recordedById: ids.doctor, recordedAt: when, ...fields } });
  const addPrescription = (patientId, drugs, when = new Date()) =>
    prisma.prescriptionRecord.create({ data: { patientId, doctorId: ids.doctor, createdAt: when, drugs: JSON.stringify(drugs) } });

  return {
    request,
    prisma,
    ids,
    tokens,
    auth: (who) => ({ Authorization: `Bearer ${tokens[who]}` }),
    makePatient,
    addLab,
    addVitals,
    addPrescription,
    daysAgo,
  };
}

module.exports = { createFixtures, daysAgo, DAY_MS };
