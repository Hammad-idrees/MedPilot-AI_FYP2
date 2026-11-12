import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, test, vi } from "vitest";

vi.mock("../auth/context/AuthContext", () => ({
  useAuth: () => ({ token: "t", user: { fullName: "Dr A" }, logout: vi.fn() }),
}));
vi.mock("../patients/hooks/useMyAssignedPatients", () => ({
  useMyAssignedPatients: () => ({ patients: [], isLoading: false, error: null, refresh: vi.fn() }),
}));
vi.mock("../clinicalSupport/hooks/useRunClinicalDiagnosis", () => ({
  useRunClinicalDiagnosis: () => ({ support: null, isLoading: false, error: null, runDiagnosis: vi.fn(), reset: vi.fn() }),
}));
vi.mock("../patientRecords/hooks/useSaveDiagnosis", () => ({
  useSaveDiagnosis: () => ({ save: vi.fn(), saving: false, saved: false, error: null, reset: vi.fn() }),
}));
vi.mock("../alerts/hooks/useUnreadAlertCount", () => ({
  useUnreadAlertCount: () => 0,
  ALERT_POLL_INTERVAL_MS: 30000,
  ALERTS_CHANGED_EVENT: "x",
}));

import { DoctorClinicalSupportPage } from "../../pages/doctor/clinicalSupport/DoctorClinicalSupportPage";

const renderWith = (state) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: "/doctor/clinical-support", state }]}>
      <DoctorClinicalSupportPage />
    </MemoryRouter>,
  );

describe("diagnosis form after a guided interview", () => {
  test("starts with the chief complaint, symptoms and notes from the interview", () => {
    renderWith({
      interview: {
        chiefComplaint: "Chest pain for 2 hours",
        symptomsText: "central chest pressure or tightness, diaphoresis",
        additionalNotes: "Guided interview: Severity: 8 /10.",
      },
    });

    expect(screen.getByLabelText(/^Chief complaint/)).toHaveValue("Chest pain for 2 hours");
    expect(screen.getByLabelText(/^Symptoms/)).toHaveValue("central chest pressure or tightness, diaphoresis");
    expect(screen.getByPlaceholderText(/Papilloedema/)).toHaveValue("Guided interview: Severity: 8 /10.");
    expect(screen.getByText("diaphoresis")).toBeInTheDocument();
  });

  test("is empty when opened normally", () => {
    renderWith(undefined);
    expect(screen.getByLabelText(/^Chief complaint/)).toHaveValue("");
    expect(screen.getByLabelText(/^Symptoms/)).toHaveValue("");
  });
});
