// Fictional people and records for demonstrations. Nothing here is real: names, CNICs and phone numbers are
// invented, and the CNIC prefix 99999 can never belong to a real person. Times are "days before the seed ran".
const DEMO_EMAIL_DOMAIN = "@demo.medpilot.local";

const USERS = [
  { key: "doctor", role: "DOCTOR", fullName: "Dr. Sara Ahmed", email: `doctor${DEMO_EMAIL_DOMAIN}`, specialization: "Internal Medicine", licenceNumber: "DEMO-PMDC-0001" },
  { key: "receptionist", role: "RECEPTIONIST", fullName: "Nadia Qureshi", email: `receptionist${DEMO_EMAIL_DOMAIN}` },
  { key: "labAdmin", role: "LAB_ADMIN", fullName: "Farhan Lab Admin", email: `labadmin${DEMO_EMAIL_DOMAIN}` },
  { key: "researcher", role: "RESEARCHER", fullName: "Dr. Iqra Researcher", email: `researcher${DEMO_EMAIL_DOMAIN}` },
  { key: "student", role: "STUDENT", fullName: "Student Demo", email: `student${DEMO_EMAIL_DOMAIN}` },
  // linked to the demo doctor, so the nurse sees the demo doctor's patients
  { key: "nurse", role: "NURSE", fullName: "Hina Nurse", email: `nurse${DEMO_EMAIL_DOMAIN}` },
];

const drug = (drugName, dose, frequency, duration = "30 days") => ({ drugName, dose, route: "Oral", frequency, duration });

// assigned: false leaves the patient without a doctor, so a critical result has nobody to alert yet.
const PATIENTS = [
  {
    fullName: "Ayesha Siddiqui", heightCm: 160, born: "1973-04-12", gender: "FEMALE", bloodGroup: "B+", weight: 78,
    chronicDiseases: "Type 2 diabetes, hypertension", currentMedications: "Metformin 500 mg",
    vitals: [{ ago: 14, systolicBp: 148, diastolicBp: 92, heartRate: 82, weightKg: 78 }, { ago: 2, systolicBp: 142, diastolicBp: 90, heartRate: 80, glucoseMgDl: 172 }],
    labs: [{ ago: 10, labName: "City Lab", results: [{ testCode: "GLU_F", value: 168 }, { testCode: "HBA1C", value: 8.1 }, { testCode: "CREAT", value: 0.9 }, { testCode: "CHOL", value: 232 }, { testCode: "LDL", value: 148 }] }],
    visit: { ago: 3, summary: "Poor glycaemic control, blood pressure above target. Feet checked: no ulcers.", plan: "Add amlodipine, repeat HbA1c in 3 months, diet review." },
    prescription: { drugs: [drug("Amlodipine", "5 mg", "Once daily")], notes: "Review blood pressure in 4 weeks" },
    followUp: { task: "Repeat HbA1c and review control", inDays: 60 },
  },
  {
    fullName: "Muhammad Imran", heightCm: 172, born: "1964-09-03", gender: "MALE", bloodGroup: "O+", weight: 84,
    chronicDiseases: "Hypertension, chronic kidney disease", currentMedications: "Lisinopril 10 mg",
    vitals: [{ ago: 5, systolicBp: 162, diastolicBp: 100, heartRate: 78 }],
    labs: [{ ago: 6, labName: "City Lab", results: [{ testCode: "CREAT", value: 2.4 }, { testCode: "K", value: 5.9 }, { testCode: "HB", value: 10.2 }, { testCode: "BUN", value: 38 }] }],
    visit: { ago: 4, summary: "Raised creatinine and potassium on an ACE inhibitor. No oedema.", plan: "Repeat renal profile in one week, dietary potassium advice." },
    followUp: { task: "Repeat creatinine and potassium", inDays: -2 },
  },
  {
    fullName: "Fatima Noor", heightCm: 158, born: "1991-01-22", gender: "FEMALE", bloodGroup: "A+", weight: 58,
    chronicDiseases: "Iron deficiency", allergies: "Penicillin",
    vitals: [{ ago: 8, systolicBp: 104, diastolicBp: 66, heartRate: 96 }],
    labs: [{ ago: 8, labName: "City Lab", results: [{ testCode: "HB", value: 7.4 }, { testCode: "MCV", value: 68 }, { testCode: "WBC", value: 6.8 }, { testCode: "PLT", value: 310 }] }],
    visit: { ago: 7, summary: "Fatigue and pallor for two months, heavy periods.", plan: "Start iron, check ferritin, review in 4 weeks." },
  },
  {
    fullName: "Hamza Raza", heightCm: 178, born: "1980-06-30", gender: "MALE", bloodGroup: "AB+", weight: 92,
    chronicDiseases: "Smoker, dyslipidaemia",
    vitals: [{ ago: 1, systolicBp: 154, diastolicBp: 96, heartRate: 104, spo2: 96, temperatureC: 36.9 }],
    labs: [{ ago: 1, labName: "Emergency Lab", results: [{ testCode: "TROP", value: 0.8 }, { testCode: "CHOL", value: 245 }, { testCode: "LDL", value: 165 }, { testCode: "GLU_R", value: 118 }] }],
    diagnosis: {
      chiefComplaint: "Chest pressure for 2 hours spreading to the left arm",
      symptomsText: "central chest pressure, left arm pain, sweating",
      vitals: "BP 154/96, HR 104, SpO2 96%",
      differentials: [
        { rank: 1, diagnosis: "Acute coronary syndrome", confidence: 78, urgency: "urgent", reasoning: "Pressure-type pain with radiation and sweating in a smoker.", evidenceFor: ["Radiation to the arm", "Diaphoresis", "Smoker"], evidenceAgainst: [], recommendedNextTests: ["12-lead ECG", "Serial troponin"] },
        { rank: 2, diagnosis: "Unstable angina", confidence: 12, urgency: "urgent", reasoning: "Similar picture without a troponin rise.", evidenceFor: [], evidenceAgainst: [], recommendedNextTests: [] },
        { rank: 3, diagnosis: "Gastro-oesophageal reflux", confidence: 5, urgency: "routine", reasoning: "Less likely with the associated symptoms.", evidenceFor: [], evidenceAgainst: [], recommendedNextTests: [] },
      ],
      urgentFlags: ["Troponin markedly raised: treat as acute coronary syndrome"],
      notes: "Demo case: critical troponin raises an alert for the doctor.",
    },
    visit: { ago: 1, summary: "Distressed, sweating, chest pressure ongoing. ECG requested.", plan: "Urgent cardiology referral." },
  },
  {
    fullName: "Zainab Bukhari", heightCm: 162, born: "1997-11-09", gender: "FEMALE", bloodGroup: "O-", weight: 54,
    vitals: [{ ago: 20, systolicBp: 110, diastolicBp: 70, heartRate: 70, weightKg: 54 }],
    labs: [{ ago: 20, labName: "City Lab", results: [{ testCode: "HB", value: 13.4 }, { testCode: "GLU_F", value: 88 }, { testCode: "TSH", value: 2.1 }, { testCode: "CREAT", value: 0.7 }] }],
  },
  {
    fullName: "Bilal Ahmed", heightCm: 170, born: "1955-02-17", gender: "MALE", bloodGroup: "B-", weight: 76,
    chronicDiseases: "Heart failure, atrial fibrillation", currentMedications: "Warfarin 5 mg, Furosemide 40 mg",
    vitals: [{ ago: 9, systolicBp: 118, diastolicBp: 72, heartRate: 88, spo2: 94 }],
    labs: [{ ago: 9, labName: "City Lab", results: [{ testCode: "INR", value: 4.2 }, { testCode: "K", value: 3.3 }, { testCode: "CREAT", value: 1.4 }] }],
    visit: { ago: 9, summary: "INR above target on warfarin, mild ankle swelling.", plan: "Hold warfarin one dose, recheck INR in 3 days." },
    followUp: { task: "Recheck INR", inDays: -1 },
  },
  {
    fullName: "Sana Malik", born: "1982-08-05", gender: "FEMALE", bloodGroup: "A-", weight: 69,
    chronicDiseases: "Hypothyroidism", currentMedications: "Levothyroxine 50 mcg",
    vitals: [{ ago: 30, systolicBp: 120, diastolicBp: 78, heartRate: 62, weightKg: 69 }],
    labs: [{ ago: 30, labName: "City Lab", results: [{ testCode: "TSH", value: 9.8 }, { testCode: "CHOL", value: 214 }] }],
  },
  {
    fullName: "Usman Tariq", heightCm: 175, born: "1968-12-01", gender: "MALE", bloodGroup: "O+", weight: 99,
    chronicDiseases: "Type 2 diabetes", currentMedications: "Metformin 1000 mg",
    vitals: [{ ago: 0, systolicBp: 136, diastolicBp: 86, heartRate: 98, glucoseMgDl: 520 }],
    labs: [{ ago: 0, labName: "Emergency Lab", results: [{ testCode: "GLU_R", value: 520 }, { testCode: "HBA1C", value: 11.4 }, { testCode: "K", value: 4.9 }, { testCode: "NA", value: 131 }] }],
    visit: { ago: 0, summary: "Thirsty, passing large volumes of urine for a week. Glucose very high.", plan: "Check ketones, rehydrate, intensify treatment." },
  },
  {
    fullName: "Mariam Aslam", born: "1958-03-28", gender: "FEMALE", bloodGroup: "B+", weight: 71,
    chronicDiseases: "Osteoarthritis", allergies: "Penicillin", currentMedications: "Ibuprofen 400 mg as needed",
    vitals: [{ ago: 12, systolicBp: 138, diastolicBp: 84, heartRate: 74 }],
    labs: [{ ago: 12, labName: "City Lab", results: [{ testCode: "CREAT", value: 1.3 }, { testCode: "HB", value: 11.8 }] }],
    prescription: { drugs: [drug("Paracetamol", "500 mg", "Three times daily", "14 days")], notes: "Avoid NSAIDs: reduced kidney function and age" },
  },
  {
    fullName: "Kamran Shah", heightCm: 180, born: "1986-07-14", gender: "MALE", bloodGroup: "A+", weight: 88,
    chronicDiseases: "Dyslipidaemia",
    vitals: [{ ago: 25, systolicBp: 128, diastolicBp: 82, heartRate: 72, weightKg: 88 }],
    labs: [{ ago: 25, labName: "City Lab", results: [{ testCode: "LDL", value: 160 }, { testCode: "TG", value: 210 }, { testCode: "HDL", value: 38 }, { testCode: "GLU_F", value: 104 }] }],
  },
  {
    fullName: "Hina Farooq", born: "1975-10-19", gender: "FEMALE", bloodGroup: "AB-", weight: 80,
    chronicDiseases: "Fatty liver",
    vitals: [{ ago: 16, systolicBp: 126, diastolicBp: 80, heartRate: 76 }],
    labs: [{ ago: 16, labName: "City Lab", results: [{ testCode: "ALT", value: 120 }, { testCode: "AST", value: 88 }, { testCode: "BILT", value: 0.9 }, { testCode: "ALB", value: 4.1 }] }],
  },
  {
    fullName: "Tahir Mehmood", born: "1966-05-23", gender: "MALE", bloodGroup: "O+", weight: 73, assigned: false,
    chronicDiseases: "Chronic kidney disease",
    labs: [{ ago: 0, labName: "Walk-in Lab", results: [{ testCode: "K", value: 6.9 }, { testCode: "CREAT", value: 3.1 }] }],
  },
  {
    fullName: "Demo Patient Alpha", heightCm: 176, born: "1972-02-02", gender: "MALE", bloodGroup: "O+", weight: 80, isDemo: true,
    chronicDiseases: "Type 2 diabetes, hypertension", allergies: "None known",
    vitals: [{ ago: 7, systolicBp: 144, diastolicBp: 90, heartRate: 80, glucoseMgDl: 190 }],
    labs: [{ ago: 7, labName: "Teaching Lab", results: [{ testCode: "GLU_F", value: 152 }, { testCode: "HBA1C", value: 7.6 }, { testCode: "CREAT", value: 1.1 }, { testCode: "LDL", value: 138 }] }],
  },
  {
    fullName: "Demo Patient Beta", heightCm: 163, born: "1990-09-09", gender: "FEMALE", bloodGroup: "A+", weight: 62, isDemo: true,
    chronicDiseases: "Asthma", allergies: "Aspirin",
    vitals: [{ ago: 3, systolicBp: 112, diastolicBp: 72, heartRate: 88, spo2: 95, respiratoryRate: 20 }],
    labs: [{ ago: 3, labName: "Teaching Lab", results: [{ testCode: "HB", value: 12.8 }, { testCode: "WBC", value: 9.4 }] }],
  },

  // ---- added for demonstrations of the guideline, AI diagnosis, medication-safety and risk pages ----
  // They are appended so the ids of the patients above never change. Each one fits a different part of the demo.
  {
    // dengue guideline; low platelets and raised liver enzymes; avoid NSAIDs
    fullName: "Rizwan Akhtar", heightCm: 174, born: "2002-05-18", gender: "MALE", bloodGroup: "B+", weight: 68,
    vitals: [{ ago: 1, systolicBp: 100, diastolicBp: 64, heartRate: 108, temperatureC: 39.4, spo2: 97, respiratoryRate: 20 }],
    labs: [{ ago: 1, labName: "City Lab", results: [{ testCode: "PLT", value: 68 }, { testCode: "WBC", value: 2.9 }, { testCode: "HB", value: 15.1 }, { testCode: "HCT", value: 49 }, { testCode: "ALT", value: 96 }, { testCode: "AST", value: 140 }] }],
    diagnosis: {
      chiefComplaint: "High fever for 4 days with severe body aches and pain behind the eyes",
      symptomsText: "fever, retro-orbital pain, myalgia, nausea, mild rash on the forearms",
      vitals: "Temp 39.4 C, HR 108, BP 100/64, SpO2 97%",
      differentials: [
        { rank: 1, diagnosis: "Dengue fever", likelihood: "moderate", likelihoodBasis: "Typical picture with low platelets; NS1 or IgM is not yet done", confidence: null, urgency: "urgent_review", reasoning: "Fever with retro-orbital pain and myalgia in the dengue season, with a low platelet count and white cell count and raised liver enzymes.", evidenceFor: ["Fever for 4 days", "Platelets 68", "Low white cells", "Raised AST and ALT"], evidenceAgainst: [], recommendedNextTests: ["Dengue NS1 antigen and IgM", "Daily full blood count and haematocrit"] },
        { rank: 2, diagnosis: "Enteric fever", likelihood: "low", likelihoodBasis: "Fever fits, but the aches, rash and platelet count favour dengue", confidence: null, urgency: "routine", reasoning: "Prolonged fever in the region, though thrombocytopenia this early is more typical of dengue.", evidenceFor: ["Fever"], evidenceAgainst: ["Severe myalgia", "Rash"], recommendedNextTests: ["Blood culture"] },
        { rank: 3, diagnosis: "Malaria", likelihood: "low", likelihoodBasis: "Cannot be excluded without a film or rapid test", confidence: null, urgency: "urgent_review", reasoning: "Fever with thrombocytopenia is also seen in malaria and is dangerous to miss.", evidenceFor: ["Fever", "Low platelets"], evidenceAgainst: [], recommendedNextTests: ["Malaria rapid test and blood film"] },
      ],
      urgentFlags: ["Watch for warning signs: abdominal pain, persistent vomiting, bleeding, platelets falling quickly"],
      notes: "Demo case: dengue guideline plan (paracetamol only, no NSAIDs).",
    },
    visit: { ago: 1, summary: "Day 4 of fever with aches and a faint forearm rash. Drinking fluids. No bleeding.", plan: "Oral fluids, paracetamol, no NSAIDs or aspirin, full blood count every day." },
    prescription: { drugs: [drug("Paracetamol", "1 g", "Four times daily", "Until fever settles")], notes: "Do not use ibuprofen, diclofenac or aspirin" },
    followUp: { task: "Repeat platelets and haematocrit", inDays: 1 },
  },
  {
    // enteric (typhoid) fever guideline
    fullName: "Hira Javed", heightCm: 159, born: "1995-08-02", gender: "FEMALE", bloodGroup: "A+", weight: 57,
    vitals: [{ ago: 2, systolicBp: 108, diastolicBp: 70, heartRate: 92, temperatureC: 39.1, spo2: 98 }],
    labs: [{ ago: 2, labName: "City Lab", results: [{ testCode: "WBC", value: 3.4 }, { testCode: "HB", value: 11.9 }, { testCode: "PLT", value: 190 }, { testCode: "ALT", value: 74 }, { testCode: "CRP", value: 48 }] }],
    diagnosis: {
      chiefComplaint: "Fever for 7 days that rises each evening, with abdominal discomfort",
      symptomsText: "step-ladder fever, headache, constipation, loss of appetite, mild abdominal pain",
      vitals: "Temp 39.1 C, HR 92, BP 108/70",
      differentials: [
        { rank: 1, diagnosis: "Enteric (typhoid) fever", likelihood: "moderate", likelihoodBasis: "Typical week-long step-ladder fever; blood culture not yet reported", confidence: null, urgency: "urgent_review", reasoning: "Prolonged evening fever with constipation and a relatively slow pulse, with a low white cell count.", evidenceFor: ["7 days of fever", "Heart rate 92 despite 39.1 C", "Low white cells", "Mildly raised ALT"], evidenceAgainst: [], recommendedNextTests: ["Blood culture before antibiotics", "Typhidot or Widal as a screen only"] },
        { rank: 2, diagnosis: "Dengue fever", likelihood: "low", likelihoodBasis: "Platelets are normal, which argues against it", confidence: null, urgency: "routine", reasoning: "Fever with low white cells overlaps with dengue.", evidenceFor: ["Low white cells"], evidenceAgainst: ["Normal platelets"], recommendedNextTests: ["Dengue NS1"] },
        { rank: 3, diagnosis: "Viral hepatitis", likelihood: "low", likelihoodBasis: "Enzymes are only mildly raised", confidence: null, urgency: "routine", reasoning: "Fever with a raised ALT, though the rise is small.", evidenceFor: ["ALT 74"], evidenceAgainst: ["No jaundice"], recommendedNextTests: ["Hepatitis A IgM", "Bilirubin"] },
      ],
      urgentFlags: [],
      notes: "Demo case: typhoid guideline (azithromycin first line).",
    },
    visit: { ago: 2, summary: "Evening fevers for a week, constipated, no diarrhoea or rash. Blood culture sent.", plan: "Start azithromycin once the culture is taken; review with the result in 48 hours." },
    prescription: { drugs: [drug("Azithromycin", "500 mg", "Once daily", "7 days")], notes: "Take blood culture before the first dose" },
    followUp: { task: "Review blood culture result", inDays: 2 },
  },
  {
    // pneumonia guideline with a comorbidity regimen; low oxygen saturation
    fullName: "Abdul Rehman", heightCm: 168, born: "1959-03-11", gender: "MALE", bloodGroup: "O+", weight: 71,
    chronicDiseases: "COPD, ex-smoker", currentMedications: "Salbutamol inhaler as needed",
    vitals: [{ ago: 1, systolicBp: 128, diastolicBp: 78, heartRate: 102, temperatureC: 38.6, spo2: 91, respiratoryRate: 24 }],
    labs: [{ ago: 1, labName: "City Lab", results: [{ testCode: "WBC", value: 17.8 }, { testCode: "CRP", value: 142 }, { testCode: "CREAT", value: 1.1 }, { testCode: "NA", value: 133 }, { testCode: "GLU_R", value: 132 }] }],
    diagnosis: {
      chiefComplaint: "Cough with yellow sputum and fever for 3 days, short of breath on walking",
      symptomsText: "productive cough, fever, right-sided pleuritic chest pain, breathlessness",
      vitals: "Temp 38.6 C, HR 102, RR 24, BP 128/78, SpO2 91%",
      differentials: [
        { rank: 1, diagnosis: "Community-acquired pneumonia", likelihood: "moderate", likelihoodBasis: "Typical illness with a very high white cell count and CRP; no chest film yet", confidence: null, urgency: "urgent_review", reasoning: "Fever, sputum and pleuritic pain with leucocytosis and a raised CRP in a patient with COPD.", evidenceFor: ["Productive cough", "Fever", "WBC 17.8", "CRP 142", "SpO2 91%"], evidenceAgainst: [], recommendedNextTests: ["Chest X-ray", "Sputum culture"] },
        { rank: 2, diagnosis: "Acute exacerbation of COPD", likelihood: "moderate", likelihoodBasis: "Known COPD with more breathlessness and sputum, but fever and CRP favour infection", confidence: null, urgency: "urgent_review", reasoning: "Can occur together with pneumonia.", evidenceFor: ["COPD", "Breathlessness", "Sputum"], evidenceAgainst: ["Fever with a very high CRP"], recommendedNextTests: ["Chest X-ray", "Spirometry when well"] },
        { rank: 3, diagnosis: "Pulmonary tuberculosis", likelihood: "low", likelihoodBasis: "Common locally, but the illness is only 3 days old", confidence: null, urgency: "routine", reasoning: "Must stay on the list for any chest infection in this region.", evidenceFor: ["Productive cough"], evidenceAgainst: ["Short history"], recommendedNextTests: ["Sputum AFB or GeneXpert if cough lasts beyond 2 weeks"] },
      ],
      urgentFlags: ["SpO2 91%: consider admission if it falls or breathing worsens"],
      notes: "Demo case: pneumonia guideline with a comorbidity regimen.",
    },
    visit: { ago: 1, summary: "Unwell for 3 days, breathless walking to the clinic. Crackles at the right base.", plan: "Chest X-ray today, start antibiotics, review in 48 hours or sooner if worse." },
    prescription: { drugs: [drug("Amoxicillin-clavulanate", "875 mg", "Twice daily", "5 days"), drug("Azithromycin", "500 mg", "Once daily", "3 days")], notes: "Return urgently if breathing gets worse" },
    followUp: { task: "Review chest X-ray and response to antibiotics", inDays: 2 },
  },
  {
    // peptic ulcer / H. pylori guideline; an NSAID that should be stopped; mild anaemia
    fullName: "Saira Batool", heightCm: 156, born: "1981-09-27", gender: "FEMALE", bloodGroup: "AB+", weight: 66,
    chronicDiseases: "Back pain", currentMedications: "Diclofenac 50 mg",
    vitals: [{ ago: 4, systolicBp: 112, diastolicBp: 72, heartRate: 88 }],
    labs: [{ ago: 4, labName: "City Lab", results: [{ testCode: "HB", value: 10.6 }, { testCode: "MCV", value: 76 }, { testCode: "WBC", value: 7.9 }] }],
    diagnosis: {
      chiefComplaint: "Burning pain in the upper stomach for 3 weeks, worse on an empty stomach",
      symptomsText: "epigastric burning, night-time pain, one episode of black stool, takes diclofenac daily for back pain",
      vitals: "BP 112/72, HR 88",
      differentials: [
        { rank: 1, diagnosis: "Peptic ulcer disease", likelihood: "moderate", likelihoodBasis: "Typical pain pattern with daily NSAID use; endoscopy not done", confidence: null, urgency: "urgent_review", reasoning: "Burning pain relieved by food, night waking and regular diclofenac, with mild anaemia and a possible black stool.", evidenceFor: ["Epigastric burning", "Daily diclofenac", "Black stool", "Haemoglobin 10.6"], evidenceAgainst: [], recommendedNextTests: ["H. pylori stool antigen", "Upper GI endoscopy"] },
        { rank: 2, diagnosis: "Helicobacter pylori gastritis", likelihood: "moderate", likelihoodBasis: "Common locally; testing not yet done", confidence: null, urgency: "routine", reasoning: "A frequent cause of ulcers in Pakistan.", evidenceFor: ["Epigastric pain"], evidenceAgainst: [], recommendedNextTests: ["H. pylori stool antigen"] },
        { rank: 3, diagnosis: "Gastro-oesophageal reflux disease", likelihood: "low", likelihoodBasis: "Pain is worse when fasting, which is less typical", confidence: null, urgency: "routine", reasoning: "Overlaps with ulcer symptoms.", evidenceFor: ["Burning"], evidenceAgainst: ["Worse when fasting", "Black stool"], recommendedNextTests: [] },
      ],
      urgentFlags: ["Black stool with anaemia: consider an upper GI bleed; seek review at once if it recurs"],
      notes: "Demo case: stop the NSAID, test for H. pylori, acid suppression.",
    },
    visit: { ago: 4, summary: "Epigastric burning for 3 weeks, one dark stool yesterday. Takes diclofenac for her back.", plan: "Stop diclofenac, start omeprazole, stool antigen test, endoscopy if bleeding recurs." },
    prescription: { drugs: [drug("Omeprazole", "20 mg", "Once daily", "8 weeks")], notes: "Stop diclofenac. Paracetamol for the back pain" },
    followUp: { task: "Review H. pylori result and haemoglobin", inDays: 7 },
  },
  {
    // gout guideline; a thiazide that raises uric acid; borderline kidney function
    fullName: "Shahid Mahmood", heightCm: 171, born: "1974-01-30", gender: "MALE", bloodGroup: "A+", weight: 90,
    chronicDiseases: "Gout, hypertension", currentMedications: "Hydrochlorothiazide 25 mg",
    vitals: [{ ago: 2, systolicBp: 150, diastolicBp: 94, heartRate: 84, temperatureC: 37.6 }],
    labs: [{ ago: 2, labName: "City Lab", results: [{ testCode: "URIC", value: 9.6 }, { testCode: "CREAT", value: 1.5 }, { testCode: "CRP", value: 36 }, { testCode: "GLU_F", value: 112 }, { testCode: "CHOL", value: 226 }] }],
    visit: { ago: 2, summary: "Sudden severe pain, redness and swelling of the right big toe overnight. Similar episode last year.", plan: "Treat the flare, review the thiazide, start urate-lowering therapy once settled." },
    followUp: { task: "Repeat uric acid and kidney function after the flare", inDays: 14 },
  },
  {
    // medication-safety demo: metformin and an NSAID on reduced kidney function; also scores high for kidney disease
    fullName: "Rubina Khatoon", heightCm: 156, born: "1963-06-14", gender: "FEMALE", bloodGroup: "B-", weight: 70,
    chronicDiseases: "Type 2 diabetes, hypertension, chronic kidney disease",
    currentMedications: "Metformin 1000 mg, Losartan 50 mg, Ibuprofen 400 mg as needed",
    vitals: [{ ago: 6, systolicBp: 158, diastolicBp: 94, heartRate: 80, weightKg: 70 }],
    labs: [{ ago: 6, labName: "City Lab", results: [{ testCode: "CREAT", value: 1.9 }, { testCode: "BUN", value: 46 }, { testCode: "GLU_F", value: 182 }, { testCode: "HBA1C", value: 8.9 }, { testCode: "K", value: 5.2 }, { testCode: "HB", value: 10.8 }, { testCode: "NA", value: 138 }] }],
    visit: { ago: 5, summary: "Diabetes poorly controlled, kidney function reduced. Uses ibuprofen for knee pain.", plan: "Review metformin dose for kidney function, stop ibuprofen, repeat renal profile in 2 weeks." },
    followUp: { task: "Repeat renal profile and review diabetes medicines", inDays: 14 },
  },
  {
    // no guideline covers migraine: the AI-suggested plan (way 2) and the "not in a guideline" message
    fullName: "Nasreen Akram", heightCm: 161, born: "1988-04-09", gender: "FEMALE", bloodGroup: "O+", weight: 59, allergies: "Sulfa drugs",
    chronicDiseases: "Migraine",
    vitals: [{ ago: 9, systolicBp: 118, diastolicBp: 76, heartRate: 74 }],
    labs: [{ ago: 9, labName: "City Lab", results: [{ testCode: "HB", value: 12.6 }, { testCode: "GLU_F", value: 90 }, { testCode: "TSH", value: 1.9 }, { testCode: "CREAT", value: 0.7 }] }],
    visit: { ago: 9, summary: "Throbbing one-sided headaches 3 to 4 times a month with nausea and light sensitivity. No red-flag features, normal examination.", plan: "Headache diary, avoid triggers, review in 6 weeks." },
  },
  {
    // a woman of child-bearing age with a urinary infection: cystitis guideline and the pregnancy question
    fullName: "Mehwish Tariq", heightCm: 163, born: "1998-07-05", gender: "FEMALE", bloodGroup: "A-", weight: 60,
    vitals: [{ ago: 1, systolicBp: 110, diastolicBp: 70, heartRate: 86, temperatureC: 37.8 }],
    labs: [{ ago: 1, labName: "City Lab", results: [{ testCode: "WBC", value: 12.4 }, { testCode: "CRP", value: 22 }, { testCode: "CREAT", value: 0.7 }] }],
    visit: { ago: 1, summary: "Burning on passing urine and frequency for 2 days. No loin pain. Pregnancy status not yet asked.", plan: "Urine routine and culture, treat as cystitis once pregnancy is excluded." },
    followUp: { task: "Review urine culture", inDays: 3 },
  },
  {
    // a child: the adult guidelines and the risk models are withheld, and the page says why
    fullName: "Areeba Khan", heightCm: 130, born: "2017-02-21", gender: "FEMALE", bloodGroup: "B+", weight: 27,
    chronicDiseases: "Asthma", currentMedications: "Salbutamol inhaler as needed",
    vitals: [{ ago: 3, systolicBp: 100, diastolicBp: 64, heartRate: 98, spo2: 97, respiratoryRate: 22 }],
    visit: { ago: 3, summary: "Night cough and wheeze after a cold. Peak flow reduced, improves with salbutamol.", plan: "Spacer technique reviewed, step up preventer, review in 4 weeks." },
  },
];

module.exports = { DEMO_EMAIL_DOMAIN, USERS, PATIENTS };
