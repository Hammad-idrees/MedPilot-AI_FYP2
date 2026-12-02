// Cohort triage score: a transparent sum of three parts, each returned so the ranking can be explained.
//   1. the latest risk category (never assessed is not treated as low)
//   2. overdue care gaps, by the weight each rule carries (due soon counts a quarter; unknown counts nothing)
//   3. clear adverse trends (eGFR falling, HbA1c rising, systolic BP rising), by the weight each measure carries
// It orders a worklist. It is not a probability and not a diagnosis, and a low score does not mean a patient is well.

const RISK_POINTS = { high: 40, medium: 20, low: 0, unassessed: 5 };
const GAP_STATUS_FACTOR = { overdue: 1, due_soon: 0.25, unknown: 0, ok: 0 };

const RISK_LABEL = {
  high: "Latest risk assessment: high",
  medium: "Latest risk assessment: medium",
  low: "Latest risk assessment: low",
  unassessed: "Never assessed, so risk is unknown (not counted as low)",
};

const SCORING = { riskPoints: RISK_POINTS, gapStatusFactor: GAP_STATUS_FACTOR };

function riskComponent(topCategory) {
  const key = Object.hasOwn(RISK_POINTS, topCategory) ? topCategory : "unassessed";
  return { key: "risk", label: RISK_LABEL[key], points: RISK_POINTS[key] };
}

const gapComponents = (gaps) =>
  gaps
    .filter((gap) => GAP_STATUS_FACTOR[gap.status] > 0)
    .map((gap) => ({
      key: `gap:${gap.ruleId}`,
      label: `${gap.status === "overdue" ? "Overdue" : "Due soon"}: ${gap.label}`,
      points: Math.round(gap.weight * GAP_STATUS_FACTOR[gap.status] * 10) / 10,
      detail: gap.why,
    }));

const trendComponents = (measures) =>
  measures
    .filter((m) => m.adverse)
    .map((m) => ({ key: `trend:${m.key}`, label: `${m.label} ${m.trend}`, points: m.triageWeight, detail: m.statement }));

/**
 * @param {{topCategory: string|null, gaps: Array, measures: Array}} input
 * @returns {{score: number, components: Array<{key: string, label: string, points: number, detail?: string}>}}
 */
function triageScore({ topCategory, gaps, measures }) {
  const components = [riskComponent(topCategory), ...gapComponents(gaps), ...trendComponents(measures)];
  const score = Math.round(components.reduce((sum, c) => sum + c.points, 0) * 10) / 10;
  return { score, components };
}

module.exports = { triageScore, SCORING };
