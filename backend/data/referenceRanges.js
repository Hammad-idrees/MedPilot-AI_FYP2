// Adult reference ranges in conventional units. Children (<18) have no range
// on purpose, so their results are flagged NO_REFERENCE instead of mis-flagged.
const ADULT = { ageMinYears: 18, ageMaxYears: 150 };

function r(testCode, testName, unit, category, low, high, criticalLow, criticalHigh, sex = null) {
  return { testCode, testName, unit, category, sex, low, high, criticalLow, criticalHigh, ...ADULT };
}

const REFERENCE_RANGES = [
  // Haematology
  r("HB", "Haemoglobin", "g/dL", "Haematology", 13.5, 17.5, 7, 20, "MALE"),
  r("HB", "Haemoglobin", "g/dL", "Haematology", 12.0, 15.5, 7, 20, "FEMALE"),
  r("WBC", "White blood cells", "x10^3/uL", "Haematology", 4.0, 11.0, 2, 30),
  r("PLT", "Platelets", "x10^3/uL", "Haematology", 150, 450, 50, 1000),
  r("HCT", "Haematocrit", "%", "Haematology", 41, 53, 20, 60, "MALE"),
  r("HCT", "Haematocrit", "%", "Haematology", 36, 46, 20, 60, "FEMALE"),
  r("RBC", "Red blood cells", "x10^6/uL", "Haematology", 4.5, 5.9, null, null, "MALE"),
  r("RBC", "Red blood cells", "x10^6/uL", "Haematology", 4.1, 5.1, null, null, "FEMALE"),
  r("MCV", "Mean corpuscular volume", "fL", "Haematology", 80, 100, null, null),
  r("ESR", "Erythrocyte sedimentation rate", "mm/hr", "Haematology", 0, 15, null, null, "MALE"),
  r("ESR", "Erythrocyte sedimentation rate", "mm/hr", "Haematology", 0, 20, null, null, "FEMALE"),
  r("INR", "INR", "", "Haematology", 0.8, 1.2, null, 5),

  // Diabetes
  r("GLU_F", "Glucose (fasting)", "mg/dL", "Diabetes", 70, 99, 40, 500),
  r("GLU_R", "Glucose (random)", "mg/dL", "Diabetes", 70, 140, 40, 500),
  r("HBA1C", "HbA1c", "%", "Diabetes", 4.0, 5.6, null, 14),

  // Lipids
  r("CHOL", "Total cholesterol", "mg/dL", "Lipids", null, 199, null, null),
  r("LDL", "LDL cholesterol", "mg/dL", "Lipids", null, 99, null, null),
  r("HDL", "HDL cholesterol", "mg/dL", "Lipids", 40, null, null, null, "MALE"),
  r("HDL", "HDL cholesterol", "mg/dL", "Lipids", 50, null, null, null, "FEMALE"),
  r("TG", "Triglycerides", "mg/dL", "Lipids", null, 149, null, null),

  // Renal
  r("CREAT", "Creatinine", "mg/dL", "Renal", 0.7, 1.3, null, 7, "MALE"),
  r("CREAT", "Creatinine", "mg/dL", "Renal", 0.6, 1.1, null, 7, "FEMALE"),
  r("BUN", "Blood urea nitrogen", "mg/dL", "Renal", 7, 20, null, 100),
  r("URIC", "Uric acid", "mg/dL", "Renal", 3.5, 7.2, null, null, "MALE"),
  r("URIC", "Uric acid", "mg/dL", "Renal", 2.6, 6.0, null, null, "FEMALE"),

  // Electrolytes
  r("NA", "Sodium", "mmol/L", "Electrolytes", 135, 145, 120, 160),
  r("K", "Potassium", "mmol/L", "Electrolytes", 3.5, 5.0, 2.5, 6.5),
  r("CL", "Chloride", "mmol/L", "Electrolytes", 98, 107, null, null),
  r("CA", "Calcium", "mg/dL", "Electrolytes", 8.5, 10.5, 6.5, 13),

  // Liver
  r("ALT", "ALT", "U/L", "Liver", 7, 56, null, null),
  r("AST", "AST", "U/L", "Liver", 10, 40, null, null),
  r("ALP", "Alkaline phosphatase", "U/L", "Liver", 44, 147, null, null),
  r("BILT", "Total bilirubin", "mg/dL", "Liver", 0.1, 1.2, null, 15),
  r("ALB", "Albumin", "g/dL", "Liver", 3.5, 5.0, null, null),

  // Endocrine / inflammation / cardiac
  r("TSH", "TSH", "mIU/L", "Endocrine", 0.4, 4.0, null, null),
  r("CRP", "C-reactive protein", "mg/L", "Inflammation", null, 5, null, null),
  r("TROP", "Troponin I", "ng/mL", "Cardiac", null, 0.04, null, 0.4),

  // ---- added: tests the OCR service already reads, and common follow-up tests. Units match what Pakistani
  //      laboratories usually report, so a scanned value is saved without conversion.

  // Haematology: red cell indices, differential (as a percentage of white cells) and clotting
  r("MCH", "Mean corpuscular haemoglobin", "pg", "Haematology", 27, 33, null, null),
  r("MCHC", "Mean corpuscular haemoglobin concentration", "g/dL", "Haematology", 32, 36, null, null),
  r("RDW", "Red cell distribution width", "%", "Haematology", 11.5, 14.5, null, null),
  r("NEUT", "Neutrophils", "%", "Haematology", 40, 75, null, null),
  r("LYMPH", "Lymphocytes", "%", "Haematology", 20, 45, null, null),
  r("EOS", "Eosinophils", "%", "Haematology", 1, 6, null, null),
  r("PT", "Prothrombin time", "sec", "Haematology", 11, 13.5, null, 30),
  r("APTT", "Activated partial thromboplastin time", "sec", "Haematology", 25, 35, null, 70),
  r("DDIMER", "D-dimer", "mg/L FEU", "Haematology", null, 0.5, null, null),

  // Haematinics and vitamins
  r("FERR", "Ferritin", "ng/mL", "Haematinics", 24, 336, null, null, "MALE"),
  r("FERR", "Ferritin", "ng/mL", "Haematinics", 11, 307, null, null, "FEMALE"),
  r("IRON", "Serum iron", "ug/dL", "Haematinics", 60, 170, null, null),
  r("B12", "Vitamin B12", "pg/mL", "Haematinics", 200, 900, null, null),
  r("FOLATE", "Folate (serum)", "ng/mL", "Haematinics", 3, 17, null, null),
  r("VITD", "Vitamin D (25-OH)", "ng/mL", "Vitamins", 30, 100, null, 150),

  // Liver and pancreas
  r("DBIL", "Direct bilirubin", "mg/dL", "Liver", 0, 0.3, null, null),
  r("GGT", "Gamma-glutamyl transferase", "U/L", "Liver", 9, 48, null, null),
  r("TP", "Total protein", "g/dL", "Liver", 6.0, 8.3, null, null),
  r("GLOB", "Globulin", "g/dL", "Liver", 2.0, 3.5, null, null),
  r("LDH", "Lactate dehydrogenase", "U/L", "Liver", 140, 280, null, null),
  r("AMYL", "Amylase", "U/L", "Pancreas", 30, 110, null, null),
  r("LIPASE", "Lipase", "U/L", "Pancreas", 13, 60, null, null),

  // Renal, electrolytes and urine
  r("HCO3", "Bicarbonate", "mmol/L", "Electrolytes", 22, 29, 10, 40),
  r("PHOS", "Phosphate", "mg/dL", "Electrolytes", 2.5, 4.5, 1.0, 9.0),
  r("MG", "Magnesium", "mg/dL", "Electrolytes", 1.7, 2.2, 1.0, 4.0),
  r("UACR", "Urine albumin-to-creatinine ratio", "mg/g", "Renal", null, 29, null, null),

  // Endocrine and muscle
  r("FT4", "Free T4", "ng/dL", "Endocrine", 0.8, 1.8, null, null),
  r("CK", "Creatine kinase", "U/L", "Muscle", 39, 308, null, null, "MALE"),
  r("CK", "Creatine kinase", "U/L", "Muscle", 26, 192, null, null, "FEMALE"),
];

module.exports = { REFERENCE_RANGES };
