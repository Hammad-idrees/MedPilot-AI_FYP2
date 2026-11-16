/**
 * Curated treatment guidelines for the conditions MedPilot covers.
 *
 * READ BEFORE EDITING OR RELYING ON THIS FILE
 *  - This is a teaching and decision-support data set written from the cited public guidelines. It has NOT been
 *    reviewed or signed off by a clinician. `REVIEW_STATUS` says so and the API repeats it with every plan.
 *    Have a qualified clinician check every regimen, dose and caution before any claim of clinical use.
 *  - Doses are typical adult doses for a patient with normal kidney and liver function. Local formularies,
 *    resistance patterns and licences differ: the clinician decides.
 *  - A drug that is not in data/drugDatabase.js raises no safety flag. An empty safety result means
 *    "nothing known to be wrong", never "proven safe".
 *  - The rule table decides what is shown. No language model is involved.
 *
 * Shape of an entry
 *   id, name, category
 *   aliases   diagnosis wording that maps here (matched as whole words; see utils/treatmentPlan.js)
 *   excludes  words that stop an alias matching ("diabetes" must not match "diabetes insipidus")
 *   appliesTo who the content is written for: { minAge, sex, notPregnant }. Outside it the plan is withheld, not adapted.
 *   regimens  each: id, label, line (first | alternative | add-on), when, drugs[], cautions[]
 *             drug: drugName, dose, route, frequency, duration, note   (dose and frequency are parsed by the
 *             safety check, so keep them in the form "500 mg" / "Twice daily"; the whole course must be
 *             expressible in these fields, never only in the note)
 *   nonDrug, monitoring, redFlags, followUp, relatedCalculators, sources[]
 */

const REVIEW_STATUS = {
  reviewed: false,
  label: "Draft: not yet reviewed by a clinician",
  message:
    "Curated from the cited guidelines for teaching and decision support. It has not been clinically reviewed. " +
    "Check doses, local resistance and your formulary before prescribing.",
};

const GUIDELINES = [
  {
    id: "type2-diabetes",
    name: "Type 2 diabetes mellitus",
    category: "Endocrine",
    aliases: ["type 2 diabetes", "type ii diabetes", "t2dm", "diabetes mellitus type 2", "diabetes mellitus", "niddm", "adult onset diabetes"],
    excludes: [
      "insipidus", "gestational", "pregnancy", "type 1", "type i diabetes", "t1dm", "iddm", "insulin dependent", "juvenile", "lada",
      "ketoacidosis", "dka", "hyperosmolar", "hhs", "hypoglycaemia", "hypoglycemia", "neonatal", "steroid induced",
    ],
    appliesTo: { minAge: 18, notPregnant: true },
    summary: "Lifestyle change plus metformin first, with early addition of a second agent chosen for the patient's heart, kidney and weight profile.",
    nonDrug: [
      "Structured diabetes education and dietary review; aim for 5-10% weight loss if overweight",
      "At least 150 minutes of moderate activity a week, with resistance exercise twice a week",
      "Stop smoking; limit refined carbohydrate and sugary drinks",
    ],
    regimens: [
      {
        id: "metformin-first-line",
        label: "Metformin",
        line: "first",
        when: "First-line for most adults with eGFR of 45 or more and no contraindication.",
        drugs: [
          { drugName: "Metformin", dose: "500 mg", route: "Oral", frequency: "Twice daily", duration: "Long-term / Ongoing", note: "Start 500 mg once daily with a meal and increase over 2-4 weeks to 500-1000 mg twice daily (maximum 2000 mg/day) to limit stomach upset." },
        ],
        cautions: [
          "Do not start if eGFR is under 30. Review the dose if eGFR is 30-45.",
          "Stop temporarily during acute illness with dehydration, and around iodinated contrast.",
          "Long-term use can lower vitamin B12: check periodically.",
        ],
      },
      {
        id: "sglt2-add-on",
        label: "SGLT2 inhibitor (add-on)",
        line: "add-on",
        when: "Add (or use first if metformin is not suitable) for established cardiovascular disease, heart failure or chronic kidney disease, regardless of HbA1c.",
        drugs: [
          { drugName: "Empagliflozin", dose: "10 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Dapagliflozin 10 mg once daily is an equivalent alternative." },
        ],
        cautions: [
          "Genital fungal infections are common; counsel on hygiene.",
          "Risk of euglycaemic ketoacidosis: stop when acutely unwell, fasting or before surgery.",
          "Glucose-lowering effect falls as eGFR falls; do not start empagliflozin below an eGFR of 20 (dapagliflozin below 25). Check eGFR before starting and during treatment.",
          "During Ramadan or other prolonged fasting, review the dose and timing beforehand: dehydration and ketoacidosis risk (IDF-DAR 2021).",
        ],
      },
      {
        id: "sulfonylurea-alternative",
        label: "Sulfonylurea (where cost limits other options)",
        line: "alternative",
        when: "Alternative second agent when newer drugs are unavailable or unaffordable.",
        drugs: [
          { drugName: "Gliclazide MR", dose: "30 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Modified-release; titrate to 120 mg once daily." },
        ],
        cautions: [
          "Hypoglycaemia and weight gain; avoid in frail older adults and those with erratic meals.",
          "Reduce the dose in renal impairment.",
          "Fasting (Ramadan) raises the risk of hypoglycaemia: review the dose or choose another agent first.",
        ],
      },
    ],
    monitoring: [
      "HbA1c every 3 months until at target, then every 6 months (individualised target, commonly under 7%)",
      "Blood pressure, lipids, urine albumin-to-creatinine ratio and eGFR at least yearly",
      "Annual retinal screening and foot examination",
    ],
    redFlags: [
      "Vomiting, abdominal pain, rapid breathing or drowsiness: check ketones and glucose urgently (ketoacidosis).",
      "Glucose above 600 mg/dL, or confusion with marked dehydration: hyperosmolar state, emergency care.",
      "Sweating, tremor, palpitations, confusion or glucose under 70 mg/dL (especially on a sulfonylurea): treat the hypoglycaemia first, then review the regimen.",
    ],
    followUp: { interval: "3 months", note: "Review HbA1c, tolerability and adherence." },
    relatedCalculators: ["egfr", "bmi", "ascvd-10yr"],
    sources: [
      { name: "American Diabetes Association, Standards of Care in Diabetes", year: 2024, url: "https://diabetesjournals.org/care/issue/47/Supplement_1" },
      { name: "WHO guideline on pharmacological treatment of type 2 diabetes (essential medicines)", year: 2023 },
      { name: "IDF-DAR Practical Guidelines: diabetes and Ramadan", year: 2021 },
    ],
  },

  {
    id: "hypertension",
    name: "Hypertension",
    category: "Cardiovascular",
    aliases: ["hypertension", "high blood pressure", "htn", "essential hypertension"],
    excludes: [
      "pulmonary", "portal", "intracranial", "ocular", "intraocular", "pregnancy", "gestational", "pre-eclampsia", "preeclampsia",
      "crisis", "emergency", "urgency", "malignant", "accelerated", "renovascular", "secondary", "resistant", "white coat", "masked",
    ],
    appliesTo: { minAge: 18, notPregnant: true },
    summary: "Confirm with repeated readings, treat to under 130/80 mmHg where tolerated, and start two drugs together when blood pressure is 20/10 mmHg or more above target.",
    nonDrug: [
      "Salt intake under 5 g a day; more fruit, vegetables and potassium-rich food unless kidney disease",
      "Weight loss if overweight, regular aerobic exercise, limit alcohol, stop smoking",
    ],
    regimens: [
      {
        id: "acei-or-arb",
        label: "ACE inhibitor or ARB",
        line: "first",
        when: "First-line, especially with diabetes, chronic kidney disease with albuminuria, or heart failure.",
        drugs: [
          { drugName: "Lisinopril", dose: "10 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Titrate to 20-40 mg. Losartan 50 mg once daily is the alternative if cough develops." },
        ],
        cautions: [
          "Contraindicated in pregnancy and in women planning pregnancy.",
          "Check potassium and creatinine 1-2 weeks after starting or changing the dose.",
          "Never combine an ACE inhibitor with an ARB.",
          "Use with great care if renal artery stenosis is suspected (a sudden creatinine rise after starting is the warning).",
        ],
      },
      {
        id: "ccb",
        label: "Calcium channel blocker",
        line: "first",
        when: "First-line, particularly in older patients or where ACE inhibitors and ARBs are unsuitable.",
        drugs: [
          { drugName: "Amlodipine", dose: "5 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Increase to 10 mg after 2-4 weeks if needed." },
        ],
        cautions: ["Ankle swelling is common and dose-related.", "Use with care in heart failure with reduced ejection fraction (amlodipine is acceptable)."],
      },
      {
        id: "thiazide-like",
        label: "Thiazide-like diuretic",
        line: "first",
        when: "First-line, often combined with an ACE inhibitor or ARB.",
        drugs: [
          { drugName: "Chlorthalidone", dose: "12.5 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Indapamide 1.5 mg modified-release once daily is an alternative." },
        ],
        cautions: ["Check sodium, potassium and uric acid; can worsen gout and glucose control.", "Less effective when eGFR is under 30."],
      },
      {
        id: "dual-start",
        label: "Two-drug start (stage 2 hypertension)",
        line: "first",
        when: "Blood pressure 20/10 mmHg or more above target: start an ACE inhibitor or ARB with a calcium channel blocker, ideally as a single combination tablet.",
        drugs: [
          { drugName: "Lisinopril", dose: "10 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "" },
          { drugName: "Amlodipine", dose: "5 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "" },
        ],
        cautions: ["See the cautions for each drug above.", "Review at 2-4 weeks and titrate."],
      },
    ],
    monitoring: [
      "Home or ambulatory readings to confirm the diagnosis and the response",
      "Recheck blood pressure every 2-4 weeks until at target, then every 3-6 months",
      "Potassium, creatinine and eGFR after starting or changing an ACE inhibitor, ARB or diuretic; annual lipids and glucose",
    ],
    redFlags: [
      "Blood pressure above 180/120 mmHg with chest pain, breathlessness, neurological symptoms, visual change or confusion: emergency care.",
      "Blood pressure above 180/120 mmHg without symptoms: same-day clinical review and repeat measurement.",
      "Sudden severe headache, or hypertension in pregnancy: urgent assessment.",
      "Onset before 30, very severe or resistant hypertension, or low potassium: look for a secondary cause.",
    ],
    followUp: { interval: "4 weeks", note: "Recheck blood pressure and electrolytes." },
    relatedCalculators: ["ascvd-10yr", "egfr"],
    sources: [
      { name: "2017 ACC/AHA Guideline for the Prevention, Detection, Evaluation, and Management of High Blood Pressure in Adults", year: 2017 },
      { name: "ESH Guidelines for the management of arterial hypertension", year: 2023 },
    ],
  },

  {
    id: "dyslipidaemia",
    name: "Dyslipidaemia and cardiovascular prevention",
    category: "Cardiovascular",
    aliases: ["dyslipidaemia", "dyslipidemia", "hyperlipidaemia", "hyperlipidemia", "hypercholesterolaemia", "hypercholesterolemia", "high cholesterol", "raised cholesterol", "elevated ldl"],
    // very high triglycerides need a different approach (fibrate, diet, secondary causes) and familial forms need a specialist
    excludes: ["familial", "homozygous", "heterozygous", "hypertriglyceridaemia", "hypertriglyceridemia", "triglycerides"],
    appliesTo: { minAge: 18, notPregnant: true },
    summary: "Statin intensity follows cardiovascular risk: high-intensity for established disease or LDL of 190 mg/dL or more, moderate-to-high by estimated risk otherwise.",
    nonDrug: ["Mediterranean-style diet, less saturated fat and refined carbohydrate", "Regular aerobic exercise, weight loss, stop smoking, limit alcohol"],
    regimens: [
      {
        id: "statin-high",
        label: "High-intensity statin",
        line: "first",
        when: "Established cardiovascular disease, LDL 190 mg/dL or more, or very high estimated 10-year risk.",
        drugs: [
          { drugName: "Atorvastatin", dose: "40 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Increase to 80 mg if the LDL reduction is under 50%. Rosuvastatin 20 mg once daily is an alternative." },
        ],
        cautions: ["Check ALT before starting and if symptoms suggest liver injury.", "Report unexplained muscle pain or weakness; check creatine kinase.", "Avoid in pregnancy."],
      },
      {
        id: "statin-moderate",
        label: "Moderate-intensity statin",
        line: "first",
        when: "Diabetes aged 40-75 (whatever the calculated risk), or intermediate 10-year risk (7.5% to under 20%) after a risk discussion.",
        drugs: [
          { drugName: "Atorvastatin", dose: "20 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Rosuvastatin 10 mg once daily is an alternative." },
        ],
        cautions: ["As above.", "Several drugs raise statin levels (clarithromycin, azole antifungals, amiodarone): the safety check covers the common ones."],
      },
    ],
    monitoring: ["Lipid profile 4-12 weeks after starting, then every 3-12 months", "ALT at baseline; repeat only if clinically indicated"],
    redFlags: [
      "LDL of 190 mg/dL or more, or a strong family history of early heart disease: consider familial hypercholesterolaemia and specialist review.",
      "Triglycerides above 500 mg/dL: risk of pancreatitis; a statin alone is not the treatment, so seek specialist advice.",
    ],
    followUp: { interval: "3 months", note: "Repeat lipids and check adherence." },
    relatedCalculators: ["ascvd-10yr"],
    sources: [{ name: "2018 AHA/ACC Guideline on the Management of Blood Cholesterol", year: 2018 }],
  },

  {
    id: "community-acquired-pneumonia",
    name: "Community-acquired pneumonia (adult, outpatient)",
    category: "Respiratory",
    aliases: ["community acquired pneumonia", "community-acquired pneumonia", "cap", "pneumonia", "lobar pneumonia", "bacterial pneumonia"],
    // "chest infection" and "lower respiratory tract infection" are deliberately not aliases: most are bronchitis and need no antibiotic
    excludes: ["aspiration", "hospital acquired", "hospital-acquired", "ventilator", "pneumocystis", "tuberculosis", "covid", "viral pneumonia", "interstitial", "atypical", "recurrent"],
    appliesTo: { minAge: 18 },
    summary: "Assess severity with CURB-65 first. Mild disease can be treated at home with amoxicillin or doxycycline; comorbidity calls for a broader combination.",
    nonDrug: ["Rest, fluids and paracetamol for fever and pain", "Review at 48 hours; stop smoking", "Consider a repeat chest X-ray at 6 weeks for smokers or patients over 50"],
    regimens: [
      {
        id: "cap-healthy",
        label: "Previously healthy, no comorbidity",
        line: "first",
        when: "No chronic heart, lung, liver or kidney disease, diabetes, alcohol use or immunosuppression, and no recent antibiotics.",
        drugs: [
          { drugName: "Amoxicillin", dose: "1 g", route: "Oral", frequency: "Three times daily", duration: "5 days", note: "Doxycycline 100 mg twice daily is the alternative." },
        ],
        cautions: [
          "Continue until clinically stable; the minimum course is 5 days.",
          "Penicillin allergy: use doxycycline, but not in pregnancy (use a macrolide instead).",
        ],
      },
      {
        id: "cap-comorbid",
        label: "With comorbidity or recent antibiotics",
        line: "first",
        when: "Chronic heart, lung, liver or kidney disease, diabetes, alcohol use, malignancy or antibiotics in the last 3 months.",
        drugs: [
          { drugName: "Amoxicillin-clavulanate", dose: "875 mg", route: "Oral", frequency: "Twice daily", duration: "5 days", note: "Combine with a macrolide or doxycycline." },
          { drugName: "Azithromycin", dose: "500 mg", route: "Oral", frequency: "Once daily", duration: "3 days", note: "A 3-day course (the alternative is 500 mg on day 1, then 250 mg daily for 4 days). Doxycycline 100 mg twice daily can replace it, but not in pregnancy." },
        ],
        cautions: [
          "A respiratory fluoroquinolone alone (levofloxacin 750 mg daily) is an alternative but should be avoided until tuberculosis is excluded: it partly treats TB, hides it and selects resistance, which matters in Pakistan. It also carries tendon and QT risks.",
          "Macrolides prolong the QT interval: check the interaction flags.",
        ],
      },
    ],
    monitoring: ["Clinical review at 48-72 hours: fever, breathing, oral intake", "Oxygen saturation if available; admit if it is below 92%"],
    redFlags: [
      "CURB-65 of 2 or more, oxygen saturation under 92%, confusion, respiratory rate of 30 or more or low blood pressure: hospital assessment.",
      "No improvement at 48-72 hours, haemoptysis, cough for more than 2 weeks, night sweats or weight loss: reassess, image the chest and send sputum for tuberculosis before repeating antibiotics.",
    ],
    followUp: { interval: "48 hours", note: "Phone or in-person review, then at the end of the course." },
    relatedCalculators: ["curb65"],
    sources: [
      { name: "ATS/IDSA Diagnosis and Treatment of Adults with Community-acquired Pneumonia", year: 2019 },
      { name: "BTS Guidelines for the management of community acquired pneumonia in adults", year: 2009 },
    ],
  },

  {
    id: "asthma",
    name: "Asthma (adult, maintenance)",
    category: "Respiratory",
    // "wheezing" is deliberately not an alias: wheeze can also be COPD, heart failure or anaphylaxis
    aliases: ["asthma", "bronchial asthma", "reactive airway disease"],
    excludes: ["cardiac asthma", "acute", "status asthmaticus", "exacerbation", "attack", "life threatening", "near fatal", "occupational", "aspirin"],
    appliesTo: { minAge: 18 },
    summary: "An inhaled corticosteroid is the foundation; relief with a short-acting beta-agonist alone is no longer advised.",
    nonDrug: ["Check inhaler technique and adherence at every visit", "Identify and reduce triggers (smoke, dust, pets, aspirin or beta-blockers if they provoke symptoms)", "Written action plan; yearly influenza vaccination"],
    regimens: [
      {
        id: "asthma-ics-formoterol",
        label: "Low-dose ICS-formoterol as needed (preferred)",
        line: "first",
        when: "Symptoms less than daily, or any adult with mild asthma. The same inhaler relieves symptoms and treats inflammation.",
        drugs: [
          { drugName: "Budesonide-formoterol", dose: "160 mcg", route: "Inhaled", frequency: "As needed (PRN)", duration: "Long-term / Ongoing", note: "One or two inhalations when symptoms occur (delivered dose 160/4.5 mcg). Maximum 12 inhalations in a day." },
        ],
        cautions: ["Do not use a beta-agonist reliever alone.", "Step up to regular low-dose ICS-formoterol if symptoms are frequent."],
      },
      {
        id: "asthma-ics-saba",
        label: "Low-dose inhaled steroid plus salbutamol as needed",
        line: "alternative",
        when: "When ICS-formoterol is unavailable.",
        drugs: [
          { drugName: "Beclometasone", dose: "100 mcg", route: "Inhaled", frequency: "Twice daily", duration: "Long-term / Ongoing", note: "Low-dose ICS; rinse the mouth after use." },
          { drugName: "Salbutamol", dose: "100 mcg", route: "Inhaled", frequency: "As needed (PRN)", duration: "Long-term / Ongoing", note: "Two puffs when symptoms occur." },
        ],
        cautions: ["More than two reliever uses a week means control is poor: review technique and step up."],
      },
    ],
    monitoring: ["Symptom control, reliever use and night waking at every review", "Peak flow or spirometry at diagnosis and yearly"],
    redFlags: ["Cannot complete sentences, silent chest, cyanosis, exhaustion, or peak flow under 50% of best: emergency treatment.", "Use of oral steroids twice in a year signals uncontrolled asthma: specialist review."],
    followUp: { interval: "4-8 weeks", note: "Review control and inhaler technique after any change." },
    relatedCalculators: [],
    sources: [{ name: "Global Initiative for Asthma (GINA) Global Strategy for Asthma Management and Prevention", year: 2024 }],
  },

  {
    id: "copd",
    name: "COPD (stable)",
    category: "Respiratory",
    aliases: ["copd", "chronic obstructive pulmonary disease", "chronic obstructive airway disease", "emphysema", "chronic bronchitis"],
    excludes: ["exacerbation", "acute exacerbation"],
    appliesTo: { minAge: 18 },
    summary: "Stop smoking, then a long-acting bronchodilator; dual bronchodilators when breathlessness limits daily life.",
    nonDrug: ["Smoking cessation is the single most effective intervention", "Pulmonary rehabilitation, annual influenza and pneumococcal vaccination", "Assess for long-term oxygen if resting saturation is 88% or below"],
    regimens: [
      {
        id: "copd-lama",
        label: "Long-acting antimuscarinic (LAMA)",
        line: "first",
        when: "Mild symptoms (mMRC under 2, CAT under 10) and few exacerbations.",
        drugs: [
          { drugName: "Tiotropium", dose: "18 mcg", route: "Inhaled", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Dry-powder capsule inhaled through the device; do not swallow the capsule." },
        ],
        cautions: ["Caution in narrow-angle glaucoma and urinary retention."],
      },
      {
        id: "copd-laba-lama",
        label: "Dual bronchodilator (LABA + LAMA)",
        line: "first",
        when: "Breathlessness that limits daily life (mMRC 2 or more, CAT 10 or more), or symptoms despite a single long-acting bronchodilator.",
        drugs: [
          { drugName: "Tiotropium", dose: "18 mcg", route: "Inhaled", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Fixed-dose LAMA/LABA combination inhalers are preferable where available, for adherence." },
          { drugName: "Formoterol", dose: "12 mcg", route: "Inhaled", frequency: "Twice daily", duration: "Long-term / Ongoing", note: "" },
        ],
        cautions: [
          "Add an inhaled corticosteroid only for frequent exacerbations with blood eosinophils of 300/uL or more (or 100 or more with two exacerbations a year). Inhaled steroids raise the risk of pneumonia.",
          "Avoid a LABA without a LAMA, and avoid an inhaled steroid alone.",
        ],
      },
      {
        id: "copd-saba",
        label: "Short-acting reliever",
        line: "add-on",
        when: "Reliever for breakthrough breathlessness alongside maintenance treatment.",
        drugs: [{ drugName: "Salbutamol", dose: "100 mcg", route: "Inhaled", frequency: "As needed (PRN)", duration: "Long-term / Ongoing", note: "One to two puffs when needed." }],
        cautions: ["Rising reliever use signals poor control or an exacerbation."],
      },
    ],
    monitoring: ["Symptom score (mMRC or CAT) and exacerbations at each review", "Spirometry at diagnosis and at least yearly", "Inhaler technique"],
    redFlags: [
      "Increasing breathlessness, purulent sputum or confusion: exacerbation, needs same-day assessment.",
      "Haemoptysis, weight loss, night sweats or clubbing: investigate for tuberculosis and lung cancer.",
    ],
    followUp: { interval: "3 months", note: "Review symptoms, technique and smoking status." },
    relatedCalculators: [],
    sources: [{ name: "Global Initiative for Chronic Obstructive Lung Disease (GOLD) Report", year: 2024 }],
  },

  {
    id: "uncomplicated-cystitis",
    name: "Uncomplicated cystitis (non-pregnant women)",
    category: "Infection",
    aliases: ["uncomplicated cystitis", "cystitis", "urinary tract infection", "uti", "lower urinary tract infection", "acute cystitis", "bladder infection"],
    excludes: [
      "pyelonephritis", "upper", "febrile", "urosepsis", "sepsis", "complicated", "catheter", "male", "men", "pregnancy", "pregnant",
      "prostatitis", "child", "paediatric", "pediatric", "recurrent", "renal", "kidney", "loin",
    ],
    appliesTo: { minAge: 18, sex: "FEMALE", notPregnant: true },
    summary: "A short course of nitrofurantoin or a single dose of fosfomycin; use trimethoprim-sulfamethoxazole only when a culture supports it.",
    nonDrug: ["Increase fluids; simple analgesia", "Send a urine culture if symptoms persist, recur within 4 weeks, or the patient is in a risk group"],
    regimens: [
      {
        id: "cystitis-nitrofurantoin",
        label: "Nitrofurantoin",
        line: "first",
        when: "First-line when eGFR is 30 or more.",
        drugs: [{ drugName: "Nitrofurantoin", dose: "100 mg", route: "Oral", frequency: "Twice daily", duration: "5 days", note: "Modified-release; take with food." }],
        cautions: [
          "Avoid when eGFR is under 30: it is ineffective and risks toxicity.",
          "Do not use for suspected kidney infection or in late pregnancy.",
          "Haemolysis in G6PD deficiency: ask about it (it is common in Pakistan).",
          "Rare lung and liver reactions with prolonged use.",
        ],
      },
      {
        id: "cystitis-fosfomycin",
        label: "Fosfomycin",
        line: "alternative",
        when: "Single-dose alternative, or when nitrofurantoin is unsuitable.",
        drugs: [{ drugName: "Fosfomycin", dose: "3 g", route: "Oral", frequency: "Once daily", duration: "1 day", note: "Single sachet dissolved in water, taken on an empty stomach." }],
        cautions: ["Slightly lower cure rates than other options in some studies."],
      },
      {
        id: "cystitis-tmp-smx",
        label: "Trimethoprim-sulfamethoxazole (culture-guided only)",
        line: "alternative",
        when: "Only when a culture shows susceptibility, or local resistance is known to be under about 20% and there has been no recent use. Resistance in Pakistan is usually well above that, so do not use it empirically.",
        drugs: [{ drugName: "Trimethoprim-sulfamethoxazole", dose: "160 mg", route: "Oral", frequency: "Twice daily", duration: "3 days", note: "160/800 mg tablet (trimethoprim component shown)." }],
        cautions: ["Resistance is high in many parts of South Asia: check the local antibiogram or the culture.", "Interacts with warfarin, ACE inhibitors and methotrexate; avoid in sulfonamide allergy and G6PD deficiency."],
      },
    ],
    monitoring: ["Symptom resolution within 2-3 days", "Culture result if sent"],
    redFlags: [
      "Fever, loin pain, vomiting or rigors: possible kidney infection, needs a longer course and often admission (nitrofurantoin does not reach kidney tissue).",
      "Pregnancy, diabetes with poor control, male patient, structural abnormality or catheter: treat as complicated.",
      "Recurrent infections (3 or more a year): investigate.",
    ],
    followUp: { interval: "1 week", note: "Only if symptoms persist." },
    relatedCalculators: ["egfr"],
    sources: [
      { name: "IDSA/ESCMID Guideline for acute uncomplicated cystitis and pyelonephritis in women", year: 2011 },
      { name: "European Association of Urology Guidelines on Urological Infections", year: 2024 },
    ],
  },

  {
    id: "streptococcal-pharyngitis",
    name: "Streptococcal pharyngitis (sore throat)",
    category: "Infection",
    // "sore throat" and plain "pharyngitis" are deliberately not aliases: most are viral and need no antibiotic
    aliases: ["streptococcal pharyngitis", "strep throat", "group a streptococcal pharyngitis", "bacterial pharyngitis", "bacterial tonsillitis", "streptococcal tonsillitis"],
    excludes: ["viral", "diphtheria", "peritonsillar", "quinsy", "epiglottitis", "abscess", "mononucleosis", "glandular fever"],
    appliesTo: { minAge: 18 },
    summary: "Most sore throats are viral. Treat only when group A streptococcus is likely or proven, with a 10-day penicillin.",
    nonDrug: ["Paracetamol or ibuprofen, fluids, throat lozenges", "Test (rapid antigen or culture) when Centor features are present: fever, tonsillar exudate, tender neck glands, no cough"],
    regimens: [
      {
        id: "strep-penicillin",
        label: "Penicillin V or amoxicillin",
        line: "first",
        when: "Confirmed or highly likely group A streptococcal infection.",
        drugs: [{ drugName: "Penicillin V", dose: "500 mg", route: "Oral", frequency: "Twice daily", duration: "10 days", note: "Amoxicillin 500 mg twice daily for 10 days is equivalent." }],
        cautions: ["Complete all 10 days to prevent rheumatic fever.", "Penicillin allergy: see the alternatives."],
      },
      {
        id: "strep-benzathine",
        label: "Benzathine penicillin G (single injection)",
        line: "alternative",
        when: "When completing 10 days of tablets is unlikely, or rheumatic fever has occurred before.",
        drugs: [{ drugName: "Benzathine penicillin", dose: "1.2 MU", route: "IM", frequency: "Once daily", duration: "1 day", note: "Single deep intramuscular dose of 1.2 million units." }],
        cautions: ["Painful injection; never give intravenously.", "Not for patients with a penicillin allergy."],
      },
      {
        id: "strep-allergy-mild",
        label: "Penicillin allergy, not severe",
        line: "alternative",
        when: "A past reaction that was not anaphylaxis, angioedema or a severe skin reaction.",
        drugs: [{ drugName: "Cefalexin", dose: "500 mg", route: "Oral", frequency: "Twice daily", duration: "10 days", note: "" }],
        cautions: ["Avoid if the penicillin reaction was immediate or severe."],
      },
      {
        id: "strep-allergy-severe",
        label: "Severe penicillin allergy",
        line: "alternative",
        when: "Anaphylaxis, angioedema or a severe skin reaction to penicillin.",
        drugs: [{ drugName: "Clindamycin", dose: "300 mg", route: "Oral", frequency: "Three times daily", duration: "10 days", note: "Azithromycin is a second choice, but streptococcal macrolide resistance is common." }],
        cautions: ["Clindamycin carries a risk of Clostridioides difficile infection."],
      },
    ],
    monitoring: ["Improvement within 48-72 hours", "No routine test of cure"],
    redFlags: [
      "Drooling, muffled voice, trismus, or unilateral swelling: peritonsillar abscess or epiglottitis, emergency.",
      "Difficulty breathing or swallowing saliva: emergency.",
      "A grey-white membrane on the tonsils or pharynx, or a swollen 'bull' neck: diphtheria (outbreaks occur in Pakistan). Isolate, take a throat swab and refer urgently.",
      "Sore throat in a patient taking carbimazole, methimazole or clozapine: stop the drug and check a full blood count the same day (agranulocytosis).",
      "Rash, joint pain or dark urine weeks after a sore throat: rheumatic fever or glomerulonephritis.",
    ],
    followUp: { interval: "As needed", note: "Review if no improvement at 72 hours." },
    relatedCalculators: [],
    sources: [{ name: "IDSA Clinical Practice Guideline for the Diagnosis and Management of Group A Streptococcal Pharyngitis", year: 2012 }],
  },

  {
    id: "acute-gastroenteritis",
    name: "Acute gastroenteritis (adult)",
    category: "Gastrointestinal",
    aliases: ["acute gastroenteritis", "gastroenteritis", "acute diarrhoea", "acute diarrhea", "infectious diarrhoea", "infectious diarrhea", "diarrhoea and vomiting", "stomach flu", "food poisoning"],
    excludes: [
      "bloody", "dysentery", "cholera", "c difficile", "clostridium", "traveller", "traveler", "chronic", "persistent", "child", "infant", "typhoid", "enteric",
    ],
    appliesTo: { minAge: 18 },
    summary: "Rehydration is the treatment. Antibiotics are not routinely needed.",
    nonDrug: ["Oral rehydration solution (low-osmolarity ORS) after each loose stool; continue eating as tolerated", "Hand hygiene and safe food and water; stay home until 48 hours after symptoms stop (food handlers and carers)"],
    regimens: [
      {
        id: "gastro-ors",
        label: "Oral rehydration",
        line: "first",
        when: "All patients.",
        drugs: [{ drugName: "Oral rehydration salts", dose: "1 sachet", route: "Oral", frequency: "As needed (PRN)", duration: "Until diarrhoea settles", note: "Dissolve one sachet in the volume of clean water stated on the packet; sip frequently." }],
        cautions: ["Avoid anti-motility drugs (loperamide) if there is blood in the stool or high fever."],
      },
      {
        id: "gastro-antiemetic",
        label: "Antiemetic for troublesome vomiting",
        line: "add-on",
        when: "Vomiting that prevents oral rehydration.",
        drugs: [{ drugName: "Ondansetron", dose: "4 mg", route: "Oral", frequency: "As needed (PRN)", duration: "1-2 days", note: "4 mg every 8 hours as needed, maximum 3 doses a day." }],
        cautions: ["Prolongs the QT interval: avoid with other QT-prolonging drugs or a known long QT."],
      },
    ],
    monitoring: ["Urine output, thirst, dizziness on standing", "Weight if available"],
    redFlags: [
      "Blood or mucus in the stool, fever above 39 C, or severe abdominal pain: stool culture and review for antibiotics.",
      "Fever lasting more than 3 days, or fever with abdominal pain and constipation or diarrhoea: think of enteric (typhoid) fever. Send a blood culture before antibiotics; extensively drug-resistant typhoid is common in Pakistan.",
      "Signs of dehydration (very dry mouth, little urine, dizziness, confusion) or inability to keep fluids down: IV fluids.",
      "Symptoms longer than 7 days, recent antibiotics or hospital stay, age over 70, pregnancy or immunosuppression: investigate (consider C. difficile).",
    ],
    followUp: { interval: "As needed", note: "Review if not improving in 48 hours." },
    relatedCalculators: [],
    sources: [
      { name: "WHO Oral rehydration salts: production of the new ORS", year: 2006 },
      { name: "ACG Clinical Guidelines: Diagnosis, Treatment, and Prevention of Acute Diarrheal Infections in Adults", year: 2016 },
    ],
  },

  {
    id: "gerd",
    name: "Gastro-oesophageal reflux disease",
    category: "Gastrointestinal",
    // plain "dyspepsia" is deliberately not an alias: it needs H. pylori testing first (see the cautions below)
    aliases: ["gerd", "gord", "gastro-oesophageal reflux disease", "gastroesophageal reflux disease", "acid reflux", "reflux oesophagitis", "reflux esophagitis", "heartburn"],
    excludes: ["barrett", "stricture", "achalasia", "infant", "child"],
    appliesTo: { minAge: 18 },
    summary: "Lifestyle advice and an 8-week proton pump inhibitor, then the lowest dose that controls symptoms.",
    nonDrug: ["Raise the head of the bed; avoid late meals; lose weight if overweight", "Reduce trigger foods, alcohol and smoking"],
    regimens: [
      {
        id: "gerd-ppi",
        label: "Proton pump inhibitor",
        line: "first",
        when: "Typical reflux symptoms with no alarm features.",
        drugs: [{ drugName: "Omeprazole", dose: "20 mg", route: "Oral", frequency: "Once daily", duration: "8 weeks", note: "Take 30 minutes before breakfast. Step down to the lowest effective dose or on-demand use afterwards." }],
        cautions: [
          "Interacts with clopidogrel (reduces its effect): pantoprazole is preferred.",
          "Long-term use: review the need regularly; low magnesium, B12 and fracture risk.",
          "Dyspepsia without typical reflux symptoms: test for and treat Helicobacter pylori first (common in Pakistan) rather than starting a long PPI course.",
        ],
      },
    ],
    monitoring: ["Symptom response at 4-8 weeks", "Review the need for long-term treatment at least yearly"],
    redFlags: [
      "Difficulty or pain swallowing, persistent vomiting, weight loss, gastrointestinal bleeding, anaemia, or new symptoms at age 60 or over: urgent endoscopy.",
      "Chest pain with exertion, sweating or breathlessness: treat as cardiac until proven otherwise.",
    ],
    followUp: { interval: "8 weeks", note: "Review response; endoscopy if symptoms persist." },
    relatedCalculators: [],
    sources: [{ name: "ACG Clinical Guideline for the Diagnosis and Management of Gastroesophageal Reflux Disease", year: 2022 }],
  },

  // ---- added for the common conditions seen in Pakistan; each regimen uses drugs the safety check knows ----

  {
    id: "dengue-fever",
    name: "Dengue fever (without warning signs, adult outpatient)",
    category: "Infection",
    aliases: ["dengue", "dengue fever", "dengue infection", "dengue virus infection"],
    // severe dengue is an inpatient emergency, not an outpatient plan
    excludes: ["severe", "shock", "haemorrhagic", "hemorrhagic", "dss", "dhf"],
    appliesTo: { minAge: 18 },
    summary: "There is no antiviral: treatment is fluids, paracetamol and close daily review through the critical phase (days 3-7), watching for warning signs.",
    nonDrug: [
      "Oral fluids of at least 2.5 litres a day (water, ORS, milk, juice, soup); record urine output",
      "Rest; mosquito nets and repellent so the patient does not infect household mosquitoes",
      "Explain the warning signs and when to return immediately",
    ],
    regimens: [
      {
        id: "dengue-paracetamol",
        label: "Paracetamol for fever and pain",
        line: "first",
        when: "All patients with fever or body ache.",
        drugs: [{ drugName: "Paracetamol", dose: "1 g", route: "Oral", frequency: "Four times daily", duration: "Until fever settles", note: "Up to 1 g every 6 hours when needed; no more than 4 g in 24 hours." }],
        cautions: [
          "Never give aspirin, ibuprofen, diclofenac or other NSAIDs: they raise the risk of bleeding.",
          "Avoid intramuscular injections. Steroids and antibiotics have no role in uncomplicated dengue.",
          "Lower the paracetamol dose in liver disease, and check the liver enzymes if they are raised.",
        ],
      },
      {
        id: "dengue-ors",
        label: "Oral rehydration",
        line: "add-on",
        when: "Poor intake, vomiting or diarrhoea, or a rising haematocrit while the patient can still drink.",
        drugs: [{ drugName: "Oral rehydration salts", dose: "1 sachet", route: "Oral", frequency: "As needed (PRN)", duration: "Until intake is adequate", note: "Dissolve in the volume of clean water stated on the packet; sip frequently." }],
        cautions: ["Unable to drink enough, or no urine for 6 hours or more: admit for intravenous fluids."],
      },
    ],
    monitoring: [
      "Daily review from day 3 of fever until 48 hours after it settles: symptoms, blood pressure, pulse, urine output",
      "Full blood count with haematocrit and platelets daily through the critical phase",
      "Liver enzymes if the patient is unwell or jaundiced",
    ],
    redFlags: [
      "Warning signs (abdominal pain, persistent vomiting, bleeding from the gums or nose, lethargy or restlessness, a tender enlarged liver, fluid in the chest or abdomen, a rising haematocrit with a falling platelet count): admit.",
      "Cold clammy skin, a weak fast pulse, narrow pulse pressure or low blood pressure: dengue shock, emergency.",
      "Pregnancy, age over 65, diabetes, kidney or heart disease, or living alone far from care: lower the threshold for admission.",
    ],
    followUp: { interval: "Daily", note: "Every day through the critical phase (days 3-7), or sooner if any warning sign appears." },
    relatedCalculators: [],
    sources: [
      { name: "WHO Dengue: guidelines for diagnosis, treatment, prevention and control", year: 2009 },
      { name: "WHO Handbook for clinical management of dengue", year: 2012 },
    ],
  },

  {
    id: "enteric-fever",
    name: "Enteric (typhoid) fever, uncomplicated (adult)",
    category: "Infection",
    aliases: ["typhoid", "typhoid fever", "enteric fever", "paratyphoid", "paratyphoid fever", "salmonella typhi", "xdr typhoid", "extensively drug resistant typhoid"],
    excludes: ["perforation", "perforated", "encephalopathy", "shock", "carrier", "vaccine", "vaccination"],
    appliesTo: { minAge: 18 },
    summary: "Send a blood culture before the first dose. In Pakistan, extensively drug-resistant (XDR) typhoid is common, so azithromycin is the oral choice; severe disease needs admission and a carbapenem guided by culture.",
    nonDrug: [
      "Blood culture (and sensitivity) before antibiotics; the Typhidot test is unreliable and should not guide treatment",
      "Fluids, paracetamol for fever, soft diet as tolerated",
      "Safe water and food; hand washing; typhoid conjugate vaccine for household contacts where available",
    ],
    regimens: [
      {
        id: "typhoid-azithromycin",
        label: "Azithromycin (oral, including suspected XDR)",
        line: "first",
        when: "Uncomplicated enteric fever in a patient who can take tablets. Active against most XDR strains.",
        drugs: [{ drugName: "Azithromycin", dose: "500 mg", route: "Oral", frequency: "Once daily", duration: "7 days", note: "Some local protocols use up to 1 g a day: follow the culture and your hospital's guidance." }],
        cautions: [
          "Fever takes 4-6 days to settle even with effective treatment: do not switch antibiotics before day 5 unless the patient deteriorates.",
          "Macrolides prolong the QT interval: check the interaction flags.",
          "Do not use ciprofloxacin, ceftriaxone, co-trimoxazole or chloramphenicol empirically in Pakistan: XDR strains resist them.",
        ],
      },
      {
        id: "typhoid-ceftriaxone",
        label: "Ceftriaxone (only if the culture shows susceptibility)",
        line: "alternative",
        when: "A culture reports a ceftriaxone-susceptible (non-XDR) strain and the patient needs parenteral treatment.",
        drugs: [{ drugName: "Ceftriaxone", dose: "2 g", route: "IV", frequency: "Once daily", duration: "10 days", note: "Switch to an oral drug the culture supports once the patient is afebrile and eating." }],
        cautions: ["XDR typhoid is resistant to ceftriaxone: severe or XDR disease needs admission and meropenem, guided by the culture."],
      },
    ],
    monitoring: ["Temperature chart and clinical review at 48-72 hours", "Blood culture result and sensitivity", "Full blood count and liver enzymes if the patient is unwell"],
    redFlags: [
      "Severe abdominal pain, a rigid or distended abdomen, or blood in the stool (usually in the second or third week): intestinal perforation or bleeding, surgical emergency.",
      "Confusion, drowsiness, low blood pressure or inability to keep fluids down: admit for intravenous treatment.",
      "Still febrile after 7 days of treatment: review the culture, look for an abscess or another diagnosis.",
    ],
    followUp: { interval: "48-72 hours", note: "Review response and the culture result; complete the course." },
    relatedCalculators: [],
    sources: [
      { name: "WHO AWaRe (Access, Watch, Reserve) antibiotic book", year: 2022 },
      { name: "CDC Yellow Book: Typhoid and paratyphoid fever", year: 2024 },
    ],
  },

  {
    id: "h-pylori-peptic-ulcer",
    name: "Helicobacter pylori infection and peptic ulcer",
    category: "Gastrointestinal",
    // plain "dyspepsia" is deliberately not an alias: test for H. pylori before treating it
    // "pylori" alone too: the matcher splits clauses at full stops, so "H. pylori" reaches it as "H" and "pylori"
    aliases: ["helicobacter pylori", "h pylori", "pylori", "peptic ulcer", "peptic ulcer disease", "duodenal ulcer", "gastric ulcer"],
    excludes: ["bleeding", "bleed", "perforated", "perforation", "malignant", "cancer", "obstruction", "zollinger"],
    appliesTo: { minAge: 18, notPregnant: true },
    summary: "Confirm H. pylori with a stool antigen or breath test, then eradicate it with a 14-day combination. Clarithromycin resistance is high in Pakistan, so bismuth quadruple therapy is preferred.",
    nonDrug: [
      "Stop NSAIDs and aspirin where possible; stop smoking; limit alcohol",
      "Stop a PPI for 2 weeks before testing for H. pylori (it causes false negatives)",
    ],
    regimens: [
      {
        id: "hp-bismuth-quadruple",
        label: "Bismuth quadruple therapy (preferred)",
        line: "first",
        when: "First-line where bismuth is available, because of high clarithromycin resistance.",
        drugs: [
          { drugName: "Omeprazole", dose: "20 mg", route: "Oral", frequency: "Twice daily", duration: "14 days", note: "Before breakfast and the evening meal." },
          { drugName: "Bismuth subcitrate", dose: "120 mg", route: "Oral", frequency: "Four times daily", duration: "14 days", note: "Turns the stool black." },
          { drugName: "Tetracycline", dose: "500 mg", route: "Oral", frequency: "Four times daily", duration: "14 days", note: "" },
          { drugName: "Metronidazole", dose: "400 mg", route: "Oral", frequency: "Three times daily", duration: "14 days", note: "No alcohol during and for 48 hours after the course." },
        ],
        cautions: ["Tetracycline is not for pregnancy or children.", "Nausea and a metallic taste are common; finishing all 14 days matters for cure."],
      },
      {
        id: "hp-clarithromycin-triple",
        label: "Clarithromycin triple therapy (only with known susceptibility)",
        line: "alternative",
        when: "Only when clarithromycin susceptibility is confirmed or local resistance is known to be low, and the patient has not taken a macrolide before.",
        drugs: [
          { drugName: "Omeprazole", dose: "20 mg", route: "Oral", frequency: "Twice daily", duration: "14 days", note: "" },
          { drugName: "Amoxicillin", dose: "1 g", route: "Oral", frequency: "Twice daily", duration: "14 days", note: "" },
          { drugName: "Clarithromycin", dose: "500 mg", route: "Oral", frequency: "Twice daily", duration: "14 days", note: "" },
        ],
        cautions: ["Penicillin allergy: use the bismuth regimen.", "Clarithromycin interacts with statins, warfarin and many other drugs: check the interaction flags."],
      },
      {
        id: "hp-ulcer-healing",
        label: "Ulcer healing after eradication",
        line: "add-on",
        when: "A confirmed gastric ulcer, or a large or complicated duodenal ulcer, after the eradication course.",
        drugs: [{ drugName: "Omeprazole", dose: "20 mg", route: "Oral", frequency: "Once daily", duration: "8 weeks", note: "Gastric ulcers need a repeat endoscopy to confirm healing." }],
        cautions: ["Review the need for a PPI after 8 weeks; long-term use lowers magnesium and B12."],
      },
    ],
    monitoring: ["Test of cure (stool antigen or breath test) at least 4 weeks after treatment, off a PPI for 2 weeks", "Symptom response"],
    redFlags: [
      "Vomiting blood, black stools, anaemia, weight loss, difficulty swallowing, persistent vomiting or new symptoms at age 60 or over: urgent endoscopy.",
      "Sudden severe abdominal pain with a rigid abdomen: perforation, emergency.",
    ],
    followUp: { interval: "4-8 weeks", note: "Test of cure; endoscopy for gastric ulcers." },
    relatedCalculators: [],
    sources: [
      { name: "Management of Helicobacter pylori infection: the Maastricht VI/Florence consensus report", year: 2022 },
      { name: "ACG Clinical Guideline: Treatment of Helicobacter pylori Infection", year: 2024 },
    ],
  },

  {
    id: "heart-failure",
    name: "Heart failure with reduced ejection fraction (chronic)",
    category: "Cardiovascular",
    aliases: ["heart failure", "congestive heart failure", "chronic heart failure", "ccf", "chf", "hfref", "heart failure with reduced ejection fraction", "left ventricular systolic dysfunction"],
    excludes: ["acute", "decompensated", "pulmonary oedema", "pulmonary edema", "cardiogenic shock", "preserved", "hfpef", "right"],
    appliesTo: { minAge: 18, notPregnant: true },
    summary: "Four drug classes improve survival (ACE inhibitor, beta-blocker, mineralocorticoid antagonist, SGLT2 inhibitor), started early and built up step by step; a loop diuretic relieves congestion.",
    nonDrug: [
      "Daily weight; report a gain of more than 2 kg in 3 days",
      "Limit salt; fluid restriction only if advised; stop smoking and alcohol",
      "Cardiac rehabilitation and exercise as tolerated; influenza and pneumococcal vaccination",
    ],
    regimens: [
      {
        id: "hf-ace-inhibitor",
        label: "ACE inhibitor",
        line: "first",
        when: "All patients with reduced ejection fraction unless contraindicated. An ARB replaces it if a cough develops.",
        drugs: [{ drugName: "Ramipril", dose: "2.5 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Double every 2-4 weeks to a target of 10 mg a day, as blood pressure, potassium and creatinine allow." }],
        cautions: ["Check potassium and creatinine 1-2 weeks after starting and after each increase.", "Do not combine an ACE inhibitor with an ARB."],
      },
      {
        id: "hf-beta-blocker",
        label: "Beta-blocker",
        line: "first",
        when: "All stable patients, started at a low dose once there is no fluid overload.",
        drugs: [{ drugName: "Bisoprolol", dose: "1.25 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Increase every 2 weeks to a target of 10 mg a day if heart rate and blood pressure allow." }],
        cautions: ["Avoid in asthma, second- or third-degree heart block, or a heart rate under 50.", "Symptoms can worsen briefly when the dose rises: review weight and breathlessness."],
      },
      {
        id: "hf-mra",
        label: "Mineralocorticoid antagonist (add-on)",
        line: "add-on",
        when: "Symptoms despite an ACE inhibitor and a beta-blocker, with potassium under 5.0 and eGFR above 30.",
        drugs: [{ drugName: "Spironolactone", dose: "25 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "" }],
        cautions: [
          "Combined with an ACE inhibitor it raises potassium, which the safety check flags: this combination is standard in heart failure but needs potassium and creatinine at 1 week, 4 weeks and then regularly.",
          "Stop if potassium exceeds 5.5. Gynaecomastia can occur.",
        ],
      },
      {
        id: "hf-sglt2",
        label: "SGLT2 inhibitor (add-on)",
        line: "add-on",
        when: "All patients with reduced ejection fraction, with or without diabetes, unless eGFR is under 20.",
        drugs: [{ drugName: "Empagliflozin", dose: "10 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Dapagliflozin 10 mg once daily is equivalent." }],
        cautions: ["Genital fungal infections; stop during acute illness, fasting or before surgery (ketoacidosis risk)."],
      },
      {
        id: "hf-loop-diuretic",
        label: "Loop diuretic for congestion",
        line: "add-on",
        when: "Breathlessness, ankle swelling or other signs of fluid overload.",
        drugs: [{ drugName: "Furosemide", dose: "40 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Use the lowest dose that keeps the patient free of congestion." }],
        cautions: ["Check sodium, potassium and creatinine; watch for dehydration and low blood pressure.", "Can raise uric acid and trigger gout."],
      },
    ],
    monitoring: ["Potassium, sodium and creatinine 1-2 weeks after each change, then every 3-6 months", "Weight, blood pressure and heart rate at each visit", "Echocardiogram after 3-6 months on full treatment"],
    redFlags: [
      "Breathless at rest, needing to sleep upright, or a fast weight gain: decompensation, same-day assessment.",
      "Fainting, chest pain, heart rate under 45 or potassium above 6.0: emergency review.",
    ],
    followUp: { interval: "2 weeks", note: "During dose increases, then every 3 months when stable." },
    relatedCalculators: ["egfr"],
    sources: [
      { name: "ESC Guidelines for the diagnosis and treatment of acute and chronic heart failure", year: 2021 },
      { name: "AHA/ACC/HFSA Guideline for the Management of Heart Failure", year: 2022 },
    ],
  },

  {
    id: "atrial-fibrillation",
    name: "Atrial fibrillation (stable, rate control and stroke prevention)",
    category: "Cardiovascular",
    aliases: ["atrial fibrillation", "afib", "paroxysmal atrial fibrillation", "persistent atrial fibrillation", "permanent atrial fibrillation", "non valvular atrial fibrillation"],
    excludes: ["unstable", "haemodynamically", "hemodynamically", "wolff", "wpw", "pre excited", "valvular", "mitral stenosis", "mechanical valve"],
    appliesTo: { minAge: 18, notPregnant: true },
    summary: "Score stroke risk with CHA2DS2-VASc and anticoagulate when it is raised; control the heart rate; look for and treat the cause (thyroid, valve disease, hypertension, alcohol).",
    nonDrug: [
      "ECG, thyroid function, echocardiogram, kidney and liver function at diagnosis",
      "Treat hypertension, sleep apnoea and obesity; limit alcohol and caffeine",
    ],
    regimens: [
      {
        id: "af-rate-beta-blocker",
        label: "Rate control with a beta-blocker",
        line: "first",
        when: "Most patients with a resting heart rate above 110.",
        drugs: [{ drugName: "Bisoprolol", dose: "2.5 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Increase to a resting heart rate under 110 (lower if symptoms persist)." }],
        cautions: ["Avoid in asthma and heart block; in decompensated heart failure seek specialist advice."],
      },
      {
        id: "af-rate-digoxin",
        label: "Digoxin",
        line: "alternative",
        when: "When a beta-blocker is not tolerated or not enough, especially in heart failure or in sedentary patients.",
        drugs: [{ drugName: "Digoxin", dose: "125 mcg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Lower the dose in older patients and in kidney disease." }],
        cautions: ["Toxicity (nausea, visual change, slow or irregular pulse) is more likely with low potassium or poor kidney function: check a level if suspected."],
      },
      {
        id: "af-anticoagulation",
        label: "Anticoagulation",
        line: "first",
        when: "CHA2DS2-VASc of 2 or more in men, 3 or more in women (consider it at 1 or 2). A direct oral anticoagulant (apixaban 5 mg twice daily) is preferred where affordable; warfarin is the alternative.",
        drugs: [{ drugName: "Warfarin", dose: "5 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Adjust to an INR of 2-3; check INR every few days until stable, then monthly." }],
        cautions: [
          "Do not add aspirin or an NSAID: the bleeding risk rises sharply (the safety check flags it).",
          "Many antibiotics and antifungals change the INR: check the interaction flags whenever a drug is added.",
          "Assess bleeding risk, but a high bleeding score is a reason to fix risk factors, not to withhold anticoagulation.",
        ],
      },
    ],
    monitoring: ["Heart rate and symptoms at each visit", "INR monthly on warfarin; kidney function at least yearly", "Thyroid function if symptoms change"],
    redFlags: [
      "Chest pain, fainting, breathlessness at rest or low blood pressure with fast AF: emergency.",
      "New weakness, speech problems or facial droop: stroke, emergency.",
      "Black stools, vomiting blood or any major bleeding on anticoagulation: emergency.",
    ],
    followUp: { interval: "2-4 weeks", note: "Until rate and INR are controlled, then every 3-6 months." },
    relatedCalculators: ["cha2ds2vasc"],
    sources: [
      { name: "ESC Guidelines for the management of atrial fibrillation", year: 2024 },
      { name: "ACC/AHA/ACCP/HRS Guideline for the Diagnosis and Management of Atrial Fibrillation", year: 2023 },
    ],
  },

  {
    id: "chronic-coronary-syndrome",
    name: "Stable angina and chronic coronary disease",
    category: "Cardiovascular",
    aliases: ["stable angina", "angina", "chronic coronary syndrome", "chronic coronary disease", "coronary artery disease", "ischaemic heart disease", "ischemic heart disease", "ihd", "old myocardial infarction", "previous myocardial infarction"],
    // an acute coronary syndrome is an emergency, never an outpatient plan
    excludes: ["unstable", "acute", "acs", "stemi", "nstemi", "prinzmetal", "vasospastic", "microvascular"],
    appliesTo: { minAge: 18, notPregnant: true },
    summary: "Prevent events with aspirin and a high-intensity statin, relieve angina with a beta-blocker and nitrate, and control every risk factor.",
    nonDrug: [
      "Stop smoking (the most effective single step); exercise and cardiac rehabilitation",
      "Control blood pressure, diabetes and weight; heart-healthy diet",
      "Teach what to do in an attack: rest, use the nitrate spray, call for help if pain lasts more than 5 minutes after a second dose",
    ],
    regimens: [
      {
        id: "ccs-secondary-prevention",
        label: "Antiplatelet and high-intensity statin",
        line: "first",
        when: "All patients unless contraindicated.",
        drugs: [
          { drugName: "Aspirin", dose: "75 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Clopidogrel 75 mg once daily if aspirin is not tolerated." },
          { drugName: "Atorvastatin", dose: "80 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Aim for LDL under 55 mg/dL (1.4 mmol/L)." },
        ],
        cautions: ["Aspirin: avoid with active peptic ulcer or bleeding; add a PPI if the patient is at high risk of gastric bleeding.", "Statin: check liver enzymes at baseline; ask about muscle pain."],
      },
      {
        id: "ccs-beta-blocker",
        label: "Beta-blocker for angina",
        line: "first",
        when: "Angina symptoms, or after a myocardial infarction or with heart failure.",
        drugs: [{ drugName: "Bisoprolol", dose: "5 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Adjust to a resting heart rate of 55-60." }],
        cautions: ["Avoid in asthma and heart block. Amlodipine is the alternative when a beta-blocker cannot be used."],
      },
      {
        id: "ccs-nitrate",
        label: "Short-acting nitrate for attacks",
        line: "add-on",
        when: "All patients with angina, to relieve or prevent an attack.",
        drugs: [{ drugName: "Glyceryl trinitrate", dose: "400 mcg", route: "Sublingual", frequency: "As needed (PRN)", duration: "Long-term / Ongoing", note: "One spray under the tongue; repeat after 5 minutes if needed." }],
        cautions: ["Never with sildenafil or tadalafil (severe low blood pressure).", "Headache and dizziness are common: sit down before using it."],
      },
    ],
    monitoring: ["Angina frequency and exercise capacity", "Lipids 6-8 weeks after starting a statin, then yearly", "Blood pressure, glucose and kidney function"],
    redFlags: [
      "Chest pain at rest, lasting more than 15 minutes, or not relieved by two nitrate doses: acute coronary syndrome, emergency (ECG and troponin).",
      "New breathlessness, fainting or palpitations: urgent review.",
    ],
    followUp: { interval: "4-6 weeks", note: "After a change, then every 3-6 months." },
    relatedCalculators: ["ascvd-10yr"],
    sources: [
      { name: "ESC Guidelines for the management of chronic coronary syndromes", year: 2024 },
      { name: "AHA/ACC Guideline for the Management of Patients With Chronic Coronary Disease", year: 2023 },
    ],
  },

  {
    id: "hypothyroidism",
    name: "Primary hypothyroidism (adult)",
    category: "Endocrine",
    aliases: ["hypothyroidism", "primary hypothyroidism", "underactive thyroid", "hashimoto", "hashimoto thyroiditis", "autoimmune thyroiditis", "overt hypothyroidism"],
    excludes: ["subclinical", "congenital", "myxoedema coma", "myxedema coma", "central", "secondary", "pituitary", "pregnancy"],
    appliesTo: { minAge: 18, notPregnant: true },
    summary: "Levothyroxine, adjusted every 6-8 weeks until TSH is in range; start low in older or cardiac patients.",
    nonDrug: ["Take levothyroxine on an empty stomach, 30-60 minutes before breakfast, apart from iron, calcium and antacids", "Adequate dietary iodine (iodised salt)"],
    regimens: [
      {
        id: "hypothyroid-full",
        label: "Levothyroxine, usual start",
        line: "first",
        when: "Adults under 65 with no heart disease.",
        drugs: [{ drugName: "Levothyroxine", dose: "50 mcg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Full replacement is about 1.6 mcg/kg a day; raise by 25-50 mcg every 6-8 weeks guided by TSH." }],
        cautions: ["Iron, calcium, PPIs and antacids reduce absorption: separate by 4 hours."],
      },
      {
        id: "hypothyroid-low-start",
        label: "Levothyroxine, low start",
        line: "alternative",
        when: "Age 65 or over, or known heart disease.",
        drugs: [{ drugName: "Levothyroxine", dose: "25 mcg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Raise by 25 mcg every 6-8 weeks." }],
        cautions: ["New or worse angina, palpitations or breathlessness when starting: reduce the dose and seek advice."],
      },
    ],
    monitoring: ["TSH 6-8 weeks after each change, then yearly once stable", "Symptoms and weight"],
    redFlags: [
      "Drowsiness, confusion, low temperature or slow heart rate: myxoedema coma, emergency.",
      "Planning pregnancy or pregnant: the dose usually needs to rise by about 30% at once, specialist care.",
    ],
    followUp: { interval: "6-8 weeks", note: "TSH after each dose change." },
    relatedCalculators: [],
    sources: [
      { name: "American Thyroid Association Guidelines for the Treatment of Hypothyroidism", year: 2014 },
      { name: "NICE guideline NG145: Thyroid disease, assessment and management", year: 2019 },
    ],
  },

  {
    id: "gout",
    name: "Gout (flare and long-term urate lowering)",
    category: "Musculoskeletal",
    aliases: ["gout", "gouty arthritis", "acute gout", "gout flare", "podagra", "tophaceous gout"],
    excludes: ["pseudogout", "septic", "cppd", "calcium pyrophosphate"],
    appliesTo: { minAge: 18, notPregnant: true },
    summary: "Treat a flare early with an NSAID or a short steroid course; start allopurinol for recurrent flares, tophi or kidney stones, and raise it slowly to a urate under 6 mg/dL.",
    nonDrug: [
      "Rest and ice the joint during a flare",
      "Lose weight; limit alcohol (especially beer), sugary drinks and red meat or organ meat",
      "Review drugs that raise urate (thiazide and loop diuretics, low-dose aspirin)",
    ],
    regimens: [
      {
        id: "gout-nsaid",
        label: "NSAID for a flare",
        line: "first",
        when: "A flare in a patient without kidney disease, heart failure, peptic ulcer or anticoagulation.",
        drugs: [{ drugName: "Ibuprofen", dose: "400 mg", route: "Oral", frequency: "Three times daily", duration: "5 days", note: "Naproxen 500 mg twice daily is an alternative. Low-dose colchicine is another option where available." }],
        cautions: ["Take with food; add a PPI in older patients.", "Avoid in kidney disease, heart failure, peptic ulcer and with anticoagulants."],
      },
      {
        id: "gout-steroid",
        label: "Short oral steroid course for a flare",
        line: "alternative",
        when: "When NSAIDs are unsuitable (kidney disease, heart failure, peptic ulcer, anticoagulation).",
        drugs: [{ drugName: "Prednisolone", dose: "30 mg", route: "Oral", frequency: "Once daily", duration: "5 days", note: "No taper needed for a 5-day course." }],
        cautions: ["Raises blood glucose: monitor in diabetes.", "Do not combine with an NSAID without stomach protection."],
      },
      {
        id: "gout-allopurinol",
        label: "Allopurinol (long-term urate lowering)",
        line: "add-on",
        when: "Two or more flares a year, tophi, urate kidney stones or joint damage on X-ray.",
        drugs: [{ drugName: "Allopurinol", dose: "100 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing", note: "Raise by 100 mg every 2-4 weeks to a serum urate under 6 mg/dL (lower starting dose in kidney disease)." }],
        cautions: [
          "Do not stop it during a flare. Starting it can trigger flares: cover the first 3-6 months with low-dose colchicine or an NSAID.",
          "Stop at once if a rash appears (severe skin reactions, more common with HLA-B*5801, which is frequent in South and East Asians).",
        ],
      },
    ],
    monitoring: ["Serum urate every 2-4 weeks while adjusting, then every 6 months", "Kidney function and liver enzymes"],
    redFlags: [
      "A hot swollen joint with fever, or the first ever attack in an unusual joint: exclude septic arthritis (joint aspiration).",
      "Any rash on allopurinol: stop it and review urgently.",
    ],
    followUp: { interval: "2-4 weeks", note: "While allopurinol is being adjusted." },
    relatedCalculators: ["egfr"],
    sources: [
      { name: "American College of Rheumatology Guideline for the Management of Gout", year: 2020 },
      { name: "EULAR updated evidence-based recommendations for the management of gout", year: 2016 },
    ],
  },

  {
    id: "cellulitis",
    name: "Cellulitis and erysipelas (adult, non-severe)",
    category: "Infection",
    aliases: ["cellulitis", "erysipelas", "skin and soft tissue infection", "soft tissue infection", "lower limb cellulitis"],
    excludes: ["necrotising", "necrotizing", "fasciitis", "orbital", "periorbital", "abscess", "diabetic foot", "sepsis", "bite"],
    appliesTo: { minAge: 18 },
    summary: "A 5-7 day course of an anti-staphylococcal penicillin; mark the edge of the redness and review at 48 hours.",
    nonDrug: ["Mark the edge of the redness with a pen to track spread", "Elevate the limb; treat athlete's foot and skin cracks that let bacteria in", "Paracetamol for pain"],
    regimens: [
      {
        id: "cellulitis-flucloxacillin",
        label: "Flucloxacillin",
        line: "first",
        when: "Non-severe cellulitis in a patient without penicillin allergy.",
        drugs: [{ drugName: "Flucloxacillin", dose: "500 mg", route: "Oral", frequency: "Four times daily", duration: "5-7 days", note: "Take on an empty stomach. Extend only if not improving." }],
        cautions: ["Rarely causes cholestatic jaundice, especially in older patients or after 2 weeks."],
      },
      {
        id: "cellulitis-penicillin-allergy",
        label: "Penicillin allergy",
        line: "alternative",
        when: "A true penicillin allergy.",
        drugs: [{ drugName: "Clarithromycin", dose: "500 mg", route: "Oral", frequency: "Twice daily", duration: "5-7 days", note: "Doxycycline 100 mg twice daily is an alternative (not in pregnancy)." }],
        cautions: ["Clarithromycin interacts with statins and warfarin: check the interaction flags."],
      },
    ],
    monitoring: ["Spread beyond the pen mark, fever and pain at 48 hours", "Blood glucose in diabetes"],
    redFlags: [
      "Pain out of proportion to the redness, rapid spread, blistering, skin turning dark, or a very unwell patient: necrotising fasciitis or sepsis, emergency.",
      "Redness around the eye, or eye pain and reduced movement: orbital cellulitis, emergency.",
      "Fluctuant swelling: an abscess that needs drainage.",
    ],
    followUp: { interval: "48 hours", note: "Review spread; switch to intravenous treatment if worse." },
    relatedCalculators: [],
    sources: [
      { name: "IDSA Practice Guidelines for the Diagnosis and Management of Skin and Soft Tissue Infections", year: 2014 },
      { name: "NICE guideline NG141: Cellulitis and erysipelas, antimicrobial prescribing", year: 2019 },
    ],
  },

  {
    id: "intestinal-amoebiasis-giardiasis",
    name: "Intestinal amoebiasis and giardiasis (adult)",
    category: "Gastrointestinal",
    aliases: ["amoebiasis", "amebiasis", "amoebic dysentery", "amebic dysentery", "amoebic colitis", "amebic colitis", "intestinal amoebiasis", "giardiasis", "giardia", "giardia lamblia"],
    excludes: ["liver abscess", "hepatic", "amoebic liver", "amebic liver"],
    appliesTo: { minAge: 18 },
    summary: "Metronidazole treats both; amoebiasis also needs a luminal agent afterwards to clear the cysts and prevent relapse.",
    nonDrug: ["Oral rehydration; safe drinking water; hand washing", "Stool microscopy (or antigen test) to confirm, and to separate from bacterial dysentery"],
    regimens: [
      {
        id: "amoebic-colitis-metronidazole",
        label: "Amoebic colitis: metronidazole",
        line: "first",
        when: "Bloody or mucoid diarrhoea with Entamoeba histolytica on stool testing.",
        drugs: [{ drugName: "Metronidazole", dose: "500 mg", route: "Oral", frequency: "Three times daily", duration: "10 days", note: "Follow with a luminal agent (see the add-on)." }],
        cautions: ["No alcohol during and for 48 hours after the course.", "Metallic taste and nausea are common."],
      },
      {
        id: "amoebiasis-luminal",
        label: "Luminal agent after amoebiasis",
        line: "add-on",
        when: "After metronidazole for amoebiasis, or alone for an asymptomatic cyst passer.",
        drugs: [{ drugName: "Diloxanide furoate", dose: "500 mg", route: "Oral", frequency: "Three times daily", duration: "10 days", note: "Paromomycin is an alternative where available." }],
        cautions: ["Flatulence is common."],
      },
      {
        id: "giardiasis-metronidazole",
        label: "Giardiasis: metronidazole",
        line: "first",
        when: "Greasy, foul-smelling diarrhoea, bloating or weight loss with Giardia on stool testing.",
        drugs: [{ drugName: "Metronidazole", dose: "400 mg", route: "Oral", frequency: "Three times daily", duration: "5 days", note: "Tinidazole 2 g as a single dose is an alternative." }],
        cautions: ["No alcohol during and for 48 hours after the course."],
      },
    ],
    monitoring: ["Symptom resolution within 1-2 weeks", "Repeat stool test if symptoms persist"],
    redFlags: [
      "Fever with pain or tenderness under the right ribs: amoebic liver abscess, needs imaging and a longer course.",
      "Severe abdominal pain, distension or signs of dehydration: admit.",
      "Diarrhoea lasting more than 2 weeks despite treatment: investigate for other causes.",
    ],
    followUp: { interval: "2 weeks", note: "Only if symptoms persist." },
    relatedCalculators: [],
    sources: [
      { name: "WHO Model Formulary", year: 2008 },
      { name: "CDC Yellow Book: Amebiasis and Giardiasis", year: 2024 },
    ],
  },

  {
    id: "vulvovaginal-candidiasis",
    name: "Vulvovaginal candidiasis, uncomplicated (non-pregnant women)",
    category: "Infection",
    aliases: ["vulvovaginal candidiasis", "vaginal candidiasis", "vaginal thrush", "candidal vaginitis", "vaginal yeast infection", "candida vaginitis"],
    excludes: ["recurrent", "complicated", "severe", "pregnancy", "pregnant"],
    appliesTo: { minAge: 18, sex: "FEMALE", notPregnant: true },
    summary: "A single oral dose of fluconazole or a vaginal azole; partners do not need treatment.",
    nonDrug: ["Avoid soaps and douches; loose cotton underwear", "Check blood glucose if infections recur (undiagnosed diabetes)"],
    regimens: [
      {
        id: "vvc-fluconazole",
        label: "Fluconazole, single oral dose",
        line: "first",
        when: "Uncomplicated thrush in a non-pregnant woman.",
        drugs: [{ drugName: "Fluconazole", dose: "150 mg", route: "Oral", frequency: "Once daily", duration: "1 day", note: "A single dose." }],
        cautions: ["Not in pregnancy (use a vaginal azole instead).", "Interacts with warfarin and several other drugs: check the interaction flags."],
      },
      {
        id: "vvc-clotrimazole",
        label: "Clotrimazole pessary",
        line: "alternative",
        when: "When oral fluconazole is unsuitable.",
        drugs: [{ drugName: "Clotrimazole", dose: "500 mg", route: "Vaginal", frequency: "Once daily", duration: "1 day", note: "A single pessary at night." }],
        cautions: ["Can damage latex condoms."],
      },
    ],
    monitoring: ["Symptom resolution within a week"],
    redFlags: [
      "Four or more episodes a year: recurrent candidiasis, needs culture, a glucose check and a longer course.",
      "Abnormal discharge with pelvic pain, fever or a fishy odour: consider other infections or a sexually transmitted infection.",
    ],
    followUp: { interval: "As needed", note: "Only if symptoms persist or recur." },
    relatedCalculators: [],
    sources: [{ name: "CDC Sexually Transmitted Infections Treatment Guidelines", year: 2021 }],
  },

  {
    id: "osteoarthritis",
    name: "Osteoarthritis (knee, hip and hand)",
    category: "Musculoskeletal",
    aliases: ["osteoarthritis", "osteoarthrosis", "degenerative joint disease", "knee osteoarthritis", "hip osteoarthritis", "hand osteoarthritis"],
    excludes: ["rheumatoid", "septic", "inflammatory", "psoriatic", "gout"],
    appliesTo: { minAge: 18, notPregnant: true },
    summary: "Exercise and weight loss are the core treatment; add a topical NSAID, then a short course of an oral NSAID for flares.",
    nonDrug: [
      "Strengthening and aerobic exercise (physiotherapy) for every patient",
      "Lose weight if overweight: a 5-10% loss reduces knee pain",
      "Walking aids, supportive footwear, heat or cold packs",
    ],
    regimens: [
      {
        id: "oa-topical-nsaid",
        label: "Topical NSAID",
        line: "first",
        when: "Knee or hand osteoarthritis, especially in older patients.",
        drugs: [{ drugName: "Diclofenac gel", dose: "4 g", route: "Topical", frequency: "Three times daily", duration: "2-4 weeks", note: "Rub into the painful joint; review benefit at 2-4 weeks." }],
        cautions: ["Very little reaches the blood, so it is safer than tablets in older patients."],
      },
      {
        id: "oa-oral-nsaid",
        label: "Oral NSAID, shortest course",
        line: "alternative",
        when: "Moderate pain not controlled by a topical NSAID, in a patient without kidney disease, heart failure or peptic ulcer.",
        drugs: [{ drugName: "Ibuprofen", dose: "400 mg", route: "Oral", frequency: "Three times daily", duration: "1-2 weeks", note: "The lowest effective dose for the shortest time; add a PPI in older patients." }],
        cautions: ["Avoid in kidney disease, heart failure, peptic ulcer, and with anticoagulants.", "Raises blood pressure: check it."],
      },
      {
        id: "oa-paracetamol",
        label: "Paracetamol",
        line: "alternative",
        when: "Short-term relief when NSAIDs are unsuitable (its benefit in osteoarthritis is small).",
        drugs: [{ drugName: "Paracetamol", dose: "1 g", route: "Oral", frequency: "Four times daily", duration: "As needed", note: "No more than 4 g in 24 hours; lower in liver disease or low body weight." }],
        cautions: ["Avoid opioids such as tramadol for long-term osteoarthritis pain."],
      },
    ],
    monitoring: ["Pain and function at each review", "Blood pressure and kidney function on an oral NSAID"],
    redFlags: [
      "A hot, swollen joint with fever: septic arthritis, emergency.",
      "Night pain, weight loss or pain that does not change with movement: investigate for another cause.",
      "Severe pain and disability despite treatment: refer for joint injection or surgery.",
    ],
    followUp: { interval: "4-6 weeks", note: "Review response to exercise and medicines." },
    relatedCalculators: ["bmi"],
    sources: [
      { name: "NICE guideline NG226: Osteoarthritis in over 16s, diagnosis and management", year: 2022 },
      { name: "OARSI guidelines for the non-surgical management of knee, hip, and polyarticular osteoarthritis", year: 2019 },
    ],
  },

  // ---- added with the statistical diagnosis model, so each of its nine diseases has a plan; unreviewed like the rest ----

  {
    id: "uncomplicated-malaria",
    name: "Uncomplicated malaria (adult)",
    category: "Infection",
    aliases: [
      "malaria", "uncomplicated malaria", "vivax malaria", "falciparum malaria", "mixed malaria", "plasmodium vivax", "plasmodium falciparum",
      "p vivax", "p falciparum", "plasmodium infection",
    ],
    excludes: ["severe", "cerebral", "complicated", "prophylaxis", "chemoprophylaxis", "prevention", "vaccine"],
    appliesTo: { minAge: 18 },
    summary:
      "Confirm with a blood film or rapid diagnostic test before treating. Artemether-lumefantrine treats every species; for P. vivax add primaquine " +
      "after a normal G6PD test to prevent relapse. Most malaria in Pakistan is P. vivax.",
    nonDrug: [
      "Microscopy (thick and thin film) or a rapid diagnostic test before the first dose; note the species",
      "Paracetamol for fever, oral fluids, mosquito nets and repellent",
      "Notify the case to the district health office (malaria is notifiable in Pakistan)",
    ],
    regimens: [
      {
        id: "malaria-artemether-lumefantrine",
        label: "Artemether-lumefantrine (all species)",
        line: "first",
        when: "Confirmed uncomplicated malaria of any species, including P. falciparum, mixed infection or a species not identified.",
        drugs: [
          {
            drugName: "Artemether-lumefantrine",
            dose: "80/480 mg",
            route: "Oral",
            frequency: "Twice daily",
            duration: "3 days",
            note: "4 tablets of 20/120 mg (adults 35 kg and over) at 0 and 8 hours, then twice daily on days 2 and 3: 6 doses in all. Take with fatty food or milk.",
          },
        ],
        cautions: [
          "Repeat the dose if the patient vomits within 30 minutes.",
          "Prolongs the QT interval: check the interaction flags (macrolides, quinolones, ondansetron).",
          "Rifampicin makes it ineffective: choose another antimalarial for a patient on TB treatment.",
          "Chloroquine is still used for P. vivax in some districts: follow the national programme's current advice.",
        ],
      },
      {
        id: "malaria-primaquine",
        label: "Primaquine radical cure (P. vivax or P. ovale)",
        line: "add-on",
        when: "Confirmed P. vivax or P. ovale, after a G6PD test shows normal activity, to clear the liver stage and prevent relapse.",
        drugs: [
          { drugName: "Primaquine", dose: "15 mg", route: "Oral", frequency: "Once daily", duration: "14 days", note: "0.25 mg/kg daily with food. Some programmes use 0.5 mg/kg (30 mg) for 7 or 14 days." },
        ],
        cautions: [
          "Never give without a G6PD test: severe haemolysis in deficiency, which is common in Pakistan.",
          "Not in pregnancy or while breastfeeding an infant of unknown G6PD status: defer until later.",
          "Stop and review if the urine turns dark or the patient becomes pale or breathless.",
        ],
      },
    ],
    monitoring: [
      "Fever and symptoms at 48-72 hours; repeat the film if the patient is not improving",
      "Haemoglobin if the patient is pale or has a heavy parasite load",
      "Return at once if fever comes back within 4 weeks (relapse or treatment failure)",
    ],
    redFlags: [
      "Severe malaria: confusion or drowsiness, convulsions, prostration, breathing difficulty, shock, jaundice, bleeding, dark (cola) urine, " +
        "haemoglobin under 7 g/dL, glucose under 40 mg/dL, very little urine: admit for intravenous artesunate.",
      "Unable to keep tablets down: admit.",
      "Pregnancy: treat promptly and refer; falciparum malaria in pregnancy is dangerous for mother and baby.",
    ],
    followUp: { interval: "48-72 hours", note: "Review the response; again on day 28 or at once if fever returns." },
    relatedCalculators: [],
    sources: [{ name: "WHO Guidelines for malaria", year: 2023 }],
  },

  {
    id: "pulmonary-tuberculosis",
    name: "Pulmonary tuberculosis, drug-susceptible (adult)",
    category: "Infection",
    aliases: ["pulmonary tuberculosis", "tuberculosis", "pulmonary tb", "tb", "koch", "kochs", "smear positive tb", "sputum positive tuberculosis"],
    excludes: [
      "mdr", "xdr", "rr", "resistant", "resistance", "latent", "ltbi", "meningitis", "meningeal", "miliary", "spinal", "pott", "spine",
      "extrapulmonary", "abdominal", "pericardial", "child", "contact", "screening", "vaccine", "bcg",
    ],
    appliesTo: { minAge: 18 },
    summary:
      "Confirm with Xpert MTB/RIF (GeneXpert) on sputum, which also detects rifampicin resistance, and register the patient with the National TB " +
      "Control Programme: it supplies free weight-banded fixed-dose tablets and supervises treatment (DOTS). The regimen is 2 months of " +
      "rifampicin, isoniazid, pyrazinamide and ethambutol, then 4 months of rifampicin and isoniazid.",
    nonDrug: [
      "Sputum Xpert MTB/RIF and smear; chest X-ray; HIV test and blood glucose at diagnosis",
      "Register with the National TB Control Programme (TB is notifiable); a treatment supporter observes doses",
      "Cover the mouth when coughing, ventilate rooms, screen household contacts",
      "Nutrition support where needed",
    ],
    regimens: [
      {
        id: "tb-intensive-hrze",
        label: "Intensive phase: rifampicin, isoniazid, pyrazinamide, ethambutol (HRZE)",
        line: "first",
        when: "Newly diagnosed drug-susceptible pulmonary TB (rifampicin resistance not detected). Doses shown for 55-70 kg.",
        drugs: [
          { drugName: "Rifampicin", dose: "600 mg", route: "Oral", frequency: "Once daily", duration: "2 months", note: "Given as fixed-dose tablets (R150/H75/Z400/E275): 3 tablets for 38-54 kg, 4 for 55-70 kg, 5 above 70 kg." },
          { drugName: "Isoniazid", dose: "300 mg", route: "Oral", frequency: "Once daily", duration: "2 months", note: "Part of the same fixed-dose tablets." },
          { drugName: "Pyrazinamide", dose: "1600 mg", route: "Oral", frequency: "Once daily", duration: "2 months", note: "Part of the same fixed-dose tablets." },
          { drugName: "Ethambutol", dose: "1100 mg", route: "Oral", frequency: "Once daily", duration: "2 months", note: "Part of the same fixed-dose tablets." },
        ],
        cautions: [
          "Take on an empty stomach, every day; missed doses breed resistance.",
          "Rifampicin colours urine and tears orange, and makes hormonal contraception, warfarin, many antiretrovirals and some antimalarials ineffective: check the interaction flags.",
          "Hepatotoxic: stop all drugs and check liver enzymes if jaundice, vomiting or abdominal pain appear.",
          "Ethambutol: ask about blurred vision or colour change at every visit.",
        ],
      },
      {
        id: "tb-continuation-hr",
        label: "Continuation phase: rifampicin and isoniazid (HR)",
        line: "first",
        when: "After the 2-month intensive phase, once the sputum shows response. Doses shown for 55-70 kg.",
        drugs: [
          { drugName: "Rifampicin", dose: "600 mg", route: "Oral", frequency: "Once daily", duration: "4 months", note: "Fixed-dose tablets (R150/H75) by weight band." },
          { drugName: "Isoniazid", dose: "300 mg", route: "Oral", frequency: "Once daily", duration: "4 months", note: "Part of the same fixed-dose tablets." },
        ],
        cautions: ["A sputum smear still positive at the end of month 2 or 5: test for drug resistance."],
      },
      {
        id: "tb-pyridoxine",
        label: "Pyridoxine to prevent isoniazid neuropathy",
        line: "add-on",
        when: "Patients at risk of neuropathy: diabetes, alcohol use, malnutrition, chronic kidney disease, HIV, pregnancy or breastfeeding.",
        drugs: [{ drugName: "Pyridoxine", dose: "25 mg", route: "Oral", frequency: "Once daily", duration: "6 months", note: "For the whole time isoniazid is given." }],
        cautions: ["Tingling or numbness in the feet despite pyridoxine: review."],
      },
    ],
    monitoring: [
      "Sputum smear at the end of months 2, 5 and 6",
      "Weight monthly (doses follow weight bands)",
      "Liver enzymes at baseline in those at risk (liver disease, alcohol, HIV, age over 60) and whenever symptoms suggest hepatitis",
      "Visual acuity and colour vision while on ethambutol",
    ],
    redFlags: [
      "Coughing up large amounts of blood, breathlessness at rest or low oxygen saturation: admit.",
      "Jaundice, persistent vomiting or abdominal pain on treatment: drug-induced hepatitis; stop all TB drugs and check liver enzymes the same day.",
      "Blurred vision or loss of colour vision: stop ethambutol and refer to an eye specialist.",
      "Rifampicin resistance on Xpert, previous TB treatment, or contact with drug-resistant TB: refer to a programmatic management of drug-resistant TB (PMDT) site.",
    ],
    followUp: { interval: "Monthly", note: "At least monthly through the 6 months; sooner for side effects." },
    relatedCalculators: [],
    sources: [{ name: "WHO consolidated guidelines on tuberculosis. Module 4: treatment (drug-susceptible tuberculosis treatment)", year: 2022 }],
  },

  {
    id: "acute-viral-hepatitis",
    name: "Acute viral hepatitis A or E (adult)",
    category: "Gastrointestinal",
    aliases: ["acute viral hepatitis", "viral hepatitis", "hepatitis a", "hepatitis e", "hav", "hev", "acute hepatitis", "infectious hepatitis"],
    // hepatitis B, C and D, and non-viral hepatitis, need different care; pregnancy with hepatitis E is an emergency
    excludes: [
      "b", "c", "d", "hbv", "hcv", "chronic", "alcoholic", "autoimmune", "drug induced", "ischaemic", "ischemic", "fulminant", "failure",
      "pregnancy", "pregnant", "vaccine", "vaccination",
    ],
    appliesTo: { minAge: 18, notPregnant: true },
    summary:
      "There is no antiviral for hepatitis A or E: most adults recover over 4-8 weeks with rest, fluids and food. Confirm with IgM anti-HAV and " +
      "IgM anti-HEV, avoid alcohol and liver-toxic drugs, and watch for liver failure.",
    nonDrug: [
      "IgM anti-HAV and IgM anti-HEV, with HBsAg and anti-HCV to exclude other causes; liver enzymes, bilirubin and INR",
      "Rest, oral fluids, small frequent meals; no alcohol until the liver tests are normal",
      "Hand washing and safe water; hepatitis A vaccine for unvaccinated household contacts",
    ],
    regimens: [
      {
        id: "hepatitis-paracetamol-low-dose",
        label: "Paracetamol at a reduced maximum",
        line: "first",
        when: "Fever, headache or body aches.",
        drugs: [{ drugName: "Paracetamol", dose: "500 mg", route: "Oral", frequency: "As needed (PRN)", duration: "Until symptoms settle", note: "500 mg up to every 6 hours; no more than 2 g in 24 hours while the liver is inflamed." }],
        cautions: [
          "Keep to 2 g a day or less.",
          "Avoid NSAIDs (bleeding and kidney risk), sedatives, herbal remedies and any drug that is not needed.",
        ],
      },
      {
        id: "hepatitis-antiemetic",
        label: "Antiemetic for vomiting",
        line: "add-on",
        when: "Vomiting that stops the patient eating or drinking.",
        drugs: [{ drugName: "Ondansetron", dose: "4 mg", route: "Oral", frequency: "As needed (PRN)", duration: "1-3 days", note: "4 mg every 8 hours as needed, maximum 3 doses a day." }],
        cautions: ["Prolongs the QT interval.", "Unable to keep fluids down: admit for intravenous fluids."],
      },
    ],
    monitoring: [
      "Liver enzymes, bilirubin and INR (or prothrombin time) at diagnosis and weekly until falling",
      "Blood glucose if the patient is vomiting or not eating",
      "Mental state at every contact (early encephalopathy)",
    ],
    redFlags: [
      "Confusion, drowsiness, a flapping tremor, INR above 1.5, bleeding or low blood glucose: acute liver failure, admit at once.",
      "Pregnancy with hepatitis E: high risk of liver failure; refer urgently.",
      "Jaundice still deepening after 2 weeks, or lasting more than 4-6 weeks, or with weight loss: investigate for another cause.",
      "Persistent vomiting with dehydration: admit for intravenous fluids.",
    ],
    followUp: { interval: "1 week", note: "Weekly with liver tests until they are clearly improving." },
    relatedCalculators: [],
    sources: [
      { name: "WHO fact sheet: Hepatitis A", year: 2023 },
      { name: "WHO fact sheet: Hepatitis E", year: 2023 },
    ],
  },

  {
    id: "common-cold",
    name: "Common cold / viral upper respiratory tract infection (adult)",
    category: "Infection",
    aliases: [
      // plain "cold" is not an alias: "cold abscess", "cold sore" and "cold agglutinin disease" are different conditions
      "common cold", "coryza", "viral upper respiratory tract infection", "viral upper respiratory infection", "upper respiratory tract infection",
      "upper respiratory infection", "urti", "uri", "acute nasopharyngitis", "acute rhinitis",
    ],
    excludes: ["bacterial", "sinusitis", "pneumonia", "otitis", "influenza", "flu", "covid", "allergic", "chronic", "sore"],
    appliesTo: { minAge: 18 },
    summary: "A self-limiting viral infection that settles in 7-10 days. Antibiotics do not help and should not be prescribed: treat the symptoms.",
    nonDrug: [
      "Rest, plenty of fluids; honey in warm water for cough (adults)",
      "Saline nose drops or steam inhalation for congestion",
      "Hand washing; cover coughs and sneezes",
      "Explain the usual course (cough can last 2-3 weeks) and that antibiotics will not help",
    ],
    regimens: [
      {
        id: "cold-paracetamol",
        label: "Paracetamol",
        line: "first",
        when: "Fever, sore throat or body aches.",
        drugs: [{ drugName: "Paracetamol", dose: "1 g", route: "Oral", frequency: "As needed (PRN)", duration: "Up to 5 days", note: "1 g up to every 6 hours; no more than 4 g in 24 hours." }],
        cautions: ["Lower the dose in liver disease or low body weight."],
      },
      {
        id: "cold-ibuprofen",
        label: "Ibuprofen",
        line: "alternative",
        when: "When paracetamol alone is not enough and dengue is not possible.",
        drugs: [{ drugName: "Ibuprofen", dose: "400 mg", route: "Oral", frequency: "Three times daily", duration: "3 days", note: "Take with food." }],
        cautions: [
          "Never give an NSAID while dengue is possible (fever with body aches or rash, especially in the dengue season): it raises the bleeding risk.",
          "Avoid in asthma made worse by NSAIDs, peptic ulcer, kidney disease, heart failure and pregnancy.",
        ],
      },
    ],
    monitoring: ["Symptoms should improve within 7-10 days"],
    redFlags: [
      "Breathlessness, chest pain, oxygen saturation under 94% or fever lasting more than 3 days: assess for pneumonia.",
      "Fever with severe body aches, pain behind the eyes or a rash: test for dengue and avoid NSAIDs.",
      "Symptoms beyond 10 days, or worsening after initial improvement with facial pain: consider bacterial sinusitis.",
      "Stiff neck, confusion or a non-blanching rash: emergency.",
    ],
    followUp: { interval: "As needed", note: "Return if not better in 10 days or any red flag appears." },
    relatedCalculators: [],
    sources: [{ name: "NICE clinical guideline CG69: Respiratory tract infections (self-limiting): prescribing antibiotics", year: 2008 }],
  },
];

const byId = new Map(GUIDELINES.map((g) => [g.id, g]));

module.exports = { GUIDELINES, REVIEW_STATUS, getGuideline: (id) => byId.get(id) ?? null };
