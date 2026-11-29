import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { ExtractedResultsTable } from "./ExtractedResultsTable";
import { OcrEngineSummary } from "./OcrEngineSummary";

const row = (over) => ({ id: over.testName, unit: "g/dL", referenceRange: "", status: "normal", confidence: 90, ...over });

describe("OCR reader comparison", () => {
  test("hides the comparison column when no independent check was performed", () => {
    render(<ExtractedResultsTable rows={[row({ testName: "Hemoglobin", value: "13.2" })]} onUpdate={vi.fn()} />);
    expect(screen.queryByText("Reader comparison")).toBeNull();
  });

  test("shows agreements, differences, and rows found by only one reader", () => {
    render(
      <ExtractedResultsTable
        rows={[
          row({ testName: "Hemoglobin", value: "13.2", crossCheck: "agree" }),
          row({ testName: "WBC", value: "0.001", crossCheck: "disagree", ocrValue: "7.5", confidence: 40 }),
          row({ testName: "NS1", value: "Positive", crossCheck: "vision_only", confidence: 60 }),
          row({ testName: "Platelets", value: "250", crossCheck: "ocr_only" }),
        ]}
        onUpdate={vi.fn()}
      />,
    );
    expect(screen.getByText("Reader comparison")).toBeInTheDocument();
    expect(screen.getByText("Vision and PaddleOCR agree")).toBeInTheDocument();
    expect(screen.getByText("7.5")).toBeInTheDocument();
    expect(screen.getByText("Vision-only result: verify")).toBeInTheDocument();
    expect(screen.getByText("PaddleOCR-only result: verify")).toBeInTheDocument();
  });
});

describe("OCR reader summary", () => {
  test("explains local vision and the Paddle fallback", () => {
    render(<OcrEngineSummary report={{ engine: "paddleocr", fallbackReason: "timeout", crossCheckStatus: "disabled" }} />);
    expect(screen.getByText(/PaddleOCR fallback/)).toBeInTheDocument();
    expect(screen.getByText(/vision model timed out/i)).toBeInTheDocument();
    expect(screen.getByText(/cross-check is disabled/i)).toBeInTheDocument();
  });
});
