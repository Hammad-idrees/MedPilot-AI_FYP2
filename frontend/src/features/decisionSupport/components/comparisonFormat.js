// Wording for the treatment comparison: how an average effect, a projected value and an event estimate are written for the doctor.
// Numbers arrive already rounded by the server; this only chooses words, so a number is never changed here.

// Guidelines the server has verified effect data for. Anything else is not offered a comparison.
export const COMPARABLE_GUIDELINES = ["type2-diabetes", "hypertension", "dyslipidaemia"];

const signed = (value) => (value < 0 ? `−${Math.abs(value)}` : String(value));
const percent = (fraction) => Math.round(fraction * 100);

export const SAFETY_STATUS = {
  blocked: { label: "Blocked by safety check", chip: "bg-rose-700 text-white" },
  caution: { label: "Use with caution", chip: "bg-amber-700 text-white" },
  unchecked: { label: "Not fully checked", chip: "bg-slate-700 text-white" },
  clear: { label: "No flag raised", chip: "bg-emerald-600 text-white" },
};

// The words describe the AVERAGE in the trials, never a forecast for this patient.
export const GOAL_STATUS = {
  reaches: { label: "Average reaches goal", chip: "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200" },
  straddles: { label: "Average close to goal", chip: "bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-200" },
  misses: { label: "Average does not reach goal", chip: "bg-rose-50 text-rose-800 ring-1 ring-inset ring-rose-200" },
  unknown: { label: "No projection", chip: "bg-slate-100 text-slate-600" },
  not_assessed: { label: "No goal applied", chip: "bg-slate-100 text-slate-600" },
};

/** Row labels per measure: an LDL figure is the guideline's definition of statin intensity, not a trial result. */
export function measureLabels(measure) {
  return measure === "ldl"
    ? { change: "Guideline's intensity band (not a trial result)", projected: "LDL if the band held for this patient", benefit: "Cardiovascular benefit if the band held" }
    : { change: "Average change in trials", projected: "If the average held for this patient", benefit: "Cardiovascular benefit" };
}

/** Safest first, blocked last; regimens with the same status keep the guideline's order. */
const SAFETY_ORDER = ["clear", "caution", "unchecked", "blocked"];
export const bySafety = (items) =>
  [...items].sort((a, b) => SAFETY_ORDER.indexOf(a.safety?.status ?? "unchecked") - SAFETY_ORDER.indexOf(b.safety?.status ?? "unchecked"));

/** The average change a regimen is expected to make. */
export function changeText(measure, change) {
  if (measure === "hba1c") {
    return change.approximate
      ? `about ${signed(change.mean)} point, rounded, no interval published`
      : `${signed(change.mean)} points (interval ${signed(change.best)} to ${signed(change.worst)})`;
  }
  if (measure === "bp") return `${signed(change.systolic)}/${signed(change.diastolic)} mmHg`;
  const { min, max } = change.percent;
  return max == null ? `LDL falls at least ${min}%` : `LDL falls ${min}% to ${max}%`;
}

/** Where the patient's own latest value would end up if the average held. */
export function projectedText(measure, projected) {
  if (measure === "hba1c") return projected.best != null ? `${projected.mean}% (${projected.best}% to ${projected.worst}%)` : `about ${projected.mean}%`;
  if (measure === "bp") return `${projected.systolic}/${projected.diastolic} mmHg`;
  return projected.atMost != null ? `${projected.atMost} mg/dL or lower` : `${projected.best} to ${projected.worst} mg/dL`;
}

/** The trial-based event estimate, always worded as relative so it is not read as this patient's absolute risk. */
export function eventText({ low, high, outcome, isLowerBound }) {
  const range = high != null ? `about ${percent(low)}% to ${percent(high)}%` : isLowerBound ? `at least ${percent(low)}%` : `about ${percent(low)}%`;
  return `${range} fewer ${outcome} (relative, from trials)`;
}

export const baselineText = (measure, baseline) => {
  if (measure === "hba1c") return `HbA1c ${baseline.value}%`;
  if (measure === "bp") return `blood pressure ${baseline.systolic}/${baseline.diastolic} mmHg`;
  return `LDL cholesterol ${baseline.value} mg/dL`;
};
