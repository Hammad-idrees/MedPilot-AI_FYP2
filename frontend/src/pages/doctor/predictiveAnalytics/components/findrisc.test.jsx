import { render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { RiskProfileEditor } from "./RiskProfileEditor";
import { PublishedScoresPanel } from "./PublishedScoresPanel";
import { changesFromDraft, describeValue, draftFromProfile } from "./riskProfileFields";

const FINDRISC_KEYS = ["familyHistoryDiabetesDegree", "everOnBpMedication", "everHighGlucose", "activeThirtyMinDaily", "fruitVegDaily"];

const BLANK = {
  smokingStatus: null,
  familyHistoryDiabetes: null,
  familyHistoryPrematureCvd: null,
  waistCm: null,
  physicalActivity: null,
  onBpTreatment: null,
  hasDiabetes: null,
  ...Object.fromEntries(FINDRISC_KEYS.map((k) => [k, null])),
};

const okScore = {
  id: "findrisc",
  name: "10-year type 2 diabetes risk (FINDRISC)",
  status: "ok",
  value: 17,
  unit: "points of 26",
  category: "High (15 to 20)",
  level: "high",
  inputsUsed: [
    { name: "age", value: 60 },
    { name: "everHighGlucose", value: true },
    { name: "familyHistoryDiabetesDegree", value: "SECOND_DEGREE" },
  ],
  missingInputs: [],
  source: "FINDRISC, Lindström and Tuomilehto, Diabetes Care 2003",
  limits: "A forecast, not a diagnosis. The percentages are the Finnish published estimates and may over-state risk outside Finland.",
  notes: [],
  details: { points: { age: 3 }, tenYearRiskPercent: 33, riskBasis: "Finnish published estimate" },
  inputDates: {},
};

describe("FINDRISC profile answers", () => {
  test("the five answers start blank and are sent as null when blank, never defaulted", () => {
    const draft = draftFromProfile(BLANK);
    FINDRISC_KEYS.forEach((k) => expect(draft[k]).toBe(""));
    const { changes, errors } = changesFromDraft(draft);
    expect(errors).toEqual({});
    FINDRISC_KEYS.forEach((k) => expect(changes[k]).toBeNull());
  });

  test("yes, no and the relative choice convert to typed values, and 'no' is kept as false", () => {
    const { changes } = changesFromDraft({
      ...draftFromProfile(BLANK),
      everHighGlucose: "true",
      activeThirtyMinDaily: "false",
      fruitVegDaily: "false",
      everOnBpMedication: "false",
      familyHistoryDiabetesDegree: "FIRST_DEGREE",
    });
    expect(changes).toMatchObject({ everHighGlucose: true, activeThirtyMinDaily: false, fruitVegDaily: false, everOnBpMedication: false, familyHistoryDiabetesDegree: "FIRST_DEGREE" });
  });

  test("an unknown relative choice is rejected", () => {
    expect(changesFromDraft({ ...draftFromProfile(BLANK), familyHistoryDiabetesDegree: "COUSIN" }).errors.familyHistoryDiabetesDegree).toBeDefined();
  });

  test("values read back in words", () => {
    expect(describeValue("everHighGlucose", true)).toBe("Yes");
    expect(describeValue("activeThirtyMinDaily", false)).toBe("No");
    expect(describeValue("familyHistoryDiabetesDegree", "SECOND_DEGREE")).toMatch(/grandparent|second/i);
  });

  test("the editor shows a control for each answer and says FINDRISC uses it", () => {
    render(
      <RiskProfileEditor
        profile={{ data: { patientId: 1, profile: BLANK, updatedAt: null, updatedById: null }, isLoading: false, error: null, save: vi.fn(), isSaving: false, saveError: null }}
      />,
    );
    expect(screen.getByLabelText(/relatives with diabetes/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/ever taken regular blood pressure medicine/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/ever found to have high blood glucose/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/30 minutes of physical activity every day/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/vegetables, fruit or berries every day/i)).toBeInTheDocument();
    expect(screen.getAllByText(/FINDRISC/).length).toBeGreaterThan(0);
  });
});

describe("FINDRISC score card", () => {
  test("shows the points, the band and the Finnish 10-year estimate, without a limits paragraph or an upper-estimate warning", () => {
    render(<PublishedScoresPanel scores={[okScore]} />);
    const card = screen.getByRole("article", { name: /FINDRISC/ });
    expect(within(card).getByText("17")).toBeInTheDocument();
    expect(within(card).getByText(/High \(15 to 20\)/)).toBeInTheDocument();
    expect(within(card).getByText(/33%/)).toBeInTheDocument();
    expect(within(card).getByText(/\(Finnish published estimate\)/)).toBeInTheDocument();
    expect(within(card).queryByText(/over-state risk/)).not.toBeInTheDocument();
    expect(within(card).queryByText(/upper estimate/)).not.toBeInTheDocument();
    expect(within(card).queryByText(/Limits:/)).not.toBeInTheDocument();
  });

  test("the inputs it used read in words, not codes", () => {
    render(<PublishedScoresPanel scores={[okScore]} />);
    const card = screen.getByRole("article", { name: /FINDRISC/ });
    expect(within(card).getByText(/Ever high glucose Yes/i)).toBeInTheDocument();
    expect(within(card).queryByText(/SECOND_DEGREE/)).toBeNull();
  });

  test("a score with missing answers shows no number and lists what is missing", () => {
    const missing = {
      ...okScore,
      status: "insufficient_data",
      value: null,
      level: null,
      category: null,
      details: null,
      missingInputs: [{ name: "bmi", label: "Body mass index", where: "Record weight in vitals and height on the patient record" }],
    };
    render(<PublishedScoresPanel scores={[missing]} />);
    const card = screen.getByRole("article", { name: /FINDRISC/ });
    expect(within(card).getByText(/Not calculated/)).toBeInTheDocument();
    expect(within(card).getByText(/Body mass index/)).toBeInTheDocument();
    expect(within(card).queryByText(/%/)).toBeNull();
  });
});
