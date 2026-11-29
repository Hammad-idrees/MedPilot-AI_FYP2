import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const hook = vi.hoisted(() => ({ state: { data: null, isLoading: false, error: null }, enabled: [] }));
vi.mock("../hooks/useRiskSettings", () => ({
  useClinicDashboard: (enabled) => {
    hook.enabled.push(enabled);
    return hook.state;
  },
}));

import { ClinicOverview } from "./ClinicOverview";
import { RateRow } from "./RateRow";

afterEach(() => {
  hook.state = { data: null, isLoading: false, error: null };
  hook.enabled.length = 0;
});

const rate = (label, numerator, denominator, over = {}) => ({
  label,
  basis: "latest HbA1c in the last 12 months, among patients with a diabetes signal",
  suppressed: false,
  numerator,
  denominator,
  rate: denominator ? Math.round((numerator / denominator) * 1000) / 10 : null,
  newestResult: "2026-11-01",
  oldestResult: "2026-05-02",
  ...over,
});
const hidden = (label) => rate(label, null, null, { suppressed: true, rate: null, newestResult: null, oldestResult: null });

const dashboard = (over = {}) => ({
  asOf: "2026-11-24T10:00:00.000Z",
  scope: "assigned",
  limit: 500,
  truncated: false,
  excludedUnderAge: { value: 1, suppressed: false },
  suppression: { applied: false, minimumGroup: 5 },
  patientCount: 17,
  riskCategories: [
    { category: "high", count: 2, suppressed: false },
    { category: "medium", count: 0, suppressed: false },
    { category: "low", count: 1, suppressed: false },
    { category: "unknown", count: 0, suppressed: false },
    { category: "never_assessed", count: 14, suppressed: false },
  ],
  glycaemia: { denominator: 9, below: [rate("HbA1c below 7%", 5, 9), rate("HbA1c below 8%", 7, 9)], noRecentHbA1c: rate("No HbA1c in the last 12 months", 2, 9) },
  bloodPressure: { denominator: 8, controlled: [rate("Blood pressure below 140/90", 6, 8), rate("Blood pressure below 130/80", 6, 8)], noRecentReading: rate("No blood pressure reading in the last 12 months", 9, 17) },
  lipids: { diabetes: rate("Lipid profile in the last 12 months (diabetes signal)", 1, 9), allPatients: rate("Lipid profile in the last 12 months (all patients)", 2, 17) },
  careGaps: [{ ruleId: "uacr-annual", label: "Urine albumin-to-creatinine ratio (UACR)", applies: 9, overdue: rate("x", 6, 9), dueSoon: rate("y", 1, 9) }],
  adverseTrends: [rate("eGFR falling", 1, 2), rate("HbA1c rising", 1, 3)],
  overdueFollowUps: { followUps: { value: 3, suppressed: false }, patients: { value: 2, suppressed: false } },
  modelPerformance: {
    followUpWindowDays: 90,
    note: "Shadow-mode outcome tracking.",
    conditions: [
      { key: "diabetes", label: "Type 2 diabetes", supported: true, patientsWithFollowUp: 0, suppressed: false, status: "not_enough_data", message: "Not enough data yet." },
      { key: "heart", label: "Heart disease", supported: false, reason: "Heart disease has no structured outcome in the record." },
    ],
  },
  recalibration: { anyActive: false, active: [] },
  caveats: ["A patient with no result in the last 12 months is counted as 'no recent result' and never as controlled."],
  ...over,
});

const show = (data) => {
  hook.state = { data, isLoading: false, error: null };
  return render(<ClinicOverview />);
};

describe("ClinicOverview for a doctor", () => {
  test("loads straight away and shows the scope, the count and what was left out", () => {
    show(dashboard());
    expect(hook.enabled).toContain(true);
    expect(screen.getByRole("heading", { name: "Your patients at a glance" })).toBeInTheDocument();
    expect(screen.getByText(/17 adult patients assigned to you, as of 2026-11-24/)).toBeInTheDocument();
    expect(screen.getByText(/1 under 18 left out/)).toBeInTheDocument();
  });

  test("every rate is written out with numerator and denominator, not only drawn", () => {
    show(dashboard());
    const hba1c = screen.getByRole("list", { name: "HbA1c" });
    expect(within(hba1c).getByText("5 of 9 (55.6%)")).toBeInTheDocument();
    expect(within(hba1c).getByText("7 of 9 (77.8%)")).toBeInTheDocument();
    expect(within(hba1c).getByText("2 of 9 (22.2%)")).toBeInTheDocument();
    expect(screen.getByText(/Patients with a diabetes signal: 9/)).toBeInTheDocument();
  });

  test("the bars are decoration: they are hidden from assistive technology and the text carries the meaning", () => {
    const { container } = show(dashboard());
    const bars = container.querySelectorAll("svg");
    expect(bars.length).toBeGreaterThan(5);
    expect([...bars].every((svg) => svg.getAttribute("aria-hidden") === "true")).toBe(true);
  });

  test("says which dates the results come from", () => {
    show(dashboard());
    expect(screen.getAllByText(/Results from 2026-05-02 to 2026-11-01/).length).toBeGreaterThan(0);
  });

  test("risk categories, care gaps and follow-ups are in tables and sentences", () => {
    show(dashboard());
    const categories = screen.getByRole("table", { name: "Number of patients by latest risk category" });
    expect(within(categories).getByRole("row", { name: /Never assessed.*14/ })).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Open care gaps by rule" })).getByRole("row", { name: /UACR.*9.*6 of 9.*1 of 9/ })).toBeInTheDocument();
    expect(screen.getByText(/3 open follow-ups past due, for 2 patients/)).toBeInTheDocument();
  });

  test("the model performance headline says there is not enough data and no recalibration is active", () => {
    show(dashboard());
    const list = screen.getByRole("list", { name: "Patients with a later result, by condition" });
    expect(list).toHaveTextContent(/Type 2 diabetes: 0 patients with a usable later result. Not enough data yet./);
    expect(list).toHaveTextContent(/Heart disease has no structured outcome/);
    expect(screen.getByText(/No local recalibration is active/)).toBeInTheDocument();
  });

  test("names an active recalibration", () => {
    show(dashboard({ recalibration: { anyActive: true, active: [{ condition: "diabetes", kind: "intercept" }] } }));
    expect(screen.getByText(/A local adjustment is active for: diabetes/)).toBeInTheDocument();
  });

  test("shows a truncation notice, and no section listing the limits of the figures", () => {
    show(dashboard({ truncated: true }));
    expect(screen.getByRole("status")).toHaveTextContent(/more patients than this view reads \(500\)/);
    expect(screen.queryByRole("region", { name: "Limits of these figures" })).not.toBeInTheDocument();
  });
});

describe("ClinicOverview for an administrator", () => {
  const admin = () =>
    dashboard({
      scope: "clinic",
      suppression: { applied: true, minimumGroup: 5 },
      riskCategories: [
        { category: "high", count: null, suppressed: true },
        { category: "medium", count: 12, suppressed: false },
        { category: "low", count: 30, suppressed: false },
        { category: "unknown", count: null, suppressed: true },
        { category: "never_assessed", count: 20, suppressed: false },
      ],
      glycaemia: { denominator: 9, below: [hidden("HbA1c below 7%"), hidden("HbA1c below 8%")], noRecentHbA1c: hidden("No HbA1c in the last 12 months") },
      overdueFollowUps: { followUps: { value: null, suppressed: true }, patients: { value: null, suppressed: true } },
      careGaps: [{ ruleId: "uacr-annual", label: "UACR", applies: null, overdue: hidden("a"), dueSoon: hidden("b") }],
      modelPerformance: { followUpWindowDays: 90, note: "n", conditions: [{ key: "diabetes", label: "Type 2 diabetes", supported: true, patientsWithFollowUp: null, suppressed: true, status: "not_enough_data", message: "Not enough data yet." }] },
    });

  test("explains that small groups are hidden and that no one is identified", () => {
    show(admin());
    expect(screen.getByRole("heading", { name: "Clinic overview" })).toBeInTheDocument();
    expect(screen.getByText(/Any group of fewer than 5 patients is hidden.*No names or identifiers are included/)).toBeInTheDocument();
  });

  test("a hidden rate is said in words and shows no numbers", () => {
    show(admin());
    const hba1c = screen.getByRole("list", { name: "HbA1c" });
    expect(within(hba1c).getAllByText("Hidden: a group of fewer than 5 patients")).toHaveLength(3);
    expect(within(hba1c).queryByText(/ of 9/)).not.toBeInTheDocument();
  });

  test("a hidden group size and a hidden under-18 count are written as hidden", () => {
    const data = admin();
    data.glycaemia.denominator = null;
    data.bloodPressure.denominator = null;
    data.excludedUnderAge = { value: null, suppressed: true };
    show(data);
    expect(screen.getByText(/Patients with a diabetes signal: hidden \(a small group\)/)).toBeInTheDocument();
    expect(screen.getByText(/Patients with a reading in the last 12 months: hidden \(a small group\)/)).toBeInTheDocument();
    expect(screen.getByText(/Some patients under 18 are left out/)).toBeInTheDocument();
  });

  test("hidden counts are written as hidden, never as zero", () => {
    show(admin());
    const categories = screen.getByRole("table", { name: "Number of patients by latest risk category" });
    expect(within(categories).getByRole("row", { name: /High.*hidden \(fewer than 5\)/ })).toBeInTheDocument();
    expect(within(categories).getByRole("row", { name: /Medium.*12/ })).toBeInTheDocument();
    expect(screen.getByText(/hidden \(fewer than 5\) open follow-ups past due, for hidden \(fewer than 5\) patients/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Patients with a later result, by condition" })).toHaveTextContent(/Type 2 diabetes: fewer than 5 patients with a usable later result/);
  });
});

describe("loading and errors", () => {
  test("shows a loading placeholder, then an error with a role", () => {
    hook.state = { data: null, isLoading: true, error: null };
    const { unmount } = render(<ClinicOverview />);
    expect(screen.getByLabelText("Loading the overview")).toBeInTheDocument();
    unmount();
    hook.state = { data: null, isLoading: false, error: "Access denied" };
    render(<ClinicOverview />);
    expect(screen.getByRole("alert")).toHaveTextContent("Access denied");
  });
});

describe("RateRow", () => {
  test("a group with nobody in it is said so rather than shown as 0%", () => {
    render(<ul><RateRow rate={rate("HbA1c below 7%", 0, 0)} /></ul>);
    expect(screen.getByText("No patients in this group")).toBeInTheDocument();
  });

  test("one result date is shown once", () => {
    render(<ul><RateRow rate={rate("x", 1, 2, { oldestResult: "2026-11-01", newestResult: "2026-11-01" })} /></ul>);
    expect(screen.getByText(/Results from 2026-11-01\./)).toBeInTheDocument();
  });
});
