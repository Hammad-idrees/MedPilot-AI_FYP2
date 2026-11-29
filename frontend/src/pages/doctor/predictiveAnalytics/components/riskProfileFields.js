// The structured risk profile: what each field is, how it is worded for the doctor, and which score uses it.
// The values match the server's (backend/utils/riskProfile.js), which validates them again.

const YES_NO = [
  { value: true, label: "Yes" },
  { value: false, label: "No" },
];

export const WAIST_LIMITS = { min: 40, max: 200 };

export const PROFILE_FIELD_DEFS = [
  {
    key: "smokingStatus",
    label: "Smoking",
    type: "choice",
    options: [
      { value: "NEVER", label: "Never smoked" },
      { value: "FORMER", label: "Former smoker" },
      { value: "CURRENT", label: "Current smoker" },
    ],
    usedFor: "10-year cardiovascular risk. Only a current smoker raises it; a former smoker counts as a non-smoker.",
  },
  {
    key: "familyHistoryDiabetes",
    label: "Parents with diabetes",
    type: "choice",
    options: [
      { value: "NONE", label: "Neither parent" },
      { value: "ONE_PARENT", label: "One parent" },
      { value: "BOTH_PARENTS", label: "Both parents" },
    ],
    usedFor: "Indian Diabetes Risk Score (0, 10 or 20 points).",
  },
  {
    key: "familyHistoryPrematureCvd",
    label: "Family history of early heart disease",
    type: "choice",
    options: YES_NO,
    usedFor: "Recorded for your reference. No score uses it yet.",
  },
  {
    key: "waistCm",
    label: "Waist circumference",
    type: "number",
    unit: "cm",
    ...WAIST_LIMITS,
    step: 0.5,
    usedFor: "Indian Diabetes Risk Score. Measure at the level of the navel; the cut-offs differ for men and women.",
  },
  {
    key: "physicalActivity",
    label: "Physical activity",
    type: "choice",
    options: [
      { value: "VIGOROUS", label: "Vigorous exercise or strenuous work" },
      { value: "MODERATE", label: "Moderate exercise or moderate activity" },
      { value: "MILD", label: "Mild exercise or mild activity" },
      { value: "SEDENTARY", label: "No exercise and sedentary work" },
    ],
    usedFor: "Indian Diabetes Risk Score (0, 10, 20 or 30 points).",
  },
  {
    key: "onBpTreatment",
    label: "Taking blood pressure medicine",
    type: "choice",
    options: YES_NO,
    usedFor: "10-year cardiovascular risk. Treated and untreated blood pressure are weighted differently.",
  },
  {
    key: "hasDiabetes",
    label: "Known diabetes",
    type: "choice",
    options: YES_NO,
    usedFor: "10-year cardiovascular risk. The Indian Diabetes Risk Score is skipped when this is Yes, because it screens for undiagnosed diabetes.",
  },
];

const FIELD_BY_KEY = Object.fromEntries(PROFILE_FIELD_DEFS.map((f) => [f.key, f]));

// Form state is text: a blank means "not recorded".
const toText = (value) => (value === null || value === undefined ? "" : String(value));

export const draftFromProfile = (profile) => Object.fromEntries(PROFILE_FIELD_DEFS.map((f) => [f.key, toText(profile?.[f.key])]));

/**
 * Turns the form text into the request body, or says what is wrong. A blank field is sent as null so it clears
 * the stored value; nothing is ever defaulted.
 * @returns {{ changes: object, errors: object }}
 */
export function changesFromDraft(draft) {
  const changes = {};
  const errors = {};
  for (const field of PROFILE_FIELD_DEFS) {
    const text = String(draft[field.key] ?? "").trim();
    if (text === "") {
      changes[field.key] = null;
    } else if (field.type === "number") {
      const n = Number(text);
      if (!Number.isFinite(n) || n < field.min || n > field.max) errors[field.key] = `${field.label} must be between ${field.min} and ${field.max} ${field.unit}`;
      else changes[field.key] = n;
    } else {
      const option = field.options.find((o) => String(o.value) === text);
      if (option) changes[field.key] = option.value;
      else errors[field.key] = `${field.label} has an unknown value`;
    }
  }
  return { changes, errors };
}

/** Readable form of one recorded value, for the list of inputs a score used. */
export function describeValue(key, value) {
  const field = FIELD_BY_KEY[key];
  const option = field?.options?.find((o) => o.value === value);
  if (option) return option.label;
  if (key === "sex") return String(value).toLowerCase();
  return `${value}${field?.unit ? ` ${field.unit}` : ""}`;
}
