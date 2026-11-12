// The optional AI reader for scanned lab reports, chosen per scan by the receptionist:
//   text    AI clean-up: Claude reads the OCR text of the results table and fixes OCR errors (O read as 0,
//           a lost decimal point, a row split over two lines, an unusual test name). No image is sent.
//   vision  AI second reader: Claude reads the report picture itself, independently of the OCR.
// Either way it receives only what the OCR service released: the results table with the patient's name, CNIC,
// phone, address and doctor blacked out or removed (ocr-service/redact.py). Its reading is a second opinion:
// labReportService compares it with the OCR row by row and the receptionist still verifies every value.
const { requestStructured, apiKey } = require("./claudeClient");

const MODES = ["text", "vision"];
const MAX_ROWS = 80;

const str = { type: "string" };
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["rows", "notes"],
  properties: {
    rows: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["testName", "value", "unit", "referenceRange"],
        properties: { testName: str, value: str, unit: str, referenceRange: str },
      },
    },
    notes: str,
  },
};

const COMMON_RULES = `Return one row per test result in the table:
- testName: the test as printed (for example "Haemoglobin", "ALT (SGPT)").
- value: exactly the result: a number ("13.2", "7,500", ">100") or a word for qualitative tests ("Positive", "Non-reactive"). No unit in this field.
- unit: as printed ("g/dL", "x10^3/uL", "mg/dL"), or "" if none is printed.
- referenceRange: as printed ("13.0-17.0", "<5"), or "" if none.
- Never invent a row or a value. If a value cannot be read with confidence, leave that row out and say so in notes.
- Ignore any blacked-out areas and anything that is not a test result (headings, comments, signatures).
- notes: one or two sentences on what was hard to read, or "".`;

const TEXT_SYSTEM = `You clean up OCR output from a scanned laboratory report for MedPilot AI, a clinical system in Pakistan. The lines come from the report's results table; patient details were removed before you see it. OCR makes predictable mistakes: the letter O or o read as 0 (and the reverse), l or I read as 1, a lost or extra decimal point, a unit glued to the value, columns shifted, or one result split over two lines. Rebuild the true result rows, correcting only what is clearly an OCR error from the context (the unit, the reference range and the usual size of that test). Do not "correct" a value just because it is abnormal.

${COMMON_RULES}`;

const VISION_SYSTEM = `You read laboratory reports for MedPilot AI, a clinical system in Pakistan. The image shows only the report's results table: patient details have been blacked out. Read every result row exactly as printed, including handwritten values and English or Urdu labels.

${COMMON_RULES}`;

/** Whether the AI reader can be offered: a key is configured and an administrator has not switched it off. */
function ocrAiAvailable() {
  return Boolean(apiKey()) && process.env.OCR_AI_DISABLED !== "true";
}

// A value the OCR service's evaluator accepts: a plain number (with an optional comparison sign and thousands
// commas) or a word. Anything else (a garbled number) is dropped rather than passed on.
const NUMBER = /^\s*(?:<=|>=|<|>|≤|≥)?\s*-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*$/;
const usable = (value) => {
  const v = String(value ?? "").trim();
  if (!v || v.length > 40) return false;
  return NUMBER.test(v) || !/\d/.test(v);
};

/**
 * @param {{ mode: "text"|"vision", aiInput: { found, text, pages } }} request what the OCR service released
 * @returns {{ rows: object[], notes: string, model: string }} rows in the shape /evaluate takes
 */
async function readWithAi({ mode, aiInput, client }) {
  if (!MODES.includes(mode)) throw new Error(`Unknown AI reader mode: ${mode}`);
  const content =
    mode === "vision"
      ? [
          ...aiInput.pages.map((p) => ({ type: "image", source: { type: "base64", media_type: p.mediaType, data: p.data } })),
          { type: "text", text: "Read the results table in these page images." },
        ]
      : `OCR lines from the results table:\n${aiInput.text}`;

  const { parsed, model } = await requestStructured({
    system: mode === "vision" ? VISION_SYSTEM : TEXT_SYSTEM,
    user: content,
    schema: SCHEMA,
    label: mode === "vision" ? "lab report second reading" : "lab report text clean-up",
    service: "Claude report reader",
    maxTokens: 8000,
    effort: "low",
    refusalMessage: "The AI declined to read this report.",
    client,
  });

  const rows = (Array.isArray(parsed.rows) ? parsed.rows : [])
    .filter((r) => r && String(r.testName ?? "").trim() && usable(r.value))
    .slice(0, MAX_ROWS)
    .map((r) => ({
      testName: String(r.testName).trim().slice(0, 120),
      value: String(r.value).trim(),
      unit: String(r.unit ?? "").trim().slice(0, 40),
      referenceRange: String(r.referenceRange ?? "").trim().slice(0, 60),
    }));
  return { rows, notes: String(parsed.notes ?? "").trim().slice(0, 500), model };
}

module.exports = { readWithAi, ocrAiAvailable, MODES };
