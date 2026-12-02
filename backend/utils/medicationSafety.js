const { ALLERGY_CLASSES, CONTRAINDICATIONS, DRUG_CLASSES, DOSE_GUIDE } = require("../data/drugDatabase");
const { ALL_INTERACTIONS } = require("../data/interactions");
const { containsPhrase, mentionsAffirmatively, tokenize, drugLabel } = require("./drugMatching");
const { evaluateDosing } = require("./dosing");

const SEVERITIES = ["critical", "warning", "info"];

// An aspirin allergy also points at NSAIDs, which share the cross-reactivity.
const EXTRA_ALLERGY_TRIGGERS = { nsaid: ["aspirin"] };

// The combined ACE/ARB group would double-report what the class-wide interaction rules already cover.
const DUPLICATE_CLASSES = DRUG_CLASSES.filter((group) => !group.name.includes("RAS blockade"));

// Manual GFR more than this far above the lab-derived value needs a reason.
const MANUAL_GFR_TOLERANCE = 1.25;

const labels = (drugs) => drugs.map(drugLabel).filter(Boolean);

// Every drug or class name any of the checks can recognise. A prescribed drug that matches none of them was not checked at all,
// and the result must say so: "no flag" for a drug the knowledge base has never heard of is not "safe".
let knownTerms = null;
function knownDrugTerms() {
  if (!knownTerms) {
    const terms = new Set();
    for (const { a, b } of ALL_INTERACTIONS) terms.add(a).add(b);
    for (const [allergen, members] of Object.entries(ALLERGY_CLASSES)) {
      terms.add(allergen.replace(/_/g, " "));
      members.forEach((member) => terms.add(member));
    }
    CONTRAINDICATIONS.forEach(({ drug }) => terms.add(drug));
    DRUG_CLASSES.forEach(({ name, drugs }) => {
      terms.add(name.toLowerCase());
      drugs.forEach((drug) => terms.add(drug));
    });
    Object.keys(DOSE_GUIDE).forEach((drug) => terms.add(drug));
    knownTerms = [...terms];
  }
  return knownTerms;
}

// "Losartan/HCTZ", "Metformin + Sitagliptin", "A with B": each part is a drug of its own. Hyphens stay, so co-amoxiclav is one drug.
const COMBINATION_SEPARATOR = /\s*[/+&,]\s*|\s+(?:with|and)\s+/i;
const MAX_REPORTED_NAME = 100;

/**
 * The prescribed (or current) drugs that none of the safety rules or dose limits know about. A name with no Latin letters
 * (Urdu, Cyrillic, punctuation) cannot be matched at all, so it is reported as written rather than dropped. Every part of a
 * combination product has to be known: one known ingredient does not make the whole product known.
 */
function unrecognisedDrugs(drugs) {
  const terms = knownDrugTerms();
  const unknown = new Set();
  for (const drug of drugs) {
    const written = String(drug?.drugName ?? drug?.name ?? "").trim();
    if (!written) continue;
    for (const part of written.split(COMBINATION_SEPARATOR).map((piece) => piece.trim()).filter(Boolean)) {
      const label = tokenize(part).join(" ");
      if (!label) unknown.add(part.slice(0, MAX_REPORTED_NAME));
      else if (!terms.some((term) => containsPhrase(label, term))) unknown.add(label);
    }
  }
  return [...unknown];
}

let interactionTerms = null;
const interactionTermList = () => {
  if (!interactionTerms) interactionTerms = [...new Set(ALL_INTERACTIONS.flatMap(({ a, b }) => [a, b]))];
  return interactionTerms;
};

/**
 * Newly prescribed, recognised drugs that no interaction rule mentions, when the patient takes anything else. The prescriber
 * cannot be told "no interaction found" for a drug the rules never covered. Current medicines are not listed: a rule written
 * for the new drug applies to them by name, and listing every current medicine without a rule would flag nearly every patient.
 */
function interactionUnchecked(newDrugs, existingMeds) {
  const prescribed = newDrugs.filter((drug) => drugLabel(drug));
  const others = prescribed.length + existingMeds.filter((drug) => drugLabel(drug)).length;
  if (prescribed.length === 0 || others < 2) return [];
  const terms = knownDrugTerms();
  return prescribed
    .filter((drug) => {
      const label = drugLabel(drug);
      const recognised = terms.some((term) => containsPhrase(label, term));
      return recognised && !interactionTermList().some((term) => containsPhrase(label, term));
    })
    .map((drug) => ({ drug: drug.drugName ?? drug.name, source: "prescribed" }));
}
const hasDrug = (names, term) => names.some((name) => containsPhrase(name, term));

// Interactions involving at least one drug that is being newly prescribed.
function checkInteractions(newDrugs, existingMeds) {
  const newNames = labels(newDrugs);
  const allNames = [...newNames, ...labels(existingMeds)];

  return ALL_INTERACTIONS.filter(
    (pair) =>
      (hasDrug(allNames, pair.a) && hasDrug(newNames, pair.b)) ||
      (hasDrug(allNames, pair.b) && hasDrug(newNames, pair.a)),
  ).map((pair) => ({
    id: `interaction:${pair.a}+${pair.b}`,
    drug1: pair.a,
    drug2: pair.b,
    severity: pair.severity,
    message: pair.msg,
  }));
}

function checkAllergies(newDrugs, allergyText) {
  const tokens = tokenize(allergyText);
  if (tokens.length === 0) return [];

  const allergyTerms = String(allergyText)
    .split(/[,;\n]/)
    .map((term) => term.trim())
    .filter((term) => term.length >= 3);
  const flags = new Map();

  labels(newDrugs).forEach((drug) => {
    Object.entries(ALLERGY_CLASSES).forEach(([allergen, members]) => {
      const allergenName = allergen.replace(/_/g, " ");
      const triggers = [allergenName, ...(EXTRA_ALLERGY_TRIGGERS[allergen] || [])];
      const trigger = triggers.find((t) => mentionsAffirmatively(allergyText, t));
      // "Allergic to aspirin" prescribing aspirin is already reported as a direct match.
      const coveredByDirectMatch = trigger && trigger !== allergenName && containsPhrase(drug, trigger);
      if (trigger && !coveredByDirectMatch && (containsPhrase(drug, allergenName) || members.some((member) => containsPhrase(drug, member)))) {
        flags.set(`allergy:${allergen}:${drug}`, {
          id: `allergy:${allergen}:${drug}`,
          drug,
          allergen,
          severity: "critical",
          message: `Patient has a known allergy to ${allergen} - ${drug} belongs to the same class and is contraindicated.`,
        });
      }
    });

    allergyTerms.forEach((term) => {
      // Either direction: allergy "aspirin allergy" vs drug "aspirin", or allergy "penicillin" vs drug "penicillin v".
      if (mentionsAffirmatively(term, drug) || (containsPhrase(drug, term) && mentionsAffirmatively(term, term))) {
        const id = `allergy:direct:${tokenize(term).join(" ")}:${drug}`;
        if (!flags.has(id)) {
          flags.set(id, {
            id,
            drug,
            allergen: term,
            severity: "critical",
            message: `Patient's allergy record mentions "${term}" - this matches "${drug}". Verify and avoid if confirmed allergy.`,
          });
        }
      }
    });
  });

  return [...flags.values()];
}

function checkContraindications(newDrugs, conditionText) {
  if (tokenize(conditionText).length === 0) return [];
  const flags = new Map();

  labels(newDrugs).forEach((drug) => {
    CONTRAINDICATIONS.forEach((rule) => {
      if (!containsPhrase(drug, rule.drug)) return;
      if (!rule.conditions.some((c) => mentionsAffirmatively(conditionText, c))) return;
      const id = `contraindication:${rule.drug}:${rule.conditions[0]}`;
      if (!flags.has(id)) flags.set(id, { id, drug, severity: rule.severity, message: rule.msg });
    });
  });

  return [...flags.values()];
}

// Two or more drugs of one class across the new and existing lists, at least one of them new.
// Prescribing something the patient already takes is reported as a repeat, not a pair.
function checkDuplicateTherapy(newDrugs, existingMeds) {
  const newNames = labels(newDrugs);
  const allNames = [...newNames, ...labels(existingMeds)];
  const inClass = (names, group) => names.filter((name) => group.drugs.some((d) => containsPhrase(name, d)));

  return DUPLICATE_CLASSES.flatMap((group) => {
    const all = inClass(allNames, group);
    if (all.length < 2 || inClass(newNames, group).length === 0) return [];

    const unique = [...new Set(all)];
    const message =
      unique.length === 1
        ? `${unique[0]} is already in the patient's current medications (${group.name}) - this would duplicate therapy.`
        : `Duplicate ${group.name} therapy - ${unique.join(" + ")} are both present. Consider reviewing whether both are necessary.`;
    return [{ id: `duplicate:${group.name}`, class: group.name, drugs: unique, severity: "warning", message }];
  });
}

// A clinician-entered GFR replaces the lab-derived clearance, so a much higher value silently
// switches off renal limits. Require a reason when that happens.
function checkRenalInput(renal) {
  if (renal?.source !== "manual" || renal.labCrcl == null || renal.crcl <= renal.labCrcl * MANUAL_GFR_TOLERANCE) return [];
  return [
    {
      id: `renal:manual-gfr@${renal.crcl}`,
      severity: "critical",
      message: `The entered GFR of ${renal.crcl} mL/min is well above the ${renal.labCrcl} mL/min calculated from the latest creatinine, so renal dose limits were relaxed. Confirm the value.`,
    },
  ];
}

/**
 * What the check could not look at, from the summary of a check: unknown drugs, unknown current medicines, drugs whose dose had no
 * range to be compared with and drugs no interaction rule covers. Null when everything was checked.
 */
function uncheckedItems(summary) {
  const list = (value) => (Array.isArray(value) ? value : []);
  const items = {
    unrecognised: list(summary?.unrecognised),
    unrecognisedExisting: list(summary?.unrecognisedExisting),
    doseUnchecked: list(summary?.doseUnchecked),
    interactionUnchecked: list(summary?.interactionUnchecked),
  };
  return Object.values(items).some((entries) => entries.length > 0) ? items : null;
}

const count = (flags, severity) => flags.filter((f) => f.severity === severity).length;

// Runs every check and returns the structure the UI and the save endpoint both rely on.
function runSafetyCheck({ prescription, existingMeds = [], patient = {}, renal = {}, hepaticStatus = null, isPregnant = false }) {
  const interactions = checkInteractions(prescription, existingMeds);
  const allergyFlags = checkAllergies(prescription, patient.allergies);
  // Pregnancy is supplied for this prescription rather than stored on the patient.
  const conditionText = [patient.chronicDiseases, isPregnant ? "pregnant" : ""].filter(Boolean).join("; ");
  const contraindications = checkContraindications(prescription, conditionText);
  const duplicates = checkDuplicateTherapy(prescription, existingMeds);
  const dosing = evaluateDosing(prescription, {
    crcl: renal.crcl ?? null,
    hepaticStatus,
    ageYears: patient.ageYears ?? null,
    weightKg: patient.weightKg ?? null,
    weightAsOf: patient.weightAsOf ?? null,
  });
  dosing.flags.push(...checkRenalInput(renal));

  const allFlags = [...interactions, ...allergyFlags, ...contraindications, ...duplicates, ...dosing.flags];
  const unrecognised = unrecognisedDrugs(prescription);
  // What could not be checked, kept apart from what was flagged: "no flag" only means "safe" when everything was checked.
  const unrecognisedExisting = unrecognisedDrugs(existingMeds);
  // a drug the rules do not know at all is already listed as not checked: its dose is not listed a second time
  const doseUnchecked = dosing.unchecked.filter((entry) => unrecognisedDrugs([{ drugName: entry.drug }]).length === 0);
  const unchecked = interactionUnchecked(prescription, existingMeds);

  return {
    interactions,
    allergyFlags,
    contraindications,
    duplicates,
    doseFlags: dosing.flags,
    dosing: dosing.rows,
    renal,
    unrecognised,
    unrecognisedExisting,
    doseUnchecked,
    interactionUnchecked: unchecked,
    summary: {
      total: allFlags.length,
      critical: count(allFlags, "critical"),
      warning: count(allFlags, "warning"),
      info: count(allFlags, "info"),
      unrecognised,
      unrecognisedExisting,
      doseUnchecked,
      interactionUnchecked: unchecked,
      // no flags AND every drug was one the knowledge base could check, for its dose and for interactions
      safe:
        allFlags.length === 0 &&
        unrecognised.length === 0 &&
        unrecognisedExisting.length === 0 &&
        doseUnchecked.length === 0 &&
        unchecked.length === 0,
    },
    flags: allFlags.sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)),
  };
}

module.exports = {
  checkInteractions,
  checkAllergies,
  checkContraindications,
  checkDuplicateTherapy,
  unrecognisedDrugs,
  uncheckedItems,
  runSafetyCheck,
};
