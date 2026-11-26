import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { PublishedScoresPanel } from "./PublishedScoresPanel";
import { Step1_PatientInput } from "./Step1_PatientInput";

// the other panels have their own tests and need the auth context
vi.mock("./NextTestsPanel", () => ({ NextTestsPanel: () => null }));

const kfre = (over = {}) => ({
  id: "kfre",
  name: "Kidney Failure Risk Equation (4-variable)",
  status: "ok",
  value: 28.1,
  unit: "% 5-year kidney failure risk",
  category: "High 5-year risk (15% or more)",
  level: "high",
  inputsUsed: [
    { name: "creatinine", value: 2.5 },
    { name: "uacr", value: 300 },
  ],
  missingInputs: [],
  limits: "Limits X",
  source: "Source X",
  notes: [],
  details: { egfr: 26.9, egfrEquation: "CKD-EPI 2009", twoYearPercent: 8.2, fiveYearPercent: 28.1 },
  inputDates: {
    creatinine: { date: "2026-11-16T00:00:00.000Z", ageDays: 10, source: "lab", stale: false },
    uacr: { date: "2025-07-14T00:00:00.000Z", ageDays: 500, source: "lab", stale: true },
  },
  oldestInputDate: "2025-07-14T00:00:00.000Z",
  stale: false,
  staleInputs: [],
  staleNote: null,
  ...over,
});

const STALE_NOTE = "Based on an old result: urine albumin-to-creatinine ratio from 2025-07-14 (500 days old). The value is kept, but recompute this score with a fresh result.";

describe("published scores panel: old inputs and the pre-assessment preview", () => {
  test("a stale score keeps its value and says which input is old and that it should be recomputed", () => {
    render(<PublishedScoresPanel scores={[kfre({ stale: true, staleNote: STALE_NOTE, staleInputs: [{ name: "uacr", label: "Urine albumin-to-creatinine ratio", ageDays: 500 }] })]} />);
    const card = screen.getByRole("article", { name: /Kidney Failure Risk/ });
    expect(within(card).getByText("28.1")).toBeInTheDocument();
    expect(within(card).getByRole("note")).toHaveTextContent(/Old result\..*urine albumin-to-creatinine ratio from 2025-07-14 \(500 days old\).*recompute this score with a fresh result/);
    // the used inputs carry their dates, and only the old one is marked old
    expect(within(card).getByText(/UACR 300 mg\/g \(14 Jul 2025, old\)/)).toBeInTheDocument();
    expect(within(card).getByText(/Creatinine 2\.5 mg\/dL \(16 Nov 2026\)/)).toBeInTheDocument();
  });

  test("a fresh score shows no old-result note", () => {
    render(<PublishedScoresPanel scores={[kfre({ inputDates: { creatinine: { date: "2026-11-16T00:00:00.000Z", stale: false } } })]} />);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.queryByText(/Old result/)).not.toBeInTheDocument();
  });

  test("a score typed by the clinician has no date and is not marked", () => {
    render(<PublishedScoresPanel scores={[kfre({ inputDates: {} })]} />);
    expect(screen.getByText(/Creatinine 2\.5 mg\/dL, UACR 300 mg\/g/)).toBeInTheDocument();
  });

  test("the kidney line names the eGFR equation it used", () => {
    render(<PublishedScoresPanel scores={[kfre()]} />);
    expect(screen.getByText(/8\.2% in 2 years, 28\.1% in 5 years \(eGFR 26\.9, CKD-EPI 2009\)/)).toBeInTheDocument();
  });

  test("the preview says nothing was run or saved", () => {
    render(<PublishedScoresPanel scores={[kfre()]} preview />);
    expect(screen.getByText(/No model was run and nothing was saved/)).toBeInTheDocument();
  });

  test("while loading it shows a busy placeholder, and an error is announced", () => {
    const { rerender, container } = render(<PublishedScoresPanel scores={undefined} isLoading />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    rerender(<PublishedScoresPanel scores={undefined} error="Could not load" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load");
  });
});

describe("data-input step shows the published scores before any assessment", () => {
  const cohort = { isLoading: false, error: null, patients: [{ id: 1, fullName: "Ali Khan", age: 60, latest: null }] };
  const inputs = {
    data: { patient: { id: 1, fullName: "Ali Khan" }, features: { age: 60 }, provenance: {}, heightCm: null, weightKg: 80 },
    isLoading: false,
    error: null,
  };
  const base = { cohort, patientId: "1", inputs, edited: {}, isRunning: false, runError: null, onPatientChange: vi.fn(), onEdit: vi.fn(), onRun: vi.fn() };

  test("renders the scores from the preview endpoint next to the profile", () => {
    render(<Step1_PatientInput {...base} publishedScores={{ data: { publishedScores: [kfre()] }, isLoading: false, error: null }} />);
    expect(screen.getByRole("article", { name: /Kidney Failure Risk/ })).toBeInTheDocument();
    expect(screen.getByText(/the scores update when you save the profile/)).toBeInTheDocument();
  });

  test("shows nothing for the panel until a patient is selected", () => {
    render(<Step1_PatientInput {...base} patientId="" publishedScores={{ data: { publishedScores: [kfre()] }, isLoading: false, error: null }} />);
    expect(screen.queryByRole("article", { name: /Kidney Failure Risk/ })).not.toBeInTheDocument();
  });
});

describe("page: the preview is read again after the risk profile is saved", () => {
  const state = { refresh: vi.fn(), save: vi.fn() };

  beforeEach(() => {
    state.refresh = vi.fn();
    state.save = vi.fn().mockResolvedValue(true);
    vi.resetModules();
    vi.doMock("../../../../features/predictive/hooks/usePredictive", () => ({
      useRiskCohort: () => ({ isLoading: false, error: null, refresh: () => {}, patients: [{ id: 1, fullName: "Ali Khan", age: 60, latest: null }] }),
      usePatientRiskInputs: () => ({
        data: { patient: { id: 1, fullName: "Ali Khan" }, features: { age: 60 }, provenance: {}, heightCm: null, weightKg: 88 },
        isLoading: false,
        error: null,
      }),
      useRiskHistory: () => ({ data: { assessments: [] }, isLoading: false, refresh: () => {} }),
      useRiskProfile: () => ({
        data: { patientId: 1, profile: { smokingStatus: null, familyHistoryDiabetes: null, familyHistoryPrematureCvd: null, waistCm: null, physicalActivity: null, onBpTreatment: null, hasDiabetes: null }, updatedAt: null },
        isLoading: false,
        error: null,
        save: state.save,
        isSaving: false,
        saveError: null,
      }),
      usePublishedScores: () => ({ data: { publishedScores: [kfre()] }, isLoading: false, error: null, refresh: state.refresh }),
      usePatientTrajectories: () => ({ data: null, isLoading: false, error: null }),
      useCareGaps: () => ({ data: null, isLoading: false, error: null, addFollowUp: async () => true, pendingRuleId: null, actionError: null }),
      useCohortTriage: () => ({ data: null, isLoading: false, error: null, refresh: () => {} }),
      useNextTests: () => ({ data: null, isLoading: false, error: null }),
      useMedicationRisks: () => ({ data: null, isLoading: false, error: null }),
      useRiskAssessment: () => ({ result: null, isLoading: false, error: null, assess: async () => null, reset: () => {} }),
    }));
    vi.doMock("../../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ user: { fullName: "Dr" }, logout: () => {}, token: "t" }) }));
    vi.doMock("../../dashboard/components/DoctorTopNavbar", () => ({ DoctorTopNavbar: () => null }));
    vi.doMock("../../../../features/predictive/components/ClinicOverview", () => ({ ClinicOverview: () => null }));
    vi.doMock("./ModelPerformancePanel", () => ({ ModelPerformancePanel: () => null }));
  });

  const renderPage = async () => {
    const { MemoryRouter } = await import("react-router-dom");
    const { default: Page } = await import("../DoctorPredictiveAnalyticsPage");
    render(
      <MemoryRouter initialEntries={["/?patient=1"]}>
        <Page />
      </MemoryRouter>,
    );
  };

  test("saving the profile refreshes the published scores; a failed save does not", async () => {
    await renderPage();
    expect(screen.getByRole("article", { name: /Kidney Failure Risk/ })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Waist/i), { target: { value: "102" } });
    fireEvent.click(screen.getByRole("button", { name: "Save risk profile" }));
    await waitFor(() => expect(state.save).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(state.refresh).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Saved\. The published scores below have been updated/)).toBeInTheDocument();

    state.refresh.mockClear();
    state.save.mockResolvedValue(false);
    fireEvent.change(screen.getByLabelText(/^Waist/i), { target: { value: "99" } });
    fireEvent.click(screen.getByRole("button", { name: "Save risk profile" }));
    await waitFor(() => expect(state.save).toHaveBeenCalledTimes(2));
    expect(state.refresh).not.toHaveBeenCalled();
  });
});
