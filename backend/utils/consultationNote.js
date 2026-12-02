// Turns the stored records for one consultation into a plain structure the PDF renderer prints. All trust
// decisions happen here: stored JSON is shape-checked, lists are capped, and sections with no data are dropped.
const { ageInYears } = require("./labFlagging");
const { parseJson, isPlainObject, asDrugList, asReview, truncate } = require("./pdfLayout");

const MAX_DIFFERENTIALS = 5;
const MAX_ABNORMAL_RESULTS = 10;
const MAX_URGENT_FLAGS = 8;
const LIKELIHOOD_BANDS = ["high", "moderate", "low"];
const LIMITS = { complaint: 500, symptoms: 2000, notes: 1000, visitText: 3000 };

const DIFFERENTIALS_NOTE =
  "AI-generated suggestions for the clinician to consider. They are not a confirmed diagnosis.";
const MODEL_DIFFERENTIALS_NOTE =
  "Probabilities from MedPilot's statistical diagnosis model (a fixed set of common illnesses), for the clinician to consider. " +
  "They are not a confirmed diagnosis.";

const FLAG_TEXT = {
  CRITICAL_LOW: "critically low",
  CRITICAL_HIGH: "critically high",
  LOW: "low",
  HIGH: "high",
};

const finite = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

const VITAL_ROWS = [
  ["Respiratory rate", (v) => finite(v.respiratoryRate) !== null && `${v.respiratoryRate} /min`],
  ["Temperature", (v) => finite(v.temperatureC) !== null && `${v.temperatureC} C`],
  ["SpO2", (v) => finite(v.spo2) !== null && `${v.spo2} %`],
  ["Glucose", (v) => finite(v.glucoseMgDl) !== null && `${v.glucoseMgDl} mg/dL`],
  ["Weight", (v) => finite(v.weightKg) !== null && `${v.weightKg} kg`],
];

function vitalRows(vitals) {
  if (!vitals) return [];
  const rows = [];
  if (finite(vitals.systolicBp) !== null && finite(vitals.diastolicBp) !== null) {
    rows.push(["Blood pressure", `${vitals.systolicBp}/${vitals.diastolicBp} mmHg`]);
  }
  if (finite(vitals.heartRate) !== null) rows.push(["Heart rate", `${vitals.heartRate} /min`]);
  for (const [label, format] of VITAL_ROWS) {
    const text = format(vitals);
    if (text) rows.push([label, text]);
  }
  return rows;
}

function differentialRows(stored) {
  const parsed = parseJson(stored, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((d) => isPlainObject(d) && typeof d.diagnosis === "string" && d.diagnosis.trim())
    .map((d, index) => ({
      rank: finite(d.rank) ?? index + 1,
      diagnosis: truncate(d.diagnosis.trim(), 120),
      confidence: finite(d.confidence) === null ? null : Math.min(100, Math.max(0, Math.round(d.confidence))),
      // Claude diagnoses carry a likelihood band instead of a percentage; older records carry only the percentage.
      likelihood: LIKELIHOOD_BANDS.includes(d.likelihood) ? d.likelihood : null,
      // saved from the local statistical model: the percentage is a calibrated model probability
      fromModel: d.source === "statistical-model",
      urgency: typeof d.urgency === "string" ? truncate(d.urgency, 20) : "",
    }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX_DIFFERENTIALS);
}

function urgentFlagList(stored) {
  const parsed = parseJson(stored, []);
  return Array.isArray(parsed)
    ? parsed.filter((f) => typeof f === "string" && f.trim()).map((f) => truncate(f.trim(), 200)).slice(0, MAX_URGENT_FLAGS)
    : [];
}

function abnormalRows(labs) {
  return (labs || [])
    .filter((lab) => FLAG_TEXT[lab.flag])
    .map((lab) => ({
      testName: truncate(lab.testName, 80),
      value: lab.value,
      unit: truncate(lab.unit, 20),
      flag: FLAG_TEXT[lab.flag],
      critical: lab.flag.startsWith("CRITICAL"),
      date: lab.reportDate,
    }))
    .sort((a, b) => Number(b.critical) - Number(a.critical) || new Date(b.date) - new Date(a.date))
    .slice(0, MAX_ABNORMAL_RESULTS);
}

function buildConsultationNote({ patient, doctor, vitals, diagnosis, visit, prescription, abnormalLabs, generatedAt }) {
  return {
    generatedAt,
    doctor: { fullName: doctor.fullName, hospital: doctor.hospital },
    patient: {
      fullName: patient.fullName,
      age: ageInYears(patient.dateOfBirth, generatedAt),
      sex: String(patient.gender || "").toLowerCase(),
      weight: patient.weight ?? null,
      allergies: patient.allergies || "none recorded",
      chronicDiseases: patient.chronicDiseases || "none recorded",
      currentMedications: patient.currentMedications || "none recorded",
    },
    vitals: vitalRows(vitals),
    vitalsRecordedAt: vitals?.recordedAt ?? null,
    presenting: diagnosis
      ? {
          date: diagnosis.createdAt,
          complaint: truncate(diagnosis.chiefComplaint, LIMITS.complaint),
          symptoms: truncate(diagnosis.symptomsText, LIMITS.symptoms),
          notes: diagnosis.notes ? truncate(diagnosis.notes, LIMITS.notes) : "",
        }
      : null,
    differentials: diagnosis ? differentialRows(diagnosis.differentials) : [],
    differentialsNote: diagnosis && differentialRows(diagnosis.differentials).some((d) => d.fromModel) ? MODEL_DIFFERENTIALS_NOTE : DIFFERENTIALS_NOTE,
    urgentFlags: diagnosis ? urgentFlagList(diagnosis.urgentFlags) : [],
    abnormalResults: abnormalRows(abnormalLabs),
    visit: visit
      ? {
          date: visit.visitDate,
          summary: truncate(visit.summary, LIMITS.visitText),
          plan: visit.plan ? truncate(visit.plan, LIMITS.visitText) : "",
        }
      : null,
    prescription: prescription
      ? {
          id: prescription.id,
          date: prescription.createdAt,
          drugs: asDrugList(parseJson(prescription.drugs, [])),
          notes: prescription.notes ? truncate(prescription.notes, LIMITS.notes) : "",
          review: asReview(parseJson(prescription.safetyReview, null)),
        }
      : null,
  };
}

module.exports = { buildConsultationNote, DIFFERENTIALS_NOTE };
