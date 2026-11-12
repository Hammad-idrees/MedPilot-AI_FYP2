const FLAGS = Object.freeze({
  NORMAL: "NORMAL",
  LOW: "LOW",
  HIGH: "HIGH",
  CRITICAL_LOW: "CRITICAL_LOW",
  CRITICAL_HIGH: "CRITICAL_HIGH",
  NO_REFERENCE: "NO_REFERENCE",
});

const CRITICAL = new Set([FLAGS.CRITICAL_LOW, FLAGS.CRITICAL_HIGH]);
const ABNORMAL = new Set([FLAGS.LOW, FLAGS.HIGH, FLAGS.CRITICAL_LOW, FLAGS.CRITICAL_HIGH]);

function ageInYears(dateOfBirth, at = new Date()) {
  const dob = new Date(dateOfBirth);
  let age = at.getUTCFullYear() - dob.getUTCFullYear();
  const m = at.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && at.getUTCDate() < dob.getUTCDate())) age -= 1;
  return age;
}

// Combines a bound across rows only when every row defines it.
function combine(values, fn) {
  const present = values.filter((v) => v != null);
  return present.length === values.length && present.length > 0 ? fn(...present) : null;
}

// Picks the range that applies to a patient. When the patient's sex has no
// dedicated row (e.g. OTHER), sex-specific rows are merged to their widest span
// so a result is never flagged abnormal on a narrower range than either sex uses.
function selectRange(ranges, { gender, ageYears }) {
  const inAge = ranges.filter((r) => ageYears >= r.ageMinYears && ageYears <= r.ageMaxYears);
  if (inAge.length === 0) return null;

  const exact = inAge.find((r) => r.sex && r.sex === gender);
  if (exact) return exact;

  const generic = inAge.find((r) => !r.sex);
  if (generic) return generic;

  if (inAge.length === 1) return inAge[0];
  return {
    ...inAge[0],
    sex: null,
    low: combine(inAge.map((r) => r.low), Math.min),
    high: combine(inAge.map((r) => r.high), Math.max),
    criticalLow: combine(inAge.map((r) => r.criticalLow), Math.min),
    criticalHigh: combine(inAge.map((r) => r.criticalHigh), Math.max),
  };
}

function flagResult(value, range) {
  if (!range || !Number.isFinite(value)) return FLAGS.NO_REFERENCE;
  const { low, high, criticalLow, criticalHigh } = range;
  if (low == null && high == null) return FLAGS.NO_REFERENCE;

  if (criticalLow != null && value < criticalLow) return FLAGS.CRITICAL_LOW;
  if (criticalHigh != null && value > criticalHigh) return FLAGS.CRITICAL_HIGH;
  if (low != null && value < low) return FLAGS.LOW;
  if (high != null && value > high) return FLAGS.HIGH;
  return FLAGS.NORMAL;
}

const isAbnormal = (flag) => ABNORMAL.has(flag);
const isCritical = (flag) => CRITICAL.has(flag);

function summarizeFlags(results) {
  return results.reduce(
    (acc, { flag }) => ({
      abnormalCount: acc.abnormalCount + (isAbnormal(flag) ? 1 : 0),
      criticalCount: acc.criticalCount + (isCritical(flag) ? 1 : 0),
      noReferenceCount: acc.noReferenceCount + (flag === FLAGS.NO_REFERENCE ? 1 : 0),
    }),
    { abnormalCount: 0, criticalCount: 0, noReferenceCount: 0 },
  );
}

module.exports = {
  FLAGS,
  ageInYears,
  selectRange,
  flagResult,
  isAbnormal,
  isCritical,
  summarizeFlags,
};
