// Compares the OCR reading of a lab report with the AI reading of the same (redacted) report, row by row.
// The OCR value stays the value; the AI reading is a second opinion the receptionist sees:
//   agree      both read the same value: confidence raised
//   disagree   they differ: the AI's reading is kept in aiValue and the row is marked for review
//   unchecked  the AI did not report this test
//   ai_only    only the AI found the test: added as a row to check, never trusted on its own
// Nothing here decides a value: the receptionist still verifies every row.

const AGREE_CONFIDENCE = 95;
const DISAGREE_CONFIDENCE = 40;
const AI_ONLY_CONFIDENCE = 50;

const normName = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const keyOf = (row) => row.testCode || `name:${normName(row.testName)}`;
const normText = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

// null, undefined and "" are "no number", not 0: otherwise "Positive" and "Negative" would both read as 0 and agree
const toNumber = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));

function sameValue(a, b) {
  const x = toNumber(a.numericValue);
  const y = toNumber(b.numericValue);
  if (Number.isFinite(x) && Number.isFinite(y)) {
    return Math.abs(x - y) <= Math.max(0.011, 0.01 * Math.max(Math.abs(x), Math.abs(y)));
  }
  return normText(a.value) !== "" && normText(a.value) === normText(b.value);
}

// Two names for the same test when one contains the other ("dengue ns1 antigen" in "dengue ns1 antigen postive")
const namesOverlap = (a, b) => {
  const x = normName(a);
  const y = normName(b);
  return Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x));
};

/**
 * The AI row that reads the same test as an OCR row. First by test code (or exact name); then, for a row whose
 * name the OCR garbled, by overlapping names, or by the same value when the OCR could not recognise the test.
 */
function findPartner(row, ai, used) {
  const direct = ai.get(keyOf(row));
  if (direct && !used.has(keyOf(row))) return { key: keyOf(row), other: direct };
  for (const [key, other] of ai) {
    if (used.has(key)) continue;
    if (row.testCode && other.testCode && row.testCode !== other.testCode) continue;
    if (namesOverlap(row.testName, other.testName) || (!row.testCode && other.testCode && sameValue(row, other))) return { key, other };
  }
  return null;
}

/**
 * @param {object[]} ocrRows evaluated OCR rows
 * @param {object[]} aiRows evaluated AI rows (the same shape)
 * @returns {{ rows: object[], counts: { agree, disagree, unchecked, aiOnly, renamed }, summary: string }}
 */
function compareReadings(ocrRows, aiRows) {
  const ai = new Map();
  for (const row of aiRows) if (!ai.has(keyOf(row))) ai.set(keyOf(row), row);
  const used = new Set();
  const counts = { agree: 0, disagree: 0, unchecked: 0, aiOnly: 0, renamed: 0 };

  // exact matches first, so a fuzzy match never takes a row that has its own exact partner
  const exact = new Set(ocrRows.filter((row) => ai.has(keyOf(row))).map(keyOf));
  exact.forEach((key) => used.add(key));
  const partners = ocrRows.map((row) => (exact.has(keyOf(row)) ? { key: keyOf(row), other: ai.get(keyOf(row)) } : null));
  ocrRows.forEach((row, i) => {
    if (partners[i]) return;
    const found = findPartner(row, ai, used);
    if (found) {
      used.add(found.key);
      partners[i] = found;
    }
  });

  const rows = ocrRows.map((ocrRow, i) => {
    const partner = partners[i];
    if (!partner) {
      counts.unchecked += 1;
      return { ...ocrRow, source: "ocr", aiCheck: "unchecked", aiValue: null };
    }
    const { other } = partner;
    // the OCR could not recognise the test but the AI could: take the AI's name, and say so
    let row = ocrRow;
    if (!ocrRow.testCode && other.testCode) {
      counts.renamed += 1;
      row = { ...ocrRow, testCode: other.testCode, testName: other.testName, renamedFrom: String(ocrRow.testName).slice(0, 120) };
    }
    if (sameValue(row, other)) {
      counts.agree += 1;
      return { ...row, source: "ocr", aiCheck: "agree", aiValue: null, confidence: Math.max(row.confidence ?? 0, AGREE_CONFIDENCE) };
    }
    counts.disagree += 1;
    return {
      ...row,
      source: "ocr",
      aiCheck: "disagree",
      aiValue: String(other.value ?? "").slice(0, 60),
      confidence: Math.min(row.confidence ?? DISAGREE_CONFIDENCE, DISAGREE_CONFIDENCE),
    };
  });

  for (const [key, row] of ai) {
    if (used.has(key)) continue;
    counts.aiOnly += 1;
    rows.push({ ...row, source: "ai", aiCheck: "ai_only", aiValue: null, confidence: AI_ONLY_CONFIDENCE });
  }

  const checked = counts.agree + counts.disagree;
  const parts = [
    checked ? `AI agreed with ${counts.agree} of ${checked} values` : "AI could not confirm any value",
    counts.disagree ? `${counts.disagree} differ` : null,
    counts.renamed ? `${counts.renamed} test name${counts.renamed === 1 ? "" : "s"} corrected` : null,
    counts.aiOnly ? `${counts.aiOnly} found only by AI` : null,
    counts.unchecked ? `${counts.unchecked} not seen by AI` : null,
  ].filter(Boolean);
  return { rows, counts, summary: `${parts.join("; ")}.` };
}

module.exports = { compareReadings, sameValue };
