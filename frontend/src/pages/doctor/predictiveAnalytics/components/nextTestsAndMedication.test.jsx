import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, test, vi } from "vitest";

const hook = vi.hoisted(() => ({ calls: [], state: { data: null, isLoading: false, error: null } }));

vi.mock("../../../../features/predictive/hooks/usePredictive", () => ({
  useNextTests: (patientId, enabled) => {
    hook.calls.push({ patientId, enabled });
    return hook.state;
  },
}));

import { NextTestsPanel } from "./NextTestsPanel";
import { MedicationRisksPanel } from "./MedicationRisksPanel";

afterEach(() => {
  hook.calls.length = 0;
  hook.state = { data: null, isLoading: false, error: null };
});

const range = {
  input: { low: 7, high: 24, unit: "mg/dL" },
  basis: "5th to 95th percentile of US adults (NHANES 2011-2018)",
  scores: [{ condition: "kidney", label: "Chronic kidney disease", baselineProbability: 0.3, baselineCategory: "medium", lowProbability: 0.1, lowCategory: "low", highProbability: 0.7, highCategory: "high", couldChangeCategory: true }],
};

const item = (over) => ({
  rank: 1,
  key: "urea",
  label: "Blood urea",
  kind: "model",
  kinds: ["model"],
  priority: "could_change",
  blocks: [{ id: "kidney", name: "Chronic kidney disease model", effect: "estimated" }],
  couldChangeCategory: true,
  expectedRange: range,
  where: "Add a BUN lab result",
  target: "lab",
  labCode: "BUN",
  lastMeasured: null,
  why: "Chronic kidney disease model estimated it from the other values.",
  ...over,
});

const response = (over = {}) => ({
  patientId: 1,
  engineAvailable: true,
  engineReason: null,
  engineCallLimit: 12,
  testedInputs: 1,
  notTested: 0,
  scenariosFailed: 0,
  disclaimer: "This is a sensitivity analysis of the risk model, not a forecast.",
  items: [item()],
  ...over,
});

const renderNext = () =>
  render(
    <MemoryRouter>
      <NextTestsPanel patientId="1" />
    </MemoryRouter>,
  );
const open = () => fireEvent.click(screen.getByRole("button", { name: /What would sharpen this/ }));

describe("NextTestsPanel", () => {
  test("is collapsed and asks for nothing until it is opened, because opening re-runs the model", () => {
    renderNext();
    expect(hook.calls.every((c) => c.enabled === false)).toBe(true);
    expect(screen.getByRole("button", { name: /What would sharpen this/ })).toHaveAttribute("aria-expanded", "false");
    open();
    expect(hook.calls.at(-1)).toEqual({ patientId: "1", enabled: true });
  });

  test("does not print the sensitivity-analysis disclaimer above the list", () => {
    hook.state = { data: response(), isLoading: false, error: null };
    renderNext();
    open();
    expect(screen.queryByText(/sensitivity analysis of the risk model/)).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: /Missing or old data, most useful first/ })).toBeInTheDocument();
  });

  test("shows a loading line, then the items", () => {
    hook.state = { data: null, isLoading: true, error: null };
    renderNext();
    open();
    expect(screen.getByText(/Re-scoring the model/)).toBeInTheDocument();
  });

  test("lists each item with its priority in words, why, and where to add it", () => {
    hook.state = { data: response(), isLoading: false, error: null };
    renderNext();
    open();
    const list = screen.getByRole("list", { name: /Missing or old data, most useful first/ });
    const row = within(list).getByRole("heading", { name: /Blood urea/ }).closest("li");
    expect(within(row).getByText("Could change the category")).toBeInTheDocument();
    expect(within(row).getByText(/estimated it from the other values/)).toBeInTheDocument();
    expect(within(row).getByText(/Where to add it:/)).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Open the patient profile" })).toHaveAttribute("href", "/doctor/patient-profile");
  });

  test("shows the re-scored range as a table with text, not only colour", () => {
    hook.state = { data: response(), isLoading: false, error: null };
    renderNext();
    open();
    const table = screen.getByRole("table", { name: /Score re-run with blood urea at 7 and at 24 mg\/dL/ });
    expect(within(table).getByRole("row", { name: /Chronic kidney disease.*30% \(medium\).*10% \(low\).*70% \(high\).*could change/ })).toBeInTheDocument();
  });

  test("a profile item points to the risk profile editor on this page", () => {
    const editor = document.createElement("section");
    editor.id = "risk-profile";
    editor.tabIndex = -1;
    document.body.appendChild(editor);
    hook.state = { data: response({ items: [item({ key: "waistCm", label: "Waist circumference", target: "profile", priority: "unblocks", expectedRange: null, where: "Risk profile" })] }), isLoading: false, error: null };
    renderNext();
    open();
    expect(screen.getByText("Unlocks a result")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go to the risk profile" }));
    expect(document.activeElement).toBe(editor);
    editor.remove();
  });

  test("when the model service did not answer it says so and that nothing was tested", () => {
    hook.state = { data: response({ engineAvailable: false, engineReason: "The risk engine is unreachable", items: [item({ couldChangeCategory: null, expectedRange: null, priority: "minor" })] }), isLoading: false, error: null };
    renderNext();
    open();
    expect(screen.getByRole("status")).toHaveTextContent(/did not answer \(The risk engine is unreachable\).*could not be tested/);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  test("says how many inputs were not re-scored because of the call limit, and how many failed", () => {
    hook.state = { data: response({ notTested: 3, scenariosFailed: 1 }), isLoading: false, error: null };
    renderNext();
    open();
    expect(screen.getByText(/3 more missing inputs were not re-scored.*limited to 12 calls/)).toBeInTheDocument();
    expect(screen.getByText(/1 input could not be re-scored/)).toBeInTheDocument();
  });

  test("an empty list is reported as such, and an error is shown", () => {
    hook.state = { data: response({ items: [] }), isLoading: false, error: null };
    const { unmount } = renderNext();
    open();
    expect(screen.getByText(/Nothing missing or overdue was found/)).toBeInTheDocument();
    unmount();

    hook.state = { data: null, isLoading: false, error: "You can only assess your assigned patients" };
    renderNext();
    open();
    expect(screen.getByRole("alert")).toHaveTextContent(/assigned patients/);
  });
});

const flag = (over) => ({
  id: "renal_threshold_approaching:metformin:1:30",
  drug: "Metformin",
  prescribedOn: "2026-06-01",
  signal: "renal_threshold_approaching",
  severity: "info",
  message: "Review Metformin: at the current pace the creatinine clearance may fall below 30 mL/min in roughly 8 months.",
  evidence: [{ measure: "Creatinine clearance (Cockcroft-Gault)", value: 44, unit: "mL/min", date: "2026-11-10" }],
  source: "Renal dosing rules for metformin",
  ...over,
});

const meds = (over = {}) => ({
  patientId: 1,
  windowDays: 180,
  flags: [flag()],
  notChecked: [{ drug: "Empagliflozin", prescribedOn: "2026-07-01", unrecognised: ["empagliflozin"], reason: "Not in the drug database" }],
  reviewed: [
    { drug: "Metformin", prescribedOn: "2026-06-01", recognised: true, flagged: true, signalsConsidered: ["renal_threshold"] },
    { drug: "Paracetamol", prescribedOn: "2026-10-01", recognised: true, flagged: false, signalsConsidered: [] },
  ],
  signalsNotEvaluated: [{ signal: "potassium_high", reason: "No potassium result in the last year" }],
  knownLimits: ["Only saved prescriptions are read."],
  ...over,
});

const renderMeds = (data, extra = {}) => render(<MedicationRisksPanel medicationRisks={{ data, isLoading: false, error: null, ...extra }} />);

describe("MedicationRisksPanel", () => {
  test("shows a flag as a review prompt with its severity in words and its evidence in a table", () => {
    renderMeds(meds());
    const list = screen.getByRole("list", { name: "Medication review flags" });
    expect(within(list).getByText("Worth a look")).toBeInTheDocument();
    expect(within(list).getByText(/^Review Metformin/)).toBeInTheDocument();
    const table = within(list).getByRole("table", { name: "Evidence for Metformin" });
    expect(within(table).getByRole("row", { name: /Creatinine clearance.*44 mL\/min/ })).toBeInTheDocument();
    expect(within(list).getByText(/Prescribed .*Source: Renal dosing rules for metformin/)).toBeInTheDocument();
  });

  test("lists medicines that were not checked, and says that is not a finding of safety", () => {
    renderMeds(meds());
    const list = screen.getByRole("list", { name: "Medicines not checked" });
    expect(within(list).getByText("Empagliflozin")).toBeInTheDocument();
    expect(screen.getByText(/not in the drug database.*not a finding that they are safe/)).toBeInTheDocument();
  });

  test("recognised medicines with no flag are listed, with a reminder that no flag is not safe", () => {
    renderMeds(meds());
    fireEvent.click(screen.getByText("1 recognised, no flag"));
    expect(screen.getByText(/does not mean the medicine is safe/)).toBeInTheDocument();
    expect(screen.getByText(/Paracetamol, prescribed .*no linked review applies/)).toBeInTheDocument();
  });

  test("reports a signal that could not be evaluated rather than staying silent", () => {
    renderMeds(meds());
    expect(within(screen.getByRole("list", { name: "Signals that could not be evaluated" })).getByText(/No potassium result in the last year/)).toBeInTheDocument();
  });

  test("with no flags it does not claim safety", () => {
    renderMeds(meds({ flags: [] }));
    expect(screen.getByText(/No review flag was raised.*does not mean every medicine is safe/)).toBeInTheDocument();
  });

  test("with no recent prescription it says nothing could be linked", () => {
    renderMeds(meds({ flags: [], notChecked: [], reviewed: [], signalsNotEvaluated: [] }));
    expect(screen.getByText(/No prescription from the last 180 days/)).toBeInTheDocument();
  });

  test("a stored prescription that could not be read is reported, and is not shown as 'no prescription'", () => {
    renderMeds(meds({ flags: [], notChecked: [], reviewed: [], signalsNotEvaluated: [], unreadable: { prescriptions: 1, entries: 2 }, prescriptionsTruncated: true, maxPrescriptions: 50 }));
    expect(screen.getAllByRole("status")[0]).toHaveTextContent(/2 medicine entries in 1 saved prescription could not be read/);
    expect(screen.getByText(/only the newest 50 were read/)).toBeInTheDocument();
    expect(screen.queryByText(/No prescription from the last 180 days/)).not.toBeInTheDocument();
  });

  test("has no list of what the review does not cover", () => {
    renderMeds(meds());
    expect(screen.queryByText("What this does not cover")).not.toBeInTheDocument();
    expect(screen.queryByText("Only saved prescriptions are read.")).not.toBeInTheDocument();
  });

  test("shows loading and error states", () => {
    const { container, unmount } = renderMeds(null, { isLoading: true });
    expect(container.querySelector(".animate-pulse")).not.toBeNull();
    unmount();
    renderMeds(null, { error: "You can only assess your assigned patients" });
    expect(screen.getByRole("alert")).toHaveTextContent(/assigned patients/);
  });
});
