const { GUIDELINES } = require("../data/treatmentGuidelines");

// Maps free text (an AI-suggested diagnosis, or whatever the doctor typed) to a curated guideline.
// Matching is by whole words after normalisation, so "cap" matches "CAP" but not "capsule", and an entry's
// `excludes` words stop near-misses such as "diabetes insipidus". A mention that is negated or only being
// ruled out ("no hypertension", "r/o pneumonia") does not count. When several entries match, the one with
// the longest matching alias wins ("type 2 diabetes mellitus" beats "diabetes"). No match is a normal
// outcome: the data set is small on purpose, and the caller says so instead of guessing.

const normalise = (text) =>
  ` ${String(text ?? "")
    .toLowerCase()
    .replace(/\br\s*\/\s*o\b/g, "rule out")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;

const hasWord = (haystack, phrase) => haystack.includes(normalise(phrase));

// words that, shortly before an alias, mean the condition is absent or only suspected to be absent
const NEGATORS = new Set(["no", "not", "without", "denies", "never", "negative", "exclude", "excluded", "excludes", "ruled", "rule", "unlikely"]);
// ...and after it ("pneumonia ruled out")
const AFTER_NEGATORS = new Set(["ruled", "excluded", "unlikely", "negative"]);
const NEGATION_WINDOW = 3;

function isAffirmed(haystack, alias) {
  const tokens = haystack.trim().split(" ");
  const needle = normalise(alias).trim().split(" ");
  for (let i = 0; i + needle.length <= tokens.length; i += 1) {
    if (needle.every((word, j) => tokens[i + j] === word)) {
      const before = tokens.slice(Math.max(0, i - NEGATION_WINDOW), i);
      const after = tokens.slice(i + needle.length, i + needle.length + NEGATION_WINDOW);
      if (!before.some((word) => NEGATORS.has(word)) && !after.some((word) => AFTER_NEGATORS.has(word))) return true;
    }
  }
  return false;
}

// negation is judged inside one clause: "No fever, pneumonia" still mentions pneumonia
const clausesOf = (text) => String(text ?? "").split(/[,;.\n]+/).map(normalise).filter((c) => c.trim() !== "");

function matchGuideline(guideline, haystack, clauses) {
  if (guideline.excludes?.some((word) => hasWord(haystack, word))) return null;
  const hits = guideline.aliases.filter((alias) => clauses.some((clause) => isAffirmed(clause, alias)));
  if (hits.length === 0) return null;
  return { guideline, matchedAlias: hits.sort((a, b) => b.length - a.length)[0] };
}

/**
 * Guidelines matching a diagnosis, best match first. Empty when nothing matches.
 * `guidelines` is the set in use (the curated file plus the published guideline library).
 */
function findGuidelines(diagnosisText, guidelines = GUIDELINES) {
  const haystack = normalise(diagnosisText);
  if (haystack.trim() === "") return [];
  const clauses = clausesOf(diagnosisText);
  return guidelines
    .map((g) => matchGuideline(g, haystack, clauses))
    .filter(Boolean)
    .sort((a, b) => b.matchedAlias.length - a.matchedAlias.length)
    .map(({ guideline, matchedAlias }) => ({ guideline, matchedAlias }));
}

const SEX_WORD = { MALE: "men", FEMALE: "women" };

/**
 * Whether a guideline's content was written for this patient. The plan is withheld rather than adapted:
 * a child's dose is not an adult dose divided down, and a pregnant woman needs different drugs.
 * @returns {null | { code: string, message: string }} null when the guideline applies
 */
function checkApplicability(guideline, { age, sex, isPregnant }) {
  const rule = guideline.appliesTo;
  if (!rule) return null;
  if (rule.minAge != null && Number.isFinite(age) && age < rule.minAge) {
    return { code: "UNDER_AGE", message: `This guideline is written for adults (${rule.minAge} and over). The patient is ${age}: use a paediatric guideline and weight-based dosing.` };
  }
  if (rule.sex && sex !== rule.sex) {
    return { code: "SEX", message: `This guideline covers ${SEX_WORD[rule.sex]} only. Other patients need a different approach.` };
  }
  if (rule.notPregnant && isPregnant === true) {
    return { code: "PREGNANT", message: "This guideline is not written for pregnancy, when many of these drugs are unsafe. Use an obstetric guideline." };
  }
  return null;
}

// Women who could be pregnant: pregnancy status should be asked before the plan is trusted.
const mightBePregnant = ({ age, sex }) => sex === "FEMALE" && Number.isFinite(age) && age >= 12 && age <= 50;

// What the safety check found, in the words a doctor needs to choose between regimens.
//   blocked  at least one critical flag: the regimen should not be used as written
//   caution  warnings only
//   unchecked  nothing was flagged but some drug could not be fully checked (unknown, no dose range, no interaction rules)
//   clear    no flag raised and everything was checked (still not a guarantee: see the data file header)
function regimenStatus(flags, summary = null) {
  if (flags.some((f) => f.severity === "critical")) return "blocked";
  if (flags.some((f) => f.severity === "warning")) return "caution";
  if (summary && summary.safe === false) return "unchecked";
  return "clear";
}

module.exports = { findGuidelines, regimenStatus, checkApplicability, mightBePregnant, normalise };
