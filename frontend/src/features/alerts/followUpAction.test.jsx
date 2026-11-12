import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("./services/alertsService", () => ({ createFollowUp: vi.fn() }));

import * as api from "./services/alertsService";
import { FollowUpAction } from "./components/FollowUpAction";
import { DiagnosisResultsPanel } from "../../pages/doctor/clinicalSupport/components/DiagnosisResultsPanel";
import { Step2_RiskResults } from "../../pages/doctor/predictiveAnalytics/components/Step2_RiskResults";

vi.mock("../decisionSupport/components/LabInterpretationPanel", () => ({ LabInterpretationPanel: () => null }));
vi.mock("../decisionSupport/components/ExplainabilityPanel", () => ({ ExplainabilityPanel: () => null }));

const patient = { id: 7, fullName: "Muhammad Ali Khan" };
const source = { sourceType: "diagnosis", sourceId: 31 };

const renderAction = (props = {}) =>
  render(
    <MemoryRouter>
      <FollowUpAction patient={patient} source={source} initialTask="Review pneumonia" {...props} />
    </MemoryRouter>,
  );

beforeEach(() => vi.resetAllMocks());

describe("FollowUpAction", () => {
  test("shows only a button until it is clicked", () => {
    renderAction();
    expect(screen.getByRole("button", { name: "Add follow-up" })).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "New follow-up" })).not.toBeInTheDocument();
  });

  test("opens the form with the suggested task and the patient fixed", () => {
    renderAction();
    fireEvent.click(screen.getByRole("button", { name: "Add follow-up" }));
    expect(screen.getByRole("form", { name: "New follow-up" })).toBeInTheDocument();
    expect(screen.getByLabelText("What needs to happen")).toHaveValue("Review pneumonia");
    expect(screen.getByText(/Muhammad Ali Khan/)).toBeInTheDocument();
  });

  test("saves with the patient and the record it came from, then confirms", async () => {
    api.createFollowUp.mockResolvedValue({ followUp: { id: 1 } });
    renderAction();
    fireEvent.click(screen.getByRole("button", { name: "Add follow-up" }));
    fireEvent.change(screen.getByLabelText("What needs to happen"), { target: { value: "Repeat chest X-ray" } });
    fireEvent.click(screen.getByRole("button", { name: "Save follow-up" }));

    await screen.findByText(/Follow-up saved/);
    expect(api.createFollowUp).toHaveBeenCalledWith(
      "t",
      expect.objectContaining({ patientId: 7, task: "Repeat chest X-ray", sourceType: "diagnosis", sourceId: 31 }),
    );
    expect(screen.getByRole("link", { name: /see your follow-ups/i })).toHaveAttribute("href", "/doctor/alerts");
    expect(screen.queryByRole("form", { name: "New follow-up" })).not.toBeInTheDocument();
  });

  test("shows the server's message and keeps the form open so nothing typed is lost", async () => {
    api.createFollowUp.mockRejectedValue(new Error("You can only create follow-ups for your assigned patients"));
    renderAction();
    fireEvent.click(screen.getByRole("button", { name: "Add follow-up" }));
    fireEvent.click(screen.getByRole("button", { name: "Save follow-up" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("assigned patients");
    expect(screen.getByLabelText("What needs to happen")).toHaveValue("Review pneumonia");
  });

  test("cancel closes the form without saving", () => {
    renderAction();
    fireEvent.click(screen.getByRole("button", { name: "Add follow-up" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "New follow-up" })).not.toBeInTheDocument();
    expect(api.createFollowUp).not.toHaveBeenCalled();
  });

  test("does not render without a saved record to attach the follow-up to", () => {
    const { container } = renderAction({ source: null });
    expect(container).toBeEmptyDOMElement();
  });
});

describe("follow-up buttons on results", () => {
  const support = { differentials: [{ rank: 1, diagnosis: "Pneumonia", confidence: 80, urgency: "urgent" }], urgentFlags: [], disclaimer: "d" };
  const panel = (over = {}) =>
    render(
      <MemoryRouter>
        <DiagnosisResultsPanel
          running={false}
          error={null}
          support={support}
          patientId="7"
          patientName="Muhammad Ali Khan"
          onSave={vi.fn()}
          saving={false}
          saved={false}
          savedReportId={null}
          saveError={null}
          {...over}
        />
      </MemoryRouter>,
    );

  test("a diagnosis offers a follow-up only after it has been saved", () => {
    panel({ saved: false });
    expect(screen.queryByRole("button", { name: "Add follow-up" })).not.toBeInTheDocument();
  });

  test("a saved diagnosis offers a follow-up tied to the saved report, suggesting the top differential", () => {
    panel({ saved: true, savedReportId: 31 });
    fireEvent.click(screen.getByRole("button", { name: "Add follow-up" }));
    expect(screen.getByLabelText("What needs to happen")).toHaveValue("Follow up: Pneumonia");
  });

  const assessment = {
    id: 12,
    patientId: 7,
    mlAvailable: false,
    mlError: "x",
    topCategory: "high",
    disclaimer: "d",
    conditions: [
      { key: "diabetes", label: "Type 2 diabetes", category: "high", probability: null, summary: "s", interventions: [] },
      { key: "heart", label: "Heart disease", category: "low", probability: null, summary: "s", interventions: [] },
    ],
  };

  test("risk results offer a follow-up tied to the assessment, suggesting a review of the highest risk", () => {
    render(
      <MemoryRouter>
        <Step2_RiskResults assessment={assessment} patient={patient} onBack={vi.fn()} onNext={vi.fn()} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add follow-up" }));
    expect(screen.getByLabelText("What needs to happen")).toHaveValue("Review Type 2 diabetes risk");

    api.createFollowUp.mockResolvedValue({});
    fireEvent.click(screen.getByRole("button", { name: "Save follow-up" }));
    return waitFor(() =>
      expect(api.createFollowUp).toHaveBeenCalledWith("t", expect.objectContaining({ patientId: 7, sourceType: "risk", sourceId: 12 })),
    );
  });
});
