import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("./services/decisionSupportService", () => ({ getLabInterpretation: vi.fn(), explainLabsWithAi: vi.fn() }));

import * as api from "./services/decisionSupportService";
import { LabInterpretationPanel } from "./components/LabInterpretationPanel";

const reviewStatus = { reviewed: false, label: "Draft", message: "Not reviewed." };
const day = (d) => `2026-09-${String(d).padStart(2, "0")}T00:00:00Z`;

const data = {
  patientId: 5,
  resultCount: 9,
  testCount: 6,
  abnormalCount: 3,
  patterns: [],
  trends: [
    {
      id: "falling-platelets",
      title: "Falling platelet count",
      tone: "concern",
      urgency: "urgent",
      testCode: "PLT",
      testName: "Platelets",
      unit: "x10^3/uL",
      change: { from: 210, to: 95, text: "Platelets fell from 210 to 95 x10^3/uL over 4 days (-55%)" },
      series: [
        { value: 210, reportDate: day(1) },
        { value: 160, reportDate: day(3) },
        { value: 95, reportDate: day(5) },
      ],
      refLow: 150,
      refHigh: 450,
      suggestedTests: ["Repeat full blood count in 12-24 hours"],
      rationale: "A falling count matters more than one low value.",
      basis: "WHO dengue 2012",
    },
  ],
  otherAbnormal: [{ testCode: "GGT", testName: "Gamma-glutamyl transferase", value: 120, unit: "U/L", refLow: 9, refHigh: 48, flag: "HIGH", reportDate: day(5), stale: false }],
  reviewStatus,
  disclaimer: "Prompts.",
};

beforeEach(() => vi.clearAllMocks());

describe("lab interpretation with trends, unexplained results and AI", () => {
  test("shows the summary, the trend with its change, and abnormal results no rule explains", async () => {
    api.getLabInterpretation.mockResolvedValue(data);
    render(<LabInterpretationPanel patientId="5" />);
    expect(await screen.findByText(/Latest results: 6 tests · 3 abnormal · 0 patterns · 1 trend/)).toBeInTheDocument();

    const trend = screen.getByRole("article", { name: "Trend: Falling platelet count" });
    expect(within(trend).getByText("Platelets fell from 210 to 95 x10^3/uL over 4 days (-55%)")).toBeInTheDocument();
    expect(within(trend).getByText("Review today")).toBeInTheDocument();

    const other = screen.getByRole("region", { name: "Other abnormal results" });
    expect(within(other).getByRole("listitem", { name: /Gamma-glutamyl transferase: 120 U\/L, High/ })).toBeInTheDocument();
    expect(screen.getByText(/No pattern rule matches the latest results/)).toBeInTheDocument();
  });

  test("the AI is only asked when the doctor clicks, and its explanation is labelled", async () => {
    api.getLabInterpretation.mockResolvedValue(data);
    api.explainLabsWithAi.mockResolvedValue({
      explanation: {
        model: "claude-sonnet-5-5",
        overview: "Falling platelets with fever suggest dengue.",
        keyFindings: [{ title: "Thrombocytopenia", explanation: "Platelets falling fast.", tests: ["Platelets"], urgency: "urgent" }],
        possibleExplanations: [{ explanation: "Dengue critical phase", basedOn: "falling platelets" }],
        nextSteps: ["Repeat CBC"],
        reassuring: [],
        caveats: ["Single GGT value"],
        note: "AI explanation of the recorded results. It is not a diagnosis.",
      },
    });
    render(<LabInterpretationPanel patientId="5" />);
    fireEvent.click(await screen.findByRole("button", { name: /Explain all results with AI/ }));
    const ai = await screen.findByRole("region", { name: "AI explanation of the results" });
    expect(api.explainLabsWithAi).toHaveBeenCalledWith("t", "5");
    expect(within(ai).getByText("Falling platelets with fever suggest dengue.")).toBeInTheDocument();
    expect(within(ai).getByText("Thrombocytopenia")).toBeInTheDocument();
    expect(within(ai).getByText(/It is not a diagnosis/)).toBeInTheDocument();
  });

  test("with no results recorded it says so and offers no AI", async () => {
    api.getLabInterpretation.mockResolvedValue({ ...data, resultCount: 0, trends: [], otherAbnormal: [] });
    render(<LabInterpretationPanel patientId="5" />);
    expect(await screen.findByText("No lab results are recorded for this patient.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Explain all results/ })).toBeNull();
  });
});
