import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { TrendsPanel } from "./TrendsPanel";
import { chartGeometry } from "./chartGeometry";
import { CareGapsPanel } from "./CareGapsPanel";
import { PatientList } from "./PatientList";

const CAVEAT = "This is a straight-line extrapolation of past results. It is not a prediction of how treatment or lifestyle changes will affect them.";

const series = [
  { date: "2024-06-01T00:00:00.000Z", value: 80 },
  { date: "2025-06-01T00:00:00.000Z", value: 74 },
  { date: "2026-06-01T00:00:00.000Z", value: 68 },
];

const egfr = (over = {}) => ({
  key: "egfr",
  label: "eGFR",
  unit: "mL/min/1.73 m2",
  status: "ok",
  trend: "falling",
  adverse: true,
  stale: false,
  series,
  statement: "eGFR is falling about 6 mL/min/1.73 m2 per year. At this pace it may fall below 30 in roughly 14 months (range 9-30 months).",
  thresholds: [{ value: 60, direction: "below" }, { value: 30, direction: "below" }],
  fit: {
    slopePerYear: -6,
    intervalPerYear: [-7, -5],
    firstDate: "2024-06-01T00:00:00.000Z",
    lastDate: "2026-06-01T00:00:00.000Z",
    fittedAtLast: 68,
    projection: { months: 12, date: "2027-06-01T00:00:00.000Z", value: 62, valueRange: [61, 63] },
  },
  ...over,
});

const missing = { key: "hba1c", label: "HbA1c", unit: "%", status: "insufficient_data", reason: "Needs at least 3 results; 1 recorded.", series: [], statement: null, fit: null };

describe("chartGeometry", () => {
  const g = chartGeometry(egfr());

  test("places older results to the left and lower values lower down", () => {
    expect(g.points[0].cx).toBeLessThan(g.points[2].cx);
    expect(g.points[0].cy).toBeLessThan(g.points[2].cy);
  });

  test("the projection starts where the fitted line ends and continues to the right", () => {
    expect(g.projectionLine.x1).toBeCloseTo(g.fitLine.x2, 5);
    expect(g.projectionLine.y1).toBeCloseTo(g.fitLine.y2, 5);
    expect(g.projectionLine.x2).toBeGreaterThan(g.projectionLine.x1);
    // screen y grows downwards, so the lower end of the range has the larger y
    expect(g.range.y1).toBeGreaterThan(g.range.y2);
  });

  test("draws only thresholds that fall inside the plotted values", () => {
    expect(chartGeometry(egfr({ thresholds: [{ value: 30 }, { value: 15 }] })).thresholds.map((t) => t.value)).toEqual([]);
    expect(chartGeometry(egfr({ thresholds: [{ value: 70 }] })).thresholds.map((t) => t.value)).toEqual([70]);
  });
});

describe("TrendsPanel", () => {
  const data = { caveat: CAVEAT, measures: [egfr(), missing] };

  test("shows the plain-language statement and a text alternative for the chart, and no caveat paragraph", () => {
    render(<TrendsPanel trajectories={{ data, isLoading: false, error: null }} />);
    expect(screen.getByText(/At this pace it may fall below 30 in roughly 14 months/)).toBeInTheDocument();
    expect(screen.queryByText(/not a prediction of how treatment/)).not.toBeInTheDocument();
    expect(screen.queryByText(/straight-line extrapolation/)).not.toBeInTheDocument();
    const chart = screen.getByRole("img", { name: /eGFR: 3 results from .* to .*Fitted line slope -6/ });
    expect(chart).toBeInTheDocument();
  });

  test("a trend is a word and a mark, not only a colour, and worsening is stated", () => {
    render(<TrendsPanel trajectories={{ data, isLoading: false, error: null }} />);
    const card = screen.getByRole("article", { name: "eGFR trend" });
    expect(within(card).getByText(/Falling/)).toBeInTheDocument();
    expect(within(card).getByText("Worsening")).toBeInTheDocument();
  });

  test("lists the values in a table for anyone who cannot use the picture", () => {
    render(<TrendsPanel trajectories={{ data, isLoading: false, error: null }} />);
    const table = screen.getByRole("table", { name: "eGFR results" });
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).getByText("74")).toBeInTheDocument();
  });

  test("a measure without enough results says why instead of showing a number", () => {
    render(<TrendsPanel trajectories={{ data, isLoading: false, error: null }} />);
    expect(screen.getByText("Not enough results for a trend")).toBeInTheDocument();
    expect(screen.getByText(/Needs at least 3 results; 1 recorded/)).toBeInTheDocument();
  });

  test("when nothing has enough results it says what a trend needs", () => {
    render(<TrendsPanel trajectories={{ data: { caveat: CAVEAT, measures: [missing] }, isLoading: false, error: null }} />);
    expect(screen.getByText(/at least 3 results spread over 6 months/)).toBeInTheDocument();
  });

  test("warns when the newest result is more than a year old", () => {
    render(<TrendsPanel trajectories={{ data: { caveat: CAVEAT, measures: [egfr({ stale: true })] }, isLoading: false, error: null }} />);
    expect(screen.getByText(/over a year ago/)).toBeInTheDocument();
  });

  test("shows a load error", () => {
    render(<TrendsPanel trajectories={{ data: null, isLoading: false, error: "Could not load" }} />);
    expect(screen.getByText("Could not load")).toBeInTheDocument();
  });
});

const gap = (over = {}) => ({
  ruleId: "uacr-annual",
  code: 2,
  label: "Urine albumin-to-creatinine ratio (UACR)",
  status: "overdue",
  lastDone: null,
  dueBy: null,
  daysOverdue: null,
  why: "No result in the last 5 years of the record. Applies because known diabetes is recorded in the risk profile.",
  source: "ADA Standards of Care 11.1a",
  note: null,
  openFollowUp: null,
  ...over,
});

const careGaps = (gaps, over = {}) => ({ data: { gaps }, isLoading: false, error: null, addFollowUp: vi.fn(), pendingRuleId: null, actionError: null, ...over });

describe("CareGapsPanel", () => {
  test("shows overdue gaps with the reason and the source, and says a never-measured check is not recorded", () => {
    render(<CareGapsPanel careGaps={careGaps([gap()])} />);
    expect(screen.getByText("Overdue")).toBeInTheDocument();
    expect(screen.getByText(/known diabetes is recorded in the risk profile/)).toBeInTheDocument();
    expect(screen.getByText("Not recorded")).toBeInTheDocument();
    expect(screen.getByText("ADA Standards of Care 11.1a")).toBeInTheDocument();
  });

  test("adds a follow-up for the chosen gap", () => {
    const state = careGaps([gap(), gap({ ruleId: "lipids-annual", code: 4, label: "Lipid profile" })]);
    render(<CareGapsPanel careGaps={state} />);
    fireEvent.click(screen.getByRole("button", { name: "Add follow-up for Lipid profile" }));
    expect(state.addFollowUp).toHaveBeenCalledWith("lipids-annual");
  });

  test("a gap that already has an open follow-up shows it instead of a second button", () => {
    render(<CareGapsPanel careGaps={careGaps([gap({ openFollowUp: { id: 9, dueDate: "2026-12-01T00:00:00.000Z" } })])} />);
    expect(screen.getByText(/Follow-up open, due 01 Dec 2026/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add follow-up/ })).not.toBeInTheDocument();
  });

  test("disables the button while it is being added and shows an error beside the right gap", () => {
    const pending = careGaps([gap()], { pendingRuleId: "uacr-annual" });
    const { unmount } = render(<CareGapsPanel careGaps={pending} />);
    expect(screen.getByRole("button", { name: /Add follow-up for/ })).toBeDisabled();
    unmount();

    render(<CareGapsPanel careGaps={careGaps([gap()], { actionError: { ruleId: "uacr-annual", message: "Boom" } })} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Boom");
  });

  test("up-to-date checks are collapsed and have no follow-up button", () => {
    render(<CareGapsPanel careGaps={careGaps([gap(), gap({ ruleId: "hba1c-monitoring", label: "HbA1c", status: "ok", lastDone: "2026-05-01T00:00:00.000Z" })])} />);
    expect(screen.getByText("1 up to date")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add follow-up for HbA1c" })).not.toBeInTheDocument();
  });

  test("with no applicable rule it says so and does not claim nothing is due", () => {
    render(<CareGapsPanel careGaps={careGaps([])} />);
    expect(screen.getByText(/No care-gap rule applies yet/)).toBeInTheDocument();
    expect(screen.getByText(/does not mean nothing is due/)).toBeInTheDocument();
  });
});

const patients = [
  { id: 1, fullName: "Ali Khan", age: 60, latest: { topCategory: "low", createdAt: "2026-09-30T00:00:00.000Z" } },
  { id: 2, fullName: "Ayesha Noor", age: 34, latest: { topCategory: "high", createdAt: "2026-09-30T00:00:00.000Z" } },
  { id: 3, fullName: "Child Patient", age: 9, latest: null },
];

const triage = {
  isLoading: false,
  error: null,
  data: {
    truncated: false,
    patients: [
      { id: 1, score: 41.3, components: [{ key: "risk", label: "Latest risk assessment: low", points: 0 }, { key: "gap:uacr-annual", label: "Overdue: UACR", points: 8, detail: "No UACR on record." }] },
      { id: 2, score: 40, components: [{ key: "risk", label: "Latest risk assessment: high", points: 40 }] },
    ],
  },
};

const names = () => screen.getAllByRole("button", { name: /Khan|Noor|Child/ }).map((b) => within(b).getAllByText(/Khan|Noor|Child/)[0].textContent);

describe("PatientList priority mode", () => {
  const renderList = (props) => render(<PatientList cohort={{ patients, isLoading: false, error: null }} patientId="" onPatientChange={() => {}} {...props} />);

  test("has no toggle unless it can switch modes", () => {
    renderList({});
    expect(screen.queryByRole("group", { name: "Order patients by" })).not.toBeInTheDocument();
    expect(screen.getByText("Your patients, highest risk first")).toBeInTheDocument();
  });

  test("switching to priority calls back, and shows the pressed mode", () => {
    const onModeChange = vi.fn();
    renderList({ mode: "risk", onModeChange });
    expect(screen.getByRole("button", { name: "Highest risk first" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Priority" }));
    expect(onModeChange).toHaveBeenCalledWith("priority");
  });

  test("orders by priority score, puts unscored patients last, and shows every score", () => {
    renderList({ mode: "priority", onModeChange: () => {}, triage });
    expect(names()).toEqual(["Ali Khan", "Ayesha Noor", "Child Patient"]);
    expect(screen.getByText("Priority 41.3")).toBeInTheDocument();
    expect(screen.getByText("Not scored")).toBeInTheDocument();
    expect(screen.getByText("Your patients, highest priority first")).toBeInTheDocument();
  });

  test("explains each rank with every part of the score", () => {
    renderList({ mode: "priority", onModeChange: () => {}, triage });
    const [first] = screen.getAllByRole("list", { name: "Priority score parts" });
    expect(within(first).getByText(/Overdue: UACR/)).toBeInTheDocument();
    expect(within(first).getByText("No UACR on record.")).toBeInTheDocument();
    expect(within(first).getByText("+8")).toBeInTheDocument();
  });

  test("keeps the risk order and says so when the priorities cannot be loaded", () => {
    renderList({ mode: "priority", onModeChange: () => {}, triage: { data: null, isLoading: false, error: "Could not load the priority list" } });
    expect(names()).toEqual(["Ali Khan", "Ayesha Noor", "Child Patient"]);
    expect(screen.getByRole("alert")).toHaveTextContent("Showing the risk order instead");
    expect(screen.queryByText(/Priority \d/)).not.toBeInTheDocument();
  });

  test("states what priority is, without disclaiming it", () => {
    renderList({ mode: "priority", onModeChange: () => {}, triage });
    expect(screen.getByText(/Priority adds the latest risk category, overdue care gaps and worsening trends/)).toBeInTheDocument();
    expect(screen.getByText(/Patients under 18 are not scored/)).toBeInTheDocument();
    expect(screen.queryByText(/not a diagnosis/)).not.toBeInTheDocument();
    expect(screen.queryByText(/does not mean a patient is well/)).not.toBeInTheDocument();
  });

  test("selecting a patient still works in priority mode", () => {
    const onPatientChange = vi.fn();
    renderList({ mode: "priority", onModeChange: () => {}, triage, onPatientChange });
    fireEvent.click(screen.getByRole("button", { name: /Ayesha Noor/ }));
    expect(onPatientChange).toHaveBeenCalledWith("2");
  });
});
