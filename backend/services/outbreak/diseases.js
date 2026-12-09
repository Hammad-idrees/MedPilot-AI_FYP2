// Which of the model's 30 diseases an outbreak signal can raise (communicable ones only, matching the engine's
// diagnosis_v2/outbreak.py), and how outbreak wording maps onto them.
const { matchModelDisease, MODEL_DISEASE_ALIASES } = require("../../data/diseaseKnowledge");

const OUTBREAK_DISEASES = [
  "dengue", "malaria", "typhoid", "tuberculosis", "pneumonia", "viral_hepatitis", "gastroenteritis",
  "common_cold", "chickenpox", "influenza", "whooping_cough", "pharyngitis", "bronchitis",
];

// Surveillance wording that the model's disease names do not cover. Cholera and acute watery diarrhoea present as
// acute gastroenteritis; influenza-like illness and seasonal flu as influenza; pertussis as whooping cough.
const EXTRA_ALIASES = {
  gastroenteritis: ["cholera", "acute watery diarrhoea", "acute watery diarrhea", "awd", "acute diarrhoea", "acute diarrhea", "bloody diarrhoea", "bloody diarrhea"],
  influenza: ["influenza like illness", "ili", "seasonal influenza", "h1n1", "h3n2", "avian influenza"],
  whooping_cough: ["pertussis"],
  viral_hepatitis: ["hepatitis a", "hepatitis e", "acute viral hepatitis", "avh"],
  typhoid: ["enteric fever", "xdr typhoid", "salmonella typhi"],
  pneumonia: ["severe acute respiratory infection", "sari", "acute respiratory infection"],
  tuberculosis: ["tb"],
};

const words = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The outbreak disease a piece of text names, or null. */
function matchOutbreakDisease(text) {
  const t = ` ${words(text)} `;
  for (const [disease, aliases] of Object.entries(EXTRA_ALIASES)) {
    if (aliases.some((a) => t.includes(` ${words(a)} `))) return disease;
  }
  const d = matchModelDisease(text);
  return d && OUTBREAK_DISEASES.includes(d) ? d : null;
}

const label = (disease) => {
  const names = MODEL_DISEASE_ALIASES[disease];
  const first = names?.[0] || disease;
  return first.charAt(0).toUpperCase() + first.slice(1);
};

module.exports = { OUTBREAK_DISEASES, matchOutbreakDisease, label };
