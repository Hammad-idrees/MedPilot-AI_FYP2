const { egfrCkdEpi2009 } = require("./guidelines");
const { ASCVD_INPUTS, runCalculator } = require("./calculators");

// Published risk scores computed from recorded values. Pure functions, no I/O.
//
// Every score returns the same shape:
//   { id, name, status, value, unit, category, level, inputsUsed, missingInputs, source, limits, notes, details }
// status is "ok", "insufficient_data" (named inputs are missing, nothing is guessed) or "not_applicable" (the
// score was not designed for this patient, `reason` says why). `level` is low | medium | high for the score's own
// banding, or null when there is no value. A missing input is never replaced by a healthy default.

// Confirmed against the paper: the original 2005 IDRS (Mohan et al., JAPI 2005;53:759-763, Table 1) has a THREE-step activity item
// (regular exercise plus strenuous work 0, exercise or strenuous work 20, no exercise and sedentary 30), family history none 0 / one parent 10 /
// both parents 20, and the same age and waist tables as here. It gives only a score of 60 or more as its optimal cut-off (sensitivity 72.5%,
// specificity 60.1%, AUC 0.698). The four-step activity item (0/10/20/30) and the under 30 / 30 to 50 / 60 or more bands are the later
// MDRF-IDRS as used by ICMR-INDIAB (PMC10438401 Table I), which is what this code implements.
const IDRS_SOURCE =
  "Indian Diabetes Risk Score, in the later Madras Diabetes Research Foundation form (MDRF-IDRS, as used by ICMR-INDIAB: four-step activity item, " +
  "bands under 30, 30 to 50 and 60 or more). The original score is Mohan et al., J Assoc Physicians India 2005;53:759-763 (Chennai Urban Rural " +
  "Epidemiology Study), which used a three-step activity item and gave only a score of 60 or more as its optimal cut-off.";

const KFRE_SOURCE =
  "Kidney Failure Risk Equation, 4-variable: Tangri et al., JAMA 2011;305:1553-1559; multinational recalibration in " +
  "Tangri et al., JAMA 2016;315:164-174.";

const PCE_SOURCE = "ACC/AHA 2013 Pooled Cohort Equations (Goff et al.), as implemented in MedPilot's ASCVD calculator.";

// ---- missing-input descriptions ---------------------------------------------------------------------------

const PROFILE = "Add it in the risk profile";
const NEEDS = {
  age: { label: "Age", where: "Patient date of birth" },
  sex: { label: "Sex (male or female)", where: "Patient record" },
  waistCm: { label: "Waist circumference", where: PROFILE },
  physicalActivity: { label: "Physical activity", where: PROFILE },
  familyHistoryDiabetes: { label: "Parental history of diabetes", where: PROFILE },
  smokingStatus: { label: "Smoking status", where: PROFILE },
  onBpTreatment: { label: "Treated for blood pressure", where: PROFILE },
  hasDiabetes: { label: "Known diabetes (yes or no)", where: PROFILE },
  creatinine: { label: "Serum creatinine", where: "Add a CREAT lab result" },
  uacr: { label: "Urine albumin-to-creatinine ratio", where: "Add a UACR lab result (mg/g)" },
  totalCholesterol: { label: "Total cholesterol", where: "Add a CHOL lab result" },
  hdl: { label: "HDL cholesterol", where: "Add an HDL lab result" },
  systolicBp: { label: "Systolic blood pressure", where: "Record vitals" },
  bmi: { label: "Body mass index", where: "Record weight in vitals and height on the patient record" },
  activeThirtyMinDaily: { label: "At least 30 minutes of physical activity every day", where: PROFILE },
  fruitVegDaily: { label: "Vegetables, fruit or berries every day", where: PROFILE },
  everOnBpMedication: { label: "Ever taken regular blood pressure medicine", where: PROFILE },
  everHighGlucose: { label: "Ever found to have high blood glucose", where: PROFILE },
  familyHistoryDiabetesDegree: { label: "Relatives with diabetes (parent, sibling, child, grandparent, aunt, uncle or cousin)", where: PROFILE },
};

const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
const present = (v) => v !== undefined && v !== null;
const round = (value, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

const validSex = (sex) => sex === "MALE" || sex === "FEMALE";
// An unrecorded value is missing, and so is a sex other than male or female: the equations only define those two.
const isMissing = (values, name) => !present(values[name]) || (name === "sex" && !validSex(values.sex));
const missingList = (values, names) => names.filter((n) => isMissing(values, n)).map((name) => ({ name, ...NEEDS[name] }));
const used = (values, names) => names.filter((n) => !isMissing(values, n)).map((name) => ({ name, value: values[name] }));

function result(meta, status, fields) {
  return {
    id: meta.id,
    name: meta.name,
    status,
    value: null,
    unit: meta.unit,
    category: null,
    level: null,
    inputsUsed: [],
    missingInputs: [],
    source: meta.source,
    limits: meta.limits,
    notes: [],
    details: null,
    ...fields,
  };
}

const insufficient = (meta, values, names, missing) =>
  result(meta, "insufficient_data", { inputsUsed: used(values, names), missingInputs: missing });

const notApplicable = (meta, values, names, reason) =>
  result(meta, "not_applicable", { inputsUsed: used(values, names), reason });

// ---- IDRS ---------------------------------------------------------------------------------------------

const IDRS_META = {
  id: "idrs",
  name: "Indian Diabetes Risk Score (IDRS)",
  unit: "points of 100",
  source: IDRS_SOURCE,
  limits:
    "A screening score for undiagnosed type 2 diabetes in adults, derived in southern India (Chennai). It does not diagnose diabetes: a " +
    "moderate or high score means a blood glucose or HbA1c test is worth doing. The 2005 paper reported only a score of 60 or more as its optimal " +
    "cut-off (sensitivity 72.5%, specificity 60.1%); the 30 to 50 moderate band and the four-step activity item are from the later MDRF-IDRS, which is " +
    "what MedPilot uses. It was not derived or validated in Pakistani patients by this project. It is not used for patients with known diabetes.",
};
const IDRS_INPUTS = ["age", "sex", "waistCm", "physicalActivity", "familyHistoryDiabetes"];

const ageIdrsPoints = (age) => (age < 35 ? 0 : age < 50 ? 20 : 30);

// MDRF-IDRS waist bands: female <80 / 80-89 / >=90 cm, male <90 / 90-99 / >=100 cm.
const waistIdrsPoints = (waistCm, sex) => {
  const firstCut = sex === "FEMALE" ? 80 : 90;
  const secondCut = firstCut + 10;
  return waistCm < firstCut ? 0 : waistCm < secondCut ? 10 : 20;
};

// MDRF-IDRS activity wording: vigorous exercise or strenuous work 0, moderate 10, mild 20, no exercise and sedentary work 30.
const ACTIVITY_IDRS_POINTS = { VIGOROUS: 0, MODERATE: 10, MILD: 20, SEDENTARY: 30 };
const FAMILY_IDRS_POINTS = { NONE: 0, ONE_PARENT: 10, BOTH_PARENTS: 20 };

// <30 low, 30-50 moderate, >=60 high. Scores are multiples of 10, so no value falls between 50 and 60.
const idrsBand = (score) =>
  score >= 60
    ? { category: "High risk (60 or more)", level: "high" }
    : score >= 30
      ? { category: "Moderate risk (30 to 50)", level: "medium" }
      : { category: "Low risk (under 30)", level: "low" };

function computeIdrs(values) {
  if (values.hasDiabetes === true) {
    return notApplicable(IDRS_META, values, IDRS_INPUTS, "The patient has known diabetes. IDRS screens for undiagnosed diabetes.");
  }
  const missing = missingList(values, IDRS_INPUTS);
  if (missing.length > 0) return insufficient(IDRS_META, values, IDRS_INPUTS, missing);

  const points = {
    age: ageIdrsPoints(values.age),
    waist: waistIdrsPoints(values.waistCm, values.sex),
    physicalActivity: ACTIVITY_IDRS_POINTS[values.physicalActivity],
    familyHistory: FAMILY_IDRS_POINTS[values.familyHistoryDiabetes],
  };
  if (Object.values(points).some((p) => p === undefined)) {
    return insufficient(IDRS_META, values, IDRS_INPUTS, [{ name: "physicalActivity", ...NEEDS.physicalActivity }]);
  }
  const score = Object.values(points).reduce((a, b) => a + b, 0);
  const notes = present(values.hasDiabetes) ? [] : ["Known diabetes is not recorded. If the patient already has diabetes, this score does not apply."];
  return result(IDRS_META, "ok", { value: score, ...idrsBand(score), inputsUsed: used(values, IDRS_INPUTS), details: { points }, notes });
}

// ---- KFRE ---------------------------------------------------------------------------------------------

const KFRE_META = {
  id: "kfre",
  name: "Kidney Failure Risk Equation (4-variable)",
  unit: "% 5-year kidney failure risk",
  source: KFRE_SOURCE,
  limits:
    "Only for people with chronic kidney disease stage G3 to G5 (eGFR under 60). It predicts kidney failure needing dialysis or transplant, " +
    "not CKD progression in general. It was derived in Canadian nephrology referral cohorts; the original equations over-estimated risk in " +
    "cohorts outside North America, so MedPilot uses the baseline calibrated for non-North American populations. It has not been validated " +
    "on Pakistani patients by this project. The eGFR that goes into this score, and that decides whether it applies, is calculated with the CKD-EPI 2009 creatinine equation, " +
    "which is the one the multinational 2016 equations were derived with. The eGFR shown elsewhere in MedPilot uses CKD-EPI 2021, which gives somewhat higher values, so the two can differ. The 5% and 15% " +
    "5-year bands used to raise the kidney category are referral-oriented cut-offs chosen by MedPilot, not part of the equation.",
};
const KFRE_INPUTS = ["age", "sex", "creatinine", "uacr"];

// Linear predictor L = -0.2201(age/10 - 7.036) + 0.2467(male - 0.5642) - 0.5567(eGFR/5 - 7.222) + 0.4510(ln uACR - 5.137);
// risk = 1 - S0^exp(L). Baseline survival S0 per calibration (2-year, 5-year). The North American baselines (0.9750 and 0.9240) are verified against the
// official kidneyfailurerisk.com source code and by back-calculation from Tangri 2016, where the non-North American baselines (0.9832 and 0.9365) are
// 32.9% and 16.5% lower baseline risk. Only the non-North American pair is used.
const KFRE_COEFFICIENTS = { age: -0.2201, male: 0.2467, egfr: -0.5567, lnUacr: 0.451 };
const KFRE_CENTRES = { age: 7.036, male: 0.5642, egfr: 7.222, lnUacr: 5.137 };
const KFRE_BASELINES = {
  nonNorthAmerica: { twoYear: 0.9832, fiveYear: 0.9365 },
  northAmerica: { twoYear: 0.975, fiveYear: 0.924 },
};
const KFRE_EGFR_CEILING = 60;
const KFRE_MEDIUM_FROM = 0.05;
const KFRE_HIGH_FROM = 0.15;

/** Two- and five-year kidney failure risk as fractions. `calibration` is a key of KFRE_BASELINES. */
function kfreRisk({ age, sex, egfr, uacr }, calibration = "nonNorthAmerica") {
  const base = KFRE_BASELINES[calibration];
  const linear =
    KFRE_COEFFICIENTS.age * (age / 10 - KFRE_CENTRES.age) +
    KFRE_COEFFICIENTS.male * ((sex === "MALE" ? 1 : 0) - KFRE_CENTRES.male) +
    KFRE_COEFFICIENTS.egfr * (egfr / 5 - KFRE_CENTRES.egfr) +
    KFRE_COEFFICIENTS.lnUacr * (Math.log(uacr) - KFRE_CENTRES.lnUacr);
  const risk = (survival) => 1 - survival ** Math.exp(linear);
  return { twoYear: risk(base.twoYear), fiveYear: risk(base.fiveYear) };
}

const kfreBand = (fiveYear) =>
  fiveYear >= KFRE_HIGH_FROM
    ? { category: "High 5-year risk (15% or more)", level: "high" }
    : fiveYear >= KFRE_MEDIUM_FROM
      ? { category: "Raised 5-year risk (5% to under 15%)", level: "medium" }
      : { category: "Lower 5-year risk (under 5%)", level: "low" };

function computeKfre(values) {
  const missing = missingList(values, KFRE_INPUTS);
  if (missing.length > 0) return insufficient(KFRE_META, values, KFRE_INPUTS, missing);
  if (!isNumber(values.uacr) || values.uacr <= 0) {
    return notApplicable(KFRE_META, values, KFRE_INPUTS, "The urine albumin-to-creatinine ratio must be a positive number in mg/g.");
  }

  // CKD-EPI 2009, the equation the KFRE was derived with (not the 2021 equation used elsewhere in MedPilot)
  const egfr = egfrCkdEpi2009({ creatinine: values.creatinine, age: values.age, gender: values.sex });
  if (egfr == null) return insufficient(KFRE_META, values, KFRE_INPUTS, [{ name: "creatinine", ...NEEDS.creatinine }]);
  if (egfr >= KFRE_EGFR_CEILING) {
    return notApplicable(KFRE_META, values, KFRE_INPUTS, `eGFR is ${egfr} mL/min/1.73 m2. The equation applies to CKD stages G3 to G5 (eGFR under ${KFRE_EGFR_CEILING}). eGFR here is CKD-EPI 2009, the equation the score was derived with.`);
  }

  const { twoYear, fiveYear } = kfreRisk({ age: values.age, sex: values.sex, egfr, uacr: values.uacr });
  return result(KFRE_META, "ok", {
    value: round(fiveYear * 100),
    ...kfreBand(fiveYear),
    inputsUsed: used(values, KFRE_INPUTS),
    details: { egfr, egfrEquation: "CKD-EPI 2009", twoYearPercent: round(twoYear * 100), fiveYearPercent: round(fiveYear * 100), fiveYearFraction: fiveYear, calibration: "non-North American" },
  });
}

// ---- Pooled Cohort Equations --------------------------------------------------------------------------

const PCE_META = {
  id: "pce",
  name: "10-year cardiovascular risk (Pooled Cohort Equations)",
  unit: "% over 10 years",
  source: PCE_SOURCE,
  limits:
    "Derived in US cohorts for adults aged 40 to 79 without cardiovascular disease. Studies in South Asian populations, including a " +
    "Pakistani comparison study, found it tends to under-estimate their risk. MedPilot applies the equations for white or other adults, as " +
    "the guideline directs for groups without their own equation. South Asian ancestry is a risk-enhancing factor in the 2018 guideline, so a " +
    "borderline or intermediate result deserves a lower threshold to treat. Not validated on Pakistani patients by this project.",
};
const PCE_INPUTS = ["age", "sex", "totalCholesterol", "hdl", "systolicBp", "onBpTreatment", "smokingStatus", "hasDiabetes"];
const PCE_RANGES = Object.fromEntries(ASCVD_INPUTS.filter((f) => f.type === "number").map((f) => [f.name, [f.min, f.max, f.label]]));

// Display banding only (5% and 20% are the guideline's own risk-group boundaries). PCE does not feed the condition cards.
const pceLevel = (risk) => (risk < 0.05 ? "low" : risk < 0.2 ? "medium" : "high");

function pceOutOfRange(values) {
  const bad = Object.entries(PCE_RANGES).find(([name, [min, max]]) => values[name] < min || values[name] > max);
  if (!bad) return null;
  const [, [min, max, label]] = bad;
  return `${label} is outside ${min} to ${max}, the range the equations cover.`;
}

function computePce(values) {
  const missing = missingList(values, PCE_INPUTS);
  if (missing.length > 0) return insufficient(PCE_META, values, PCE_INPUTS, missing);

  const reason = pceOutOfRange(values);
  if (reason) return notApplicable(PCE_META, values, PCE_INPUTS, reason);

  const calc = runCalculator("ascvd-10yr", {
    age: values.age,
    sex: values.sex,
    race: "other",
    totalCholesterol: values.totalCholesterol,
    hdl: values.hdl,
    systolicBp: values.systolicBp,
    treatedBp: values.onBpTreatment,
    smoker: values.smokingStatus === "CURRENT",
    diabetes: values.hasDiabetes,
  });
  return result(PCE_META, "ok", {
    value: calc.value,
    category: calc.category,
    level: pceLevel(calc.details.riskFraction),
    inputsUsed: used(values, PCE_INPUTS),
    details: { riskFraction: calc.details.riskFraction, equationGroup: calc.details.equationGroup },
    notes: ["A former smoker is entered as a non-smoker, as the equations only distinguish current smokers."],
  });
}

// ---- FINDRISC (10-year type 2 diabetes forecast) ------------------------------------------------------------

// Points were read from three independent copies that agree (the Finnish Association form as hosted by the IDF, the Canadian Task Force on Preventive
// Health Care page, and Jolle et al. 2019). The 2003 paper itself could not be opened, so the 0 to 26 revised form is cited through those copies.
const FINDRISC_SOURCE =
  "FINDRISC (Finnish Diabetes Risk Score), revised 0 to 26 form of Lindström and Tuomilehto, Diabetes Care 2003;26:725-731. The points and the " +
  "10-year percentages are those printed on the Finnish Diabetes Association form and reproduced by the Canadian Task Force on Preventive Health Care.";

const FINDRISC_META = {
  id: "findrisc",
  name: "10-year type 2 diabetes risk (FINDRISC)",
  unit: "points of 26",
  source: FINDRISC_SOURCE,
  limits:
    "A forecast of who will develop type 2 diabetes over 10 years, not a diagnosis; it is not used for patients who already have diabetes. It was built on " +
    "Finnish adults aged 35 to 64 and the percentages are the Finnish published estimates. In a Norwegian population study (HUNT, Jølle 2019) the observed " +
    "10-year rates at the same scores were much lower, so the percentages may over-state risk outside Finland. South Asian studies were small and " +
    "cross-sectional (India, Pakistan) and gave mixed results; no prospective check of the 10-year figures in South Asian people was found. Not validated on " +
    "Pakistani patients by this project. It is shown for information and does not change the diabetes risk category above.",
};

const FINDRISC_INPUTS = [
  "age",
  "sex",
  "bmi",
  "waistCm",
  "activeThirtyMinDaily",
  "fruitVegDaily",
  "everOnBpMedication",
  "everHighGlucose",
  "familyHistoryDiabetesDegree",
];

const FINDRISC_AGE_FROM = 35;
const FINDRISC_AGE_TO = 64;
const DEGREE_RANK = { NONE: 0, SECOND_DEGREE: 1, FIRST_DEGREE: 2 };
const FAMILY_DEGREE_POINTS = { NONE: 0, SECOND_DEGREE: 3, FIRST_DEGREE: 5 };

// Totals 0..6, 7..11, 12..14, 15..20, 21..26 and the published 10-year risk of drug-treated type 2 diabetes for each.
const FINDRISC_BANDS = [
  { from: 21, category: "Very high (21 or more)", level: "high", tenYearRiskPercent: 50 },
  { from: 15, category: "High (15 to 20)", level: "high", tenYearRiskPercent: 33 },
  { from: 12, category: "Moderate (12 to 14)", level: "medium", tenYearRiskPercent: 17 },
  { from: 7, category: "Slightly raised (7 to 11)", level: "medium", tenYearRiskPercent: 4 },
  { from: 0, category: "Low (under 7)", level: "low", tenYearRiskPercent: 1 },
];

const findriscBand = (score) => FINDRISC_BANDS.find((b) => score >= b.from);

const findriscAgePoints = (age) => (age < 45 ? 0 : age < 55 ? 2 : age < 65 ? 3 : 4);
// The Finnish form prints "25 to 30" and "over 30", so exactly 30 is in the middle band.
const findriscBmiPoints = (bmi) => (bmi < 25 ? 0 : bmi <= 30 ? 1 : 3);
// Men: under 94 / 94 to 102 / over 102 cm. Women: under 80 / 80 to 88 / over 88 cm.
const findriscWaistPoints = (waistCm, sex) => {
  const [low, high] = sex === "MALE" ? [94, 102] : [80, 88];
  return waistCm < low ? 0 : waistCm <= high ? 3 : 4;
};

// Answers the profile already holds in a different wording are reused only where they settle the FINDRISC question:
// a parent with diabetes is a first-degree relative, and current blood pressure treatment means treatment at some time (even if "ever" was saved as No).
// "Neither parent" and "not treated now" settle nothing (a sibling, a past treatment), so they stay missing.
// Anything that is not the right kind of value (a stored choice outside the known set, a non-number, a non-boolean) is treated as not recorded,
// so a bad stored value can never become a score or crash the other scores.
const positiveNumber = (v) => (isNumber(v) && v > 0 ? v : null);
const booleanOrNull = (v) => (typeof v === "boolean" ? v : null);

function findriscAnswers(values) {
  const parentDegree = values.familyHistoryDiabetes === "ONE_PARENT" || values.familyHistoryDiabetes === "BOTH_PARENTS" ? "FIRST_DEGREE" : null;
  const stated = values.familyHistoryDiabetesDegree in DEGREE_RANK ? values.familyHistoryDiabetesDegree : null;
  const degree = [stated, parentDegree].filter((d) => d !== null).sort((a, b) => DEGREE_RANK[b] - DEGREE_RANK[a])[0] ?? null;
  const bpEver = values.onBpTreatment === true || values.everOnBpMedication === true ? true : booleanOrNull(values.everOnBpMedication);
  return {
    ...values,
    age: isNumber(values.age) ? values.age : null,
    bmi: positiveNumber(values.bmi),
    waistCm: positiveNumber(values.waistCm),
    activeThirtyMinDaily: booleanOrNull(values.activeThirtyMinDaily),
    fruitVegDaily: booleanOrNull(values.fruitVegDaily),
    everHighGlucose: booleanOrNull(values.everHighGlucose),
    familyHistoryDiabetesDegree: degree,
    everOnBpMedication: bpEver,
  };
}

function computeFindrisc(rawValues) {
  const values = findriscAnswers(rawValues);
  if (values.hasDiabetes === true) {
    return notApplicable(FINDRISC_META, values, FINDRISC_INPUTS, "The patient has known diabetes. FINDRISC forecasts who will develop it.");
  }
  if (isNumber(values.age) && values.age < 18) {
    return notApplicable(FINDRISC_META, values, FINDRISC_INPUTS, "FINDRISC is for adults (18 or older).");
  }
  const missing = missingList(values, FINDRISC_INPUTS);
  if (missing.length > 0) return insufficient(FINDRISC_META, values, FINDRISC_INPUTS, missing);

  const points = {
    age: findriscAgePoints(values.age),
    bmi: findriscBmiPoints(values.bmi),
    waist: findriscWaistPoints(values.waistCm, values.sex),
    activity: values.activeThirtyMinDaily ? 0 : 2,
    vegetables: values.fruitVegDaily ? 0 : 1,
    bpMedicine: values.everOnBpMedication ? 2 : 0,
    highGlucose: values.everHighGlucose ? 5 : 0,
    familyHistory: FAMILY_DEGREE_POINTS[values.familyHistoryDiabetesDegree],
  };
  const score = Object.values(points).reduce((a, b) => a + b, 0);
  const { category, level, tenYearRiskPercent } = findriscBand(score);

  const notes = [];
  if (values.age < FINDRISC_AGE_FROM || values.age > FINDRISC_AGE_TO) {
    notes.push(`The score was built for ages ${FINDRISC_AGE_FROM} to ${FINDRISC_AGE_TO}; this patient is outside that range, so read the percentage with extra caution.`);
  }
  if (!present(values.hasDiabetes)) {
    notes.push("Known diabetes is not recorded. If the patient already has diabetes, this score does not apply.");
  }
  return result(FINDRISC_META, "ok", {
    value: score,
    category,
    level,
    inputsUsed: used(values, FINDRISC_INPUTS),
    details: { points, tenYearRiskPercent, riskBasis: "Finnish published estimate" },
    notes,
  });
}

// ---- age of the inputs -----------------------------------------------------------------------------------

// Same threshold as the guideline cards (a lab or vital older than a year is flagged stale).
const STALE_AFTER_DAYS = 365;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Where each dated input comes from. Everything else (age, sex, typed values) has no date: a value the clinician typed for this
// assessment is current by definition. The risk profile is a clinician's statement, so it is shown with its save date but never makes a score stale.
const INPUT_SOURCES = { creatinine: "lab", uacr: "lab", totalCholesterol: "lab", hdl: "lab", systolicBp: "vitals", bmi: "vitals" };
const PROFILE_INPUTS = [
  "waistCm",
  "physicalActivity",
  "familyHistoryDiabetes",
  "smokingStatus",
  "onBpTreatment",
  "hasDiabetes",
  "activeThirtyMinDaily",
  "fruitVegDaily",
  "everOnBpMedication",
  "everHighGlucose",
  "familyHistoryDiabetesDegree",
];

const day = (date) => new Date(date).toISOString().slice(0, 10);
const ageInDays = (date, now) => Math.floor((now - new Date(date)) / MS_PER_DAY);

/**
 * Adds `inputDates`, `oldestInputDate`, `stale`, `staleInputs` and `staleNote` to each score. A score is stale when any lab or vital input it
 * used is more than STALE_AFTER_DAYS old. The value and the score's role in the more-severe-wins merge are untouched.
 * @param {object[]} scores from computePublishedScores
 * @param {{dates?: object, profileDate?: Date|string|null}} sources `dates` maps a lab or vital input name to its date, or null when it was typed.
 * @param {Date} now
 */
function withInputAges(scores, { dates = {}, profileDate = null } = {}, now = new Date()) {
  return scores.map((score) => {
    const inputDates = {};
    const dated = [];
    for (const { name } of score.inputsUsed) {
      if (INPUT_SOURCES[name] && dates[name]) {
        const ageDays = ageInDays(dates[name], now);
        const entry = { date: new Date(dates[name]).toISOString(), ageDays, source: INPUT_SOURCES[name], stale: ageDays > STALE_AFTER_DAYS };
        inputDates[name] = entry;
        dated.push({ name, ...entry });
      } else if (PROFILE_INPUTS.includes(name) && profileDate) {
        inputDates[name] = { date: new Date(profileDate).toISOString(), ageDays: ageInDays(profileDate, now), source: "profile", stale: false };
      }
    }
    const staleInputs = dated.filter((d) => d.stale).map(({ name, date, ageDays }) => ({ name, label: NEEDS[name].label, date, ageDays }));
    const oldestInputDate = dated.reduce((best, d) => (!best || new Date(d.date) < new Date(best) ? d.date : best), null);
    const staleNote =
      staleInputs.length > 0
        ? `Based on an old result: ${staleInputs.map((i) => `${i.label.toLowerCase()} from ${day(i.date)} (${i.ageDays} days old)`).join(", ")}. ` +
          "The value is kept, but recompute this score with a fresh result."
        : null;
    return { ...score, inputDates, oldestInputDate, stale: staleInputs.length > 0, staleInputs, staleNote };
  });
}

// ---- all scores ----------------------------------------------------------------------------------------

/**
 * @param {object} values age, sex, waistCm, physicalActivity, familyHistoryDiabetes, smokingStatus, onBpTreatment,
 *   hasDiabetes, creatinine, uacr, totalCholesterol, hdl, systolicBp, bmi and the FINDRISC answers (familyHistoryDiabetesDegree,
 *   everOnBpMedication, everHighGlucose, activeThirtyMinDaily, fruitVegDaily). Unrecorded values are null or undefined.
 */
function computePublishedScores(values) {
  return [computeIdrs(values), computeKfre(values), computePce(values), computeFindrisc(values)];
}

module.exports = {
  computePublishedScores,
  withInputAges,
  STALE_AFTER_DAYS,
  computeIdrs,
  computeKfre,
  computePce,
  computeFindrisc,
  findriscBand,
  kfreRisk,
  KFRE_MEDIUM_FROM,
  KFRE_HIGH_FROM,
  KFRE_BASELINES,
};
