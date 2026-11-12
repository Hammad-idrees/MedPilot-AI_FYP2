import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("./services/patientRecordService", () => ({ saveDiagnosis: vi.fn() }));

import * as api from "./services/patientRecordService";
import { useSaveDiagnosis } from "./hooks/useSaveDiagnosis";

beforeEach(() => vi.resetAllMocks());

describe("useSaveDiagnosis", () => {
  test("exposes the id of the saved report so a follow-up can be attached to it", async () => {
    api.saveDiagnosis.mockResolvedValue({ report: { id: 31 } });
    const { result } = renderHook(() => useSaveDiagnosis());

    await act(() => result.current.save({ patientId: 7 }));

    expect(api.saveDiagnosis).toHaveBeenCalledWith("t", { patientId: 7 });
    expect(result.current).toMatchObject({ saved: true, reportId: 31, error: null });
  });

  test("a response without a report still counts as saved, with no id", async () => {
    api.saveDiagnosis.mockResolvedValue({});
    const { result } = renderHook(() => useSaveDiagnosis());

    await act(() => result.current.save({ patientId: 7 }));

    expect(result.current).toMatchObject({ saved: true, reportId: null });
  });

  test("a failed save reports the message and keeps no id", async () => {
    api.saveDiagnosis.mockRejectedValue(new Error("chiefComplaint is required"));
    const { result } = renderHook(() => useSaveDiagnosis());

    await act(() => result.current.save({ patientId: 7 }));

    expect(result.current).toMatchObject({ saved: false, reportId: null, error: "chiefComplaint is required" });
  });

  test("reset clears the saved state and the id", async () => {
    api.saveDiagnosis.mockResolvedValue({ report: { id: 5 } });
    const { result } = renderHook(() => useSaveDiagnosis());
    await act(() => result.current.save({ patientId: 7 }));

    act(() => result.current.reset());

    expect(result.current).toMatchObject({ saved: false, reportId: null, error: null });
  });
});
