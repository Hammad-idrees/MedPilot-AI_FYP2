// Turns what the administrator typed into the change the API expects, sending only what differs from the saved
// settings. The server checks every bound; this only decides what was changed and refuses text that is not a number.

const CONDITIONS = ["diabetes", "heart", "kidney"];
export const CONDITION_LABELS = { diabetes: "Type 2 diabetes", heart: "Heart disease", kidney: "Chronic kidney disease" };

const toPercentText = (fraction) => String(Math.round(fraction * 100));

/** Form values (all text) for the saved settings. Care-gap intervals are empty when the default is in use. */
export function draftFromSettings(settings, rules) {
  return {
    bands: Object.fromEntries(CONDITIONS.map((key) => [key, { mediumFrom: toPercentText(settings.bands[key].mediumFrom), highFrom: toPercentText(settings.bands[key].highFrom) }])),
    intervals: Object.fromEntries(rules.map(({ ruleId }) => [ruleId, settings.careGapIntervals[ruleId] != null ? String(settings.careGapIntervals[ruleId]) : ""])),
    followUpWindowDays: String(settings.followUpWindowDays),
    reason: "",
  };
}

const wholeNumber = (text) => (/^\d+$/.test(String(text).trim()) ? Number(String(text).trim()) : null);

/**
 * @returns {{change: object|null, problems: string[]}} change is null when nothing differs or an entry is not a whole number
 */
export function buildChange(settings, draft) {
  const problems = [];
  const change = {};

  const bands = {};
  for (const key of CONDITIONS) {
    for (const field of ["mediumFrom", "highFrom"]) {
      const percent = wholeNumber(draft.bands[key][field]);
      if (percent === null) {
        problems.push(`${CONDITION_LABELS[key]}: enter ${field === "mediumFrom" ? "the medium" : "the high"} band as a whole percent`);
      } else if (percent / 100 !== settings.bands[key][field]) {
        bands[key] = { ...bands[key], [field]: percent / 100 };
      }
    }
  }
  if (Object.keys(bands).length) change.bands = bands;

  const intervals = {};
  for (const [ruleId, text] of Object.entries(draft.intervals)) {
    const current = settings.careGapIntervals[ruleId] ?? null;
    if (String(text).trim() === "") {
      if (current !== null) intervals[ruleId] = null;
    } else {
      const days = wholeNumber(text);
      if (days === null) problems.push(`Care-gap interval for ${ruleId}: enter a whole number of days, or leave it empty for the default`);
      else if (days !== current) intervals[ruleId] = days;
    }
  }
  if (Object.keys(intervals).length) change.careGapIntervals = intervals;

  const window = wholeNumber(draft.followUpWindowDays);
  if (window === null) problems.push("Follow-up window: enter a whole number of days");
  else if (window !== settings.followUpWindowDays) change.followUpWindowDays = window;

  if (problems.length) return { change: null, problems };
  return { change: Object.keys(change).length ? change : null, problems };
}

const pct = (v) => `${Math.round(v * 100)}%`;

// Plain-language list of what changed in one version, comparing the stored before and after snapshots.
export function describeChanges(oldValues, newValues) {
  const lines = [];
  for (const key of Object.keys(CONDITION_LABELS)) {
    const before = oldValues.bands?.[key];
    const after = newValues.bands?.[key];
    if (before && after && (before.mediumFrom !== after.mediumFrom || before.highFrom !== after.highFrom)) {
      lines.push(`${CONDITION_LABELS[key]} bands: medium ${pct(before.mediumFrom)} to ${pct(after.mediumFrom)}, high ${pct(before.highFrom)} to ${pct(after.highFrom)}`);
    }
  }
  const ruleIds = new Set([...Object.keys(oldValues.careGapIntervals ?? {}), ...Object.keys(newValues.careGapIntervals ?? {})]);
  for (const ruleId of ruleIds) {
    const before = oldValues.careGapIntervals?.[ruleId];
    const after = newValues.careGapIntervals?.[ruleId];
    if (before !== after) lines.push(`${ruleId}: ${before ? `${before} days` : "default"} to ${after ? `${after} days` : "default"}`);
  }
  if (oldValues.followUpWindowDays !== newValues.followUpWindowDays) {
    lines.push(`Follow-up window: ${oldValues.followUpWindowDays} to ${newValues.followUpWindowDays} days`);
  }
  return lines;
}

const logit = (p) => Math.log(p / (1 - p));
const adjusted = (rec, p) => 1 / (1 + Math.exp(-(rec.intercept + rec.slope * logit(p))));

// "30% would be shown as 20%": the effect of an adjustment in terms a doctor reads.
export function adjustmentExamples(rec) {
  return [0.3, 0.5, 0.7].map((p) => `${pct(p)} would be shown as ${pct(adjusted(rec, p))}`).join("; ");
}
