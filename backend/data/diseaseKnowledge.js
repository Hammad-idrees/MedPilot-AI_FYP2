/**
 * What the local diagnosis report shows for each of the statistical model's diseases: the tests that confirm or
 * exclude it, the red flags that need action now, follow-up, whether it is notifiable, and the treatment guideline.
 *
 * READ BEFORE EDITING: like data/treatmentGuidelines.js this is decision-support content written from the cited public
 * guidance and has NOT been reviewed by a clinician (Checkpoint 2). The ids must match ai-engine/diagnosis_engine/vocabulary.py
 * (a test checks).
 *
 * Also here: MODEL_DISEASE_ALIASES, the wordings that name each disease, so that a diagnosis written by a doctor or by the
 * optional AI explanation ("enteric fever") can be matched with the model's disease ("typhoid").
 */

const REVIEW_STATUS = {
  reviewed: false,
  label: "Draft: not yet reviewed by a clinician",
};

const DISEASE_KNOWLEDGE = {
  dengue: {
    label: "Dengue fever",
    guidelineId: "dengue-fever",
    tests: [
      { test: "Full blood count with platelets and haematocrit", why: "Baseline; then daily from day 3 of fever: a falling platelet count with a rising haematocrit signals plasma leak." },
      { test: "Dengue NS1 antigen (days 1-5) or dengue IgM (from day 5)", why: "Confirms the diagnosis." },
      { test: "Liver enzymes (ALT, AST)", why: "If the patient is unwell, vomiting or jaundiced." },
    ],
    redFlags: [
      "Warning signs: abdominal pain, persistent vomiting, bleeding gums or nose, lethargy or restlessness, a tender enlarged liver, fluid in the chest or abdomen, rising haematocrit with falling platelets: admit.",
      "Cold clammy skin, weak fast pulse, narrow pulse pressure or low blood pressure: dengue shock, emergency.",
      "Never give aspirin, ibuprofen or other NSAIDs.",
    ],
    followUp: "Daily review from day 3 of fever until 48 hours after the fever settles.",
    notifiable: true,
    sources: ["WHO Dengue: guidelines for diagnosis, treatment, prevention and control (2009)", "WHO Handbook for clinical management of dengue (2012)"],
  },
  malaria: {
    label: "Malaria",
    guidelineId: "uncomplicated-malaria",
    tests: [
      { test: "Malaria blood film (thick and thin) or rapid diagnostic test", why: "Confirms malaria and the species before treatment; if negative but suspicion is high, repeat 12-24 hours apart up to 3 times." },
      { test: "G6PD test", why: "Before primaquine for P. vivax." },
      { test: "Full blood count, glucose, bilirubin, creatinine", why: "If the patient is unwell, to look for severe malaria." },
    ],
    redFlags: [
      "Confusion, convulsions, prostration, breathing difficulty, shock, jaundice, bleeding, dark urine, haemoglobin under 7 g/dL or glucose under 40 mg/dL: severe malaria, admit for IV artesunate.",
      "Unable to keep tablets down, or pregnancy: admit or refer.",
    ],
    followUp: "Review at 48-72 hours; at once if fever returns within 4 weeks.",
    notifiable: true,
    sources: ["WHO Guidelines for malaria (2023)"],
  },
  typhoid: {
    label: "Typhoid (enteric fever)",
    guidelineId: "enteric-fever",
    tests: [
      { test: "Blood culture and sensitivity before the first antibiotic dose", why: "The only reliable confirmation; guides treatment of extensively drug-resistant (XDR) typhoid." },
      { test: "Full blood count and liver enzymes", why: "Leukopenia and mildly raised enzymes are common; baseline if unwell." },
      { test: "Do not rely on Widal or Typhidot", why: "Poor accuracy: they should not decide treatment." },
    ],
    redFlags: [
      "Severe abdominal pain, a rigid or distended abdomen, or blood in the stool: perforation or bleeding, surgical emergency.",
      "Confusion, low blood pressure or inability to keep fluids down: admit.",
      "Still febrile after 5-7 days of treatment: review the culture and look for complications.",
    ],
    followUp: "Review at 48-72 hours with the culture result.",
    notifiable: true,
    sources: ["WHO AWaRe antibiotic book (2022)", "CDC Yellow Book: Typhoid and paratyphoid fever (2024)"],
  },
  tuberculosis: {
    label: "Pulmonary tuberculosis",
    guidelineId: "pulmonary-tuberculosis",
    tests: [
      { test: "Sputum Xpert MTB/RIF (GeneXpert)", why: "Confirms TB and detects rifampicin resistance." },
      { test: "Sputum smear microscopy and chest X-ray", why: "Baseline for monitoring; X-ray supports the diagnosis." },
      { test: "HIV test and blood glucose", why: "Both change management and are recommended for every TB patient." },
    ],
    redFlags: [
      "Coughing up large amounts of blood, or breathlessness at rest: admit.",
      "Rifampicin resistance, previous TB treatment, or contact with drug-resistant TB: refer to a drug-resistant TB (PMDT) site.",
    ],
    followUp: "Register with the National TB Control Programme; review at least monthly.",
    notifiable: true,
    sources: ["WHO consolidated guidelines on tuberculosis, Module 4: treatment (2022)"],
  },
  pneumonia: {
    label: "Pneumonia",
    guidelineId: "community-acquired-pneumonia",
    tests: [
      { test: "Oxygen saturation and respiratory rate", why: "Severity; under 92% needs oxygen and admission." },
      { test: "Chest X-ray", why: "Confirms consolidation." },
      { test: "Full blood count, CRP, urea and creatinine", why: "Supports a bacterial cause; urea is part of CURB-65." },
      { test: "Blood and sputum culture", why: "If the patient is admitted or severely ill." },
    ],
    redFlags: [
      "CURB-65 of 2 or more, oxygen saturation under 92%, respiratory rate 30 or more, systolic BP under 90 mmHg or new confusion: admit.",
      "Cough for more than 2 weeks with weight loss or night sweats: test for tuberculosis.",
    ],
    followUp: "Review at 48 hours; chest X-ray at 6 weeks if symptoms persist or the patient smokes and is over 50.",
    notifiable: false,
    relatedCalculators: ["curb65"],
    sources: ["BTS/NICE community-acquired pneumonia guidance (NICE NG138, 2019)"],
  },
  viral_hepatitis: {
    label: "Acute viral hepatitis",
    guidelineId: "acute-viral-hepatitis",
    tests: [
      { test: "Liver enzymes (ALT, AST), bilirubin, INR or prothrombin time", why: "Severity and the baseline for weekly checks." },
      { test: "IgM anti-HAV and IgM anti-HEV", why: "Confirm hepatitis A or E." },
      { test: "HBsAg and anti-HCV", why: "Exclude hepatitis B and C, which need different care." },
      { test: "Abdominal ultrasound", why: "If the pattern looks obstructive (high ALP, pain) or the diagnosis is unclear." },
    ],
    redFlags: [
      "Confusion, drowsiness, INR above 1.5, bleeding or low glucose: acute liver failure, admit at once.",
      "Pregnancy with hepatitis E: refer urgently.",
    ],
    followUp: "Weekly with liver tests until clearly improving.",
    notifiable: true,
    sources: ["WHO fact sheet: Hepatitis A (2023)", "WHO fact sheet: Hepatitis E (2023)"],
  },
  uti: {
    label: "Urinary tract infection",
    guidelineId: "uncomplicated-cystitis",
    guidelineNote: "The guideline covers uncomplicated cystitis in non-pregnant women only; men, pregnancy and kidney infection need other care.",
    tests: [
      { test: "Urine dipstick (nitrite, leukocyte esterase) and microscopy", why: "Supports the diagnosis." },
      { test: "Urine culture and sensitivity", why: "In men, pregnancy, recurrent or complicated infection, or treatment failure." },
      { test: "Creatinine", why: "If febrile or before nitrofurantoin when kidney function is unknown." },
    ],
    redFlags: [
      "Fever, loin pain, rigors or vomiting: possible kidney infection, needs a different antibiotic and often admission.",
      "Male patient, pregnancy, catheter or poorly controlled diabetes: treat as complicated UTI.",
    ],
    followUp: "Only if symptoms persist after 2-3 days of treatment.",
    notifiable: false,
    sources: ["IDSA/ESCMID guideline for acute uncomplicated cystitis and pyelonephritis in women (2011)", "EAU Guidelines on Urological Infections (2024)"],
  },
  gastroenteritis: {
    label: "Acute gastroenteritis",
    guidelineId: "acute-gastroenteritis",
    tests: [
      { test: "Usually none", why: "Most cases settle with rehydration." },
      { test: "Stool microscopy and culture", why: "Blood in the stool, high fever, symptoms beyond 7 days, or an outbreak." },
      { test: "Electrolytes and creatinine", why: "If moderately or severely dehydrated." },
    ],
    redFlags: [
      "Signs of severe dehydration (very dry mouth, little urine, dizziness, confusion) or inability to drink: IV fluids.",
      "Profuse watery 'rice-water' stools: suspect cholera, rehydrate urgently and notify.",
      "Blood in the stool or fever above 39 C: stool culture and review for antibiotics.",
    ],
    followUp: "Review if not improving in 48 hours.",
    notifiable: false,
    sources: ["ACG Clinical Guideline: acute diarrheal infections in adults (2016)", "WHO oral rehydration salts (2006)"],
  },
  common_cold: {
    label: "Common cold / viral upper respiratory infection",
    guidelineId: "common-cold",
    tests: [
      { test: "Usually none", why: "A clinical diagnosis." },
      { test: "Dengue NS1 and full blood count", why: "If there is fever with severe body aches, pain behind the eyes or a rash, especially in the dengue season." },
      { test: "Oxygen saturation and chest X-ray", why: "If breathless or chest pain: assess for pneumonia." },
    ],
    redFlags: [
      "Breathlessness, chest pain or oxygen saturation under 94%: assess for pneumonia.",
      "Stiff neck, confusion or a non-blanching rash: emergency.",
    ],
    followUp: "Return if not better in 10 days or a red flag appears.",
    notifiable: false,
    sources: ["NICE CG69: Respiratory tract infections (self-limiting): prescribing antibiotics (2008)"],
  },

  // ---- added in the second version of the model ----
  chickenpox: {
    label: "Chickenpox (varicella)",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: symptomatic care; aciclovir for adults within 24 hours of the rash, and for the high-risk groups below.",
    tests: [
      { test: "Usually none", why: "A clinical diagnosis: itchy spots that become blisters and crust, in crops." },
      { test: "VZV PCR from a blister", why: "If the picture is atypical, or the patient is pregnant or immunocompromised." },
    ],
    redFlags: [
      "Breathlessness or cough (varicella pneumonia), confusion or unsteadiness (encephalitis), or hot, spreading, painful skin (bacterial infection): urgent review.",
      "Pregnancy, a newborn, or a weakened immune system: same-day specialist advice about antiviral treatment.",
    ],
    followUp: "Infectious until every spot has crusted (about 5 days after the rash starts); return if a red flag appears.",
    notifiable: false,
    sources: ["CDC Pink Book: Varicella (2021)", "NICE Clinical Knowledge Summaries: Chickenpox"],
  },
  asthma: {
    label: "Bronchial asthma",
    guidelineId: "asthma",
    tests: [
      { test: "Peak expiratory flow or spirometry with reversibility", why: "Confirms variable airflow obstruction." },
      { test: "Oxygen saturation and respiratory rate", why: "Severity during an attack." },
    ],
    redFlags: [
      "Oxygen saturation under 92%, unable to finish sentences, respiratory rate 25 or more, peak flow under 50% of best, a silent chest or confusion: emergency.",
      "Needed hospital care for asthma before, or uses the reliever more than twice a week: review the controller treatment.",
    ],
    followUp: "Review within 48 hours after an attack; check inhaler technique at every visit.",
    notifiable: false,
    sources: ["Global Initiative for Asthma (GINA) report (2024)"],
  },
  gerd: {
    label: "Gastro-oesophageal reflux disease (GERD)",
    guidelineId: "gerd",
    tests: [
      { test: "Usually none", why: "Typical heartburn and regurgitation are diagnosed clinically and treated with a PPI trial." },
      { test: "Endoscopy", why: "Alarm features: difficulty swallowing, weight loss, bleeding, anaemia, persistent vomiting, or new symptoms at 60 or over." },
    ],
    redFlags: [
      "Difficulty swallowing, weight loss, vomiting blood, black stools or anaemia: urgent endoscopy.",
      "Chest pain with exertion, sweating or breathlessness: treat as cardiac until proven otherwise.",
    ],
    followUp: "Review the response to treatment at 4-8 weeks.",
    notifiable: false,
    sources: ["ACG Clinical Guideline for the Diagnosis and Management of GERD (2022)"],
  },
  peptic_ulcer: {
    label: "Peptic ulcer disease",
    guidelineId: "h-pylori-peptic-ulcer",
    tests: [
      { test: "H. pylori stool antigen or urea breath test", why: "Treating H. pylori heals most ulcers and prevents recurrence (stop PPIs 2 weeks before)." },
      { test: "Haemoglobin", why: "Looks for blood loss." },
      { test: "Endoscopy", why: "Alarm features, age 60 or over, or no response to treatment." },
    ],
    redFlags: [
      "Black stools or vomiting blood: upper gastrointestinal bleeding, emergency.",
      "Sudden severe abdominal pain with a rigid abdomen: possible perforation, surgical emergency.",
    ],
    followUp: "Confirm H. pylori eradication 4 weeks after treatment.",
    notifiable: false,
    sources: ["Maastricht VI/Florence consensus report on H. pylori (2022)"],
  },
  migraine: {
    label: "Migraine",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: paracetamol or an NSAID at onset, with an antiemetic; a triptan if these fail.",
    tests: [
      { test: "Usually none", why: "A clinical diagnosis; a normal neurological examination is expected." },
      { test: "Brain imaging", why: "Only with the red flags below." },
    ],
    redFlags: [
      "Sudden 'worst ever' headache, headache with fever and a stiff neck, new weakness or confusion, or papilloedema: emergency.",
      "A new headache after 50, in pregnancy, or with cancer or a weakened immune system: urgent assessment.",
    ],
    followUp: "Keep a headache diary; review in 2-3 months and consider prevention for frequent attacks.",
    notifiable: false,
    sources: ["NICE CG150: Headaches in over 12s, diagnosis and management"],
  },
  allergy: {
    label: "Allergic rhinitis / allergy",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: a non-sedating antihistamine and/or an intranasal steroid; avoid triggers.",
    tests: [
      { test: "Usually none", why: "A clinical diagnosis from the pattern and triggers." },
      { test: "Skin prick test or specific IgE", why: "If the trigger is unclear or immunotherapy is considered." },
    ],
    redFlags: [
      "Swelling of the lips, face or tongue with difficulty breathing or low blood pressure: anaphylaxis, emergency (adrenaline).",
      "Wheeze or breathlessness: assess for asthma.",
    ],
    followUp: "Review the response to treatment in 2-4 weeks.",
    notifiable: false,
    sources: ["ARIA guideline: allergic rhinitis and its impact on asthma (2019)"],
  },
  influenza: {
    label: "Influenza",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: rest, fluids, paracetamol; oseltamivir within 48 hours for high-risk or severely ill patients.",
    tests: [
      { test: "Usually none", why: "A clinical diagnosis during the influenza season." },
      { test: "Influenza PCR or rapid antigen test", why: "If high-risk, admitted, or the result changes treatment." },
      { test: "Dengue NS1 and full blood count", why: "Fever with severe body aches can be dengue, especially in the dengue season." },
    ],
    redFlags: [
      "Breathlessness, oxygen saturation under 94%, chest pain, confusion, or fever lasting more than 3 days: assess for pneumonia.",
      "Pregnancy, age over 65, chronic heart, lung, kidney or liver disease, diabetes or a weakened immune system: consider early antiviral treatment.",
    ],
    followUp: "Return if not improving in 3-5 days or a red flag appears.",
    notifiable: false,
    sources: ["WHO guidelines for the clinical management of severe illness from influenza virus infections (2022)"],
  },
  bronchitis: {
    label: "Acute bronchitis",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: usually viral and self-limiting; antibiotics are not recommended unless pneumonia is suspected.",
    tests: [
      { test: "Usually none", why: "A clinical diagnosis: cough, often with sputum, for up to 3 weeks." },
      { test: "Chest X-ray and oxygen saturation", why: "If fever, fast breathing or pulse, low oxygen or focal chest signs suggest pneumonia." },
    ],
    redFlags: [
      "Oxygen saturation under 94%, respiratory rate over 24, pulse over 100 or high fever: assess for pneumonia.",
      "Cough for more than 2-3 weeks, coughing up blood or weight loss: test for tuberculosis.",
    ],
    followUp: "Return if the cough lasts more than 3 weeks or a red flag appears.",
    notifiable: false,
    sources: ["NICE NG120: Cough (acute): antimicrobial prescribing (2019)"],
  },
  pharyngitis: {
    label: "Viral pharyngitis (sore throat)",
    guidelineId: null,
    guidelineNote: "Most sore throats are viral: paracetamol or ibuprofen. If FeverPAIN or Centor features suggest streptococcus, see the streptococcal pharyngitis guideline.",
    tests: [
      { test: "Usually none", why: "Use the FeverPAIN or Centor score to decide whether a streptococcal test or antibiotic is needed." },
      { test: "Rapid strep antigen test or throat swab", why: "When the score suggests group A streptococcus." },
    ],
    redFlags: [
      "Drooling, a muffled voice, difficulty opening the mouth, or one-sided throat swelling: peritonsillar abscess or epiglottitis, emergency.",
      "A grey membrane on the tonsils or a swollen 'bull' neck: possible diphtheria, isolate and refer.",
    ],
    followUp: "Return if not better in a week or a red flag appears.",
    notifiable: false,
    sources: ["NICE NG84: Sore throat (acute): antimicrobial prescribing (2018)"],
  },
  sinusitis: {
    label: "Acute sinusitis",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: most cases are viral; consider an antibiotic only if symptoms last more than 10 days or worsen after improving.",
    tests: [
      { test: "Usually none", why: "A clinical diagnosis: facial pain or pressure, blocked nose and discoloured discharge." },
    ],
    redFlags: [
      "Swelling or redness around the eye, double vision or reduced vision, severe frontal headache, confusion or a stiff neck: emergency (orbital or intracranial spread).",
    ],
    followUp: "Return if not better in 10 days or worse after improving.",
    notifiable: false,
    sources: ["NICE NG79: Sinusitis (acute): antimicrobial prescribing (2017)"],
  },

  // Diagnosis 2.0 diseases (ai-engine/diagnosis_v2/data/diseases.py).
  anaemia: {
    label: "Anaemia",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: treat the cause; for iron deficiency, oral iron once daily or on alternate days and look for the source of loss.",
    tests: [
      { test: "Full blood count with red cell indices (MCV) and reticulocytes", why: "Confirms anaemia and points to the type (microcytic, normocytic, macrocytic)." },
      { test: "Serum ferritin", why: "Low ferritin confirms iron deficiency, the commonest cause." },
      { test: "Vitamin B12 and folate", why: "If the MCV is raised." },
      { test: "Stool for occult blood or ova, and further tests for the source", why: "Iron deficiency in a man or a post-menopausal woman needs a cause found (gastrointestinal loss)." },
    ],
    redFlags: [
      "Breathlessness at rest, chest pain, fainting or haemoglobin under 7 g/dL: urgent assessment for transfusion.",
      "Iron deficiency with weight loss, a change in bowel habit or rectal bleeding, especially over 50: refer urgently to exclude cancer.",
      "Anaemia with low platelets or white cells, or bruising and infections: possible marrow failure or leukaemia, refer urgently.",
    ],
    followUp: "Repeat the blood count after 2-4 weeks of treatment; haemoglobin should rise about 2 g/dL in 3-4 weeks.",
    notifiable: false,
    sources: ["NICE CKS: Anaemia - iron deficiency (2024)", "WHO Guideline on haemoglobin cutoffs to define anaemia (2024)"],
  },
  heart_attack: {
    label: "Acute coronary syndrome (heart attack / unstable angina)",
    guidelineId: null,
    guidelineNote: "Emergency, no outpatient MedPilot guideline: aspirin 300 mg chewed if not allergic, ECG within 10 minutes and immediate transfer for reperfusion.",
    tests: [
      { test: "12-lead ECG within 10 minutes", why: "ST elevation needs immediate reperfusion (primary PCI or thrombolysis)." },
      { test: "High-sensitivity troponin, repeated at 1-3 hours", why: "Confirms or rules out myocardial infarction when the ECG is not diagnostic." },
      { test: "Full blood count, electrolytes, creatinine, glucose, lipids", why: "Baseline before treatment and for risk." },
    ],
    redFlags: [
      "Ongoing chest pain, ST elevation, low blood pressure, breathlessness or an irregular pulse: emergency, call an ambulance and transfer to a cardiac centre.",
      "Do not send home on a single normal ECG if the pain was typical: serial ECGs and troponin are needed.",
    ],
    followUp: "Hospital care; then cardiac rehabilitation and secondary prevention (antiplatelets, statin, beta-blocker, ACE inhibitor).",
    notifiable: false,
    sources: ["ESC Guidelines for the management of acute coronary syndromes (2023)", "NICE CG95: Recent-onset chest pain of suspected cardiac origin (2016)"],
  },
  stable_angina: {
    label: "Stable angina",
    guidelineId: "chronic-coronary-syndrome",
    tests: [
      { test: "Resting 12-lead ECG", why: "Baseline; may show old infarction or ischaemia." },
      { test: "Lipid profile, HbA1c, creatinine, full blood count", why: "Risk factors, and anaemia that can provoke angina." },
      { test: "CT coronary angiography or a functional test (stress echo)", why: "Confirms coronary disease; arrange through cardiology." },
    ],
    redFlags: [
      "Pain at rest, pain lasting more than 15 minutes, or pain that is new or quickly worsening: unstable angina, treat as acute coronary syndrome.",
      "Pain with breathlessness, fainting or sweating: emergency.",
    ],
    followUp: "Review within 2-4 weeks of starting treatment, then every 6-12 months.",
    notifiable: false,
    sources: ["ESC Guidelines for the management of chronic coronary syndromes (2024)", "NICE CG126: Stable angina (2016)"],
  },
  copd: {
    label: "COPD exacerbation",
    guidelineId: "copd",
    tests: [
      { test: "Pulse oximetry", why: "Saturation under 92% needs arterial blood gas and oxygen with a target of 88-92%." },
      { test: "Chest X-ray", why: "Excludes pneumonia, pneumothorax or heart failure." },
      { test: "Sputum culture", why: "If the sputum is purulent and the patient does not respond to first treatment." },
      { test: "Spirometry once recovered", why: "Confirms COPD (FEV1/FVC under 0.7 after a bronchodilator) if never done." },
    ],
    redFlags: [
      "Severe breathlessness, confusion or drowsiness, cyanosis, saturation under 90% or new swelling of the legs: admit.",
      "Rising carbon dioxide (drowsiness, flapping tremor): give controlled oxygen only, emergency.",
    ],
    followUp: "Review within 2 weeks of an exacerbation; check inhaler technique and offer pulmonary rehabilitation and smoking cessation.",
    notifiable: false,
    sources: ["GOLD Global Strategy for COPD (2024)", "NICE NG115: COPD in over 16s (2019)"],
  },
  otitis_media: {
    label: "Middle ear infection (otitis media)",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: paracetamol or ibuprofen; most settle in 3 days. Consider amoxicillin if under 2 with both ears affected, ear discharge, or systemically unwell.",
    tests: [
      { test: "Usually none", why: "A clinical diagnosis: a red, bulging eardrum on otoscopy." },
      { test: "Ear swab", why: "Only for persistent or recurrent discharge." },
    ],
    redFlags: [
      "Swelling, redness or tenderness behind the ear, or the ear pushed forward: mastoiditis, refer urgently.",
      "Stiff neck, confusion, facial weakness or a very unwell child: emergency (meningitis or intracranial spread).",
    ],
    followUp: "Return if not better in 3 days; check hearing if fluid persists for 3 months.",
    notifiable: false,
    sources: ["NICE NG91: Otitis media (acute): antimicrobial prescribing (2018)"],
  },
  whooping_cough: {
    label: "Whooping cough (pertussis)",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: a macrolide (azithromycin) within 21 days of cough onset; check the vaccination status of the household.",
    tests: [
      { test: "Nasopharyngeal swab for Bordetella pertussis PCR", why: "Confirms the diagnosis in the first 3 weeks of cough." },
      { test: "Full blood count", why: "A high lymphocyte count supports it, especially in infants." },
    ],
    redFlags: [
      "An infant under 6 months, pauses in breathing (apnoea), cyanosis, or feeding poorly: admit.",
      "Coughing fits followed by fits (seizures) or drowsiness: emergency.",
    ],
    followUp: "Exclude from school or nursery until 48 hours of antibiotics; offer prophylaxis to close contacts at risk.",
    notifiable: true,
    sources: ["WHO Pertussis vaccines position paper (2015)", "UKHSA Guidelines for the public health management of pertussis (2018)"],
  },
  laryngitis: {
    label: "Acute laryngitis",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: voice rest, fluids and simple analgesia; antibiotics are not needed.",
    tests: [
      { test: "Usually none", why: "A clinical diagnosis: hoarseness after a cold." },
      { test: "Laryngoscopy (ENT referral)", why: "If hoarseness lasts more than 3 weeks." },
    ],
    redFlags: [
      "Stridor (noisy breathing in), drooling or difficulty swallowing: possible epiglottitis, emergency.",
      "Hoarseness for over 3 weeks, especially in a smoker: refer urgently to exclude laryngeal cancer.",
    ],
    followUp: "Return if hoarseness lasts more than 3 weeks.",
    notifiable: false,
    sources: ["NICE CKS: Hoarseness (2023)"],
  },
  panic_attack: {
    label: "Panic attack",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: explain and reassure; cognitive behavioural therapy, or an SSRI for panic disorder. Avoid long-term benzodiazepines.",
    tests: [
      { test: "ECG", why: "Rule out an arrhythmia or cardiac cause of palpitations and chest pain, especially at a first presentation." },
      { test: "Blood glucose and thyroid function (TSH)", why: "Hypoglycaemia and hyperthyroidism can mimic panic." },
    ],
    redFlags: [
      "Chest pain in an older patient or one with cardiac risk factors: treat as cardiac until proven otherwise.",
      "Thoughts of self-harm or suicide: same-day mental health assessment.",
    ],
    followUp: "Review in 2-4 weeks; refer for psychological therapy if attacks recur.",
    notifiable: false,
    sources: ["NICE CG113: Generalised anxiety disorder and panic disorder in adults (2011, updated 2020)"],
  },
  anaphylaxis: {
    label: "Anaphylaxis",
    guidelineId: null,
    guidelineNote: "Emergency, no outpatient MedPilot guideline: intramuscular adrenaline 0.5 mg (adult) into the thigh now, repeat after 5 minutes if needed; lie the patient flat.",
    tests: [
      { test: "None before treatment", why: "Give adrenaline first; do not delay for tests." },
      { test: "Mast cell tryptase (soon after onset, and at 1-2 hours)", why: "Supports the diagnosis afterwards." },
      { test: "Referral to an allergy clinic", why: "To identify the trigger." },
    ],
    redFlags: [
      "Throat swelling, stridor, wheeze, low blood pressure or collapse after a trigger: emergency, adrenaline now.",
      "Observe for at least 6-12 hours after recovery: symptoms can return (biphasic reaction).",
    ],
    followUp: "Two adrenaline auto-injectors, training, and an allergy clinic referral before discharge.",
    notifiable: false,
    sources: ["Resuscitation Council UK: Emergency treatment of anaphylaxis (2021)", "World Allergy Organization anaphylaxis guidance (2020)"],
  },
  fungal_infection: {
    label: "Fungal skin infection",
    guidelineId: null,
    guidelineNote: "No MedPilot treatment guideline yet: a topical azole or terbinafine for 2-4 weeks; oral treatment for scalp or nail infection or extensive disease.",
    tests: [
      { test: "Usually none", why: "A clinical diagnosis: an itchy, scaly ring with a clear centre." },
      { test: "Skin scrapings for microscopy and culture", why: "If the diagnosis is uncertain, before oral treatment, or for scalp and nail infection." },
      { test: "Blood glucose or HbA1c", why: "If infections are recurrent or extensive (possible diabetes)." },
    ],
    redFlags: [
      "Spreading redness, warmth and fever: possible bacterial cellulitis.",
      "Extensive or unusual infection in an immunocompromised patient: refer.",
    ],
    followUp: "Return if not better after 2-4 weeks of treatment.",
    notifiable: false,
    sources: ["NICE CKS: Fungal skin infection - body and groin (2023)"],
  },
  diabetes: {
    label: "Diabetes mellitus",
    guidelineId: "type2-diabetes",
    tests: [
      { test: "HbA1c (48 mmol/mol, 6.5% or more) or fasting glucose (7.0 mmol/L, 126 mg/dL or more)", why: "Confirms diabetes; repeat to confirm if the patient has no symptoms." },
      { test: "Urine ketones or blood ketones", why: "If the patient is unwell, thin or young: possible type 1 or ketoacidosis." },
      { test: "Creatinine and urine albumin-creatinine ratio, lipids", why: "Baseline kidney and cardiovascular risk." },
    ],
    redFlags: [
      "Vomiting, abdominal pain, deep fast breathing, drowsiness or ketones: diabetic ketoacidosis, emergency.",
      "Very high glucose with dehydration and confusion: hyperosmolar state, emergency.",
      "Rapid weight loss with thirst in a young or slim patient: possible type 1, same-day referral.",
    ],
    followUp: "Review in 3 months with a repeat HbA1c; yearly eye, foot and kidney checks.",
    notifiable: false,
    sources: ["ADA Standards of Care in Diabetes (2024)", "WHO Classification of diabetes mellitus (2019)"],
  },
};

// Wordings that name each disease, matched as whole words. Used to line up a written diagnosis with the model's disease.
const MODEL_DISEASE_ALIASES = {
  dengue: ["dengue", "dengue fever", "dengue haemorrhagic fever", "dengue hemorrhagic fever", "dhf", "breakbone fever"],
  malaria: ["malaria", "plasmodium", "vivax", "falciparum"],
  typhoid: ["typhoid", "typhoid fever", "enteric fever", "paratyphoid", "salmonella typhi", "xdr typhoid"],
  tuberculosis: ["tuberculosis", "tb", "pulmonary tb", "koch", "kochs"],
  pneumonia: ["pneumonia", "community acquired pneumonia", "lower respiratory tract infection", "lrti", "chest infection", "bronchopneumonia"],
  viral_hepatitis: ["viral hepatitis", "hepatitis a", "hepatitis e", "acute hepatitis", "infectious hepatitis", "jaundice", "hav", "hev"],
  uti: ["urinary tract infection", "uti", "cystitis", "pyelonephritis", "bladder infection"],
  gastroenteritis: ["gastroenteritis", "acute diarrhoea", "acute diarrhea", "infectious diarrhoea", "infectious diarrhea", "food poisoning", "stomach flu"],
  common_cold: ["common cold", "upper respiratory tract infection", "upper respiratory infection", "urti", "viral urti", "coryza", "nasopharyngitis"],
  chickenpox: ["chickenpox", "chicken pox", "varicella"],
  asthma: ["asthma", "bronchial asthma", "asthma exacerbation", "acute asthma", "bronchospasm"],
  gerd: ["gerd", "gord", "gastroesophageal reflux", "gastro oesophageal reflux", "gastroesophageal reflux disease", "acid reflux", "reflux oesophagitis", "reflux esophagitis"],
  peptic_ulcer: ["peptic ulcer", "peptic ulcer disease", "gastric ulcer", "duodenal ulcer", "pud", "h pylori", "helicobacter pylori", "gastritis"],
  migraine: ["migraine", "migraine headache"],
  allergy: ["allergy", "allergic rhinitis", "hay fever", "allergic sinusitis"],
  influenza: ["influenza", "flu", "influenza like illness", "ili"],
  bronchitis: ["bronchitis", "acute bronchitis"],
  pharyngitis: ["pharyngitis", "viral pharyngitis", "sore throat", "tonsillitis", "tonsillopharyngitis", "strep throat"],
  sinusitis: ["sinusitis", "acute sinusitis", "rhinosinusitis", "acute rhinosinusitis"],
  anaemia: ["anaemia", "anemia", "iron deficiency anaemia", "iron deficiency anemia", "ida"],
  heart_attack: ["heart attack", "myocardial infarction", "mi", "stemi", "nstemi", "acute coronary syndrome", "acs", "unstable angina"],
  stable_angina: ["stable angina", "angina", "angina pectoris", "chronic coronary syndrome", "ischaemic heart disease", "ischemic heart disease", "ihd"],
  copd: ["copd", "chronic obstructive pulmonary disease", "copd exacerbation", "aecopd", "emphysema", "chronic bronchitis"],
  otitis_media: ["otitis media", "acute otitis media", "aom", "middle ear infection", "ear infection"],
  whooping_cough: ["whooping cough", "pertussis", "bordetella pertussis"],
  laryngitis: ["laryngitis", "acute laryngitis"],
  panic_attack: ["panic attack", "panic disorder", "anxiety attack"],
  anaphylaxis: ["anaphylaxis", "anaphylactic shock", "anaphylactic reaction"],
  fungal_infection: ["fungal infection", "fungal skin infection", "tinea", "ringworm", "tinea corporis", "tinea cruris", "dermatophytosis", "cutaneous candidiasis"],
  diabetes: ["diabetes", "diabetes mellitus", "type 2 diabetes", "type 1 diabetes", "t2dm", "t1dm", "dm"],
};

const words = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/**
 * The model disease a written diagnosis names, or null when it names none. When several wordings match, the one with the
 * most words wins ("community acquired pneumonia" over a shorter match elsewhere in the text).
 */
function matchModelDisease(text) {
  const tokens = words(text);
  let best = null;
  for (const [disease, aliases] of Object.entries(MODEL_DISEASE_ALIASES)) {
    for (const alias of aliases) {
      const needle = words(alias);
      for (let i = 0; i + needle.length <= tokens.length; i += 1) {
        if (needle.every((w, j) => tokens[i + j] === w) && (!best || needle.length > best.length)) {
          best = { disease, length: needle.length };
        }
      }
    }
  }
  return best?.disease ?? null;
}

module.exports = { DISEASE_KNOWLEDGE, MODEL_DISEASE_ALIASES, REVIEW_STATUS, matchModelDisease };
