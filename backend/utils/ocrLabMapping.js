// Maps verified OCR rows (ocr-service test catalog) onto the clinical lab registry (data/referenceRanges.js)
// so they can be saved as a LabReport and flow into flagging, trends, alerts and risk scoring.
//
// Safety rule: a value is only passed on when its unit is the registry unit or a conversion we are sure of.
// Anything else is skipped with a reason, because a value in the wrong unit would be flagged wrongly.

const MG_DL_PER_MMOL = {
  glucose: 18.016,
  cholesterol: 38.67,
  triglycerides: 88.57,
  calcium: 4.008,
};

// ocrCode -> { code, name, unit (registry unit), factors: { normalizedUnit: multiplier } }
const MAPPINGS = {
  HGB: { code: "HB", unit: "g/dL", factors: { "g/dl": 1, "g/l": 0.1 } },
  RBC: { code: "RBC", unit: "x10^6/uL", factors: { "10^6/ul": 1 } },
  WBC: { code: "WBC", unit: "x10^3/uL", factors: { "10^3/ul": 1, "/cumm": 0.001 } },
  PLT: { code: "PLT", unit: "x10^3/uL", factors: { "10^3/ul": 1, "/cumm": 0.001 } },
  HCT: { code: "HCT", unit: "%", factors: { "%": 1 } },
  MCV: { code: "MCV", unit: "fL", factors: { fl: 1 } },
  ESR: { code: "ESR", unit: "mm/hr", factors: { "mm/hr": 1 } },
  CHOL: { code: "CHOL", unit: "mg/dL", factors: { "mg/dl": 1, "mmol/l": MG_DL_PER_MMOL.cholesterol } },
  LDL: { code: "LDL", unit: "mg/dL", factors: { "mg/dl": 1, "mmol/l": MG_DL_PER_MMOL.cholesterol } },
  HDL: { code: "HDL", unit: "mg/dL", factors: { "mg/dl": 1 } },
  TRIG: { code: "TG", unit: "mg/dL", factors: { "mg/dl": 1, "mmol/l": MG_DL_PER_MMOL.triglycerides } },
  GLU_F: { code: "GLU_F", unit: "mg/dL", factors: { "mg/dl": 1, "mmol/l": MG_DL_PER_MMOL.glucose } },
  GLU_R: { code: "GLU_R", unit: "mg/dL", factors: { "mg/dl": 1, "mmol/l": MG_DL_PER_MMOL.glucose } },
  HBA1C: { code: "HBA1C", unit: "%", factors: { "%": 1 } },
  TBIL: { code: "BILT", unit: "mg/dL", factors: { "mg/dl": 1, "umol/l": 1 / 17.1 } },
  ALT: { code: "ALT", unit: "U/L", factors: { "u/l": 1 } },
  AST: { code: "AST", unit: "U/L", factors: { "u/l": 1 } },
  ALP: { code: "ALP", unit: "U/L", factors: { "u/l": 1 } },
  ALB: { code: "ALB", unit: "g/dL", factors: { "g/dl": 1 } },
  BUN: { code: "BUN", unit: "mg/dL", factors: { "mg/dl": 1 } },
  CREA: { code: "CREAT", unit: "mg/dL", factors: { "mg/dl": 1, "umol/l": 1 / 88.4 } },
  URIC: { code: "URIC", unit: "mg/dL", factors: { "mg/dl": 1 } },
  NA: { code: "NA", unit: "mmol/L", factors: { "mmol/l": 1 } },
  K: { code: "K", unit: "mmol/L", factors: { "mmol/l": 1 } },
  CL: { code: "CL", unit: "mmol/L", factors: { "mmol/l": 1 } },
  CA: { code: "CA", unit: "mg/dL", factors: { "mg/dl": 1, "mmol/l": MG_DL_PER_MMOL.calcium } },
  TSH: { code: "TSH", unit: "mIU/L", factors: { "miu/l": 1 } },
  CRP: { code: "CRP", unit: "mg/L", factors: { "mg/l": 1 } },
  // read by the OCR service and now tracked in the clinical record
  MCH: { code: "MCH", unit: "pg", factors: { pg: 1 } },
  MCHC: { code: "MCHC", unit: "g/dL", factors: { "g/dl": 1, "g/l": 0.1 } },
  RDW: { code: "RDW", unit: "%", factors: { "%": 1 } },
  NEUT: { code: "NEUT", unit: "%", factors: { "%": 1 } },
  LYMPH: { code: "LYMPH", unit: "%", factors: { "%": 1 } },
  EOS: { code: "EOS", unit: "%", factors: { "%": 1 } },
  DBIL: { code: "DBIL", unit: "mg/dL", factors: { "mg/dl": 1, "umol/l": 1 / 17.1 } },
  GGT: { code: "GGT", unit: "U/L", factors: { "u/l": 1 } },
  TP: { code: "TP", unit: "g/dL", factors: { "g/dl": 1, "g/l": 0.1 } },
  GLOB: { code: "GLOB", unit: "g/dL", factors: { "g/dl": 1, "g/l": 0.1 } },
  HCO3: { code: "HCO3", unit: "mmol/L", factors: { "mmol/l": 1 } },
  PHOS: { code: "PHOS", unit: "mg/dL", factors: { "mg/dl": 1, "mmol/l": 3.097 } },
  MG: { code: "MG", unit: "mg/dL", factors: { "mg/dl": 1, "mmol/l": 2.431 } },
  FT4: { code: "FT4", unit: "ng/dL", factors: { "ng/dl": 1, "pmol/l": 1 / 12.87 } },
  VITD: { code: "VITD", unit: "ng/mL", factors: { "ng/ml": 1, "nmol/l": 1 / 2.496 } },
  B12: { code: "B12", unit: "pg/mL", factors: { "pg/ml": 1, "pmol/l": 1.355 } },
  FERR: { code: "FERR", unit: "ng/mL", factors: { "ng/ml": 1 } },
  IRON: { code: "IRON", unit: "ug/dL", factors: { "ug/dl": 1, "umol/l": 5.585 } },
};

// Spelling variants seen on Pakistani and international reports, reduced to one key per unit.
const UNIT_ALIASES = {
  "gm/dl": "g/dl",
  "gms/dl": "g/dl",
  "gm%": "g/dl",
  "iu/l": "u/l",
  "uiu/ml": "miu/l",
  "x10^3/ul": "10^3/ul",
  "10^9/l": "10^3/ul",
  "x10^9/l": "10^3/ul",
  "k/ul": "10^3/ul",
  "thou/ul": "10^3/ul",
  "10^3/mm3": "10^3/ul",
  "x10^6/ul": "10^6/ul",
  "10^12/l": "10^6/ul",
  "x10^12/l": "10^6/ul",
  "m/ul": "10^6/ul",
  "mill/cumm": "10^6/ul",
  "million/cumm": "10^6/ul",
  "millions/cumm": "10^6/ul",
  "cells/cumm": "/cumm",
  "/mm3": "/cumm",
  "/ul": "/cumm",
  cumm: "/cumm",
  "mm/1sthr": "mm/hr",
  "mm/1hr": "mm/hr",
};

function normalizeUnit(unit) {
  const compact = String(unit || "")
    .toLowerCase()
    .replace(/[µμ]/g, "u")
    .replace(/\s+/g, "")
    .replace(/×/g, "x")
    .replace(/\*/g, "^")
    .replace(/³/g, "^3")
    .replace(/⁶/g, "^6")
    .replace(/⁹/g, "^9")
    .replace(/¹²/g, "^12")
    .replace(/10e(\d+)/, "10^$1")
    .replace(/^(x?)10(\d+)\//, "$110^$2/");
  return UNIT_ALIASES[compact] || compact;
}

const BOUND_QUALIFIERS = new Set(["<", ">", "<=", ">="]);

function skip(row, reason) {
  return { testName: row.testName || row.testCode || "Unnamed test", reason };
}

// rows: the verified rows as returned by labReportService (testCode, testName, numericValue, unit).
// Returns the clinical results to save plus every row that was left out and why.
function toClinicalResults(rows) {
  const results = [];
  const skipped = [];

  for (const row of rows || []) {
    const mapping = row.testCode ? MAPPINGS[row.testCode] : undefined;
    if (!row.testCode) {
      skipped.push(skip(row, "test not recognised"));
      continue;
    }
    if (!mapping) {
      skipped.push(skip(row, "not tracked in the clinical record"));
      continue;
    }
    if (typeof row.numericValue !== "number" || !Number.isFinite(row.numericValue)) {
      skipped.push(skip(row, "no numeric value"));
      continue;
    }
    // ">500" or "<0.3" is a limit, not a measurement: saved as 500 it would be flagged as an exact reading
    if (BOUND_QUALIFIERS.has(row.qualifier)) {
      skipped.push(skip(row, `value is a bound (${row.qualifier}${row.numericValue}), not an exact result`));
      continue;
    }
    const factor = mapping.factors[normalizeUnit(row.unit)];
    if (factor === undefined) {
      skipped.push(skip(row, `unit "${row.unit || "missing"}" cannot be converted safely to ${mapping.unit}`));
      continue;
    }
    results.push({
      testCode: mapping.code,
      testName: row.testName,
      value: Number((row.numericValue * factor).toPrecision(6)),
      unit: mapping.unit,
    });
  }
  return { results, skipped };
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

// "Jan", "JAN", "January", "Sept": at least three letters that begin the month's name
function monthNumber(word) {
  const text = String(word).toLowerCase();
  if (text.length < 3) return null;
  const index = MONTHS.findIndex((name) => name.startsWith(text) || (text === "sept" && name === "september"));
  return index === -1 ? null : index + 1;
}

// Two-digit years are read as the nearest year that is not in the future (99 is 1999, 24 is 2024)
function fullYear(text) {
  if (text.length === 4) return Number(text);
  const year = 2000 + Number(text);
  return year > new Date().getUTCFullYear() ? year - 100 : year;
}

const SEP = "[/.\\-\\s]+";
const PATTERNS = [
  { re: /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/, pick: (m) => [m[1], m[2], m[3]] },
  { re: new RegExp(`^(\\d{1,2})${SEP}(\\d{1,2})${SEP}(\\d{4}|\\d{2})$`), pick: (m) => [fullYear(m[3]), m[2], m[1]] },
  { re: new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?${SEP}([a-z]{3,9})\\.?${SEP}(\\d{4}|\\d{2})$`, "i"), pick: (m) => [fullYear(m[3]), monthNumber(m[2]), m[1]] },
  { re: new RegExp(`^([a-z]{3,9})\\.?${SEP}(\\d{1,2})(?:st|nd|rd|th)?${SEP}(\\d{4}|\\d{2})$`, "i"), pick: (m) => [fullYear(m[3]), monthNumber(m[1]), m[2]] },
];

/**
 * OCR dates are free text. Day-first is assumed for numbers (the convention on local reports). Returns
 *   { status: "read", date }        a real, past calendar date
 *   { status: "missing", date: null }    nothing was printed
 *   { status: "unreadable", date: null } something was printed but is not a usable date (impossible, unknown, in the future)
 * so a bad scan can never silently date a result as today.
 */
function readReportDate(text) {
  const raw = String(text ?? "").replace(/,/g, " ").replace(/\s+/g, " ").trim();
  if (!raw) return { status: "missing", date: null };

  for (const { re, pick } of PATTERNS) {
    const match = re.exec(raw);
    if (!match) continue;
    const [year, month, day] = pick(match).map(Number);
    if (!year || !month || !day) break;
    const date = new Date(Date.UTC(year, month - 1, day));
    const valid = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    if (valid && date.getTime() <= Date.now()) return { status: "read", date };
    break;
  }
  return { status: "unreadable", date: null };
}

// The date, or `fallback` when none can be read.
function parseReportDate(text, fallback) {
  const { date } = readReportDate(text);
  return date ?? fallback;
}

module.exports = { toClinicalResults, parseReportDate, readReportDate, normalizeUnit, MAPPINGS };
