// The same rule as the server's normalizeDrugName (backend/utils/openFda.js): 2 to 60 letters, digits, spaces and . ' - / +.
const MAX_NAME_LENGTH = 60;
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} .'\-/+]*$/u;
// A trailing "(500 mg)" or "500 mg" is how a dose is typed next to a name; the label search wants the name alone.
const TRAILING_BRACKET = /\s*\([^()]*\)\s*$/;
const TRAILING_STRENGTH = /\s+\d+(?:\.\d+)?\s*(?:mg|mcg|µg|g|ml|iu|units?|%)(?:\s*\/\s*\d*(?:\.\d+)?\s*(?:mg|mcg|g|ml|l|dose))?\s*$/i;

/** The text that would be sent to the FDA for this drug (a trailing strength or bracket removed), or null if the server would refuse it. */
export function labelLookupName(raw) {
  let text = String(raw ?? "").replace(/\s+/g, " ").trim();
  for (let pass = 0; pass < 3; pass += 1) {
    const stripped = text.replace(TRAILING_BRACKET, "").replace(TRAILING_STRENGTH, "").trim();
    if (stripped === text) break;
    text = stripped;
  }
  if (text.length < 2 || text.length > MAX_NAME_LENGTH) return null;
  return NAME_PATTERN.test(text) ? text : null;
}
