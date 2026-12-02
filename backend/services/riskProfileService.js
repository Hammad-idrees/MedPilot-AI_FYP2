const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { PROFILE_FIELDS, pickProfileFields } = require("../utils/riskProfile");
const { loadAssignedPatient } = require("./riskPatientAccess");

const EMPTY_PROFILE = Object.fromEntries(PROFILE_FIELDS.map((field) => [field, null]));

const toResponse = (patientId, row) => ({
  patientId,
  profile: row ? Object.fromEntries(PROFILE_FIELDS.map((field) => [field, row[field] ?? null])) : { ...EMPTY_PROFILE },
  updatedAt: row?.updatedAt ?? null,
  updatedById: row?.updatedById ?? null,
});

/** The stored profile, or an all-null profile when none has been recorded. Used by the assessment too. */
async function findProfile(patientId) {
  return prisma.riskProfile.findUnique({ where: { patientId } });
}

async function getProfile(doctorUserId, patientId) {
  const patient = await loadAssignedPatient(doctorUserId, patientId);
  return toResponse(patient.id, await findProfile(patient.id));
}

// Creates or updates the one profile row of a patient. Only the named risk profile fields are written; a null
// clears a field and an absent key is kept. The caller has already validated `changes`.
async function saveProfile(doctorUserId, patientId, changes) {
  const patient = await loadAssignedPatient(doctorUserId, patientId);
  const data = { ...pickProfileFields(changes), updatedById: doctorUserId };
  const row = await prisma.riskProfile.upsert({
    where: { patientId: patient.id },
    create: { patientId: patient.id, ...data },
    update: data,
  });
  logger.info("Risk profile saved", { patientId: patient.id, doctorUserId, fields: Object.keys(pickProfileFields(changes)) });
  return toResponse(patient.id, row);
}

module.exports = { getProfile, saveProfile, findProfile };
