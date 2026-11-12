import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { XrayViewerStep } from "./XrayViewerStep";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

const renderStep = (props = {}) =>
  render(
    <XrayViewerStep
      imageUrl="blob:scan"
      findings="Right lower zone opacity."
      fileName="chest.png"
      onReset={vi.fn()}
      onSaveReport={vi.fn()}
      selectedPatientId=""
      {...props}
    />,
  );

const notices = (over = {}) => ({
  warnings: [],
  findingsSource: "medgemma",
  heatmapTarget: "Pneumonia",
  model: "torchxrayvision DenseNet-121",
  disclaimer: "Screening scores from a research model.",
  ...over,
});

describe("X-ray results", () => {
  test("says what the heat map explains, which model made it, and carries the disclaimer", () => {
    renderStep({ heatmap: PNG, pathologyScores: { Pneumonia: 62, Effusion: 5 }, notices: notices() });
    const panel = screen.getByTestId("xray-notices");
    expect(panel).toHaveTextContent("The heat map explains the finding Pneumonia");
    expect(panel).toHaveTextContent("torchxrayvision DenseNet-121");
    expect(panel).toHaveTextContent("centre-cropped");
    expect(panel).toHaveTextContent("Screening scores from a research model.");
  });

  test("says so when the map is blank, and that blank does not mean normal", () => {
    renderStep({ heatmap: PNG, notices: notices({ heatmapBlank: true }) });
    expect(screen.getByTestId("xray-notices")).toHaveTextContent("the map is blank. A blank map does not mean the image is normal.");
  });

  test("shows each warning, so a missing part of the analysis is never silent", () => {
    renderStep({
      heatmap: null,
      notices: notices({ heatmapTarget: null, disclaimer: null, warnings: ["Heat map is unavailable: the service could not be reached"] }),
    });
    expect(screen.getByRole("status")).toHaveTextContent("Heat map is unavailable");
  });

  test("shows no notice area when there is nothing to say", () => {
    renderStep({ notices: notices({ heatmapTarget: null, disclaimer: null }) });
    expect(screen.queryByTestId("xray-notices")).toBeNull();
  });

  test("the banner is honest when there is no written report", () => {
    renderStep({ notices: notices({ findingsSource: "classifier" }) });
    expect(screen.getByRole("heading", { name: "X-ray screening scores" })).toBeInTheDocument();
    expect(screen.queryByText("MedGemma X-ray Report")).toBeNull();
  });

  test("with the written report the banner keeps its old title", () => {
    renderStep({ notices: notices() });
    expect(screen.getByRole("heading", { name: "MedGemma X-ray Report" })).toBeInTheDocument();
  });

  test("scores are drawn as percentages, highest first, and are called screening scores", () => {
    renderStep({ pathologyScores: { Effusion: 5, Pneumonia: 62.5, Nodule: 31 }, notices: notices() });
    const percentages = screen.getAllByText(/^\d+\.\d%$/).map((node) => node.textContent);
    expect(percentages).toEqual(["62.5%", "31.0%", "5.0%"]);
    expect(screen.getByText("Screening scores")).toBeInTheDocument();
    expect(screen.queryByText("Condition Probabilities")).toBeNull();
  });

  test("classifier scores are explained: 50% is the model's own cut-off, not a 50% chance; MedGemma's are not", () => {
    const { unmount } = renderStep({ pathologyScores: { Pneumonia: 52 }, notices: notices({ scoresSource: "classifier" }) });
    expect(screen.getByTestId("xray-score-note")).toHaveTextContent("not probabilities");
    expect(screen.getByTestId("xray-score-note")).toHaveTextContent("50%");
    unmount();
    renderStep({ pathologyScores: { Pneumonia: 52 }, notices: notices({ scoresSource: "medgemma" }) });
    expect(screen.queryByTestId("xray-score-note")).toBeNull();
  });

  test("the heat-map view can be switched to and shows the overlay image", () => {
    renderStep({ heatmap: PNG, notices: notices() });
    const button = screen.getByRole("button", { name: /Heatmap/ });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(document.querySelector(`img[src="${PNG}"]`)).not.toBeNull();
  });

  test("without a heat map the toggle is disabled and says so", () => {
    renderStep({ heatmap: null, notices: notices({ heatmapTarget: null, disclaimer: null }) });
    expect(screen.getByRole("button", { name: /Heatmap/ })).toBeDisabled();
  });
});
