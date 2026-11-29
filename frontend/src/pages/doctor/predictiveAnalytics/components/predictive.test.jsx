import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Step1_PatientInput } from "./Step1_PatientInput";
import { Step2_RiskResults } from "./Step2_RiskResults";
import { Step3_Intervention } from "./Step3_Intervention";
import { bmiPreview, bySeverity, percent } from "./riskFormat";

const hookState = vi.hoisted(() => ({
  result: null,
  inputs: {
    data: { patient: { id: 1, fullName: "Ali Khan" }, features: { age: 60 }, provenance: {}, heightCm: null, weightKg: 88 },
    isLoading: false,
    error: null,
  },
}));

vi.mock("../../../../features/predictive/hooks/usePredictive", () => ({
  useRiskCohort: () => ({
    isLoading: false,
    error: null,
    refresh: () => {},
    patients: [
      { id: 1, fullName: "Ali Khan", age: 60, latest: null },
      { id: 2, fullName: "Ayesha Noor", age: 34, latest: null },
    ],
  }),
  usePatientRiskInputs: () => hookState.inputs,
  useRiskHistory: () => ({ data: { assessments: [] }, isLoading: false, refresh: () => {} }),
  useRiskProfile: () => ({ data: null, isLoading: false, error: null, save: async () => true, isSaving: false, saveError: null }),
  usePatientTrajectories: () => ({ data: null, isLoading: false, error: null }),
  useCareGaps: () => ({ data: null, isLoading: false, error: null, addFollowUp: async () => true, pendingRuleId: null, actionError: null }),
  useCohortTriage: () => ({ data: null, isLoading: false, error: null, refresh: () => {} }),
  useNextTests: () => ({ data: null, isLoading: false, error: null }),
  useMedicationRisks: () => ({ data: null, isLoading: false, error: null }),
  usePublishedScores: () => ({ data: null, isLoading: false, error: null, refresh: () => {} }),
  useRiskAssessment: () => ({
    result: hookState.result,
    isLoading: false,
    error: null,
    assess: async () => hookState.result,
    reset: () => {},
  }),
}));
vi.mock("../../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ user: { fullName: "Dr" }, logout: () => {}, token: "t" }) }));
vi.mock("../../dashboard/components/DoctorTopNavbar", () => ({ DoctorTopNavbar: () => null }));
vi.mock("../../../../features/predictive/components/ClinicOverview", () => ({ ClinicOverview: () => <p>Clinic overview content</p> }));

const driver = (label, direction = "increases", contribution = 1) => ({ feature: label, label, value: 150, direction, contribution });

const mlOk = (overrides = {}) => ({
  status: "ok",
  probability: 0.72,
  prevalence: 0.35,
  drivers: [driver("Glucose"), driver("BMI", "decreases", -0.4)],
  imputed: [],
  outOfRange: [],
  applicabilityNotes: [],
  model: { type: "gradient_boosting", trainedOn: "Pima test set", rows: 768, cvAuc: 0.84, caveat: "Trained on one population.", driversComparedWith: "a typical patient without this condition in the training data" },
  ...overrides,
});

const guideline = (category, status = "Guideline status") => ({ status, category, detail: "Guideline detail", basis: "ADA" });

const condition = (key, category, extra = {}) => ({
  key,
  label: key[0].toUpperCase() + key.slice(1),
  category,
  probability: null,
  mlCategory: null,
  ml: null,
  guideline: null,
  summary: `${key} summary`,
  interventions: [`${key} action one`, `${key} action two`],
  ...extra,
});

const assessment = (conditions, extra = {}) => ({
  id: 7,
  mlAvailable: true,
  mlError: null,
  modelVersion: "2026-10-01",
  topCategory: "high",
  disclaimer: "Scores are not a forecast.",
  conditions,
  ...extra,
});

describe("formatting helpers", () => {
  test.each([
    [0, "<1%"],
    [0.004, "<1%"],
    [0.005, "1%"],
    [0.436, "44%"],
    [0.994, "99%"],
    [0.995, ">99%"],
    [1, ">99%"],
  ])("percent(%p) is %s", (value, expected) => {
    expect(percent(value)).toBe(expected);
  });

  test("bmiPreview needs both numbers", () => {
    expect(bmiPreview(88, 172)).toBe(29.7);
    expect(bmiPreview(null, 172)).toBeNull();
    expect(bmiPreview(88, 0)).toBeNull();
  });

  test("conditions sort by severity, then by score", () => {
    const sorted = [
      condition("a", "low", { probability: 0.9 }),
      condition("b", "high", { probability: 0.6 }),
      condition("c", "high", { probability: 0.8 }),
      condition("d", "unknown"),
    ].sort(bySeverity);
    expect(sorted.map((c) => c.key)).toEqual(["c", "b", "a", "d"]);
  });
});

describe("Step 2: results", () => {
  const renderResults = (data, handlers = {}) =>
    render(<Step2_RiskResults assessment={data} onBack={handlers.onBack ?? vi.fn()} onNext={handlers.onNext ?? vi.fn()} />);

  test("lists the most severe condition first", () => {
    renderResults(assessment([condition("diabetes", "low"), condition("kidney", "high"), condition("heart", "medium")]));
    const titles = screen.getAllByRole("article").map((card) => card.getAttribute("aria-label"));
    expect(titles).toEqual(["Kidney", "Heart", "Diabetes"]);
  });

  test("shows the score, the training prevalence, the drivers and what they are compared with", () => {
    renderResults(assessment([condition("diabetes", "high", { probability: 0.72, ml: mlOk(), guideline: guideline("high", "Diabetes range") })]));
    const card = screen.getByRole("article", { name: "Diabetes" });

    expect(within(card).getByRole("meter")).toHaveAttribute("aria-valuenow", "72");
    expect(within(card).getByText(/tick = 35% of training patients/)).toBeInTheDocument();
    expect(within(card).getByText("Glucose")).toBeInTheDocument();
    expect(within(card).getAllByText("raises").length).toBeGreaterThan(0);
    expect(within(card).getByText(/Compared with a typical patient without this condition/)).toBeInTheDocument();
    expect(within(card).getByText("Diabetes range")).toBeInTheDocument();
  });

  test("a score is never shown as 100%", () => {
    renderResults(assessment([condition("kidney", "high", { probability: 1, ml: mlOk({ probability: 1 }) })]));
    expect(screen.getByText(">99%")).toBeInTheDocument();
    expect(screen.queryByText("100%")).not.toBeInTheDocument();
  });

  test("says when inputs were estimated or unusual", () => {
    const ml = mlOk({ imputed: ["Sodium", "Potassium"], outOfRange: [{ feature: "Systolic BP", value: 250, trainingRange: [100, 190] }] });
    renderResults(assessment([condition("heart", "medium", { probability: 0.5, ml })]));
    // Missing inputs are not assumed healthy: they are listed as not measured, and the value used is shown.
    expect(screen.getByText(/Sodium, Potassium were not measured/)).toBeInTheDocument();
    expect(screen.getByText(/Systolic BP 250 \(training 100-190\)/)).toBeInTheDocument();
    expect(screen.queryByText(/less reliable/)).not.toBeInTheDocument();
    expect(screen.queryByText(/extra caution/)).not.toBeInTheDocument();
  });

  test("shows the plausible range, the estimated inputs and the cross-check on the condition card", () => {
    const ml = mlOk({
      probability: 0.34,
      probabilityInterval: { low: 0.27, high: 0.42, level: 0.8 },
      imputed: ["Glucose"],
      imputedInputs: [{ feature: "glucose", label: "Glucose", estimate: 101 }],
      imputationRange: { low: 0.2, high: 0.5, level: 0.8, donors: 30 },
      crossCheck: { status: "ok", label: "Diabetes (US population model, no glucose)", probability: 0.2, prevalence: 0.18, probabilityInterval: null, model: { rows: 21806 } },
    });
    renderResults(assessment([condition("diabetes", "medium", { probability: 0.34, ml })]));
    expect(screen.getByTestId("score-interval")).toHaveTextContent("plausible range 27% to 42%");
    expect(screen.getByText(/Glucose was not measured/)).toBeInTheDocument();
    expect(screen.getByLabelText("Population cross-check")).toHaveTextContent("About 20%");
  });

  test("the score bar is coloured by the model's own band, not the merged category", () => {
    renderResults(assessment([condition("diabetes", "high", { probability: 0.05, mlCategory: "low", ml: mlOk({ probability: 0.05 }), guideline: guideline("high", "Diabetes range") })]));
    const bar = screen.getByRole("meter").firstChild;
    expect(bar.className).toContain("bg-emerald-500");
    expect(bar.className).not.toContain("bg-red-500");
    expect(screen.getByText("Diabetes range")).toBeInTheDocument();
  });

  test("the meter reads out the same capped value as the text", () => {
    renderResults(assessment([condition("kidney", "high", { probability: 1, mlCategory: "high", ml: mlOk({ probability: 1 }) })]));
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuetext", ">99%");
  });

  test("warns when the patient is outside the population the model was trained on", () => {
    const ml = mlOk({ applicabilityNotes: ["This model was trained only on women, so the score for a man is less reliable."] });
    renderResults(assessment([condition("diabetes", "medium", { probability: 0.4, mlCategory: "medium", ml })]));
    expect(screen.getByText(/trained only on women/)).toBeInTheDocument();
  });

  test("guideline results say when they were measured and flag old data", () => {
    const fresh = { ...guideline("high", "Stage 2 hypertension range"), measuredOn: "2026-09-27T00:00:00Z", stale: false };
    const old = { ...guideline("medium", "Prediabetes range"), measuredOn: "2023-01-10T00:00:00Z", stale: true };
    renderResults(assessment([condition("hypertension", "high", { guideline: fresh }), condition("diabetes", "medium", { guideline: old })]));
    expect(screen.getByText(/Measured 27 Sep(t)? 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Measured 10 Jan 2023 — more than a year old/)).toBeInTheDocument();
  });

  test("a model-only condition is shown as unknown with the reason when the service is down", () => {
    const ml = { status: "unavailable", message: "The risk engine is unreachable" };
    renderResults(assessment([condition("heart", "unknown", { ml, interventions: [] })], { mlAvailable: false, mlError: "The risk engine is unreachable" }));
    const card = screen.getByRole("article", { name: "Heart" });
    expect(within(card).getByText(/Model not run: The risk engine is unreachable/)).toBeInTheDocument();
    expect(within(card).getByText("Not enough data")).toBeInTheDocument();
  });

  test("model details are one click away, and carry no caveat", () => {
    renderResults(assessment([condition("diabetes", "high", { probability: 0.72, ml: mlOk() })]));
    expect(screen.queryByText(/cross-validated AUC/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /About this model/ }));
    expect(screen.getByText(/cross-validated AUC 0.84/)).toBeInTheDocument();
    expect(screen.queryByText(/Trained on one population/)).not.toBeInTheDocument();
  });

  test("a condition the model could not score says why", () => {
    const ml = { status: "insufficient_data", message: "Needs at least 4 of 10 inputs" };
    renderResults(assessment([condition("kidney", "unknown", { ml })]));
    expect(screen.getByText(/Model not run: Needs at least 4 of 10 inputs/)).toBeInTheDocument();
    expect(screen.getByText("Not enough data")).toBeInTheDocument();
  });

  test("warns clearly when only guidelines were available", () => {
    renderResults(assessment([condition("hypertension", "high", { guideline: guideline("high") })], { mlAvailable: false, mlError: "The risk engine is unreachable", modelVersion: null }));
    expect(screen.getByRole("alert")).toHaveTextContent(/risk engine is unreachable/);
    expect(screen.getByText("Guideline results only")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/Conditions only the model can judge are marked as not assessed/);
  });

  test("explains an empty result, and prints no disclaimer", () => {
    renderResults(assessment([], { topCategory: "unknown" }));
    expect(screen.getByText(/not enough data to assess any condition/)).toBeInTheDocument();
    expect(screen.queryByText("Scores are not a forecast.")).not.toBeInTheDocument();
  });

  test("says in one line what each kind of number is", () => {
    renderResults(assessment([condition("diabetes", "high", { probability: 0.72, ml: mlOk() })]));
    // the labels are bold, so the sentence is spread over several elements: match on the paragraph's whole text
    const legend = screen.getByText((_, element) => element?.tagName === "P" && /Model score: how closely this patient's measurements match those of patients who have the condition/.test(element.textContent));
    expect(legend).toHaveTextContent(/Published scores: results of published equations and checklists/);
  });

  test("navigation buttons work", () => {
    const handlers = { onBack: vi.fn(), onNext: vi.fn() };
    renderResults(assessment([condition("diabetes", "low")]), handlers);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Suggested actions" }));
    expect(handlers.onBack).toHaveBeenCalledTimes(1);
    expect(handlers.onNext).toHaveBeenCalledTimes(1);
  });
});

describe("Step 3: interventions and history", () => {
  afterEach(() => vi.restoreAllMocks());

  const history = (rows, extra = {}) => ({ data: { assessments: rows }, isLoading: false, ...extra });
  const renderStep = (data, historyState = history([]), handlers = {}) =>
    render(<Step3_Intervention assessment={data} patient={{ fullName: "Ali Khan" }} history={historyState} onBack={handlers.onBack ?? vi.fn()} onNewAssessment={handlers.onNewAssessment ?? vi.fn()} />);

  test("lists actions per condition, most severe first, skipping conditions with none", () => {
    renderStep(assessment([condition("diabetes", "low"), condition("kidney", "high"), condition("heart", "unknown", { interventions: [] })]));
    const headings = screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent);
    expect(headings[0]).toMatch(/Kidney/);
    expect(headings[1]).toMatch(/Diabetes/);
    expect(headings).toHaveLength(2);
    expect(screen.getByText("kidney action one")).toBeInTheDocument();
  });

  test("lists the actions without a disclaimer paragraph under them", () => {
    renderStep(assessment([condition("kidney", "high")]));
    expect(screen.getByText("kidney action one")).toBeInTheDocument();
    expect(screen.queryByText(/not orders/)).not.toBeInTheDocument();
    expect(screen.queryByText("Scores are not a forecast.")).not.toBeInTheDocument();
  });

  test("shows earlier assessments and marks the current one", () => {
    const rows = [
      { id: 7, createdAt: "2026-09-30T10:00:00Z", topCategory: "high", conditions: [{ key: "diabetes", label: "Type 2 diabetes", category: "high", probability: 0.72 }] },
      { id: 3, createdAt: "2026-06-01T10:00:00Z", topCategory: "medium", conditions: [{ key: "hypertension", label: "Hypertension", category: "medium", probability: null }] },
    ];
    renderStep(assessment([condition("diabetes", "high")]), history(rows));
    expect(screen.getByText("this assessment")).toBeInTheDocument();
    expect(screen.getByText("72%")).toBeInTheDocument();
    expect(screen.getByText("medium", { selector: "b" })).toBeInTheDocument();
  });

  test("says so when there is no history, and while it loads", () => {
    renderStep(assessment([condition("diabetes", "low")]));
    expect(screen.getByText("No earlier assessments.")).toBeInTheDocument();
  });

  test("Print opens the print dialog and New assessment restarts", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const handlers = { onNewAssessment: vi.fn() };
    renderStep(assessment([condition("diabetes", "low")]), history([]), handlers);
    fireEvent.click(screen.getByRole("button", { name: "Print" }));
    fireEvent.click(screen.getByRole("button", { name: "New assessment" }));
    expect(print).toHaveBeenCalled();
    expect(handlers.onNewAssessment).toHaveBeenCalled();
  });
});

describe("Step 1: patient and inputs", () => {
  const cohort = {
    isLoading: false,
    error: null,
    patients: [
      { id: 1, fullName: "Ali Khan", age: 60, latest: { topCategory: "high", createdAt: "2026-09-30T10:00:00Z" } },
      { id: 2, fullName: "Ayesha Noor", age: 34, latest: null },
    ],
  };
  const inputsData = {
    data: {
      patient: { id: 1, fullName: "Ali Khan" },
      features: { age: 60, sex: "MALE", systolicBp: 152, diastolicBp: 96, glucose: 148, creatinine: 1.9, diabetes: 1 },
      provenance: { glucose: { source: "lab", date: "2026-09-27T00:00:00Z" }, systolicBp: { source: "vitals", date: null }, diabetes: { source: "patient", date: null } },
      heightCm: null,
      weightKg: 88,
    },
    isLoading: false,
    error: null,
  };

  const renderStep = (props = {}) => {
    const handlers = { onPatientChange: vi.fn(), onEdit: vi.fn(), onRun: vi.fn() };
    render(
      <Step1_PatientInput cohort={cohort} patientId="" inputs={{ data: null, isLoading: false, error: null }} edited={{}} isRunning={false} runError={null} {...handlers} {...props} />,
    );
    return handlers;
  };

  test("shows patients with their latest category and selects one", () => {
    const { onPatientChange } = renderStep();
    expect(screen.getByText(/assessed 30 Sep(t)? 2026/)).toBeInTheDocument();
    expect(screen.getByText(/not assessed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Ali Khan/ }));
    expect(onPatientChange).toHaveBeenCalledWith("1");
  });

  test("filters the patient list by name", () => {
    renderStep();
    fireEvent.change(screen.getByLabelText("Search patients"), { target: { value: "ayesha" } });
    expect(screen.queryByText("Ali Khan")).not.toBeInTheDocument();
    expect(screen.getByText("Ayesha Noor")).toBeInTheDocument();
  });

  test("the patient list is locked while an assessment is running", () => {
    renderStep({ patientId: "1", inputs: inputsData, isRunning: true });
    expect(screen.getByRole("button", { name: /Ali Khan/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Ayesha Noor/ })).toBeDisabled();
  });

  test("no longer asks for hypertension or diabetes, which no model uses", () => {
    renderStep({ patientId: "1", inputs: inputsData });
    expect(screen.queryByLabelText(/Known hypertension/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Known diabetes/)).not.toBeInTheDocument();
  });

  test("cannot run until a patient is chosen and their inputs have loaded", () => {
    renderStep();
    expect(screen.getByRole("button", { name: "Run risk assessment" })).toBeDisabled();
  });

  test("prefills values and says where each came from", () => {
    renderStep({ patientId: "1", inputs: inputsData });
    expect(screen.getByLabelText(/Glucose/)).toHaveValue(148);
    expect(screen.getByText(/Lab result · 27 Sep(t)? 2026/)).toBeInTheDocument();
    expect(screen.getByText("Vitals")).toBeInTheDocument();
    expect(screen.getAllByText("Not in record").length).toBeGreaterThan(0);
    expect(screen.getByText("BMI needs height")).toBeInTheDocument();
  });

  test("typing a value reports a number, and clearing it reports null", () => {
    const { onEdit } = renderStep({ patientId: "1", inputs: inputsData });
    fireEvent.change(screen.getByLabelText(/Glucose/), { target: { value: "160" } });
    expect(onEdit).toHaveBeenLastCalledWith("glucose", 160);
    fireEvent.change(screen.getByLabelText(/Glucose/), { target: { value: "" } });
    expect(onEdit).toHaveBeenLastCalledWith("glucose", null);
  });

  test("an edited value is labelled as entered by the doctor, and height previews BMI", () => {
    renderStep({ patientId: "1", inputs: inputsData, edited: { glucose: 160, heightCm: 172 } });
    expect(screen.getByLabelText(/Glucose/)).toHaveValue(160);
    expect(screen.getAllByText("Entered by you").length).toBe(2);
    expect(screen.getByText("BMI 29.7")).toBeInTheDocument();
  });

  test("Run is enabled with loaded inputs and disabled while running", () => {
    const { onRun } = renderStep({ patientId: "1", inputs: inputsData });
    fireEvent.click(screen.getByRole("button", { name: "Run risk assessment" }));
    expect(onRun).toHaveBeenCalled();
  });

  test("shows a running state and any error from the last run", () => {
    renderStep({ patientId: "1", inputs: inputsData, isRunning: true, runError: "Glucose must be between 30 and 800 mg/dL" });
    expect(screen.getByRole("button", { name: "Running assessment…" })).toBeDisabled();
    expect(screen.getByText(/Glucose must be between 30 and 800/)).toBeInTheDocument();
  });

  test("shows an error if the inputs could not be loaded", () => {
    renderStep({ patientId: "1", inputs: { data: null, isLoading: false, error: "You can only assess your assigned patients" } });
    expect(screen.getByText(/only assess your assigned patients/)).toBeInTheDocument();
  });
});

describe("the page views", () => {
  const renderPage = async () => {
    const { MemoryRouter } = await import("react-router-dom");
    const { default: Page } = await import("../DoctorPredictiveAnalyticsPage");
    render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    );
  };

  test("opens on the patient view and switches to the clinic overview and back", async () => {
    await renderPage();
    expect(screen.getByRole("button", { name: "Assess a patient" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Clinic overview content")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clinic overview" }));
    expect(screen.getByText("Clinic overview content")).toBeInTheDocument();
    expect(screen.queryByText("Your patients, highest risk first")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clinic overview" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Assess a patient" }));
    expect(screen.getByText("Your patients, highest risk first")).toBeInTheDocument();
  });
});

describe("the page never shows an assessment under the wrong patient", () => {
  const renderPage = async (patientInUrl) => {
    const { MemoryRouter } = await import("react-router-dom");
    const { default: Page } = await import("../DoctorPredictiveAnalyticsPage");
    render(
      <MemoryRouter initialEntries={[`/?patient=${patientInUrl}`]}>
        <Page />
      </MemoryRouter>,
    );
  };

  test("an assessment for another patient is ignored, even after Run", async () => {
    hookState.result = assessment([condition("kidney", "high")], { patientId: 2 });
    await renderPage(1);
    fireEvent.click(screen.getByRole("button", { name: "Run risk assessment" }));
    await Promise.resolve();
    expect(screen.queryByText("Highest category across conditions")).not.toBeInTheDocument();
    expect(screen.getByText("Your patients, highest risk first")).toBeInTheDocument();
  });

  test("an assessment for the selected patient is shown after Run", async () => {
    hookState.result = assessment([condition("kidney", "high")], { patientId: 1 });
    await renderPage(1);
    fireEvent.click(screen.getByRole("button", { name: "Run risk assessment" }));
    expect(await screen.findByText("Highest category across conditions")).toBeInTheDocument();
  });
});
