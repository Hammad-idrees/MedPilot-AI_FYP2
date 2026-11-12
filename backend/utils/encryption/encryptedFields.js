// Which columns hold patient data and are stored encrypted. Adding a column here (and running
// scripts/encryptExistingData.js) is all it takes to protect it; the Prisma extension does the rest.
//
// Left as plaintext on purpose: Patient.dateOfBirth (duplicate detection and risk scoring filter on it),
// bloodGroup, gender, numeric vitals and lab values (trends and flagging query them), staff accounts.
// They need database-level controls (disk encryption, access rules) rather than field encryption.
const ENCRYPTED_FIELDS = {
  Patient: ["fullName", "phoneNumber", "cnic", "allergies", "chronicDiseases", "currentMedications"],
  DiagnosisReport: ["chiefComplaint", "symptomsText", "vitals", "differentials", "urgentFlags", "notes"],
  PrescriptionRecord: ["drugs", "notes", "safetyReview"],
  XrayReport: ["findings", "pathologyScores", "imageName"],
  Vitals: ["notes"],
  LabReport: ["labName", "notes"],
  Visit: ["summary", "plan"],
  // a scanned report holds the printed name, CNIC and phone: the OCR text, the lab, the physician and the file name
  LabDocument: ["rawText", "labName", "referringPhysician", "originalFileName"],
  RiskAssessment: ["inputs", "results"],
  Alert: ["message"],
  FollowUp: ["task"],
};

const digitsOnly = (value) => String(value ?? "").replace(/\D/g, "");

// Encrypted columns that must still be findable by exact value: a keyed hash is kept next to them.
const BLIND_INDEXES = {
  Patient: {
    cnic: { column: "cnicHash", label: "patient.cnic", normalize: digitsOnly },
    phoneNumber: { column: "phoneHash", label: "patient.phone", normalize: digitsOnly },
  },
};

module.exports = { ENCRYPTED_FIELDS, BLIND_INDEXES, digitsOnly };
