// How severe each diagnosis is, by published clinical criteria: WHO dengue classification (2009), WHO severe-malaria criteria,
// CURB-65 for pneumonia, WHO dehydration assessment, and the usual criteria for complicated typhoid, UTI and hepatitis.
// Fixed rules, no model: every level lists the criteria it checked, met or not, and what could not be checked.
//
// READ BEFORE EDITING: decision-support content written from the cited guidance, NOT reviewed by a clinician (like the rest
// of data/diseaseKnowledge.js). It assesses the patient's entered findings; a criterion that was not entered counts as absent,
// and the result says which ones were not available.

// Danger signs the doctor can tick on the form (none by default). Ids are sent as `dangerSigns`.
const DANGER_SIGNS = [
  { id: "bleeding", label: "Bleeding (gums, nose, vomit, stool or urine)" },
  { id: "confusion", label: "Confusion, drowsiness or lethargy" },
  { id: "convulsions", label: "Convulsions" },
  { id: "prostration", label: "Unable to sit or stand without help (prostration)" },
  { id: "unable_to_drink", label: "Unable to drink or keep fluids down" },
  { id: "severe_abdominal_pain", label: "Severe or worsening abdominal pain" },
  { id: "fluid_or_liver", label: "Fluid in the chest or abdomen, or a tender enlarged liver" },
  { id: "previous_tb", label: "Previous TB treatment, or contact with drug-resistant TB" },
  { id: "pregnant", label: "Pregnant" },
  { id: "urinary_catheter", label: "Urinary catheter" },
];
const DANGER_SIGN_IDS = DANGER_SIGNS.map((s) => s.id);

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function labValue(labs, ...codes) {
  // newest first: the backend passes results ordered by report date, newest first
  for (const lab of labs || []) {
    const code = String(lab.testCode || lab.code || "").toUpperCase();
    if (codes.includes(code) && num(lab.value) != null) return lab.value;
  }
  return null;
}

function make(level, label, tone, criteria, { note = null, notChecked = [], source, extra = {} } = {}) {
  return { level, label, tone, criteria, notChecked, note, source, ...extra };
}

// criterion helper: { text, met }, where `met` is true, false or null (could not be checked)
const c = (text, met) => ({ text, met: met === null || met === undefined ? null : Boolean(met) });

function dengue(ctx) {
  const { has, sign, vitals, labs, days } = ctx;
  const plt = labValue(labs, "PLT");
  const hct = labValue(labs, "HCT");
  const alt = labValue(labs, "ALT", "AST");
  const sbp = num(vitals?.systolicBp);
  const severe = [
    c("Shock: systolic BP below 90 mmHg", sbp == null ? null : sbp < 90),
    c("Severe bleeding", sign("bleeding")),
    c("Impaired consciousness", sign("confusion")),
    c("ALT or AST 1000 U/L or more", alt == null ? null : alt >= 1000),
  ];
  const warning = [
    c("Abdominal pain", has("abdominal_pain") || sign("severe_abdominal_pain")),
    c("Persistent vomiting", has("vomiting") || sign("unable_to_drink")),
    c("Mucosal bleeding", sign("bleeding")),
    c("Lethargy or restlessness", sign("confusion")),
    c("Fluid accumulation or tender enlarged liver", sign("fluid_or_liver")),
    c("Haematocrit 50% or more with platelets below 100", hct == null || plt == null ? null : hct >= 50 && plt < 100),
    c("Platelets below 100 x10^3/uL", plt == null ? null : plt < 100),
  ];
  const phase =
    days == null ? null : days <= 2 ? "Febrile phase (days 1-2)" : days <= 7 ? "Critical phase window (days 3-7): review daily" : "Recovery phase if the fever has settled";
  const extra = { phase };
  const source = "WHO Dengue: guidelines for diagnosis, treatment, prevention and control (2009)";
  if (severe.some((x) => x.met)) return make("severe", "Severe dengue", "danger", [...severe, ...warning], { source, extra, note: "Emergency: admit." });
  if (warning.some((x) => x.met)) return make("warning", "Dengue with warning signs", "warning", [...warning, ...severe], { source, extra, note: "Admit for observation and IV fluids as needed." });
  return make("mild", "Dengue without warning signs", "ok", [...warning, ...severe], {
    source,
    extra,
    note: "Outpatient care with daily review through the critical phase.",
  });
}

function malaria(ctx) {
  const { has, sign, vitals, labs } = ctx;
  const hb = labValue(labs, "HB");
  const glu = labValue(labs, "GLU_R", "GLU_F");
  const creat = labValue(labs, "CREAT");
  const bil = labValue(labs, "BILT");
  const sbp = num(vitals?.systolicBp);
  const spo2 = num(vitals?.spo2);
  const rr = num(vitals?.respiratoryRate);
  const criteria = [
    c("Impaired consciousness", sign("confusion")),
    c("Convulsions", sign("convulsions")),
    c("Prostration", sign("prostration")),
    c("Shock: systolic BP below 80 mmHg", sbp == null ? null : sbp < 80),
    c("Respiratory distress: SpO2 below 92% or RR above 30", spo2 == null && rr == null ? null : (spo2 != null && spo2 < 92) || (rr != null && rr > 30)),
    c("Significant bleeding", sign("bleeding")),
    c("Jaundice (yellow skin or eyes, or bilirubin above 3 mg/dL)", has("yellowish_skin") || has("yellowing_of_eyes") || (bil != null && bil > 3)),
    c("Dark urine (possible haemoglobinuria)", has("dark_urine")),
    c("Severe anaemia: haemoglobin below 7 g/dL", hb == null ? null : hb < 7),
    c("Hypoglycaemia: glucose below 40 mg/dL", glu == null ? null : glu < 40),
    c("Kidney impairment: creatinine above 3 mg/dL", creat == null ? null : creat > 3),
  ];
  const source = "WHO Guidelines for malaria (2023): criteria for severe malaria";
  return criteria.some((x) => x.met)
    ? make("severe", "Severe malaria", "danger", criteria, { source, note: "Emergency: IV artesunate and admission." })
    : make("mild", "Uncomplicated malaria", "ok", criteria, { source, note: "Oral treatment after a positive film or RDT." });
}

function pneumonia(ctx) {
  const { sign, vitals, labs, age } = ctx;
  const bun = labValue(labs, "BUN");
  const rr = num(vitals?.respiratoryRate);
  const sbp = num(vitals?.systolicBp);
  const dbp = num(vitals?.diastolicBp);
  const items = [
    c("Confusion", sign("confusion")),
    c("Urea above 19 mg/dL (BUN, about 7 mmol/L)", bun == null ? null : bun > 19),
    c("Respiratory rate 30/min or more", rr == null ? null : rr >= 30),
    c("Systolic BP below 90 or diastolic 60 mmHg or less", sbp == null && dbp == null ? null : (sbp != null && sbp < 90) || (dbp != null && dbp <= 60)),
    c("Age 65 or over", num(age) == null ? null : age >= 65),
  ];
  const score = items.filter((x) => x.met).length;
  const unknown = items.filter((x) => x.met === null).map((x) => x.text);
  const source = "CURB-65 (Lim et al., Thorax 2003; BTS/NICE pneumonia guidance)";
  const extra = { score: { name: "CURB-65", value: score, max: 5, incomplete: unknown.length > 0 } };
  const notChecked = unknown;
  if (score >= 3) return make("severe", `Severe pneumonia (CURB-65 ${score})`, "danger", items, { source, extra, notChecked, note: "Admit; consider intensive care." });
  if (score === 2) return make("moderate", "Moderate pneumonia (CURB-65 2)", "warning", items, { source, extra, notChecked, note: "Consider hospital treatment." });
  return make("mild", `Low-severity pneumonia (CURB-65 ${score})`, "ok", items, {
    source,
    extra,
    notChecked,
    note: unknown.length ? "Usually treated at home, but some CURB-65 items were not available: check them." : "Usually treated at home.",
  });
}

function typhoid(ctx) {
  const { sign, vitals, days } = ctx;
  const sbp = num(vitals?.systolicBp);
  const criteria = [
    c("Severe or worsening abdominal pain (possible perforation)", sign("severe_abdominal_pain")),
    c("Bleeding (gastrointestinal)", sign("bleeding")),
    c("Confusion (typhoid encephalopathy)", sign("confusion")),
    c("Shock: systolic BP below 90 mmHg", sbp == null ? null : sbp < 90),
    c("Unable to keep fluids or tablets down", sign("unable_to_drink")),
  ];
  const source = "WHO AWaRe antibiotic book (2022); CDC Yellow Book: typhoid (2024)";
  const extra = {
    phase: days == null ? null : days >= 14 ? "Second week or later: complications such as perforation are most likely now" : null,
  };
  const xdr = "Extensively drug-resistant (XDR) typhoid is common in Pakistan: azithromycin orally, a carbapenem if severe, guided by blood culture.";
  return criteria.some((x) => x.met)
    ? make("severe", "Complicated typhoid", "danger", criteria, { source, extra, note: `Admit for IV treatment. ${xdr}` })
    : make("mild", "Uncomplicated typhoid", "ok", criteria, { source, extra, note: xdr });
}

function viralHepatitis(ctx) {
  const { sign, labs } = ctx;
  const inr = labValue(labs, "INR");
  const bil = labValue(labs, "BILT");
  const glu = labValue(labs, "GLU_R", "GLU_F");
  const failure = [
    c("Confusion or drowsiness (encephalopathy)", sign("confusion")),
    c("INR above 1.5", inr == null ? null : inr > 1.5),
    c("Bleeding", sign("bleeding")),
    c("Glucose below 60 mg/dL", glu == null ? null : glu < 60),
  ];
  const moderate = [c("Bilirubin above 5 mg/dL", bil == null ? null : bil > 5), c("Unable to keep fluids down", sign("unable_to_drink")), c("Pregnant (hepatitis E risk)", sign("pregnant"))];
  const source = "WHO fact sheets: Hepatitis A and E (2023)";
  if (failure.some((x) => x.met)) return make("severe", "Possible acute liver failure", "danger", [...failure, ...moderate], { source, note: "Admit at once." });
  if (moderate.some((x) => x.met)) return make("moderate", "Moderate acute hepatitis", "warning", [...moderate, ...failure], { source, note: "Close review; admit if not keeping fluids, or if pregnant." });
  return make("mild", "Mild acute hepatitis", "ok", [...failure, ...moderate], {
    source,
    note: inr == null ? "Outpatient care with weekly liver tests. INR was not available: check it." : "Outpatient care with weekly liver tests.",
    notChecked: inr == null ? ["INR"] : [],
  });
}

function gastroenteritis(ctx) {
  const { has, sign, vitals } = ctx;
  const sbp = num(vitals?.systolicBp);
  const hr = num(vitals?.heartRate);
  const severe = [
    c("Shock: systolic BP below 90 mmHg", sbp == null ? null : sbp < 90),
    c("Lethargy or confusion", sign("confusion")),
    c("Unable to drink", sign("unable_to_drink")),
  ];
  const some = [
    c("Sunken eyes", has("sunken_eyes")),
    c("Thirst or signs of dehydration", has("dehydration")),
    c("Heart rate above 100/min", hr == null ? null : hr > 100),
  ];
  const source = "WHO: The treatment of diarrhoea, dehydration assessment (2005)";
  if (severe.some((x) => x.met) || (has("sunken_eyes") && sign("unable_to_drink")))
    return make("severe", "Severe dehydration", "danger", [...severe, ...some], { source, note: "IV fluids now." });
  if (some.filter((x) => x.met).length >= 1) return make("moderate", "Some dehydration", "warning", [...some, ...severe], { source, note: "Oral rehydration solution under observation." });
  return make("mild", "No signs of dehydration", "ok", [...some, ...severe], { source, note: "Oral fluids at home; return if worse." });
}

function uti(ctx) {
  const { has, sign, vitals, gender, chronic } = ctx;
  const temp = num(vitals?.temperatureC);
  const upper = [
    c("Fever (38 C or more)", has("fever") || (temp != null && temp >= 38)),
    c("Back or flank pain", has("back_pain")),
    c("Rigors or vomiting", has("chills") || has("vomiting")),
  ];
  const complicated = [
    c("Male patient", String(gender || "").toUpperCase() === "MALE"),
    c("Pregnant", sign("pregnant")),
    c("Urinary catheter", sign("urinary_catheter")),
    c("Diabetes", /diabet/i.test(chronic || "")),
  ];
  const source = "IDSA/ESCMID (2011); EAU Guidelines on Urological Infections (2024)";
  if (upper.some((x) => x.met)) return make("severe", "Possible kidney infection (pyelonephritis)", "warning", [...upper, ...complicated], { source, note: "Urine culture and a kidney-penetrating antibiotic; admit if vomiting or unwell." });
  if (complicated.some((x) => x.met)) return make("moderate", "Complicated urinary tract infection", "warning", [...complicated, ...upper], { source, note: "Urine culture before treatment; the uncomplicated-cystitis guideline does not apply." });
  return make("mild", "Uncomplicated cystitis", "ok", [...upper, ...complicated], { source, note: "Short oral course (see the guideline)." });
}

function tuberculosis(ctx) {
  const { has, sign, vitals } = ctx;
  const spo2 = num(vitals?.spo2);
  const severe = [
    c("Coughing up blood with low oxygen (SpO2 below 92%)", has("blood_in_sputum") && spo2 != null && spo2 < 92),
    c("Breathlessness at rest with SpO2 below 92%", has("breathlessness") && spo2 != null && spo2 < 92),
    c("Confusion (possible TB meningitis)", sign("confusion")),
  ];
  const resistance = [c("Previous TB treatment or contact with drug-resistant TB", sign("previous_tb"))];
  const source = "WHO consolidated guidelines on tuberculosis, Module 4 (2022)";
  if (severe.some((x) => x.met)) return make("severe", "Severe pulmonary TB", "danger", [...severe, ...resistance], { source, note: "Admit." });
  if (resistance.some((x) => x.met)) return make("moderate", "TB with drug-resistance risk", "warning", [...resistance, ...severe], { source, note: "Xpert MTB/RIF and referral to a drug-resistant TB (PMDT) site." });
  return make("mild", "Suspected drug-susceptible TB", "ok", [...severe, ...resistance], { source, note: "Confirm with Xpert MTB/RIF; register with the National TB Programme." });
}

function commonCold(ctx) {
  const { has, vitals } = ctx;
  const temp = num(vitals?.temperatureC);
  const spo2 = num(vitals?.spo2);
  const ili = [c("High fever (38.5 C or more)", has("fever_high") || (temp != null && temp >= 38.5)), c("Body aches", has("muscle_pain"))];
  const chest = [c("SpO2 below 94%", spo2 == null ? null : spo2 < 94), c("Breathlessness", has("breathlessness"))];
  const source = "WHO influenza-like illness case definition; NICE CG69 (2008)";
  if (chest.some((x) => x.met)) return make("moderate", "Possible lower respiratory infection", "warning", [...chest, ...ili], { source, note: "Assess for pneumonia." });
  if (ili.every((x) => x.met)) return make("moderate", "Influenza-like illness", "warning", [...ili, ...chest], { source, note: "Rest and fluids; watch for breathlessness. Test for dengue if in season." });
  return make("mild", "Common cold", "ok", [...ili, ...chest], { source, note: "Self-limiting: symptomatic care, no antibiotics." });
}

function asthma(ctx) {
  const { sign, vitals } = ctx;
  const spo2 = num(vitals?.spo2);
  const rr = num(vitals?.respiratoryRate);
  const hr = num(vitals?.heartRate);
  const lifeThreatening = [c("Oxygen saturation below 92%", spo2 == null ? null : spo2 < 92), c("Confusion or drowsiness", sign("confusion"))];
  const severe = [
    c("Respiratory rate 25/min or more", rr == null ? null : rr >= 25),
    c("Heart rate above 120/min", hr == null ? null : hr > 120),
  ];
  const source = "Global Initiative for Asthma (GINA) report (2024): assessing an acute attack";
  if (lifeThreatening.some((x) => x.met)) return make("severe", "Life-threatening asthma attack", "danger", [...lifeThreatening, ...severe], { source, note: "Emergency: oxygen, nebulised bronchodilator, steroids, transfer." });
  if (severe.some((x) => x.met)) return make("moderate", "Severe asthma attack", "warning", [...severe, ...lifeThreatening], { source, note: "Bronchodilator and oral steroid now; reassess within an hour." });
  return make("mild", "Mild to moderate asthma", "ok", [...severe, ...lifeThreatening], { source, note: "Reliever as needed; review the controller treatment." });
}

function pepticUlcer(ctx) {
  const { has, sign, vitals } = ctx;
  const sbp = num(vitals?.systolicBp);
  const criteria = [
    c("Black stools or vomiting blood", has("gi_bleeding") || sign("bleeding")),
    c("Sudden severe abdominal pain (possible perforation)", sign("severe_abdominal_pain")),
    c("Shock: systolic BP below 90 mmHg", sbp == null ? null : sbp < 90),
  ];
  const source = "Maastricht VI/Florence consensus (2022); upper GI bleeding guidance";
  return criteria.some((x) => x.met)
    ? make("severe", "Complicated peptic ulcer (bleeding or perforation)", "danger", criteria, { source, note: "Emergency: IV access, PPI, urgent endoscopy or surgical review." })
    : make("mild", "Uncomplicated peptic ulcer", "ok", criteria, { source, note: "Test for H. pylori and treat; PPI." });
}

function migraine(ctx) {
  const { has, sign, age } = ctx;
  const flags = [
    c("Fever with a stiff neck", has("stiff_neck") && has("fever")),
    c("Confusion, drowsiness or convulsions", sign("confusion") || sign("convulsions")),
    c("New headache after the age of 50", num(age) == null ? null : age > 50),
    c("Pregnant", sign("pregnant")),
  ];
  const source = "NICE CG150: Headaches in over 12s (red flags)";
  return flags.some((x) => x.met)
    ? make("severe", "Red flags: may not be migraine", "danger", flags, { source, note: "Assess for meningitis, haemorrhage or other secondary causes; consider urgent imaging." })
    : make("mild", "No red flags for a secondary headache", "ok", flags, { source, note: "Treat as migraine; keep a headache diary." });
}

function influenza(ctx) {
  const { has, sign, vitals, age, chronic } = ctx;
  const spo2 = num(vitals?.spo2);
  const complications = [
    c("Oxygen saturation below 94%", spo2 == null ? null : spo2 < 94),
    c("Breathlessness", has("breathlessness")),
    c("Confusion", sign("confusion")),
  ];
  const highRisk = [
    c("Age 65 or over", num(age) == null ? null : age >= 65),
    c("Pregnant", sign("pregnant")),
    c("Chronic disease (diabetes, heart, lung or kidney disease)", /diabet|heart|cardiac|asthma|copd|lung|kidney|renal|ckd/i.test(chronic || "")),
  ];
  const source = "WHO clinical management of influenza (2022)";
  if (complications.some((x) => x.met)) return make("severe", "Complicated influenza", "danger", [...complications, ...highRisk], { source, note: "Assess for pneumonia; start oseltamivir; consider admission." });
  if (highRisk.some((x) => x.met)) return make("moderate", "Influenza in a high-risk patient", "warning", [...highRisk, ...complications], { source, note: "Start oseltamivir within 48 hours of symptom onset." });
  return make("mild", "Uncomplicated influenza", "ok", [...complications, ...highRisk], { source, note: "Rest, fluids and paracetamol; return if breathless." });
}

function allergy(ctx) {
  const { has, vitals } = ctx;
  const sbp = num(vitals?.systolicBp);
  const anaphylaxis = [
    c("Swelling of the face, lips or tongue", has("facial_swelling")),
    c("Breathlessness or wheeze", has("breathlessness")),
    c("Low blood pressure (systolic below 90 mmHg)", sbp == null ? null : sbp < 90),
  ];
  const source = "World Allergy Organization anaphylaxis guidance (2020); ARIA (2019)";
  const met = anaphylaxis.filter((x) => x.met).length;
  if (met >= 2 || anaphylaxis[2].met) return make("severe", "Possible anaphylaxis", "danger", anaphylaxis, { source, note: "Emergency: intramuscular adrenaline now." });
  if (met === 1) return make("moderate", "Allergic reaction needing review", "warning", anaphylaxis, { source, note: "Observe; antihistamine; return at once if breathing or swallowing becomes difficult." });
  return make("mild", "Allergic rhinitis", "ok", anaphylaxis, { source, note: "Antihistamine and/or intranasal steroid; avoid triggers." });
}

const ASSESSORS = {
  asthma,
  peptic_ulcer: pepticUlcer,
  migraine,
  influenza,
  allergy,
  dengue,
  malaria,
  typhoid,
  tuberculosis,
  pneumonia,
  viral_hepatitis: viralHepatitis,
  uti,
  gastroenteritis,
  common_cold: commonCold,
};

/**
 * @param {string} disease model disease id
 * @param {object} context
 * @param {string[]} context.symptoms symptom ids the model read as present
 * @param {string[]} context.dangerSigns ticked danger-sign ids
 * @param {object|null} context.vitals merged vital signs
 * @param {object[]} context.labs lab results (testCode, value, unit, flag), newest first
 * @param {number|null} context.age
 * @param {string|null} context.gender
 * @param {string|null} context.chronic chronic conditions text
 * @param {number|null} context.daysOfIllness
 */
function assessSeverity(disease, context) {
  const assess = ASSESSORS[disease];
  if (!assess) return null;
  const symptoms = new Set(context.symptoms || []);
  const signs = new Set((context.dangerSigns || []).filter((s) => DANGER_SIGN_IDS.includes(s)));
  const result = assess({
    has: (id) => symptoms.has(id),
    sign: (id) => signs.has(id),
    vitals: context.vitals || null,
    labs: context.labs || [],
    age: num(context.age),
    gender: context.gender || null,
    chronic: context.chronic || "",
    days: num(context.daysOfIllness),
  });
  // what could not be checked because the value was not entered
  const unchecked = result.criteria.filter((x) => x.met === null).map((x) => x.text);
  return { ...result, notChecked: [...new Set([...(result.notChecked || []), ...unchecked])] };
}

module.exports = { assessSeverity, DANGER_SIGNS, DANGER_SIGN_IDS };
