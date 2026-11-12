import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../auth/context/AuthContext", () => ({
  useAuth: () => ({ token: "t", user: { fullName: "Dr A" }, logout: vi.fn() }),
}));
vi.mock("./services/interviewService", () => ({
  listInterviews: vi.fn(),
  getInterview: vi.fn(),
  summarizeInterview: vi.fn(),
}));
vi.mock("../alerts/hooks/useUnreadAlertCount", () => ({
  useUnreadAlertCount: () => 0,
  ALERT_POLL_INTERVAL_MS: 30000,
  ALERTS_CHANGED_EVENT: "x",
}));

import * as api from "./services/interviewService";
import { DoctorInterviewPage } from "../../pages/doctor/interview/DoctorInterviewPage";

const reviewStatus = { reviewed: false, label: "Draft: not yet reviewed by a clinician", message: "Curated teaching content." };

const tree = {
  id: "chest-pain",
  complaint: "Chest pain",
  summary: "s",
  sources: [],
  durationQuestion: "duration",
  reviewStatus,
  questions: [
    { id: "duration", type: "number", text: "How many hours has the pain been present?", unit: "hours", min: 0, max: 720 },
    {
      id: "character",
      type: "choice",
      text: "What does the pain feel like?",
      options: [
        { value: "pressure", label: "Pressure or tightness" },
        { value: "pleuritic", label: "Sharp, worse on breathing" },
      ],
    },
    {
      id: "radiation",
      type: "multi",
      text: "Does it spread anywhere?",
      showIf: { q: "character", in: ["pressure"] },
      options: [
        { value: "arm", label: "Left arm" },
        { value: "none", label: "Stays in the chest", none: true },
      ],
    },
    { id: "exertion", type: "yesno", text: "Is it brought on by exertion?" },
  ],
};

const summary = (over = {}) => ({
  interviewId: "chest-pain",
  chiefComplaint: "Chest pain for 2 hours",
  symptoms: ["central chest pressure or tightness"],
  symptomsText: "central chest pressure or tightness",
  notes: "Guided interview: Character: Pressure or tightness.",
  redFlags: [],
  hasEmergency: false,
  answered: 2,
  totalQuestions: 4,
  reviewStatus,
  ...over,
});

function Landing() {
  const { state } = useLocation();
  return <div data-testid="diagnosis">{JSON.stringify(state)}</div>;
}

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/doctor/interview"]}>
      <Routes>
        <Route path="/doctor/interview" element={<DoctorInterviewPage />} />
        <Route path="/doctor/clinical-support" element={<Landing />} />
      </Routes>
    </MemoryRouter>,
  );

const startChestPain = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /Chest pain/ }));
  await screen.findByText("How many hours has the pain been present?");
};
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));

beforeEach(() => {
  vi.resetAllMocks();
  api.listInterviews.mockResolvedValue({ interviews: [{ id: "chest-pain", complaint: "Chest pain", summary: "Character and onset" }] });
  api.getInterview.mockResolvedValue({ interview: tree });
});

describe("DoctorInterviewPage", () => {
  test("offers the available complaints", async () => {
    renderPage();
    expect(await screen.findByRole("button", { name: /Chest pain/ })).toBeInTheDocument();
    expect(api.getInterview).not.toHaveBeenCalled();
  });

  test("walks through the questions, then sends only what was answered", async () => {
    api.summarizeInterview.mockResolvedValue({ summary: summary() });
    renderPage();
    await startChestPain();

    expect(screen.getByText("Question 1 of 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    type("How many hours has the pain been present?", "2");
    next();

    fireEvent.click(await screen.findByLabelText("Pressure or tightness"));
    next();

    // choosing "pressure" opened the radiation question
    expect(await screen.findByText("Does it spread anywhere?")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Left arm"));
    next();

    fireEvent.click(await screen.findByLabelText("Yes"));
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));

    await screen.findByText("Chest pain for 2 hours");
    expect(api.summarizeInterview).toHaveBeenCalledWith("t", "chest-pain", {
      duration: 2,
      character: "pressure",
      radiation: ["arm"],
      exertion: "yes",
    });
  });

  test("a different answer removes the branch, so its question is not asked", async () => {
    renderPage();
    await startChestPain();
    type("How many hours has the pain been present?", "1");
    next();
    fireEvent.click(await screen.findByLabelText("Sharp, worse on breathing"));
    next();

    expect(await screen.findByText("Is it brought on by exertion?")).toBeInTheDocument();
    expect(screen.queryByText("Does it spread anywhere?")).not.toBeInTheDocument();
    expect(screen.getByText("Question 3 of 3")).toBeInTheDocument();
  });

  test("the none option clears the other ticks", async () => {
    renderPage();
    await startChestPain();
    type("How many hours has the pain been present?", "1");
    next();
    fireEvent.click(await screen.findByLabelText("Pressure or tightness"));
    next();

    fireEvent.click(await screen.findByLabelText("Left arm"));
    fireEvent.click(screen.getByLabelText("Stays in the chest"));
    expect(screen.getByLabelText("Left arm")).not.toBeChecked();
    expect(screen.getByLabelText("Stays in the chest")).toBeChecked();
  });

  test("skipping the last question does not send its earlier answer", async () => {
    api.summarizeInterview.mockResolvedValue({ summary: summary() });
    renderPage();
    await startChestPain();
    type("How many hours has the pain been present?", "1");
    next();
    fireEvent.click(await screen.findByLabelText("Sharp, worse on breathing"));
    next();

    fireEvent.click(await screen.findByLabelText("Yes"));
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));

    await waitFor(() => expect(api.summarizeInterview).toHaveBeenCalled());
    expect(api.summarizeInterview).toHaveBeenCalledWith("t", "chest-pain", { duration: 1, character: "pleuritic" });
  });

  test("Back returns to the previous question and keeps its answer", async () => {
    renderPage();
    await startChestPain();
    type("How many hours has the pain been present?", "4");
    next();
    await screen.findByText("What does the pain feel like?");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByLabelText("How many hours has the pain been present?")).toHaveValue(4);
  });

  test("shows an emergency flag as an alert next to the unreviewed-content notice", async () => {
    api.summarizeInterview.mockResolvedValue({
      summary: summary({ redFlags: [{ id: "acs", level: "emergency", message: "Possible acute coronary syndrome." }], hasEmergency: true }),
    });
    renderPage();
    await startChestPain();
    for (let i = 0; i < 4; i += 1) fireEvent.click(screen.getByRole("button", { name: /Skip/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Emergency: Possible acute coronary syndrome.");
    expect(screen.getByRole("note")).toHaveTextContent("not yet reviewed by a clinician");
  });

  test("with no red flags it says that is not reassurance", async () => {
    api.summarizeInterview.mockResolvedValue({ summary: summary() });
    renderPage();
    await startChestPain();
    for (let i = 0; i < 4; i += 1) fireEvent.click(screen.getByRole("button", { name: /Skip/ }));
    expect(await screen.findByText(/does not rule anything out/)).toBeInTheDocument();
  });

  test("hands the history to the diagnosis form", async () => {
    api.summarizeInterview.mockResolvedValue({ summary: summary() });
    renderPage();
    await startChestPain();
    for (let i = 0; i < 4; i += 1) fireEvent.click(screen.getByRole("button", { name: /Skip/ }));

    fireEvent.click(await screen.findByRole("button", { name: "Use in the diagnosis form" }));

    const handed = JSON.parse((await screen.findByTestId("diagnosis")).textContent);
    expect(handed).toEqual({
      interview: {
        chiefComplaint: "Chest pain for 2 hours",
        symptomsText: "central chest pressure or tightness",
        additionalNotes: "Guided interview: Character: Pressure or tightness.",
      },
    });
  });

  test("shows the server's message when the summary fails and lets the doctor retry", async () => {
    api.summarizeInterview.mockRejectedValueOnce(new Error("Invalid answer to \"duration\""));
    renderPage();
    await startChestPain();
    for (let i = 0; i < 4; i += 1) fireEvent.click(screen.getByRole("button", { name: /Skip/ }));

    expect(await screen.findByText(/Invalid answer to "duration"/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Skip/ })).toBeEnabled();
  });

  test("a failure to load the list is shown", async () => {
    api.listInterviews.mockRejectedValue(new Error("Request failed"));
    renderPage();
    expect(await screen.findByText("Request failed")).toBeInTheDocument();
  });
});
