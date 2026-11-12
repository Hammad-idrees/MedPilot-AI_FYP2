/**
 * Lab patterns that suggest follow-up tests.
 *
 * Each rule looks at a patient's newest result for each test (already flagged against age- and sex-specific
 * ranges when it was entered) and, when its pattern fits, says which tests usually come next and why.
 * These are prompts for the clinician, never diagnoses or orders. Like the treatment guidelines, the content
 * is curated from the cited sources and has not been reviewed by a clinician.
 *
 *   ctx.low(code), ctx.high(code)     the newest result is below / above its range (critical included)
 *   ctx.value(code), ctx.ratio(code)  the value, and value divided by the upper limit of normal
 *   ctx.has(code)                     there is a result for the test
 *   ctx.near(a, b)                    both results exist and were reported within 14 days of each other, so a
 *                                     rule that pairs them (haemoglobin with MCV) never mixes samples from
 *                                     different times
 * Any pattern with a critical-flagged finding is made urgent by utils/labInterpretation.js, whatever the
 * rule's own urgency says.
 * `when` returns the test codes that triggered the rule, or null/[] when the pattern does not fit.
 */

const urgent = "urgent";
const soon = "soon";
const routine = "routine";

// ADA diagnostic thresholds. A random glucose of 200 only counts with symptoms, which a lab result cannot show,
// so it is reported as in range and the suggested tests ask for confirmation.
const inDiabetesRange = (c, code) =>
  (code === "GLU_F" && c.value(code) >= 126) || (code === "HBA1C" && c.value(code) >= 6.5) || (code === "GLU_R" && c.value(code) >= 200);
const inPrediabetesRange = (c, code) =>
  (code === "GLU_F" && c.value(code) >= 100 && c.value(code) < 126) || (code === "HBA1C" && c.value(code) >= 5.7 && c.value(code) < 6.5);

const RULES = [
  // ---- haematology -------------------------------------------------------------------------------
  {
    id: "anaemia-microcytic",
    title: "Low haemoglobin with small red cells (microcytic anaemia)",
    urgency: soon,
    when: (c) => (c.low("HB") && c.near("HB", "MCV") && c.low("MCV") ? ["HB", "MCV"] : null),
    suggestedTests: [
      "Ferritin, serum iron, transferrin saturation and TIBC",
      "Peripheral blood film",
      "Haemoglobin electrophoresis if ferritin is normal (thalassaemia trait is common in Pakistan). Iron deficiency lowers HbA2 and can hide beta-thalassaemia trait, so repeat it after iron is replaced; it does not detect alpha-thalassaemia trait",
      "Stool for occult blood; consider coeliac serology and GI evaluation in men and postmenopausal women",
    ],
    rationale: "Iron deficiency is the commonest cause; thalassaemia trait and chronic disease are the main alternatives. Iron deficiency in an adult man or postmenopausal woman needs a source looked for.",
    basis: "WHO anaemia guidance; BSG iron deficiency anaemia guideline 2021",
  },
  {
    id: "anaemia-macrocytic",
    title: "Low haemoglobin with large red cells (macrocytic anaemia)",
    urgency: soon,
    when: (c) => (c.low("HB") && c.near("HB", "MCV") && c.high("MCV") ? ["HB", "MCV"] : null),
    suggestedTests: ["Vitamin B12 and folate", "TSH", "Liver function tests", "Reticulocyte count and blood film", "Review alcohol intake and drugs (methotrexate, metformin, anticonvulsants)"],
    rationale: "B12 or folate deficiency, alcohol, liver disease and hypothyroidism are the usual causes; a blood film can show myelodysplasia.",
    basis: "BSH guideline on cobalamin and folate disorders 2014",
  },
  {
    id: "anaemia-normocytic",
    title: "Low haemoglobin with normal-sized red cells (normocytic anaemia)",
    urgency: soon,
    when: (c) => (c.low("HB") && c.near("HB", "MCV") && !c.low("MCV") && !c.high("MCV") ? ["HB", "MCV"] : null),
    suggestedTests: ["Reticulocyte count", "Ferritin (early iron deficiency can still look normocytic)", "Creatinine and eGFR", "CRP or ESR", "Blood film"],
    rationale: "Chronic disease or inflammation, kidney disease, early iron deficiency, blood loss or haemolysis.",
    basis: "WHO anaemia guidance",
  },
  {
    id: "anaemia-no-indices",
    title: "Low haemoglobin without red-cell indices from the same time",
    urgency: soon,
    when: (c) => (c.low("HB") && !c.near("HB", "MCV") ? ["HB"] : null),
    suggestedTests: ["Full blood count with red-cell indices (MCV)", "Ferritin", "Reticulocyte count"],
    rationale: "The size of the red cells is what separates the causes of anaemia, so the indices are the next step.",
    basis: "WHO anaemia guidance",
  },
  {
    id: "erythrocytosis",
    title: "High haemoglobin or haematocrit",
    urgency: routine,
    when: (c) => (c.high("HB") || c.high("HCT") ? ["HB", "HCT"].filter((x) => c.high(x)) : null),
    suggestedTests: ["Repeat after rehydration", "Oxygen saturation", "Smoking and sleep apnoea history", "Erythropoietin level; JAK2 mutation if it persists"],
    rationale: "Dehydration, smoking, lung disease and sleep apnoea are common; polycythaemia vera is the cause not to miss.",
    basis: "BSH guideline on investigation of erythrocytosis 2005",
  },
  {
    id: "leukocytosis",
    title: "Raised white blood cell count",
    urgency: routine,
    when: (c) => (c.high("WBC") ? ["WBC"] : null),
    suggestedTests: ["Differential count and blood film", "CRP", "Look for a source of infection or inflammation; blood cultures if febrile", "Review steroids and smoking"],
    rationale: "Infection, inflammation, steroids and smoking are common. A very high count, or immature cells on the film, needs urgent haematology advice.",
    basis: "Standard haematology practice",
  },
  {
    id: "leukopenia",
    title: "Low white blood cell count",
    urgency: soon,
    when: (c) => (c.low("WBC") ? ["WBC"] : null),
    suggestedTests: ["Differential count and blood film", "Vitamin B12 and folate", "Review drugs (chemotherapy, antithyroid, clozapine, antibiotics)", "HIV and hepatitis serology if at risk"],
    rationale: "Drugs, viral infection and nutritional deficiency are common; a low neutrophil count with fever is an emergency.",
    basis: "Standard haematology practice",
  },
  {
    id: "thrombocytopenia",
    title: "Low platelet count",
    urgency: soon,
    when: (c) => (c.low("PLT") ? ["PLT"] : null),
    suggestedTests: ["Repeat in a citrate tube to exclude clumping", "Blood film", "Liver function tests and hepatitis B and C, HIV serology", "Vitamin B12 and folate", "If febrile: dengue NS1 or IgM and a malaria smear or rapid test"],
    rationale: "Clumping in the sample, viral infection (including dengue), liver disease and drugs are common. A count under 50, or any bleeding, needs same-day advice.",
    basis: "ASH immune thrombocytopenia guideline 2019",
  },
  {
    id: "thrombocytosis",
    title: "High platelet count",
    urgency: routine,
    when: (c) => (c.high("PLT") ? ["PLT"] : null),
    suggestedTests: ["Ferritin (iron deficiency raises platelets)", "CRP or ESR", "Repeat in 2-4 weeks; JAK2 testing if persistent without a cause"],
    rationale: "Reactive causes (iron deficiency, infection, inflammation) are far commoner than a primary marrow disorder.",
    basis: "BSH guideline on thrombocytosis 2010",
  },

  // ---- liver -------------------------------------------------------------------------------------
  {
    id: "hepatocellular",
    title: "Raised liver enzymes (ALT or AST)",
    urgency: (c) => (c.ratio("ALT") >= 10 || c.ratio("AST") >= 10 ? urgent : soon),
    when: (c) => (c.high("ALT") || c.high("AST") ? ["ALT", "AST"].filter((x) => c.high(x)) : null),
    suggestedTests: [
      "Hepatitis B surface antigen and hepatitis C antibody (common in Pakistan)",
      "Liver ultrasound",
      "Fasting glucose and lipids (fatty liver is the commonest cause)",
      "INR and albumin to judge liver function",
      "Review alcohol, paracetamol, herbal remedies and prescribed drugs",
    ],
    rationale: "Viral hepatitis and fatty liver disease are the main causes locally. An ALT above ten times the upper limit, jaundice or a raised INR needs urgent assessment.",
    basis: "ACG clinical guideline on abnormal liver chemistries 2017",
  },
  {
    id: "cholestatic",
    title: "Raised alkaline phosphatase or bilirubin",
    urgency: soon,
    when: (c) => (c.high("ALP") || c.high("BILT") ? ["ALP", "BILT"].filter((x) => c.high(x)) : null),
    suggestedTests: ["GGT (to confirm a liver rather than bone source)", "Liver and biliary ultrasound", "Fractionated bilirubin", "Antimitochondrial antibody in women with a raised ALP"],
    rationale: "Biliary obstruction (stones, tumour), drugs and primary biliary cholangitis; bone disease raises ALP without raising GGT.",
    basis: "ACG clinical guideline on abnormal liver chemistries 2017",
  },
  {
    id: "low-albumin",
    title: "Low albumin",
    urgency: routine,
    when: (c) => (c.low("ALB") ? ["ALB"] : null),
    suggestedTests: ["Urine protein or albumin-to-creatinine ratio (nephrotic syndrome)", "Liver function tests and INR", "Nutritional assessment", "CRP (albumin falls in acute illness)"],
    rationale: "Liver disease, protein loss through the kidneys or gut, malnutrition and acute illness.",
    basis: "Standard clinical practice",
  },

  // ---- kidney and electrolytes -------------------------------------------------------------------
  {
    id: "raised-creatinine",
    title: "Raised creatinine",
    urgency: soon,
    when: (c) => (c.high("CREAT") || c.high("BUN") ? ["CREAT", "BUN"].filter((x) => c.high(x)) : null),
    suggestedTests: ["Repeat creatinine within 1-2 weeks (sooner if unwell) to separate acute from chronic change", "Urine albumin-to-creatinine ratio and urinalysis", "Renal ultrasound", "Blood pressure and review of nephrotoxic drugs (NSAIDs, ACE inhibitors, contrast)", "Potassium and an ECG if potassium is high"],
    rationale: "CKD needs a reduced eGFR or kidney damage for three months, so a repeat is essential. Acute rises, especially with a high potassium, are urgent.",
    basis: "KDIGO CKD guideline 2024; KDIGO acute kidney injury guideline 2012",
  },
  {
    id: "hyperkalaemia",
    title: "High potassium",
    urgency: (c) => (c.value("K") >= 6.0 ? urgent : soon),
    when: (c) => (c.high("K") ? ["K"] : null),
    suggestedTests: ["Repeat the sample (haemolysis commonly gives a falsely high result)", "ECG", "Creatinine and eGFR", "Review ACE inhibitors, ARBs, spironolactone, NSAIDs, trimethoprim and potassium supplements"],
    rationale: "A true potassium of 6.0 mmol/L or more, or any ECG change, needs same-day treatment.",
    basis: "UK Kidney Association hyperkalaemia guideline 2020",
  },
  {
    id: "hypokalaemia",
    title: "Low potassium",
    urgency: (c) => (c.value("K") < 3.0 ? urgent : soon),
    when: (c) => (c.low("K") ? ["K"] : null),
    suggestedTests: ["Magnesium (low magnesium makes hypokalaemia hard to correct)", "Review diuretics, laxatives and gastrointestinal losses", "ECG if potassium is under 3.0 mmol/L or there are palpitations"],
    rationale: "Diuretics and gut losses are the usual causes; low potassium causes arrhythmias.",
    basis: "Standard clinical practice",
  },
  {
    id: "hyponatraemia",
    title: "Low sodium",
    urgency: (c) => (c.value("NA") < 125 ? urgent : soon),
    when: (c) => (c.low("NA") ? ["NA"] : null),
    suggestedTests: ["Serum glucose (high glucose pulls water out of cells and lowers sodium)", "Serum osmolality", "Urine osmolality and urine sodium", "TSH and morning cortisol", "Assess fluid status; review diuretics, SSRIs, carbamazepine"],
    rationale: "Thiazides, SIADH, heart, liver and kidney failure. Under 125 mmol/L, or any neurological symptom, needs urgent care.",
    basis: "European guideline on hyponatraemia 2014",
  },
  {
    id: "hypernatraemia",
    title: "High sodium",
    urgency: soon,
    when: (c) => (c.high("NA") ? ["NA"] : null),
    suggestedTests: ["Assess hydration and fluid intake", "Urine osmolality", "Glucose and creatinine"],
    rationale: "Usually water loss with too little intake; diabetes insipidus and osmotic diuresis are the alternatives.",
    basis: "Standard clinical practice",
  },
  {
    id: "hypercalcaemia",
    title: "High calcium",
    urgency: (c) => (c.value("CA") >= 14 ? urgent : soon),
    when: (c) => (c.high("CA") ? ["CA"] : null),
    suggestedTests: ["Albumin-corrected calcium", "Parathyroid hormone", "Vitamin D, phosphate and creatinine", "Review calcium, vitamin D and thiazide use"],
    rationale: "Primary hyperparathyroidism and malignancy account for most cases; a raised PTH points to the former.",
    basis: "Endocrine Society guidance on hypercalcaemia",
  },
  {
    id: "hypocalcaemia",
    title: "Low calcium",
    urgency: soon,
    when: (c) => (c.low("CA") ? ["CA"] : null),
    suggestedTests: ["Albumin-corrected calcium (low albumin lowers total calcium)", "Parathyroid hormone", "Vitamin D, magnesium and phosphate", "Creatinine"],
    rationale: "Vitamin D deficiency is very common in South Asia; hypoparathyroidism, low magnesium and kidney disease are the alternatives.",
    basis: "Standard clinical practice",
  },

  // ---- endocrine and metabolic -------------------------------------------------------------------
  {
    id: "high-tsh",
    title: "Raised TSH",
    urgency: routine,
    when: (c) => (c.high("TSH") ? ["TSH"] : null),
    suggestedTests: ["Free T4", "Anti-thyroid peroxidase antibodies", "Repeat TSH and free T4 in 6-12 weeks before treating a mildly raised TSH"],
    rationale: "A raised TSH with a low free T4 is overt hypothyroidism; with a normal free T4 it is subclinical and often resolves.",
    basis: "ATA/AACE guideline on hypothyroidism 2012; ETA subclinical hypothyroidism guideline 2013",
  },
  {
    id: "low-tsh",
    title: "Low TSH",
    urgency: soon,
    when: (c) => (c.low("TSH") ? ["TSH"] : null),
    suggestedTests: ["Free T4 and free T3", "TSH receptor antibodies and anti-TPO", "ECG if palpitations or atrial fibrillation are suspected", "Review amiodarone, thyroxine dose and biotin supplements"],
    rationale: "Graves disease, toxic nodules and excess thyroxine are the usual causes.",
    basis: "ATA hyperthyroidism guideline 2016",
  },
  {
    id: "diabetes-range",
    title: "Glucose or HbA1c in the diabetes range",
    urgency: soon,
    // the diagnostic thresholds themselves, not "above the reference range": prediabetes is also above it
    when: (c) => {
      const codes = ["GLU_F", "GLU_R", "HBA1C"].filter((x) => inDiabetesRange(c, x));
      return codes.length ? codes : null;
    },
    suggestedTests: [
      "Confirm with a repeat HbA1c or fasting glucose on a separate day (not needed if symptomatic with a random glucose of 200 mg/dL or more)",
      "Urine albumin-to-creatinine ratio, creatinine and eGFR",
      "Lipid profile and blood pressure",
      "Retinal screening and foot examination",
    ],
    rationale: "A single raised value is not diagnostic unless the patient has classic symptoms. A diagnosis opens a screen for complications.",
    basis: "ADA Standards of Care 2024",
  },
  {
    id: "prediabetes-range",
    title: "Glucose or HbA1c in the prediabetes range",
    urgency: routine,
    when: (c) => {
      if (["GLU_F", "GLU_R", "HBA1C"].some((x) => inDiabetesRange(c, x))) return null; // the diabetes rule covers it
      const codes = ["GLU_F", "HBA1C"].filter((x) => inPrediabetesRange(c, x));
      return codes.length ? codes : null;
    },
    suggestedTests: [
      "Repeat HbA1c or fasting glucose within a year (sooner with risk factors)",
      "Lipid profile and blood pressure",
      "Lifestyle programme: weight loss of 5-7% and 150 minutes of activity a week",
    ],
    rationale: "Fasting glucose of 100-125 mg/dL or HbA1c of 5.7-6.4% raises the risk of diabetes and cardiovascular disease but is not diabetes.",
    basis: "ADA Standards of Care 2024",
  },
  {
    id: "hypoglycaemia",
    title: "Low glucose",
    urgency: (c) => (["GLU_F", "GLU_R"].some((x) => c.value(x) < 54) ? urgent : soon),
    when: (c) => {
      const codes = ["GLU_F", "GLU_R"].filter((x) => c.value(x) < 70);
      return codes.length ? codes : null;
    },
    suggestedTests: [
      "Confirm with a capillary or plasma glucose and ask about symptoms (sweating, tremor, confusion)",
      "Review insulin, sulfonylureas, alcohol, missed meals, fasting and kidney or liver disease",
      "If there is no drug explanation: glucose, insulin, C-peptide and ketones during an episode, and a morning cortisol",
    ],
    rationale: "Under 70 mg/dL is hypoglycaemia; under 54 is clinically significant and needs treatment now. Drugs are the commonest cause.",
    basis: "ADA Standards of Care 2024",
  },
  {
    id: "lipids-high",
    title: "Raised cholesterol or triglycerides",
    urgency: (c) => (c.value("TG") >= 500 ? urgent : routine),
    when: (c) => {
      const codes = ["CHOL", "LDL", "TG"].filter((x) => c.high(x));
      return codes.length ? codes : null;
    },
    suggestedTests: ["Rule out secondary causes: TSH, fasting glucose or HbA1c, liver function tests, creatinine and urine protein", "Repeat a fasting sample if triglycerides are very high", "Cardiovascular risk estimate (see the calculators)"],
    rationale: "Hypothyroidism, diabetes, kidney and liver disease can all raise lipids. Triglycerides of 500 mg/dL or more carry a risk of pancreatitis.",
    basis: "2018 AHA/ACC cholesterol guideline",
  },
  {
    id: "high-uric-acid",
    title: "Raised uric acid",
    urgency: routine,
    when: (c) => (c.high("URIC") ? ["URIC"] : null),
    suggestedTests: ["Creatinine and eGFR", "Lipids and glucose (often part of metabolic syndrome)", "Review diuretics and aspirin", "Joint aspiration for crystals if there is an acute swollen joint"],
    rationale: "A raised level alone does not need treatment; it matters with gout, kidney stones or kidney disease.",
    basis: "ACR gout guideline 2020",
  },

  // ---- inflammation, cardiac, coagulation -------------------------------------------------------
  {
    id: "inflammation",
    title: "Raised inflammatory markers",
    urgency: (c) => (c.value("CRP") >= 100 ? soon : routine),
    when: (c) => (c.high("CRP") || c.high("ESR") ? ["CRP", "ESR"].filter((x) => c.high(x)) : null),
    suggestedTests: ["Full blood count with differential", "Look for a source: chest X-ray, urinalysis, cultures if febrile", "Consider tuberculosis if prolonged symptoms (cough, fever, weight loss, night sweats)", "Repeat in 1-2 weeks to see the trend"],
    rationale: "Non-specific. A CRP above 100 mg/L with fever suggests bacterial infection; a persistently raised ESR with weight loss needs a wider search.",
    basis: "Standard clinical practice",
  },
  {
    id: "troponin",
    title: "Raised troponin",
    urgency: urgent,
    when: (c) => (c.high("TROP") ? ["TROP"] : null),
    suggestedTests: ["12-lead ECG now", "Repeat troponin after 1-3 hours", "Urgent cardiology or emergency assessment", "Creatinine (kidney disease raises troponin)"],
    rationale: "A rising or falling troponin with symptoms suggests myocardial injury and is time-critical; other causes include myocarditis, pulmonary embolism, sepsis and kidney disease.",
    basis: "Fourth Universal Definition of Myocardial Infarction 2018",
  },
  {
    id: "raised-inr",
    title: "Raised INR",
    urgency: (c) => (c.value("INR") >= 4.5 ? urgent : soon),
    when: (c) => (c.high("INR") ? ["INR"] : null),
    suggestedTests: [
      "Assess for bleeding",
      "If on warfarin: review the dose, missed or extra doses and new interacting drugs (antibiotics, antifungals, amiodarone), and compare with the target INR (usually 2-3)",
      "If not on an anticoagulant: liver function tests, vitamin K deficiency (malnutrition, malabsorption, antibiotics) and DIC (platelets, fibrinogen, D-dimer)",
      "Repeat INR in 24-72 hours after a dose change",
    ],
    rationale: "A raised INR is expected and intended in a patient on warfarin within target; it matters when above target or when the patient is not anticoagulated. An INR of 4.5 or more, or any bleeding, needs same-day advice on reversal.",
    basis: "BSH guideline on warfarin management 2011",
  },

  // ---- added with the extended test list: haematinics, vitamins, clotting, pancreas, muscle, urine ------
  {
    id: "low-ferritin",
    title: "Low ferritin (iron deficiency)",
    urgency: (c) => (c.low("HB") ? soon : routine),
    when: (c) => (c.low("FERR") ? ["FERR", ...(c.low("HB") ? ["HB"] : [])] : null),
    suggestedTests: [
      "Full blood count with MCV if not recent",
      "Look for the source: menstrual history, diet, stool for occult blood, coeliac serology",
      "Men and postmenopausal women: gastrointestinal evaluation (endoscopy) for blood loss",
      "Check the response to oral iron with a haemoglobin at 2-4 weeks",
    ],
    rationale: "A low ferritin is diagnostic of iron deficiency, with or without anaemia. A normal ferritin does not rule it out during inflammation (ferritin rises with infection, liver disease and cancer).",
    basis: "BSG iron deficiency anaemia guideline 2021; WHO guideline on ferritin 2020",
  },
  {
    id: "low-b12",
    title: "Low vitamin B12",
    urgency: (c) => (c.low("HB") || c.high("MCV") ? soon : routine),
    when: (c) => (c.low("B12") ? ["B12", ...["HB", "MCV"].filter((x) => c.low(x) || c.high(x))] : null),
    suggestedTests: [
      "Full blood count and blood film (macrocytosis, hypersegmented neutrophils)",
      "Intrinsic factor antibodies (pernicious anaemia)",
      "Review metformin and proton pump inhibitors, which lower B12, and diet (strict vegetarian)",
      "Neurological examination: numbness, unsteadiness or memory change need prompt replacement",
    ],
    rationale: "B12 deficiency causes anaemia and nerve damage that can become permanent. Long-term metformin is a common cause in diabetic patients.",
    basis: "BSH guideline on cobalamin and folate disorders 2014",
  },
  {
    id: "low-folate",
    title: "Low folate",
    urgency: routine,
    when: (c) => (c.low("FOLATE") ? ["FOLATE"] : null),
    suggestedTests: ["Vitamin B12 (treat B12 deficiency first if both are low)", "Full blood count with MCV", "Review diet, alcohol, pregnancy plans and drugs (methotrexate, anticonvulsants)"],
    rationale: "Folate deficiency causes macrocytic anaemia; folate must not be given alone when B12 is also low, as it can worsen nerve damage.",
    basis: "BSH guideline on cobalamin and folate disorders 2014",
  },
  {
    id: "low-vitamin-d",
    title: "Low vitamin D",
    urgency: routine,
    when: (c) => (c.low("VITD") ? ["VITD"] : null),
    suggestedTests: ["Calcium, phosphate and alkaline phosphatase (osteomalacia)", "Parathyroid hormone if calcium is abnormal", "Repeat after 3 months of replacement"],
    rationale: "Under 20 ng/mL is deficiency and 20-29 insufficiency. It is very common in Pakistan; bone pain, muscle weakness or a raised alkaline phosphatase suggest osteomalacia.",
    basis: "Endocrine Society clinical practice guideline on vitamin D 2011",
  },
  {
    id: "prolonged-clotting",
    title: "Prolonged clotting time (PT or APTT)",
    urgency: (c) => (c.value("APTT") >= 70 || c.value("PT") >= 30 ? urgent : soon),
    when: (c) => {
      const codes = ["PT", "APTT"].filter((x) => c.high(x));
      return codes.length ? codes : null;
    },
    suggestedTests: [
      "Assess for bleeding; review anticoagulants (warfarin raises PT, heparin raises APTT)",
      "Liver function tests and vitamin K status",
      "Platelets, fibrinogen and D-dimer if the patient is unwell (DIC)",
      "Mixing study if the cause is unclear (factor deficiency or inhibitor)",
    ],
    rationale: "A prolonged PT points to warfarin, liver disease or vitamin K deficiency; a prolonged APTT to heparin, haemophilia or lupus anticoagulant. In an unwell patient, DIC must be excluded.",
    basis: "BSH guideline on the investigation of a prolonged APTT 2014",
  },
  {
    id: "raised-d-dimer",
    title: "Raised D-dimer",
    urgency: soon,
    when: (c) => (c.high("DDIMER") ? ["DDIMER"] : null),
    suggestedTests: [
      "Clinical probability of venous thromboembolism (Wells score)",
      "Compression ultrasound of the leg for suspected DVT; CT pulmonary angiography for suspected pulmonary embolism",
      "Consider other causes: infection, recent surgery, pregnancy, cancer, DIC",
    ],
    rationale: "A raised D-dimer is sensitive but not specific: it rules out clot only when normal and the clinical probability is low. Raised values need clinical assessment, not treatment on their own.",
    basis: "NICE guideline NG158: Venous thromboembolic diseases 2020",
  },
  {
    id: "raised-pancreatic-enzymes",
    title: "Raised pancreatic enzymes",
    urgency: (c) => (c.ratio("LIPASE") >= 3 || c.ratio("AMYL") >= 3 ? urgent : routine),
    when: (c) => {
      const codes = ["LIPASE", "AMYL"].filter((x) => c.high(x));
      return codes.length ? codes : null;
    },
    suggestedTests: [
      "With upper abdominal pain: treat as possible acute pancreatitis (lipase or amylase over 3 times normal supports it)",
      "Abdominal ultrasound for gallstones; triglycerides and calcium",
      "Full blood count, creatinine and CRP for severity",
    ],
    rationale: "Lipase or amylase over 3 times the upper limit with typical pain diagnoses acute pancreatitis; smaller rises occur with kidney disease and other abdominal conditions.",
    basis: "ACG Guideline: Management of Acute Pancreatitis 2024",
  },
  {
    id: "raised-ck",
    title: "Raised creatine kinase",
    urgency: (c) => (c.ratio("CK") >= 5 ? urgent : routine),
    when: (c) => (c.high("CK") ? ["CK"] : null),
    suggestedTests: [
      "Creatinine, potassium and urine dipstick for blood (rhabdomyolysis)",
      "Review statins and recent exercise, injury or seizures",
      "TSH (hypothyroidism raises CK)",
      "Repeat after 1 week without strenuous exercise if mildly raised",
    ],
    rationale: "A CK over 5 times normal suggests significant muscle damage and risks kidney injury; mild rises are common after exercise or with statins.",
    basis: "National Lipid Association statin safety task force 2014",
  },
  {
    id: "low-magnesium",
    title: "Low magnesium",
    urgency: (c) => (c.value("MG") < 1.2 ? urgent : soon),
    when: (c) => (c.low("MG") ? ["MG"] : null),
    suggestedTests: ["Potassium and calcium (low magnesium makes both hard to correct)", "ECG if severe", "Review proton pump inhibitors, diuretics, alcohol and diarrhoea"],
    rationale: "Low magnesium causes arrhythmias and resistant low potassium and calcium. Long-term PPIs and diuretics are common causes.",
    basis: "Standard clinical practice",
  },
  {
    id: "low-bicarbonate",
    title: "Low bicarbonate (metabolic acidosis)",
    urgency: (c) => (c.value("HCO3") < 15 ? urgent : soon),
    when: (c) => (c.low("HCO3") ? ["HCO3"] : null),
    suggestedTests: ["Anion gap from sodium, chloride and bicarbonate", "Glucose and ketones (diabetic ketoacidosis), lactate, creatinine", "Blood gas if the patient is unwell"],
    rationale: "Diabetic ketoacidosis, kidney failure, sepsis (lactate) and severe diarrhoea are the common causes; metformin can rarely cause lactic acidosis.",
    basis: "Standard clinical practice",
  },
  {
    id: "albuminuria",
    title: "Albumin in the urine (raised urine albumin-to-creatinine ratio)",
    urgency: routine,
    when: (c) => (c.high("UACR") ? ["UACR"] : null),
    suggestedTests: ["Repeat to confirm (2 of 3 samples over 3-6 months)", "Creatinine and eGFR", "Blood pressure and glucose control; consider an ACE inhibitor or ARB and an SGLT2 inhibitor in diabetes"],
    rationale: "Albuminuria is an early sign of kidney damage, especially in diabetes and hypertension, and predicts heart and kidney disease.",
    basis: "KDIGO Clinical Practice Guideline for CKD 2024",
  },
  {
    id: "eosinophilia",
    title: "Raised eosinophils",
    urgency: routine,
    when: (c) => (c.high("EOS") ? ["EOS"] : null),
    suggestedTests: ["Absolute eosinophil count", "Stool for ova and parasites (common in Pakistan)", "Review allergies, asthma, skin disease and new drugs"],
    rationale: "Parasitic infection, allergy and drug reactions are the usual causes; very high or persistent counts need further investigation.",
    basis: "Standard clinical practice",
  },
];

module.exports = { RULES };
