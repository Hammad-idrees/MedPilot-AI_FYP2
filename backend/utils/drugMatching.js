// Whole-word matching for drug and condition names. Plain substring matching
// confuses names ("pregnant" inside "not pregnant", short stems inside longer words).

// Brand names and spelling variants, normalised to the generic names used by the knowledge base.
// A value may expand to several tokens (a combination product matches each of its parts).
const ALIASES = {
  brufen: "ibuprofen",
  advil: "ibuprofen",
  nurofen: "ibuprofen",
  voltaren: "diclofenac",
  ponstan: "mefenamic acid",
  panadol: "paracetamol",
  tylenol: "paracetamol",
  calpol: "paracetamol",
  acetaminophen: "paracetamol",
  augmentin: "co amoxiclav",
  hctz: "hydrochlorothiazide",
  xarelto: "rivaroxaban",
  eliquis: "apixaban",
  pradaxa: "dabigatran",
  septrin: "co trimoxazole",
  risek: "omeprazole",
  coumadin: "warfarin",
  glucophage: "metformin",
  lasix: "furosemide",
  zocor: "simvastatin",
  lipitor: "atorvastatin",
  norvasc: "amlodipine",
  zestril: "lisinopril",
  cozaar: "losartan",
  plavix: "clopidogrel",
  ventolin: "salbutamol",
  flagyl: "metronidazole",
  cipro: "ciprofloxacin",
  zithromax: "azithromycin",
  bactrim: "co trimoxazole",
  glyburide: "glibenclamide",
  cephalexin: "cefalexin",
  labetalol: "labetolol",
  sulpha: "sulfa",
  sulphonamide: "sulfa",
  // Co-trimoxazole is trimethoprim plus sulfamethoxazole, so it inherits both sets of rules.
  trimoxazole: "trimoxazole trimethoprim sulfamethoxazole",
};

// What a drug's label shows is the alias expanded once (a brand becomes its generic name). Matching goes further, so that a
// brand of a brand ("bactrim" is "co trimoxazole", which is trimethoprim plus sulfamethoxazole) and a combination product meet
// the rules of every ingredient, without those extra words ending up in the label shown to the doctor or in flag ids.
const INGREDIENTS = {
  // co-amoxiclav is amoxicillin plus clavulanic acid
  amoxiclav: ["amoxicillin"],
};

const normalise = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

const expandOnce = (token) => (Object.hasOwn(ALIASES, token) ? ALIASES[token].split(" ") : [token]);

// Expands until nothing changes; a key is expanded once per chain, so a value that repeats its own key cannot loop.
function expandDeep(token, seen = new Set()) {
  const pieces = Object.hasOwn(ALIASES, token) && !seen.has(token) ? ALIASES[token].split(" ") : [token];
  const next = new Set(seen).add(token);
  const expanded = pieces.flatMap((piece) => (piece === token ? [piece] : expandDeep(piece, next)));
  return [...new Set(expanded.flatMap((piece) => [piece, ...(INGREDIENTS[piece] ?? [])]))];
}

// Tokens used for matching.
const tokenize = (text) => normalise(text).flatMap((token) => expandDeep(token));

// Tokens used for the label: one level of aliasing only.
const labelTokens = (text) => normalise(text).flatMap(expandOnce);
// "nsaids" in a record should match the class "nsaid"; only the haystack side may be plural.
const sameWord = (haystackWord, needleWord) =>
  haystackWord === needleWord ||
  (needleWord.length >= 4 && (haystackWord === `${needleWord}s` || haystackWord === `${needleWord}es`));

// Every index where `needle` tokens appear as a contiguous run in `haystack`.
function findPhrases(haystackTokens, needleText) {
  const needle = tokenize(needleText);
  const hits = [];
  if (needle.length === 0) return hits;
  for (let i = 0; i + needle.length <= haystackTokens.length; i += 1) {
    if (needle.every((token, j) => sameWord(haystackTokens[i + j], token))) hits.push(i);
  }
  return hits;
}

const containsPhrase = (haystackText, needleText) => findPhrases(tokenize(haystackText), needleText).length > 0;

const NEGATIONS = new Set(["no", "not", "without", "denies", "never"]);
const CLAUSE_BREAK = /[,;.\n]+/;

// True when at least one mention is not negated. Negation is only looked for inside the same
// clause, so "Hypertension, no surgeries, asthma" still counts asthma, while "not pregnant" does not.
function mentionsAffirmatively(haystackText, needleText) {
  return String(haystackText || "")
    .split(CLAUSE_BREAK)
    .some((clause) => {
      const tokens = tokenize(clause);
      return findPhrases(tokens, needleText).some(
        (at) => !tokens.slice(Math.max(0, at - 3), at).some((token) => NEGATIONS.has(token)),
      );
    });
}

// Normalised drug label used as the identity of a drug in flags and de-duplication.
const drugLabel = (drug) => labelTokens(drug?.drugName || drug?.name || "").join(" ");

module.exports = { tokenize, containsPhrase, mentionsAffirmatively, drugLabel };
