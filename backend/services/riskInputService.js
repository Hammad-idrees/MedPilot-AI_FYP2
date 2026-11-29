const prisma = require("../utils/prisma");
const { ageInYears } = require("../utils/labFlagging");
const { PROFILE_FIELDS } = require("../utils/riskProfile");
const { findProfile } = require("./riskProfileService");

const LAB_CODES = {
  glucoseFasting: "GLU_F",
  glucoseRandom: "GLU_R",
  hba1c: "HBA1C",
  totalCholesterol: "CHOL",
  ldl: "LDL",
  hdl: "HDL",
  triglycerides: "TG",
  creatinine: "CREAT",
  urea: "BUN",
  sodium: "NA",
  potassium: "K",
  hemoglobin: "HB",
  // urine albumin-to-creatinine ratio in mg/g; read for the published kidney score only, never sent to the model
  uacr: "UACR",
};

const RECENT_HEIGHT_LOOKBACK = 10;

const newer = (a, b) => (!b || new Date(a.date) > new Date(b.date) ? a : b);
const newestDate = (...entries) => entries.filter(Boolean).reduce((best, e) => (!best || new Date(e.date) > new Date(best) ? e.date : best), null);

// The newest result for one test. The exact newest row is fetched, so an old value can never be
// reported as "not recorded" because newer rows pushed it out of a fixed-size window.
async function latestLab(patientId, testCode) {
  const row = await prisma.labResult.findFirst({
    where: { testCode, labReport: { patientId } },
    orderBy: [{ labReport: { reportDate: "desc" } }, { id: "desc" }],
    select: { value: true, labReport: { select: { reportDate: true } } },
  });
  return row ? { value: row.value, date: row.labReport.reportDate } : null;
}

// `published: false` leaves out the UACR, which only the published scores read.
async function latestLabs(patientId, { published = true } = {}) {
  const wanted = Object.entries(LAB_CODES).filter(([name]) => published || name !== "uacr");
  const entries = await Promise.all(wanted.map(async ([name, code]) => [name, await latestLab(patientId, code)]));
  return Object.fromEntries(entries);
}

// Newest vital sign of each kind. Blood pressure pairs come from one reading.
async function latestVitals(patientId) {
  const newestWith = (field) =>
    prisma.vitals.findFirst({ where: { patientId, [field]: { not: null } }, orderBy: [{ recordedAt: "desc" }, { id: "desc" }] });
  const [bp, weight, glucose] = await Promise.all([
    prisma.vitals.findFirst({ where: { patientId, systolicBp: { not: null }, diastolicBp: { not: null } }, orderBy: [{ recordedAt: "desc" }, { id: "desc" }] }),
    newestWith("weightKg"),
    newestWith("glucoseMgDl"),
  ]);

  return {
    bp: bp ? { systolic: bp.systolicBp, diastolic: bp.diastolicBp, date: bp.recordedAt } : null,
    weight: weight ? { value: weight.weightKg, date: weight.recordedAt } : null,
    glucose: glucose ? { value: glucose.glucoseMgDl, date: glucose.recordedAt } : null,
  };
}

// Older patients have no recorded height: the last height a doctor typed for an assessment is offered again.
async function lastEnteredHeight(patientId) {
  const recent = await prisma.riskAssessment.findMany({
    where: { patientId },
    orderBy: { createdAt: "desc" },
    take: RECENT_HEIGHT_LOOKBACK,
    select: { inputs: true },
  });
  for (const { inputs } of recent) {
    try {
      const height = JSON.parse(inputs || "{}").features?.heightCm;
      if (typeof height === "number") return height;
    } catch {
      // a damaged row is skipped
    }
  }
  return null;
}

/**
 * Reads what is recorded for a patient, once. `published: false` skips the risk profile and the UACR (only the published scores use them), for
 * callers such as what-if that never look at the published scores.
 */
async function loadRecord(patient, { published = true } = {}) {
  const [labs, vitals, savedHeight, profile] = await Promise.all([
    latestLabs(patient.id, { published }),
    latestVitals(patient.id),
    lastEnteredHeight(patient.id),
    published ? findProfile(patient.id) : Promise.resolve(null),
  ]);
  return { labs, vitals, savedHeight, profile, published };
}

// Gathers everything the models and the guidelines need, with where each value came from.
// `overrides` are values the doctor typed, which win over the record everywhere, guidelines included.
// `options.record` is a record from loadRecord, so a caller that builds several scenarios (what-if) reads the database once.
async function buildInputs(patient, overrides = {}, options = {}) {
  const record = options.record ?? (await loadRecord(patient));
  const { labs, vitals, savedHeight, profile } = record;

  const features = {};
  const provenance = {};
  const set = (name, value, source, date = null) => {
    if (value == null) return;
    features[name] = value;
    provenance[name] = { source, date };
  };

  set("age", ageInYears(patient.dateOfBirth), "patient");
  if (patient.gender === "MALE" || patient.gender === "FEMALE") set("sex", patient.gender, "patient");

  if (vitals.bp) {
    set("systolicBp", vitals.bp.systolic, "vitals", vitals.bp.date);
    set("diastolicBp", vitals.bp.diastolic, "vitals", vitals.bp.date);
  }

  // Fasting and random glucose are different tests. The model takes the newest of either; the
  // guideline rules keep them apart.
  const randomGlucose = [labs.glucoseRandom && { ...labs.glucoseRandom, source: "lab" }, vitals.glucose && { ...vitals.glucose, source: "vitals" }]
    .filter(Boolean)
    .reduce((best, c) => newer(c, best), null);
  const fastingGlucose = labs.glucoseFasting && { ...labs.glucoseFasting, source: "lab" };
  const glucose = [fastingGlucose, randomGlucose].filter(Boolean).reduce((best, c) => newer(c, best), null);
  if (glucose) set("glucose", glucose.value, glucose.source, glucose.date);

  ["totalCholesterol", "creatinine", "urea", "sodium", "potassium", "hemoglobin"].forEach((name) =>
    set(name, labs[name]?.value, "lab", labs[name]?.date),
  );

  const weight = vitals.weight?.value ?? patient.weight ?? null;
  // Typed for this assessment, else the patient's record, else the last height a doctor typed (older patients).
  const heightCm = overrides.heightCm ?? patient.heightCm ?? savedHeight;
  if (heightCm != null) {
    provenance.heightCm = { source: overrides.heightCm != null ? "clinician" : patient.heightCm != null ? "patient" : "clinician", date: null };
  }
  if (weight && heightCm) set("bmi", Math.round((weight / (heightCm / 100) ** 2) * 10) / 10, "derived");

  Object.entries(overrides).forEach(([name, value]) => {
    if (name !== "heightCm" && value != null) set(name, value, "clinician");
  });

  const typed = (name) => provenance[name]?.source === "clinician";

  // A typed glucose replaces every recorded glucose in the guideline rules too, so the guideline and the
  // model never judge different numbers. It is treated as a random glucose because its kind is unknown.
  const guidelineInputs = {
    bloodPressure: { systolic: features.systolicBp, diastolic: features.diastolicBp },
    glycaemia: {
      hba1c: labs.hba1c?.value,
      fastingGlucose: typed("glucose") ? undefined : fastingGlucose?.value,
      randomGlucose: typed("glucose") ? features.glucose : randomGlucose?.value,
    },
    lipids: {
      ldl: labs.ldl?.value,
      hdl: labs.hdl?.value,
      triglycerides: labs.triglycerides?.value,
      totalCholesterol: features.totalCholesterol,
      gender: patient.gender,
    },
    kidney: { creatinine: features.creatinine, age: features.age, gender: patient.gender },
  };

  // When each guideline's inputs were measured. A value the doctor typed is current by definition, so it has no date.
  const guidelineDates = {
    bloodPressure: typed("systolicBp") || typed("diastolicBp") ? null : vitals.bp?.date ?? null,
    glycaemia: typed("glucose") ? null : newestDate(labs.hba1c, fastingGlucose, randomGlucose),
    lipids: typed("totalCholesterol") ? null : newestDate(labs.ldl, labs.hdl, labs.triglycerides, labs.totalCholesterol),
    kidney: typed("creatinine") ? null : labs.creatinine?.date ?? null,
  };

  // Risk profile values and the UACR are for the published scores only. They are kept out of `features`, which is
  // exactly what the model service receives, and are never defaulted: an unrecorded value stays null.
  const profileValues = Object.fromEntries(PROFILE_FIELDS.map((field) => [field, profile?.[field] ?? null]));
  PROFILE_FIELDS.forEach((field) => {
    if (profileValues[field] != null) provenance[field] = { source: "profile", date: profile.updatedAt };
  });
  if (labs.uacr) provenance.uacr = { source: "lab", date: labs.uacr.date };

  const publishedInputs = !record.published ? null : {
    age: features.age ?? null,
    sex: features.sex ?? null,
    ...profileValues,
    creatinine: features.creatinine ?? null,
    uacr: labs.uacr?.value ?? null,
    totalCholesterol: features.totalCholesterol ?? null,
    hdl: labs.hdl?.value ?? null,
    systolicBp: features.systolicBp ?? null,
    // Derived from recorded weight and height, or typed for this assessment; null when either is missing (never estimated).
    bmi: features.bmi ?? null,
  };

  // When the dated published-score inputs were measured. A typed value is current, so it has no date; the profile is dated by its last save.
  const publishedInputDates = !record.published ? null : {
    creatinine: typed("creatinine") ? null : labs.creatinine?.date ?? null,
    uacr: labs.uacr?.date ?? null,
    totalCholesterol: typed("totalCholesterol") ? null : labs.totalCholesterol?.date ?? null,
    hdl: labs.hdl?.date ?? null,
    systolicBp: typed("systolicBp") ? null : vitals.bp?.date ?? null,
    // BMI is dated by the weight it came from; a typed BMI is current, and a weight kept on the patient record has no date.
    bmi: typed("bmi") || vitals.weight?.value == null ? null : vitals.weight.date,
  };

  return {
    features,
    provenance,
    publishedInputs,
    publishedInputDates,
    profileDate: profile?.updatedAt ?? null,
    guidelineInputs,
    guidelineDates,
    heightCm: heightCm ?? null,
    weightKg: weight,
    extraLabs: { hba1c: labs.hba1c, ldl: labs.ldl, hdl: labs.hdl, triglycerides: labs.triglycerides, uacr: labs.uacr },
  };
}

module.exports = { buildInputs, loadRecord, latestLabs, latestVitals };
