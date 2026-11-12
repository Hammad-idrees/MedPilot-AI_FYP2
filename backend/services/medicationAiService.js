// The AI check for drugs MedPilot's safety rules do not recognise (on the doctor's click).
// For each unknown drug the AI:
//   1. identifies it: a brand ("Augmentin", "Panadol") becomes its generic ingredients. When the rules know an
//      ingredient, the page sends the identification back with the next check and the RULES then check it, on the
//      page and again when the prescription is saved (medicationSafetyService.applyResolution);
//   2. checks it for this patient: allergy cross-reactions, interactions, the usual dose, kidney and liver
//      adjustment, pregnancy and the patient's conditions. These findings are labelled as the AI's, never mixed
//      with the rule-based flags, and the doctor still has to confirm any drug the rules could not check.
// The AI never removes a rule-based flag. It sees no name, CNIC, phone, date of birth or record id.
const { unrecognisedDrugs } = require("../utils/medicationSafety");
const { requestStructured } = require("./claudeClient");
const medicationSafetyService = require("./medicationSafetyService");
const { patientSummary } = require("./treatmentAiService");

const CONFIDENCE = ["high", "medium", "low"];
const SEVERITY = ["critical", "warning", "info"];
const CATEGORY = ["allergy", "interaction", "dose", "kidney", "liver", "pregnancy", "condition", "other"];

const str = { type: "string" };

const SYSTEM = `You check medicines that MedPilot AI's safety rules do not recognise, for one adult patient in Pakistan. A doctor reads your answer before prescribing; MedPilot's own rules remain the main check.

For each drug the doctor entered:
1. Identify it. Pakistani brand names are common (for example Panadol, Augmentin, Brufen, Disprin, Risek, Glucophage, Flagyl, Calpol). Give its active ingredients as lowercase international generic names (for example "amoxicillin", "clavulanic acid", "paracetamol", not "acetaminophen"). If you cannot identify it with confidence, set identified to false and give no ingredients. Never guess.
2. Check it for THIS patient only: allergy cross-reactions (for example a penicillin allergy and any penicillin-containing product), interactions with the patient's current medicines and the other drugs being prescribed, whether the entered dose and frequency fit the usual adult dose, kidney and liver adjustment, pregnancy, and the patient's conditions.
   severity "critical": should not be given as written. "warning": needs a change or monitoring. "info": worth knowing.
   Only findings that apply to this patient; an empty list when there are none. Do not repeat general drug information.
3. usualAdultDose: the usual adult dose in one short line. summary: one sentence for the doctor.

Be concise: each message under 250 characters.`;

/** The prescribed drugs the rules do not recognise, as entered. */
const unknownDrugs = (prescription) => prescription.filter((d) => unrecognisedDrugs([d]).length > 0);

/**
 * @param {{ patientId, prescription, gfr?, hepaticStatus?, isPregnant? }} payload the same payload as the safety check
 * @returns {{ model, drugs: object[], aiResolution: object }} aiResolution: entered name -> generic name, for the identified drugs
 */
async function checkUnknownDrugs(doctorUserId, payload, { client } = {}) {
  const { patientId, prescription, isPregnant, hepaticStatus } = payload;
  // authorises the doctor for this patient before anything is sent
  await medicationSafetyService.loadPatientForDoctor(doctorUserId, patientId);
  const unknown = unknownDrugs(prescription);
  if (unknown.length === 0) return { model: null, drugs: [], aiResolution: {} };

  const entered = [...new Set(unknown.map((d) => String(d.drugName).trim()))];
  const { text: patientText } = await patientSummary(doctorUserId, patientId, { isPregnant, hepaticStatus });
  const describe = (d) => `${d.drugName} ${d.dose || "(no dose)"} ${d.frequency || ""}`.trim();
  const known = prescription.filter((d) => !unknown.includes(d));

  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["drugs"],
    properties: {
      drugs: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["entered", "identified", "isBrand", "ingredients", "confidence", "findings", "usualAdultDose", "summary"],
          properties: {
            entered: { type: "string", enum: entered },
            identified: { type: "boolean" },
            isBrand: { type: "boolean" },
            ingredients: { type: "array", items: str },
            confidence: { type: "string", enum: CONFIDENCE },
            findings: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["severity", "category", "message"],
                properties: { severity: { type: "string", enum: SEVERITY }, category: { type: "string", enum: CATEGORY }, message: str },
              },
            },
            usualAdultDose: str,
            summary: str,
          },
        },
      },
    },
  };

  const { parsed, model } = await requestStructured({
    system: SYSTEM,
    user: [
      patientText,
      "",
      `Drugs to check (not recognised by MedPilot's rules): ${unknown.map(describe).join("; ")}`,
      `Other drugs in this prescription (already checked by the rules): ${known.length ? known.map(describe).join("; ") : "none"}`,
    ].join("\n"),
    schema,
    label: "drug check",
    service: "Claude drug check",
    maxTokens: 6000,
    effort: "medium",
    refusalMessage: "The AI declined to check these drugs. Check them in another reference.",
    client,
  });

  const clip = (v, max) => String(v ?? "").trim().slice(0, max);
  const aiResolution = {};
  const seen = new Set();
  const drugs = (Array.isArray(parsed.drugs) ? parsed.drugs : [])
    .filter((d) => entered.includes(d.entered) && !seen.has(d.entered) && seen.add(d.entered))
    .map((d) => {
      const ingredients = (Array.isArray(d.ingredients) ? d.ingredients : [])
        .map((i) => clip(i, 60).toLowerCase())
        .filter(Boolean)
        .slice(0, 6);
      const confidence = CONFIDENCE.includes(d.confidence) ? d.confidence : "low";
      const checkedAs = ingredients.join(" + ");
      // the rules can take over when the identification is confident and they know at least one ingredient
      const rulesKnow = ingredients.filter((i) => unrecognisedDrugs([{ drugName: i }]).length === 0);
      const resolvedForRules = d.identified === true && confidence !== "low" && rulesKnow.length > 0;
      if (resolvedForRules) aiResolution[d.entered] = checkedAs;
      return {
        entered: d.entered,
        identified: d.identified === true,
        isBrand: d.isBrand === true,
        ingredients,
        confidence,
        resolvedForRules,
        ingredientsRulesKnow: rulesKnow,
        findings: (Array.isArray(d.findings) ? d.findings : []).slice(0, 8).map((f) => ({
          severity: SEVERITY.includes(f.severity) ? f.severity : "info",
          category: CATEGORY.includes(f.category) ? f.category : "other",
          message: clip(f.message, 400),
        })),
        usualAdultDose: clip(d.usualAdultDose, 200),
        summary: clip(d.summary, 400),
      };
    });

  return { model, drugs, aiResolution };
}

module.exports = { checkUnknownDrugs, unknownDrugs };
