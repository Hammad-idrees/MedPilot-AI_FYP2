const { TREATMENT_EFFECTS, SOURCES, EVENT_EFFECTS, MG_DL_PER_MMOL_L_LDL } = require("../data/treatmentEffects");

// Side-by-side comparison of a guideline's regimens: what each lowers on average, where the patient's own latest value would end up if the
// average held, and whether that average reaches the goal. Pure functions, no I/O. Population averages only: see data/treatmentEffects.js.
//
// Wording rule: every statement is about the AVERAGE in the trials ("the average reaches the goal"), never a forecast for this patient.

const COMPARABLE_GUIDELINES = ["type2-diabetes", "hypertension", "dyslipidaemia"];
const MEASURE_OF = { "type2-diabetes": "hba1c", hypertension: "bp", dyslipidaemia: "ldl" };

const HBA1C_GOAL = 7;
const BP_GOAL = { systolic: 130, diastolic: 80 };
const SBP_FLOOR_FOR_EVENT_ESTIMATE = 110; // the trials say little below this
const HBA1C_PLAUSIBLE_FLOOR = 4.5;
const BP_PLAUSIBLE_FLOOR = { systolic: 90, diastolic: 50 };
const STALE_AFTER_DAYS = 365;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const DISCLAIMER =
  "These are average effects from published trials and reviews, not a prediction for this patient: an individual's response can be much larger or smaller. " +
  "The figures have not been reviewed by a clinician. A missing result means no projection is shown, never a good or bad one. " +
  "The choice of drug also depends on safety, other illnesses, cost and the patient's wishes.";

const ASSUMPTIONS = [
  "The starting value is taken as the patient's level without these drugs. If the patient already takes treatment, the average change may not apply.",
  "Each average describes trial populations and was not measured on this patient.",
];

const LDL_BAND_NOTE =
  "The fall shown is the guideline's definition of this statin intensity, not a result measured for this drug and dose; which doses belong to which band could not be re-checked.";

const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
const between = (v, min, max) => isNumber(v) && v >= min && v <= max;
const norm = (text) => String(text ?? "").toLowerCase().replace(/\s+/g, " ").trim();

// A baseline with no usable date, or a date in the future, is treated as missing: the age of the value could not be judged.
function withAge(baseline, label, now) {
  if (baseline.date == null) return null;
  const when = new Date(baseline.date).getTime();
  if (!Number.isFinite(when) || when > now.getTime()) return null;
  const ageDays = Math.floor((now.getTime() - when) / MS_PER_DAY);
  const stale = ageDays > STALE_AFTER_DAYS;
  return { ...baseline, label, ageDays, stale, staleNote: stale ? `The ${label} is ${ageDays} days old: the projection starts from an old result, so check it with a fresh one.` : null };
}

// ---- baselines -----------------------------------------------------------------------------------------------

const MISSING = {
  hba1c: { name: "hba1c", label: "HbA1c", where: "Add an HbA1c lab result" },
  bp: { name: "bloodPressure", label: "Blood pressure (systolic and diastolic)", where: "Record vitals" },
  ldl: { name: "ldl", label: "LDL cholesterol", where: "Add an LDL lab result" },
};

// A value outside its plausible range is treated as missing: projecting from a typing slip would be worse than saying nothing.
const READERS = {
  hba1c: (b, now) => (b && between(b.value, 3, 20) ? withAge({ value: b.value, unit: "%", date: b.date }, "HbA1c", now) : null),
  bp: (b, now) =>
    b && between(b.systolic, 60, 300) && between(b.diastolic, 30, 200)
      ? withAge({ systolic: b.systolic, diastolic: b.diastolic, unit: "mmHg", date: b.date }, "blood pressure", now)
      : null,
  ldl: (b, now) => (b && between(b.value, 20, 600) ? withAge({ value: b.value, unit: "mg/dL", date: b.date }, "LDL cholesterol", now) : null),
};

// ---- when the average does not apply -----------------------------------------------------------------------------

const alreadyAtGoal = {
  hba1c: (b) => (b.value < HBA1C_GOAL ? "HbA1c is already under 7%: the average fall is not applied, because the trials started from higher values." : null),
  bp: (b) =>
    b.systolic < BP_GOAL.systolic && b.diastolic < BP_GOAL.diastolic
      ? "Blood pressure is already under 130/80: the average fall is not applied, because the trials started from higher pressures."
      : null,
  ldl: () => null,
};

const firstWord = (name) => norm(name).split(" ")[0];

/** The name of a drug of this regimen that the patient already takes, matched by drug name only (not dose), or null. */
function takenDrug(regimen, currentMedications) {
  const taken = new Set((currentMedications ?? []).map(firstWord));
  return (regimen.drugs ?? []).map((d) => d.drugName).find((name) => taken.has(firstWord(name))) ?? null;
}

const noProjection = (expectedChange, reason) => ({
  expectedChange,
  projected: null,
  goal: { status: "unknown", text: reason },
  eventReduction: null,
  notes: [reason],
});

// ---- per measure -----------------------------------------------------------------------------------------------

function hba1cItem(estimate, baseline) {
  const change = estimate.hba1c;
  const expectedChange = { ...change, unit: "percentage points" };
  if (!baseline) return { expectedChange, projected: null, goal: { status: "unknown", text: "No HbA1c on record, so no projection." }, eventReduction: null, notes: [] };

  const at = (delta) => round(baseline.value + delta, 2);
  const projected = { mean: at(change.mean), ...(change.best != null ? { best: at(change.best), worst: at(change.worst) } : {}) };
  if ((projected.best ?? projected.mean) < HBA1C_PLAUSIBLE_FLOOR) {
    return noProjection(expectedChange, "The projected HbA1c would be below a plausible level, so no projection is shown.");
  }
  let status;
  if (projected.worst != null) status = projected.worst < HBA1C_GOAL ? "reaches" : projected.best < HBA1C_GOAL ? "straddles" : "misses";
  else status = projected.mean < HBA1C_GOAL ? "reaches" : "misses";
  const text = {
    reaches:
      projected.worst != null
        ? "The average is under 7% across the whole published interval for that average. The interval is about the average, not about this patient."
        : "The average is under 7%; no interval was published for this average.",
    straddles: "The published interval for the average straddles 7%.",
    misses: projected.worst != null ? "The average is not under 7%, even at the strong end of its published interval." : "The average is not under 7%.",
  };
  return { expectedChange, projected, goal: { status, text: text[status] }, eventReduction: null, notes: [] };
}

function eventFromSbp(fall) {
  const effect = EVENT_EFFECTS.sbpPer5mmHg;
  return {
    low: round(1 - effect.ratio ** (fall / 5), 3),
    high: null,
    what: `relative reduction in ${effect.what}`,
    outcome: effect.what,
    basis: `${effect.ratio} per ${effect.per}`,
    source: SOURCES[effect.source].name,
  };
}

function bpItem(estimate, baseline) {
  const change = estimate.bp;
  const expectedChange = { ...change, unit: "mmHg" };
  if (!baseline) return { expectedChange, projected: null, goal: { status: "unknown", text: "No blood pressure on record, so no projection." }, eventReduction: null, notes: [] };

  const projected = { systolic: round(baseline.systolic + change.systolic, 1), diastolic: round(baseline.diastolic + change.diastolic, 1) };
  if (projected.systolic < BP_PLAUSIBLE_FLOOR.systolic || projected.diastolic < BP_PLAUSIBLE_FLOOR.diastolic) {
    return noProjection(expectedChange, "The projected pressure would be below a plausible level for treatment, so no projection is shown.");
  }
  const reaches = projected.systolic < BP_GOAL.systolic && projected.diastolic < BP_GOAL.diastolic;
  const goal = reaches
    ? { status: "reaches", text: "The average is under 130/80; no interval was published for this average." }
    : { status: "misses", text: "The average is not under 130/80." };
  const belowFloor = projected.systolic < SBP_FLOOR_FOR_EVENT_ESTIMATE;
  const notes = belowFloor ? [`The projected systolic pressure is below ${SBP_FLOOR_FOR_EVENT_ESTIMATE} mmHg; the trials do not support an event estimate that low, so none is shown.`] : [];
  return { expectedChange, projected, goal, eventReduction: belowFloor ? null : eventFromSbp(-change.systolic), notes };
}

function eventFromLdl(baselineLdl, percent) {
  const effect = EVENT_EFFECTS.ldlPerMmol;
  const reduction = (pct) => round(1 - effect.ratio ** ((baselineLdl * pct) / 100 / MG_DL_PER_MMOL_L_LDL), 3);
  return {
    low: reduction(percent.min),
    high: percent.max == null ? null : reduction(percent.max),
    what: `relative reduction in ${effect.what}`,
    outcome: effect.what,
    // true when the regimen's fall is 'at least' a figure, so `low` is a floor rather than an estimate
    isLowerBound: percent.max == null,
    basis: `${effect.ratio} per ${effect.per}`,
    source: SOURCES[effect.source].name,
  };
}

function ldlItem(estimate, baseline) {
  const percent = estimate.ldlPercent;
  const expectedChange = { percent };
  const goal = { status: "not_assessed", text: "MedPilot applies no LDL goal line here: compare the percentage fall and the projected value." };
  if (!baseline) return { expectedChange, projected: null, goal, eventReduction: null, notes: ["No LDL on record, so no projection."] };

  const after = (pct) => round(baseline.value * (1 - pct / 100), 1);
  const projected = percent.max == null ? { atMost: after(percent.min) } : { best: after(percent.max), worst: after(percent.min) };
  return { expectedChange, projected, goal, eventReduction: eventFromLdl(baseline.value, percent), notes: [] };
}

const BUILDERS = { hba1c: hba1cItem, bp: bpItem, ldl: ldlItem };

// ---- one regimen -----------------------------------------------------------------------------------------------------

const drugKey = (drug) => norm(`${drug.drugName} ${drug.dose}`);
const sameDrugs = (regimen, verifiedFor) => {
  const have = (regimen.drugs ?? []).map(drugKey).sort();
  const want = (verifiedFor ?? []).map(norm).sort();
  return have.length === want.length && have.every((k, i) => k === want[i]);
};

const unknownItem = (base, reason) => ({
  ...base,
  estimate: null,
  unknownReason: reason,
  expectedChange: null,
  projected: null,
  goal: { status: "unknown", text: "No verified estimate, so no projection." },
  eventReduction: null,
  notes: [],
});

function regimenItem({ guidelineId, regimen, measure, baseline, currentMedications }) {
  const entry = TREATMENT_EFFECTS[`${guidelineId}/${regimen.id}`];
  const base = { regimenId: regimen.id, label: regimen.label, drugs: (regimen.drugs ?? []).map((d) => `${d.drugName} ${d.dose}`.trim()) };
  if (!entry?.estimate) return unknownItem(base, entry?.unknownReason ?? "No verified effect estimate is available for this regimen.");

  const { estimate } = entry;
  // The number was measured on specific drugs. A regimen that keeps the id but has other drugs or doses is not covered by it.
  if (!sameDrugs(regimen, estimate.verifiedFor)) {
    return unknownItem(base, `This regimen's drugs differ from the ones the verified estimate was measured on (${estimate.verifiedFor.join(", ")}), so no estimate is shown.`);
  }

  const taken = takenDrug(regimen, currentMedications);
  const atGoal = baseline ? alreadyAtGoal[measure](baseline) : null;
  const withheld = taken
    ? `The patient already takes ${taken}: the average change is for starting it, so no projection is shown.`
    : atGoal;
  const computed = withheld ? noProjection(BUILDERS[measure](estimate, null).expectedChange, withheld) : BUILDERS[measure](estimate, baseline);
  const bandNotes = estimate.isBand ? [LDL_BAND_NOTE] : [];

  return {
    ...base,
    estimate: { basis: estimate.basis, approximate: estimate.hba1c?.approximate === true, isBand: estimate.isBand === true, source: SOURCES[estimate.source], caveats: estimate.caveats },
    unknownReason: null,
    ...computed,
    notes: [...bandNotes, ...computed.notes],
  };
}

const GOAL_TEXT = {
  hba1c: "Goal: HbA1c under 7%, the usual target (the right target is individual).",
  bp: "Goal: blood pressure under 130/80 mmHg where tolerated (2017 ACC/AHA).",
  ldl: "No single LDL goal is applied: the comparison is the size of the fall.",
};

/**
 * @param {{ guideline: object, baselines: { hba1c?: {value, date}, bp?: {systolic, diastolic, date}, ldl?: {value, date} }, currentMedications?: string[], now?: Date }} input
 * @returns the regimens side by side. A baseline that is missing, implausible or undated is listed in `missing` and nothing is projected from it.
 */
function compareRegimens({ guideline, baselines = {}, currentMedications = [], now = new Date() }) {
  const measure = MEASURE_OF[guideline.id];
  if (!measure) throw new Error(`No verified effect data for the guideline "${guideline.id}"`);

  const baseline = READERS[measure](baselines[measure], now);
  return {
    guidelineId: guideline.id,
    guidelineName: guideline.name,
    measure,
    goal: { text: GOAL_TEXT[measure] },
    baseline,
    missing: baseline ? [] : [MISSING[measure]],
    assumptions: ASSUMPTIONS,
    items: guideline.regimens.map((regimen) => regimenItem({ guidelineId: guideline.id, regimen, measure, baseline, currentMedications })),
    disclaimer: DISCLAIMER,
  };
}

module.exports = { compareRegimens, COMPARABLE_GUIDELINES, HBA1C_GOAL, BP_GOAL, DISCLAIMER };
