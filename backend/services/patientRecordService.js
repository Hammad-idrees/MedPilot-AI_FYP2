const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { ValidationError } = require("../utils/errors");
const medicationSafetyService = require("./medicationSafetyService");
const alertService = require("./alertService");
const { listVerifiedForPatient } = require("./labReportService");

// ── helpers ───────────────────────────────────────────────────────────────────

// Stored JSON is read defensively: a legacy or corrupt row prints as empty instead of failing the whole record.
function parseStored(text, expected, fallback) {
  try {
    const value = text ? JSON.parse(text) : fallback;
    const matches = expected === "array" ? Array.isArray(value) : value !== null && typeof value === "object" && !Array.isArray(value);
    return matches ? value : fallback;
  } catch {
    return fallback;
  }
}

async function assertDoctorOwnsPatient(doctorUserId, patientId) {
  const patient = await prisma.patient.findUnique({
    where: { id: Number(patientId) },
    select: { id: true, assignedDoctorId: true },
  });
  if (!patient) throw new ValidationError("Patient not found");
  if (patient.assignedDoctorId !== doctorUserId)
    throw new ValidationError("You can only save records for your assigned patients");
  return patient;
}

// ── Diagnosis Reports ─────────────────────────────────────────────────────────

async function saveDiagnosisReport(doctorUserId, payload) {
  const { patientId, chiefComplaint, symptomsText, vitals, differentials, urgentFlags, notes } = payload;

  if (!patientId)      throw new ValidationError("patientId is required");
  if (!chiefComplaint) throw new ValidationError("chiefComplaint is required");

  await assertDoctorOwnsPatient(doctorUserId, patientId);

  const report = await prisma.diagnosisReport.create({
    data: {
      patientId:      Number(patientId),
      doctorId:       doctorUserId,
      chiefComplaint: String(chiefComplaint),
      symptomsText:   String(symptomsText || ""),
      vitals:         vitals   ? String(vitals)   : null,
      differentials:  JSON.stringify(differentials  || []),
      urgentFlags:    urgentFlags ? JSON.stringify(urgentFlags) : null,
      notes:          notes ? String(notes) : null,
    },
  });

  logger.info("Diagnosis report saved", { reportId: report.id, patientId, doctorUserId });
  return report;
}

async function savePrescriptionRecord(doctorUserId, payload) {
  const { patientId, drugs, notes, overrides, gfr, hepaticStatus, isPregnant, uncheckedAcknowledged, aiResolution } = payload;

  if (!patientId) throw new ValidationError("patientId is required");
  if (!Array.isArray(drugs) || drugs.length === 0)
    throw new ValidationError("At least one drug is required");
  if (drugs.some((d) => !String(d?.drugName || "").trim()))
    throw new ValidationError("Every drug needs a drugName");

  await assertDoctorOwnsPatient(doctorUserId, patientId);

  // Server-side safety gate: critical flags need a written acknowledgement.
  const safetyReview = await medicationSafetyService.reviewForSave(doctorUserId, {
    patientId,
    drugs,
    overrides,
    gfr,
    hepaticStatus,
    isPregnant,
    uncheckedAcknowledged,
    aiResolution,
  });

  const record = await prisma.prescriptionRecord.create({
    data: {
      patientId: Number(patientId),
      doctorId:  doctorUserId,
      drugs:     JSON.stringify(drugs),
      notes:     notes ? String(notes) : null,
      safetyReview: JSON.stringify(safetyReview),
    },
  });

  // critical flags the doctor overrode with a reason: keep them in front of the doctor until acknowledged
  for (const flag of safetyReview.flags.filter((f) => f.severity === "critical")) {
    await alertService.raise({
      type: "DRUG_CONFLICT",
      severity: "WARNING",
      patientId: Number(patientId),
      recipientId: doctorUserId,
      dedupeKey: flag.id,
      message: `Prescription saved despite a critical safety flag: ${flag.message}`,
      sourceType: "prescription",
      sourceId: record.id,
    });
  }

  logger.info("Prescription saved", { recordId: record.id, patientId, doctorUserId });
  return record;
}

async function saveXrayReport(doctorUserId, payload) {
  const { patientId, findings, pathologyScores, imageName } = payload;

  if (!patientId) throw new ValidationError("patientId is required");
  if (!findings)  throw new ValidationError("findings is required");

  await assertDoctorOwnsPatient(doctorUserId, patientId);

  const report = await prisma.xrayReport.create({
    data: {
      patientId:      Number(patientId),
      doctorId:       doctorUserId,
      findings:       String(findings),
      pathologyScores: pathologyScores ? JSON.stringify(pathologyScores) : null,
      imageName:      imageName ? String(imageName) : null,
    },
  });

  logger.info("X-ray report saved", { reportId: report.id, patientId, doctorUserId });
  return report;
}

async function getPatientRecords(doctorUserId, patientId) {
  await assertDoctorOwnsPatient(doctorUserId, patientId);

  const [patient, diagnoses, prescriptions, xrayReports, labReports] = await Promise.all([
    prisma.patient.findUnique({
      where: { id: Number(patientId) },
      select: {
        id: true, fullName: true, dateOfBirth: true, gender: true,
        phoneNumber: true, cnic: true, bloodGroup: true, weight: true, heightCm: true,
        allergies: true, chronicDiseases: true, currentMedications: true,
        createdAt: true,
      },
    }),
    prisma.diagnosisReport.findMany({
      where: { patientId: Number(patientId) },
      include: { doctor: { select: { id: true, fullName: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.prescriptionRecord.findMany({
      where: { patientId: Number(patientId) },
      include: { doctor: { select: { id: true, fullName: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.xrayReport.findMany({
      where: { patientId: Number(patientId) },
      include: { doctor: { select: { id: true, fullName: true } } },
      orderBy: { createdAt: "desc" },
    }),
    listVerifiedForPatient(Number(patientId)),
  ]);

  if (!patient) throw new ValidationError("Patient not found");

  const parsedDiagnoses = diagnoses.map((d) => ({
    ...d,
    differentials: parseStored(d.differentials, "array", []),
    urgentFlags:   parseStored(d.urgentFlags, "array", []),
  }));

  const parsedPrescriptions = prescriptions.map((p) => ({
    ...p,
    drugs: parseStored(p.drugs, "array", []),
  }));

  const parsedXrayReports = xrayReports.map((x) => ({
    ...x,
    pathologyScores: parseStored(x.pathologyScores, "object", null),
  }));

  return {
    patient,
    diagnoses: parsedDiagnoses,
    prescriptions: parsedPrescriptions,
    xrayReports: parsedXrayReports,
    labReports,
  };
}

module.exports = { saveDiagnosisReport, savePrescriptionRecord, saveXrayReport, getPatientRecords };
