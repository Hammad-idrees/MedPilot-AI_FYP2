const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { ValidationError, NotFoundError } = require("../utils/errors");
const { ageInYears } = require("../utils/labFlagging");
const { containsPhrase } = require("../utils/drugMatching");
const { REVIEW_STATUS } = require("../data/treatmentGuidelines");
const { findGuidelines, regimenStatus, checkApplicability, mightBePregnant } = require("../utils/treatmentPlan");
const { interpretLabs, unexplainedAbnormal } = require("../utils/labInterpretation");
const { findTrends } = require("../utils/labTrends");
const labAiService = require("./labAiService");
const medicationSafetyService = require("./medicationSafetyService");
const guidelineLibraryService = require("./guidelineLibraryService");
const treatmentAiService = require("./treatmentAiService");
const { buildInputs } = require("./riskInputService");

const DISCLAIMER =
  "Clinical decision support only. The regimens come from a guideline (a curated rule table or a clinician-approved library entry), not from a language model. " +
  "Use physician judgement, local protocols and your formulary before prescribing.";

const PLAN_DISCLAIMER_LAB =
  "These are prompts for the clinician, not orders or diagnoses. They are drawn from a curated rule table that has not been clinically reviewed.";

// ---- guideline catalogue --------------------------------------------------------------------------

const summary = ({ id, name, category, summary: text, reviewStatus }) => ({
  id,
  name,
  category,
  summary: text,
  reviewed: Boolean(reviewStatus?.reviewed),
  reviewLabel: reviewStatus?.label ?? REVIEW_STATUS.label,
});

async function listGuidelines() {
  const guidelines = await guidelineLibraryService.activeGuidelines();
  return { guidelines: guidelines.map(summary).sort((a, b) => a.name.localeCompare(b.name)), reviewStatus: REVIEW_STATUS };
}

// ---- calculator prefill ----------------------------------------------------------------------------

// Words in the chronic-disease text that mean the flag is probably true. They are offered as hints
// to confirm, never filled in silently.
const CONDITION_HINTS = {
  diabetes: ["diabetes", "diabetic", "t2dm", "dm"],
  hypertension: ["hypertension", "hypertensive", "htn", "high blood pressure"],
  heartFailure: ["heart failure", "chf", "cardiac failure"],
  strokeTia: ["stroke", "tia", "transient ischaemic attack", "transient ischemic attack", "cva"],
  vascularDisease: ["myocardial infarction", "heart attack", "peripheral arterial disease", "peripheral artery disease", "pad", "angina", "coronary artery disease", "cad", "ihd"],
};

const hintsFromText = (text) =>
  Object.fromEntries(
    Object.entries(CONDITION_HINTS)
      .filter(([, terms]) => terms.some((term) => containsPhrase(text, term)))
      .map(([key]) => [key, true]),
  );

/** Values from the patient's record that the calculators can start from, with where each came from. */
async function calculatorInputs(doctorId, patientId) {
  const patient = await medicationSafetyService.loadPatientForDoctor(doctorId, patientId);
  const built = await buildInputs(patient);
  const f = built.features;

  const inputs = {
    age: f.age,
    sex: f.sex,
    weightKg: built.weightKg ?? undefined,
    heightCm: built.heightCm ?? undefined,
    systolicBp: f.systolicBp,
    diastolicBp: f.diastolicBp,
    creatinine: f.creatinine,
    bun: f.urea,
    totalCholesterol: f.totalCholesterol,
    hdl: built.extraLabs.hdl?.value,
  };
  const present = Object.fromEntries(Object.entries(inputs).filter(([, v]) => v !== undefined && v !== null));

  return {
    inputs: present,
    provenance: built.provenance,
    // the record names conditions in free text: these are suggestions for the doctor to confirm
    hints: hintsFromText(patient.chronicDiseases),
    note: "Values come from the latest records and may be out of date. Check each one before relying on the result.",
  };
}

// ---- treatment plan ---------------------------------------------------------------------------------

const toFlag = ({ id, severity, message }) => ({ id, severity, message });

function resolveGuideline({ conditionId, diagnosis }, guidelines) {
  if (conditionId) {
    const guideline = guidelines.find((g) => g.id === conditionId);
    if (!guideline) throw new NotFoundError("Unknown condition");
    return { guideline, by: "conditionId", matchedAlias: null, others: [] };
  }
  const matches = findGuidelines(diagnosis, guidelines);
  if (matches.length === 0) return null;
  const [first, ...rest] = matches;
  return { guideline: first.guideline, by: "diagnosis", matchedAlias: first.matchedAlias, others: rest.map((m) => summary(m.guideline)) };
}

// What the plan assumed because nobody said otherwise. Shown to the doctor next to the regimens, so a
// "no flag raised" is never read as covering something that was not checked.
function assumptionsFor({ isPregnant, hepaticStatus, askPregnancy }) {
  const notes = [];
  if (askPregnancy && isPregnant === undefined) {
    notes.push("Pregnancy status was not given, so cautions about pregnancy were not applied. Say whether she is pregnant to apply them.");
  }
  if (!hepaticStatus) notes.push("Liver function was assumed normal.");
  return notes;
}

/**
 * The guideline plan for a diagnosis, with every regimen run through the same safety check a prescription
 * gets: this patient's allergies, current medicines, conditions and kidney function (and pregnancy and
 * liver status when given). Regimens the check blocks are still shown, marked as such, so the doctor sees
 * why they were set aside. A guideline is withheld, not adapted, when the patient is outside the people it
 * was written for (a child, a man for a women-only guideline, a pregnant woman).
 */
async function treatmentPlan(doctorId, patientId, { conditionId, diagnosis, isPregnant, hepaticStatus }) {
  if (!conditionId && !String(diagnosis ?? "").trim()) throw new ValidationError("Give a conditionId or a diagnosis");

  // authorise and read the patient before saying anything about the data set
  const patient = await medicationSafetyService.loadPatientForDoctor(doctorId, patientId);
  const age = ageInYears(patient.dateOfBirth);
  const who = { age, sex: patient.gender, isPregnant };
  const askPregnancy = mightBePregnant(who);

  const guidelines = await guidelineLibraryService.activeGuidelines();
  const available = guidelines.map(summary).sort((a, b) => a.name.localeCompare(b.name));
  const resolved = resolveGuideline({ conditionId, diagnosis }, guidelines);
  if (!resolved) {
    return {
      matched: false,
      // the doctor can ask the AI for a safety-checked suggestion instead (see suggestTreatment)
      aiSuggestionAvailable: Boolean(String(diagnosis ?? "").trim()),
      message: "No guideline covers this diagnosis yet. Use your own judgement and local protocols, or ask the AI for a safety-checked suggestion.",
      available,
      reviewStatus: REVIEW_STATUS,
      disclaimer: DISCLAIMER,
    };
  }

  const { guideline } = resolved;
  const notApplicable = checkApplicability(guideline, who);
  if (notApplicable) {
    return {
      matched: false,
      withheld: { code: notApplicable.code, guideline: summary(guideline) },
      message: notApplicable.message,
      available,
      reviewStatus: guideline.reviewStatus ?? REVIEW_STATUS,
      disclaimer: DISCLAIMER,
    };
  }

  const { results } = await medicationSafetyService.checkPrescriptions(
    doctorId,
    patientId,
    guideline.regimens.map((r) => r.drugs),
    { isPregnant, hepaticStatus },
  );
  const renal = results[0]?.renal ?? null;
  const checked = guideline.regimens.map((regimen, i) => {
    const flags = results[i].flags.map(toFlag);
    return {
      id: regimen.id,
      label: regimen.label,
      line: regimen.line,
      when: regimen.when,
      drugs: regimen.drugs,
      cautions: regimen.cautions,
      status: regimenStatus(flags, results[i].summary),
      safety: { summary: results[i].summary, flags },
    };
  });

  logger.info("Treatment plan generated", { patientId, doctorId, guideline: guideline.id });

  return {
    matched: true,
    match: { by: resolved.by, matchedAlias: resolved.matchedAlias },
    otherMatches: resolved.others,
    guideline: {
      id: guideline.id,
      name: guideline.name,
      category: guideline.category,
      summary: guideline.summary,
      nonDrug: guideline.nonDrug,
      monitoring: guideline.monitoring,
      redFlags: guideline.redFlags,
      followUp: guideline.followUp,
      relatedCalculators: guideline.relatedCalculators,
      sources: guideline.sources,
    },
    patientContext: {
      age,
      sex: patient.gender,
      allergies: patient.allergies || null,
      chronicDiseases: patient.chronicDiseases || null,
      currentMedications: medicationSafetyService.parseCurrentMedications(patient.currentMedications).map((m) => m.drugName),
      renal: { crcl: renal?.crcl ?? null, source: renal?.source ?? null },
    },
    pregnancy: { askable: askPregnancy, status: isPregnant === true ? "yes" : isPregnant === false ? "no" : "unknown" },
    assumptions: assumptionsFor({ isPregnant, hepaticStatus, askPregnancy }),
    regimens: checked,
    reviewStatus: guideline.reviewStatus ?? REVIEW_STATUS,
    disclaimer: DISCLAIMER,
  };
}

// ---- AI in treatment recommendation -------------------------------------------------------------------

/** Way 1: which of the guideline's regimens fit this patient best, and why. The plan is rebuilt first so the advice uses fresh safety results. */
async function treatmentAdvice(doctorId, patientId, body) {
  const plan = await treatmentPlan(doctorId, patientId, body);
  if (!plan.matched) throw new ValidationError(plan.message || "No guideline applies, so there are no regimens to choose between.");
  const advice = await treatmentAiService.adviseRegimen(doctorId, patientId, plan, body);
  logger.info("Treatment advice generated", { patientId, doctorId, guideline: plan.guideline.id });
  return { advice, plan };
}

/** Way 2: an AI plan, safety-checked, for a diagnosis no guideline covers. Refused when a guideline does cover it. */
async function suggestTreatment(doctorId, patientId, body) {
  const guidelines = await guidelineLibraryService.activeGuidelines();
  // checked before anything is sent to the model: a covered diagnosis gets the approved guideline, not AI
  await medicationSafetyService.loadPatientForDoctor(doctorId, patientId);
  if (findGuidelines(body.diagnosis, guidelines).length) {
    throw new ValidationError("A guideline covers this diagnosis: use the guideline plan instead of an AI suggestion.");
  }
  const plan = await treatmentAiService.suggestPlan(doctorId, patientId, body);
  logger.info("AI treatment suggestion generated", { patientId, doctorId });
  return { plan };
}

// ---- lab interpretation ------------------------------------------------------------------------------

/**
 * Follow-up tests suggested by the patient's recorded results. Reads the newest result of every test
 * directly (not through the capped report list): newest report first, and the later entry first on a tie.
 */
const TREND_WINDOW_DAYS = 365;
const MAX_HISTORY_ROWS = 2000;
const RESULT_FIELDS = { id: true, testCode: true, testName: true, value: true, unit: true, flag: true, refLow: true, refHigh: true, labReport: { select: { reportDate: true } } };
const flatten = ({ labReport, ...r }) => ({ ...r, reportDate: labReport.reportDate });

async function labInterpretation(doctorId, patientId) {
  await medicationSafetyService.loadPatientForDoctor(doctorId, patientId);
  const where = { labReport: { patientId: Number(patientId) } };
  const [rows, history, resultCount] = await Promise.all([
    prisma.labResult.findMany({ where, orderBy: [{ labReport: { reportDate: "desc" } }, { id: "desc" }], distinct: ["testCode"], select: RESULT_FIELDS }),
    // a year of history, for the trend rules
    prisma.labResult.findMany({
      where: { labReport: { patientId: Number(patientId), reportDate: { gte: new Date(Date.now() - TREND_WINDOW_DAYS * 24 * 60 * 60 * 1000) } } },
      orderBy: [{ labReport: { reportDate: "desc" } }, { id: "desc" }],
      take: MAX_HISTORY_ROWS,
      select: RESULT_FIELDS,
    }),
    prisma.labResult.count({ where }),
  ]);
  const latest = rows.map(flatten);
  const patterns = interpretLabs(latest);
  const trends = findTrends(history.map(flatten));
  const abnormalCount = latest.filter((r) => ["LOW", "HIGH", "CRITICAL_LOW", "CRITICAL_HIGH"].includes(r.flag)).length;
  return {
    patientId: Number(patientId),
    resultCount,
    testCount: latest.length,
    abnormalCount,
    patterns,
    trends,
    otherAbnormal: unexplainedAbnormal(latest, { patterns, trends }),
    reviewStatus: REVIEW_STATUS,
    disclaimer: PLAN_DISCLAIMER_LAB,
  };
}

/** C: an AI explanation of the patient's results as a whole, on the doctor's request. The rule output above stays the base. */
async function labAiExplanation(doctorId, patientId) {
  const interpretation = await labInterpretation(doctorId, patientId);
  if (interpretation.resultCount === 0) throw new ValidationError("This patient has no lab results to explain.");
  const latest = (
    await prisma.labResult.findMany({
      where: { labReport: { patientId: Number(patientId) } },
      orderBy: [{ labReport: { reportDate: "desc" } }, { id: "desc" }],
      distinct: ["testCode"],
      select: RESULT_FIELDS,
    })
  ).map(flatten);
  const explanation = await labAiService.explainLabs(doctorId, patientId, { latest, interpretation });
  logger.info("Lab AI explanation generated", { patientId, doctorId });
  return { explanation };
}

module.exports = { listGuidelines, calculatorInputs, treatmentPlan, treatmentAdvice, suggestTreatment, labInterpretation, labAiExplanation };
