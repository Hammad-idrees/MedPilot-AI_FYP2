const prisma = require("../utils/prisma");
const { ForbiddenError, NotFoundError, ValidationError } = require("../utils/errors");
const { ageInYears } = require("../utils/labFlagging");

const MIN_ADULT_AGE = 18;

/**
 * True when the user is the patient's assigned doctor, or a NURSE linked to that doctor. The role check on the link means a user whose role
 * was changed away from NURSE loses access even if an old link row is still there.
 */
async function mayWorkOnPatientOf(actorUserId, assignedDoctorId) {
  if (assignedDoctorId == null) return false;
  if (assignedDoctorId === actorUserId) return true;
  const link = await prisma.nurseDoctorLink.findFirst({
    where: { nurseId: actorUserId, doctorId: assignedDoctorId, nurse: { role: "NURSE" } },
    select: { nurseId: true },
  });
  return Boolean(link);
}

/** The patient, only when the user is the assigned doctor or a nurse linked to that doctor, and the patient is an adult. */
async function loadAssignedPatient(doctorUserId, patientId) {
  const patient = await prisma.patient.findUnique({
    where: { id: Number(patientId) },
    select: { id: true, fullName: true, dateOfBirth: true, gender: true, weight: true, heightCm: true, assignedDoctorId: true },
  });
  if (!patient) throw new NotFoundError("Patient not found");
  if (!(await mayWorkOnPatientOf(doctorUserId, patient.assignedDoctorId))) {
    throw new ForbiddenError("You can only assess your assigned patients");
  }
  if (ageInYears(patient.dateOfBirth) < MIN_ADULT_AGE) {
    throw new ValidationError("The risk models were trained on adults and cannot be used for patients under 18");
  }
  return patient;
}

module.exports = { loadAssignedPatient, mayWorkOnPatientOf };
