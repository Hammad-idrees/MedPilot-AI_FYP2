const prisma = require("../utils/prisma");
const { ForbiddenError, NotFoundError, ConflictError } = require("../utils/errors");
const { ageInYears } = require("../utils/labFlagging");
const { resolveRenalFunction } = require("../utils/renalFunction");
const { runSafetyCheck, uncheckedItems, unrecognisedDrugs } = require("../utils/medicationSafety");

const MIN_OVERRIDE_REASON = 5;

async function loadPatientForDoctor(doctorUserId, patientId) {
  const patient = await prisma.patient.findUnique({
    where: { id: Number(patientId) },
    select: {
      id: true,
      fullName: true,
      dateOfBirth: true,
      gender: true,
      weight: true,
      heightCm: true,
      allergies: true,
      chronicDiseases: true,
      currentMedications: true,
      assignedDoctorId: true,
    },
  });
  if (!patient) throw new NotFoundError("Patient not found");
  if (patient.assignedDoctorId !== doctorUserId) {
    throw new ForbiddenError("You can only check prescriptions for your assigned patients");
  }
  return patient;
}

// The patient's saved medication list is the source of truth for "existing meds";
// the client cannot supply or hide them.
function parseCurrentMedications(text) {
  return String(text || "")
    .split(/[,;\n]/)
    .map((name) => name.trim())
    .filter(Boolean)
    .map((drugName) => ({ drugName, dose: "", frequency: "" }));
}

async function latestCreatinine(patientId) {
  const row = await prisma.labResult.findFirst({
    where: { testCode: "CREAT", labReport: { patientId } },
    orderBy: { labReport: { reportDate: "desc" } },
    include: { labReport: { select: { reportDate: true } } },
  });
  return row ? { value: row.value, date: row.labReport.reportDate } : null;
}

// The newest weight measured at a visit (vitals), which is what a dose per kg should use: the weight on the patient's
// profile is entered at registration and may be old.
async function latestWeight(patientId) {
  const row = await prisma.vitals.findFirst({
    where: { patientId, weightKg: { not: null } },
    orderBy: { recordedAt: "desc" },
    select: { weightKg: true, recordedAt: true },
  });
  return row ? { value: row.weightKg, date: row.recordedAt } : null;
}

// The patient and their kidney function, loaded once so several prescriptions can be checked against them.
async function loadCheckContext(doctorUserId, patientId, gfr) {
  const patient = await loadPatientForDoctor(doctorUserId, patientId);
  const renal = resolveRenalFunction({
    manualCrcl: gfr == null || gfr === "" ? null : Number(gfr),
    latestCreatinine: await latestCreatinine(patient.id),
    patient: { ageYears: ageInYears(patient.dateOfBirth), weightKg: patient.weight, gender: patient.gender },
  });
  return { patient, renal, weight: await latestWeight(patient.id) };
}

/**
 * The AI drug check (medicationAiService) can identify a drug the rules do not know, e.g. the brand "Augmentin"
 * as "amoxicillin + clavulanic acid". That identification is applied here, for the check and again when saving, so
 * the rules then check the generic ingredients and their flags are enforced like any other.
 * Only a drug the rules did NOT recognise may be renamed, and only to a name with at least one ingredient the rules
 * know: a known drug can never be renamed away from its own checks.
 */
function applyResolution(prescription, aiResolution) {
  if (!aiResolution || typeof aiResolution !== "object") return { prescription, resolutions: [] };
  const resolutions = [];
  const resolved = prescription.map((drug) => {
    const entered = String(drug?.drugName ?? "").trim();
    const checkedAs = typeof aiResolution[entered] === "string" ? aiResolution[entered].trim() : "";
    if (!entered || !checkedAs || unrecognisedDrugs([{ drugName: entered }]).length === 0) return drug;
    const parts = checkedAs.split("+").map((p) => p.trim()).filter(Boolean);
    const unknownParts = unrecognisedDrugs(parts.map((p) => ({ drugName: p })));
    if (parts.length === 0 || unknownParts.length >= parts.length) return drug;
    resolutions.push({ entered, checkedAs });
    return { ...drug, drugName: checkedAs };
  });
  return { prescription: resolved, resolutions };
}

const runCheck = ({ patient, renal, weight }, { prescription, hepaticStatus, isPregnant, aiResolution }) => {
  const { prescription: checked, resolutions } = applyResolution(prescription, aiResolution);
  return {
    ...runSafetyCheck({
      prescription: checked,
      existingMeds: parseCurrentMedications(patient.currentMedications),
      // age and weight for the dose check (a patient under 18 has no adult dose verdict; a dose per kg needs the weight):
      // the newest measured weight, else the weight on the profile (which has no date)
      patient: {
        ...patient,
        ageYears: ageInYears(patient.dateOfBirth),
        weightKg: weight?.value ?? patient.weight,
        weightAsOf: weight?.date ?? null,
      },
      renal,
      hepaticStatus,
      isPregnant: isPregnant === true,
    }),
    // drugs checked under the generic name the AI identified, shown next to the flags
    resolutions,
  };
};

async function checkPrescription(doctorUserId, payload) {
  const context = await loadCheckContext(doctorUserId, payload.patientId, payload.gfr);
  return { patient: context.patient, result: runCheck(context, payload) };
}

/** Several candidate prescriptions for one patient, with the patient and kidney function read once. */
async function checkPrescriptions(doctorUserId, patientId, prescriptions, { isPregnant, hepaticStatus } = {}) {
  const context = await loadCheckContext(doctorUserId, patientId);
  return {
    patient: context.patient,
    results: prescriptions.map((prescription) => runCheck(context, { prescription, isPregnant, hepaticStatus })),
  };
}

const isAcknowledged = (overrides, id) => {
  const reason = overrides?.[id];
  return typeof reason === "string" && reason.trim().length >= MIN_OVERRIDE_REASON;
};

// Re-runs the check on the final drug list and refuses critical flags that were not
// acknowledged with a reason, so the rule cannot be bypassed by skipping the UI.
async function reviewForSave(doctorUserId, { patientId, drugs, overrides, gfr, hepaticStatus, isPregnant, uncheckedAcknowledged, aiResolution }) {
  const { result } = await checkPrescription(doctorUserId, {
    patientId,
    prescription: drugs,
    gfr,
    hepaticStatus,
    isPregnant,
    aiResolution,
  });

  const unacknowledged = result.flags.filter((f) => f.severity === "critical" && !isAcknowledged(overrides, f.id));
  if (unacknowledged.length > 0) {
    throw new ConflictError("Critical safety flags must be acknowledged with a reason before saving", {
      code: "UNACKNOWLEDGED_CRITICAL",
      flags: unacknowledged.map(({ id, severity, message }) => ({ id, severity, message })),
    });
  }

  // Drugs the rules could not fully check need the prescriber's explicit acknowledgement, so "no flag" is never mistaken for "checked".
  // Only a real `true` counts; the acknowledgement is stored with who gave it and what it covered.
  const unchecked = uncheckedItems(result.summary);
  if (unchecked && uncheckedAcknowledged !== true) {
    throw new ConflictError("Some drugs could not be fully checked: acknowledge that you have checked them in another reference before saving", {
      code: "UNACKNOWLEDGED_UNCHECKED",
      unchecked,
    });
  }

  const checkedAt = new Date().toISOString();
  return {
    checkedAt,
    summary: result.summary,
    ...(unchecked ? { uncheckedAcknowledgement: { acknowledged: true, at: checkedAt, byDoctorId: doctorUserId, items: unchecked } } : {}),
    // brand names the AI identified, and the generic names the rules checked them as
    ...(result.resolutions.length ? { checkedAs: result.resolutions } : {}),
    renal: { crcl: result.renal.crcl, source: result.renal.source },
    flags: result.flags.map(({ id, severity, message }) => ({
      id,
      severity,
      message,
      ...(isAcknowledged(overrides, id) ? { overrideReason: String(overrides[id]).trim() } : {}),
    })),
  };
}

module.exports = {
  checkPrescription,
  checkPrescriptions,
  reviewForSave,
  parseCurrentMedications,
  loadPatientForDoctor,
  loadCheckContext,
  applyResolution,
};
