import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../../../features/auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("../../../../features/predictive/services/predictiveService", () => ({ runWhatIf: vi.fn() }));

import * as api from "../../../../features/predictive/services/predictiveService";
import { WhatIfPanel } from "./WhatIfPanel";
import { collectChanges } from "./whatIfFields";

const answer = (over = {}) => ({
  available: true,
  modelVersion: "v1",
  changes: { glucose: 100 },
  unchanged: [],
  conditions: [
    { key: "diabetes", label: "Diabetes", before: 0.8, after: 0.4, delta: -0.4, beforeCategory: "high", afterCategory: "medium" },
    { key: "heart", label: "Heart disease", before: 0.4, after: 0.4, delta: 0, beforeCategory: "medium", afterCategory: "medium" },
    { key: "kidney", label: "Kidney disease", before: 0.1, after: 0.35, delta: 0.25, beforeCategory: "low", afterCategory: "medium" },
  ],
  illustrative: true,
  disclaimer: "Illustrative only. It is not a forecast and not a prediction of what a treatment would do for this patient.",
  ...over,
});

beforeEach(() => vi.resetAllMocks());

const type = (label, value) => fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)), { target: { value } });

describe("collectChanges", () => {
  test("keeps only filled-in numbers", () => {
    expect(collectChanges({ glucose: "100", bmi: "", systolicBp: "  ", creatinine: "abc", totalCholesterol: "0" })).toEqual({ glucose: 100, totalCholesterol: 0 });
  });
});

describe("WhatIfPanel", () => {
  test("says nothing is saved and cannot compare until something is changed", () => {
    render(<WhatIfPanel patientId={7} />);
    expect(screen.getByText(/Nothing is saved to the record/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Compare" })).toBeDisabled();
  });

  test("shows today's values as hints", () => {
    render(<WhatIfPanel patientId={7} currentValues={{ glucose: 200, systolicBp: 150 }} />);
    expect(screen.getByLabelText(/^Glucose/)).toHaveAttribute("placeholder", "now 200");
    expect(screen.getByLabelText(/^BMI/)).toHaveAttribute("placeholder", "from the record");
  });

  test("sends only the values that were filled in", async () => {
    api.runWhatIf.mockResolvedValue(answer());
    render(<WhatIfPanel patientId={7} />);
    type("Glucose", "100");
    type("Systolic blood pressure", "125");
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));

    await screen.findByText("Diabetes");
    expect(api.runWhatIf).toHaveBeenCalledWith("t", 7, { glucose: 100, systolicBp: 125 });
  });

  test("shows before and after per condition, with improvements and worsenings told apart", async () => {
    api.runWhatIf.mockResolvedValue(answer());
    render(<WhatIfPanel patientId={7} />);
    type("Glucose", "100");
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));

    const diabetes = (await screen.findByText("Diabetes")).closest("li");
    expect(within(diabetes).getByText("80%")).toBeInTheDocument();
    expect(within(diabetes).getByText("40%")).toBeInTheDocument();
    expect(within(diabetes).getByText("(−40 points)")).toBeInTheDocument();
    expect(within(screen.getByText("Heart disease").closest("li")).getByText("(no change)")).toBeInTheDocument();
    expect(within(screen.getByText("Kidney disease").closest("li")).getByText("(+25 points)")).toBeInTheDocument();
  });

  test("shows the numbers without a disclaimer under them", async () => {
    api.runWhatIf.mockResolvedValue(answer());
    render(<WhatIfPanel patientId={7} />);
    type("Glucose", "100");
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(await screen.findByText("Kidney disease")).toBeInTheDocument();
    expect(screen.queryByText(/not a prediction of what a treatment would do/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Illustrative only/)).not.toBeInTheDocument();
  });

  test("mentions values that already matched the record", async () => {
    api.runWhatIf.mockResolvedValue(answer({ unchanged: ["glucose"] }));
    render(<WhatIfPanel patientId={7} />);
    type("Glucose", "200");
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(await screen.findByText(/glucose already matched the record/)).toBeInTheDocument();
  });

  test("an unavailable model is said plainly and never shown as no change", async () => {
    api.runWhatIf.mockResolvedValue(answer({ available: false, reason: "The risk engine could not be reached", conditions: [] }));
    render(<WhatIfPanel patientId={7} />);
    type("Glucose", "100");
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The risk engine could not be reached");
    expect(screen.getByRole("alert")).toHaveTextContent("does not mean the changes would make no difference");
    expect(screen.queryByText("(no change)")).not.toBeInTheDocument();
  });

  test("shows the server's message when the request fails and drops an older result", async () => {
    api.runWhatIf.mockResolvedValueOnce(answer());
    render(<WhatIfPanel patientId={7} />);
    type("Glucose", "100");
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await screen.findByText("Diabetes");

    api.runWhatIf.mockRejectedValueOnce(new Error("glucose must be between 20 and 1000"));
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("glucose must be between 20 and 1000");
    expect(screen.queryByText("Diabetes")).not.toBeInTheDocument();
  });

  test("the fields carry the same limits as the server", () => {
    render(<WhatIfPanel patientId={7} />);
    expect(screen.getByLabelText(/^Glucose/)).toHaveAttribute("min", "20");
    expect(screen.getByLabelText(/^Glucose/)).toHaveAttribute("max", "1000");
    expect(screen.getByLabelText(/^Systolic/)).toHaveAttribute("max", "300");
  });

  test("the button shows progress and is disabled while comparing", async () => {
    let finish;
    api.runWhatIf.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<WhatIfPanel patientId={7} />);
    type("Glucose", "100");
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(await screen.findByRole("button", { name: "Comparing…" })).toBeDisabled();

    finish(answer());
    await waitFor(() => expect(screen.getByRole("button", { name: "Compare" })).toBeEnabled());
  });
});
