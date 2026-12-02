// Seeds a fictional hospital for demonstrations: one account per working role and a set of patients whose
// records go through the real services, so flagging, encryption, blind indexes and critical-lab alerts all apply.
// Safe to re-run (it does nothing if the demo data exists) and to undo (removeDemoData touches only demo rows).
const bcrypt = require("bcryptjs");
const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const clinicalDataService = require("../services/clinicalDataService");
const patientRecordService = require("../services/patientRecordService");
const followUpService = require("../services/followUpService");
const { seedReferenceRanges } = require("./seedReferenceRanges");
const { DEMO_EMAIL_DOMAIN, USERS, PATIENTS } = require("./demoData");

const MIN_PASSWORD_LENGTH = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

// Demo patients are recognised by who registered them, because their own text fields are encrypted.
const demoReceptionists = () => prisma.user.findMany({ where: { email: { endsWith: DEMO_EMAIL_DOMAIN }, role: "RECEPTIONIST" }, select: { id: true } });

async function createUsers(passwordHash) {
  const created = {};
  for (const spec of USERS) {
    const user = await prisma.user.create({
      data: {
        fullName: spec.fullName,
        email: spec.email,
        password: passwordHash,
        phoneNumber: "0300-0000000",
        hospital: "MedPilot Demo Hospital",
        role: spec.role,
        ...(spec.role === "DOCTOR"
          ? { doctorProfile: { create: { specialization: spec.specialization, licenceNumber: spec.licenceNumber } } }
          : {}),
        ...(spec.role === "RECEPTIONIST" ? { receptionistProfile: { create: {} } } : {}),
      },
    });
    created[spec.key] = { id: user.id, role: user.role, email: user.email };
  }
  // the demo nurse works for the demo doctor
  if (created.nurse && created.doctor) {
    await prisma.nurseDoctorLink.create({ data: { nurseId: created.nurse.id, doctorId: created.doctor.id } });
  }
  return created;
}

async function createPatient(spec, index, users) {
  const assigned = spec.assigned !== false;
  return prisma.patient.create({
    data: {
      fullName: spec.fullName,
      dateOfBirth: new Date(spec.born),
      gender: spec.gender,
      phoneNumber: `0300-000${String(index + 1).padStart(4, "0")}`,
      cnic: `99999-${String(index + 1).padStart(7, "0")}-${(index % 9) + 1}`,
      bloodGroup: spec.bloodGroup,
      weight: spec.weight ?? null,
      heightCm: spec.heightCm ?? null,
      allergies: spec.allergies ?? null,
      chronicDiseases: spec.chronicDiseases ?? null,
      currentMedications: spec.currentMedications ?? null,
      isDemo: Boolean(spec.isDemo),
      createdByReceptionistId: users.receptionist.id,
      assignedDoctorId: assigned ? users.doctor.id : null,
    },
  });
}

const whenAgo = (now, days) => new Date(now.getTime() - days * DAY_MS);

async function seedClinicalRecords(spec, patient, users, now) {
  const assigned = spec.assigned !== false;
  // A doctor may only write for assigned patients; the receptionist (lab staff) records labs for the rest.
  const labUser = assigned ? users.doctor : users.receptionist;

  for (const vitals of spec.vitals ?? []) {
    const { ago, ...values } = vitals;
    await clinicalDataService.recordVitals(users.doctor, { ...values, patientId: patient.id, recordedAt: whenAgo(now, ago) });
  }
  for (const lab of spec.labs ?? []) {
    await clinicalDataService.createLabReport(labUser, {
      patientId: patient.id,
      reportDate: whenAgo(now, lab.ago),
      labName: lab.labName,
      results: lab.results,
    });
  }
  if (!assigned) return;

  if (spec.visit) {
    await clinicalDataService.createVisit(users.doctor, { patientId: patient.id, summary: spec.visit.summary, plan: spec.visit.plan, visitDate: whenAgo(now, spec.visit.ago) });
  }
  if (spec.diagnosis) {
    await patientRecordService.saveDiagnosisReport(users.doctor.id, { patientId: patient.id, ...spec.diagnosis });
  }
  if (spec.prescription) {
    // fictional demo prescriptions: the demo doctor acknowledges any drug the safety rules cannot fully check
    await patientRecordService.savePrescriptionRecord(users.doctor.id, { patientId: patient.id, uncheckedAcknowledged: true, ...spec.prescription });
  }
  if (spec.followUp) {
    const due = new Date(now.getTime() + spec.followUp.inDays * DAY_MS);
    await followUpService.create(users.doctor.id, { patientId: patient.id, task: spec.followUp.task, dueDate: due.toISOString().slice(0, 10) });
  }
}

async function seedDemo({ password, now = new Date(), allowProduction = false, log = () => {} } = {}) {
  if (process.env.NODE_ENV === "production" && !allowProduction) {
    throw new Error("Refusing to seed demo data in production. Pass allowProduction only for a throwaway demo deployment.");
  }
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`The demo password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  const existing = await prisma.user.count({ where: { email: { endsWith: DEMO_EMAIL_DOMAIN } } });
  if (existing > 0) return { skipped: true, reason: "Demo data already exists. Remove it first to rebuild it." };

  await seedReferenceRanges();
  const users = await createUsers(await bcrypt.hash(password, 10));
  log(`created ${Object.keys(users).length} accounts`);

  let patients = 0;
  for (const [index, spec] of PATIENTS.entries()) {
    const patient = await createPatient(spec, index, users);
    await seedClinicalRecords(spec, patient, users, now);
    patients += 1;
    log(`seeded ${spec.fullName}`);
  }

  logger.info("Demo data seeded", { users: Object.keys(users).length, patients });
  return {
    skipped: false,
    users: Object.keys(users).length,
    patients,
    accounts: Object.values(users).map(({ email, role }) => ({ email, role })),
  };
}

// Removes only what the seed created: patients registered by the demo receptionist (their records cascade),
// then the demo accounts. Anything else in the database is left alone.
async function removeDemoData() {
  const receptionists = await demoReceptionists();
  const deletedPatients = await prisma.patient.deleteMany({ where: { createdByReceptionistId: { in: receptionists.map((r) => r.id) } } });
  // The profile rows are owned by the users (the foreign key is on User), so they go after them.
  const accounts = await prisma.user.findMany({
    where: { email: { endsWith: DEMO_EMAIL_DOMAIN } },
    select: { doctorProfileId: true, receptionistProfileId: true },
  });
  const deletedUsers = await prisma.user.deleteMany({ where: { email: { endsWith: DEMO_EMAIL_DOMAIN } } });
  await prisma.doctorProfile.deleteMany({ where: { id: { in: accounts.map((a) => a.doctorProfileId).filter(Boolean) } } });
  await prisma.receptionistProfile.deleteMany({ where: { id: { in: accounts.map((a) => a.receptionistProfileId).filter(Boolean) } } });
  logger.info("Demo data removed", { users: deletedUsers.count, patients: deletedPatients.count });
  return { users: deletedUsers.count, patients: deletedPatients.count };
}

module.exports = { seedDemo, removeDemoData, DEMO_EMAIL_DOMAIN };
