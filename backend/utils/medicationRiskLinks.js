// Medication-linked risk flags: structured prescriptions joined with structured clinical signals.
// Pure functions over already-loaded data and an injected clock.
//
// Only data the app already holds in structured form is used: saved prescriptions (drug names matched with the curated drug
// database the prescription safety check uses), lab results and vitals. Free-text medicines and diagnoses are never read.
// Nothing here says to stop or change a drug: every flag asks for a review and shows the evidence. A prescribed drug the
// database does not know is listed under `notChecked`, never left out. A drug with no flag is not "safe": it is only a drug
// none of the rules below found a signal for.

const { DRUG_CLASSES } = require("../data/drugDatabase");
const { RENAL_RULES } = require("../data/renalRules");
const { containsPhrase, drugLabel } = require("./drugMatching");
const { unrecognisedDrugs } = require("./medicationSafety");
const { evaluateDosing } = require("./dosing");
const { cockcroftGault } = require("./renalFunction");
const { classifyBloodPressure } = require("./guidelines");
const { ageInYears } = require("./labFlagging");
const { fitTrajectory, timeToThreshold } = require("./trajectory");

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_PRESCRIPTION_DAYS = 180;
const POTASSIUM_MAX_AGE_DAYS = 365;
const PROJECTION_LIMIT_MONTHS = 24;
const HBA1C_GOAL = 7;
// A result only counts as "on this treatment" once the drug has had time to act: HbA1c reflects about three months, blood pressure a few weeks.
const HBA1C_LAG_DAYS = 90;
const BP_LAG_DAYS = 28;
const RENAL_MAX_AGE_DAYS = 365;
// The reference range for potassium in the lab registry (data/referenceRanges.js), used only when a result carries no flag of its own.
const POTASSIUM_UPPER = 5.0;
const POTASSIUM_CRITICAL = 6.5;
const SEVERITY_ORDER = ["critical", "warning", "info"];
const HIGH_POTASSIUM_FLAGS = { HIGH: "warning", CRITICAL_HIGH: "critical" };

const RAS_CLASSES = ["ACE Inhibitor", "ARB"];
const BP_CLASSES = [...RAS_CLASSES, "Beta-blocker", "Calcium channel blocker"];
// The drug database records spironolactone's hyperkalaemia risk in its dose note and in the interaction rules, but has no class for it.
const HYPERKALAEMIA_DRUGS = ["spironolactone"];

const KNOWN_LIMITS = [
  "Only saved prescriptions are read, and only those from the last 180 days. The app does not record whether a patient takes a medicine or since when, so every flag says the drug was prescribed, not that it is being taken.",
  "Medicines written as free text in the patient record are not read, so a medicine that was never prescribed through MedPilot is not linked to any signal.",
  "Renal thresholds in the drug rules are creatinine clearance (Cockcroft-Gault). The trend below is built from the same formula using today's weight for every date, so it is an indication, not a measured clearance history.",
  "The drug database has no antidiabetic class beyond sulfonylureas, so the HbA1c signal covers sulfonylureas only; metformin and insulin are not linked to HbA1c here.",
  "NSAIDs with an eGFR under 60 are not flagged: the drug rules only restrict NSAIDs below a clearance of 30 mL/min, and no rule for 60 was added. The 30 mL/min limit is covered by the renal threshold signal.",
  "HbA1c and blood pressure signals only count results dated after the prescription, and use a 7% HbA1c goal and a 140/90 blood pressure line. Individual goals differ and are not recorded.",
  "Results only count once a medicine has had time to act (HbA1c 90 days, blood pressure 28 days after it was first prescribed in the window). A repeat prescription does not restart that clock, and the app cannot tell whether treatment was interrupted in between.",
  "Other medicines that raise potassium (eplerenone, amiloride, trimethoprim) are not linked to the potassium signal, and the metformin 45 mL/min dose cap is applied to the dose actually prescribed, not projected.",
  "Blood pressure medicines are also prescribed for other reasons (heart failure, angina, kidney protection); the blood pressure signal does not know why a drug was prescribed.",
];

const dayOf = (date) => new Date(date).toISOString().slice(0, 10);
const newest = (list) => list.reduce((best, item) => (!best || new Date(item.date) > new Date(best.date) ? item : best), null);
const classesOf = (drugName) => DRUG_CLASSES.filter((g) => !g.name.includes("RAS blockade") && g.drugs.some((d) => containsPhrase(drugName, d))).map((g) => g.name);
const renalKeyOf = (drugName) => Object.keys(RENAL_RULES).find((key) => containsPhrase(drugName, key)) ?? null;
const daysBetween = (laterDay, earlierDay) => Math.round((new Date(laterDay) - new Date(earlierDay)) / DAY_MS);
/** True when the result is dated at least `lag` days after the drug was first prescribed in the window. */
const longEnoughAfter = (date, entry, lag) => daysBetween(dayOf(date), entry.firstPrescribedOn) >= lag;

/** Creatinine clearance (Cockcroft-Gault) for each creatinine result, oldest first. Null when weight or sex is missing. */
function crclSeries({ creatinine, dateOfBirth, gender, weightKg }) {
  if (!weightKg || creatinine.length === 0) return [];
  return creatinine
    .map((r) => ({ date: r.date, value: cockcroftGault({ ageYears: ageInYears(dateOfBirth, new Date(r.date)), weightKg, creatinineMgDl: r.value, gender }) }))
    .filter((p) => p.value != null);
}

/** One entry per distinct recent drug: the newest prescription gives the dose, the oldest in the window gives when treatment began. Prescriptions newest first. */
function recentDrugs(prescriptions, now) {
  const since = now.getTime() - RECENT_PRESCRIPTION_DAYS * DAY_MS;
  const seen = new Map();
  for (const record of prescriptions) {
    if (new Date(record.createdAt).getTime() < since) continue;
    for (const drug of record.drugs) {
      // a name with no Latin letters has no normalised label: it is kept under its written name so it still reaches the not-checked list
      const label = drugLabel(drug) || String(drug.drugName).trim().toLowerCase();
      if (!label) continue;
      const earlier = seen.get(label);
      if (earlier) {
        seen.set(label, { ...earlier, firstPrescribedOn: dayOf(record.createdAt) });
        continue;
      }
      seen.set(label, { prescriptionId: record.id, prescribedOn: dayOf(record.createdAt), firstPrescribedOn: dayOf(record.createdAt), label, drug });
    }
  }
  return [...seen.values()];
}

const flagBase = (entry, signal, suffix = "") => ({
  id: `${signal}:${entry.label.replace(/\s+/g, "-")}:${entry.prescriptionId}${suffix}`,
  drug: entry.drug.drugName,
  prescribedOn: entry.prescribedOn,
  signal,
});

const crclEvidence = (series) => {
  const last = series[series.length - 1];
  return { measure: "Creatinine clearance (Cockcroft-Gault)", value: last.value, unit: "mL/min", date: dayOf(last.date) };
};

// Says what the drug rules list at this clearance, as attribution to the rules, so it reads as a reason to review and not as an instruction.
function crossedMessage(entry, key, latest, crossed) {
  const rule = RENAL_RULES[key];
  const has = (kind) => crossed.some((f) => f.id.startsWith(`renal:${key}:${kind}`));
  const limits = [
    has("avoid") && `the drug rules list ${rule.avoidBelow} mL/min as the level below which this medicine is to be avoided`,
    has("reduce") && `the drug rules advise a reduced dose below ${rule.reduceBelow} mL/min`,
    ...crossed.filter((f) => f.id.startsWith(`renal:${key}:daily`)).map((f) => f.message.replace(/\.$/, "")),
  ].filter(Boolean);
  return `Review ${entry.drug.drugName}: the latest creatinine clearance, ${latest} mL/min, is under a limit in the drug rules (${limits.join("; ")}). Note in the rules: ${rule.note}`;
}

function renalFlags(entry, key, context) {
  const { crcl, egfr } = context;
  const rule = RENAL_RULES[key];
  const latest = crcl[crcl.length - 1].value;
  const evidence = [crclEvidence(crcl), ...(egfr ? [{ measure: "eGFR (CKD-EPI 2021)", value: egfr.value, unit: "mL/min/1.73 m2", date: dayOf(egfr.date) }] : [])];
  const flags = [];

  // Already past a limit: the existing dosing rules decide whether that is so and how serious it is; the message attributes it to them.
  const crossed = evaluateDosing([entry.drug], { crcl: latest }).flags.filter((f) => f.id.startsWith("renal:"));
  if (crossed.length > 0) {
    const severity = SEVERITY_ORDER.find((s) => crossed.some((f) => f.severity === s));
    flags.push({
      ...flagBase(entry, "renal_threshold_crossed"),
      severity,
      message: crossedMessage(entry, key, latest, crossed),
      evidence,
      source: `Renal dosing rules for ${key} (data/renalRules.js), applied to the latest creatinine clearance`,
    });
  }

  // Heading towards the next limit that has not been reached.
  const limits = [{ value: rule.avoidBelow, action: "advise avoiding it" }, { value: rule.reduceBelow, action: "advise a reduced dose" }]
    .filter((l) => l.value != null && latest >= l.value)
    .sort((a, b) => b.value - a.value);
  const next = limits[0];
  const fit = fitTrajectory(crcl);
  if (next && fit.status === "ok") {
    const reach = timeToThreshold(crcl, next.value, "below");
    if (reach.status === "reaches" && reach.months <= PROJECTION_LIMIT_MONTHS) {
      const [early, late] = reach.monthsRange;
      flags.push({
        ...flagBase(entry, "renal_threshold_approaching", `:${next.value}`),
        severity: "info",
        message:
          `Review ${entry.drug.drugName}: at the current pace the creatinine clearance may fall below ${next.value} mL/min in roughly ${reach.months} month${reach.months === 1 ? "" : "s"} ` +
          `(range ${early}-${late}), where the drug rules ${next.action}. ${rule.note} This is a straight-line extrapolation of past results, not a forecast.`,
        evidence: [...evidence, { measure: "Trend in creatinine clearance", value: Math.round(fit.slopePerYear * 10) / 10, unit: "mL/min per year", date: dayOf(fit.lastDate) }],
        source: `Renal dosing rules for ${key} (data/renalRules.js) and the creatinine clearance trend (${fit.nPoints} results, Theil-Sen)`,
      });
    }
  }
  return flags;
}

// The laboratory's own flag decides; a result with no reference range is compared with the registry's potassium range instead.
function potassiumSeverity(k) {
  if (HIGH_POTASSIUM_FLAGS[k.flag]) return HIGH_POTASSIUM_FLAGS[k.flag];
  if (k.flag !== "NO_REFERENCE") return null;
  return k.value >= POTASSIUM_CRITICAL ? "critical" : k.value > POTASSIUM_UPPER ? "warning" : null;
}

function potassiumFlag(entry, context, now) {
  const k = context.potassium;
  const severity = k && potassiumSeverity(k);
  if (!severity || (now - new Date(k.date)) / DAY_MS > POTASSIUM_MAX_AGE_DAYS) return null;
  return {
    ...flagBase(entry, "potassium_high"),
    severity,
    message: `Review ${entry.drug.drugName}: the latest potassium, ${k.value} mmol/L on ${dayOf(k.date)}, is above the reference range, and this medicine can raise potassium.`,
    evidence: [{ measure: "Potassium", value: k.value, unit: "mmol/L", date: dayOf(k.date) }],
    source: "Drug class or hyperkalaemia note in the drug database (ACE inhibitor, ARB, spironolactone) and the lab's own reference range flag",
  };
}

const hasBothNumbers = (r) => Number.isFinite(r.systolic) && Number.isFinite(r.diastolic);

/** `{ flag }` when raised, `{ skipped }` with the reason when the signal could not be judged, `{}` when it was judged and is fine. */
function bloodPressureFlag(entry, context) {
  const readings = context.bp.filter(hasBothNumbers).slice(-2);
  if (readings.length < 2) return { skipped: "Fewer than two blood pressure readings with both numbers are recorded, so control on treatment could not be judged." };
  if (!readings.every((r) => longEnoughAfter(r.date, entry, BP_LAG_DAYS))) {
    return { skipped: `The last two blood pressure readings are not both at least ${BP_LAG_DAYS} days after the medicine was prescribed, so they were not used.` };
  }
  const uncontrolled = readings.every((r) => classifyBloodPressure({ systolic: r.systolic, diastolic: r.diastolic })?.category === "high");
  if (!uncontrolled) return {};
  return {
    flag: {
      ...flagBase(entry, "bp_uncontrolled_on_treatment"),
      severity: "info",
      message: `Review ${entry.drug.drugName} if it is prescribed for blood pressure: the last two readings, taken at least ${BP_LAG_DAYS} days after it was prescribed, are both at or above 140/90.`,
      evidence: readings.map((r) => ({ measure: "Blood pressure", value: `${r.systolic}/${r.diastolic}`, unit: "mmHg", date: dayOf(r.date) })),
      source: "Antihypertensive class in the drug database and two consecutive readings at or above 140/90 (ACC/AHA 2017 stage 2 line, as in the care-gap rule)",
    },
  };
}

function hba1cFlag(entry, context) {
  const h = context.hba1c;
  if (!h) return { skipped: "No HbA1c result in the record, so it was not compared with the sulfonylurea." };
  if (!longEnoughAfter(h.date, entry, HBA1C_LAG_DAYS)) {
    return { skipped: `The latest HbA1c is less than ${HBA1C_LAG_DAYS} days after the sulfonylurea was prescribed, so it was not used.` };
  }
  if (!Number.isFinite(h.value) || h.value < HBA1C_GOAL) return {};
  return {
    flag: {
      ...flagBase(entry, "hba1c_above_goal"),
      severity: "info",
      message: `Review ${entry.drug.drugName}: the latest HbA1c, ${h.value}% on ${dayOf(h.date)}, is at or above the common ${HBA1C_GOAL}% goal, ${HBA1C_LAG_DAYS} or more days after this sulfonylurea was prescribed. The goal is individual.`,
      evidence: [{ measure: "HbA1c", value: h.value, unit: "%", date: dayOf(h.date) }],
      source: "Sulfonylurea class in the drug database and the ADA 7% goal also used in the HbA1c care-gap rule",
    },
  };
}

/** Which signals could apply to this drug, from the database only. */
function applicableSignals(entry) {
  const classes = classesOf(entry.drug.drugName);
  const renalKey = renalKeyOf(entry.drug.drugName);
  return {
    classes,
    renalKey,
    renal: renalKey != null,
    potassium: classes.some((c) => RAS_CLASSES.includes(c)) || HYPERKALAEMIA_DRUGS.some((d) => containsPhrase(entry.drug.drugName, d)),
    bp: classes.some((c) => BP_CLASSES.includes(c)),
    hba1c: classes.includes("Sulfonylurea"),
  };
}

const bySeverity = (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || a.drug.localeCompare(b.drug) || a.id.localeCompare(b.id);

/**
 * @param {{prescriptions: Array<{id:number, createdAt: Date, drugs: Array}>, crcl: Array, egfr: object|null, potassium: object|null,
 *          bp: Array, hba1c: object|null}} data prescriptions newest first; series oldest first
 * @param {Date} now injected clock
 */
function buildMedicationRisks(data, now) {
  const entries = recentDrugs(data.prescriptions, now);
  const flags = [];
  const notChecked = [];
  const reviewed = [];
  const notEvaluated = new Map();
  const skip = (signal, reason) => notEvaluated.set(signal, { signal, reason });

  for (const entry of entries) {
    const unknown = unrecognisedDrugs([entry.drug]);
    if (unknown.length > 0) {
      notChecked.push({
        drug: entry.drug.drugName,
        prescribedOn: entry.prescribedOn,
        unrecognised: unknown,
        reason: "Not in the drug database, so no medication-linked review could be made. This is not a finding that it is safe.",
      });
    }
    const applies = applicableSignals(entry);
    const before = flags.length;

    if (applies.renal) {
      const latestCrcl = data.crcl[data.crcl.length - 1];
      if (!latestCrcl) skip("renal_threshold", "No kidney function could be calculated (a creatinine result and a recorded weight are needed), so renal limits were not compared.");
      else if ((now - new Date(latestCrcl.date)) / DAY_MS > RENAL_MAX_AGE_DAYS) skip("renal_threshold", "The newest creatinine result is more than a year old, so renal limits were not compared with it.");
      else flags.push(...renalFlags(entry, applies.renalKey, { crcl: data.crcl, egfr: data.egfr }));
    }
    if (applies.potassium) {
      const flag = potassiumFlag(entry, data, now);
      const k = data.potassium;
      if (flag) flags.push(flag);
      else if (!k || (now - new Date(k.date)) / DAY_MS > POTASSIUM_MAX_AGE_DAYS) skip("potassium_high", "No potassium result in the last year, so it was not compared with these medicines.");
    }
    if (applies.bp) {
      const { flag, skipped } = bloodPressureFlag(entry, data);
      if (flag) flags.push(flag);
      if (skipped) skip("bp_uncontrolled_on_treatment", skipped);
    }
    if (applies.hba1c) {
      const { flag, skipped } = hba1cFlag(entry, data);
      if (flag) flags.push(flag);
      if (skipped) skip("hba1c_above_goal", skipped);
    }

    reviewed.push({
      drug: entry.drug.drugName,
      prescribedOn: entry.prescribedOn,
      recognised: unknown.length === 0,
      matchedClasses: applies.classes,
      signalsConsidered: [applies.renal && "renal_threshold", applies.potassium && "potassium_high", applies.bp && "bp_uncontrolled_on_treatment", applies.hba1c && "hba1c_above_goal"].filter(Boolean),
      flagged: flags.length > before,
    });
  }

  return {
    windowDays: RECENT_PRESCRIPTION_DAYS,
    flags: flags.sort(bySeverity),
    notChecked,
    reviewed,
    signalsNotEvaluated: [...notEvaluated.values()],
    knownLimits: KNOWN_LIMITS,
  };
}

module.exports = { buildMedicationRisks, crclSeries, recentDrugs, KNOWN_LIMITS, RECENT_PRESCRIPTION_DAYS, HBA1C_GOAL };
