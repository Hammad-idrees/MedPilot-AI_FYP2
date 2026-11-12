import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("./services/decisionSupportService", () => ({ getTreatmentAdvice: vi.fn(), suggestTreatment: vi.fn() }));
vi.mock("../guidelineLibrary/services/guidelineLibraryService", () => ({
  listLibrary: vi.fn(),
  getVersion: vi.fn(),
  draftWithAi: vi.fn(),
  reviseGuideline: vi.fn(),
  updateDraft: vi.fn(),
  approveVersion: vi.fn(),
  rejectVersion: vi.fn(),
  retireVersion: vi.fn(),
}));

import * as api from "./services/decisionSupportService";
import * as libraryApi from "../guidelineLibrary/services/guidelineLibraryService";
import { TreatmentPlanWithAi } from "./components/TreatmentPlanWithAi";
import { GuidelineVersionDetail } from "../guidelineLibrary/components/GuidelineVersionDetail";

const regimen = (id, label, status) => ({
  id,
  label,
  line: "first",
  when: "When",
  status,
  drugs: [{ drugName: label, dose: "500 mg", route: "Oral", frequency: "Twice daily", duration: "5 days", note: "" }],
  cautions: [],
  safety: { flags: status === "blocked" ? [{ id: "f", severity: "critical", message: "Penicillin allergy" }] : [], summary: { safe: true } },
});

const plan = {
  matched: true,
  guideline: { name: "Cellulitis", summary: "s", nonDrug: [], monitoring: [], redFlags: [], followUp: { interval: "48 hours", note: "" }, sources: [] },
  patientContext: { age: 40, sex: "FEMALE", currentMedications: [], renal: { crcl: 90 } },
  regimens: [regimen("fluclox", "Flucloxacillin", "blocked"), regimen("clari", "Clarithromycin", "clear")],
  reviewStatus: { reviewed: true, label: "Reviewed by Dr Sara Khan on 2026-10-08" },
  disclaimer: "d",
};

beforeEach(() => vi.clearAllMocks());

describe("AI in the treatment plan", () => {
  test("a reviewed guideline says who reviewed it", () => {
    render(<TreatmentPlanWithAi patientId="5" selection={{ conditionId: "cellulitis" }} plan={plan} />);
    expect(screen.getByText("Reviewed by Dr Sara Khan on 2026-10-08")).toBeInTheDocument();
  });

  test("way 1: nothing is sent until the doctor asks; then each regimen shows the AI verdict beside the safety result", async () => {
    api.getTreatmentAdvice.mockResolvedValue({
      plan,
      advice: {
        model: "claude-sonnet-5-5",
        recommendedRegimenIds: ["clari"],
        summary: "Penicillin allergy, so clarithromycin.",
        regimens: [
          { regimenId: "fluclox", verdict: "avoid", reason: "Blocked by MedPilot's safety check for this patient." },
          { regimenId: "clari", verdict: "recommended", reason: "Allergy-safe." },
        ],
        adjustments: [],
        monitoringFocus: ["Spread at 48 hours"],
        missingInformation: [],
        overriddenBySafetyCheck: ["fluclox"],
        note: "AI advice.",
      },
    });
    render(<TreatmentPlanWithAi patientId="5" selection={{ conditionId: "cellulitis" }} plan={plan} />);
    expect(api.getTreatmentAdvice).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Which regimen fits this patient/ }));

    const advice = await screen.findByRole("region", { name: "AI advice" });
    expect(api.getTreatmentAdvice).toHaveBeenCalledWith("t", "5", { conditionId: "cellulitis" });
    expect(within(advice).getByText("Recommended: Clarithromycin")).toBeInTheDocument();
    expect(within(advice).getByText(/safety check blocks it for/)).toBeInTheDocument();
    const clari = screen.getByRole("article", { name: /Clarithromycin/ });
    expect(within(clari).getByText("AI: recommended for this patient")).toBeInTheDocument();
    const fluclox = screen.getByRole("article", { name: /Flucloxacillin: Blocked by safety check/ });
    expect(within(fluclox).getByText("AI: avoid")).toBeInTheDocument();
  });

  test("way 2: with no guideline, the doctor can ask for a safety-checked AI suggestion", async () => {
    api.suggestTreatment.mockResolvedValue({
      plan: {
        ...plan,
        aiGenerated: true,
        model: "claude-sonnet-5-5",
        reviewStatus: { reviewed: false, label: "AI suggestion: not from a reviewed guideline", message: "Check it." },
        outpatientAppropriate: true,
        referral: null,
        notInFormulary: [{ drugName: "Permethrin 5% cream", reason: "First-line scabicide" }],
        regimens: [regimen("relief", "Paracetamol", "clear")],
      },
    });
    const unmatched = { matched: false, aiSuggestionAvailable: true, message: "No guideline covers this diagnosis yet.", reviewStatus: { reviewed: false, label: "x", message: "y" } };
    render(<TreatmentPlanWithAi patientId="5" selection={{ diagnosis: "Scabies" }} plan={unmatched} />);
    fireEvent.click(screen.getByRole("button", { name: /Ask AI for a suggested plan/ }));

    const suggestion = await screen.findByRole("region", { name: "AI suggested plan" });
    expect(api.suggestTreatment).toHaveBeenCalledWith("t", "5", { diagnosis: "Scabies" });
    expect(within(suggestion).getByText(/AI suggestion: not from a reviewed guideline/)).toBeInTheDocument();
    expect(within(suggestion).getByText(/Permethrin 5% cream/)).toBeInTheDocument();
    expect(within(suggestion).getByRole("article", { name: /Paracetamol/ })).toBeInTheDocument();
  });
});

describe("reviewing an AI-drafted guideline", () => {
  const content = {
    name: "Malaria",
    category: "Infection",
    aliases: ["malaria"],
    excludes: ["severe"],
    appliesTo: { minAge: 18 },
    summary: "ACT.",
    nonDrug: ["Nets"],
    regimens: [{ id: "act", label: "Artemether-lumefantrine", line: "first", when: "Confirmed", drugs: [{ drugName: "Artemether-lumefantrine", dose: "80 mg", route: "Oral", frequency: "Twice daily", duration: "3 days", note: "" }], cautions: [] }],
    monitoring: ["Fever"],
    redFlags: ["Confusion"],
    followUp: { interval: "3 days", note: "" },
    sources: [{ name: "WHO malaria", year: 2023 }],
  };
  const version = {
    id: 3,
    name: "Malaria",
    status: "DRAFT",
    origin: "AI",
    version: 1,
    aiModel: "claude-sonnet-5-5",
    draftedBy: "Ali Raza",
    createdAt: "2026-10-08T00:00:00Z",
    content,
    validation: { ok: true, errors: [], warnings: ["artemether lumefantrine cannot be safety-checked."] },
  };

  test("approving is only possible after the warnings are acknowledged", async () => {
    libraryApi.approveVersion.mockResolvedValue({ version: { ...version, status: "PUBLISHED", reviewedBy: "Sara Khan" } });
    const onChanged = vi.fn();
    render(<GuidelineVersionDetail version={version} onChanged={onChanged} />);
    expect(screen.getByText(/Passes the automatic checks/)).toBeInTheDocument();
    const approve = screen.getByRole("button", { name: "Approve and publish" });
    expect(approve).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: /I have checked the 1 warning/ }));
    expect(approve).toBeEnabled();
    fireEvent.click(approve);
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(libraryApi.approveVersion).toHaveBeenCalledWith("t", 3, { reviewNote: null, acknowledgeWarnings: true, reviewDueMonths: 12 });
  });

  test("a draft that fails the checks cannot be approved, and rejecting needs a reason", () => {
    render(<GuidelineVersionDetail version={{ ...version, validation: { ok: false, errors: ["Cite at least one source."], warnings: [] } }} onChanged={vi.fn()} />);
    expect(screen.getByText("Cite at least one source.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve and publish" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText(/Review note/), { target: { value: "Doses not per WHO" } });
    expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled();
  });
});
