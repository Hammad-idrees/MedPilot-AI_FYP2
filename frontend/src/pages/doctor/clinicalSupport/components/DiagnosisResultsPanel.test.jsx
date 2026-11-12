import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, test, vi } from "vitest";

vi.mock("../../../../features/decisionSupport/components/LabInterpretationPanel", () => ({
  LabInterpretationPanel: () => <p>lab interpretation</p>,
}));
vi.mock("../../../../features/decisionSupport/components/TreatmentPlanPanel", () => ({
  TreatmentPlanPanel: () => null,
}));

import { DiagnosisResultsPanel } from "./DiagnosisResultsPanel";

const support = {
  source: "anthropic",
  model: "claude-sonnet-5-5",
  generatedAt: "2026-10-06T10:00:00.000Z",
  differentials: [
    { rank: 1, diagnosis: "Dengue fever", likelihood: "moderate", likelihoodBasis: "Classic picture; NS1 not yet done.", confidence: null, urgency: "urgent_review", reasoning: "Fits.", evidenceFor: ["fever"], evidenceAgainst: [], recommendedNextTests: ["NS1"] },
    { rank: 2, diagnosis: "Malaria", likelihood: "low", likelihoodBasis: "No rigors.", confidence: null, urgency: "routine", reasoning: "Less likely.", evidenceFor: [], evidenceAgainst: [], recommendedNextTests: [] },
  ],
  urgentFlags: ["Platelets falling"],
  investigations: ["CBC", "Dengue NS1"],
  treatmentGuidance: { firstLine: "Paracetamol and fluids.", notes: "Avoid NSAIDs." },
  followUp: "Review in 24 hours.",
  explanation: "Dengue is most likely.",
  disclaimer: "Clinical decision support only.",
};

const renderPanel = (props) =>
  render(
    <MemoryRouter>
      <DiagnosisResultsPanel patientId="5" patientName="Test Patient" onSave={() => {}} {...props} />
    </MemoryRouter>,
  );

describe("diagnosis report", () => {
  test("before a run it says where the report will appear", () => {
    renderPanel({ support: null });
    expect(screen.getByRole("heading", { name: "Diagnosis report" })).toBeInTheDocument();
    expect(screen.getByText(/Run the AI diagnosis above/)).toBeInTheDocument();
  });

  test("the answer is laid out in numbered, headed sections", () => {
    renderPanel({ support });
    const report = screen.getByRole("article", { name: "Diagnosis report" });
    expect(within(report).getByText(/Claude Sonnet 5\.5/)).toBeInTheDocument();
    const sectionTitles = [...report.querySelectorAll('[id^="report-section-"]')].map((h) => h.textContent.replace(/^\d+\.\s*/, ""));
    expect(sectionTitles).toEqual([
      "Summary",
      "Differential diagnoses",
      "Investigations and management",
      "Lab interpretation",
    ]);
    expect(screen.getByRole("alert")).toHaveTextContent("Platelets falling");
    expect(screen.getByText("Dengue is most likely.")).toBeInTheDocument();
    expect(screen.getByText("Avoid NSAIDs.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Report" })).toBeInTheDocument();
  });

  test("each diagnosis shows its confidence as High / Medium / Low and why, with the levels defined, and no percentage", () => {
    renderPanel({ support });
    const cards = screen.getAllByRole("button", { expanded: true }).concat(screen.getAllByRole("button", { expanded: false }));
    expect(cards.some((c) => within(c).queryByLabelText("Medium confidence"))).toBe(true);
    expect(cards.some((c) => within(c).queryByLabelText("Low confidence"))).toBe(true);
    expect(screen.getAllByText("Classic picture; NS1 not yet done.").length).toBeGreaterThan(0);
    expect(screen.getByText(/Fits the picture well, but nothing in the case confirms it yet/)).toBeInTheDocument();
    expect(screen.queryByText(/% confidence/)).toBeNull();
    expect(screen.queryByText(/Confidence distribution/)).toBeNull();
  });

  test("an older result with percentages still shows them", () => {
    const old = { ...support, differentials: support.differentials.map((d, i) => ({ ...d, likelihood: undefined, likelihoodBasis: undefined, confidence: [70, 20][i] })) };
    renderPanel({ support: old });
    expect(screen.getAllByText("70% confidence").length).toBeGreaterThan(0);
    expect(screen.getByText(/Confidence distribution/)).toBeInTheDocument();
  });

  test("sections with nothing to show are left out and the rest stay numbered in order", () => {
    renderPanel({ support: { ...support, investigations: [], treatmentGuidance: null, followUp: null, urgentFlags: [] } });
    expect(screen.queryByRole("heading", { name: "Investigations and management" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    const lab = screen.getByRole("region", { name: "Lab interpretation" });
    expect(within(lab).getByText("3.")).toBeInTheDocument();
  });
});
