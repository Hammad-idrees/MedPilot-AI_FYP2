import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { PerformanceSummary } from "../../../../features/predictive/components/PerformanceSummary";
import { ModelPerformancePanel } from "./ModelPerformancePanel";
import { Step2_RiskResults } from "./Step2_RiskResults";

const hookState = vi.hoisted(() => ({ calls: [], value: { data: null, error: null, isLoading: false } }));

vi.mock("../../../../features/predictive/hooks/useRiskSettings", () => ({
  usePerformance: (enabled) => {
    hookState.calls.push(enabled);
    return enabled ? hookState.value : { data: null, error: null, isLoading: false };
  },
}));
vi.mock("../../../../features/alerts/components/FollowUpAction", () => ({ FollowUpAction: () => null }));
vi.mock("./WhatIfPanel", () => ({ WhatIfPanel: () => null }));

afterEach(() => {
  hookState.calls = [];
  hookState.value = { data: null, error: null, isLoading: false };
});

const CAVEATS = [
  "Verification bias: people are tested when a doctor already suspects the condition, so the patients here are not all patients.",
  "Samples are small. Every figure depends on how long patients were followed up.",
];

const diabetes = (over = {}) => ({
  key: "diabetes",
  label: "Type 2 diabetes",
  supported: true,
  n: 40,
  confirmed: 14,
  notConfirmed: 26,
  repeatAbnormal: 5,
  counts: { already_diagnosed: 3, no_follow_up: 5, no_probability: 0 },
  definition: "Later abnormal result: a later HbA1c of 6.5% or more. A single abnormal test is not a diagnosis.",
  metrics: { status: "not_enough_data", message: "Not enough data yet: AUROC and the calibration line need at least 50 patients with a later abnormal result and 50 with no later abnormal result (14 and 26 so far)." },
  descriptive: { meanPredicted: 0.55, observedRate: 0.35, observedInterval: { low: 0.22, high: 0.51 }, difference: 0.2, bins: null },
  byBand: [
    { band: "low", range: "below 0.3", n: 8, confirmed: 1 },
    { band: "medium", range: "0.3 to below 0.6", n: 20, confirmed: 7, observedRate: 0.35, observedInterval: { low: 0.18, high: 0.57 }, meanPredicted: 0.45 },
    { band: "high", range: "0.6 or more", n: 12, confirmed: 6, observedRate: 0.5, observedInterval: { low: 0.25, high: 0.75 }, meanPredicted: 0.72 },
  ],
  ...over,
});
const heart = { key: "heart", label: "Heart disease", supported: false, reason: "No structured outcome is available for heart disease in the record, so none is assigned and no performance is reported." };
const performance = (conditions, over = {}) => ({ scope: "assigned", followUpWindowDays: 90, caveats: CAVEATS, conditions, ...over });

describe("PerformanceSummary", () => {
  test("below the data rule it gives counts and the reason, and no AUROC or calibration numbers", () => {
    render(<PerformanceSummary performance={performance([diabetes(), heart])} />);
    const card = screen.getByRole("region", { name: "Type 2 diabetes performance" });
    expect(within(card).getByTestId("outcome-counts")).toHaveTextContent("40 patients with follow-up: 14 with a later abnormal result, 26 with no later abnormal result. Stricter count: 5 with a repeat abnormal result.");
    expect(within(card).getByText(/AUROC and the calibration line need at least 50 patients with a later abnormal result and 50 with no later abnormal result \(14 and 26 so far\)/)).toBeInTheDocument();
    expect(within(card).queryByText(/Discrimination/)).not.toBeInTheDocument();
    expect(within(card).queryByText(/Calibration slope/)).not.toBeInTheDocument();
  });

  test("says in words how the scores compare with what was observed, and shows counts for small bands without a rate", () => {
    render(<PerformanceSummary performance={performance([diabetes()])} />);
    expect(screen.getByTestId("calibration-in-the-large")).toHaveTextContent("On average the model scored 55% and 35% had a later abnormal result (95% interval 22% to 51%). The scores run higher than what was observed.");
    const rows = screen.getAllByRole("row");
    const lowRow = rows.find((r) => /below 0.3/.test(r.textContent));
    expect(within(lowRow).getAllByText("too few to show")).toHaveLength(2);
  });

  test("lists what was left out, including patients with no later test, and never calls them negative", () => {
    render(<PerformanceSummary performance={performance([diabetes()])} />);
    expect(screen.getByText(/3 already met the outcome when assessed/)).toBeInTheDocument();
    expect(screen.getByText(/5 no later test in the record \(not counted as negative\)/)).toBeInTheDocument();
  });

  test("with enough data shows the metrics with their intervals", () => {
    const metrics = {
      status: "ok",
      auroc: { value: 0.81, interval: { low: 0.74, high: 0.87 } },
      calibrationSlope: { value: 0.7, interval: { low: 0.5, high: 0.9 } },
      calibrationIntercept: { value: -0.6, interval: { low: -0.9, high: -0.3 } },
      brier: 0.2,
    };
    render(<PerformanceSummary performance={performance([diabetes({ metrics })])} />);
    expect(screen.getByText("0.81 (95% interval 0.74 to 0.87)")).toBeInTheDocument();
    expect(screen.getByText("-0.6 (95% interval -0.9 to -0.3)")).toBeInTheDocument();
  });

  test("explains that heart has no structured outcome and invents nothing", () => {
    render(<PerformanceSummary performance={performance([heart])} />);
    const card = screen.getByRole("region", { name: "Heart disease performance" });
    expect(card).toHaveTextContent("No structured outcome is available for heart disease");
    expect(within(card).queryByTestId("outcome-counts")).not.toBeInTheDocument();
  });

  test("says whose patients are included, and lists no caveats", () => {
    render(<PerformanceSummary performance={performance([heart], { scope: "clinic" })} />);
    expect(screen.queryByText(/Verification bias/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Samples are small/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Read these figures with care/)).not.toBeInTheDocument();
    expect(screen.getByText(/All patients in the clinic/)).toBeInTheDocument();
  });
});

describe("ModelPerformancePanel", () => {
  test("loads nothing until it is opened", () => {
    render(<ModelPerformancePanel />);
    expect(screen.getByRole("button", { name: /How well is this model doing here\?/ })).toHaveAttribute("aria-expanded", "false");
    expect(hookState.calls.every((enabled) => enabled === false)).toBe(true);
    expect(screen.queryByText(/Read these figures with care/)).not.toBeInTheDocument();
  });

  test("opens to show the summary, or the error", () => {
    hookState.value = { data: performance([heart]), error: null, isLoading: false };
    render(<ModelPerformancePanel />);
    fireEvent.click(screen.getByRole("button", { name: /How well is this model doing here\?/ }));
    expect(screen.getByText(/Your assigned patients/)).toBeInTheDocument();
    expect(screen.queryByText(/Read these figures with care/)).not.toBeInTheDocument();
  });

  test("shows a load error", () => {
    hookState.value = { data: null, error: "Access denied", isLoading: false };
    render(<ModelPerformancePanel />);
    fireEvent.click(screen.getByRole("button", { name: /How well is this model doing here\?/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Access denied");
  });
});

describe("condition cards", () => {
  const ml = { status: "ok", probability: 0.2, prevalence: 0.3, drivers: [], imputed: [], imputedInputs: [], outOfRange: [], applicabilityNotes: [], model: { type: "logistic_regression", trainedOn: "t", rows: 100, cvAuc: 0.8, caveat: "", driversComparedWith: "a typical patient" } };
  const card = (over = {}) => ({
    key: "diabetes",
    label: "Diabetes",
    category: "low",
    mlCategory: "low",
    probability: 0.2,
    ml,
    guideline: null,
    summary: "Model score 20%.",
    interventions: [],
    thresholds: { mediumFrom: 0.25, highFrom: 0.55 },
    ...over,
  });
  const renderCard = (condition) =>
    render(<Step2_RiskResults assessment={{ id: 1, patientId: 1, topCategory: condition.category, mlAvailable: true, modelVersion: "v", conditions: [condition], publishedScores: [], disclaimer: "d", inputs: {} }} onBack={() => {}} onNext={() => {}} />);

  test("shows the bands the category was judged against", () => {
    renderCard(card());
    expect(screen.getByTestId("bands-used")).toHaveTextContent("Model score bands used: medium from 25%, high from 55%.");
    expect(screen.queryByTestId("local-adjustment")).not.toBeInTheDocument();
  });

  test("marks a locally adjusted score, keeps the original in view and says it never touches guideline results", () => {
    renderCard(card({ locallyAdjusted: true, rawProbability: 0.45, recalibration: { id: 12 } }));
    const badge = screen.getByTestId("local-adjustment");
    expect(within(badge).getByText(/Locally adjusted score/)).toBeInTheDocument();
    expect(badge).toHaveTextContent("original score was 45%");
    expect(badge).toHaveTextContent("adjusted 20% is what the bands use");
    expect(badge).toHaveTextContent("never to guideline or published-score results");
    expect(badge).toHaveTextContent("number 12");
  });
});
