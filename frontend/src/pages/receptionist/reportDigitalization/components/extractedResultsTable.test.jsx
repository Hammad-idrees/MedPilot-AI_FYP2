import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { ExtractedResultsTable } from "./ExtractedResultsTable";

const row = (over = {}) => ({
  id: "r1", testName: "Haemoglobin", value: "13.2", unit: "g/dL", referenceRange: "12.0 - 16.0", status: "normal", confidence: 95,
  qualifier: null, unitSource: "report", printedUnit: "g/dL", unitRecognised: true, ...over,
});

const renderTable = (rows, props = {}) =>
  render(<ExtractedResultsTable rows={rows} onUpdate={vi.fn()} onDeleteRow={vi.fn()} onAddRow={vi.fn()} editMode={false} {...props} />);

describe("ExtractedResultsTable: what the reviewer must not miss", () => {
  test("a bound is shown with its sign, so '>100' is never read as exactly 100", () => {
    renderTable([row({ testName: "TSH", value: "100", unit: "mIU/L", qualifier: ">" })]);
    expect(screen.getByText("> 100")).toBeInTheDocument();
  });

  test("a unit taken from the catalogue because the printed one was unreadable says so and asks for confirmation", () => {
    renderTable([row({ unit: "g/dL", unitSource: "catalogue", printedUnit: "P/6", unitRecognised: false })]);
    const note = screen.getByTestId("unit-from-catalogue");
    expect(note).toHaveTextContent("P/6");
    expect(note).toHaveTextContent(/confirm/i);
  });

  test("a unit that could not be read at all is flagged", () => {
    renderTable([row({ unit: "", unitSource: null, printedUnit: "", unitRecognised: false })]);
    expect(screen.getByTestId("unit-missing")).toBeInTheDocument();
  });

  test("an ordinary row has neither note nor sign", () => {
    renderTable([row()]);
    expect(screen.queryByTestId("unit-from-catalogue")).toBeNull();
    expect(screen.queryByTestId("unit-missing")).toBeNull();
    expect(screen.getByText("13.2")).toBeInTheDocument();
  });
});
