const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { ConflictError, ValidationError } = require("../utils/errors");
const { findPotentialDuplicates } = require("../utils/duplicateDetection");
const alertService = require("./alertService");
const followUpService = require("./followUpService");

// Patients that share a DOB or phone with the incoming one are only candidates;
// findPotentialDuplicates decides which are close enough to warn about.
const maskCnic = (cnic) => `*****-*******-${String(cnic).slice(-1)}`;

// Only what a receptionist needs to recognise the record; no phone, DOB or full CNIC.
const toDuplicateSummary = ({ id, fullName, cnic, reason }) => ({
  id,
  fullName,
  cnic: maskCnic(cnic),
  reason,
});

async function findDuplicateCandidates(payload, excludePatientId) {
  const dob = new Date(payload.dateOfBirth);
  if (Number.isNaN(dob.getTime())) throw new ValidationError("Date of birth is not a valid date");
  // phone is stored encrypted; `phoneNumber: value` is answered from its blind-index hash (exact digits)
  const phoneDigits = String(payload.phoneNumber || "").replace(/\D/g, "");
  const hasUsablePhone = phoneDigits.length >= 7;
  const nextDay = new Date(dob.getTime() + 24 * 60 * 60 * 1000);
  const candidates = await prisma.patient.findMany({
    where: {
      ...(excludePatientId ? { id: { not: excludePatientId } } : {}),
      OR: [
        { dateOfBirth: { gte: dob, lt: nextDay } },
        ...(hasUsablePhone ? [{ phoneNumber: payload.phoneNumber }] : []),
      ],
    },
    select: { id: true, fullName: true, dateOfBirth: true, phoneNumber: true, cnic: true },
    take: 200,
  });
  return findPotentialDuplicates(payload, candidates);
}

async function createPatient(receptionistUserId, payload) {
  const existing = await prisma.patient.findUnique({
    where: { cnic: payload.cnic },
  });

  if (existing) {
    throw new ConflictError("A patient with this CNIC already exists");
  }

  if (!payload.confirmDuplicate) {
    const duplicates = await findDuplicateCandidates(payload);
    if (duplicates.length > 0) {
      throw new ConflictError("A similar patient record already exists", {
        code: "POSSIBLE_DUPLICATE",
        duplicates: duplicates.map(toDuplicateSummary),
      });
    }
  }

  const patient = await prisma.patient.create({
    data: {
      fullName: payload.fullName,
      dateOfBirth: new Date(payload.dateOfBirth),
      gender: payload.gender,
      phoneNumber: payload.phoneNumber,
      cnic: payload.cnic,
      bloodGroup: payload.bloodGroup,
      weight:
        payload.weight != null && payload.weight !== ""
          ? Number(payload.weight)
          : null,
      heightCm:
        payload.heightCm != null && payload.heightCm !== ""
          ? Number(payload.heightCm)
          : null,
      allergies: payload.allergies || null,
      chronicDiseases: payload.chronicDiseases || null,
      currentMedications: Array.isArray(payload.currentMedications)
        ? payload.currentMedications.filter(Boolean).join(", ") || null
        : payload.currentMedications || null,
      createdByReceptionistId: receptionistUserId,
    },
  });

  logger.info("Patient created", { patientId: patient.id, receptionistUserId });
  return patient;
}

async function getPatientById(patientId) {
  const id = Number(patientId);
  if (!Number.isInteger(id) || id < 1) {
    throw new ValidationError("Patient id must be a positive integer");
  }
  const patient = await prisma.patient.findUnique({
    where: { id },
    select: {
      id: true,
      fullName: true,
      dateOfBirth: true,
      gender: true,
      phoneNumber: true,
      cnic: true,
      bloodGroup: true,
      weight: true,
      heightCm: true,
      allergies: true,
      chronicDiseases: true,
      currentMedications: true,
      assignedDoctorId: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  if (!patient) {
    throw new ValidationError("Patient not found");
  }
  return patient;
}

async function updatePatient(_receptionistUserId, patientId, payload) {
  const id = Number(patientId);
  const existing = await prisma.patient.findUnique({ where: { id } });
  if (!existing) {
    throw new ValidationError("Patient not found");
  }

  if (payload.cnic !== existing.cnic) {
    const cnicTaken = await prisma.patient.findUnique({
      where: { cnic: payload.cnic },
    });
    // the lookup ignores formatting, so re-formatting the patient's own CNIC finds themselves
    if (cnicTaken && cnicTaken.id !== id) {
      throw new ConflictError("A patient with this CNIC already exists");
    }
  }

  const currentMedicationsStr = Array.isArray(payload.currentMedications)
    ? payload.currentMedications.filter(Boolean).join(", ") || null
    : payload.currentMedications || null;

  const patient = await prisma.patient.update({
    where: { id },
    data: {
      fullName: payload.fullName,
      dateOfBirth: new Date(payload.dateOfBirth),
      gender: payload.gender,
      phoneNumber: payload.phoneNumber,
      cnic: payload.cnic,
      bloodGroup: payload.bloodGroup,
      weight:
        payload.weight != null && payload.weight !== ""
          ? Number(payload.weight)
          : null,
      heightCm:
        payload.heightCm != null && payload.heightCm !== ""
          ? Number(payload.heightCm)
          : null,
      allergies: payload.allergies || null,
      chronicDiseases: payload.chronicDiseases || null,
      currentMedications: currentMedicationsStr,
    },
  });

  logger.info("Patient updated", { patientId: id });
  return patient;
}

async function removePatientAssignment(receptionistUserId, patientId) {
  const patient = await prisma.patient.findUnique({ where: { id: Number(patientId) } });
  if (!patient) throw new ValidationError("Patient not found");
  if (!patient.assignedDoctorId) throw new ValidationError("Patient is not currently assigned to any doctor");

  const updated = await prisma.patient.update({
    where: { id: Number(patientId) },
    data: { assignedDoctorId: null },
  });

  // open alerts wait, unassigned, until the patient has a doctor again
  await alertService.reassignOpenAlerts(Number(patientId), null);

  logger.info("Patient assignment removed", { patientId, receptionistUserId });
  return updated;
}

async function assignPatientToDoctor(receptionistUserId, patientId, doctorId) {
  const doctor = await prisma.user.findUnique({
    where: { id: doctorId },
    select: { id: true, role: true },
  });

  if (!doctor || doctor.role !== "DOCTOR") {
    throw new ValidationError("doctorId must reference an existing DOCTOR user");
  }

  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
  });

  if (!patient) {
    throw new ValidationError("Patient not found");
  }

  const updated = await prisma.patient.update({
    where: { id: patientId },
    data: { assignedDoctorId: doctorId },
  });

  await alertService.reassignOpenAlerts(patientId, doctorId);
  await followUpService.reassignOpenFollowUps(patientId, doctorId);

  logger.info("Patient assigned to doctor", {
    patientId,
    doctorId,
    receptionistUserId,
  });

  return updated;
}

async function listPatients() {
  return await prisma.patient.findMany({
    select: {
      id: true,
      fullName: true,
      cnic: true,
      dateOfBirth: true,
      gender: true,
      bloodGroup: true,
      weight: true,
      heightCm: true,
      assignedDoctorId: true,
      assignedDoctor: {
        select: { id: true, fullName: true },
      },
      createdByReceptionistId: true,
      createdByReceptionist: {
        select: { id: true, fullName: true },
      },
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
}

async function listPatientsForNurse(nurseUserId) {
  const patients = await prisma.patient.findMany({
    where: { assignedDoctor: { doctorLinks: { some: { nurseId: nurseUserId } } } },
    select: {
      id: true,
      fullName: true,
      dateOfBirth: true,
      gender: true,
      weight: true,
      heightCm: true,
      assignedDoctor: { select: { id: true, fullName: true } },
    },
    take: 500,
  });
  // The name is stored encrypted, so the database cannot sort by it.
  return patients.sort((a, b) => a.fullName.localeCompare(b.fullName));
}

async function listAssignedPatientsForDoctor(doctorUserId) {
  return await prisma.patient.findMany({
    where: { assignedDoctorId: doctorUserId },
    select: {
      id: true,
      fullName: true,
      dateOfBirth: true,
      gender: true,
      phoneNumber: true,
      cnic: true,
      bloodGroup: true,
      weight: true,
      heightCm: true,
      allergies: true,
      chronicDiseases: true,
      currentMedications: true,
      assignedDoctorId: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { updatedAt: "desc" },
    take: 500,
  });
}

async function deletePatient(receptionistUserId, patientId) {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: { id: true, assignedDoctorId: true, createdByReceptionistId: true },
  });

  if (!patient) {
    throw new ValidationError("Patient not found");
  }

  // For now, any receptionist can delete. If you want to restrict it to the creator,
  // enforce: patient.createdByReceptionistId === receptionistUserId
  await prisma.patient.delete({ where: { id: patientId } });

  logger.info("Patient deleted", {
    patientId,
    receptionistUserId,
    assignedDoctorId: patient.assignedDoctorId,
  });

  return { id: patientId };
}

module.exports = {
  createPatient,
  getPatientById,
  updatePatient,
  assignPatientToDoctor,
  removePatientAssignment,
  listPatients,
  listAssignedPatientsForDoctor,
  listPatientsForNurse,
  deletePatient,
};

