// The structured risk profile a doctor records for a patient: allowed values, limits and validation.
// Every field is optional. null means "not recorded" and is never read as "no" or as a healthy value.

const ENUM_FIELDS = {
  smokingStatus: ["NEVER", "FORMER", "CURRENT"],
  // Indian Diabetes Risk Score categories
  familyHistoryDiabetes: ["NONE", "ONE_PARENT", "BOTH_PARENTS"],
  // Indian Diabetes Risk Score wording: vigorous exercise or strenuous work, moderate, mild, no exercise and sedentary work
  physicalActivity: ["VIGOROUS", "MODERATE", "MILD", "SEDENTARY"],
  // FINDRISC wording: a parent, sibling or child (first-degree), or a grandparent, aunt, uncle or cousin (second-degree)
  familyHistoryDiabetesDegree: ["NONE", "SECOND_DEGREE", "FIRST_DEGREE"],
};
const BOOLEAN_FIELDS = [
  "familyHistoryPrematureCvd",
  "onBpTreatment",
  "hasDiabetes",
  // FINDRISC questions, kept as separate answers so nothing is read into a differently worded field
  "everOnBpMedication",
  "everHighGlucose",
  "activeThirtyMinDaily",
  "fruitVegDaily",
];
const NUMBER_LIMITS = { waistCm: [40, 200] };

const PROFILE_FIELDS = [...Object.keys(ENUM_FIELDS), ...BOOLEAN_FIELDS, ...Object.keys(NUMBER_LIMITS)];

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function fieldError(name, value) {
  if (name in ENUM_FIELDS) {
    return ENUM_FIELDS[name].includes(value) ? null : `${name} must be one of ${ENUM_FIELDS[name].join(", ")}`;
  }
  if (BOOLEAN_FIELDS.includes(name)) return typeof value === "boolean" ? null : `${name} must be true or false`;
  const [min, max] = NUMBER_LIMITS[name];
  if (typeof value !== "number" || !Number.isFinite(value)) return `${name} must be a number`;
  return value >= min && value <= max ? null : `${name} must be between ${min} and ${max}`;
}

/**
 * Checks a partial profile update. A null value clears a field; a key that is absent is left as it is.
 * @returns {string|null} the first problem found, or null when the update is acceptable
 */
function profileChangesError(changes) {
  if (!isPlainObject(changes)) return "The request body must be an object";
  const keys = Object.keys(changes);
  if (keys.length === 0) return "Name at least one risk profile field to change";
  const unknown = keys.filter((key) => !PROFILE_FIELDS.includes(key));
  if (unknown.length > 0) return `Unknown risk profile fields: ${unknown.join(", ")}`;
  for (const key of keys) {
    if (changes[key] === null) continue;
    const error = fieldError(key, changes[key]);
    if (error) return error;
  }
  return null;
}

/** Keeps only profile fields, so a request can never write anything else. */
const pickProfileFields = (source) => Object.fromEntries(PROFILE_FIELDS.filter((key) => key in source).map((key) => [key, source[key]]));

module.exports = { PROFILE_FIELDS, ENUM_FIELDS, BOOLEAN_FIELDS, NUMBER_LIMITS, profileChangesError, pickProfileFields };
