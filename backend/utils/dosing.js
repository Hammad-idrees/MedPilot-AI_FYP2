const { DOSE_GUIDE } = require("../data/drugDatabase");
const { RENAL_RULES, HEPATIC_CAUTION, DAILY_MAX_MG } = require("../data/renalRules");
const { containsPhrase } = require("./drugMatching");

const MG_PER_UNIT = { g: 1000, mg: 1, mcg: 0.001, ug: 0.001, "µg": 0.001 };
const DAILY_CRITICAL_FACTOR = 1.5;
// word-start anchored, so "clear" or "linear" never count as an ear route
const LOCAL_ROUTE = /(^|[^a-z])(inhal|nebul|topical|ophthalm|nasal|otic|ear|eye|cream|ointment|gel)/i;

// Order matters: weekly patterns before daily ones, "twice weekly" before "twice", and every daily word before the bare "daily".
// Each entry maps the match to doses per day.
const FREQUENCY_PATTERNS = [
  [/(\d+)\s*(?:x|times)\s*(?:a\s+|per\s+)?week/i, (m) => Number(m[1]) / 7],
  [/twice\s+(a\s+)?week|2\s*x\s*week/i, () => 2 / 7],
  [/(three|thrice)\s+(times\s+)?(a\s+)?week/i, () => 3 / 7],
  [/week/i, () => 1 / 7],
  [/every\s*(\d+)\s*(?:h|hr|hrs|hours?)\b/i, (m) => (Number(m[1]) > 0 ? 24 / Number(m[1]) : null)],
  [/(\d+)\s*(?:x|times)\b/i, (m) => Number(m[1])],
  [/twice|\bbd\b|\bbid\b|every\s*12/i, () => 2],
  [/three|thrice|\btds\b|\btid\b|every\s*8/i, () => 3],
  [/four|\bqid\b|\bqds\b|every\s*6/i, () => 4],
  [/once|daily|\bod\b|\bqd\b|every\s*24/i, () => 1],
];

const roundDose = (n) => Math.round(n * 100) / 100;
const titleCase = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function resolveKey(drugName, keys) {
  return keys.find((key) => containsPhrase(drugName, key)) || null;
}

// Short stable hash of what was prescribed, so flag ids change when the dose or frequency does.
function fingerprint(drug) {
  const text = `${String(drug.dose || "").trim().toLowerCase()}|${String(drug.frequency || "").trim().toLowerCase()}`;
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash.toString(36);
}

// "500 mg" -> 500 mg; "1,000 mg" -> 1000 mg; "500-1000 mg" -> 1000 mg (the higher end, to stay cautious).
function parseDose(text) {
  const match = String(text || "").match(/^\s*(\d[\d,]*\.?\d*|\.\d+)(?:\s*-\s*(\d[\d,]*\.?\d*|\.\d+))?\s*([a-zµ]+)?/i);
  if (!match) return { value: null, unit: null };
  const toNumber = (s) => Number(s.replace(/,/g, ""));
  const value = Math.max(toNumber(match[1]), match[2] ? toNumber(match[2]) : 0);
  return { value: Number.isFinite(value) ? value : null, unit: match[3] ? match[3].toLowerCase() : null };
}

// Converts to `targetUnit`, or null when the dose is not a mass (tablets, ml, puffs).
function convertDose({ value, unit }, targetUnit) {
  if (value == null) return null;
  if (!unit) return value;
  const known = Object.hasOwn(MG_PER_UNIT, unit) && Object.hasOwn(MG_PER_UNIT, targetUnit);
  if (!known) return unit === targetUnit ? value : null;
  return (value * MG_PER_UNIT[unit]) / MG_PER_UNIT[targetUnit];
}

function dosesPerDay(frequency) {
  const text = frequency || "";
  if (/prn|as needed/i.test(text)) return null;
  for (const [pattern, perDay] of FREQUENCY_PATTERNS) {
    const match = pattern.exec(text);
    if (match) return perDay(match);
  }
  return null;
}

// Heuristic scaling of the usual adult range for drugs flagged as renally cleared.
function renalScale(crcl) {
  if (crcl == null) return 1;
  if (crcl < 30) return 0.5;
  if (crcl < 60) return 0.75;
  return 1;
}

function evaluateRange(drug, index, guideKey, crcl, tag) {
  const guide = DOSE_GUIDE[guideKey];
  const proposed = convertDose(parseDose(drug.dose), guide.unit);
  const scale = guide.renalAdjust ? renalScale(crcl) : 1;
  const recommended = { min: roundDose(guide.adultMin * scale), max: roundDose(guide.adultMax * scale) };

  let status = "unknown";
  if (proposed != null) {
    status = proposed > recommended.max ? "high" : proposed < recommended.min ? "low" : "ok";
  }

  const row = {
    id: `dose:${guideKey}`,
    index,
    drugName: drug.drugName,
    guideKey,
    unit: guide.unit,
    proposed: proposed == null ? null : roundDose(proposed),
    recommended,
    status,
    note: guide.note,
    renalAdjusted: scale < 1,
  };

  const flags = [];
  if (status === "high") {
    flags.push({
      id: `dose:${guideKey}:high${tag}`,
      drug: drug.drugName,
      severity: proposed > recommended.max * 2 ? "critical" : "warning",
      message:
        `${drug.drugName} ${drug.dose} exceeds the recommended maximum of ${recommended.max} ${guide.unit}` +
        `${row.renalAdjusted ? " for this patient's renal function" : ""}.`,
    });
  } else if (status === "low") {
    flags.push({
      id: `dose:${guideKey}:low${tag}`,
      drug: drug.drugName,
      severity: "info",
      message: `${drug.drugName} ${drug.dose} is below the usual minimum of ${recommended.min} ${guide.unit}.`,
    });
  }
  return { row, flags };
}

// Total daily dose (dose x doses per day) against the adult daily maximum.
function dailyDoseFlags(drug, key, tag) {
  const perDay = dosesPerDay(drug.frequency);
  const singleMg = convertDose(parseDose(drug.dose), "mg");
  if (perDay == null || singleMg == null) return [];

  const daily = singleMg * perDay;
  const cap = DAILY_MAX_MG[key];
  if (daily <= cap) return [];

  return [
    {
      id: `dailydose:${key}${tag}`,
      drug: drug.drugName,
      severity: daily > cap * DAILY_CRITICAL_FACTOR ? "critical" : "warning",
      message: `${titleCase(key)} ${roundDose(daily)} mg/day exceeds the usual adult maximum of ${cap} mg/day.`,
    },
  ];
}

function renalFlags(drug, ruleKey, crcl, tag) {
  const rule = RENAL_RULES[ruleKey];
  const name = titleCase(ruleKey);

  if (crcl == null) {
    // Without a clearance the limits cannot be applied; say so for drugs that are off-limits when renal function is poor.
    return rule.avoidBelow == null
      ? []
      : [{ id: `renal:${ruleKey}:unknown${tag}`, drug: drug.drugName, severity: "warning", message: `${name} is restricted in kidney disease, but no creatinine clearance is available. Check renal function before prescribing. ${rule.note}` }];
  }

  const at = `a creatinine clearance of ${crcl} mL/min`;
  if (rule.avoidBelow != null && crcl < rule.avoidBelow) {
    return [{ id: `renal:${ruleKey}:avoid${tag}`, drug: drug.drugName, severity: "critical", message: `${name} should be avoided at ${at}. ${rule.note}` }];
  }

  const flags = [];
  if (rule.reduceBelow != null && crcl < rule.reduceBelow) {
    flags.push({ id: `renal:${ruleKey}:reduce${tag}`, drug: drug.drugName, severity: "warning", message: `${name} needs a reduced dose at ${at}. ${rule.note}` });
  }

  const perDay = dosesPerDay(drug.frequency);
  const singleMg = convertDose(parseDose(drug.dose), "mg");
  const caps = (rule.dailyMaxMg || []).filter((c) => crcl < c.below).map((c) => c.max);
  if (caps.length && perDay != null && singleMg != null) {
    const cap = Math.min(...caps);
    const daily = singleMg * perDay;
    if (daily > cap) {
      flags.push({
        id: `renal:${ruleKey}:daily${tag}`,
        drug: drug.drugName,
        severity: "critical",
        message: `${name} ${roundDose(daily)} mg/day exceeds the ${cap} mg/day limit at ${at}.`,
      });
    }
  }
  return flags;
}

function hepaticFlags(drug, key, hepaticStatus, tag) {
  const impaired = /mild|moderate|severe/i.exec(hepaticStatus || "");
  if (!impaired) return [];
  const severe = !/mild/i.test(impaired[0]);
  return [
    {
      id: `hepatic:${key}${tag}`,
      drug: drug.drugName,
      severity: severe ? "warning" : "info",
      message: `${titleCase(key)} with ${impaired[0].toLowerCase()} hepatic impairment: ${HEPATIC_CAUTION[key]}`,
    },
  ];
}

// Dose-range rows (one per drug with reference data) plus flags for out-of-range doses,
// daily totals, renal limits and hepatic cautions. Flag ids carry the position and a hash of
// dose and frequency, so an acknowledgement cannot be reused after the prescription changes.
function evaluateDosing(prescription, { crcl = null, hepaticStatus = null } = {}) {
  const rows = [];
  const flags = [];
  // Drugs whose dose could not be compared with anything: no reference range, an unreadable dose, or a frequency that
  // cannot be turned into a daily total for a drug that has a daily limit.
  const unchecked = [];

  prescription.forEach((drug, index) => {
    const tag = `@${index}:${fingerprint(drug)}`;

    // The reference ranges, daily maxima and renal limits are for systemic (oral or injected) doses. An
    // inhaled or topical dose (mcg, puffs, grams of gel) cannot be compared with them: it would only raise false alarms.
    if (LOCAL_ROUTE.test(drug.route || "")) return;

    const guideKey = resolveKey(drug.drugName, Object.keys(DOSE_GUIDE));
    if (guideKey) {
      const { row, flags: rangeFlags } = evaluateRange(drug, index, guideKey, crcl, tag);
      rows.push(row);
      flags.push(...rangeFlags);
      if (row.status === "unknown") unchecked.push({ drug: drug.drugName, reason: "the dose could not be read" });
    } else {
      unchecked.push({ drug: drug.drugName, reason: "no reference dose range for this drug" });
    }

    const dailyKey = resolveKey(drug.drugName, Object.keys(DAILY_MAX_MG));
    if (dailyKey) flags.push(...dailyDoseFlags(drug, dailyKey, tag));
    const readableFrequency = dosesPerDay(drug.frequency) != null || /prn|as needed/i.test(drug.frequency || "");
    if (dailyKey && !readableFrequency && !unchecked.some((entry) => entry.drug === drug.drugName)) {
      unchecked.push({ drug: drug.drugName, reason: "how often it is taken could not be read, so the daily total was not checked" });
    }

    const renalKey = resolveKey(drug.drugName, Object.keys(RENAL_RULES));
    if (renalKey) flags.push(...renalFlags(drug, renalKey, crcl, tag));

    const hepaticKey = resolveKey(drug.drugName, Object.keys(HEPATIC_CAUTION));
    if (hepaticKey) flags.push(...hepaticFlags(drug, hepaticKey, hepaticStatus, tag));
  });

  return { rows, flags, unchecked };
}

module.exports = { parseDose, convertDose, dosesPerDay, renalScale, evaluateDosing };
