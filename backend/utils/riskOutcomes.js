// Shadow-mode outcome tracking: did a later structured result in the same patient's record come back abnormal for what
// the model scored? Pure functions with an injected clock. Only structured lab values are read, never free text, and a
// patient with no later test is excluded, never counted as a negative.
//
// A later abnormal result is a screening-positive, NOT a diagnosis. ADA requires confirmatory testing (two abnormal
// results, from the same sample or from two separate samples) and KDIGO requires abnormality for at least 3 months and
// warns that a single abnormal value may be acute kidney injury. So these outcomes overstate true disease. The status
// keys and field names ("confirmed", "not_confirmed", `confirmed`, `notConfirmed`) are kept so that API consumers do not
// break; read them as "later abnormal result" and "no later abnormal result". Wording shown to people says so.
//
// Definitions (single measurements; the stricter `repeatAbnormal` flag is described below):
//   diabetes  "later abnormal result" when a later HbA1c >= 6.5 % or fasting glucose >= 126 mg/dL; "no later abnormal
//             result" when later results of those two tests exist and none reaches the cut-off. Random glucose is not used.
//   kidney    "later abnormal result" when a later eGFR (CKD-EPI 2021, from creatinine, at the patient's age on that day)
//             < 60 or a later UACR >= 30 mg/g; "no later abnormal result" when later results exist and none reaches either.
//   heart     the record holds no structured outcome, so none is assigned.
// Any later abnormal result counts ("a positive wins"); this is a choice, because a clinician would repeat a
// discordant test rather than average it. A patient who already met the definition on or before the assessment
// (a prior positive result, or known diabetes recorded in the risk profile at that time) is excluded: such a patient
// is a prevalent case, and counting it as a prediction that came true would flatter the model.
//
// repeatAbnormal (stricter second tier, reported beside the primary number only; AUROC and recalibration do not use it):
//   diabetes  1 when at least two of the later HbA1c / fasting glucose results are abnormal.
//   kidney    1 when two later abnormal results (eGFR under 60 or UACR of 30 or more) are at least 90 days apart.
//   It is 0 for a patient with a later abnormal result who does not meet this, and 0 with no later abnormal result.
//   Two results of different kinds count (for example HbA1c and fasting glucose), which is looser than a strict
//   same-test confirmation, and the 90-day gap for kidney is a minimum, so this is still not a diagnosis.

const { egfrCkdEpi2021 } = require("./guidelines");
const { ageInYears } = require("./labFlagging");

const DAY_MS = 24 * 60 * 60 * 1000;
const HBA1C_CUTOFF = 6.5;
const FASTING_GLUCOSE_CUTOFF = 126;
const EGFR_CUTOFF = 60;
const UACR_CUTOFF = 30;
const KIDNEY_PERSISTENCE_DAYS = 90;

/** Shown wherever outcome rates, AUROC or a recalibration proposal are presented. */
const OUTCOME_CAVEAT =
  "A single later abnormal test is not a diagnosis: ADA requires confirmation and KDIGO requires abnormality for at least 3 months, so these rates overstate true disease.";

const STATUS = Object.freeze({
  CONFIRMED: "confirmed",
  NOT_CONFIRMED: "not_confirmed",
  NO_FOLLOW_UP: "no_follow_up",
  ALREADY_DIAGNOSED: "already_diagnosed",
  NO_PROBABILITY: "no_probability",
  WINDOW_NOT_ELAPSED: "window_not_elapsed",
  UNSUPPORTED: "unsupported",
});

const UNSUPPORTED_REASON = {
  heart: "No structured outcome is available for heart disease in the record, so none is assigned and no performance is reported.",
};

const OUTCOME_TEST_CODES = { diabetes: ["HBA1C", "GLU_F"], kidney: ["CREAT", "UACR"] };

/** @returns {boolean|null} whether one lab result meets the outcome definition; null when it cannot be judged */
function meetsDefinition(condition, lab, patient) {
  if (condition === "diabetes") {
    if (lab.code === "HBA1C") return lab.value >= HBA1C_CUTOFF;
    if (lab.code === "GLU_F") return lab.value >= FASTING_GLUCOSE_CUTOFF;
    return null;
  }
  if (condition === "kidney") {
    if (lab.code === "UACR") return lab.value >= UACR_CUTOFF;
    if (lab.code === "CREAT") {
      const egfr = egfrCkdEpi2021({ creatinine: lab.value, age: ageInYears(patient.dateOfBirth, new Date(lab.date)), gender: patient.gender });
      return egfr == null ? null : egfr < EGFR_CUTOFF;
    }
  }
  return null;
}

/** Results relevant to the condition with a verdict each, split at the assessment time. Results after `now` are ignored. */
function splitReadings(condition, labs, patient, assessedAt, now) {
  const codes = OUTCOME_TEST_CODES[condition] ?? [];
  const judged = labs
    .filter((lab) => codes.includes(lab.code) && Number.isFinite(lab.value) && new Date(lab.date) <= now)
    .map((lab) => ({ at: new Date(lab.date), positive: meetsDefinition(condition, lab, patient) }))
    .filter((reading) => reading.positive !== null);
  return { prior: judged.filter((r) => r.at <= assessedAt), later: judged.filter((r) => r.at > assessedAt) };
}

/** Stricter tier: two abnormal results for diabetes, two at least 90 days apart for kidney. @param {Array<{at: Date}>} abnormal later abnormal readings */
function hasRepeatAbnormal(condition, abnormal) {
  if (abnormal.length < 2) return false;
  if (condition === "diabetes") return true;
  const times = abnormal.map((r) => r.at.getTime());
  return Math.max(...times) - Math.min(...times) >= KIDNEY_PERSISTENCE_DAYS * DAY_MS;
}

/**
 * The observed outcome of one condition in one assessment.
 * @param {{condition: string, assessment: {createdAt: Date, probability: number|null, knownDiabetes?: boolean|null},
 *          labs: Array<{code: string, date: Date, value: number}>, patient: {dateOfBirth: Date, gender: string},
 *          now: Date, windowDays: number}} input
 * @returns {{status: string, observed: 0|1|null, repeatAbnormal?: 0|1, reason?: string}} repeatAbnormal is set when observed is not null
 */
function assignOutcome({ condition, assessment, labs, patient, now, windowDays }) {
  const none = (status, reason) => ({ status, observed: null, ...(reason ? { reason } : {}) });
  if (UNSUPPORTED_REASON[condition]) return none(STATUS.UNSUPPORTED, UNSUPPORTED_REASON[condition]);
  if (!OUTCOME_TEST_CODES[condition]) return none(STATUS.UNSUPPORTED, "No outcome definition for this condition.");
  if (!Number.isFinite(assessment.probability)) return none(STATUS.NO_PROBABILITY);

  const assessedAt = new Date(assessment.createdAt);
  if (assessedAt.getTime() + windowDays * DAY_MS > now.getTime()) return none(STATUS.WINDOW_NOT_ELAPSED);

  const { prior, later } = splitReadings(condition, labs, patient, assessedAt, now);
  if (prior.some((r) => r.positive) || (condition === "diabetes" && assessment.knownDiabetes === true)) return none(STATUS.ALREADY_DIAGNOSED);
  if (later.length === 0) return none(STATUS.NO_FOLLOW_UP);
  const abnormal = later.filter((r) => r.positive);
  if (abnormal.length === 0) return { status: STATUS.NOT_CONFIRMED, observed: 0, repeatAbnormal: 0 };
  return { status: STATUS.CONFIRMED, observed: 1, repeatAbnormal: hasRepeatAbnormal(condition, abnormal) ? 1 : 0 };
}

const emptyCounts = () => Object.fromEntries(Object.values(STATUS).map((status) => [status, 0]));

/**
 * Outcome samples for one condition. Counts by status are per assessment. One usable assessment per patient is kept
 * (the earliest), so a patient assessed many times does not count many times.
 * @param {string} condition
 * @param {Array<{id: number, patientId: number, createdAt: Date, probability: number|null, rawProbability: number|null, knownDiabetes?: boolean|null}>} assessments
 * @param {{labsByPatient: Map<number, Array>, patients: Map<number, {dateOfBirth: Date, gender: string}>, now: Date, windowDays: number}} context
 * @returns {{supported: boolean, reason?: string, counts: object, samples: Array<{patientId: number, y: 0|1, repeat: 0|1, raw: number, shown: number}>}}
 */
function collectSamples(condition, assessments, { labsByPatient, patients, now, windowDays }) {
  if (UNSUPPORTED_REASON[condition]) return { supported: false, reason: UNSUPPORTED_REASON[condition], counts: emptyCounts(), samples: [] };

  const counts = { ...emptyCounts(), duplicate_of_patient: 0 };
  const taken = new Set();
  const samples = [];
  const ordered = [...assessments].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || a.id - b.id);
  for (const assessment of ordered) {
    const patient = patients.get(assessment.patientId);
    if (!patient) continue;
    const outcome = assignOutcome({ condition, assessment, labs: labsByPatient.get(assessment.patientId) ?? [], patient, now, windowDays });
    const usable = outcome.observed !== null;
    if (usable && taken.has(assessment.patientId)) {
      counts.duplicate_of_patient += 1;
      continue;
    }
    counts[outcome.status] += 1;
    if (usable) {
      taken.add(assessment.patientId);
      samples.push({ patientId: assessment.patientId, y: outcome.observed, repeat: outcome.repeatAbnormal ?? 0, raw: assessment.rawProbability ?? assessment.probability, shown: assessment.probability });
    }
  }
  return { supported: true, counts, samples };
}

module.exports = { STATUS, OUTCOME_CAVEAT, UNSUPPORTED_REASON, OUTCOME_TEST_CODES, assignOutcome, collectSamples };
