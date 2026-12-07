import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

const auth = vi.hoisted(() => ({ role: "DOCTOR" }));
vi.mock("../auth/context/AuthContext", () => ({
  useAuth: () => ({ token: "t", user: { fullName: "Dr A", role: auth.role }, logout: vi.fn() }),
}));
vi.mock("./services/neuralRiskService", () => ({ runNeuralRisk: vi.fn() }));
vi.mock("../alerts/hooks/useUnreadAlertCount", () => ({
  useUnreadAlertCount: () => 0,
  ALERT_POLL_INTERVAL_MS: 30000,
  ALERTS_CHANGED_EVENT: "x",
}));

import * as api from "./services/neuralRiskService";
import { NeuralRiskPage } from "../../pages/neuralRisk/NeuralRiskPage";
import { buildBody, describeError, describeSet, emptyForm, validateForm } from "./utils/neuralRisk";

const head = (over = {}) => ({
  probability: 0.234,
  conformalSet: ["absent"],
  conformalAlpha: 0.1,
  inputsUsed: ["age", "bmi", "male"],
  inputsImputed: ["bmi"],
  ...over,
});
const result = (over = {}) => ({
  result: {
    heads: { diabetes: head(), heart: head({ probability: 0.5, conformalSet: ["present", "absent"] }), kidney: head({ conformalSet: [] }) },
    statement: "Screening scores for prevalent disease, not forecasts.",
    ...over,
  },
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <NeuralRiskPage />
    </MemoryRouter>,
  );
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const run = () => fireEvent.click(screen.getByRole("button", { name: "Run model" }));

beforeEach(() => {
  vi.resetAllMocks();
  auth.role = "DOCTOR";
});

describe("helpers", () => {
  test("body holds only filled numeric fields and a valid sex", () => {
    const form = { ...emptyForm(), age: "54", hdl: " 40.5 ", sex: "FEMALE" };
    expect(buildBody(form)).toEqual({ age: 54, hdl: 40.5, sex: "FEMALE" });
    expect(buildBody(emptyForm())).toEqual({});
  });

  test("validation flags out-of-range and non-numeric values, ignores blanks", () => {
    expect(validateForm({ ...emptyForm(), age: "12", bmi: "abc", hdl: "50" })).toEqual({
      age: expect.stringContaining("18 to 110"),
      bmi: expect.stringContaining("10 to 80"),
    });
    expect(validateForm(emptyForm())).toEqual({});
  });

  test("error messages by status", () => {
    expect(describeError({ status: 401 }).message).toMatch(/Sign in again/);
    expect(describeError({ status: 403 }).message).toMatch(/doctors and nurses/);
    expect(describeError({ status: 422, message: "age bad" }).message).toBe("age bad");
    expect(describeError({ status: 503, data: { message: "files are missing" } }).message).toBe("files are missing");
    expect(describeError({ status: 503 }).message).toMatch(/not available/);
  });

  test("prediction set wording", () => {
    expect(describeSet(["present"])).toBe("present");
    expect(describeSet(["absent"])).toBe("absent");
    expect(describeSet(["present", "absent"])).toMatch(/not decided/);
    expect(describeSet([])).toMatch(/empty set/);
  });
});

describe("NeuralRiskPage", () => {
  test("states plainly that this is a research model and not a forecast", () => {
    renderPage();
    expect(screen.getByText("Research model, not a forecast")).toBeInTheDocument();
    expect(screen.getByText(/does not predict who will develop disease/)).toBeInTheDocument();
  });

  test("sends only the typed measurements, no identifiers", async () => {
    api.runNeuralRisk.mockResolvedValue(result());
    renderPage();
    type(/^Age/, "60");
    type(/^Sex/, "MALE");
    run();
    await waitFor(() => expect(api.runNeuralRisk).toHaveBeenCalledTimes(1));
    expect(api.runNeuralRisk).toHaveBeenCalledWith("t", { age: 60, sex: "MALE" });
  });

  test("shows each head's probability, prediction set and the imputed inputs", async () => {
    api.runNeuralRisk.mockResolvedValue(result());
    renderPage();
    run();
    const diabetes = await screen.findByRole("region", { name: "Diabetes result" });
    expect(diabetes).toHaveTextContent("23.4%");
    expect(diabetes).toHaveTextContent("absent");
    expect(screen.getByRole("region", { name: "Heart disease result" })).toHaveTextContent("not decided");
    expect(screen.getByRole("region", { name: "Chronic kidney disease result" })).toHaveTextContent("empty set");
    expect(diabetes).toHaveTextContent(/Imputed.*BMI/);
    expect(screen.getByText("Some inputs were imputed")).toBeInTheDocument();
    expect(screen.getByText(/Screening scores for prevalent disease/)).toBeInTheDocument();
  });

  test("says when nothing was imputed", async () => {
    const none = head({ inputsImputed: [] });
    api.runNeuralRisk.mockResolvedValue({ result: { heads: { diabetes: none, heart: none, kidney: none }, statement: null } });
    renderPage();
    run();
    expect(await screen.findByText("No inputs were imputed")).toBeInTheDocument();
  });

  test("does not call the service while a value is out of range", () => {
    renderPage();
    type(/^Age/, "5");
    run();
    expect(api.runNeuralRisk).not.toHaveBeenCalled();
    expect(screen.getByText(/Age must be a number from 18 to 110/)).toBeInTheDocument();
  });

  test.each([
    [401, "Signed out"],
    [403, "Not allowed"],
    [422, "Check the values"],
    [503, "Model unavailable"],
  ])("shows a clear message for status %i", async (status, title) => {
    api.runNeuralRisk.mockRejectedValue(Object.assign(new Error("boom"), { status }));
    renderPage();
    run();
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Diabetes result" })).not.toBeInTheDocument();
  });

  test("503 shows the model-missing reason from the server", async () => {
    api.runNeuralRisk.mockRejectedValue(Object.assign(new Error("x"), { status: 503, data: { message: "The neural risk model is not loaded in the model service (its saved files are missing)." } }));
    renderPage();
    run();
    expect(await screen.findByText(/saved files are missing/)).toBeInTheDocument();
  });

  test("renders for a nurse inside the app shell", () => {
    auth.role = "NURSE";
    renderPage();
    expect(screen.getByRole("heading", { name: /Neural risk screen/ })).toBeInTheDocument();
  });
});
