import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

vi.mock("../../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("../../../../features/medicationSafety/services/medicationSafetyService", () => ({ aiCheckDrugs: vi.fn() }));

import { aiCheckDrugs } from "../../../../features/medicationSafety/services/medicationSafetyService";
import { AiDrugCheck } from "./AiDrugCheck";

const answer = {
  model: "claude-sonnet-5-5",
  aiResolution: { Amoxil: "amoxicillin" },
  drugs: [
    {
      entered: "Amoxil",
      identified: true,
      isBrand: true,
      ingredients: ["amoxicillin"],
      confidence: "high",
      resolvedForRules: true,
      ingredientsRulesKnow: ["amoxicillin"],
      findings: [{ severity: "critical", category: "allergy", message: "Penicillin allergy: amoxicillin is a penicillin." }],
      usualAdultDose: "500 mg three times daily",
      summary: "Avoid.",
    },
    { entered: "Zyxo", identified: false, isBrand: false, ingredients: [], confidence: "low", resolvedForRules: false, ingredientsRulesKnow: [], findings: [], usualAdultDose: "", summary: "" },
  ],
};

describe("AI check for drugs the rules do not know", () => {
  test("is asked only on click, with the same payload as the safety check, and hands the answer back", async () => {
    aiCheckDrugs.mockResolvedValue(answer);
    const onResult = vi.fn();
    const payload = { patientId: 5, prescription: [{ drugName: "Amoxil", dose: "500 mg" }] };
    render(<AiDrugCheck payload={payload} result={null} onResult={onResult} />);
    expect(aiCheckDrugs).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Check unknown drugs with AI/ }));
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(answer));
    expect(aiCheckDrugs).toHaveBeenCalledWith("t", payload);
  });

  test("shows the identification, whether the rules now check it, and the labelled AI findings", () => {
    render(<AiDrugCheck payload={{}} result={answer} onResult={vi.fn()} />);
    const amoxil = screen.getByRole("article", { name: "AI check: Amoxil" });
    expect(within(amoxil).getByText("amoxicillin")).toBeInTheDocument();
    expect(within(amoxil).getByText(/Now checked by MedPilot's rules as amoxicillin/)).toBeInTheDocument();
    expect(within(amoxil).getByText("Critical")).toBeInTheDocument();
    const zyxo = screen.getByRole("article", { name: "AI check: Zyxo" });
    expect(within(zyxo).getByText("The AI could not identify this drug")).toBeInTheDocument();
    expect(within(zyxo).getByText(/rules still cannot check it/)).toBeInTheDocument();
    expect(screen.getByText(/They never remove a flag/)).toBeInTheDocument();
  });
});
