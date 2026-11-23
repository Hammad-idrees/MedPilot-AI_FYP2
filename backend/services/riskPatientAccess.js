const prisma = require("../utils/prisma");
const { ForbiddenError, NotFoundError, ValidationError } = require("../utils/errors");
const { ageInYears } = require("../utils/labFlagging");

const MIN_ADULT_AGE = 18;

/** The patient, only when the doctor is the assigned doctor and the patient is an adult. */
async function loadAssignedPatient(doctorUserId, patientId) {
  const patient = await prisma.patient.findUnique({
    where: { id: Number(patientId) },
    select: { id: true, fullName: true, dateOfBirth: true, gender: true, weight: true, heightCm: true, assignedDoctorId: true },
  });
  if (!patient) throw new NotFoundError("Patient not found");
  if (patient.assignedDoctorId !== doctorUserId) throw new ForbiddenError("You can only assess your assigned patients");
  if (ageInYears(patient.dateOfBirth) < MIN_ADULT_AGE) {
    throw new ValidationError("The risk models were trained on adults and cannot be used for patients under 18");
  }
  return patient;
}

module.exports = { loadAssignedPatient };
