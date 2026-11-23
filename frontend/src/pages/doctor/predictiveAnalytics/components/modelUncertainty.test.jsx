import { render, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { CrossCheck, EstimatedInputs, IntervalLine, ValidationSummary } from "./ModelUncertainty";

const ml = (extra = {}) => ({ status: "ok", probability: 0.34, prevalence: 0.3, imputed: [], imputedInputs: [], ...extra });

describe("IntervalLine", () => {
  test("shows the point estimate with its plausible range and says what the range means", () => {
    render(<IntervalLine ml={ml({ probabilityInterval: { low: 0.27, high: 0.42, level: 0.8 } })} />);
    const line = screen.getByTestId("score-interval");
    expect(line).toHaveTextContent("About 34%, plausible range 27% to 42% (80% interval)");
    expect(line).toHaveTextContent("not whether this patient resembles them");
  });

  test("shows nothing when the engine sent no interval", () => {
    const { container } = render(<IntervalLine ml={ml()} />);
    expect(container).toBeEmptyDOMElement();
  });

  test("never prints 0% or 100% at the ends of the range", () => {
    render(<IntervalLine ml={ml({ probability: 0.999, probabilityInterval: { low: 0.001, high: 1, level: 0.8 } })} />);
    expect(screen.getByTestId("score-interval")).toHaveTextContent("<1% to >99%");
  });
});

describe("EstimatedInputs", () => {
  test("names the estimated inputs, their estimates and the range from similar patients", () => {
    render(<EstimatedInputs ml={ml({ imputed: ["Glucose"], imputedInputs: [{ feature: "glucose", label: "Glucose", estimate: 104.2 }], imputationRange: { low: 0.12, high: 0.55, level: 0.8, donors: 30 } })} />);
    expect(screen.getByText(/Glucose was not measured, so the score may be less reliable/)).toBeInTheDocument();
    expect(screen.getByText(/estimated Glucose 104.2/)).toBeInTheDocument();
    expect(screen.getByText(/would range from 12% to 55%/)).toBeInTheDocument();
  });

  test("uses plural wording and works with an older engine that only sends labels", () => {
    render(<EstimatedInputs ml={ml({ imputed: ["Sodium", "Potassium"] })} />);
    expect(screen.getByText(/Sodium, Potassium were not measured/)).toBeInTheDocument();
    expect(screen.queryByText(/estimated Sodium/)).not.toBeInTheDocument();
  });

  test("shows nothing when every input was measured", () => {
    const { container } = render(<EstimatedInputs ml={ml()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("CrossCheck", () => {
  const check = { status: "ok", label: "Diabetes (US population model, no glucose)", probability: 0.2, probabilityInterval: { low: 0.15, high: 0.27, level: 0.8 }, prevalence: 0.18, model: { rows: 21806 } };

  test("is labelled as a population model that does not change the category", () => {
    render(<CrossCheck ml={ml({ crossCheck: check })} />);
    const box = screen.getByLabelText("Population cross-check");
    expect(within(box).getByText(/no glucose/)).toBeInTheDocument();
    expect(box).toHaveTextContent("About 20%, plausible range 15% to 27%");
    expect(box).toHaveTextContent("does not change the category above");
    expect(box).toHaveTextContent("not been checked on Pakistani patients");
  });

  test("says why a cross-check could not be calculated", () => {
    render(<CrossCheck ml={ml({ crossCheck: { status: "insufficient_data", label: "L", message: "Needs at least 2 of 4 measurements", model: {} } })} />);
    expect(screen.getByText(/Not calculated: Needs at least 2 of 4 measurements/)).toBeInTheDocument();
  });

  test("renders nothing without a cross-check", () => {
    const { container } = render(<CrossCheck ml={ml()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ValidationSummary", () => {
  test("lists each external test and the calibration numbers", () => {
    const model = {
      calibration: { calibrationSlope: 0.87, calibrationIntercept: 0, brier: 0.154, maxBinGap: 0.04 },
      externalValidation: [{ test: "Pima model on NHANES", result: "AUROC 0.87; probabilities too high", caveats: [] }],
    };
    render(<ValidationSummary model={model} />);
    const box = screen.getByLabelText("Validation on other data");
    expect(box).toHaveTextContent("slope 0.87, intercept 0, Brier 0.154");
    expect(box).toHaveTextContent("Tested on other data (not Pakistani)");
    expect(box).toHaveTextContent("Pima model on NHANES: AUROC 0.87; probabilities too high");
  });

  test("renders nothing for an older engine", () => {
    const { container } = render(<ValidationSummary model={{ calibration: null, externalValidation: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
