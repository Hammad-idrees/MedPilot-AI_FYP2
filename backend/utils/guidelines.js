// Guideline-based classifications used next to the ML scores. These are plain threshold rules from
// published guidelines, so they never depend on the model service being up.
//   Blood pressure  ACC/AHA 2017        Glycaemia  ADA Standards of Care
//   Lipids          NCEP ATP III        Kidney     CKD-EPI 2021 eGFR, KDIGO categories

const CATEGORY_RANK = { low: 0, medium: 1, high: 2 };

const worst = (categories) => categories.reduce((a, b) => (CATEGORY_RANK[b] > CATEGORY_RANK[a] ? b : a), "low");
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);

// The ACC/AHA 2017 categories used below (normal under 120 and under 80, elevated 120 to 129 and under 80, stage 1 130 to 139 or 80 to 89, stage 2 140 or
// 90 and over) match Table 6 of the guideline. The guideline defines a hypertensive EMERGENCY as above 180/120 WITH target-organ damage, which a reading
// alone cannot show, so the over-180/120 label stays hedged as a "range" that needs urgent assessment.
function classifyBloodPressure({ systolic, diastolic }) {
  if (!isNumber(systolic) && !isNumber(diastolic)) return null;
  const sys = isNumber(systolic) ? systolic : 0;
  const dia = isNumber(diastolic) ? diastolic : 0;
  const reading = `${isNumber(systolic) ? systolic : "?"}/${isNumber(diastolic) ? diastolic : "?"} mmHg`;

  if (sys > 180 || dia > 120) return { status: "Hypertensive crisis range", category: "high", detail: `${reading}: seek urgent assessment.`, basis: "ACC/AHA 2017" };
  if (sys >= 140 || dia >= 90) return { status: "Stage 2 hypertension range", category: "high", detail: reading, basis: "ACC/AHA 2017" };
  if (sys >= 130 || dia >= 80) return { status: "Stage 1 hypertension range", category: "medium", detail: reading, basis: "ACC/AHA 2017" };
  if (sys >= 120) return { status: "Elevated blood pressure", category: "medium", detail: reading, basis: "ACC/AHA 2017" };
  // Only judge "low" on numbers that were actually measured; a missing reading is not zero.
  const lowSystolic = isNumber(systolic) && systolic < 90;
  const lowDiastolic = isNumber(diastolic) && diastolic < 60;
  if (lowSystolic || lowDiastolic) {
    return { status: "Low blood pressure range", category: "medium", detail: `${reading}: below 90/60 mmHg, assess for symptoms and causes.`, basis: "Common clinical threshold" };
  }
  return { status: "Normal blood pressure", category: "low", detail: reading, basis: "ACC/AHA 2017" };
}

function classifyGlycaemia({ hba1c, fastingGlucose, randomGlucose }) {
  // Each finding is [category, text, kind]. Kinds let the status name the most relevant problem.
  const findings = [];
  if (isNumber(hba1c)) {
    findings.push(hba1c >= 6.5 ? ["high", `HbA1c ${hba1c}% is in the diabetes range (6.5% or more)`, "diabetes"] : hba1c >= 5.7 ? ["medium", `HbA1c ${hba1c}% is in the prediabetes range (5.7-6.4%)`, "prediabetes"] : ["low", `HbA1c ${hba1c}% is normal`, "normal"]);
  }
  if (isNumber(fastingGlucose)) {
    findings.push(
      fastingGlucose >= 126 ? ["high", `Fasting glucose ${fastingGlucose} mg/dL is in the diabetes range (126 or more)`, "diabetes"]
      : fastingGlucose >= 100 ? ["medium", `Fasting glucose ${fastingGlucose} mg/dL is in the prediabetes range (100-125)`, "prediabetes"]
      : fastingGlucose < 54 ? ["high", `Fasting glucose ${fastingGlucose} mg/dL is severely low (under 54)`, "hypoglycaemia"]
      : fastingGlucose < 70 ? ["medium", `Fasting glucose ${fastingGlucose} mg/dL is low (under 70)`, "hypoglycaemia"]
      : ["low", `Fasting glucose ${fastingGlucose} mg/dL is normal`, "normal"],
    );
  }
  if (isNumber(randomGlucose)) {
    findings.push(
      randomGlucose >= 200 ? ["high", `Random glucose ${randomGlucose} mg/dL is 200 or more, which suggests diabetes if symptomatic`, "diabetes"]
      : randomGlucose < 54 ? ["high", `Random glucose ${randomGlucose} mg/dL is severely low (under 54)`, "hypoglycaemia"]
      : randomGlucose < 70 ? ["medium", `Random glucose ${randomGlucose} mg/dL is low (under 70)`, "hypoglycaemia"]
      : ["low", `Random glucose ${randomGlucose} mg/dL is below the diagnostic threshold; a fasting glucose or HbA1c is needed to exclude diabetes`, "normal"],
    );
  }
  if (findings.length === 0) return null;

  const category = worst(findings.map(([c]) => c));
  const kinds = findings.filter(([c]) => c === category).map(([, , kind]) => kind);
  const status = kinds.includes("diabetes") ? "Diabetes range"
    : kinds.includes("hypoglycaemia") ? "Low glucose"
    : kinds.includes("prediabetes") ? "Prediabetes range"
    : "Normal glycaemia";
  return { status, category, detail: findings.map(([, text]) => text).join("; "), basis: "ADA Standards of Care" };
}

function classifyLipids({ ldl, totalCholesterol, hdl, triglycerides, gender }) {
  const findings = [];
  if (isNumber(ldl)) {
    if (ldl >= 190) findings.push(["high", `LDL ${ldl} mg/dL is very high (190 or more)`]);
    else if (ldl >= 160) findings.push(["high", `LDL ${ldl} mg/dL is high (160-189)`]);
    else if (ldl >= 130) findings.push(["medium", `LDL ${ldl} mg/dL is borderline high (130-159)`]);
  }
  if (isNumber(totalCholesterol)) {
    if (totalCholesterol >= 240) findings.push(["high", `Total cholesterol ${totalCholesterol} mg/dL is high (240 or more)`]);
    else if (totalCholesterol >= 200) findings.push(["medium", `Total cholesterol ${totalCholesterol} mg/dL is borderline high (200-239)`]);
  }
  const hdlLimit = gender === "FEMALE" ? 50 : 40;
  if (isNumber(hdl) && hdl < hdlLimit) findings.push(["medium", `HDL ${hdl} mg/dL is low (under ${hdlLimit})`]);
  if (isNumber(triglycerides)) {
    if (triglycerides >= 200) findings.push(["high", `Triglycerides ${triglycerides} mg/dL are high (200 or more)`]);
    else if (triglycerides >= 150) findings.push(["medium", `Triglycerides ${triglycerides} mg/dL are borderline high (150-199)`]);
  }

  const measured = [ldl, totalCholesterol, hdl, triglycerides].some(isNumber);
  if (!measured) return null;
  if (findings.length === 0) return { status: "Lipids within target", category: "low", detail: "No lipid value is above the guideline threshold.", basis: "NCEP ATP III" };

  return { status: "Dyslipidaemia", category: worst(findings.map(([c]) => c)), detail: findings.map(([, text]) => text).join("; "), basis: "NCEP ATP III" };
}

// CKD-EPI 2021 (race-free). Needs serum creatinine in mg/dL, age in years and a binary sex.
function egfrCkdEpi2021({ creatinine, age, gender }) {
  if (!isNumber(creatinine) || creatinine <= 0 || !isNumber(age) || age < 18) return null;
  if (gender !== "MALE" && gender !== "FEMALE") return null;

  const female = gender === "FEMALE";
  const kappa = female ? 0.7 : 0.9;
  const alpha = female ? -0.241 : -0.302;
  const ratio = creatinine / kappa;
  const egfr = 142 * Math.min(ratio, 1) ** alpha * Math.max(ratio, 1) ** -1.2 * 0.9938 ** age * (female ? 1.012 : 1);
  return Math.round(egfr * 10) / 10;
}

// CKD-EPI 2009 creatinine equation for white or other (non-Black) adults, Levey et al., Ann Intern Med 2009;150:604-612:
// 141 x min(Scr/k, 1)^a x max(Scr/k, 1)^-1.209 x 0.993^age x 1.018 [female]; k 0.7 female / 0.9 male, a -0.329 female / -0.411 male.
// It exists only for the Kidney Failure Risk Equation, whose multinational 2016 equations were derived with it. Everything else in MedPilot
// (staging, guidelines, trajectories, care gaps, medicines) uses CKD-EPI 2021 above.
function egfrCkdEpi2009({ creatinine, age, gender }) {
  if (!isNumber(creatinine) || creatinine <= 0 || !isNumber(age) || age < 18) return null;
  if (gender !== "MALE" && gender !== "FEMALE") return null;

  const female = gender === "FEMALE";
  const kappa = female ? 0.7 : 0.9;
  const alpha = female ? -0.329 : -0.411;
  const ratio = creatinine / kappa;
  const egfr = 141 * Math.min(ratio, 1) ** alpha * Math.max(ratio, 1) ** -1.209 * 0.993 ** age * (female ? 1.018 : 1);
  return Math.round(egfr * 10) / 10;
}

function classifyKidney(input) {
  const egfr = egfrCkdEpi2021(input);
  if (egfr == null) return null;

  const [stage, status, category] =
    egfr >= 90 ? ["G1", "Normal or high eGFR", "low"]
    : egfr >= 60 ? ["G2", "Mildly decreased eGFR", "low"]
    : egfr >= 45 ? ["G3a", "Mildly to moderately decreased eGFR", "medium"]
    : egfr >= 30 ? ["G3b", "Moderately to severely decreased eGFR", "high"]
    : egfr >= 15 ? ["G4", "Severely decreased eGFR", "high"]
    : ["G5", "Kidney failure range eGFR", "high"];

  return {
    status: `${status} (${stage})`,
    category,
    detail: `eGFR ${egfr} mL/min/1.73 m2. A CKD diagnosis needs the reduction to persist for three months or other kidney damage markers.`,
    basis: "CKD-EPI 2021 / KDIGO",
    egfr,
  };
}

module.exports = {
  CATEGORY_RANK,
  worst,
  classifyBloodPressure,
  classifyGlycaemia,
  classifyLipids,
  classifyKidney,
  egfrCkdEpi2021,
  egfrCkdEpi2009,
};
