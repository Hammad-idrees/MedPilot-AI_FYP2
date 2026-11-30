import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
vi.mock("../../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t", user: { fullName: "Dr A" } }) }));
vi.mock("../../../../features/medicationSafety/services/medicationSafetyService", () => ({ getDrugLabel: vi.fn() }));

import { Step2_SafetyCheck } from "./Step2_SafetyCheck";
import { Step3_DosagePreview } from "./Step3_DosagePreview";

const critical = { id: "interaction:warfarin+aspirin", severity: "critical", message: "Warfarin + Aspirin - major bleeding risk." };
const warning = { id: "dose:ibuprofen:high", severity: "warning", message: "Ibuprofen 600 mg exceeds the maximum." };

const makeResult = ({ interactions = [], doseFlags = [], dosing = [] } = {}) => {
  const flags = [...interactions, ...doseFlags];
  const count = (severity) => flags.filter((f) => f.severity === severity).length;
  return {
    interactions,
    allergyFlags: [],
    contraindications: [],
    duplicates: [],
    doseFlags,
    dosing,
    renal: { crcl: 26.8, source: "lab", creatinineMgDl: 2.5, asOf: "2026-09-20", stale: false },
    flags,
    summary: { total: flags.length, critical: count("critical"), warning: count("warning"), info: 0, safe: flags.length === 0 },
  };
};

const idle = { result: null, isLoading: false, error: null };

describe("Step 2: safety check", () => {
  const renderStep = (props = {}) => {
    const handlers = { onRun: vi.fn(), onOverride: vi.fn(), onBack: vi.fn(), onNext: vi.fn() };
    render(
      <Step2_SafetyCheck
        prescription={[{ id: "1", drugName: "Aspirin", dose: "75 mg" }]}
        existingMeds={[]}
        safety={{ ...idle, result: makeResult({ interactions: [critical], doseFlags: [warning] }) }}
        overrides={{}}
        {...handlers}
        {...props}
      />,
    );
    return handlers;
  };

  test("asks the server to run the check when it opens", () => {
    const { onRun } = renderStep();
    expect(onRun).toHaveBeenCalledTimes(1);
  });

  test("shows a spinner while the check runs and nothing else", () => {
    renderStep({ safety: { ...idle, isLoading: true } });
    expect(screen.getByText("Running Safety Analysis…")).toBeInTheDocument();
    expect(screen.queryByText(/Continue to Dosage Review/)).not.toBeInTheDocument();
  });

  test("blocks Continue until every critical flag is acknowledged", () => {
    renderStep();
    expect(screen.getByRole("button", { name: /Acknowledge all critical flags to continue/ })).toBeDisabled();
  });

  test("a warning alone does not block Continue", () => {
    renderStep({ safety: { ...idle, result: makeResult({ doseFlags: [warning] }) } });
    expect(screen.getByRole("button", { name: /Continue to Dosage Review/ })).toBeEnabled();
  });

  test("acknowledging by flag id unblocks Continue", () => {
    renderStep({ overrides: { [critical.id]: "INR monitored weekly" } });
    expect(screen.getByRole("button", { name: /Continue to Dosage Review/ })).toBeEnabled();
  });

  test("requires a reason of at least five characters, and reports it under the flag id", () => {
    const { onOverride } = renderStep();
    fireEvent.click(screen.getAllByRole("button", { name: "Override" })[0]);
    const reason = screen.getByPlaceholderText(/State clinical reason/);
    const confirm = screen.getByRole("button", { name: "Confirm" });

    fireEvent.change(reason, { target: { value: "ok" } });
    expect(confirm).toBeDisabled();

    fireEvent.change(reason, { target: { value: "  Benefit outweighs risk  " } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(onOverride).toHaveBeenCalledWith(critical.id, "Benefit outweighs risk");
  });

  test("does not show a result that was computed for earlier inputs", () => {
    renderStep({ safety: { ...idle, stale: true, result: makeResult({ interactions: [critical] }) } });
    expect(screen.getByText("Running Safety Analysis…")).toBeInTheDocument();
    expect(screen.queryByText(critical.message)).not.toBeInTheDocument();
  });

  test("explains a failed check and lets the doctor retry", () => {
    const { onRun } = renderStep({ safety: { ...idle, error: new Error("Network down") } });
    expect(screen.getByText("Network down")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRun).toHaveBeenCalledTimes(2);
  });

  test("tells the doctor when no renal function was available", () => {
    const result = { ...makeResult(), renal: { crcl: null, source: "unavailable" } };
    renderStep({ safety: { ...idle, result } });
    expect(screen.getByText(/No creatinine clearance available/)).toBeInTheDocument();
  });

  test("flags a creatinine older than 90 days", () => {
    const result = { ...makeResult(), renal: { crcl: 40, source: "lab", creatinineMgDl: 1.6, asOf: "2026-01-01", stale: true } };
    renderStep({ safety: { ...idle, result } });
    expect(screen.getByText(/more than 90 days old/)).toBeInTheDocument();
  });
});

describe("Step 3: dosage review", () => {
  const item = { id: "d1", drugName: "Ibuprofen", dose: "600 mg", route: "Oral", frequency: "Twice daily", duration: "5 days" };
  const dosingRow = {
    id: "dose:ibuprofen",
    index: 0,
    drugName: "Ibuprofen",
    unit: "mg",
    status: "high",
    recommended: { min: 200, max: 400 },
    note: "Avoid if GFR < 30.",
    renalAdjusted: false,
  };

  const renderStep = ({ result, overrides = {}, adjustments = {} } = {}) => {
    const handlers = { onAdjust: vi.fn(), onRun: vi.fn(), onRenalInputs: vi.fn(), onBack: vi.fn(), onNext: vi.fn() };
    render(
      <Step3_DosagePreview
        prescription={[item]}
        patient={{ dateOfBirth: "1955-01-01", weight: 70 }}
        adjustments={adjustments}
        overrides={overrides}
        safety={{ ...idle, result }}
        renalInputs={{ gfr: "", hepaticStatus: "Normal" }}
        {...handlers}
      />,
    );
    return handlers;
  };

  test("shows the server's recommended range and offers to apply the suggestion", () => {
    const { onAdjust } = renderStep({ result: makeResult({ dosing: [dosingRow], doseFlags: [warning] }) });
    expect(screen.getByText("200–400 mg")).toBeInTheDocument();
    expect(screen.getByText("Above max")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Suggested: 400 mg/ }));
    expect(onAdjust).toHaveBeenCalledWith("d1", "400 mg");
  });

  test("for a patient under 18 the adult range is labelled as such and no adult dose is suggested", () => {
    const childRow = { ...dosingRow, status: "adult-only", ageNote: "Adult range, shown for reference only: this patient is under 18, so it is not a check of a child's dose." };
    renderStep({ result: makeResult({ dosing: [childRow] }) });
    expect(screen.getByText("Adult range only")).toBeInTheDocument();
    expect(screen.getByTestId("age-note")).toHaveTextContent("under 18");
    expect(screen.queryByRole("button", { name: /Suggested:/ })).not.toBeInTheDocument();
  });

  test("a child's dose above the adult maximum is still shown as above it, with no suggestion to apply the adult maximum", () => {
    const childHigh = { ...dosingRow, status: "high", ageNote: "Adult range, shown for reference only: this patient is under 18, so it is not a check of a child's dose." };
    renderStep({ result: makeResult({ dosing: [childHigh], doseFlags: [warning] }) });
    expect(screen.getByText("Above max")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Suggested:/ })).not.toBeInTheDocument();
  });

  test("a dose inside the adult range but too high per kg is shown as above the per-kg maximum, not as within range", () => {
    const row = {
      ...dosingRow, id: "dose:rifampicin", drugName: "Rifampicin", status: "ok", worstStatus: "high",
      recommended: { min: 450, max: 600 },
      perKg: { mgPerKgDaily: 15, min: 8, max: 12, status: "high", weightKg: 40 },
    };
    renderStep({ result: makeResult({ dosing: [row] }) });
    expect(screen.getByText("Above per-kg max")).toBeInTheDocument();
    expect(screen.queryByText("Within range")).not.toBeInTheDocument();
    expect(screen.getByTestId("per-kg").className).toMatch(/red/);
  });

  test("no adult-range suggestion is offered for a drug dosed by weight, so it cannot push the dose over the per-kg maximum", () => {
    const low = {
      ...dosingRow, id: "dose:rifampicin", drugName: "Rifampicin", status: "low", recommended: { min: 450, max: 600 },
      perKg: { mgPerKgDaily: 8.6, min: 8, max: 12, status: "ok", weightKg: 35 },
    };
    renderStep({ result: makeResult({ dosing: [low] }) });
    expect(screen.queryByRole("button", { name: /Suggested:/ })).not.toBeInTheDocument();
    // also when the per-kg result could not be worked out (no weight)
    const noWeight = { ...low, perKg: null };
    renderStep({ result: makeResult({ dosing: [noWeight] }) });
    expect(screen.queryByRole("button", { name: /Suggested:/ })).not.toBeInTheDocument();
  });

  test("the range heading says it is an adult range for a patient under 18", () => {
    const childRow = { ...dosingRow, status: "adult-only", ageNote: "Adult range, shown for reference only: this patient is under 18, so it is not a check of a child's dose." };
    renderStep({ result: makeResult({ dosing: [childRow] }) });
    expect(screen.getByText("Adult Range (reference)")).toBeInTheDocument();
    expect(screen.queryByText("Recommended Range")).not.toBeInTheDocument();
  });

  test("a weight-based drug shows its dose per kg next to the range", () => {
    const perKgRow = {
      ...dosingRow,
      id: "dose:rifampicin",
      drugName: "Rifampicin",
      status: "ok",
      recommended: { min: 450, max: 600 },
      perKg: { mgPerKgDaily: 15, min: 8, max: 12, status: "high", weightKg: 40 },
    };
    renderStep({ result: makeResult({ dosing: [perKgRow] }) });
    expect(screen.getByTestId("per-kg")).toHaveTextContent("About 15 mg/kg a day for 40 kg (usual adult range 8–12 mg/kg a day)");
  });

  test("uses the lab-derived clearance as the placeholder", () => {
    renderStep({ result: makeResult({ dosing: [dosingRow] }) });
    expect(screen.getByPlaceholderText("26.8 (from labs)")).toBeInTheDocument();
  });

  test("a critical flag raised by a dose change blocks Generate until acknowledged", () => {
    const newCritical = { id: "dose:ibuprofen:high", severity: "critical", message: "Ibuprofen 1000 mg exceeds the maximum." };
    renderStep({ result: makeResult({ dosing: [dosingRow], doseFlags: [newCritical] }) });

    expect(screen.getByRole("button", { name: "Generate Prescription" })).toBeDisabled();
    expect(screen.getByText(/1 critical flag is not acknowledged/)).toBeInTheDocument();
  });

  test("Generate is enabled once that flag has a reason", () => {
    const newCritical = { id: "dose:ibuprofen:high", severity: "critical", message: "x" };
    renderStep({ result: makeResult({ dosing: [dosingRow], doseFlags: [newCritical] }), overrides: { [newCritical.id]: "Short course, renal function stable" } });
    expect(screen.getByRole("button", { name: "Generate Prescription" })).toBeEnabled();
  });

  test("Generate is disabled while the result is out of date, even with nothing critical", () => {
    const handlers = { onAdjust: vi.fn(), onRun: vi.fn(), onRenalInputs: vi.fn(), onBack: vi.fn(), onNext: vi.fn() };
    render(
      <Step3_DosagePreview
        prescription={[item]}
        patient={{ dateOfBirth: "1955-01-01", weight: 70 }}
        adjustments={{}}
        overrides={{}}
        safety={{ ...idle, stale: true, result: makeResult({ dosing: [dosingRow] }) }}
        renalInputs={{ gfr: "", hepaticStatus: "Normal", isPregnant: false }}
        {...handlers}
      />,
    );
    expect(screen.getByRole("button", { name: "Generate Prescription" })).toBeDisabled();
  });

  test("offers a pregnancy checkbox for female patients and reports the change", () => {
    const onRenalInputs = vi.fn();
    render(
      <Step3_DosagePreview
        prescription={[item]}
        patient={{ dateOfBirth: "1995-01-01", weight: 60, gender: "FEMALE" }}
        adjustments={{}}
        overrides={{}}
        safety={{ ...idle, result: makeResult({ dosing: [dosingRow] }) }}
        renalInputs={{ gfr: "", hepaticStatus: "Normal", isPregnant: false }}
        onAdjust={vi.fn()}
        onRun={vi.fn()}
        onRenalInputs={onRenalInputs}
        onBack={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText(/Patient is pregnant/));
    expect(onRenalInputs).toHaveBeenCalledWith({ gfr: "", hepaticStatus: "Normal", isPregnant: true });
  });

  test("male patients are not asked about pregnancy", () => {
    renderStep({ result: makeResult({ dosing: [dosingRow] }) });
    expect(screen.queryByLabelText(/Patient is pregnant/)).not.toBeInTheDocument();
  });

  test("Generate stays disabled until a result has loaded", () => {
    renderStep({ result: null });
    expect(screen.getByRole("button", { name: "Generate Prescription" })).toBeDisabled();
  });

  test("drugs with no reference data say so", () => {
    renderStep({ result: makeResult() });
    expect(screen.getByText("No reference data available")).toBeInTheDocument();
  });
});

describe("Step 2: drugs the knowledge base does not know", () => {
  const withUnrecognised = (names, extra = {}) => {
    const result = makeResult(extra);
    return { ...result, unrecognised: names, summary: { ...result.summary, unrecognised: names, safe: result.summary.total === 0 && names.length === 0 } };
  };
  const show = (result) =>
    render(
      <Step2_SafetyCheck
        prescription={[{ id: "1", drugName: "Zzzfakedrugol", dose: "10 mg" }]}
        existingMeds={[]}
        safety={{ result, isLoading: false, error: null }}
        overrides={{}}
        onRun={vi.fn()}
        onOverride={vi.fn()}
        onBack={vi.fn()}
        onNext={vi.fn()}
      />,
    );

  test("an unknown drug with no flags is not called safe, and is named as not checked", () => {
    show(withUnrecognised(["zzzfakedrugol"]));
    expect(screen.getByText("Not Fully Checked")).toBeInTheDocument();
    expect(screen.queryByText("No Safety Issues Found")).toBeNull();
    expect(screen.queryByText(/appears safe/)).toBeNull();
    expect(screen.getByTestId("unrecognised-drugs")).toHaveTextContent("Not checked: zzzfakedrugol");
    expect(screen.getByTestId("unrecognised-drugs")).toHaveTextContent(/no interaction, allergy, contraindication or dose check was possible/);
  });

  test("several unknown drugs are all listed, in the plural", () => {
    show(withUnrecognised(["alpha", "beta"]));
    expect(screen.getByTestId("unrecognised-drugs")).toHaveTextContent("Not checked: alpha, beta");
    expect(screen.getByTestId("unrecognised-drugs")).toHaveTextContent("These drugs are not in the safety knowledge base");
  });

  test("known drugs with no flags still get the green all-clear", () => {
    show(withUnrecognised([]));
    expect(screen.getByText("No Safety Issues Found")).toBeInTheDocument();
    expect(screen.queryByTestId("unrecognised-drugs")).toBeNull();
  });

  test("a dose that was not checked, an interaction that was not checked and an unknown current medicine are named, and the page is not green", () => {
    const base = makeResult();
    show({
      ...base,
      summary: {
        ...base.summary,
        safe: false,
        unrecognised: [],
        unrecognisedExisting: ["xyzcurrent"],
        doseUnchecked: [{ drug: "Methotrexate", reason: "no reference dose range for this drug" }],
        interactionUnchecked: [{ drug: "Rivaroxaban" }],
      },
    });
    expect(screen.getByText("Not Fully Checked")).toBeInTheDocument();
    expect(screen.queryByText("No Safety Issues Found")).toBeNull();
    expect(screen.getByTestId("dose-unchecked")).toHaveTextContent("Dose not checked: Methotrexate (no reference dose range for this drug)");
    expect(screen.getByTestId("interaction-unchecked")).toHaveTextContent("Interactions not checked for: Rivaroxaban");
    expect(screen.getByTestId("unrecognised-existing")).toHaveTextContent("xyzcurrent");
  });

  test("a result the server did not confirm as safe is never shown as all clear, even with nothing listed", () => {
    const base = makeResult();
    show({ ...base, summary: { ...base.summary, safe: false, unrecognised: [] } });
    expect(screen.getByText("Not Fully Checked")).toBeInTheDocument();
    expect(screen.getByText(/could not confirm that every check was made/)).toBeInTheDocument();
  });

  test("an unknown drug next to a critical flag keeps the critical banner and still lists the unchecked drug", () => {
    show(withUnrecognised(["zzzfakedrugol"], { interactions: [critical] }));
    expect(screen.getByText(/1 Critical Flag/)).toBeInTheDocument();
    expect(screen.getByTestId("unrecognised-drugs")).toBeInTheDocument();
  });

  test("an older response without the field behaves as before", () => {
    show(makeResult());
    expect(screen.getByText("No Safety Issues Found")).toBeInTheDocument();
  });
});
