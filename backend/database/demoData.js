// Fictional people and records for demonstrations. Nothing here is real: names, CNICs and phone numbers are
// invented, and the CNIC prefix 99999 can never belong to a real person. Times are "days before the seed ran".
const DEMO_EMAIL_DOMAIN = "@demo.medpilot.local";

const USERS = [
  { key: "doctor", role: "DOCTOR", fullName: "Dr. Sara Ahmed", email: `doctor${DEMO_EMAIL_DOMAIN}`, specialization: "Internal Medicine", licenceNumber: "DEMO-PMDC-0001" },
  { key: "receptionist", role: "RECEPTIONIST", fullName: "Nadia Qureshi", email: `receptionist${DEMO_EMAIL_DOMAIN}` },
  { key: "labAdmin", role: "LAB_ADMIN", fullName: "Farhan Lab Admin", email: `labadmin${DEMO_EMAIL_DOMAIN}` },
  { key: "researcher", role: "RESEARCHER", fullName: "Dr. Iqra Researcher", email: `researcher${DEMO_EMAIL_DOMAIN}` },
  { key: "student", role: "STUDENT", fullName: "Student Demo", email: `student${DEMO_EMAIL_DOMAIN}` },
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
];

module.exports = { DEMO_EMAIL_DOMAIN, USERS, PATIENTS };
