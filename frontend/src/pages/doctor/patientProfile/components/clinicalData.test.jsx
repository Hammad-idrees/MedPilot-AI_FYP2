import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { fmtDate, isAbnormalFlag } from "./clinicalDataFormat";
import { FlagBadge } from "./clinicalDataUi";

vi.mock("../../../../features/clinicalData/hooks/usePatientClinicalData", () => ({
  usePatientClinicalData: vi.fn(),
  useReferenceRanges: () => [],
  useLabTrend: () => null,
}));
vi.mock("../../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));

import { usePatientClinicalData } from "../../../../features/clinicalData/hooks/usePatientClinicalData";
import { ClinicalDataPanel } from "./ClinicalDataPanel";

const result = (id, flag) => ({ id, flag, testName: `Test ${id}`, value: 1, unit: "u", reportDate: "2026-09-01" });
const panelWith = (abnormalResults) => {
  usePatientClinicalData.mockReturnValue({
    data: { vitals: [], labReports: [], visits: [], abnormalResults },
    isLoading: false,
    error: null,
    refresh: vi.fn(),
  });
  return render(<ClinicalDataPanel patientId="1" />);
};

describe("format helpers", () => {
  test.each([
    ["LOW", true],
    ["CRITICAL_HIGH", true],
    ["NORMAL", false],
    ["NO_REFERENCE", false],
  ])("isAbnormalFlag(%s) is %s", (flag, expected) => {
    expect(isAbnormalFlag(flag)).toBe(expected);
  });

  test("fmtDate renders a dash for missing dates", () => {
    expect(fmtDate(null)).toBe("—");
    expect(fmtDate("2026-09-20")).toMatch(/20 Sep(t)? 2026/);
  });
});

describe("FlagBadge", () => {
  test("labels critical and unreferenced results distinctly", () => {
    render(
      <>
        <FlagBadge flag="CRITICAL_LOW" />
        <FlagBadge flag="NO_REFERENCE" />
      </>,
    );
    expect(screen.getByText("Critical low")).toBeInTheDocument();
    expect(screen.getByText("Reference not available")).toBeInTheDocument();
  });
});

describe("ClinicalDataPanel banner", () => {
  test("uses singular grammar for one critical result", () => {
    panelWith([result(1, "CRITICAL_HIGH")]);
    expect(screen.getByText("1 critical result needs attention")).toBeInTheDocument();
  });

  test("uses plural grammar for several critical results", () => {
    panelWith([result(1, "CRITICAL_HIGH"), result(2, "CRITICAL_LOW")]);
    expect(screen.getByText("2 critical results need attention")).toBeInTheDocument();
  });

  test("falls back to an abnormal notice when nothing is critical", () => {
    panelWith([result(1, "HIGH")]);
    expect(screen.getByText("1 abnormal result on file")).toBeInTheDocument();
  });

  test("shows no banner when everything is in range", () => {
    panelWith([]);
    expect(screen.queryByText(/abnormal|critical/i)).not.toBeInTheDocument();
  });
});
