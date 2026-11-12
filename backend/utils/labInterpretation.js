const { RULES } = require("../data/labPatterns");

const URGENCY_ORDER = { urgent: 0, soon: 1, routine: 2 };
const STALE_AFTER_DAYS = 90;
const NEAR_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

const isLowFlag = (flag) => flag === "LOW" || flag === "CRITICAL_LOW";
const isHighFlag = (flag) => flag === "HIGH" || flag === "CRITICAL_HIGH";
const isCriticalFlag = (flag) => flag === "CRITICAL_LOW" || flag === "CRITICAL_HIGH";

const time = (r) => new Date(r.reportDate).getTime();

// Newest report wins; on the same date the later entry (higher id) does, so two samples taken on one day
// never resolve differently from one request to the next.
const isNewer = (a, b) => time(a) > time(b) || (time(a) === time(b) && (a.id ?? 0) > (b.id ?? 0));

/**
 * @param {Array<{id, testCode, testName, value, unit, flag, refHigh, reportDate}>} results
 * @returns the newest result per test code
 */
function latestByTest(results) {
  const latest = new Map();
  for (const r of results) {
    const held = latest.get(r.testCode);
    if (!held || isNewer(r, held)) latest.set(r.testCode, r);
  }
  return latest;
}

// What a rule is allowed to ask. `ratio` is the value over its upper limit of normal, for "how high" rules.
function makeContext(latest) {
  const get = (code) => latest.get(code);
  return {
    has: (code) => latest.has(code),
    low: (code) => isLowFlag(get(code)?.flag),
    high: (code) => isHighFlag(get(code)?.flag),
    value: (code) => get(code)?.value ?? NaN,
    ratio: (code) => {
      const r = get(code);
      return r && Number.isFinite(r.refHigh) && r.refHigh > 0 ? r.value / r.refHigh : NaN;
    },
    near: (a, b, days = NEAR_DAYS) => latest.has(a) && latest.has(b) && Math.abs(time(get(a)) - time(get(b))) <= days * DAY_MS,
  };
}

const downgrade = (urgency) => (urgency === "urgent" ? "soon" : urgency);

/**
 * Applies the rule table to a patient's results.
 *  - a pattern with a critical-flagged result is always urgent
 *  - a pattern resting only on results older than 90 days is never urgent (it is probably history, and the
 *    finding is marked so the doctor can see why it was not raised higher)
 * @returns patterns that fit, most urgent first, each with the results that triggered it
 */
function interpretLabs(results, { now = new Date() } = {}) {
  const latest = latestByTest(results);
  const ctx = makeContext(latest);

  const patterns = [];
  for (const rule of RULES) {
    const codes = rule.when(ctx);
    if (!codes || codes.length === 0) continue;

    const findings = codes.map((code) => {
      const r = latest.get(code);
      return {
        testCode: code,
        testName: r.testName,
        value: r.value,
        unit: r.unit,
        refLow: r.refLow ?? null,
        refHigh: r.refHigh ?? null,
        flag: r.flag,
        reportDate: r.reportDate,
        stale: now - new Date(r.reportDate) > STALE_AFTER_DAYS * DAY_MS,
      };
    });

    let urgency = typeof rule.urgency === "function" ? rule.urgency(ctx) : rule.urgency;
    const criticalNow = findings.some((f) => isCriticalFlag(f.flag) && !f.stale);
    const onlyStale = findings.every((f) => f.stale);
    if (criticalNow) urgency = "urgent";
    else if (onlyStale) urgency = downgrade(urgency);

    patterns.push({
      id: rule.id,
      title: rule.title,
      urgency,
      onlyOlderResults: onlyStale,
      findings,
      suggestedTests: rule.suggestedTests,
      rationale: rule.rationale,
      basis: rule.basis,
    });
  }
  return patterns.sort((a, b) => URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency]);
}

const ABNORMAL_ORDER = { CRITICAL_LOW: 0, CRITICAL_HIGH: 0, LOW: 1, HIGH: 1 };

/**
 * The newest abnormal results that no pattern or trend accounts for, critical first. Without this list a
 * result no rule covers would be invisible here, and "no pattern found" could be misread as "all normal".
 */
function unexplainedAbnormal(results, { patterns = [], trends = [], now = new Date() } = {}) {
  const explained = new Set([...patterns.flatMap((p) => p.findings.map((f) => f.testCode)), ...trends.map((t) => t.testCode)]);
  return [...latestByTest(results).values()]
    .filter((r) => r.flag in ABNORMAL_ORDER && !explained.has(r.testCode))
    .sort((a, b) => ABNORMAL_ORDER[a.flag] - ABNORMAL_ORDER[b.flag] || String(a.testName).localeCompare(String(b.testName)))
    .map((r) => ({
      testCode: r.testCode,
      testName: r.testName,
      value: r.value,
      unit: r.unit,
      refLow: r.refLow ?? null,
      refHigh: r.refHigh ?? null,
      flag: r.flag,
      reportDate: r.reportDate,
      stale: now - new Date(r.reportDate) > STALE_AFTER_DAYS * DAY_MS,
    }));
}

module.exports = { interpretLabs, latestByTest, unexplainedAbnormal, STALE_AFTER_DAYS, NEAR_DAYS };
