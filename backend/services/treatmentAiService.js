// AI in treatment recommendation, always behind MedPilot's own safety rules:
//   adviseRegimen   (way 1) picks, from a guideline's approved regimens, the best fit for this patient and says why
//   suggestPlan     (way 2) suggests a plan when no guideline covers the diagnosis, using only drugs the
//                   safety check knows; every regimen is then safety-checked like a prescription
//   draftGuideline  (way 3) drafts a whole guideline for a doctor to review in the guideline library
// The model never sees a name, CNIC, phone number, date of birth or record id, and nothing it says is
// prescribed: the doctor still prescribes through the medication-safety workflow.
const prisma = require("../utils/prisma");
const { ValidationError } = require("../utils/errors");
const { ageInYears } = require("../utils/labFlagging");
const { DOSE_GUIDE } = require("../data/drugDatabase");
const { describeCalculators } = require("../utils/calculators");
const { regimenStatus, mightBePregnant } = require("../utils/treatmentPlan");
const { normaliseGuidelineContent } = require("../utils/guidelineValidation");
const medicationSafetyService = require("./medicationSafetyService");
const { requestStructured } = require("./claudeClient");

const SERVICE = "Claude treatment service";
const LAB_WINDOW_DAYS = 180;
const MAX_LABS = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

// The drugs the safety check can check fully (it has a dose range for them). Way 2 may only use these.
const titleCase = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const FORMULARY = Object.keys(DOSE_GUIDE).map(titleCase).sort();

const str = { type: "string" };
const strList = { type: "array", items: str };
const LINE_ENUM = { type: "string", enum: ["first", "alternative", "add-on"] };
const FOLLOW_UP = { type: "object", additionalProperties: false, required: ["interval", "note"], properties: { interval: str, note: str } };
const SOURCES = {
  type: "array",
  items: { type: "object", additionalProperties: false, required: ["name", "year"], properties: { name: str, year: { type: "integer" } } },
};

const drugSchema = (drugName) => ({
  type: "object",
  additionalProperties: false,
  required: ["drugName", "dose", "route", "frequency", "duration", "note"],
  properties: { drugName, dose: str, route: str, frequency: str, duration: str, note: str },
});
const regimenSchema = (drugName) => ({
  type: "object",
  additionalProperties: false,
  required: ["label", "line", "when", "drugs", "cautions"],
  properties: { label: str, line: LINE_ENUM, when: str, drugs: { type: "array", items: drugSchema(drugName) }, cautions: strList },
});

const DOSE_FORMAT_RULES = `drugName is the generic name only, with no strength, tablet size or brand ("Artemether-lumefantrine", not "Artemether-lumefantrine (20 mg/120 mg tablets)"). dose is the amount per dose only, as a number and a unit ("500 mg", "1 g", "125 mcg", "80 mg"), under 30 characters; put tablet strengths, combination parts, weight-based dosing and titration in the note. Write each frequency in words the safety check reads: "Once daily", "Twice daily", "Three times daily", "Four times daily", "Every 8 hours" or "As needed (PRN)". Give the whole course in the structured fields (dose, frequency, duration), never only in the note.`;

// ---- the de-identified patient summary ---------------------------------------------------------------

async function recentAbnormalLabs(patientId) {
  const rows = await prisma.labResult.findMany({
    where: { labReport: { patientId, reportDate: { gte: new Date(Date.now() - LAB_WINDOW_DAYS * DAY_MS) } }, flag: { in: ["LOW", "HIGH", "CRITICAL_LOW", "CRITICAL_HIGH"] } },
    orderBy: [{ labReport: { reportDate: "desc" } }, { id: "desc" }],
    distinct: ["testCode"],
    take: MAX_LABS,
    select: { testName: true, value: true, unit: true, flag: true, labReport: { select: { reportDate: true } } },
  });
  return rows.map((r) => `${r.testName} ${r.value} ${r.unit || ""}`.trim() + ` (${r.flag.replace("_", " ").toLowerCase()}, ${Math.floor((Date.now() - r.labReport.reportDate) / DAY_MS)} days ago)`);
}

/** Patient facts the treatment AI may see. No identifiers. */
async function patientSummary(doctorId, patientId, { isPregnant, hepaticStatus } = {}) {
  const { patient, renal } = await medicationSafetyService.loadCheckContext(doctorId, patientId);
  const age = ageInYears(patient.dateOfBirth);
  const meds = medicationSafetyService.parseCurrentMedications(patient.currentMedications).map((m) => m.drugName);
  const labs = await recentAbnormalLabs(patient.id);
  const pregnancy =
    isPregnant === true ? "pregnant" : isPregnant === false ? "not pregnant" : mightBePregnant({ age, sex: patient.gender }) ? "not stated (could be pregnant)" : "not applicable";
  const lines = [
    `Patient: ${age}-year-old ${String(patient.gender || "sex not recorded").toLowerCase()}${patient.weight ? `, weight ${patient.weight} kg` : ""}`,
    `Pregnancy: ${pregnancy}`,
    `Chronic conditions: ${patient.chronicDiseases?.trim() || "none recorded"}`,
    `Allergies: ${patient.allergies?.trim() || "none recorded"}`,
    `Current medicines: ${meds.length ? meds.join(", ") : "none recorded"}`,
    `Kidney function: ${renal?.crcl != null ? `creatinine clearance about ${Math.round(renal.crcl)} mL/min${renal.stale ? " (from an old creatinine result)" : ""}` : "not known (no creatinine on record)"}`,
    `Liver function: ${hepaticStatus || "assumed normal (not stated)"}`,
    `Abnormal lab results in the last ${LAB_WINDOW_DAYS} days: ${labs.length ? labs.join("; ") : "none"}`,
  ];
  return { patient, renal, age, text: lines.join("\n") };
}

// ---- way 1: which approved regimen fits this patient ------------------------------------------------

const ADVICE_SYSTEM = `You advise a doctor in Pakistan, inside the MedPilot AI clinical decision support system, on which regimens of an approved treatment guideline fit one patient best. The doctor decides and prescribes; you explain.

Rules:
- Choose only among the regimens listed, by their id. Never suggest a drug that is not in them.
- MedPilot's safety check has already run each regimen against this patient. A regimen marked "blocked" must not be recommended; explain why it is set aside. Weigh "caution" flags in your reasoning.
- Reason from this patient's kidney function, conditions, current medicines, allergies, abnormal labs, age and pregnancy status, and from each regimen's "when to use".
- A guideline may need more than one regimen together (for example several drug classes in heart failure): list every one you recommend.
- adjustments: concrete changes for this patient (a lower starting dose because of kidney function, a drug to stop, a test before starting). monitoringFocus: what to watch for this patient. missingInformation: facts that would change your advice.
- Be concise: each reason under 300 characters, the summary 2-4 sentences.`;

/**
 * @param {object} plan the result of decisionSupportService.treatmentPlan (matched)
 */
async function adviseRegimen(doctorId, patientId, plan, { isPregnant, hepaticStatus, client } = {}) {
  if (!plan?.matched || !plan.regimens?.length) throw new ValidationError("There is no guideline plan to advise on for this diagnosis.");
  const ids = plan.regimens.map((r) => r.id);
  const { text: patientText } = await patientSummary(doctorId, patientId, { isPregnant, hepaticStatus });

  const regimensText = plan.regimens
    .map((r) =>
      [
        `- id: ${r.id} | ${r.label} | line: ${r.line} | safety check: ${r.status}`,
        `  when to use: ${r.when}`,
        `  drugs: ${r.drugs.map((d) => `${d.drugName} ${d.dose} ${d.frequency} for ${d.duration}`).join("; ")}`,
        r.safety.flags.length ? `  safety flags: ${r.safety.flags.map((f) => `${f.severity}: ${f.message}`).join(" | ")}` : "  safety flags: none",
        r.cautions?.length ? `  cautions: ${r.cautions.join(" | ")}` : null,
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n");

  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["recommendedRegimenIds", "summary", "regimens", "adjustments", "monitoringFocus", "missingInformation"],
    properties: {
      recommendedRegimenIds: { type: "array", items: { type: "string", enum: ids } },
      summary: str,
      regimens: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["regimenId", "verdict", "reason"],
          properties: { regimenId: { type: "string", enum: ids }, verdict: { type: "string", enum: ["recommended", "alternative", "avoid", "not_needed"] }, reason: str },
        },
      },
      adjustments: strList,
      monitoringFocus: strList,
      missingInformation: strList,
    },
  };

  const { parsed, model } = await requestStructured({
    system: ADVICE_SYSTEM,
    user: `Guideline: ${plan.guideline.name}\n\n${patientText}\n\nRegimens:\n${regimensText}`,
    schema,
    label: "treatment advice",
    service: SERVICE,
    maxTokens: 6000,
    effort: "medium",
    client,
  });

  // The safety check outranks the AI: a blocked regimen is never shown as recommended.
  const blocked = new Set(plan.regimens.filter((r) => r.status === "blocked").map((r) => r.id));
  const overridden = [];
  const verdicts = new Map();
  for (const v of Array.isArray(parsed.regimens) ? parsed.regimens : []) {
    if (!ids.includes(v.regimenId) || verdicts.has(v.regimenId)) continue;
    let { verdict, reason } = v;
    if (blocked.has(v.regimenId) && verdict !== "avoid") {
      overridden.push(v.regimenId);
      verdict = "avoid";
      reason = `Blocked by MedPilot's safety check for this patient. ${String(reason ?? "")}`;
    }
    verdicts.set(v.regimenId, { regimenId: v.regimenId, verdict, reason: String(reason ?? "").slice(0, 500) });
  }
  const recommended = [...new Set((parsed.recommendedRegimenIds || []).filter((id) => ids.includes(id)))].filter((id) => {
    if (blocked.has(id)) {
      if (!overridden.includes(id)) overridden.push(id);
      return false;
    }
    return true;
  });
  for (const id of recommended) {
    if (!verdicts.has(id)) verdicts.set(id, { regimenId: id, verdict: "recommended", reason: "" });
  }

  const clip = (items) => (Array.isArray(items) ? items.map((s) => String(s).slice(0, 400)).filter(Boolean).slice(0, 8) : []);
  return {
    model,
    recommendedRegimenIds: recommended,
    summary: String(parsed.summary ?? "").slice(0, 1200),
    regimens: ids.filter((id) => verdicts.has(id)).map((id) => verdicts.get(id)),
    adjustments: clip(parsed.adjustments),
    monitoringFocus: clip(parsed.monitoringFocus),
    missingInformation: clip(parsed.missingInformation),
    overriddenBySafetyCheck: overridden,
    note: "AI advice on choosing between approved regimens. The safety check outranks it, and the prescriber decides.",
  };
}

// ---- way 2: a plan when no guideline covers the diagnosis ----------------------------------------------

const SUGGEST_SYSTEM = `You suggest an initial treatment plan for one adult patient in Pakistan, inside the MedPilot AI clinical decision support system, for a diagnosis that MedPilot's approved guidelines do not cover. A doctor reviews your suggestion; every regimen is then checked by MedPilot's safety rules before anything is prescribed.

Rules:
- Follow current international and Pakistani practice (WHO, national programmes and major society guidelines) and local resistance patterns.
- Use only drugs from the allowed list for regimens. If the right treatment needs a drug that is not on the list, put it in notInFormulary with the reason, and do not substitute an inferior drug just to stay on the list.
- If the condition needs hospital admission, a specialist or a national programme (for example tuberculosis, HIV, hepatitis B or C, cancer, an emergency), set outpatientAppropriate to false, explain the referral, and give only the first steps that are safe before referral.
- Respect this patient's allergies, kidney function, current medicines, pregnancy status and conditions.
- ${DOSE_FORMAT_RULES}
- Cite only real guidelines a doctor can look up (name and year). Do not invent sources.
- Be concise: cautions and red flags under 300 characters each.`;

async function suggestPlan(doctorId, patientId, { diagnosis, isPregnant, hepaticStatus, client } = {}) {
  const condition = String(diagnosis ?? "").trim().slice(0, 200);
  if (condition.length < 2) throw new ValidationError("Give the diagnosis to suggest a plan for.");
  const { patient, renal, age, text: patientText } = await patientSummary(doctorId, patientId, { isPregnant, hepaticStatus });
  if (Number.isFinite(age) && age < 18) {
    throw new ValidationError("AI treatment suggestions are for adults only. Use a paediatric guideline and weight-based dosing.");
  }

  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["outpatientAppropriate", "referral", "name", "summary", "regimens", "notInFormulary", "nonDrug", "monitoring", "redFlags", "followUp", "sources"],
    properties: {
      outpatientAppropriate: { type: "boolean" },
      referral: str,
      name: str,
      summary: str,
      regimens: { type: "array", items: regimenSchema({ type: "string", enum: FORMULARY }) },
      notInFormulary: {
        type: "array",
        items: { type: "object", additionalProperties: false, required: ["drugName", "reason"], properties: { drugName: str, reason: str } },
      },
      nonDrug: strList,
      monitoring: strList,
      redFlags: strList,
      followUp: FOLLOW_UP,
      sources: SOURCES,
    },
  };

  const { parsed, model } = await requestStructured({
    system: SUGGEST_SYSTEM,
    user: `Diagnosis: ${condition}\n\n${patientText}\n\nAllowed drugs: ${FORMULARY.join(", ")}`,
    schema,
    label: "treatment suggestion",
    service: SERVICE,
    maxTokens: 10000,
    effort: "high",
    refusalMessage: "The AI declined to suggest a treatment for this diagnosis. Please use your clinical judgement and local protocols.",
    client,
  });

  const content = normaliseGuidelineContent({ ...parsed, aliases: [condition], category: "AI suggestion" }, { slug: "ai-suggestion" });
  // the schema already restricts drug names; this is a second line of defence
  const allowed = new Set(FORMULARY.map((d) => d.toLowerCase()));
  content.regimens = content.regimens
    .map((r) => ({ ...r, drugs: r.drugs.filter((d) => allowed.has(d.drugName.toLowerCase())) }))
    .filter((r) => r.drugs.length);

  const { results } = content.regimens.length
    ? await medicationSafetyService.checkPrescriptions(doctorId, patientId, content.regimens.map((r) => r.drugs), { isPregnant, hepaticStatus })
    : { results: [] };
  const regimens = content.regimens.map((regimen, i) => {
    const flags = results[i].flags.map(({ id, severity, message }) => ({ id, severity, message }));
    return { ...regimen, status: regimenStatus(flags, results[i].summary), safety: { summary: results[i].summary, flags } };
  });

  return {
    matched: true,
    aiGenerated: true,
    model,
    match: { by: "ai", matchedAlias: null },
    otherMatches: [],
    outpatientAppropriate: parsed.outpatientAppropriate !== false,
    referral: String(parsed.referral ?? "").trim().slice(0, 800) || null,
    notInFormulary: (Array.isArray(parsed.notInFormulary) ? parsed.notInFormulary : [])
      .slice(0, 8)
      .map((d) => ({ drugName: String(d.drugName ?? "").slice(0, 80), reason: String(d.reason ?? "").slice(0, 300) }))
      .filter((d) => d.drugName),
    guideline: {
      id: null,
      name: content.name || condition,
      category: "AI suggestion",
      summary: content.summary,
      nonDrug: content.nonDrug,
      monitoring: content.monitoring,
      redFlags: content.redFlags,
      followUp: content.followUp,
      relatedCalculators: [],
      sources: content.sources.filter((s) => s.name),
    },
    patientContext: {
      age,
      sex: patient.gender,
      allergies: patient.allergies || null,
      chronicDiseases: patient.chronicDiseases || null,
      currentMedications: medicationSafetyService.parseCurrentMedications(patient.currentMedications).map((m) => m.drugName),
      renal: { crcl: renal?.crcl ?? null, source: renal?.source ?? null },
    },
    pregnancy: { askable: mightBePregnant({ age, sex: patient.gender }), status: isPregnant === true ? "yes" : isPregnant === false ? "no" : "unknown" },
    assumptions: [hepaticStatus ? null : "Liver function was assumed normal."].filter(Boolean),
    regimens,
    reviewStatus: {
      reviewed: false,
      label: "AI suggestion: not from a reviewed guideline",
      message: "Generated by AI for a diagnosis MedPilot's guidelines do not cover. Each regimen was safety-checked for this patient, but the content has not been reviewed by a clinician. Check it against a current guideline before prescribing.",
    },
    disclaimer:
      "AI-generated suggestion for clinical decision support only. It is not a prescription. The doctor decides, and prescribes through the medication-safety workflow.",
  };
}

// ---- way 3: draft a guideline for review ------------------------------------------------------------

const DRAFT_SYSTEM = `You draft a treatment guideline for MedPilot AI, a clinical decision support system used by doctors in Pakistan. Your draft is NOT used for patients: a doctor reviews, corrects and approves it first, and MedPilot runs automatic checks on it.

Write for adults (18 and over) in outpatient or primary care in Pakistan:
- Base the content on current WHO, Pakistani national and major international society guidelines, and on any source notes the reviewer provides (prefer them when given). Reflect local resistance (for example XDR typhoid) and the drugs available in Pakistan.
- Cite only real guidelines a doctor can find (name and year). Never invent a source, a dose or a recommendation; leave a list short rather than guess.
- Prefer drugs from the list MedPilot can safety-check (given below). Another drug is allowed when it is the right treatment; the reviewer will be told it cannot be safety-checked.
- Each regimen: a clear label, its line (first, alternative or add-on), when to use it, the drugs, and cautions. Keep drugs that interact with each other in separate regimens and explain the combination in the cautions.
- ${DOSE_FORMAT_RULES}
- aliases: lowercase diagnosis wordings doctors use for this condition. excludes: lowercase words that mean a different or more severe condition this guideline must not be used for (for example "severe", "shock", "pregnancy").
- appliesTo.sex: "ANY" unless the condition only affects one sex. appliesTo.notPregnant: true when the regimens are not suitable in pregnancy.
- If the condition is managed by a specialist or a national programme (tuberculosis, HIV, hepatitis B or C, cancer), write a referral guideline: first steps, tests, red flags, and a regimen only for safe initial symptom relief, if any.`;

async function draftGuideline({ condition, sourceNotes, client } = {}) {
  const name = String(condition ?? "").trim().slice(0, 160);
  if (name.length < 3) throw new ValidationError("Name the condition to draft a guideline for.");
  const calculators = describeCalculators().map((c) => c.id);

  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["name", "category", "aliases", "excludes", "appliesTo", "summary", "nonDrug", "regimens", "monitoring", "redFlags", "followUp", "relatedCalculators", "sources"],
    properties: {
      name: str,
      category: str,
      aliases: strList,
      excludes: strList,
      appliesTo: {
        type: "object",
        additionalProperties: false,
        required: ["sex", "notPregnant"],
        properties: { sex: { type: "string", enum: ["ANY", "MALE", "FEMALE"] }, notPregnant: { type: "boolean" } },
      },
      summary: str,
      nonDrug: strList,
      regimens: { type: "array", items: regimenSchema(str) },
      monitoring: strList,
      redFlags: strList,
      followUp: FOLLOW_UP,
      relatedCalculators: { type: "array", items: { type: "string", enum: calculators } },
      sources: SOURCES,
    },
  };

  const notes = String(sourceNotes ?? "").trim().slice(0, 4000);
  const { parsed, model } = await requestStructured({
    system: DRAFT_SYSTEM,
    user: `Condition: ${name}\n\nSource notes from the reviewer: ${notes || "none given"}\n\nDrugs MedPilot can safety-check: ${FORMULARY.join(", ")}\n\nMedPilot calculators that can be linked: ${calculators.join(", ")}`,
    schema,
    label: "guideline draft",
    service: SERVICE,
    maxTokens: 16000,
    effort: "high",
    refusalMessage: "The AI declined to draft this guideline. Write it by hand or rephrase the condition.",
    client,
  });
  return { content: parsed, model };
}

module.exports = { adviseRegimen, suggestPlan, draftGuideline, patientSummary, FORMULARY };
