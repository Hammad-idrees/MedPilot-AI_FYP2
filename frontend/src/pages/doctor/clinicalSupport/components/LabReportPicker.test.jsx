import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { LabReportPicker } from "./LabReportPicker";

const reports = [
  {
    id: 11,
    reportDate: "2026-09-30T00:00:00.000Z",
    labName: "City Lab",
    source: "OCR",
    results: [{ testName: "Hemoglobin" }, { testName: "Platelet Count" }],
    summary: { abnormalCount: 1, criticalCount: 0 },
  },
  {
    id: 12,
    reportDate: "2026-08-01T00:00:00.000Z",
    labName: null,
    source: "MANUAL",
    results: [{ testName: "HbA1c" }],
    summary: { abnormalCount: 0, criticalCount: 0 },
  },
];

function Harness({ initial = [], onChange = () => {} }) {
  const [ids, setIds] = useState(initial);
  return (
    <LabReportPicker
      patientId="5"
      reports={reports}
      isLoading={false}
      error={null}
      selectedIds={ids}
      onChange={(next) => {
        setIds(next);
        onChange(next);
      }}
    />
  );
}

describe("LabReportPicker", () => {
  test("nothing is attached by default, and the doctor is told no lab results will be used", () => {
    render(<Harness />);
    expect(screen.getByText(/None attached: the diagnosis will not use any lab results/)).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox").every((c) => !c.checked)).toBe(true);
    expect(screen.getByText(/scanned/)).toBeInTheDocument();
    expect(screen.getByText(/1 abnormal/)).toBeInTheDocument();
    expect(screen.getByText(/all normal/)).toBeInTheDocument();
  });

  test("the doctor can attach one report, several, or clear them all", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const [first, second] = screen.getAllByRole("checkbox");

    fireEvent.click(first);
    expect(onChange).toHaveBeenLastCalledWith([11]);
    expect(screen.getByText("1 of 2 attached")).toBeInTheDocument();
    expect(screen.getByText(/Every result in the selected reports, scanned or entered by hand, is used/)).toBeInTheDocument();

    fireEvent.click(second);
    expect(onChange).toHaveBeenLastCalledWith([11, 12]);

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onChange).toHaveBeenLastCalledWith([]);

    fireEvent.click(screen.getByRole("button", { name: "Attach all" }));
    expect(onChange).toHaveBeenLastCalledWith([11, 12]);
  });

  test("says when the patient has no lab reports", () => {
    render(<LabReportPicker patientId="5" reports={[]} isLoading={false} error={null} selectedIds={[]} onChange={() => {}} />);
    expect(screen.getByText("No lab reports on record for this patient.")).toBeInTheDocument();
  });
});
