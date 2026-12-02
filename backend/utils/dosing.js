const { DOSE_GUIDE } = require("../data/drugDatabase");
const { RENAL_RULES, HEPATIC_CAUTION, DAILY_MAX_MG } = require("../data/renalRules");
const { containsPhrase } = require("./drugMatching");
const { WEIGHT_DOSE, ADULT_FROM_YEARS } = require("../data/weightDosing");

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

const UNREADABLE_DOSE = { value: null, unit: null };
const NUMBER = String.raw`(\d[\d,]*\.?\d*|\.\d+)`;
// number, optional unit, then optionally "-", an en dash or "to" and a second number with its own optional unit
// ("to" must not be taken for a unit)
const DOSE_PATTERN = new RegExp(
  String.raw`^\s*${NUMBER}\s*((?!to\b)[a-zµ]+)?(?:\s*(?:-|–|to)\s*${NUMBER}\s*((?!to\b)[a-zµ]+)?)?`,
  "i",
);

// "500 mg" -> 500 mg; "1,000 mg" -> 1000 mg; "500-1000 mg", "450 mg - 900 mg" and "500 mg to 1 g" -> the higher end, to stay cautious.
// A dose that is not an absolute amount ("5 mg/kg", "250mg/5ml", "10 mg/m2", "5 mg per kg"), a range in units that cannot be
// compared, and a number such as "1.000" that could be a thousand or one are unreadable (value null): a wrong number that
// looks low or normal is worse than "could not be read".
function parseDose(text) {
  const source = String(text || "");
  const match = DOSE_PATTERN.exec(source);
  if (!match) return UNREADABLE_DOSE;
  if (/^\s*(\/|per\b)/i.test(source.slice(match[0].length))) return UNREADABLE_DOSE;

  const [, first, firstUnit, second, secondUnit] = match;
  if ([first, second].some((s) => s && /^[1-9]\d{0,2}\.\d{3}$/.test(s))) return UNREADABLE_DOSE;
  const toNumber = (s) => Number(s.replace(/,/g, ""));
  const unit1 = firstUnit ? firstUnit.toLowerCase() : null;
  const unit2 = secondUnit ? secondUnit.toLowerCase() : null;

  if (second == null) {
    const value = toNumber(first);
    return Number.isFinite(value) ? { value, unit: unit1 } : UNREADABLE_DOSE;
  }

  // a range: bring the second end into the unit of the first, or refuse when the units cannot be compared
  let end = toNumber(second);
  if (unit1 && unit2 && unit1 !== unit2) {
    if (!Object.hasOwn(MG_PER_UNIT, unit1) || !Object.hasOwn(MG_PER_UNIT, unit2)) return UNREADABLE_DOSE;
    end = (end * MG_PER_UNIT[unit2]) / MG_PER_UNIT[unit1];
  }
  const value = Math.max(toNumber(first), end);
  return Number.isFinite(value) ? { value, unit: unit1 || unit2 } : UNREADABLE_DOSE;
}

// Converts to `targetUnit`, or null when the dose is not a mass (tablets, ml, puffs).
function convertDose({ value, unit }, targetUnit) {
  if (value == null) return null;
  if (!unit) return value;
  const known = Object.hasOwn(MG_PER_UNIT, unit) && Object.hasOwn(MG_PER_UNIT, targetUnit);
  if (!known) return unit === targetUnit ? value : null;
  return (value * MG_PER_UNIT[unit]) / MG_PER_UNIT[targetUnit];
}

// A daily rate written in words or as an interval; used to tell "Twice daily for 1 week" (a rate and a duration) from a weekly rate.
const DAILY_RATE_WORD = /daily|\ba day\b|\bper day\b|\/day\b|\bod\b|\bbd\b|\bbid\b|\btds\b|\btid\b|\bqid\b|\bqds\b|\bqd\b|every\s*\d+\s*(?:h|hr|hrs|hours?)\b/i;

function dosesPerDay(frequency) {
  const text = frequency || "";
  if (/prn|as needed/i.test(text)) return null;
  // a daily rate together with "week" is a duration ("Once daily for 2 weeks"): not read, instead of being taken for a weekly rate
  if (/week/i.test(text) && DAILY_RATE_WORD.test(text)) return null;
  const daysAWeek = /(\d+)\s*days?\s*(?:a|per|each)\s*week/i.exec(text);
  if (daysAWeek) return Number(daysAWeek[1]) / 7;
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

// A usable age in years, or null when it is missing or not a number.
const toAge = (value) => (value != null && value !== "" && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null);
// A usable body weight in kg, or null when it is missing, zero, negative or not a number.
const toWeight = (value) => (value != null && value !== "" && Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null);

const CHILD_NOTE = "Adult range, shown for reference only: this patient is under 18, so it is not a check of a child's dose.";

// `child`: the patient is under 18. The adult range is then an upper bound only: a dose above the adult maximum is still wrong
// for a child, but a dose below the adult minimum is normal, and "within the adult range" is no statement about a child.
function evaluateRange(drug, index, guideKey, crcl, tag, child = false) {
  const guide = DOSE_GUIDE[guideKey];
  const proposed = convertDose(parseDose(drug.dose), guide.unit);
  const scale = guide.renalAdjust ? renalScale(crcl) : 1;
  const recommended = { min: roundDose(guide.adultMin * scale), max: roundDose(guide.adultMax * scale) };

  let status = "unknown";
  if (proposed != null) {
    status = proposed > recommended.max ? "high" : proposed < recommended.min ? "low" : "ok";
  }
  const adultOnly = child && (status === "ok" || status === "low");

  const row = {
    id: `dose:${guideKey}`,
    index,
    drugName: drug.drugName,
    guideKey,
    unit: guide.unit,
    proposed: proposed == null ? null : roundDose(proposed),
    recommended,
    status: adultOnly ? "adult-only" : status,
    ...(child ? { ageNote: CHILD_NOTE } : {}),
    note: guide.note,
    renalAdjusted: scale < 1,
  };

  const flags = [];
  if (status === "high") {
    flags.push({
      id: `dose:${guideKey}:high${tag}`,
      drug: drug.drugName,
      severity: proposed > recommended.max * 2 ? "critical" : "warning",
      message: child
        ? `${drug.drugName} ${drug.dose} exceeds the adult maximum of ${recommended.max} ${guide.unit}; a child's dose is normally lower. Check a paediatric dosing reference.`
        : `${drug.drugName} ${drug.dose} exceeds the recommended maximum of ${recommended.max} ${guide.unit}` +
          `${row.renalAdjusted ? " for this patient's renal function" : ""}.`,
    });
  } else if (status === "low" && !child) {
    flags.push({
      id: `dose:${guideKey}:low${tag}`,
      drug: drug.drugName,
      severity: "info",
      message: `${drug.drugName} ${drug.dose} is below the usual minimum of ${recommended.min} ${guide.unit}.`,
    });
  }
  return { row, flags };
}

// The daily dose per kg of body weight against the adult per-kg range (data/weightDosing.js). Returns the per-kg figures
// (null when they cannot be worked out), the flags, and the reason the dose could not be checked, if it could not.
function weightDoseCheck(drug, key, weightKg, weightAsOf, tag) {
  const rule = WEIGHT_DOSE[key];
  const weight = toWeight(weightKg);
  if (weight == null) return { perKg: null, flags: [], reason: "the patient's weight is not recorded, so the dose per kg was not checked" };

  const perDay = dosesPerDay(drug.frequency);
  const singleMg = convertDose(parseDose(drug.dose), "mg");
  if (perDay == null || singleMg == null) {
    return { perKg: null, flags: [], reason: "the dose or how often it is taken could not be read, so the dose per kg was not checked" };
  }

  const mgPerKgDaily = roundDose((singleMg * perDay) / weight);
  const status = mgPerKgDaily > rule.max ? "high" : mgPerKgDaily < rule.min ? "low" : "ok";
  const asOf = weightAsOf ? (weightAsOf instanceof Date ? weightAsOf.toISOString() : String(weightAsOf)).slice(0, 10) : null;
  const perKg = { mgPerKgDaily, min: rule.min, max: rule.max, status, weightKg: weight, weightAsOf: asOf, source: rule.source };

  const flags = [];
  const about =
    `${drug.drugName} ${drug.dose}${drug.frequency ? `, ${String(drug.frequency).toLowerCase()}` : ""} is about ${mgPerKgDaily} mg/kg a day ` +
    `for a ${weight} kg patient${asOf ? ` (weight recorded ${asOf})` : ""}`;
  if (status === "high") {
    flags.push({
      id: `weightdose:${key}:high${tag}`,
      drug: drug.drugName,
      severity: mgPerKgDaily > rule.max * DAILY_CRITICAL_FACTOR ? "critical" : "warning",
      message: `${about}, above the usual adult range of ${rule.min} to ${rule.max} mg/kg a day.`,
    });
  } else if (status === "low") {
    flags.push({
      id: `weightdose:${key}:low${tag}`,
      drug: drug.drugName,
      severity: "info",
      message: `${about}, below the usual adult range of ${rule.min} to ${rule.max} mg/kg a day.`,
    });
  }
  return { perKg, flags, reason: null };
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

// The worst of the range status and the per-kg status, so a screen never shows "within range" for a dose that is too high per kg.
function worstStatus(row) {
  const parts = [row.status, row.perKg?.status];
  if (parts.includes("high")) return "high";
  if (row.status === "unknown") return "unknown";
  if (parts.includes("low")) return "low";
  return row.status;
}

// Dose-range rows (one per drug with reference data) plus flags for out-of-range doses,
// daily totals, renal limits and hepatic cautions. Flag ids carry the position and a hash of
// dose and frequency, so an acknowledgement cannot be reused after the prescription changes.
function evaluateDosing(prescription, { crcl = null, hepaticStatus = null, ageYears = null, weightKg = null, weightAsOf = null } = {}) {
  const rows = [];
  const flags = [];
  // Drugs whose dose could not be compared with anything: no reference range, an unreadable dose, a frequency that
  // cannot be turned into a daily total for a drug that has a daily limit, a missing weight for a drug dosed by weight,
  // or a patient under 18 (only adult ranges are held).
  const unchecked = [];
  const addUnchecked = (drug, reason) => {
    if (!unchecked.some((entry) => entry.drug === drug)) unchecked.push({ drug, reason });
  };
  const age = toAge(ageYears);
  const child = age != null && age < ADULT_FROM_YEARS;

  prescription.forEach((drug, index) => {
    const tag = `@${index}:${fingerprint(drug)}`;

    // The reference ranges, daily maxima and renal limits are for systemic (oral or injected) doses. An
    // inhaled or topical dose (mcg, puffs, grams of gel) cannot be compared with them: it would only raise false alarms.
    if (LOCAL_ROUTE.test(drug.route || "")) return;

    const guideKey = resolveKey(drug.drugName, Object.keys(DOSE_GUIDE));
    if (guideKey) {
      const { row, flags: rangeFlags } = evaluateRange(drug, index, guideKey, crcl, tag, child);
      let finalRow = row;
      flags.push(...rangeFlags);
      if (row.status === "unknown") addUnchecked(drug.drugName, "the dose could not be read");

      if (child) {
        // No paediatric range is held: say so, instead of letting "within the adult range" read as a check of a child's dose.
        addUnchecked(drug.drugName, `this patient is under 18 and only an adult dose range is held for this drug`);
        flags.push({
          id: `dose:paediatric:${guideKey}${tag}`,
          drug: drug.drugName,
          severity: "warning",
          message: `${drug.drugName} ${drug.dose}: the patient is ${age} years old and only an adult dose range is held for this drug, so the dose could not be checked as a child's dose. Check a paediatric dosing reference.`,
        });
      } else if (Object.hasOwn(WEIGHT_DOSE, guideKey)) {
        const check = weightDoseCheck(drug, guideKey, weightKg, weightAsOf, tag);
        finalRow = { ...row, perKg: check.perKg };
        flags.push(...check.flags);
        if (check.reason) addUnchecked(drug.drugName, check.reason);
      }
      rows.push({ ...finalRow, worstStatus: worstStatus(finalRow) });
    } else {
      addUnchecked(drug.drugName, "no reference dose range for this drug");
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
