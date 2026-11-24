import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("../services/predictiveService", () => ({
  activateRecalibration: vi.fn(),
  fetchPerformance: vi.fn(),
  fetchRecalibration: vi.fn(),
  fetchRiskSettings: vi.fn(),
  fetchSettingsHistory: vi.fn(),
  proposeRecalibration: vi.fn(),
  retireRecalibration: vi.fn(),
  saveRiskSettings: vi.fn(),
}));

import * as api from "../services/predictiveService";
import { usePerformance, useRecalibration, useRiskSettings } from "./useRiskSettings";

beforeEach(() => vi.resetAllMocks());

describe("usePerformance", () => {
  test("fetches nothing until enabled", async () => {
    api.fetchPerformance.mockResolvedValue({ conditions: [] });
    const { result, rerender } = renderHook(({ on }) => usePerformance(on), { initialProps: { on: false } });
    expect(api.fetchPerformance).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);

    rerender({ on: true });
    await waitFor(() => expect(result.current.data).toEqual({ conditions: [] }));
    expect(api.fetchPerformance).toHaveBeenCalledWith("t");
  });

  test("keeps the server's message when the request fails", async () => {
    api.fetchPerformance.mockRejectedValue(new Error("Access denied"));
    const { result } = renderHook(() => usePerformance(true));
    await waitFor(() => expect(result.current.error).toBe("Access denied"));
    expect(result.current.data).toBeNull();
  });
});

describe("useRiskSettings", () => {
  const load = () => {
    api.fetchRiskSettings.mockResolvedValue({ version: 1 });
    api.fetchSettingsHistory.mockResolvedValue({ history: [] });
  };

  test("saves, reports the version and reloads settings and history", async () => {
    load();
    api.saveRiskSettings.mockResolvedValue({ version: 2 });
    const { result } = renderHook(() => useRiskSettings());
    await waitFor(() => expect(result.current.settings.data).toEqual({ version: 1 }));

    let ok;
    await act(async () => {
      ok = await result.current.save({ reason: "r", followUpWindowDays: 60 });
    });
    expect(ok).toBe(true);
    expect(api.saveRiskSettings).toHaveBeenCalledWith("t", { reason: "r", followUpWindowDays: 60 });
    expect(result.current.savedVersion).toBe(2);
    await waitFor(() => expect(api.fetchRiskSettings).toHaveBeenCalledTimes(2));
    expect(api.fetchSettingsHistory).toHaveBeenCalledTimes(2);
  });

  test("a refused save keeps the server's reasons and does not reload", async () => {
    load();
    const refusal = Object.assign(new Error("diabetes band: mediumFrom must be between 0.1 and 0.5"), { data: { errors: [{ message: "diabetes band: mediumFrom must be between 0.1 and 0.5" }] } });
    api.saveRiskSettings.mockRejectedValue(refusal);
    const { result } = renderHook(() => useRiskSettings());
    await waitFor(() => expect(result.current.settings.data).not.toBeNull());

    let ok;
    await act(async () => {
      ok = await result.current.save({ reason: "r" });
    });
    expect(ok).toBe(false);
    expect(result.current.error).toMatch(/mediumFrom must be between/);
    expect(result.current.errors).toEqual([{ message: "diabetes band: mediumFrom must be between 0.1 and 0.5" }]);
    expect(result.current.savedVersion).toBeNull();
    expect(api.fetchRiskSettings).toHaveBeenCalledTimes(1);
  });
});

describe("useRecalibration", () => {
  test("activation sends the id, then reloads the status with a notice", async () => {
    api.fetchRecalibration.mockResolvedValue({ conditions: [] });
    api.activateRecalibration.mockResolvedValue({ recalibration: { id: 5 } });
    const { result } = renderHook(() => useRecalibration());
    await waitFor(() => expect(result.current.status.data).not.toBeNull());

    await act(async () => {
      await result.current.activate(5);
    });
    expect(api.activateRecalibration).toHaveBeenCalledWith("t", 5);
    expect(result.current.notice).toMatch(/Activated/);
    await waitFor(() => expect(api.fetchRecalibration).toHaveBeenCalledTimes(2));
  });

  test("a proposal that cannot be made shows the reason as the notice", async () => {
    api.fetchRecalibration.mockResolvedValue({ conditions: [] });
    api.proposeRecalibration.mockResolvedValue({ proposed: false, reason: "needs at least 100 patients with a later abnormal result" });
    const { result } = renderHook(() => useRecalibration());
    await waitFor(() => expect(result.current.status.data).not.toBeNull());
    await act(async () => {
      await result.current.propose("kidney");
    });
    expect(api.proposeRecalibration).toHaveBeenCalledWith("t", "kidney");
    expect(result.current.notice).toBe("needs at least 100 patients with a later abnormal result");
  });

  test("a failed action shows its message", async () => {
    api.fetchRecalibration.mockResolvedValue({ conditions: [] });
    api.retireRecalibration.mockRejectedValue(new Error("This recalibration is already retired"));
    const { result } = renderHook(() => useRecalibration());
    await waitFor(() => expect(result.current.status.data).not.toBeNull());
    await act(async () => {
      await result.current.retire(3);
    });
    expect(result.current.error).toBe("This recalibration is already retired");
    expect(result.current.busy).toBeNull();
  });
});
