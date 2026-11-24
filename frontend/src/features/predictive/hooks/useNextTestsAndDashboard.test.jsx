import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("../services/predictiveService", () => ({
  fetchCohort: vi.fn(),
  fetchHistory: vi.fn(),
  fetchInputs: vi.fn(),
  fetchModelCards: vi.fn(),
  runAssessment: vi.fn(),
  fetchRiskProfile: vi.fn(),
  saveRiskProfile: vi.fn(),
  fetchTrajectories: vi.fn(),
  fetchCareGaps: vi.fn(),
  createCareGapFollowUp: vi.fn(),
  fetchTriage: vi.fn(),
  fetchNextTests: vi.fn(),
  fetchMedicationRisks: vi.fn(),
  fetchDashboard: vi.fn(),
  fetchPerformance: vi.fn(),
  fetchRecalibration: vi.fn(),
  fetchRiskSettings: vi.fn(),
  fetchSettingsHistory: vi.fn(),
  saveRiskSettings: vi.fn(),
  proposeRecalibration: vi.fn(),
  activateRecalibration: vi.fn(),
  retireRecalibration: vi.fn(),
}));

import * as api from "../services/predictiveService";
import { useMedicationRisks, useNextTests } from "./usePredictive";
import { useClinicDashboard } from "./useRiskSettings";

beforeEach(() => vi.resetAllMocks());

describe("useNextTests", () => {
  test("does not call the server until it is enabled, because the request re-runs the model", async () => {
    api.fetchNextTests.mockResolvedValue({ patientId: 5, items: [] });
    const { result, rerender } = renderHook(({ enabled }) => useNextTests("5", enabled), { initialProps: { enabled: false } });
    expect(api.fetchNextTests).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();

    rerender({ enabled: true });
    await waitFor(() => expect(result.current.data).toEqual({ patientId: 5, items: [] }));
    expect(api.fetchNextTests).toHaveBeenCalledTimes(1);
    expect(api.fetchNextTests).toHaveBeenCalledWith("t", "5");
  });

  test("never shows one patient's answer under another", async () => {
    api.fetchNextTests.mockImplementation(async (_t, id) => ({ patientId: Number(id), items: [] }));
    const { result, rerender } = renderHook(({ id }) => useNextTests(id, true), { initialProps: { id: "1" } });
    await waitFor(() => expect(result.current.data?.patientId).toBe(1));
    rerender({ id: "2" });
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.data?.patientId).toBe(2));
  });

  test("keeps the server's message when the request fails", async () => {
    api.fetchNextTests.mockRejectedValue(new Error("You can only assess your assigned patients"));
    const { result } = renderHook(() => useNextTests("5", true));
    await waitFor(() => expect(result.current.error).toBe("You can only assess your assigned patients"));
  });
});

describe("useMedicationRisks", () => {
  test("loads for the selected patient", async () => {
    api.fetchMedicationRisks.mockResolvedValue({ patientId: 5, flags: [] });
    const { result } = renderHook(() => useMedicationRisks("5"));
    await waitFor(() => expect(result.current.data).toEqual({ patientId: 5, flags: [] }));
    expect(api.fetchMedicationRisks).toHaveBeenCalledWith("t", "5");
  });

  test("asks for nothing without a patient", () => {
    renderHook(() => useMedicationRisks(""));
    expect(api.fetchMedicationRisks).not.toHaveBeenCalled();
  });
});

describe("useClinicDashboard", () => {
  test("loads the overview once enabled", async () => {
    api.fetchDashboard.mockResolvedValue({ scope: "assigned" });
    const { result } = renderHook(() => useClinicDashboard(true));
    await waitFor(() => expect(result.current.data).toEqual({ scope: "assigned" }));
    expect(api.fetchDashboard).toHaveBeenCalledWith("t");
  });

  test("does not load while disabled", () => {
    renderHook(() => useClinicDashboard(false));
    expect(api.fetchDashboard).not.toHaveBeenCalled();
  });
});
