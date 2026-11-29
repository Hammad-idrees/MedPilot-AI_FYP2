import { act, renderHook, waitFor } from "@testing-library/react";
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
}));

import * as api from "../services/predictiveService";
import { useCareGaps, useCohortTriage, usePatientTrajectories } from "./usePredictive";

const gaps = (patientId, openFollowUp = null) => ({ patientId, gaps: [{ ruleId: "uacr-annual", status: "overdue", openFollowUp }] });

beforeEach(() => vi.resetAllMocks());

describe("useCareGaps", () => {
  test("loads the gaps of the selected patient", async () => {
    api.fetchCareGaps.mockResolvedValue(gaps(5));
    const { result } = renderHook(() => useCareGaps("5"));
    await waitFor(() => expect(result.current.data).toEqual(gaps(5)));
    expect(api.fetchCareGaps).toHaveBeenCalledWith("t", "5");
  });

  test("adds a follow-up with the rule id, then reloads so the gap shows it", async () => {
    api.fetchCareGaps.mockResolvedValueOnce(gaps(5)).mockResolvedValueOnce(gaps(5, { id: 1, dueDate: "2026-12-01" }));
    api.createCareGapFollowUp.mockResolvedValue({ created: true });
    const { result } = renderHook(() => useCareGaps("5"));
    await waitFor(() => expect(result.current.data).not.toBeNull());

    let ok;
    await act(async () => {
      ok = await result.current.addFollowUp("uacr-annual");
    });
    expect(ok).toBe(true);
    expect(api.createCareGapFollowUp).toHaveBeenCalledWith("t", "5", "uacr-annual");
    await waitFor(() => expect(result.current.data.gaps[0].openFollowUp).toEqual({ id: 1, dueDate: "2026-12-01" }));
    expect(result.current.pendingRuleId).toBeNull();
    expect(result.current.actionError).toBeNull();
  });

  test("a failure returns false and names the rule it failed for", async () => {
    api.fetchCareGaps.mockResolvedValue(gaps(5));
    api.createCareGapFollowUp.mockRejectedValue(new Error("This check is not currently a care gap for this patient"));
    const { result } = renderHook(() => useCareGaps("5"));
    await waitFor(() => expect(result.current.data).not.toBeNull());

    let ok;
    await act(async () => {
      ok = await result.current.addFollowUp("uacr-annual");
    });
    expect(ok).toBe(false);
    expect(result.current.actionError).toEqual({ ruleId: "uacr-annual", message: "This check is not currently a care gap for this patient" });
  });

  test("an error for one patient is not shown under another", async () => {
    api.fetchCareGaps.mockImplementation(async (_t, id) => gaps(Number(id)));
    api.createCareGapFollowUp.mockRejectedValue(new Error("nope"));
    const { result, rerender } = renderHook(({ id }) => useCareGaps(id), { initialProps: { id: "5" } });
    await waitFor(() => expect(result.current.data).not.toBeNull());
    await act(async () => {
      await result.current.addFollowUp("uacr-annual");
    });
    expect(result.current.actionError).not.toBeNull();

    rerender({ id: "6" });
    expect(result.current.actionError).toBeNull();
    expect(result.current.data).toBeNull();
  });
});

describe("usePatientTrajectories", () => {
  test("loads the trajectories of the selected patient", async () => {
    api.fetchTrajectories.mockResolvedValue({ patientId: 5, measures: [] });
    const { result } = renderHook(() => usePatientTrajectories("5"));
    await waitFor(() => expect(result.current.data).toEqual({ patientId: 5, measures: [] }));
    expect(api.fetchTrajectories).toHaveBeenCalledWith("t", "5");
  });

  test("does not load anything without a patient", () => {
    renderHook(() => usePatientTrajectories(""));
    expect(api.fetchTrajectories).not.toHaveBeenCalled();
  });
});

describe("useCohortTriage", () => {
  test("loads nothing until it is enabled", () => {
    renderHook(() => useCohortTriage(false));
    expect(api.fetchTriage).not.toHaveBeenCalled();
  });

  test("loads once enabled and reports a failure", async () => {
    api.fetchTriage.mockResolvedValueOnce({ patients: [] });
    const { result, rerender } = renderHook(({ on }) => useCohortTriage(on), { initialProps: { on: false } });
    rerender({ on: true });
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.data).toEqual({ patients: [] }));
    expect(result.current.isLoading).toBe(false);

    api.fetchTriage.mockRejectedValueOnce(new Error("down"));
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.error).toBe("down"));
  });
});
