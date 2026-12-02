import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { SettingsForm } from "./components/SettingsForm";
import { SettingsHistory } from "./components/SettingsHistory";
import { CalibrationSection } from "./components/CalibrationSection";

const limits = {
  bands: { mediumFrom: { min: 0.1, max: 0.5 }, highFrom: { min: 0.3, max: 0.9 }, minGap: 0.1 },
  careGapDays: { min: 30, max: 730, maxTimesDefault: 2 },
  followUpWindowDays: { min: 30, max: 730 },
  reasonLength: { min: 3, max: 500 },
  careGapRules: [{ ruleId: "hba1c-monitoring", defaultDays: 183, maxDays: 366 }],
};
const settings = {
  version: 3,
  bands: { diabetes: { mediumFrom: 0.3, highFrom: 0.6 }, heart: { mediumFrom: 0.3, highFrom: 0.6 }, kidney: { mediumFrom: 0.3, highFrom: 0.6 } },
  careGapIntervals: {},
  followUpWindowDays: 90,
  limits,
};
const formProps = (over = {}) => ({ settings, save: vi.fn(async () => true), isSaving: false, error: null, errors: [], savedVersion: null, ...over });

describe("SettingsForm", () => {
  test("shows the bounds beside every value", () => {
    render(<SettingsForm {...formProps()} />);
    expect(screen.getAllByText(/Allowed 10 to 50/)).toHaveLength(3);
    expect(screen.getAllByText(/Allowed 30 to 90, and at least 10 above the medium value/)).toHaveLength(3);
    expect(screen.getByText(/default 183 days, up to 366/)).toBeInTheDocument();
    expect(screen.getByText(/Allowed 30 to 730 days/)).toBeInTheDocument();
  });

  test("cannot be saved without a change and a reason", () => {
    render(<SettingsForm {...formProps()} />);
    const save = screen.getByRole("button", { name: "Save settings" });
    expect(save).toBeDisabled();
    expect(screen.getByText("Change a value to save.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Heart disease: medium from"), { target: { value: "20" } });
    expect(save).toBeDisabled();
    expect(screen.getByText("Enter a reason to save.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Reason for the change/), { target: { value: "Too many mediums" } });
    expect(save).toBeEnabled();
  });

  test("sends only the changed values with the reason and the version it was based on", async () => {
    const props = formProps();
    render(<SettingsForm {...props} />);
    fireEvent.change(screen.getByLabelText("Heart disease: medium from"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText(/hba1c-monitoring/), { target: { value: "120" } });
    fireEvent.change(screen.getByLabelText(/Reason for the change/), { target: { value: "  Audit result  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(props.save).toHaveBeenCalledWith({
      bands: { heart: { mediumFrom: 0.2 } },
      careGapIntervals: { "hba1c-monitoring": 120 },
      reason: "Audit result",
      expectedVersion: 3,
    });
  });

  test("shows the server's reasons when a save is refused, and a typed word is caught before sending", () => {
    const props = formProps({ error: "Validation failed", errors: [{ message: "heart band: highFrom must be at least 0.1 above mediumFrom" }] });
    render(<SettingsForm {...props} />);
    expect(screen.getByText(/highFrom must be at least 0.1 above mediumFrom/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Heart disease: high from"), { target: { value: "high" } });
    fireEvent.change(screen.getByLabelText(/Reason for the change/), { target: { value: "reason" } });
    fireEvent.submit(screen.getByRole("form", { name: "Predictive settings" }));
    expect(props.save).not.toHaveBeenCalled();
  });

  test("announces a saved version", () => {
    render(<SettingsForm {...formProps({ savedVersion: 4 })} />);
    expect(screen.getByText("Saved as version 4")).toBeInTheDocument();
  });
});

describe("SettingsHistory", () => {
  test("lists who, when, why and what changed", () => {
    render(
      <SettingsHistory
        history={[
          {
            version: 2,
            changedAt: "2026-11-24T10:00:00.000Z",
            changedBy: { id: 1, fullName: "Admin One" },
            reason: "Local audit",
            oldValues: { bands: { heart: { mediumFrom: 0.3, highFrom: 0.6 } }, careGapIntervals: {}, followUpWindowDays: 90 },
            newValues: { bands: { heart: { mediumFrom: 0.2, highFrom: 0.6 } }, careGapIntervals: {}, followUpWindowDays: 90 },
          },
        ]}
      />,
    );
    const item = screen.getAllByRole("listitem")[0];
    expect(within(item).getByText("Version 2")).toBeInTheDocument();
    expect(within(item).getByText(/Admin One/)).toBeInTheDocument();
    expect(within(item).getByText("Reason: Local audit")).toBeInTheDocument();
    expect(within(item).getByText("Heart disease bands: medium 30% to 20%, high 60% to 60%")).toBeInTheDocument();
  });

  test("says so when nothing has been changed", () => {
    render(<SettingsHistory history={[]} />);
    expect(screen.getByText(/shipped defaults are in use/)).toBeInTheDocument();
  });
});

const performance = {
  data: {
    scope: "clinic",
    followUpWindowDays: 90,
    caveats: ["Verification bias: people are tested when a doctor already suspects the condition."],
    conditions: [{ key: "diabetes", label: "Type 2 diabetes", supported: true, n: 10, confirmed: 4, notConfirmed: 6, counts: {}, byBand: [], definition: "", metrics: { status: "not_enough_data", message: "Not enough data yet: AUROC needs 50." }, descriptive: { message: "Not enough data yet: rates need 30." } }],
  },
  error: null,
};
const proposal = {
  id: 7,
  condition: "diabetes",
  kind: "intercept",
  intercept: -0.6,
  slope: 1,
  nEvents: 60,
  nNonEvents: 90,
  interval: { intercept: { low: -0.9, high: -0.3, level: 0.95 } },
  apparent: { before: { calibrationIntercept: -0.6, calibrationSlope: 0.9, brier: 0.25 }, after: { calibrationIntercept: 0, calibrationSlope: 0.9, brier: 0.23 } },
  crossValidated: { interceptBefore: -0.6, interceptAfter: 0.02, slopeBefore: 0.9, slopeAfter: 0.9, brierBefore: 0.25, brierAfter: 0.23 },
};
const condition = (over = {}) => ({
  condition: "diabetes",
  supported: true,
  eligibility: { kinds: ["intercept"], reason: "A slope adjustment needs at least 200 patients with a later abnormal result and 200 with none (110 and 130 so far).", counts: { confirmed: 110, notConfirmed: 130 }, requirements: { intercept: 100, intercept_slope: 200 } },
  active: null,
  proposed: null,
  recentlyRetired: [],
  ...over,
});
const recal = (conditions, over = {}) => ({
  status: { data: { conditions }, error: null, isLoading: false },
  busy: null,
  error: null,
  notice: null,
  propose: vi.fn(),
  activate: vi.fn(async () => ({})),
  retire: vi.fn(async () => ({})),
  ...over,
});

describe("CalibrationSection", () => {
  test("shows the performance and the exact reasons when data are insufficient, without a caveats box", () => {
    const r = recal([
      condition({ eligibility: { kinds: [], reason: "A recalibration needs at least 100 patients with a later abnormal result and 100 with none, all with follow-up (4 and 6 so far).", counts: { confirmed: 4, notConfirmed: 6 }, requirements: { intercept: 100, intercept_slope: 200 } } }),
      { condition: "heart", supported: false, reason: "No structured outcome is available for heart disease in the record, so none is assigned and no performance is reported." },
    ]);
    render(<CalibrationSection performance={performance} recalibration={r} />);
    expect(screen.getByText(/Not enough data yet: AUROC needs 50/)).toBeInTheDocument();
    expect(screen.queryByText(/Verification bias/)).not.toBeInTheDocument();
    expect(screen.getByTestId("eligibility-reason")).toHaveTextContent("needs at least 100 patients with a later abnormal result and 100 with none, all with follow-up (4 and 6 so far)");
    expect(screen.getByText(/Needs 100 patients with a later abnormal result and 100 with none for a shift, and 200 of each/)).toBeInTheDocument();
    expect(screen.getByText(/borrowed from the model-validation literature/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Propose an adjustment" })).toBeDisabled();
    expect(screen.getByText(/No structured outcome is available for heart disease/)).toBeInTheDocument();
  });

  test("proposes when the data allow", () => {
    const r = recal([condition()]);
    render(<CalibrationSection performance={performance} recalibration={r} />);
    fireEvent.click(screen.getByRole("button", { name: "Propose an adjustment" }));
    expect(r.propose).toHaveBeenCalledWith("diabetes");
  });

  test("shows a proposal with its apparent and cross-validated numbers and what it means for a score", () => {
    render(<CalibrationSection performance={performance} recalibration={recal([condition({ proposed: proposal })])} />);
    const box = screen.getByTestId("proposal");
    expect(box).toHaveTextContent("fitted on 60 patients with a later abnormal result and 90 with none");
    expect(box).toHaveTextContent("A single later abnormal test is not a diagnosis: ADA requires confirmation and KDIGO requires abnormality for at least 3 months, so these rates overstate true disease.");
    expect(box).toHaveTextContent("-0.6");
    expect(box).toHaveTextContent("95% interval -0.9 to -0.3");
    expect(box).toHaveTextContent("30% would be shown as 19%");
    expect(box).toHaveTextContent("Apparent figures use the patients the adjustment was fitted on");
    expect(within(box).getByRole("columnheader", { name: "After (cross-validated)" })).toBeInTheDocument();
  });

  test("activation asks for confirmation first and does nothing if cancelled", async () => {
    const r = recal([condition({ proposed: proposal })]);
    render(<CalibrationSection performance={performance} recalibration={r} />);
    fireEvent.click(screen.getByRole("button", { name: "Activate…" }));

    const dialog = screen.getByRole("alertdialog", { name: "Activate this adjustment?" });
    expect(dialog).toHaveTextContent("every doctor sees adjusted diabetes scores");
    expect(r.activate).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(r.activate).not.toHaveBeenCalled();
  });

  test("Escape cancels, and confirming activates that proposal", async () => {
    const r = recal([condition({ proposed: proposal })]);
    render(<CalibrationSection performance={performance} recalibration={r} />);
    fireEvent.click(screen.getByRole("button", { name: "Activate…" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Activate…" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Activate" }));
    expect(r.activate).toHaveBeenCalledWith(7);
  });

  test("an active adjustment can be retired after confirming", () => {
    const active = { ...proposal, id: 9, activatedAt: "2026-11-24T00:00:00.000Z" };
    const r = recal([condition({ active })]);
    render(<CalibrationSection performance={performance} recalibration={r} />);
    expect(screen.getByTestId("active-recalibration")).toHaveTextContent("Active: adjustment 9");
    fireEvent.click(screen.getByRole("button", { name: /Retire/ }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Retire" }));
    expect(r.retire).toHaveBeenCalledWith(9);
  });

  test("shows an action error or notice from the server", () => {
    render(<CalibrationSection performance={performance} recalibration={recal([condition()], { error: "This recalibration is already active" })} />);
    expect(screen.getByText("This recalibration is already active")).toBeInTheDocument();
  });
});
