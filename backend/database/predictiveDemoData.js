// Fictional patients that give the predictive-analytics screens something to show: a risk profile, a UACR, and 12 to 24 months of
// creatinine, HbA1c and blood pressure. Nothing here is real. The CNIC prefix 99998 can never belong to a real person (the main demo
// uses 99999) and is how the seed recognises its own patients again, because names are encrypted.
//
// No assessments, outcomes, recalibrations or performance numbers are created here: the shadow-mode and recalibration screens must
// say "not enough data yet". Times are "days before the seed ran".

const CNIC_PREFIX = "99998";
const cnic = (index) => `${CNIC_PREFIX}-${String(index).padStart(7, "0")}-${(index % 9) + 1}`;

// [daysAgo, value] pairs
const labs = (testCode, pairs) => pairs.map(([ago, value]) => ({ ago, testCode, value }));
const bps = (pairs) => pairs.map(([ago, systolicBp, diastolicBp]) => ({ ago, systolicBp, diastolicBp }));
const drug = (drugName, dose, frequency) => ({ drugName, dose, route: "Oral", frequency, duration: "30 days" });

const PREDICTIVE_PATIENTS = [
  {
    // eGFR falling about 9 a year from 58 to 39 over two years: heading towards 30 within roughly a year at this pace
    note: "declining kidney function",
    fullName: "Zainab Malik", cnic: cnic(1), born: "1962-02-14", gender: "FEMALE", bloodGroup: "A+", weight: 72, heightCm: 158,
    profile: { smokingStatus: "NEVER", familyHistoryDiabetes: "ONE_PARENT", familyHistoryPrematureCvd: false, waistCm: 92, physicalActivity: "MILD", onBpTreatment: true, hasDiabetes: true },
    labs: [
      ...labs("CREAT", [[720, 1.08], [630, 1.11], [540, 1.16], [450, 1.2], [360, 1.26], [270, 1.32], [180, 1.37], [90, 1.43], [14, 1.49]]),
      ...labs("HBA1C", [[400, 7.3], [200, 7.4], [30, 7.5]]),
      ...labs("UACR", [[200, 62], [14, 85]]),
      ...labs("K", [[14, 5.4]]),
      ...labs("CHOL", [[40, 214]]), ...labs("LDL", [[40, 128]]), ...labs("HDL", [[40, 46]]),
    ],
    vitals: bps([[400, 138, 84], [200, 140, 86], [40, 142, 86]]),
    prescription: { ago: 150, drugs: [drug("Metformin", "500 mg", "Twice daily"), drug("Lisinopril", "10 mg", "Once daily")] },
  },
  {
    // HbA1c climbing from 6.4 to 8.7 over 18 months
    note: "worsening HbA1c",
    fullName: "Tariq Hussain", cnic: cnic(2), born: "1970-08-09", gender: "MALE", bloodGroup: "O+", weight: 88, heightCm: 172,
    profile: { smokingStatus: "CURRENT", familyHistoryDiabetes: "BOTH_PARENTS", familyHistoryPrematureCvd: true, waistCm: 104, physicalActivity: "SEDENTARY", onBpTreatment: false, hasDiabetes: true },
    labs: [
      ...labs("HBA1C", [[540, 6.4], [450, 6.8], [360, 7.1], [270, 7.6], [180, 8.0], [90, 8.4], [20, 8.7]]),
      ...labs("CREAT", [[360, 0.9], [20, 0.95]]),
      ...labs("UACR", [[100, 18]]),
      ...labs("CHOL", [[60, 232]]), ...labs("LDL", [[60, 151]]), ...labs("HDL", [[60, 38]]),
      ...labs("GLU_F", [[20, 168]]),
    ],
    vitals: bps([[300, 128, 82], [150, 130, 84], [40, 132, 84]]),
    // Empagliflozin is deliberately not in the drug database, so the medication panel shows a "not checked" entry
    prescription: { ago: 140, drugs: [drug("Gliclazide", "80 mg", "Twice daily"), drug("Empagliflozin", "10 mg", "Once daily")] },
  },
  {
    // everything stable and tested on time
    note: "stable control",
    fullName: "Nasreen Akhtar", cnic: cnic(3), born: "1975-11-02", gender: "FEMALE", bloodGroup: "B+", weight: 64, heightCm: 160,
    profile: { smokingStatus: "NEVER", familyHistoryDiabetes: "NONE", familyHistoryPrematureCvd: false, waistCm: 80, physicalActivity: "MODERATE", onBpTreatment: false, hasDiabetes: true },
    labs: [
      ...labs("HBA1C", [[540, 6.6], [360, 6.7], [180, 6.5], [40, 6.6]]),
      ...labs("CREAT", [[540, 0.8], [360, 0.8], [180, 0.79], [40, 0.8]]),
      ...labs("UACR", [[60, 12]]),
      ...labs("CHOL", [[60, 168]]), ...labs("LDL", [[60, 88]]), ...labs("HDL", [[60, 58]]),
      ...labs("K", [[60, 4.2]]),
    ],
    vitals: bps([[400, 120, 76], [200, 122, 76], [30, 118, 74]]),
    prescription: { ago: 90, drugs: [drug("Metformin", "500 mg", "Twice daily")] },
  },
  {
    // diabetes with overdue checks and blood pressure above 140/90 at the last two readings
    note: "overdue care gaps",
    fullName: "Imtiaz Baig", cnic: cnic(4), born: "1968-01-20", gender: "MALE", bloodGroup: "AB+", weight: 94, heightCm: 176,
    profile: { smokingStatus: "FORMER", familyHistoryDiabetes: "ONE_PARENT", familyHistoryPrematureCvd: false, waistCm: 108, physicalActivity: "MILD", onBpTreatment: true, hasDiabetes: true },
    labs: [
      ...labs("HBA1C", [[460, 7.8]]),
      ...labs("CREAT", [[500, 1.0], [430, 1.02]]),
    ],
    vitals: bps([[430, 138, 88], [110, 152, 96], [45, 156, 98]]),
    prescription: { ago: 160, drugs: [drug("Amlodipine", "5 mg", "Once daily")] },
  },
  {
    // little recorded: shows what data the "what would sharpen this" panel asks for
    note: "sparse record",
    fullName: "Rubina Shah", cnic: cnic(5), born: "1980-05-17", gender: "FEMALE", bloodGroup: "O-", weight: 66, heightCm: 162,
    labs: [...labs("CREAT", [[40, 0.8]])],
    vitals: bps([[40, 128, 82]]),
  },
];

module.exports = { PREDICTIVE_PATIENTS, CNIC_PREFIX };
