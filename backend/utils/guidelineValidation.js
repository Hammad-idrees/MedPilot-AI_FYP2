// The automatic checks a guideline must pass before a doctor may publish it (the same rules the curated
// data set is tested against), and the clean-up applied to any content that comes from the AI or the editor.
//
//   errors    block publishing: missing parts, an unreadable dose, a regimen the safety check blocks for a
//             healthy adult
//   warnings  the reviewer must acknowledge them: drugs the safety check cannot check, a regimen that raises
//             a warning for a healthy adult, an alias another guideline already uses
const { runSafetyCheck } = require("./medicationSafety");
const { dosesPerDay } = require("./dosing");

const LINES = ["first", "alternative", "add-on"];
const SEXES = ["MALE", "FEMALE"];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const LIMITS = { name: 160, text: 1500, short: 300, item: 400, list: 25, aliases: 30, regimens: 8, drugs: 6 };

const text = (v, max = LIMITS.text) => String(v ?? "").trim().slice(0, max);
const list = (v, max = LIMITS.list, itemMax = LIMITS.item) =>
  (Array.isArray(v) ? v : [])
    .map((s) => text(s, itemMax))
    .filter(Boolean)
    .slice(0, max);

const slugify = (value) =>
  String(value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

/** Content in the canonical shape, every field bounded. Anything unknown is dropped. */
function normaliseGuidelineContent(raw, { slug } = {}) {
  const c = raw && typeof raw === "object" ? raw : {};
  const appliesTo = c.appliesTo && typeof c.appliesTo === "object" ? c.appliesTo : {};
  const usedIds = new Set();
  const regimens = (Array.isArray(c.regimens) ? c.regimens : []).slice(0, LIMITS.regimens).map((r, i) => {
    let id = slugify(r?.id || r?.label || `regimen-${i + 1}`) || `regimen-${i + 1}`;
    while (usedIds.has(id)) id = `${id}-${i + 1}`;
    usedIds.add(id);
    return {
      id,
      label: text(r?.label, LIMITS.short),
      line: LINES.includes(r?.line) ? r.line : "first",
      when: text(r?.when, LIMITS.short * 2),
      drugs: (Array.isArray(r?.drugs) ? r.drugs : []).slice(0, LIMITS.drugs).map((d) => ({
        drugName: text(d?.drugName, 80),
        dose: text(d?.dose, 60),
        route: text(d?.route, 40),
        frequency: text(d?.frequency, 60),
        duration: text(d?.duration, 60),
        note: text(d?.note, LIMITS.short),
      })),
      cautions: list(r?.cautions, 10),
    };
  });
  return {
    id: slug || slugify(c.id || c.name),
    name: text(c.name, LIMITS.name),
    category: text(c.category, 60),
    aliases: list(c.aliases, LIMITS.aliases, 80).map((a) => a.toLowerCase()),
    excludes: list(c.excludes, LIMITS.aliases, 80).map((a) => a.toLowerCase()),
    // every guideline is written for adults; a child needs a paediatric guideline and weight-based doses
    appliesTo: {
      minAge: 18,
      ...(SEXES.includes(appliesTo.sex) ? { sex: appliesTo.sex } : {}),
      ...(appliesTo.notPregnant === true ? { notPregnant: true } : {}),
    },
    summary: text(c.summary, LIMITS.text),
    nonDrug: list(c.nonDrug),
    regimens,
    monitoring: list(c.monitoring),
    redFlags: list(c.redFlags),
    followUp: { interval: text(c.followUp?.interval, 60), note: text(c.followUp?.note, LIMITS.short) },
    relatedCalculators: list(c.relatedCalculators, 6, 40),
    sources: (Array.isArray(c.sources) ? c.sources : []).slice(0, 8).map((s) => ({
      name: text(s?.name, LIMITS.short),
      year: Number.isInteger(Number(s?.year)) ? Number(s.year) : null,
      ...(s?.url ? { url: text(s.url, 300) } : {}),
    })),
  };
}

// A healthy adult with normal kidneys and no other drugs: a regimen written for the general case must not
// trip the safety check for this patient, or the guideline (or the drug data) is wrong.
const CLEAN_ADULT = { existingMeds: [], patient: { allergies: "", chronicDiseases: "" }, renal: { crcl: 100 } };

/**
 * @param {object} content normalised content
 * @param {{ otherGuidelines?: object[], knownCalculators?: string[] }} context
 * @returns {{ ok: boolean, errors: string[], warnings: string[], regimens: object[] }}
 */
function validateGuidelineContent(content, { otherGuidelines = [], knownCalculators = [] } = {}) {
  const errors = [];
  const warnings = [];
  const need = (value, message) => {
    if (!value || (Array.isArray(value) && value.length === 0)) errors.push(message);
  };

  if (!SLUG.test(content.id || "")) errors.push("The guideline needs a short id of lowercase letters, digits and hyphens.");
  need(content.name, "Give the guideline a name.");
  need(content.category, "Give the guideline a category.");
  need(content.summary, "Write a one-paragraph summary.");
  need(content.aliases, "Add at least one diagnosis wording (alias) it should match.");
  need(content.regimens, "Add at least one regimen.");
  need(content.nonDrug, "Add the non-drug advice.");
  need(content.monitoring, "Add what to monitor.");
  need(content.redFlags, "Add the red flags.");
  need(content.followUp?.interval, "Say when to follow up.");
  need(content.sources, "Cite at least one source.");
  content.sources?.forEach((s, i) => {
    if (!s.name) errors.push(`Source ${i + 1} has no name.`);
    if (!Number.isInteger(s.year) || s.year < 2000 || s.year > new Date().getFullYear() + 1) errors.push(`Source ${i + 1} needs a publication year from 2000 on.`);
  });
  content.relatedCalculators?.forEach((calc) => {
    if (knownCalculators.length && !knownCalculators.includes(calc)) warnings.push(`"${calc}" is not one of MedPilot's calculators and will not be linked.`);
  });

  // an alias another guideline already answers to would make matching ambiguous
  for (const other of otherGuidelines) {
    if (other.id === content.id) continue;
    const shared = content.aliases?.filter((a) => other.aliases?.includes(a)) ?? [];
    if (shared.length) warnings.push(`The wording "${shared.join('", "')}" also matches the guideline "${other.name}".`);
  }

  const regimens = (content.regimens || []).map((regimen, i) => {
    const where = `Regimen ${i + 1}${regimen.label ? ` (${regimen.label})` : ""}`;
    if (!regimen.label) errors.push(`${where} has no name.`);
    if (!regimen.when) errors.push(`${where} does not say when to use it.`);
    if (!regimen.drugs.length) errors.push(`${where} has no drugs.`);
    regimen.drugs.forEach((d, j) => {
      const drug = `${where}, drug ${j + 1}${d.drugName ? ` (${d.drugName})` : ""}`;
      if (!d.drugName) errors.push(`${drug} has no name.`);
      if (!/^\d/.test(d.dose)) errors.push(`${drug}: the dose must start with a number, e.g. "500 mg".`);
      if (!d.frequency) errors.push(`${drug} has no frequency.`);
      else if (dosesPerDay(d.frequency) === null && !/prn|as needed/i.test(d.frequency)) {
        errors.push(`${drug}: the frequency "${d.frequency}" cannot be read (use e.g. "Twice daily" or "As needed (PRN)").`);
      }
    });

    const check = regimen.drugs.length ? runSafetyCheck({ ...CLEAN_ADULT, prescription: regimen.drugs }) : null;
    const critical = check?.flags.filter((f) => f.severity === "critical") ?? [];
    const warning = check?.flags.filter((f) => f.severity === "warning") ?? [];
    critical.forEach((f) => errors.push(`${where} is blocked by the safety check even for a healthy adult: ${f.message}`));
    warning.forEach((f) => warnings.push(`${where} raises a warning for a healthy adult: ${f.message}`));
    if (check?.unrecognised.length) {
      warnings.push(`${where}: ${check.unrecognised.join(", ")} cannot be safety-checked (not in MedPilot's drug data). Check doses and interactions yourself.`);
    }
    return { id: regimen.id, flags: check?.flags.map(({ severity, message }) => ({ severity, message })) ?? [], unrecognised: check?.unrecognised ?? [] };
  });

  return { ok: errors.length === 0, errors, warnings, regimens };
}

module.exports = { normaliseGuidelineContent, validateGuidelineContent, slugify, LINES };
