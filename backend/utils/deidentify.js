const crypto = require("crypto");
const { getKeyProvider } = require("./encryption/keyProvider");

// De-identification rules for the researcher export. The goal is a dataset that cannot name a person:
//   - no name, CNIC, phone, blood group, free text or any id that exists elsewhere in the system
//   - a stable pseudonym instead of the patient id (keyed, so it cannot be recomputed without the secret)
//   - age in 5-year bands (90+ pooled), dates reduced to year-month
// Numeric clinical values are kept because they are the point of the export. It is a best-effort
// reduction of re-identification risk, not a formal anonymisation guarantee: see the cohort-size floor
// in researchExportService.

const AGE_BAND_WIDTH = 5;
const TOP_AGE = 90;
const PSEUDONYM_LENGTH = 16;

const pseudonym = (patientId) =>
  crypto
    .createHmac("sha256", getKeyProvider().blindIndexKey())
    .update(`research:${patientId}`)
    .digest("hex")
    .slice(0, PSEUDONYM_LENGTH);

function ageBand(ageYears) {
  if (!Number.isFinite(ageYears) || ageYears < 0) return null;
  if (ageYears >= TOP_AGE) return `${TOP_AGE}+`;
  const low = Math.floor(ageYears / AGE_BAND_WIDTH) * AGE_BAND_WIDTH;
  return `${low}-${low + AGE_BAND_WIDTH - 1}`;
}

function yearMonth(date) {
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 7);
}

const VITAL_KEYS = ["systolicBp", "diastolicBp", "heartRate", "respiratoryRate", "temperatureC", "spo2", "glucoseMgDl", "weightKg"];

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function deidentifyPatient({ patient, ageYears, vitals = [], labReports = [], riskAssessments = [] }) {
  return {
    subjectId: pseudonym(patient.id),
    sex: patient.gender,
    ageBand: ageBand(ageYears),
    vitals: vitals.map((v) => ({
      month: yearMonth(v.recordedAt),
      ...Object.fromEntries(VITAL_KEYS.filter((k) => v[k] != null).map((k) => [k, v[k]])),
    })),
    labs: labReports.flatMap((report) =>
      report.results.map((r) => ({
        month: yearMonth(report.reportDate),
        testCode: r.testCode,
        value: r.value,
        unit: r.unit,
        flag: r.flag,
      })),
    ),
    riskAssessments: riskAssessments.map((a) => {
      const conditions = safeJson(a.results)?.conditions;
      return {
        month: yearMonth(a.createdAt),
        topCategory: a.topCategory,
        modelVersion: a.modelVersion ?? null,
        conditions: (Array.isArray(conditions) ? conditions : []).map(({ key, category, probability }) => ({ key, category, probability })),
      };
    }),
  };
}

module.exports = { deidentifyPatient, ageBand, yearMonth, pseudonym };
