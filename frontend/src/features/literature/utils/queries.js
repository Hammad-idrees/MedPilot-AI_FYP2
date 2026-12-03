export const MIN_QUERY_LENGTH = 3;
export const MAX_QUERY_LENGTH = 200;

export const FILTER_OPTIONS = [
  { value: "none", label: "All articles" },
  { value: "reviews", label: "Reviews and meta-analyses" },
  { value: "trials", label: "Randomised trials" },
  { value: "guidelines", label: "Guidelines" },
];

// The search text for "search this diagnosis": the diagnosis name without a trailing qualifier such as
// "(suspected)", which would only narrow the PubMed search to nothing. Empty when there is nothing usable.
export function diagnosisSearchQuery(diagnosis) {
  const text = String(diagnosis ?? "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUERY_LENGTH)
    .trim();
  return text.length >= MIN_QUERY_LENGTH ? text : "";
}

export function literaturePath(query) {
  const q = diagnosisSearchQuery(query);
  return q ? `/doctor/literature?q=${encodeURIComponent(q)}` : "/doctor/literature";
}

export function isSearchable(text) {
  const length = String(text ?? "").trim().length;
  return length >= MIN_QUERY_LENGTH && length <= MAX_QUERY_LENGTH;
}

// The server accepts questions of 3 to 500 characters (POST /api/literature/ask).
export const MAX_QUESTION_LENGTH = 500;
export const isAskable = (text) => {
  const t = String(text || "").trim();
  return t.length >= 3 && t.length <= MAX_QUESTION_LENGTH;
};
