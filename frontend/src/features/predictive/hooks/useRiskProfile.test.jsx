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
}));

import * as api from "../services/predictiveService";
import { useRiskProfile } from "./usePredictive";

const stored = (patientId, over = {}) => ({ patientId, profile: { waistCm: null, ...over }, updatedAt: null, updatedById: null });

beforeEach(() => vi.resetAllMocks());

describe("useRiskProfile", () => {
  test("loads the profile of the selected patient", async () => {
    api.fetchRiskProfile.mockResolvedValue(stored(5));
    const { result } = renderHook(() => useRiskProfile("5"));
    await waitFor(() => expect(result.current.data).toEqual(stored(5)));
    expect(api.fetchRiskProfile).toHaveBeenCalledWith("t", "5");
  });

  test("saves with the token, then reloads the stored profile", async () => {
    api.fetchRiskProfile.mockResolvedValueOnce(stored(5)).mockResolvedValueOnce(stored(5, { waistCm: 99 }));
    api.saveRiskProfile.mockResolvedValue(stored(5, { waistCm: 99 }));
    const { result } = renderHook(() => useRiskProfile("5"));
    await waitFor(() => expect(result.current.data).not.toBeNull());

    let ok;
    await act(async () => {
      ok = await result.current.save({ waistCm: 99 });
    });
    expect(ok).toBe(true);
    expect(api.saveRiskProfile).toHaveBeenCalledWith("t", "5", { waistCm: 99 });
    await waitFor(() => expect(result.current.data.profile.waistCm).toBe(99));
    expect(result.current.saveError).toBeNull();
  });

  test("a failed save returns false and reports the error", async () => {
    api.fetchRiskProfile.mockResolvedValue(stored(5));
    api.saveRiskProfile.mockRejectedValue(new Error("waistCm must be between 40 and 200"));
    const { result } = renderHook(() => useRiskProfile("5"));
    await waitFor(() => expect(result.current.data).not.toBeNull());

    let ok;
    await act(async () => {
      ok = await result.current.save({ waistCm: 5 });
    });
    expect(ok).toBe(false);
    expect(result.current.saveError).toMatch(/between 40 and 200/);
    expect(result.current.isSaving).toBe(false);
  });

  test("another patient's save error is not shown under the selected patient", async () => {
    api.fetchRiskProfile.mockImplementation(async (_t, id) => stored(Number(id)));
    api.saveRiskProfile.mockRejectedValue(new Error("boom"));
    const { result, rerender } = renderHook(({ id }) => useRiskProfile(id), { initialProps: { id: "5" } });
    await waitFor(() => expect(result.current.data).not.toBeNull());
    await act(async () => {
      await result.current.save({ waistCm: 5 });
    });
    expect(result.current.saveError).toBe("boom");

    rerender({ id: "6" });
    expect(result.current.saveError).toBeNull();
    expect(result.current.data).toBeNull();
  });
});
