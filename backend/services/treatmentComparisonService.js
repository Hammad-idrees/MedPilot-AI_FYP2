const logger = require("../utils/logger");
const { ValidationError, NotFoundError } = require("../utils/errors");
const { ageInYears } = require("../utils/labFlagging");
const { REVIEW_STATUS } = require("../data/treatmentGuidelines");
const { regimenStatus, checkApplicability, mightBePregnant } = require("../utils/treatmentPlan");
const { compareRegimens, COMPARABLE_GUIDELINES } = require("../utils/treatmentComparison");
const { loadAssignedPatient } = require("./riskPatientAccess");
const { loadRecord, buildInputs } = require("./riskInputService");
const medicationSafetyService = require("./medicationSafetyService");
const guidelineLibraryService = require("./guidelineLibraryService");

const PREGNANCY_NOTE = "Pregnancy was not asked. Many of these drugs are unsafe in pregnancy: answer the pregnancy question before relying on this comparison.";

/** The newest recorded value of each measure the comparison starts from, with its date. Nothing is typed or estimated. */
async function baselinesFor(patient) {
  const record = await loadRecord(patient, { published: false });
  const built = await buildInputs(patient, {}, { record });
  const bp = built.guidelineInputs.bloodPressure;
  const bpDate = built.guidelineDates.bloodPressure;
  return {
    hba1c: built.extraLabs.hba1c ?? null,
    ldl: built.extraLabs.ldl ?? null,
    bp: bp?.systolic != null && bp?.diastolic != null && bpDate ? { systolic: bp.systolic, diastolic: bp.diastolic, date: bpDate } : null,
  };
}

// The same safety check the treatment plan uses, so a regimen that looks best on effect size still shows it is blocked for this patient.
// It also returns the patient, whose current medicines decide which regimens the average change does not apply to.
async function safetyByRegimen(doctorId, patientId, guideline, isPregnant) {
  const { patient, results } = await medicationSafetyService.checkPrescriptions(doctorId, patientId, guideline.regimens.map((r) => r.drugs), { isPregnant });
  const safety = Object.fromEntries(
    guideline.regimens.map((regimen, i) => [
      regimen.id,
      { status: regimenStatus(results[i].flags, results[i].summary), flags: results[i].flags.map(({ severity, message }) => ({ severity, message })) },
    ]),
  );
  const currentMedications = medicationSafetyService.parseCurrentMedications(patient.currentMedications).map((m) => m.drugName);
  return { safety, currentMedications };
}

/**
 * Side-by-side expected effect of a guideline's regimens for one patient: the doctor's assigned adult patient, one of the three comparable guidelines.
 * Read-only: it saves nothing, raises no alert and calls no model.
 */
async function treatmentComparison(doctorId, patientId, { conditionId, isPregnant } = {}) {
  const patient = await loadAssignedPatient(doctorId, patientId);
  if (!COMPARABLE_GUIDELINES.includes(conditionId)) {
    throw new ValidationError("A comparison is available for type 2 diabetes, hypertension and dyslipidaemia only");
  }
  const guideline = (await guidelineLibraryService.activeGuidelines()).find((g) => g.id === conditionId);
  if (!guideline) throw new NotFoundError("Guideline not found");

  const who = { age: ageInYears(patient.dateOfBirth), sex: patient.gender, isPregnant };
  const notApplicable = checkApplicability(guideline, who);
  if (notApplicable) {
    return { matched: false, withheld: { code: notApplicable.code, guideline: { id: guideline.id, name: guideline.name } }, message: notApplicable.message, reviewStatus: guideline.reviewStatus ?? REVIEW_STATUS };
  }

  const [baselines, { safety, currentMedications }] = await Promise.all([baselinesFor(patient), safetyByRegimen(doctorId, patient.id, guideline, isPregnant)]);
  const comparison = compareRegimens({ guideline, baselines, currentMedications });
  logger.info("Treatment comparison generated", { patientId: patient.id, doctorId, guideline: guideline.id });

  return {
    matched: true,
    ...comparison,
    items: comparison.items.map((item) => ({ ...item, safety: safety[item.regimenId] })),
    notes: mightBePregnant(who) && isPregnant === undefined ? [PREGNANCY_NOTE] : [],
    reviewStatus: guideline.reviewStatus ?? REVIEW_STATUS,
    asOf: new Date().toISOString(),
  };
}

module.exports = { treatmentComparison };
