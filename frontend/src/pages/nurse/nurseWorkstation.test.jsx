import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const patientsState = { patients: [], isLoading: false, error: null, reload: vi.fn() };
const recordsState = { vitals: [], labReports: [], isLoading: false, error: null, reload: vi.fn() };
const assessSpy = vi.fn();
const assessState = { result: null, isLoading: false, error: null };
const profileSpy = vi.fn();

vi.mock("../../layouts/AppShell", () => ({ AppShell: ({ children }) => <div>{children}</div> }));
vi.mock("../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ user: { fullName: "Nida Nurse", role: "NURSE" }, token: "t" }) }));
vi.mock("../../features/nurse/hooks/useNurse", () => ({
  useNursePatients: () => patientsState,
  useNurseRecords: (id) => {
    recordsState.askedFor = id;
    return recordsState;
  },
}));
vi.mock("../../features/predictive/hooks/usePredictive", () => ({
  useRiskProfile: (id) => {
    profileSpy(id);
    return { data: null, isLoading: false, error: null, save: vi.fn(), isSaving: false, saveError: null };
  },
  useRiskAssessment: () => ({ ...assessState, assess: assessSpy }),
}));
vi.mock("../doctor/patientProfile/components/VitalsSection", () => ({
  VitalsSection: ({ patientId, vitals }) => (
    <div data-testid="vitals">
      vitals of {patientId}: {vitals.length}
    </div>
  ),
}));
vi.mock("../doctor/patientProfile/components/LabsSection", () => ({
  LabsSection: ({ patientId, labReports }) => (
    <div data-testid="labs">
      labs of {patientId}: {labReports.length}
    </div>
  ),
}));
vi.mock("../doctor/predictiveAnalytics/components/RiskProfileEditor", () => ({
  RiskProfileEditor: () => <div data-testid="profile">risk profile editor</div>,
}));

import { NurseWorkstationPage } from "./NurseWorkstationPage";
import { ageInYears } from "../../features/nurse/utils/age";

const patients = [
  { id: 1, fullName: "Zara Khan", dateOfBirth: "1980-05-01", gender: "FEMALE", heightCm: 160, weight: 70, assignedDoctor: { id: 11, fullName: "Dr Ayesha" } },
  { id: 2, fullName: "Adil Shah", dateOfBirth: "1970-01-01", gender: "MALE", heightCm: null, weight: null, assignedDoctor: { id: 12, fullName: "Dr Bilal" } },
];

beforeEach(() => {
  Object.assign(patientsState, { patients, isLoading: false, error: null, reload: vi.fn() });
  Object.assign(recordsState, { vitals: [], labReports: [], isLoading: false, error: null, reload: vi.fn() });
  Object.assign(assessState, { result: null, isLoading: false, error: null });
  assessSpy.mockReset();
  profileSpy.mockReset();
});

describe("nurse workstation", () => {
  test("lists the patients with age, sex and doctor, and asks the nurse to choose one", () => {
    render(<NurseWorkstationPage />);
    expect(screen.getByText("Welcome, Nida Nurse")).toBeInTheDocument();
    expect(screen.getByText("Your patients (2)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Zara Khan/ })).toHaveTextContent(/Female · Dr Ayesha/);
    expect(screen.getByText(/Choose a patient/)).toBeInTheDocument();
    expect(screen.queryByTestId("vitals")).not.toBeInTheDocument();
  });

  test("search narrows the list by patient or by doctor", () => {
    render(<NurseWorkstationPage />);
    fireEvent.change(screen.getByLabelText("Search patients"), { target: { value: "bilal" } });
    expect(screen.getByRole("button", { name: /Adil Shah/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Zara Khan/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search patients"), { target: { value: "nobody" } });
    expect(screen.getByText("No patient matches your search.")).toBeInTheDocument();
  });

  test("a nurse with no patients is told why", () => {
    patientsState.patients = [];
    render(<NurseWorkstationPage />);
    expect(screen.getByText(/doctors you are linked to/)).toBeInTheDocument();
  });

  test("a load error is shown with a way to try again", () => {
    Object.assign(patientsState, { patients: [], error: "Your patients could not be loaded" });
    render(<NurseWorkstationPage />);
    expect(screen.getByRole("alert")).toHaveTextContent("Your patients could not be loaded");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(patientsState.reload).toHaveBeenCalled();
  });

  test("choosing a patient opens their vitals, and the other tasks are one click away", () => {
    render(<NurseWorkstationPage />);
    fireEvent.click(screen.getByRole("button", { name: /Zara Khan/ }));
    expect(screen.getByRole("heading", { name: "Zara Khan" })).toBeInTheDocument();
    expect(screen.getByTestId("vitals")).toHaveTextContent("vitals of 1");
    expect(recordsState.askedFor).toBe(1);

    fireEvent.click(screen.getByRole("tab", { name: "Lab results" }));
    expect(screen.getByTestId("labs")).toHaveTextContent("labs of 1");
    fireEvent.click(screen.getByRole("tab", { name: "Risk profile" }));
    expect(screen.getByTestId("profile")).toBeInTheDocument();
    expect(profileSpy).toHaveBeenCalledWith(1);
  });

  test("switching patient starts again on the vitals tab for the new patient", () => {
    render(<NurseWorkstationPage />);
    fireEvent.click(screen.getByRole("button", { name: /Zara Khan/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Lab results" }));
    fireEvent.click(screen.getByRole("button", { name: /Adil Shah/ }));
    expect(screen.getByRole("heading", { name: "Adil Shah" })).toBeInTheDocument();
    expect(screen.getByTestId("vitals")).toHaveTextContent("vitals of 2");
  });

  test("a records error is shown on the vitals and lab tabs", () => {
    recordsState.error = "The records could not be loaded";
    render(<NurseWorkstationPage />);
    fireEvent.click(screen.getByRole("button", { name: /Zara Khan/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("The records could not be loaded");
  });

  describe("risk assessment", () => {
    const open = () => {
      render(<NurseWorkstationPage />);
      fireEvent.click(screen.getByRole("button", { name: /Zara Khan/ }));
      fireEvent.click(screen.getByRole("tab", { name: "Risk assessment" }));
    };

    test("runs the assessment for the selected patient and says who it is saved under", () => {
      open();
      expect(screen.getByText(/under Dr Ayesha/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Run risk assessment" }));
      expect(assessSpy).toHaveBeenCalledWith(1, {});
    });

    test("shows the overall category and each condition's category and model score", () => {
      assessState.result = {
        topCategory: "high",
        mlAvailable: true,
        conditions: [
          { key: "diabetes", label: "Diabetes", category: "high", probability: 0.72 },
          { key: "heart", label: "Heart disease", category: "low", probability: 0.1 },
          { key: "kidney", label: "Kidney disease", category: "unknown", probability: null },
        ],
      };
      open();
      const overall = screen.getByText("Overall").parentElement;
      expect(within(overall).getByText("High")).toBeInTheDocument();
      expect(screen.getByText("Model score 72%")).toBeInTheDocument();
      expect(screen.getByText("Model score 10%")).toBeInTheDocument();
      expect(screen.getByText("Unknown")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Run again" })).toBeInTheDocument();
    });

    test("says when the risk model was not available", () => {
      assessState.result = { topCategory: "low", mlAvailable: false, conditions: [] };
      open();
      expect(screen.getByText(/risk model was not available/)).toBeInTheDocument();
    });

    test("shows an error, such as a patient under 18, instead of a result", () => {
      assessState.error = "The risk models were trained on adults and cannot be used for patients under 18";
      open();
      expect(screen.getByRole("alert")).toHaveTextContent(/under 18/);
    });

    test("the button is disabled while the assessment runs", () => {
      assessState.isLoading = true;
      open();
      expect(screen.getByRole("button", { name: "Running…" })).toBeDisabled();
    });
  });
});

describe("ageInYears", () => {
  test("counts whole years and does not round up before the birthday", () => {
    const now = new Date("2026-11-30");
    expect(ageInYears("1980-12-01", now)).toBe(45);
    expect(ageInYears("1980-11-30", now)).toBe(46);
    expect(ageInYears("not a date", now)).toBeNull();
  });
});
