import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

vi.mock("../../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("../../../../features/labReports/services/labReportsService", () => ({ getAiReaderStatus: vi.fn() }));

import { getAiReaderStatus } from "../../../../features/labReports/services/labReportsService";
import { ExtractedResultsTable } from "./ExtractedResultsTable";
import { AiReaderChoice } from "./AiReaderChoice";

const row = (over) => ({ id: over.testName, unit: "g/dL", referenceRange: "", status: "normal", confidence: 90, ...over });

describe("AI check column", () => {
  test("is hidden when the AI reader was not used", () => {
    render(<ExtractedResultsTable rows={[row({ testName: "Hemoglobin", value: "13.2" })]} onUpdate={vi.fn()} />);
    expect(screen.queryByText("AI check")).toBeNull();
  });

  test("shows agreement, a different reading with a one-click fix, and rows only the AI found", () => {
    const onUpdate = vi.fn();
    render(
      <ExtractedResultsTable
        rows={[
          row({ testName: "Hemoglobin", value: "13.2", aiCheck: "agree" }),
          row({ testName: "WBC", value: "0.001", aiCheck: "disagree", aiValue: "7.5", confidence: 40 }),
          row({ testName: "NS1", value: "Positive", aiCheck: "ai_only", confidence: 50 }),
        ]}
        onUpdate={onUpdate}
      />,
    );
    expect(screen.getByText("AI check")).toBeInTheDocument();
    expect(screen.getByText("✓ AI agrees")).toBeInTheDocument();
    expect(screen.getByText("Found only by AI: check")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use AI value" }));
    expect(onUpdate).toHaveBeenNthCalledWith(1, 1, "value", "7.5");
    expect(onUpdate).toHaveBeenNthCalledWith(2, 1, "aiCheck", "accepted");
  });
});

describe("choosing the AI reader", () => {
  test("offers the AI options only when the server has them, and says what the AI can see", async () => {
    getAiReaderStatus.mockResolvedValue({ available: true, modes: ["text", "vision"] });
    const onChange = vi.fn();
    render(<AiReaderChoice value="off" onChange={onChange} />);
    fireEvent.click(await screen.findByLabelText(/OCR \+ AI second reader/));
    expect(onChange).toHaveBeenCalledWith("vision");
    expect(screen.getByLabelText(/OCR only/)).toBeChecked();
    expect(screen.getByText(/name, CNIC, phone, address and doctor are blacked out/)).toBeInTheDocument();
  });

  test("when the AI is not available only OCR is offered", async () => {
    getAiReaderStatus.mockResolvedValue({ available: false, modes: [] });
    render(<AiReaderChoice value="off" onChange={vi.fn()} />);
    expect(await screen.findByText("The AI reader is not available on this server.")).toBeInTheDocument();
    expect(screen.queryByLabelText(/AI second reader/)).toBeNull();
  });
});
