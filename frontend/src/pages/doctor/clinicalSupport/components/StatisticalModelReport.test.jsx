import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, test, vi } from "vitest";

vi.mock("../../../../features/decisionSupport/components/LabInterpretationPanel", () => ({
  LabInterpretationPanel: () => <p>lab interpretation</p>,
}));
vi.mock("../../../../features/decisionSupport/components/TreatmentPlanPanel", () => ({
  TreatmentPlanPanel: () => null,
}));
vi.mock("../../../../features/clinicalSupport/hooks/useDiagnosisModelCard", () => ({
  useDiagnosisModelCard: (open) => ({
    card: open
      ? {
          version: "2026-11-13-abc",
          trained_on: "2026-11-13",
          selected_model: { family: "ensemble", calibration: "temperature", description: "Soft-voting ensemble, temperature scaling" },
          evaluation: {
            nested_cv: { top1_accuracy: 0.956, ece: 0.029 },
            robustness_by_symptom_count: { 3: { top1_accuracy: 0.899, top3_accuracy: 0.994 } },
            robustness_with_overlap: { 3: { top1_accuracy: 0.813, top3_accuracy: 0.978, ece: 0.038 } },
            tempering: { shift_temperature: 2, fitted_on_hardest_entries: 1.45 },
            abstention: { chosen: { threshold: 0.4, accuracy_answered: 0.9, coverage: 0.98 } },
            model_comparison: { naive_bayes: { top1_accuracy: 0.959, top3_accuracy: 0.997, log_loss: 0.142, brier: 0.066 }, ensemble: { top1_accuracy: 0.956, top3_accuracy: 0.997, log_loss: 0.123, brier: 0.061 } },
            mcnemar: { best: "ensemble", versus: { naive_bayes: { p_value: 1, significant_at_0_05: false } } },
            calibration_comparison: {},
          },
          data: { itachi: { distinct_cases_used: 80, duplicates_removed: 1120 }, s2d: { cases_used: 320 } },
          limitations: ["Covers nine diseases only."],
        }
      : null,
    isLoading: false,
    error: null,
  }),
}));

import { DiagnosisResultsPanel } from "./DiagnosisResultsPanel";

const probabilities = [
  { disease: "dengue", label: "Dengue fever", probability: 0.9991 },
  { disease: "malaria", label: "Malaria", probability: 0.0007 },
  { disease: "typhoid", label: "Typhoid (enteric fever)", probability: 0.0002 },
];

const support = {
  source: "statistical-model",
  model: "2026-11-13-abc",
  generatedAt: "2026-11-13T10:00:00.000Z",
  differentials: [
    {
      rank: 1,
      diseaseId: "dengue",
      diagnosis: "Dengue fever",
      source: "statistical-model",
      probability: 0.9991,
      symptomProbability: 0.7,
      confidence: 99.9,
      likelihood: null,
      likelihoodBasis: ">99% from the statistical model (70% from symptoms alone, then adjusted by lab and vital-sign results).",
      reasoning: "From the symptoms entered, pain behind the eyes raise it most.",
      evidenceFor: ["Pain behind the eyes (raises it by 20 points)", "Platelets below 100 x10^3/uL (x4)"],
      evidenceAgainst: [],
      recommendedNextTests: ["Dengue NS1 antigen (days 1-5) or dengue IgM (from day 5): Confirms the diagnosis."],
      urgency: "urgent_review",
      severity: {
        level: "warning",
        label: "Dengue with warning signs",
        tone: "warning",
        phase: "Critical phase window (days 3-7): review daily",
        note: "Admit for observation and IV fluids as needed.",
        criteria: [
          { text: "Platelets below 100 x10^3/uL", met: true },
          { text: "Abdominal pain", met: false },
          { text: "Shock: systolic BP below 90 mmHg", met: null },
        ],
        notChecked: ["Shock: systolic BP below 90 mmHg"],
        source: "WHO Dengue: guidelines (2009)",
      },
      redFlags: ["Warning signs: abdominal pain, persistent vomiting: admit."],
      followUp: "Daily review from day 3 of fever.",
      notifiable: true,
    },
    { rank: 2, diseaseId: "malaria", diagnosis: "Malaria", probability: 0.0007, confidence: 0.1, likelihood: null, urgency: "urgent_review", evidenceFor: [], evidenceAgainst: [], recommendedNextTests: [] },
  ],
  investigations: ["Full blood count with platelets and haematocrit: baseline."],
  urgentFlags: [],
  treatmentGuidance: null,
  followUp: "Daily review from day 3 of fever. This disease is notifiable: report it to the district health office.",
  explanation: "MedPilot's statistical model ranks: Dengue fever >99%.",
  contentReview: { reviewed: false, label: "Draft: not yet reviewed by a clinician" },
  statisticalModel: {
    available: true,
    status: "ok",
    abstained: false,
    abstentionThreshold: 0.4,
    probabilities,
    symptoms: {
      used: [{ id: "pain_behind_the_eyes", label: "Pain behind the eyes" }, { id: "fever_high", label: "High fever" }],
      negated: [{ id: "cough", label: "Cough" }],
      unrecognised: ["body feels heavy"],
      fromVitals: [{ id: "fever_high", label: "High fever", from: "temperature 39.2 C" }],
    },
    evidence: {
      used: [{ code: "PLT", name: "Platelets", value: 62, unit: "x10^3/uL", kind: "lab", finding: "Platelets below 100 x10^3/uL", effects: [{ disease: "dengue", label: "Dengue fever", factor: 4 }] }],
      notUsed: [{ code: "HB", name: "Haemoglobin", value: 13.1, unit: "g/dL", reason: "the diagnosis model has no rule for this test" }],
    },
    labReportsAttached: 2,
    labResultsSent: 3,
  },
  disclaimer: "Clinical decision support only.",
};

const renderPanel = (props) =>
  render(
    <MemoryRouter>
      <DiagnosisResultsPanel
        patientId="5"
        patientName="Test Patient"
        onSave={() => {}}
        aiStatus={{ checked: true, available: true }}
        onRunAi={() => {}}
        {...props}
      />
    </MemoryRouter>,
  );

const sectionTitles = () =>
  [...screen.getByRole("article", { name: "Diagnosis report" }).querySelectorAll('[id^="report-section-"]')].map((h) => h.textContent.replace(/^\d+\.\s*/, ""));

describe("report from the statistical model", () => {
  test("is labelled as the statistical model and laid out in numbered sections, with the AI optional", () => {
    renderPanel({ support });
    expect(screen.getByText("MedPilot statistical model")).toBeInTheDocument();
    expect(sectionTitles()).toEqual(["Summary", "Statistical model", "Differential diagnoses", "Investigations and management", "AI explanation (optional)", "Lab interpretation"]);
    expect(screen.getByText(/not yet reviewed by a clinician/)).toBeInTheDocument();
  });

  test("shows probabilities, never as certain, and no High/Medium/Low band", () => {
    renderPanel({ support });
    expect(screen.getAllByLabelText(">99% probability (statistical model)").length).toBeGreaterThan(0);
    const bars = screen.getByRole("list", { name: "Most likely diseases" });
    expect(within(bars).getByText(">99%")).toBeInTheDocument();
    expect(within(bars).getAllByText("<1%")).toHaveLength(2);
    expect(screen.queryByText("100%")).toBeNull();
    expect(screen.queryByText(/100% probability/)).toBeNull();
    expect(screen.queryByText(/Medium confidence|High confidence/)).toBeNull();
  });

  test("shows the top three diseases, the rest as one total, and all nine on request", () => {
    const nine = ["dengue", "malaria", "typhoid", "tuberculosis", "pneumonia", "viral_hepatitis", "uti", "gastroenteritis", "common_cold"].map(
      (disease, i) => ({ disease, label: disease, probability: [0.909, 0.053, 0.016, 0.006, 0.006, 0.004, 0.003, 0.002, 0.001][i] }),
    );
    renderPanel({ support: { ...support, statisticalModel: { ...support.statisticalModel, probabilities: nine } } });
    const bars = screen.getByRole("list", { name: "Most likely diseases" });
    expect(within(bars).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("The other 6 diseases together: 2.2%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all 9" }));
    expect(within(bars).getAllByRole("listitem")).toHaveLength(9);
    fireEvent.click(screen.getByRole("button", { name: "Show top 3 only" }));
    expect(within(bars).getAllByRole("listitem")).toHaveLength(3);
  });

  test("lists what the model understood: used, from the vitals, stated absent and not recognised", () => {
    renderPanel({ support });
    expect(screen.getByText("Pain behind the eyes")).toBeInTheDocument();
    expect(screen.getByText("High fever (temperature 39.2 C)")).toBeInTheDocument();
    expect(screen.getByText("No cough")).toBeInTheDocument();
    expect(screen.getByText("body feels heavy")).toBeInTheDocument();
  });

  test("every lab result given to the model is listed as used or not used, with the reason", () => {
    renderPanel({ support });
    expect(screen.getByText(/All 3 results from the 2 selected reports were given to the model/)).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Platelets below 100 x10^3/uL")).toBeInTheDocument();
    expect(within(table).getByText("Dengue fever x4")).toBeInTheDocument();
    expect(within(table).getByText("the diagnosis model has no rule for this test")).toBeInTheDocument();
  });

  test("each diagnosis shows its severity level with the criteria checked", () => {
    renderPanel({ support });
    expect(screen.getAllByText("Dengue with warning signs").length).toBeGreaterThan(1); // summary and card
    const criteria = screen.getByRole("list", { name: "Severity criteria for Dengue fever" });
    expect(within(criteria).getByLabelText("present")).toBeInTheDocument();
    expect(within(criteria).getByLabelText("not checked")).toBeInTheDocument();
    expect(screen.getByText("Critical phase window (days 3-7): review daily")).toBeInTheDocument();
    expect(screen.getByText(/Not checked \(not entered\): Shock/)).toBeInTheDocument();
  });

  test("a diagnosis card shows its red flags and follow-up", () => {
    renderPanel({ support });
    expect(screen.getByText("Warning signs: abdominal pain, persistent vomiting: admit.")).toBeInTheDocument();
    expect(screen.getByText(/Notifiable disease/)).toBeInTheDocument();
  });

  test("an uncertain case and a case with too few symptoms say so", () => {
    renderPanel({ support: { ...support, statisticalModel: { ...support.statisticalModel, abstained: true, message: "No disease reaches 40% probability." } } });
    expect(screen.getByText("Uncertain case")).toBeInTheDocument();
  });

  test("too few symptoms: no summary or differential, and the reason", () => {
    renderPanel({
      support: { ...support, differentials: [], investigations: [], followUp: null, statisticalModel: { ...support.statisticalModel, status: "insufficient_symptoms", message: "Fewer than 2 symptoms were recognised." } },
    });
    expect(screen.getByText("Not enough symptoms for a probability")).toBeInTheDocument();
    expect(sectionTitles()).not.toContain("Summary");
    expect(screen.queryByRole("button", { name: "Save Report" })).toBeNull();
  });

  test("when the model service is down the page says why and still offers the AI", () => {
    renderPanel({ support: { ...support, differentials: [], investigations: [], followUp: null, statisticalModel: { available: false, reason: "The diagnosis model service is unreachable." } } });
    expect(screen.getByText("The statistical model is unavailable")).toBeInTheDocument();
    expect(screen.getByText(/unreachable/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add AI explanation/ })).toBeEnabled();
  });
});

describe("AI explanation", () => {
  test("nothing is sent until the doctor presses the button", () => {
    const onRunAi = vi.fn();
    renderPanel({ support, onRunAi });
    fireEvent.click(screen.getByRole("button", { name: /Add AI explanation/ }));
    expect(onRunAi).toHaveBeenCalledTimes(1);
  });

  test("the button is disabled with the reason when the AI is not configured", () => {
    renderPanel({ support, aiStatus: { checked: true, available: false, detail: "ANTHROPIC_API_KEY is not set" } });
    expect(screen.getByRole("button", { name: /Add AI explanation/ })).toBeDisabled();
    expect(screen.getByText(/ANTHROPIC_API_KEY is not set/)).toBeInTheDocument();
  });

  test("shows the agreement and the model's own probability next to each AI diagnosis", () => {
    const aiExplanation = {
      model: "claude-sonnet-5-5",
      explanation: "Classic dengue with thrombocytopenia.",
      agreement: { status: "disagrees", message: "The AI ranks Typhoid first, while the model ranks Dengue first." },
      differentials: [
        { rank: 1, diagnosis: "Typhoid fever", likelihood: "moderate", modelDisease: "typhoid", modelProbability: 0.0002, reasoning: "r" },
        { rank: 2, diagnosis: "Chikungunya", likelihood: "low", modelDisease: null, modelProbability: null },
      ],
      urgentFlags: [],
    };
    renderPanel({ support, aiExplanation });
    expect(screen.getByRole("status")).toHaveTextContent("The AI and the model disagree");
    expect(screen.getByText("Model: <1%")).toBeInTheDocument();
    expect(screen.getByText("Not covered by the model")).toBeInTheDocument();
    expect(screen.getByText(/Claude Sonnet 5\.5: overall reasoning/)).toBeInTheDocument();
  });

  test("an AI failure leaves the model's report in place", () => {
    renderPanel({ support, aiError: new Error("AI unavailable") });
    expect(screen.getByRole("alert")).toHaveTextContent("The AI explanation failed: AI unavailable");
    expect(screen.getByRole("list", { name: "Most likely diseases" })).toBeInTheDocument();
  });
});

describe("model card", () => {
  test("opens from the report, shows the evaluation, and closes with Escape", () => {
    renderPanel({ support });
    fireEvent.click(screen.getByRole("button", { name: "Model card" }));
    const dialog = screen.getByRole("dialog", { name: /Model card/ });
    expect(within(dialog).getByText("81.3%")).toBeInTheDocument();
    expect(within(dialog).getByText("Why no disease shows near 100%")).toBeInTheDocument();
    expect(within(dialog).getByText(/Ensemble \(NB \+ LR\) \(selected\)/)).toBeInTheDocument();
    expect(within(dialog).getByText("Covers nine diseases only.")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
