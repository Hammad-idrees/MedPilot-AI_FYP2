/**
 * Rule-based Drug Safety Database
 * Covers the most common drugs used for: Diabetes, Hypertension, Heart Failure,
 * CAD, AF, CKD, Asthma/COPD, Peptic Ulcer, Gout, Liver Disease, Epilepsy,
 * Depression/Anxiety, Hyperlipidemia, Hypothyroidism, Infections.
 *
 * All interactions are bidirectional (a↔b).
 * Severity: "critical" | "warning" | "info"
 */

// ─────────────────────────────────────────────
// 1. DRUG–DRUG INTERACTIONS
// ─────────────────────────────────────────────
const INTERACTIONS = [
  // ── Anticoagulants ──
  { a: "warfarin",      b: "aspirin",          severity: "critical", msg: "Warfarin + Aspirin — major bleeding risk. Concurrent use should be avoided or monitored intensively with INR checks." },
  { a: "warfarin",      b: "ibuprofen",        severity: "critical", msg: "Warfarin + Ibuprofen — NSAIDs potentiate anticoagulant effect and cause GI bleeding; avoid combination." },
  { a: "warfarin",      b: "diclofenac",       severity: "critical", msg: "Warfarin + Diclofenac — significant increase in bleeding risk; use paracetamol instead for analgesia." },
  { a: "warfarin",      b: "naproxen",         severity: "critical", msg: "Warfarin + Naproxen — potentiation of anticoagulant effect; GI bleed risk." },
  { a: "warfarin",      b: "metronidazole",    severity: "critical", msg: "Warfarin + Metronidazole — metronidazole inhibits warfarin metabolism; INR can rise dangerously." },
  { a: "warfarin",      b: "amiodarone",       severity: "critical", msg: "Warfarin + Amiodarone — amiodarone inhibits warfarin metabolism; potent INR increase." },
  { a: "warfarin",      b: "fluconazole",      severity: "critical", msg: "Warfarin + Fluconazole — fluconazole strongly inhibits warfarin metabolism; risk of major bleeding." },
  { a: "warfarin",      b: "clarithromycin",   severity: "critical", msg: "Warfarin + Clarithromycin — CYP2C9 inhibition increases warfarin levels; monitor INR closely." },
  { a: "warfarin",      b: "azithromycin",     severity: "warning",  msg: "Warfarin + Azithromycin — may increase warfarin effect; monitor INR during and after course." },
  { a: "warfarin",      b: "trimethoprim",     severity: "warning",  msg: "Warfarin + Trimethoprim — CYP2C9 inhibition; check INR within 5–7 days of starting trimethoprim." },
  { a: "warfarin",      b: "ciprofloxacin",    severity: "warning",  msg: "Warfarin + Ciprofloxacin — may enhance anticoagulant effect; monitor INR." },
  { a: "warfarin",      b: "omeprazole",       severity: "info",     msg: "Warfarin + Omeprazole — minor CYP interaction; periodic INR monitoring advised." },
  { a: "warfarin",      b: "carbamazepine",    severity: "warning",  msg: "Warfarin + Carbamazepine — carbamazepine induces CYP450, reducing warfarin levels; INR may fall." },
  { a: "warfarin",      b: "rifampicin",       severity: "critical", msg: "Warfarin + Rifampicin — powerful CYP inducer; warfarin levels drop dramatically, loss of anticoagulation." },

  // ── Antimalarials (added with the malaria guideline; unreviewed) ──
  { a: "artemether lumefantrine", b: "rifampicin",     severity: "critical", msg: "Artemether-lumefantrine + Rifampicin — rifampicin sharply lowers artemether and lumefantrine levels; risk of treatment failure. Use another antimalarial." },
  { a: "artemether lumefantrine", b: "clarithromycin", severity: "warning",  msg: "Artemether-lumefantrine + Clarithromycin — CYP3A4 inhibition raises lumefantrine levels and both prolong the QT interval; avoid or monitor the ECG." },

  // ── Dual antiplatelet ──
  { a: "clopidogrel",   b: "aspirin",          severity: "warning",  msg: "Dual antiplatelet therapy — effective after ACS/stent but significantly increases bleeding risk; duration should be limited." },
  { a: "clopidogrel",   b: "omeprazole",       severity: "warning",  msg: "Clopidogrel + Omeprazole — omeprazole reduces clopidogrel activation (CYP2C19); consider pantoprazole instead." },
  { a: "clopidogrel",   b: "esomeprazole",     severity: "warning",  msg: "Clopidogrel + Esomeprazole — CYP2C19 inhibition reduces antiplatelet efficacy; use pantoprazole or lansoprazole." },

  // ── Statins ──
  { a: "simvastatin",   b: "clarithromycin",   severity: "critical", msg: "Simvastatin + Clarithromycin — CYP3A4 inhibition dramatically raises simvastatin levels; high risk of myopathy/rhabdomyolysis. Suspend simvastatin." },
  { a: "atorvastatin",  b: "clarithromycin",   severity: "warning",  msg: "Atorvastatin + Clarithromycin — increased atorvastatin levels; use lowest effective dose or temporary suspension." },
  { a: "simvastatin",   b: "amiodarone",       severity: "critical", msg: "Simvastatin + Amiodarone — risk of myopathy and rhabdomyolysis; do not exceed simvastatin 20 mg/day." },
  { a: "simvastatin",   b: "fluconazole",      severity: "critical", msg: "Simvastatin + Fluconazole — CYP3A4 inhibition; major rhabdomyolysis risk; suspend simvastatin during azole therapy." },
  { a: "simvastatin",   b: "verapamil",        severity: "warning",  msg: "Simvastatin + Verapamil — increased simvastatin levels; limit simvastatin to 20 mg/day." },
  { a: "simvastatin",   b: "diltiazem",        severity: "warning",  msg: "Simvastatin + Diltiazem — CYP3A4 inhibition; limit simvastatin to 40 mg/day." },

  // ── ACE inhibitor / ARB + potassium ──
  { a: "lisinopril",    b: "losartan",         severity: "critical", msg: "ACE inhibitor + ARB (dual RAS blockade) — risk of hyperkalaemia, hypotension, and acute kidney injury; avoid combination." },
  { a: "lisinopril",    b: "valsartan",        severity: "critical", msg: "ACE inhibitor + ARB — dual RAS blockade; hyperkalaemia, hypotension, AKI risk." },
  { a: "enalapril",     b: "losartan",         severity: "critical", msg: "ACE inhibitor + ARB — dual RAS blockade; avoid concurrent use." },
  { a: "ramipril",      b: "losartan",         severity: "critical", msg: "ACE inhibitor + ARB — dual RAS blockade; avoid concurrent use." },
  { a: "lisinopril",    b: "spironolactone",   severity: "critical", msg: "ACE inhibitor + Spironolactone — serious hyperkalaemia risk; monitor potassium closely if combination unavoidable." },
  { a: "enalapril",     b: "spironolactone",   severity: "critical", msg: "ACE inhibitor + Spironolactone — hyperkalaemia risk; requires close monitoring." },
  { a: "ramipril",      b: "spironolactone",   severity: "critical", msg: "ACE inhibitor + Spironolactone — hyperkalaemia risk." },
  { a: "losartan",      b: "spironolactone",   severity: "critical", msg: "ARB + Spironolactone — hyperkalaemia risk; potassium monitoring required." },

  // ── Beta-blockers + calcium channel blockers ──
  { a: "bisoprolol",    b: "verapamil",        severity: "critical", msg: "Beta-blocker + Verapamil — risk of severe bradycardia and heart block; avoid combination." },
  { a: "metoprolol",    b: "verapamil",        severity: "critical", msg: "Beta-blocker + Verapamil — severe bradycardia/heart block risk; avoid." },
  { a: "atenolol",      b: "verapamil",        severity: "critical", msg: "Beta-blocker + Verapamil — risk of AV block and cardiac arrest." },
  { a: "bisoprolol",    b: "diltiazem",        severity: "warning",  msg: "Beta-blocker + Diltiazem — additive negative chronotropic and dromotropic effect; monitor heart rate and BP." },
  { a: "metoprolol",    b: "diltiazem",        severity: "warning",  msg: "Beta-blocker + Diltiazem — may cause bradycardia; monitor carefully." },

  // ── Digoxin ──
  { a: "digoxin",       b: "amiodarone",       severity: "critical", msg: "Digoxin + Amiodarone — amiodarone significantly increases digoxin levels; reduce digoxin dose by 50%, monitor levels." },
  { a: "digoxin",       b: "verapamil",        severity: "critical", msg: "Digoxin + Verapamil — verapamil raises digoxin concentration and adds AV node depression; risk of toxicity and heart block." },
  { a: "digoxin",       b: "diltiazem",        severity: "warning",  msg: "Digoxin + Diltiazem — elevated digoxin levels possible; monitor digoxin concentration and heart rate." },
  { a: "digoxin",       b: "spironolactone",   severity: "info",     msg: "Digoxin + Spironolactone — spironolactone may interfere with digoxin assay, falsely elevating reported levels." },

  // ── QT prolongation ──
  { a: "amiodarone",    b: "ciprofloxacin",    severity: "critical", msg: "Amiodarone + Ciprofloxacin — additive QT prolongation; risk of Torsades de Pointes." },
  { a: "amiodarone",    b: "azithromycin",     severity: "critical", msg: "Amiodarone + Azithromycin — additive QT prolongation; high risk of ventricular arrhythmia." },
  { a: "amiodarone",    b: "haloperidol",      severity: "critical", msg: "Amiodarone + Haloperidol — combined QT prolongation; avoid or monitor ECG closely." },
  { a: "ciprofloxacin", b: "haloperidol",      severity: "critical", msg: "Ciprofloxacin + Haloperidol — additive QT prolongation risk." },
  { a: "azithromycin",  b: "haloperidol",      severity: "critical", msg: "Azithromycin + Haloperidol — combined QTc prolongation; arrhythmia risk." },

  // ── Serotonin syndrome ──
  { a: "tramadol",      b: "sertraline",       severity: "critical", msg: "Tramadol + Sertraline — serotonin syndrome risk (agitation, hyperthermia, rigidity). Use an alternative analgesic." },
  { a: "tramadol",      b: "fluoxetine",       severity: "critical", msg: "Tramadol + Fluoxetine — serotonin syndrome risk; avoid combination." },
  { a: "tramadol",      b: "paroxetine",       severity: "critical", msg: "Tramadol + Paroxetine — serotonin syndrome and reduced tramadol efficacy (CYP2D6 inhibition)." },
  { a: "tramadol",      b: "amitriptyline",    severity: "critical", msg: "Tramadol + Amitriptyline — serotonin syndrome and additive CNS depression; avoid." },

  // ── Methotrexate ──
  { a: "methotrexate",  b: "ibuprofen",        severity: "critical", msg: "Methotrexate + Ibuprofen — NSAIDs reduce methotrexate clearance; serious risk of methotrexate toxicity." },
  { a: "methotrexate",  b: "diclofenac",       severity: "critical", msg: "Methotrexate + Diclofenac — methotrexate toxicity risk; avoid NSAIDs in patients on methotrexate." },
  { a: "methotrexate",  b: "naproxen",         severity: "critical", msg: "Methotrexate + Naproxen — NSAID-mediated reduction in methotrexate excretion; toxicity risk." },
  { a: "methotrexate",  b: "trimethoprim",     severity: "critical", msg: "Methotrexate + Trimethoprim (Co-trimoxazole) — additive antifolate effect; severe bone marrow suppression risk." },
  { a: "methotrexate",  b: "co-trimoxazole",   severity: "critical", msg: "Methotrexate + Co-trimoxazole — additive folate antagonism; life-threatening bone marrow suppression." },

  // ── Lithium ──
  { a: "lithium",       b: "ibuprofen",        severity: "critical", msg: "Lithium + Ibuprofen — NSAIDs reduce renal lithium clearance; lithium toxicity risk." },
  { a: "lithium",       b: "diclofenac",       severity: "critical", msg: "Lithium + Diclofenac — increased lithium levels; monitor closely or avoid." },
  { a: "lithium",       b: "naproxen",         severity: "critical", msg: "Lithium + Naproxen — NSAID-mediated lithium retention; toxicity risk." },
  { a: "lithium",       b: "furosemide",       severity: "critical", msg: "Lithium + Furosemide — sodium depletion from diuretic increases lithium reabsorption; toxicity risk." },
  { a: "lithium",       b: "hydrochlorothiazide", severity: "critical", msg: "Lithium + Thiazide — sodium loss causes lithium retention; monitor lithium levels." },

  // ── Theophylline ──
  { a: "theophylline",  b: "ciprofloxacin",    severity: "critical", msg: "Theophylline + Ciprofloxacin — CYP1A2 inhibition raises theophylline to toxic levels (seizures, arrhythmias)." },
  { a: "theophylline",  b: "clarithromycin",   severity: "warning",  msg: "Theophylline + Clarithromycin — moderately elevated theophylline levels; monitor." },
  { a: "theophylline",  b: "azithromycin",     severity: "info",     msg: "Theophylline + Azithromycin — mild interaction; monitor for theophylline side effects." },

  // ── Diabetes drugs ──
  { a: "metformin",     b: "furosemide",       severity: "warning",  msg: "Metformin + Furosemide — diuretic may impair renal function, reducing metformin clearance; monitor eGFR." },
  { a: "glibenclamide", b: "ciprofloxacin",    severity: "warning",  msg: "Sulfonylurea + Ciprofloxacin — increased risk of hypoglycaemia; monitor blood glucose." },
  { a: "glipizide",     b: "fluconazole",      severity: "warning",  msg: "Sulfonylurea + Fluconazole — CYP2C9 inhibition elevates sulfonylurea levels; hypoglycaemia risk." },
  { a: "glibenclamide", b: "fluconazole",      severity: "warning",  msg: "Glibenclamide + Fluconazole — increased hypoglycaemia risk via CYP2C9 inhibition." },

  // ── ACE inhibitors general ──
  { a: "lisinopril",    b: "ibuprofen",        severity: "warning",  msg: "ACE inhibitor + Ibuprofen — NSAID reduces antihypertensive effect and worsens renal function; avoid combination." },
  { a: "enalapril",     b: "ibuprofen",        severity: "warning",  msg: "ACE inhibitor + Ibuprofen — reduced antihypertensive efficacy and AKI risk." },
  { a: "ramipril",      b: "ibuprofen",        severity: "warning",  msg: "ACE inhibitor + Ibuprofen — avoid NSAIDs in patients on ACE inhibitors; paracetamol preferred." },

  // ── Antiepileptics ──
  { a: "carbamazepine", b: "valproate",        severity: "warning",  msg: "Carbamazepine + Valproate — complex pharmacokinetic interaction; carbamazepine may reduce valproate levels." },
  { a: "carbamazepine", b: "phenytoin",        severity: "warning",  msg: "Carbamazepine + Phenytoin — unpredictable bidirectional effects on levels; monitor drug concentrations." },
  { a: "carbamazepine", b: "fluoxetine",       severity: "warning",  msg: "Carbamazepine + Fluoxetine — fluoxetine inhibits carbamazepine metabolism; toxicity risk." },
  { a: "phenytoin",     b: "valproate",        severity: "warning",  msg: "Phenytoin + Valproate — valproate displaces phenytoin from protein binding; monitor free phenytoin." },
  { a: "phenytoin",     b: "fluconazole",      severity: "warning",  msg: "Phenytoin + Fluconazole — fluconazole inhibits phenytoin metabolism; phenytoin toxicity risk." },
  { a: "phenytoin",     b: "metronidazole",    severity: "warning",  msg: "Phenytoin + Metronidazole — elevated phenytoin levels; monitor for toxicity." },

  // ── Antifungal ──
  { a: "fluconazole",   b: "amiodarone",       severity: "critical", msg: "Fluconazole + Amiodarone — combined QT prolongation; risk of Torsades de Pointes." },

  // ── Levothyroxine ──
  { a: "levothyroxine", b: "amiodarone",       severity: "warning",  msg: "Levothyroxine + Amiodarone — amiodarone interferes with thyroid hormone metabolism; thyroid function monitoring needed." },
  { a: "levothyroxine", b: "carbamazepine",    severity: "warning",  msg: "Levothyroxine + Carbamazepine — carbamazepine increases levothyroxine clearance; hypothyroid symptoms may emerge." },

  // ── NSAIDs general ──
  { a: "aspirin",       b: "ibuprofen",        severity: "warning",  msg: "Aspirin + Ibuprofen — ibuprofen can block the antiplatelet effect of low-dose aspirin; take aspirin 2 hours before ibuprofen." },
  { a: "ibuprofen",     b: "prednisolone",     severity: "warning",  msg: "Ibuprofen + Corticosteroid — significantly increased GI ulceration risk; add PPI gastroprotection." },
  { a: "diclofenac",    b: "prednisolone",     severity: "warning",  msg: "Diclofenac + Prednisolone — combined GI toxicity risk; co-prescribe a PPI." },

  // ── Allopurinol ──
  { a: "allopurinol",   b: "amoxicillin",      severity: "warning",  msg: "Allopurinol + Amoxicillin — greatly increases risk of drug rash; avoid combination where possible." },
  { a: "allopurinol",   b: "ampicillin",       severity: "warning",  msg: "Allopurinol + Ampicillin — increased incidence of skin rash." },
  { a: "allopurinol",   b: "azathioprine",     severity: "critical", msg: "Allopurinol + Azathioprine — allopurinol inhibits azathioprine metabolism; severe toxicity. Reduce azathioprine to 25% of normal dose." },
];

// ─────────────────────────────────────────────
// 2. ALLERGY CROSS-REACTIVITY CLASSES
// ─────────────────────────────────────────────
const ALLERGY_CLASSES = {
  penicillin:     ["amoxicillin", "ampicillin", "flucloxacillin", "co-amoxiclav", "piperacillin", "cloxacillin", "phenoxymethylpenicillin"],
  cephalosporin:  ["cefuroxime", "cefalexin", "ceftriaxone", "cefazolin", "cefixime", "cefdinir"],
  sulfa:          ["sulfamethoxazole", "trimethoprim", "co-trimoxazole", "sulfadiazine"],
  nsaid:          ["ibuprofen", "diclofenac", "naproxen", "mefenamic acid", "indomethacin", "piroxicam", "celecoxib", "meloxicam", "aspirin"],
  quinolone:      ["ciprofloxacin", "levofloxacin", "moxifloxacin", "ofloxacin"],
  macrolide:      ["azithromycin", "clarithromycin", "erythromycin", "roxithromycin"],
  tetracycline:   ["doxycycline", "tetracycline", "minocycline"],
  statin:         ["atorvastatin", "simvastatin", "rosuvastatin", "pravastatin", "fluvastatin"],
  ace_inhibitor:  ["lisinopril", "enalapril", "ramipril", "perindopril", "captopril", "quinapril"],
  arb:            ["losartan", "valsartan", "candesartan", "irbesartan", "telmisartan", "olmesartan"],
  opioid:         ["tramadol", "morphine", "codeine", "oxycodone", "fentanyl", "pethidine"],
};

// ─────────────────────────────────────────────
// 3. CONTRAINDICATIONS BY DISEASE / CONDITION
// ─────────────────────────────────────────────
const CONTRAINDICATIONS = [
  // ── Chronic Kidney Disease / Renal Failure ──
  { drug: "metformin",         conditions: ["chronic kidney disease", "ckd", "renal failure", "renal impairment", "low egfr"],                                          severity: "critical", msg: "Metformin is contraindicated when eGFR < 30 mL/min — risk of potentially fatal lactic acidosis." },
  { drug: "ibuprofen",         conditions: ["chronic kidney disease", "ckd", "renal failure", "renal impairment"],                                                       severity: "critical", msg: "NSAIDs (Ibuprofen) are contraindicated in renal impairment — inhibit prostaglandin-dependent renal perfusion, precipitating acute kidney injury." },
  { drug: "diclofenac",        conditions: ["chronic kidney disease", "ckd", "renal failure", "renal impairment"],                                                       severity: "critical", msg: "NSAIDs (Diclofenac) are contraindicated in significant renal impairment — risk of acute kidney injury." },
  { drug: "naproxen",          conditions: ["chronic kidney disease", "ckd", "renal failure"],                                                                           severity: "critical", msg: "NSAIDs (Naproxen) contraindicated in renal failure — risk of AKI." },
  { drug: "nitrofurantoin",    conditions: ["chronic kidney disease", "ckd", "renal failure", "renal impairment"],                                                       severity: "critical", msg: "Nitrofurantoin is contraindicated when eGFR < 30 — inadequate urine concentrations and risk of peripheral neuropathy." },
  { drug: "spironolactone",    conditions: ["chronic kidney disease", "ckd", "renal failure"],                                                                           severity: "warning",  msg: "Spironolactone in CKD — significant hyperkalaemia risk; use with extreme caution; monitor potassium." },

  // ── Asthma ──
  { drug: "bisoprolol",        conditions: ["asthma", "reactive airways", "bronchospasm"],                                                                               severity: "critical", msg: "Non-selective beta-blocker / Bisoprolol should be avoided in asthma — may trigger severe bronchospasm." },
  { drug: "metoprolol",        conditions: ["asthma", "reactive airways"],                                                                                               severity: "warning",  msg: "Beta-blocker (Metoprolol) used with caution in asthma — cardioselective but can still provoke bronchospasm at higher doses." },
  { drug: "atenolol",          conditions: ["asthma", "reactive airways"],                                                                                               severity: "warning",  msg: "Beta-blocker (Atenolol) should be used with caution in asthmatic patients." },
  { drug: "ibuprofen",         conditions: ["asthma", "aspirin-sensitive asthma", "nsaid-sensitive asthma"],                                                             severity: "critical", msg: "Ibuprofen / NSAIDs contraindicated in aspirin-sensitive asthma — risk of severe bronchospasm." },
  { drug: "aspirin",           conditions: ["aspirin-sensitive asthma", "nsaid-sensitive asthma"],                                                                       severity: "critical", msg: "Aspirin is contraindicated in aspirin-sensitive asthma — risk of severe bronchospasm and anaphylaxis." },

  // ── COPD ──
  { drug: "bisoprolol",        conditions: ["copd", "chronic obstructive pulmonary disease"],                                                                            severity: "warning",  msg: "Bisoprolol in COPD — use with caution; may worsen airflow obstruction in some patients." },

  // ── Peptic Ulcer / GI Bleeding ──
  { drug: "ibuprofen",         conditions: ["peptic ulcer", "gastric ulcer", "duodenal ulcer", "gi bleed", "gastrointestinal bleed"],                                    severity: "critical", msg: "NSAIDs (Ibuprofen) contraindicated in active peptic ulcer or GI bleeding — can worsen ulceration and precipitate GI haemorrhage." },
  { drug: "diclofenac",        conditions: ["peptic ulcer", "gastric ulcer", "gi bleed"],                                                                                severity: "critical", msg: "Diclofenac contraindicated in peptic ulcer disease." },
  { drug: "aspirin",           conditions: ["peptic ulcer", "gastric ulcer", "gi bleed"],                                                                                severity: "warning",  msg: "Aspirin should be used with extreme caution in peptic ulcer disease — add PPI cover if clinically essential." },
  { drug: "prednisolone",      conditions: ["peptic ulcer", "gastric ulcer", "gi bleed"],                                                                                severity: "warning",  msg: "Corticosteroids (Prednisolone) in peptic ulcer — risk of GI bleeding; co-prescribe a PPI." },
  { drug: "naproxen",          conditions: ["peptic ulcer", "gastric ulcer", "gi bleed"],                                                                                severity: "critical", msg: "Naproxen contraindicated in active peptic ulcer or history of GI bleeding." },

  // ── Diabetes ──
  { drug: "prednisolone",      conditions: ["diabetes", "type 1 diabetes", "type 2 diabetes", "type 2 dm", "t2dm", "dm"],                                               severity: "warning",  msg: "Corticosteroids (Prednisolone) worsen glycaemic control in diabetic patients — expect blood glucose to rise; may need insulin or dose adjustment." },
  { drug: "hydrochlorothiazide", conditions: ["diabetes", "type 2 diabetes", "t2dm"],                                                                                   severity: "info",     msg: "Thiazide diuretics can cause hyperglycaemia — monitor blood glucose in diabetic patients." },
  { drug: "olanzapine",        conditions: ["diabetes", "type 2 diabetes", "t2dm"],                                                                                     severity: "warning",  msg: "Olanzapine in diabetes — associated with significant weight gain and worsening glycaemic control." },

  // ── Heart Failure ──
  { drug: "ibuprofen",         conditions: ["heart failure", "cardiac failure", "ccf", "congestive cardiac failure", "congestive heart failure"],                        severity: "critical", msg: "NSAIDs (Ibuprofen) are contraindicated in heart failure — cause sodium/water retention and reduce the efficacy of diuretics and ACE inhibitors." },
  { drug: "diclofenac",        conditions: ["heart failure", "cardiac failure", "ccf"],                                                                                  severity: "critical", msg: "Diclofenac contraindicated in heart failure — worsens fluid retention and renal perfusion." },
  { drug: "naproxen",          conditions: ["heart failure", "cardiac failure", "ccf"],                                                                                  severity: "critical", msg: "NSAIDs contraindicated in heart failure." },
  { drug: "verapamil",         conditions: ["heart failure", "cardiac failure", "ccf", "systolic heart failure", "reduced ejection fraction", "hfref"],                 severity: "critical", msg: "Verapamil is contraindicated in systolic heart failure (HFrEF) — negative inotropy can precipitate acute decompensation." },
  { drug: "diltiazem",         conditions: ["heart failure", "cardiac failure", "ccf", "systolic heart failure", "hfref"],                                               severity: "critical", msg: "Diltiazem contraindicated in systolic heart failure — negative inotropic effect can worsen LV function." },

  // ── Gout ──
  { drug: "hydrochlorothiazide", conditions: ["gout", "hyperuricaemia", "hyperuricemia"],                                                                                severity: "warning",  msg: "Thiazide diuretics raise uric acid levels — can precipitate or worsen gout; consider switching to an alternative diuretic." },
  { drug: "furosemide",        conditions: ["gout", "hyperuricaemia", "hyperuricemia"],                                                                                  severity: "warning",  msg: "Loop diuretics (Furosemide) can raise uric acid — use with caution in gout; monitor uric acid levels." },
  { drug: "aspirin",           conditions: ["gout", "hyperuricaemia"],                                                                                                   severity: "warning",  msg: "Low-dose aspirin reduces uric acid excretion — may exacerbate gout. Use analgesic doses only if unavoidable." },

  // ── Liver Disease ──
  { drug: "methotrexate",      conditions: ["liver disease", "cirrhosis", "hepatic impairment", "hepatitis", "alcoholic liver disease"],                                severity: "critical", msg: "Methotrexate is hepatotoxic and contraindicated in pre-existing liver disease." },
  { drug: "atorvastatin",      conditions: ["liver disease", "cirrhosis", "hepatic impairment", "active liver disease"],                                                severity: "critical", msg: "Statins (Atorvastatin) contraindicated in active liver disease or unexplained persistent elevated liver enzymes." },
  { drug: "simvastatin",       conditions: ["liver disease", "cirrhosis", "hepatic impairment", "active liver disease"],                                                severity: "critical", msg: "Simvastatin contraindicated in active hepatic disease." },
  { drug: "paracetamol",       conditions: ["liver disease", "cirrhosis", "alcoholic liver disease"],                                                                   severity: "warning",  msg: "Paracetamol in hepatic disease — maximum daily dose must be reduced (max 2 g/day); regular doses can cause hepatotoxicity." },
  { drug: "fluconazole",       conditions: ["liver disease", "hepatic impairment"],                                                                                      severity: "warning",  msg: "Fluconazole in hepatic impairment — risk of further liver damage; monitor LFTs closely." },
  { drug: "rifampicin",        conditions: ["liver disease", "hepatic impairment"],                                                                                      severity: "warning",  msg: "Rifampicin is hepatotoxic — use with extreme caution in liver disease; regular LFT monitoring required." },

  // ── Epilepsy / Seizure Disorders ──
  { drug: "tramadol",          conditions: ["epilepsy", "seizure disorder", "seizures"],                                                                                  severity: "critical", msg: "Tramadol lowers seizure threshold and can precipitate seizures — avoid in patients with epilepsy." },
  { drug: "ciprofloxacin",     conditions: ["epilepsy", "seizure disorder", "seizures"],                                                                                  severity: "warning",  msg: "Quinolones (Ciprofloxacin) can lower seizure threshold — use with caution in epileptic patients." },
  { drug: "metronidazole",     conditions: ["epilepsy", "seizure disorder", "seizures"],                                                                                  severity: "warning",  msg: "Metronidazole may lower seizure threshold; use cautiously in epilepsy." },

  // ── Pregnancy ──
  { drug: "warfarin",          conditions: ["pregnancy", "pregnant"],                                                                                                     severity: "critical", msg: "Warfarin is teratogenic — contraindicated in the first trimester (and should be avoided throughout); use heparin instead." },
  { drug: "methotrexate",      conditions: ["pregnancy", "pregnant"],                                                                                                     severity: "critical", msg: "Methotrexate is a known teratogen and abortifacient — absolutely contraindicated in pregnancy." },
  { drug: "lisinopril",        conditions: ["pregnancy", "pregnant"],                                                                                                     severity: "critical", msg: "ACE inhibitors are contraindicated in pregnancy — cause foetal renal dysplasia and oligohydramnios." },
  { drug: "enalapril",         conditions: ["pregnancy", "pregnant"],                                                                                                     severity: "critical", msg: "ACE inhibitors contraindicated in pregnancy." },
  { drug: "losartan",          conditions: ["pregnancy", "pregnant"],                                                                                                     severity: "critical", msg: "ARBs are contraindicated in pregnancy — foetotoxic in 2nd and 3rd trimesters." },
  { drug: "ibuprofen",         conditions: ["pregnancy", "pregnant"],                                                                                                     severity: "critical", msg: "NSAIDs (Ibuprofen) contraindicated in pregnancy (especially 3rd trimester) — premature closure of ductus arteriosus." },
  { drug: "doxycycline",       conditions: ["pregnancy", "pregnant"],                                                                                                     severity: "critical", msg: "Tetracyclines (Doxycycline) contraindicated in pregnancy — cause teeth discolouration and impair foetal bone development." },
  { drug: "ciprofloxacin",     conditions: ["pregnancy", "pregnant"],                                                                                                     severity: "warning",  msg: "Ciprofloxacin should be avoided in pregnancy — animal studies show cartilage toxicity." },
  { drug: "atorvastatin",      conditions: ["pregnancy", "pregnant"],                                                                                                     severity: "critical", msg: "Statins are contraindicated in pregnancy — impair foetal cholesterol synthesis." },

  // ── Antimalarials and anti-tuberculosis drugs (added with the malaria and tuberculosis guidelines; unreviewed) ──
  { drug: "primaquine",        conditions: ["g6pd deficiency", "g6pd deficient", "g6pd"],                                                                                severity: "critical", msg: "Primaquine causes haemolysis in G6PD deficiency — test G6PD before giving it; do not give if deficient (or use the weekly regimen under specialist advice)." },
  { drug: "primaquine",        conditions: ["pregnancy", "pregnant", "breastfeeding"],                                                                                   severity: "critical", msg: "Primaquine is contraindicated in pregnancy and while breastfeeding an infant of unknown G6PD status — defer radical cure." },
  { drug: "isoniazid",         conditions: ["liver disease", "hepatic impairment", "active liver disease", "cirrhosis"],                                                severity: "warning",  msg: "Isoniazid is hepatotoxic — in liver disease monitor liver function closely and seek specialist advice on the regimen." },
  { drug: "pyrazinamide",      conditions: ["liver disease", "hepatic impairment", "active liver disease", "cirrhosis"],                                                severity: "warning",  msg: "Pyrazinamide is the most hepatotoxic first-line TB drug — avoid in significant liver disease; seek specialist advice." },
  { drug: "pyrazinamide",      conditions: ["gout", "hyperuricaemia", "hyperuricemia"],                                                                                  severity: "warning",  msg: "Pyrazinamide raises uric acid and can precipitate gout — monitor and treat symptoms." },
  { drug: "ethambutol",        conditions: ["optic neuritis", "visual impairment", "visual loss"],                                                                       severity: "warning",  msg: "Ethambutol can cause optic neuritis — check visual acuity and colour vision before and during treatment." },

  // ── Bradycardia / Heart Block ──
  { drug: "bisoprolol",        conditions: ["bradycardia", "heart block", "second degree av block", "third degree av block", "complete heart block"],                   severity: "critical", msg: "Beta-blockers contraindicated in significant bradycardia or high-degree AV block." },
  { drug: "verapamil",         conditions: ["bradycardia", "heart block"],                                                                                               severity: "critical", msg: "Verapamil contraindicated in bradycardia or AV block — further suppresses cardiac conduction." },
  { drug: "digoxin",           conditions: ["heart block", "second degree av block", "third degree av block", "complete heart block"],                                   severity: "critical", msg: "Digoxin contraindicated in high-degree AV block." },
];

// ─────────────────────────────────────────────
// 4. DRUG CLASS GROUPS (duplicate therapy)
// ─────────────────────────────────────────────
const DRUG_CLASSES = [
  { name: "Statin",                drugs: ["atorvastatin", "simvastatin", "rosuvastatin", "pravastatin", "fluvastatin", "pitavastatin"] },
  { name: "ACE Inhibitor",         drugs: ["lisinopril", "enalapril", "ramipril", "perindopril", "captopril", "quinapril", "trandolapril"] },
  { name: "ARB",                   drugs: ["losartan", "valsartan", "candesartan", "irbesartan", "telmisartan", "olmesartan", "azilsartan"] },
  { name: "PPI",                   drugs: ["omeprazole", "pantoprazole", "lansoprazole", "esomeprazole", "rabeprazole", "dexlansoprazole"] },
  { name: "Beta-blocker",          drugs: ["bisoprolol", "metoprolol", "atenolol", "carvedilol", "nebivolol", "propranolol", "labetolol"] },
  { name: "Calcium channel blocker", drugs: ["amlodipine", "nifedipine", "felodipine", "verapamil", "diltiazem", "lercanidipine", "nicardipine"] },
  { name: "Loop diuretic",         drugs: ["furosemide", "torsemide", "bumetanide", "ethacrynic acid"] },
  { name: "NSAID",                 drugs: ["ibuprofen", "diclofenac", "naproxen", "mefenamic acid", "indomethacin", "piroxicam", "celecoxib", "meloxicam", "ketoprofen"] },
  { name: "Sulfonylurea",          drugs: ["glibenclamide", "glyburide", "glipizide", "gliclazide", "glimepiride", "tolbutamide"] },
  { name: "SSRI",                  drugs: ["sertraline", "fluoxetine", "paroxetine", "citalopram", "escitalopram", "fluvoxamine"] },
  { name: "Antiplatelet",          drugs: ["clopidogrel", "aspirin", "ticagrelor", "prasugrel", "dipyridamole"] },
  { name: "Anticoagulant",         drugs: ["warfarin", "apixaban", "rivaroxaban", "dabigatran", "enoxaparin", "heparin"] },
  { name: "Quinolone antibiotic",  drugs: ["ciprofloxacin", "levofloxacin", "moxifloxacin", "ofloxacin", "norfloxacin"] },
  { name: "Macrolide antibiotic",  drugs: ["azithromycin", "clarithromycin", "erythromycin", "roxithromycin"] },
  { name: "ACE Inhibitor / ARB (RAS blockade)", drugs: ["lisinopril", "enalapril", "ramipril", "perindopril", "captopril", "losartan", "valsartan", "candesartan", "irbesartan", "telmisartan"] },
];

// ─────────────────────────────────────────────
// 5. DOSE REFERENCE GUIDE
// ─────────────────────────────────────────────
const DOSE_GUIDE = {
  // ── Antibiotics ──
  amoxicillin:      { unit: "mg", adultMin: 250,  adultMax: 1000,  renalAdjust: true,  note: "Up to 1 g per dose is standard for pneumonia and severe infections (daily maximum 3 g). Reduce dose / extend interval if GFR < 30." },
  azithromycin:     { unit: "mg", adultMin: 250,  adultMax: 500,   renalAdjust: false, note: "Standard dosing; no renal adjustment needed." },
  ciprofloxacin:    { unit: "mg", adultMin: 250,  adultMax: 750,   renalAdjust: true,  note: "Reduce to 50% dose or double interval if GFR < 30." },
  clarithromycin:   { unit: "mg", adultMin: 250,  adultMax: 500,   renalAdjust: true,  note: "Reduce dose in severe renal impairment (GFR < 30)." },
  doxycycline:      { unit: "mg", adultMin: 100,  adultMax: 200,   renalAdjust: false, note: "No renal adjustment required." },
  metronidazole:    { unit: "mg", adultMin: 200,  adultMax: 500,   renalAdjust: false, note: "Reduce dose in severe hepatic impairment." },
  trimethoprim:     { unit: "mg", adultMin: 100,  adultMax: 200,   renalAdjust: true,  note: "Halve dose if GFR 15–30; avoid if GFR < 15." },
  ceftriaxone:      { unit: "g",  adultMin: 1,    adultMax: 2,     renalAdjust: false, note: "No renal adjustment required; hepatic monitoring if combined renal + hepatic impairment." },
  flucloxacillin:   { unit: "mg", adultMin: 250,  adultMax: 1000,  renalAdjust: false, note: "No dose adjustment required." },

  // ── Cardiovascular ──
  lisinopril:       { unit: "mg", adultMin: 2.5,  adultMax: 40,    renalAdjust: true,  note: "Start low (2.5–5 mg) in renal impairment; monitor K⁺ and creatinine." },
  enalapril:        { unit: "mg", adultMin: 2.5,  adultMax: 40,    renalAdjust: true,  note: "Reduce starting dose in renal impairment; monitor K⁺." },
  ramipril:         { unit: "mg", adultMin: 1.25, adultMax: 10,    renalAdjust: true,  note: "Halve dose if GFR < 30." },
  losartan:         { unit: "mg", adultMin: 25,   adultMax: 100,   renalAdjust: false, note: "No dose adjustment required." },
  valsartan:        { unit: "mg", adultMin: 80,   adultMax: 320,   renalAdjust: false, note: "No renal adjustment; reduce in hepatic impairment." },
  amlodipine:       { unit: "mg", adultMin: 2.5,  adultMax: 10,    renalAdjust: false, note: "No renal adjustment; start low in hepatic impairment." },
  bisoprolol:       { unit: "mg", adultMin: 1.25, adultMax: 20,    renalAdjust: true,  note: "Reduce dose if GFR < 30." },
  metoprolol:       { unit: "mg", adultMin: 25,   adultMax: 200,   renalAdjust: false, note: "No renal adjustment required." },
  atenolol:         { unit: "mg", adultMin: 25,   adultMax: 100,   renalAdjust: true,  note: "Reduce dose in renal impairment (GFR < 35)." },
  furosemide:       { unit: "mg", adultMin: 20,   adultMax: 80,    renalAdjust: false, note: "Higher doses may be needed in severe renal impairment to achieve diuresis." },
  spironolactone:   { unit: "mg", adultMin: 12.5, adultMax: 50,    renalAdjust: true,  note: "Avoid if GFR < 30; hyperkalemia risk." },
  digoxin:          { unit: "mcg",adultMin: 62.5, adultMax: 250,   renalAdjust: true,  note: "Dose guided by serum levels; reduce significantly in renal impairment." },
  warfarin:         { unit: "mg", adultMin: 1,    adultMax: 10,    renalAdjust: false, note: "Dose guided by INR; start 5 mg/day and titrate." },
  atorvastatin:     { unit: "mg", adultMin: 10,   adultMax: 80,    renalAdjust: false, note: "No renal adjustment; hepatic monitoring recommended." },
  simvastatin:      { unit: "mg", adultMin: 5,    adultMax: 40,    renalAdjust: true,  note: "Reduce dose in severe renal impairment." },
  aspirin:          { unit: "mg", adultMin: 75,   adultMax: 300,   renalAdjust: true,  note: "Use only low-dose (75 mg) as antiplatelet; avoid in eGFR < 10." },

  // ── Diabetes ──
  metformin:        { unit: "mg", adultMin: 500,  adultMax: 2000,  renalAdjust: true,  note: "Contraindicated if GFR < 30. Max 1000 mg/day if GFR 30–45." },
  glibenclamide:    { unit: "mg", adultMin: 2.5,  adultMax: 15,    renalAdjust: true,  note: "Use with caution in renal impairment; prefer gliclazide." },
  gliclazide:       { unit: "mg", adultMin: 30,   adultMax: 120,   renalAdjust: true,  note: "Preferred sulfonylurea in renal impairment; start low." },
  glipizide:        { unit: "mg", adultMin: 2.5,  adultMax: 20,    renalAdjust: true,  note: "Use cautiously in renal disease; start at lowest dose." },

  // ── GI ──
  omeprazole:       { unit: "mg", adultMin: 20,   adultMax: 40,    renalAdjust: false, note: "No dose adjustment required." },
  pantoprazole:     { unit: "mg", adultMin: 20,   adultMax: 40,    renalAdjust: false, note: "No dose adjustment required." },
  lansoprazole:     { unit: "mg", adultMin: 15,   adultMax: 30,    renalAdjust: false, note: "No renal adjustment." },

  // ── Analgesics ──
  paracetamol:      { unit: "mg", adultMin: 500,  adultMax: 1000,  renalAdjust: true,  note: "Max 4 g/day in healthy adults; reduce to 2 g/day in liver disease or GFR < 10." },
  ibuprofen:        { unit: "mg", adultMin: 200,  adultMax: 400,   renalAdjust: true,  note: "Avoid if GFR < 30. Use lowest effective dose for shortest duration." },
  diclofenac:       { unit: "mg", adultMin: 25,   adultMax: 75,    renalAdjust: true,  note: "Avoid in renal impairment; max 75 mg/day per dose." },
  tramadol:         { unit: "mg", adultMin: 50,   adultMax: 100,   renalAdjust: true,  note: "Reduce dose and extend interval in renal impairment. Max 200 mg/day if GFR < 30." },
  morphine:         { unit: "mg", adultMin: 2.5,  adultMax: 10,    renalAdjust: true,  note: "Reduce dose significantly in renal impairment — active metabolites accumulate." },

  // ── Respiratory ──
  theophylline:     { unit: "mg", adultMin: 100,  adultMax: 400,   renalAdjust: false, note: "Dose guided by serum levels (target 10–20 mg/L); narrow therapeutic index." },
  salbutamol:       { unit: "mg", adultMin: 2,    adultMax: 4,     renalAdjust: false, note: "Oral dose; inhaled route preferred. No renal adjustment needed." },
  prednisolone:     { unit: "mg", adultMin: 5,    adultMax: 60,    renalAdjust: false, note: "Taper dose; prolonged use requires bone and glucose monitoring." },

  // ── Antifungal ──
  fluconazole:      { unit: "mg", adultMin: 50,   adultMax: 400,   renalAdjust: true,  note: "Reduce dose by 50% if GFR < 50." },

  // ── Hormonal ──
  levothyroxine:    { unit: "mcg",adultMin: 25,   adultMax: 200,   renalAdjust: false, note: "Start low (25 mcg) in elderly or cardiac patients; titrate by TSH." },
  allopurinol:      { unit: "mg", adultMin: 100,  adultMax: 300,   renalAdjust: true,  note: "Reduce dose in renal impairment: 100 mg/day if GFR 20–50; 50 mg/day if GFR < 20." },

  // ── Antimalarials (added with the malaria guideline; unreviewed) ──
  "artemether lumefantrine": { unit: "mg", adultMin: 60, adultMax: 80, renalAdjust: false, note: "Dose is the artemether content: 80/480 mg (4 tablets of 20/120 mg) at 35 kg and over, 60/360 mg (3 tablets) at 25-34 kg; 6 doses over 3 days, with fatty food or milk." },
  primaquine:       { unit: "mg", adultMin: 7.5,  adultMax: 30,    renalAdjust: false, note: "0.25 mg/kg daily for 14 days (0.5 mg/kg where vivax relapse is common); only after a normal G6PD test." },

  // ── Anti-tuberculosis (added with the tuberculosis guideline; unreviewed; doses are for 55–70 kg) ──
  rifampicin:       { unit: "mg", adultMin: 450,  adultMax: 600,   renalAdjust: false, note: "10 mg/kg (range 8–12), maximum 600 mg daily; usually given as fixed-dose combination tablets by weight band." },
  isoniazid:        { unit: "mg", adultMin: 200,  adultMax: 300,   renalAdjust: false, note: "5 mg/kg (range 4–6), maximum 300 mg daily; give pyridoxine to patients at risk of neuropathy." },
  pyrazinamide:     { unit: "mg", adultMin: 1000, adultMax: 2000,  renalAdjust: true,  note: "25 mg/kg (range 20–30) daily; three times a week at the same dose per kg if CrCl < 30." },
  ethambutol:       { unit: "mg", adultMin: 800,  adultMax: 1600,  renalAdjust: true,  note: "15 mg/kg (range 15–20) daily; three times a week if CrCl < 30; check vision." },
  pyridoxine:       { unit: "mg", adultMin: 10,   adultMax: 50,    renalAdjust: false, note: "10–25 mg daily with isoniazid to prevent peripheral neuropathy." },
};

module.exports = { INTERACTIONS, ALLERGY_CLASSES, CONTRAINDICATIONS, DRUG_CLASSES, DOSE_GUIDE };
