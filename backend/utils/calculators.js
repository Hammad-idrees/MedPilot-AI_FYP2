const { egfrCkdEpi2021, classifyKidney } = require("./guidelines");
const { cockcroftGault } = require("./renalFunction");
const { ValidationError } = require("./errors");

// Clinical calculators. Pure functions with named inputs, so each one can be tested against published
// examples and shown in the UI from the same description. They support a clinician's judgement and do not
// replace it. Each result names its source and lists the caveats that matter for the score.

// ---- input description and validation ------------------------------------------------------------------

const num = (name, label, unit, min, max, extra = {}) => ({ name, label, type: "number", unit, min, max, required: true, ...extra });
const flag = (name, label) => ({ name, label, type: "boolean", required: false });
const pick = (name, label, options) => ({ name, label, type: "choice", options, required: true });

function readInputs(spec, raw) {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const field of spec) {
    const value = input[field.name];
    const missing = value === undefined || value === null || value === "";
    if (missing) {
      if (field.required) throw new ValidationError(`${field.label} is required`);
      out[field.name] = field.type === "boolean" ? false : undefined;
      continue;
    }
    if (field.type === "number") {
      const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
      if (!Number.isFinite(n)) throw new ValidationError(`${field.label} must be a number`);
      if (n < field.min || n > field.max) {
        throw new ValidationError(`${field.label} must be between ${field.min} and ${field.max}${field.unit ? ` ${field.unit}` : ""}`);
      }
      out[field.name] = n;
    } else if (field.type === "boolean") {
      if (typeof value !== "boolean") throw new ValidationError(`${field.label} must be true or false`);
      out[field.name] = value;
    } else if (!field.options.includes(value)) {
      throw new ValidationError(`${field.label} must be one of ${field.options.join(", ")}`);
    } else {
      out[field.name] = value;
    }
  }
  return out;
}

const round = (value, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

// ---- BMI ---------------------------------------------------------------------------------------------

const BMI_INPUTS = [num("weightKg", "Weight", "kg", 2, 500), num("heightCm", "Height", "cm", 50, 260)];

function bmi(input) {
  const { weightKg, heightCm } = input;
  const value = round(weightKg / (heightCm / 100) ** 2);
  const who =
    value < 18.5 ? "Underweight"
    : value < 25 ? "Normal weight"
    : value < 30 ? "Overweight"
    : value < 35 ? "Obesity class I"
    : value < 40 ? "Obesity class II"
    : "Obesity class III";
  const asian = value < 18.5 ? "Underweight" : value < 23 ? "Normal weight" : value < 27.5 ? "Increased risk" : "High risk";
  return {
    value,
    unit: "kg/m2",
    category: who,
    interpretation: `BMI ${value} kg/m2: ${who} by WHO cut-offs; ${asian.toLowerCase()} by the WHO Asian cut-offs (23 and 27.5).`,
    details: { whoCategory: who, asianCategory: asian },
    basis: "WHO 2000; WHO expert consultation 2004 (Asian populations)",
    notes: [
      "South Asian adults carry more metabolic risk at a lower BMI, so the Asian cut-offs are usually the more relevant ones here.",
      "BMI does not distinguish muscle from fat and is unreliable in children, pregnancy and very muscular patients.",
    ],
  };
}

// ---- kidney function -----------------------------------------------------------------------------------

const EGFR_INPUTS = [num("creatinine", "Serum creatinine", "mg/dL", 0.1, 20), num("age", "Age", "years", 18, 120), pick("sex", "Sex", ["MALE", "FEMALE"])];

function egfr(input) {
  const result = classifyKidney({ creatinine: input.creatinine, age: input.age, gender: input.sex });
  return {
    value: result.egfr,
    unit: "mL/min/1.73 m2",
    category: result.status,
    interpretation: result.detail,
    details: { egfr: result.egfr, stage: result.status },
    basis: result.basis,
    notes: [
      "Valid for stable creatinine. It is unreliable in acute kidney injury, extremes of muscle mass, and for dosing drugs (use Cockcroft-Gault for that).",
    ],
  };
}

const CG_INPUTS = [
  num("age", "Age", "years", 18, 120),
  num("weightKg", "Weight", "kg", 20, 400),
  num("creatinine", "Serum creatinine", "mg/dL", 0.1, 20),
  pick("sex", "Sex", ["MALE", "FEMALE"]),
];

function cockcroftGaultCalculator(input) {
  const value = cockcroftGault({ ageYears: input.age, weightKg: input.weightKg, creatinineMgDl: input.creatinine, gender: input.sex });
  const band = value >= 90 ? "normal" : value >= 60 ? "mildly reduced" : value >= 30 ? "moderately reduced" : value >= 15 ? "severely reduced" : "kidney failure range";
  return {
    value,
    unit: "mL/min",
    category: band,
    interpretation: `Creatinine clearance ${value} mL/min (${band}). This is the value most drug labels use for renal dose adjustment.`,
    details: { crcl: value },
    basis: "Cockcroft and Gault 1976",
    notes: [
      "Uses actual body weight. In obesity or oedema it overestimates clearance; consider ideal or adjusted weight.",
      "Not valid in unstable renal function.",
    ],
  };
}

// ---- CURB-65 -------------------------------------------------------------------------------------------

const CURB_INPUTS = [
  flag("confusion", "New confusion"),
  num("bun", "Blood urea nitrogen", "mg/dL", 1, 300),
  num("respiratoryRate", "Respiratory rate", "breaths/min", 4, 80),
  num("systolicBp", "Systolic BP", "mmHg", 40, 300),
  num("diastolicBp", "Diastolic BP", "mmHg", 20, 200),
  num("age", "Age", "years", 18, 120),
];

// BTS 2009 groups. The figures are approximate 30-day mortality from the guideline's derivation cohorts.
const CURB_GROUPS = [
  { max: 1, label: "Low severity", mortality: "about 1.5%", advice: "Likely suitable for treatment at home, if the patient can be reviewed and take oral medication." },
  { max: 2, label: "Moderate severity", mortality: "about 9%", advice: "Consider hospital assessment or a short stay; closer review if treated at home." },
  { max: 5, label: "High severity", mortality: "about 22%", advice: "Urgent hospital admission; consider critical care assessment at a score of 4 or 5." },
];

function curb65(input) {
  const items = {
    confusion: input.confusion,
    urea: input.bun > 19, // urea above 7 mmol/L is a BUN of about 19.6 mg/dL
    respiratoryRate: input.respiratoryRate >= 30,
    bloodPressure: input.systolicBp < 90 || input.diastolicBp <= 60,
    age: input.age >= 65,
  };
  const score = Object.values(items).filter(Boolean).length;
  const group = CURB_GROUPS.find((g) => score <= g.max);
  return {
    value: score,
    unit: "of 5",
    category: group.label,
    interpretation: `CURB-65 score ${score}: ${group.label.toLowerCase()}, 30-day mortality ${group.mortality}. ${group.advice}`,
    details: { components: items },
    basis: "British Thoracic Society 2009 (Lim et al. 2003)",
    notes: [
      "A severity aid for community-acquired pneumonia, not a diagnosis. Hypoxia, multilobar disease, comorbidity and social circumstances can justify admission at a low score.",
    ],
  };
}

// ---- CHA2DS2-VASc --------------------------------------------------------------------------------------

const CHADS_INPUTS = [
  num("age", "Age", "years", 18, 120),
  pick("sex", "Sex", ["MALE", "FEMALE"]),
  flag("heartFailure", "Heart failure or reduced left ventricular function"),
  flag("hypertension", "Hypertension"),
  flag("diabetes", "Diabetes"),
  flag("strokeTia", "Previous stroke, TIA or thromboembolism"),
  flag("vascularDisease", "Vascular disease (prior MI, peripheral artery disease or aortic plaque)"),
];

function cha2ds2vasc(input) {
  const female = input.sex === "FEMALE";
  const components = {
    heartFailure: input.heartFailure ? 1 : 0,
    hypertension: input.hypertension ? 1 : 0,
    age75: input.age >= 75 ? 2 : 0,
    diabetes: input.diabetes ? 1 : 0,
    strokeTia: input.strokeTia ? 2 : 0,
    vascularDisease: input.vascularDisease ? 1 : 0,
    age6574: input.age >= 65 && input.age < 75 ? 1 : 0,
    female: female ? 1 : 0,
  };
  const score = Object.values(components).reduce((a, b) => a + b, 0);
  // ESC 2020: decide on the score without the sex point, so a woman needs one more point than a man
  const nonSex = score - components.female;
  const advice =
    nonSex === 0 ? "Low risk: no antithrombotic therapy is recommended."
    : nonSex === 1 ? "Oral anticoagulation should be considered, weighing bleeding risk and the patient's preference."
    : "Oral anticoagulation is recommended unless contraindicated; assess bleeding risk and correct modifiable factors.";
  const category = nonSex === 0 ? "Low risk" : nonSex === 1 ? "Intermediate risk" : "High risk";
  return {
    value: score,
    unit: "of 9",
    category,
    interpretation: `CHA2DS2-VASc score ${score}. ${advice}`,
    details: { components, scoreWithoutSex: nonSex },
    basis: "ESC 2020 atrial fibrillation guidelines (Lip et al. 2010). The 2024 ESC guideline moved to CHA2DS2-VA, which drops the sex point: the decision rule used here (score without the sex point) is the same.",
    notes: [
      "For non-valvular atrial fibrillation only. Mechanical heart valves and moderate-to-severe mitral stenosis need anticoagulation whatever the score.",
      "Pair it with a bleeding-risk review (for example HAS-BLED); a high bleeding score is a reason to fix risk factors, not to withhold anticoagulation automatically.",
    ],
  };
}

// ---- 10-year ASCVD risk (Pooled Cohort Equations) ------------------------------------------------------

// Coefficients, means and baseline survival are verified against Goff et al. 2013 (Table A). The age range 40 to 79 and the statement that the white
// equations may be considered for people of other races are in the guideline (Recommendations 1 and 2). The other ranges below (total cholesterol 130 to 320,
// HDL 20 to 100, systolic 90 to 200) are NOT in the guideline text: they come from ACC risk-tool implementations.
const ASCVD_INPUTS = [
  num("age", "Age", "years", 40, 79),
  pick("sex", "Sex", ["MALE", "FEMALE"]),
  pick("race", "Ethnicity group", ["white", "african_american", "other"]),
  num("totalCholesterol", "Total cholesterol", "mg/dL", 130, 320),
  num("hdl", "HDL cholesterol", "mg/dL", 20, 100),
  num("systolicBp", "Systolic BP", "mmHg", 90, 200),
  flag("treatedBp", "Taking blood-pressure medication"),
  flag("smoker", "Current smoker"),
  flag("diabetes", "Diabetes"),
];

// ACC/AHA 2013 Pooled Cohort Equations (Goff et al.). Coefficients, linear-predictor means and baseline
// survival are checked against an independent open implementation. `other` uses the white equations, as
// the guideline directs. Variables are natural logs of age, cholesterol, HDL and systolic BP.
const PCE = {
  white_female: {
    s0: 0.9665,
    mean: -29.1817,
    linear: ({ la, ltc, lhdl, lsbp, treated, smoker, diabetes }) =>
      -29.799 * la + 4.884 * la ** 2 + 13.54 * ltc - 3.114 * la * ltc - 13.578 * lhdl + 3.149 * la * lhdl +
      (treated ? 2.019 : 1.957) * lsbp + 7.574 * smoker - 1.665 * la * smoker + 0.661 * diabetes,
  },
  african_american_female: {
    s0: 0.9533,
    mean: 86.6081,
    linear: ({ la, ltc, lhdl, lsbp, treated, smoker, diabetes }) =>
      17.114 * la + 0.94 * ltc - 18.92 * lhdl + 4.475 * la * lhdl + (treated ? 29.291 : 27.82) * lsbp +
      (treated ? -6.432 : -6.087) * la * lsbp + 0.691 * smoker + 0.874 * diabetes,
  },
  white_male: {
    s0: 0.9144,
    mean: 61.1816,
    linear: ({ la, ltc, lhdl, lsbp, treated, smoker, diabetes }) =>
      12.344 * la + 11.853 * ltc - 2.664 * la * ltc - 7.99 * lhdl + 1.769 * la * lhdl + (treated ? 1.797 : 1.764) * lsbp +
      7.837 * smoker - 1.795 * la * smoker + 0.658 * diabetes,
  },
  african_american_male: {
    s0: 0.8954,
    mean: 19.5425,
    linear: ({ ltc, la, lhdl, lsbp, treated, smoker, diabetes }) =>
      2.469 * la + 0.302 * ltc - 0.307 * lhdl + (treated ? 1.916 : 1.809) * lsbp + 0.549 * smoker + 0.645 * diabetes,
  },
};

function pooledCohortRisk(input) {
  const group = `${input.race === "african_american" ? "african_american" : "white"}_${input.sex.toLowerCase()}`;
  const model = PCE[group];
  const terms = {
    la: Math.log(input.age),
    ltc: Math.log(input.totalCholesterol),
    lhdl: Math.log(input.hdl),
    lsbp: Math.log(input.systolicBp),
    treated: input.treatedBp,
    smoker: input.smoker ? 1 : 0,
    diabetes: input.diabetes ? 1 : 0,
  };
  return 1 - model.s0 ** Math.exp(model.linear(terms) - model.mean);
}

function ascvd10yr(input) {
  const risk = pooledCohortRisk(input);
  const pct = round(risk * 100, 1);
  const category =
    risk < 0.05 ? "Low risk (under 5%)"
    : risk < 0.075 ? "Borderline risk (5% to under 7.5%)"
    : risk < 0.2 ? "Intermediate risk (7.5% to under 20%)"
    : "High risk (20% or more)";
  const bandAdvice =
    risk < 0.05 ? "Emphasise lifestyle; statin therapy is not usually indicated on risk alone."
    : risk < 0.075 ? "Risk-enhancing factors may favour a statin after a clinician-patient discussion."
    : risk < 0.2 ? "A moderate-to-high-intensity statin is reasonable after a risk discussion; risk-enhancing factors strengthen the case."
    : "A high-intensity statin is recommended, aiming for at least a 50% LDL reduction.";
  // The 2018 guideline treats diabetes as an indication in its own right (ages 40-75), so the calculated
  // risk must not talk a diabetic patient out of a statin. It comes first, before the band advice.
  const advice =
    input.diabetes && risk < 0.2
      ? `Diabetes at this age is itself an indication for at least a moderate-intensity statin, whatever the calculated risk; a higher intensity is reasonable with multiple risk factors. ${bandAdvice}`
      : bandAdvice;
  return {
    value: pct,
    unit: "% over 10 years",
    category,
    interpretation: `Estimated 10-year risk of a first heart attack or stroke: ${pct}% (${category.toLowerCase()}). ${advice}`,
    details: { riskFraction: round(risk, 4), equationGroup: input.race === "african_american" ? "African American" : "White or other" },
    basis: "ACC/AHA 2013 Pooled Cohort Equations; ACC/AHA 2018 cholesterol guideline",
    notes: [
      "Derived in US cohorts and not validated in Pakistani patients. It tends to overestimate risk in some populations and underestimate it in South Asians.",
      "South Asian ancestry is itself a risk-enhancing factor in the 2018 guideline, so a borderline or intermediate result deserves a lower threshold to treat.",
      "Only for adults aged 40 to 79 without existing cardiovascular disease and not already on a statin. Existing cardiovascular disease, or an LDL of 190 mg/dL or more, calls for high-intensity statin treatment without calculating risk.",
    ],
  };
}

// ---- registry ----------------------------------------------------------------------------------------

const CALCULATORS = [
  { id: "bmi", name: "Body mass index", description: "Weight status from weight and height.", inputs: BMI_INPUTS, run: bmi },
  { id: "egfr", name: "eGFR (CKD-EPI 2021)", description: "Estimated glomerular filtration rate and CKD stage from creatinine.", inputs: EGFR_INPUTS, run: egfr },
  { id: "cockcroft-gault", name: "Creatinine clearance (Cockcroft-Gault)", description: "Renal function for drug dosing.", inputs: CG_INPUTS, run: cockcroftGaultCalculator },
  { id: "curb65", name: "CURB-65", description: "Severity of community-acquired pneumonia.", inputs: CURB_INPUTS, run: curb65 },
  { id: "cha2ds2vasc", name: "CHA2DS2-VASc", description: "Stroke risk in atrial fibrillation and the anticoagulation decision.", inputs: CHADS_INPUTS, run: cha2ds2vasc },
  { id: "ascvd-10yr", name: "10-year cardiovascular risk", description: "Risk of a first heart attack or stroke (Pooled Cohort Equations).", inputs: ASCVD_INPUTS, run: ascvd10yr },
];

const byId = new Map(CALCULATORS.map((c) => [c.id, c]));

const describeCalculators = () => CALCULATORS.map(({ id, name, description, inputs }) => ({ id, name, description, inputs }));

/** Validates the inputs against the calculator's description, then runs it. */
function runCalculator(id, rawInputs) {
  const calculator = byId.get(id);
  if (!calculator) return null;
  const result = calculator.run(readInputs(calculator.inputs, rawInputs));
  return { id: calculator.id, name: calculator.name, ...result };
}

module.exports = { CALCULATORS, ASCVD_INPUTS, describeCalculators, runCalculator, readInputs, pooledCohortRisk };
