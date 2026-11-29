// Seeds the extra fictional patients that the predictive-analytics demonstration needs (see predictiveDemoData.js).
// It builds on the main demo seed: the demo doctor and receptionist must already exist (npm run db:seed-demo).
//
// Safe to re-run: each patient is found again by its demo CNIC and each part of its record (profile, labs, vitals, prescription) is
// only added when that patient has none of that part yet. A run that stopped between two parts is therefore completed by the next
// one; a part that was interrupted half way (some lab reports saved, some not) is left as it is, and --remove then a new run rebuilds it.
// It touches nothing but its own patients, creates no assessments, outcomes or recalibrations, and refuses to run, and to remove,
// when NODE_ENV=production.
const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const clinicalDataService = require("../services/clinicalDataService");
const patientRecordService = require("../services/patientRecordService");
const { PROFILE_FIELDS } = require("../utils/riskProfile");
const { DEMO_EMAIL_DOMAIN } = require("./demoData");
const { PREDICTIVE_PATIENTS } = require("./predictiveDemoData");

const DAY_MS = 24 * 60 * 60 * 1000;
const whenAgo = (now, days) => new Date(now.getTime() - days * DAY_MS);

async function findDemoStaff() {
  const [doctor, receptionist] = await Promise.all([
    prisma.user.findFirst({ where: { email: `doctor${DEMO_EMAIL_DOMAIN}`, role: "DOCTOR" }, select: { id: true, role: true } }),
    prisma.user.findFirst({ where: { email: `receptionist${DEMO_EMAIL_DOMAIN}`, role: "RECEPTIONIST" }, select: { id: true, role: true } }),
  ]);
  if (!doctor || !receptionist) {
    throw new Error("The demo doctor and receptionist do not exist. Run the main demo seed first (npm run db:seed-demo).");
  }
  return { doctor, receptionist };
}

async function ensurePatient(spec, index, staff) {
  const existing = await prisma.patient.findFirst({ where: { cnic: spec.cnic }, select: { id: true } });
  if (existing) return { id: existing.id, created: false };
  const created = await prisma.patient.create({
    data: {
      fullName: spec.fullName,
      dateOfBirth: new Date(spec.born),
      gender: spec.gender,
      phoneNumber: `0300-009${String(index + 1).padStart(4, "0")}`,
      cnic: spec.cnic,
      bloodGroup: spec.bloodGroup,
      weight: spec.weight,
      heightCm: spec.heightCm,
      isDemo: true,
      createdByReceptionistId: staff.receptionist.id,
      assignedDoctorId: staff.doctor.id,
    },
  });
  return { id: created.id, created: true };
}

async function ensureProfile(spec, patientId, doctorId) {
  if (!spec.profile || (await prisma.riskProfile.findUnique({ where: { patientId }, select: { id: true } }))) return false;
  const values = Object.fromEntries(PROFILE_FIELDS.filter((field) => spec.profile[field] !== undefined).map((field) => [field, spec.profile[field]]));
  await prisma.riskProfile.create({ data: { patientId, updatedById: doctorId, ...values } });
  return true;
}

// Results taken on the same day go in one lab report, like a real lab.
async function ensureLabs(spec, patientId, staff, now) {
  if (!spec.labs?.length || (await prisma.labReport.count({ where: { patientId } })) > 0) return 0;
  const byDay = new Map();
  for (const lab of spec.labs) byDay.set(lab.ago, [...(byDay.get(lab.ago) ?? []), { testCode: lab.testCode, value: lab.value }]);
  for (const [ago, results] of byDay) {
    await clinicalDataService.createLabReport(staff.doctor, { patientId, reportDate: whenAgo(now, ago), labName: "Demo Lab", results });
  }
  return byDay.size;
}

async function ensureVitals(spec, patientId, staff, now) {
  if (!spec.vitals?.length || (await prisma.vitals.count({ where: { patientId } })) > 0) return 0;
  for (const { ago, ...values } of spec.vitals) {
    await clinicalDataService.recordVitals(staff.doctor, { ...values, patientId, recordedAt: whenAgo(now, ago) });
  }
  return spec.vitals.length;
}

async function ensurePrescription(spec, patientId, staff, now) {
  if (!spec.prescription || (await prisma.prescriptionRecord.count({ where: { patientId } })) > 0) return false;
  // through the real service, so the safety review is stored like any prescription; the demo doctor acknowledges what the rules cannot check
  const record = await patientRecordService.savePrescriptionRecord(staff.doctor.id, {
    patientId,
    drugs: spec.prescription.drugs,
    notes: "Fictional demonstration prescription",
    uncheckedAcknowledged: true,
  });
  await prisma.prescriptionRecord.update({ where: { id: record.id }, data: { createdAt: whenAgo(now, spec.prescription.ago) } });
  return true;
}

/**
 * @param {{now?: Date, log?: (message: string) => void}} [options]
 * @returns {Promise<{patients: Array<{note: string, created: boolean}>}>}
 */
async function seedPredictiveDemo({ now = new Date(), log = () => {} } = {}) {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed demonstration data in production.");
  const staff = await findDemoStaff();

  const patients = [];
  for (const [index, spec] of PREDICTIVE_PATIENTS.entries()) {
    const { id, created } = await ensurePatient(spec, index, staff);
    const added = {
      profile: await ensureProfile(spec, id, staff.doctor.id),
      labReports: await ensureLabs(spec, id, staff, now),
      vitals: await ensureVitals(spec, id, staff, now),
      prescription: await ensurePrescription(spec, id, staff, now),
    };
    patients.push({ note: spec.note, created, added });
    log(`${created ? "created" : "found"} ${spec.fullName} (${spec.note})`);
  }
  logger.info("Predictive demo data seeded", { patients: patients.length });
  return { patients };
}

/** Removes only the patients this seed creates (found by their demo CNIC); their records go with them. */
async function removePredictiveDemo() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to remove demonstration data in production.");
  let removed = 0;
  for (const spec of PREDICTIVE_PATIENTS) {
    const { count } = await prisma.patient.deleteMany({ where: { cnic: spec.cnic } });
    removed += count;
  }
  logger.info("Predictive demo data removed", { patients: removed });
  return { patients: removed };
}

module.exports = { seedPredictiveDemo, removePredictiveDemo };
