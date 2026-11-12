// Pure helpers for the openFDA drug-label lookup (https://open.fda.gov/apis/drug/label/). No network here.
//
// The label is the manufacturer's FDA-approved prescribing information. MedPilot shows a few of its sections for a drug its own
// safety rules do not know. It is reference text, never a clearance: a drug with no flags in the label is not thereby safe, and a
// drug with no label found has simply not been looked at.

const MAX_NAME_LENGTH = 60;
const MAX_SECTION_CHARS = 2000;
const BOXED_WARNING_MAX_CHARS = 8000; // a boxed warning is the most serious text on a label: it is not shortened below this
const RESULTS_REQUESTED = 10;
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} .'\-/+]*$/u;

// The sections worth showing a prescriber, in the order they are shown.
const SECTIONS = [
  { key: "boxed_warning", title: "Boxed warning" },
  { key: "contraindications", title: "Contraindications" },
  { key: "drug_interactions", title: "Drug interactions" },
  { key: "warnings_and_cautions", title: "Warnings and precautions", alternatives: ["warnings", "warnings_and_precautions"] },
];

/** The drug name as it will be searched for, or null if it is not a plausible drug name. Only this ever leaves the server. */
function normalizeDrugName(raw) {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (text.length < 2 || text.length > MAX_NAME_LENGTH) return null;
  return NAME_PATTERN.test(text) ? text : null;
}

// openFDA search syntax: a quoted phrase. Quotes and backslashes cannot occur after normalizeDrugName, but are removed anyway.
const quoted = (name) => `"${name.replace(/["\\]/g, "")}"`;

function buildLabelQuery(name) {
  const phrase = quoted(name);
  return `openfda.generic_name:${phrase} OR openfda.brand_name:${phrase} OR openfda.substance_name:${phrase}`;
}

const clean = (text) =>
  String(text)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// The cleaned text of a label field, cut to `limit` characters. `truncated` and `fullLength` let the page say plainly when what
// it shows is only the start of the section, so a partial list is never mistaken for the whole one.
function sectionText(value, limit = MAX_SECTION_CHARS) {
  const parts = (Array.isArray(value) ? value : [value]).filter((part) => typeof part === "string");
  const text = clean(parts.join(" "));
  if (!text) return null;
  const truncated = text.length > limit;
  return { text: truncated ? `${text.slice(0, limit - 1)}…` : text, truncated, fullLength: text.length };
}

const hasText = (value) => sectionText(value) !== null;

const names = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === "string").map((v) => clean(v).slice(0, 80)).slice(0, 5) : []);

// "20240315" -> "2024-03-15"
const effectiveDate = (value) => (/^\d{8}$/.test(String(value)) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : null);

// A DailyMed page for the label. The id is checked, because it ends up in a link the browser can follow.
const SET_ID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const labelUrl = (setId) => (SET_ID.test(String(setId)) ? `https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=${setId}` : null);

const sameName = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

function namesMatchExactly(label, name) {
  const openfda = label.openfda && typeof label.openfda === "object" ? label.openfda : {};
  return ["generic_name", "brand_name", "substance_name"].some(
    (field) => Array.isArray(openfda[field]) && openfda[field].some((value) => typeof value === "string" && sameName(value, name)),
  );
}

// A phrase search can return a different product that merely contains the name (amoxicillin finds amoxicillin + clavulanate).
// Prefer a label whose own generic, brand or substance name is the name asked for, and among those one that has the sections a
// prescriber needs. With no exact match the first result is the closest one, and is marked as such.
function pickLabel(results, name) {
  const candidates = Array.isArray(results) ? results.filter((item) => item && typeof item === "object") : [];
  const exact = candidates.filter((item) => namesMatchExactly(item, name));
  if (exact.length > 0) {
    return { label: exact.find((item) => hasText(item.boxed_warning) || hasText(item.drug_interactions)) || exact[0], exactMatch: true };
  }
  return { label: candidates[0] || null, exactMatch: false };
}

/** Turns an openFDA label response into what the page shows. `found` is false when openFDA has no label for the name. */
function parseLabelResponse(body, name) {
  const { label, exactMatch } = pickLabel(body?.results, name);
  if (!label) return { drug: name, found: false, sections: [] };

  const sections = [];
  const missingSections = [];
  for (const { key, title, alternatives = [] } of SECTIONS) {
    const limit = key === "boxed_warning" ? BOXED_WARNING_MAX_CHARS : MAX_SECTION_CHARS;
    const found = [key, ...alternatives].map((field) => sectionText(label[field], limit)).find(Boolean);
    if (found) sections.push({ key, title, ...found });
    else missingSections.push({ key, title });
  }
  const openfda = label.openfda && typeof label.openfda === "object" ? label.openfda : {};
  return {
    drug: name,
    found: true,
    exactMatch,
    missingSections,
    genericNames: names(openfda.generic_name),
    brandNames: names(openfda.brand_name),
    effectiveDate: effectiveDate(label.effective_time),
    url: labelUrl(Array.isArray(openfda.spl_set_id) ? openfda.spl_set_id[0] : openfda.spl_set_id),
    sections,
  };
}

module.exports = { normalizeDrugName, buildLabelQuery, parseLabelResponse, MAX_NAME_LENGTH, MAX_SECTION_CHARS, BOXED_WARNING_MAX_CHARS, RESULTS_REQUESTED, SECTIONS };
