import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { RiskProfileEditor } from "./RiskProfileEditor";
import { PublishedScoresPanel } from "./PublishedScoresPanel";
import { changesFromDraft, describeValue, draftFromProfile } from "./riskProfileFields";

const EMPTY = {
  smokingStatus: null,
  familyHistoryDiabetes: null,
  familyHistoryPrematureCvd: null,
  waistCm: null,
  physicalActivity: null,
  onBpTreatment: null,
  hasDiabetes: null,
};

const profileHook = (over = {}) => ({
  data: { patientId: 1, profile: EMPTY, updatedAt: null, updatedById: null },
  isLoading: false,
  error: null,
  save: vi.fn().mockResolvedValue(true),
  isSaving: false,
  saveError: null,
  ...over,
});

const choose = (label, value) => fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`, "i")), { target: { value } });

describe("risk profile helpers", () => {
  test("a blank profile is blank text, never a default answer", () => {
    expect(Object.values(draftFromProfile(EMPTY)).every((v) => v === "")).toBe(true);
    expect(draftFromProfile({ ...EMPTY, onBpTreatment: false, waistCm: 90 })).toMatchObject({ onBpTreatment: "false", waistCm: "90" });
  });

  test("blank fields are sent as null so they clear, and nothing is defaulted", () => {
    const { changes, errors } = changesFromDraft(draftFromProfile(EMPTY));
    expect(errors).toEqual({});
    expect(Object.values(changes).every((v) => v === null)).toBe(true);
  });

  test("converts text back to typed values", () => {
    const { changes } = changesFromDraft({ ...draftFromProfile(EMPTY), smokingStatus: "CURRENT", onBpTreatment: "false", hasDiabetes: "true", waistCm: "88.5" });
    expect(changes).toMatchObject({ smokingStatus: "CURRENT", onBpTreatment: false, hasDiabetes: true, waistCm: 88.5 });
  });

  test("rejects a waist outside 40 to 200 cm and an unknown choice", () => {
    expect(changesFromDraft({ ...draftFromProfile(EMPTY), waistCm: "39" }).errors.waistCm).toMatch(/between 40 and 200 cm/);
    expect(changesFromDraft({ ...draftFromProfile(EMPTY), waistCm: "abc" }).errors.waistCm).toBeDefined();
    expect(changesFromDraft({ ...draftFromProfile(EMPTY), smokingStatus: "SOMETIMES" }).errors.smokingStatus).toBeDefined();
  });

  test("describes values readably", () => {
    expect(describeValue("physicalActivity", "SEDENTARY")).toBe("No exercise and sedentary work");
    expect(describeValue("hasDiabetes", false)).toBe("No");
    expect(describeValue("waistCm", 90)).toBe("90 cm");
    expect(describeValue("sex", "MALE")).toBe("male");
  });
});

describe("RiskProfileEditor", () => {
  test("renders nothing without a profile hook", () => {
    const { container } = render(<RiskProfileEditor profile={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  test("every field is labelled, says what it is used for, and starts as not recorded", () => {
    render(<RiskProfileEditor profile={profileHook()} />);
    for (const label of ["Smoking", "Parents with diabetes", "Family history of early heart disease", "Waist circumference", "Physical activity", "Taking blood pressure medicine", "Known diabetes"]) {
      expect(screen.getByLabelText(new RegExp(`^${label}`, "i"))).toBeInTheDocument();
    }
    expect(screen.getByLabelText(/^Smoking/)).toHaveValue("");
    expect(screen.getByText(/Indian Diabetes Risk Score \(0, 10, 20 or 30 points\)/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing recorded yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save risk profile" })).toBeDisabled();
  });

  test("shows the stored values and when they were saved", () => {
    const stored = { ...EMPTY, smokingStatus: "FORMER", waistCm: 94, onBpTreatment: false };
    render(<RiskProfileEditor profile={profileHook({ data: { patientId: 1, profile: stored, updatedAt: "2026-11-01T10:00:00Z", updatedById: 3 } })} />);
    expect(screen.getByLabelText(/^Smoking/)).toHaveValue("FORMER");
    expect(screen.getByLabelText(/^Waist/)).toHaveValue(94);
    expect(screen.getByLabelText(/^Taking blood pressure/)).toHaveValue("false");
    expect(screen.getByText(/Last saved 01 Nov 2026/)).toBeInTheDocument();
  });

  test("saves the edited values, with untouched fields as null, and confirms", async () => {
    const hook = profileHook();
    render(<RiskProfileEditor profile={hook} />);
    choose("Smoking", "CURRENT");
    choose("Waist", "102");
    choose("Physical activity", "SEDENTARY");
    choose("Known diabetes", "false");
    fireEvent.click(screen.getByRole("button", { name: "Save risk profile" }));

    await waitFor(() => expect(hook.save).toHaveBeenCalledTimes(1));
    expect(hook.save).toHaveBeenCalledWith({
      smokingStatus: "CURRENT",
      familyHistoryDiabetes: null,
      familyHistoryPrematureCvd: null,
      waistCm: 102,
      physicalActivity: "SEDENTARY",
      onBpTreatment: null,
      hasDiabetes: false,
      familyHistoryDiabetesDegree: null,
      everOnBpMedication: null,
      everHighGlucose: null,
      activeThirtyMinDaily: null,
      fruitVegDaily: null,
    });
    expect(await screen.findByText(/Saved\. The published scores below have been updated/)).toBeInTheDocument();
  });

  test("an out-of-range waist is explained next to the field and nothing is saved", () => {
    const hook = profileHook();
    render(<RiskProfileEditor profile={hook} />);
    choose("Waist", "250");
    fireEvent.click(screen.getByRole("button", { name: "Save risk profile" }));

    const waist = screen.getByLabelText(/^Waist/);
    expect(waist).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent(/between 40 and 200 cm/);
    expect(hook.save).not.toHaveBeenCalled();
  });

  test("a failed save keeps the form and shows the server's message", async () => {
    const hook = profileHook({ save: vi.fn().mockResolvedValue(false), saveError: "The risk profile could not be saved" });
    render(<RiskProfileEditor profile={hook} />);
    choose("Smoking", "NEVER");
    fireEvent.click(screen.getByRole("button", { name: "Save risk profile" }));
    await waitFor(() => expect(hook.save).toHaveBeenCalled());
    expect(screen.getByRole("alert")).toHaveTextContent("could not be saved");
    expect(screen.queryByText(/Saved\. Run/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Smoking/)).toHaveValue("NEVER");
  });

  test("disables the button while saving and shows load errors", () => {
    const { rerender } = render(<RiskProfileEditor profile={profileHook({ isSaving: true })} />);
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    rerender(<RiskProfileEditor profile={profileHook({ data: null, error: "Patient not found" })} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Patient not found");
  });
});

const baseScore = { unit: "points of 100", category: null, level: null, inputsUsed: [], missingInputs: [], notes: [], details: null, source: "Source X", limits: "Limits text X" };

describe("PublishedScoresPanel", () => {
  test("renders nothing when the assessment has no published scores", () => {
    const { container } = render(<PublishedScoresPanel scores={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  test("a calculated score shows its value, band, inputs and source, and no limits paragraph", () => {
    const score = {
      ...baseScore,
      id: "idrs",
      name: "Indian Diabetes Risk Score (IDRS)",
      status: "ok",
      value: 70,
      category: "High risk (60 or more)",
      level: "high",
      inputsUsed: [
        { name: "age", value: 55 },
        { name: "waistCm", value: 100 },
        { name: "physicalActivity", value: "SEDENTARY" },
      ],
    };
    render(<PublishedScoresPanel scores={[score]} />);
    const card = screen.getByRole("article", { name: "Indian Diabetes Risk Score (IDRS)" });
    expect(within(card).getByText("70")).toBeInTheDocument();
    expect(within(card).getByText("High risk (60 or more)")).toBeInTheDocument();
    expect(within(card).getByText(/Age 55 years, Waist 100 cm, Activity No exercise and sedentary work/)).toBeInTheDocument();
    expect(within(card).queryByText(/Limits text X/)).not.toBeInTheDocument();
    expect(within(card).queryByText(/Limits:/)).not.toBeInTheDocument();
    expect(within(card).getByText(/Source X/)).toBeInTheDocument();
  });

  test("missing inputs are listed with where to add them, and no value is shown", () => {
    const score = {
      ...baseScore,
      id: "kfre",
      name: "Kidney Failure Risk Equation (4-variable)",
      status: "insufficient_data",
      value: null,
      missingInputs: [{ name: "uacr", label: "Urine albumin-to-creatinine ratio", where: "Add a UACR lab result (mg/g)" }],
    };
    render(<PublishedScoresPanel scores={[score]} />);
    const card = screen.getByRole("article", { name: /Kidney Failure Risk/ });
    expect(within(card).getByText(/Not calculated/)).toBeInTheDocument();
    expect(within(card).getByText(/Urine albumin-to-creatinine ratio/)).toBeInTheDocument();
    expect(within(card).getByText(/Add a UACR lab result/)).toBeInTheDocument();
    expect(within(card).queryByText(/%/)).not.toBeInTheDocument();
  });

  test("a not-applicable score says why", () => {
    const score = { ...baseScore, id: "idrs", name: "IDRS", status: "not_applicable", value: null, reason: "The patient has known diabetes." };
    render(<PublishedScoresPanel scores={[score]} />);
    expect(screen.getByText(/Not applicable\./)).toBeInTheDocument();
    expect(screen.getByText(/known diabetes/)).toBeInTheDocument();
  });

  test("the kidney score shows 2- and 5-year risk and its notes", () => {
    const score = {
      ...baseScore,
      id: "kfre",
      name: "KFRE",
      unit: "% 5-year kidney failure risk",
      status: "ok",
      value: 23.7,
      category: "High 5-year risk (15% or more)",
      level: "high",
      details: { egfr: 28.7, twoYearPercent: 6.7, fiveYearPercent: 23.7 },
      notes: ["A note for the doctor"],
    };
    render(<PublishedScoresPanel scores={[score]} />);
    expect(screen.getByText(/6\.7% in 2 years, 23\.7% in 5 years \(eGFR 28\.7\)/)).toBeInTheDocument();
    expect(screen.getByText("A note for the doctor")).toBeInTheDocument();
  });
});
