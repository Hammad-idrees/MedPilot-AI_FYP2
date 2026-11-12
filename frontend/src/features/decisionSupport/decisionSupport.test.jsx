import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t", user: { fullName: "Dr A" }, logout: vi.fn() }) }));
vi.mock("./services/decisionSupportService", () => ({
  listCalculators: vi.fn(),
  runCalculator: vi.fn(),
  getCalculatorInputs: vi.fn(),
  listGuidelines: vi.fn(),
  getTreatmentPlan: vi.fn(),
  getLabInterpretation: vi.fn(),
}));
vi.mock("../patients/hooks/useMyAssignedPatients", () => ({
  useMyAssignedPatients: () => ({ patients: [{ id: 5, fullName: "Plan Patient" }] }),
}));
vi.mock("../alerts/hooks/useUnreadAlertCount", () => ({ useUnreadAlertCount: () => 0, ALERT_POLL_INTERVAL_MS: 30000, ALERTS_CHANGED_EVENT: "x" }));

import * as api from "./services/decisionSupportService";
import { useRequest } from "./hooks/useRequest";
import { TreatmentPlanView } from "./components/TreatmentPlanView";
import { TreatmentPlanPanel } from "./components/TreatmentPlanPanel";
import { LabInterpretationPanel } from "./components/LabInterpretationPanel";
import { ExplainabilityPanel } from "./components/ExplainabilityPanel";
import { CalculatorForm } from "./components/CalculatorForm";
import { DoctorCalculatorsPage } from "../../pages/doctor/decisionSupport/DoctorCalculatorsPage";
import { DoctorGuidelinesPage } from "../../pages/doctor/decisionSupport/DoctorGuidelinesPage";

const reviewStatus = { reviewed: false, label: "Draft: not yet reviewed by a clinician", message: "Curated from the cited guidelines. It has not been clinically reviewed." };

const regimen = (over = {}) => ({
  id: "r1",
  label: "Amoxicillin",
  line: "first",
  when: "Healthy adult",
  drugs: [{ drugName: "Amoxicillin", dose: "1 g", route: "Oral", frequency: "Three times daily", duration: "5 days", note: "Take with food" }],
  cautions: ["Complete the course"],
  status: "clear",
  safety: { summary: {}, flags: [] },
  ...over,
});

const plan = (over = {}) => ({
  matched: true,
  match: { by: "diagnosis", matchedAlias: "pneumonia" },
  otherMatches: [],
  guideline: {
    id: "cap",
    name: "Community-acquired pneumonia",
    category: "Respiratory",
    summary: "Assess severity first.",
    nonDrug: ["Rest and fluids"],
    monitoring: ["Review at 48 hours"],
    redFlags: ["Oxygen saturation under 92%"],
    followUp: { interval: "48 hours", note: "Phone review." },
    relatedCalculators: ["curb65"],
    sources: [{ name: "ATS/IDSA CAP guideline", year: 2019, url: "https://example.org/cap" }, { name: "BTS CAP guideline", year: 2009 }],
  },
  patientContext: { age: 54, sex: "MALE", allergies: "penicillin", chronicDiseases: "Hypertension", currentMedications: ["warfarin"], renal: { crcl: 72, source: "lab" } },
  regimens: [regimen()],
  reviewStatus,
  disclaimer: "Clinical decision support only.",
  ...over,
});

beforeEach(() => vi.resetAllMocks());

// The Calculator select exists before its options have loaded, so wait for the option before choosing it.
async function chooseCalculator(id) {
  const select = await screen.findByLabelText("Calculator");
  await waitFor(() => expect(select.querySelector(`option[value="${id}"]`)).not.toBeNull());
  fireEvent.change(select, { target: { value: id } });
}

describe("TreatmentPlanView", () => {
  test("shows the guideline, sources and the review banner", () => {
    render(<TreatmentPlanView plan={plan()} />);
    expect(screen.getByText("Community-acquired pneumonia")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("not yet reviewed by a clinician");
    expect(screen.getByRole("link", { name: "ATS/IDSA CAP guideline" })).toHaveAttribute("href", "https://example.org/cap");
    expect(screen.getByText(/BTS CAP guideline/)).toBeInTheDocument();
    expect(screen.getByText("Oxygen saturation under 92%")).toBeInTheDocument();
    expect(screen.getByText(/48 hours\. Phone review\./)).toBeInTheDocument();
  });

  test("shows the facts the safety check used for this patient", () => {
    render(<TreatmentPlanView plan={plan()} />);
    const context = screen.getByText("What the safety check used").parentElement;
    expect(context).toHaveTextContent("54 years, male");
    expect(context).toHaveTextContent("Allergies: penicillin");
    expect(context).toHaveTextContent("Takes: warfarin");
    expect(context).toHaveTextContent("Creatinine clearance 72 mL/min");
  });

  test("says when nothing is recorded instead of leaving it out", () => {
    render(<TreatmentPlanView plan={plan({ patientContext: { age: 30, sex: "FEMALE", allergies: null, chronicDiseases: null, currentMedications: [], renal: { crcl: null } } })} />);
    const text = screen.getByText("What the safety check used").parentElement.textContent;
    expect(text).toMatch(/No allergies recorded/);
    expect(text).toMatch(/No current medicines recorded/);
    expect(text).toMatch(/No kidney function on record/);
  });

  test("a regimen with nothing flagged but something unchecked is not shown as clear, and names what was not checked", () => {
    const unchecked = regimen({
      status: "unchecked",
      safety: {
        summary: {
          safe: false,
          unrecognised: ["ondansetron"],
          doseUnchecked: [{ drug: "Clindamycin", reason: "no reference dose range for this drug" }],
          interactionUnchecked: [{ drug: "Clindamycin" }],
        },
        flags: [],
      },
    });
    render(<TreatmentPlanView plan={plan({ regimens: [unchecked] })} />);
    const card = screen.getByRole("article", { name: /Amoxicillin: Not fully checked/ });
    expect(within(card).queryByText("No flag raised")).toBeNull();
    expect(card).toHaveTextContent("ondansetron");
    expect(card).toHaveTextContent("Clindamycin");
    expect(card).toHaveTextContent(/not checked/i);
  });

  test("marks a blocked regimen and lists why", () => {
    const blocked = regimen({
      status: "blocked",
      safety: { summary: {}, flags: [{ id: "allergy:penicillin", severity: "critical", message: "Patient is allergic to penicillin" }] },
    });
    render(<TreatmentPlanView plan={plan({ regimens: [blocked] })} />);
    const card = screen.getByRole("article", { name: /Amoxicillin: Blocked by safety check/ });
    expect(within(card).getByText("Blocked by safety check")).toBeInTheDocument();
    expect(within(card).getByText(/Patient is allergic to penicillin/)).toBeInTheDocument();
  });

  test("a clear regimen says clear means nothing known, not proven safe", () => {
    render(<TreatmentPlanView plan={plan()} />);
    expect(screen.getByText("No flag raised")).toBeInTheDocument();
    expect(screen.getByText(/not that it is proven safe/)).toBeInTheDocument();
  });

  test("shows the dose, route, frequency and duration of each drug", () => {
    render(<TreatmentPlanView plan={plan()} />);
    expect(screen.getByText(/1 g, oral, three times daily, 5 days/)).toBeInTheDocument();
    expect(screen.getByText("Take with food")).toBeInTheDocument();
  });

  test("lists other guidelines that also matched", () => {
    render(<TreatmentPlanView plan={plan({ otherMatches: [{ id: "x", name: "Hypertension" }] })} />);
    expect(screen.getByText(/Also matched: Hypertension/)).toBeInTheDocument();
  });

  test("an unmatched diagnosis shows the message and no regimens", () => {
    render(<TreatmentPlanView plan={{ matched: false, message: "No curated guideline covers this diagnosis.", available: [], reviewStatus }} />);
    expect(screen.getByText("No curated guideline covers this diagnosis.")).toBeInTheDocument();
    expect(screen.queryByRole("article")).toBeNull();
  });
});

describe("TreatmentPlanView: who the plan is for", () => {
  const withheld = (code, message) => ({
    matched: false,
    withheld: { code, guideline: { id: "hypertension", name: "Hypertension" } },
    message,
    available: [],
    reviewStatus,
  });

  test("a withheld guideline is shown as a warning that names the guideline, with no regimens", () => {
    render(<TreatmentPlanView plan={withheld("UNDER_AGE", "This guideline is written for adults (18 and over). The patient is 9.")} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Guideline not shown: Hypertension");
    expect(alert).toHaveTextContent("The patient is 9.");
    expect(screen.queryByRole("article")).toBeNull();
  });

  test("a plan withheld for pregnancy lets the doctor correct the pregnancy answer", () => {
    const onPregnancyChange = vi.fn();
    render(<TreatmentPlanView plan={withheld("PREGNANT", "This guideline is not written for pregnancy.")} pregnancy="yes" onPregnancyChange={onPregnancyChange} />);
    const select = screen.getByLabelText("Pregnancy");
    expect(select).toHaveValue("yes");
    fireEvent.change(select, { target: { value: "no" } });
    expect(onPregnancyChange).toHaveBeenCalledWith("no");
  });

  test("a plan for a woman of child-bearing age asks about pregnancy and lists what it assumed", () => {
    const onPregnancyChange = vi.fn();
    render(
      <TreatmentPlanView
        plan={plan({ pregnancy: { askable: true, status: "unknown" }, assumptions: ["Pregnancy status was not given, so cautions about pregnancy were not applied.", "Liver function was assumed normal."] })}
        onPregnancyChange={onPregnancyChange}
      />,
    );
    expect(screen.getByLabelText("Pregnancy")).toHaveValue("unknown");
    const note = screen.getByText("What this plan assumed").parentElement;
    expect(note).toHaveTextContent("Pregnancy status was not given");
    expect(note).toHaveTextContent("Liver function was assumed normal.");
    fireEvent.change(screen.getByLabelText("Pregnancy"), { target: { value: "yes" } });
    expect(onPregnancyChange).toHaveBeenCalledWith("yes");
  });

  test("no pregnancy question for patients it does not apply to, and no empty assumptions box", () => {
    render(<TreatmentPlanView plan={plan({ pregnancy: { askable: false, status: "unknown" }, assumptions: [] })} onPregnancyChange={vi.fn()} />);
    expect(screen.queryByLabelText("Pregnancy")).toBeNull();
    expect(screen.queryByText("What this plan assumed")).toBeNull();
  });
});

describe("TreatmentPlanPanel", () => {
  test("opening it again asks again, so a stale safety verdict is never shown", async () => {
    api.getTreatmentPlan.mockResolvedValueOnce({ plan: plan({ guideline: { ...plan().guideline, summary: "First answer" } }) });
    api.getTreatmentPlan.mockResolvedValueOnce({ plan: plan({ guideline: { ...plan().guideline, summary: "Second answer" } }) });
    render(<TreatmentPlanPanel patientId="5" selection={{ diagnosis: "Pneumonia" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Show guideline treatment" }));
    expect(await screen.findByText("First answer")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide guideline treatment" }));
    fireEvent.click(screen.getByRole("button", { name: "Show guideline treatment" }));
    expect(screen.queryByText("First answer")).toBeNull();
    expect(await screen.findByText("Second answer")).toBeInTheDocument();
    expect(api.getTreatmentPlan).toHaveBeenCalledTimes(2);
  });

  test("answering the pregnancy question asks again with isPregnant", async () => {
    api.getTreatmentPlan.mockResolvedValue({ plan: plan({ pregnancy: { askable: true, status: "unknown" }, assumptions: [] }) });
    render(<TreatmentPlanPanel patientId="5" selection={{ diagnosis: "Pneumonia" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Show guideline treatment" }));
    fireEvent.change(await screen.findByLabelText("Pregnancy"), { target: { value: "yes" } });
    await waitFor(() => expect(api.getTreatmentPlan).toHaveBeenLastCalledWith("t", "5", { diagnosis: "Pneumonia", isPregnant: true }));
    fireEvent.change(await screen.findByLabelText("Pregnancy"), { target: { value: "no" } });
    await waitFor(() => expect(api.getTreatmentPlan).toHaveBeenLastCalledWith("t", "5", { diagnosis: "Pneumonia", isPregnant: false }));
  });

  test("a long AI diagnosis is trimmed to what the server accepts, and an empty one is not sent", async () => {
    api.getTreatmentPlan.mockResolvedValue({ plan: plan() });
    const { unmount } = render(<TreatmentPlanPanel patientId="5" selection={{ diagnosis: `  ${"x".repeat(300)}  ` }} />);
    fireEvent.click(screen.getByRole("button", { name: "Show guideline treatment" }));
    await waitFor(() => expect(api.getTreatmentPlan).toHaveBeenCalled());
    expect(api.getTreatmentPlan.mock.calls[0][2].diagnosis).toHaveLength(200);
    unmount();
    api.getTreatmentPlan.mockClear();
    render(<TreatmentPlanPanel patientId="5" selection={{ diagnosis: " " }} />);
    fireEvent.click(screen.getByRole("button", { name: "Show guideline treatment" }));
    expect(screen.getByText("There is no diagnosis text to look up.")).toBeInTheDocument();
    expect(api.getTreatmentPlan).not.toHaveBeenCalled();
  });

  test("does nothing until opened, then loads once for that diagnosis", async () => {
    api.getTreatmentPlan.mockResolvedValue({ plan: plan() });
    render(<TreatmentPlanPanel patientId="5" selection={{ diagnosis: "Pneumonia" }} />);
    expect(api.getTreatmentPlan).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Show guideline treatment" }));
    expect(await screen.findByText("Community-acquired pneumonia")).toBeInTheDocument();
    expect(api.getTreatmentPlan).toHaveBeenCalledTimes(1);
    expect(api.getTreatmentPlan).toHaveBeenCalledWith("t", "5", { diagnosis: "Pneumonia" });

    fireEvent.click(screen.getByRole("button", { name: "Hide guideline treatment" }));
    expect(screen.queryByText("Community-acquired pneumonia")).toBeNull();
  });

  test("reports a failure", async () => {
    api.getTreatmentPlan.mockRejectedValue(new Error("You can only access your assigned patients"));
    render(<TreatmentPlanPanel patientId="5" selection={{ diagnosis: "Pneumonia" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Show guideline treatment" }));
    expect(await screen.findByText("You can only access your assigned patients")).toBeInTheDocument();
  });
});

describe("LabInterpretationPanel", () => {
  const pattern = {
    id: "anaemia-microcytic",
    title: "Low haemoglobin with small red cells (microcytic anaemia)",
    urgency: "soon",
    findings: [
      { testCode: "HB", testName: "Haemoglobin", value: 9.2, unit: "g/dL", flag: "LOW", reportDate: "2026-09-20T00:00:00Z", stale: false },
      { testCode: "MCV", testName: "Mean corpuscular volume", value: 68, unit: "fL", flag: "LOW", reportDate: "2026-03-01T00:00:00Z", stale: true },
    ],
    suggestedTests: ["Ferritin, serum iron, transferrin saturation and TIBC", "Peripheral blood film"],
    rationale: "Iron deficiency is the commonest cause.",
    basis: "BSG 2021",
  };

  test("shows each pattern with its results, suggested tests and urgency", async () => {
    api.getLabInterpretation.mockResolvedValue({ patientId: 5, resultCount: 2, patterns: [pattern], reviewStatus, disclaimer: "Prompts for the clinician." });
    render(<LabInterpretationPanel patientId="5" />);
    const card = await screen.findByRole("article", { name: /Review within days: Low haemoglobin/ });
    const hb = within(card).getByRole("listitem", { name: /Haemoglobin/ });
    expect(hb).toHaveAccessibleName("Haemoglobin: 9.2 g/dL, Low");
    expect(within(card).getByText("Iron deficiency is the commonest cause.")).toBeInTheDocument();
    expect(within(card).getByText("Ferritin, serum iron, transferrin saturation and TIBC")).toBeInTheDocument();
    expect(within(card).getByText(/over 3 months old/)).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Prompts for the clinician.");
  });

  test("distinguishes no results from no pattern", async () => {
    api.getLabInterpretation.mockResolvedValue({ patientId: 5, resultCount: 0, patterns: [], reviewStatus, disclaimer: "" });
    const { unmount } = render(<LabInterpretationPanel patientId="5" />);
    expect(await screen.findByText("No lab results are recorded for this patient.")).toBeInTheDocument();
    unmount();
    api.getLabInterpretation.mockResolvedValue({ patientId: 5, resultCount: 8, patterns: [], reviewStatus, disclaimer: "" });
    render(<LabInterpretationPanel patientId="5" />);
    expect(await screen.findByText(/The latest results show no pattern/)).toBeInTheDocument();
  });

  test("renders nothing without a patient and reports errors", async () => {
    const { container, unmount } = render(<LabInterpretationPanel patientId="" />);
    expect(container).toBeEmptyDOMElement();
    expect(api.getLabInterpretation).not.toHaveBeenCalled();
    unmount();
    api.getLabInterpretation.mockRejectedValue(new Error("Patient not found"));
    render(<LabInterpretationPanel patientId="9" />);
    expect(await screen.findByText("Patient not found")).toBeInTheDocument();
  });
});

describe("ExplainabilityPanel", () => {
  const explainability = {
    method: "External language model. It does not expose feature weights.",
    inputsSent: [{ label: "Age", value: "54" }, { label: "Symptoms", value: "chest pain, sweating" }],
    inputsEmpty: ["Allergies"],
    notSent: ["Name, CNIC, phone number, date of birth and record number", "Laboratory results, unless you typed them into the additional notes"],
    recordedButNotSent: ["6 lab results on record"],
    limitations: ["The confidence figures are the model's own estimate."],
  };

  test("lists what was and was not given to the model, and the limits", () => {
    render(<ExplainabilityPanel explainability={explainability} />);
    expect(screen.getByText("Symptoms").nextElementSibling).toHaveTextContent("chest pain, sweating");
    expect(screen.getByText(/Left empty: Allergies/)).toBeInTheDocument();
    expect(screen.getByText(/Name, CNIC, phone number/)).toBeInTheDocument();
    expect(screen.getByText(/6 lab results on record that the model did not see/)).toBeInTheDocument();
    expect(screen.getByText(/does not expose feature weights/)).toBeInTheDocument();
    expect(screen.getByText(/model's own estimate/)).toBeInTheDocument();
  });

  test("shows nothing for an older result without the block", () => {
    const { container } = render(<ExplainabilityPanel explainability={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  test("lists text that was cut before it reached the model", () => {
    render(<ExplainabilityPanel explainability={{ ...explainability, truncated: ["Additional notes (only the first 320 characters were sent)"] }} />);
    expect(screen.getByText("Some text was cut before it reached the model:")).toBeInTheDocument();
    expect(screen.getByText(/only the first 320 characters/)).toBeInTheDocument();
  });

  test("omits the unused-records notice when everything on record was used", () => {
    render(<ExplainabilityPanel explainability={{ ...explainability, recordedButNotSent: [] }} />);
    expect(screen.queryByText(/did not see/)).toBeNull();
  });
});

describe("CalculatorForm", () => {
  const calculator = {
    id: "demo",
    name: "Demo calculator",
    inputs: [
      { name: "age", label: "Age", type: "number", unit: "years", min: 18, max: 120, required: true },
      { name: "sex", label: "Sex", type: "choice", options: ["MALE", "FEMALE"], required: true },
      { name: "diabetes", label: "Diabetes", type: "boolean", required: false },
      { name: "smoker", label: "Current smoker", type: "boolean", required: false },
    ],
  };

  test("starts from the record, flags where values came from, and pre-ticks only hinted conditions", () => {
    render(<CalculatorForm calculator={calculator} prefill={{ age: 54, sex: "MALE" }} hints={{ diabetes: true }} onSubmit={vi.fn()} />);
    expect(screen.getByLabelText(/^Age/)).toHaveValue(54);
    expect(screen.getByLabelText(/^Sex/)).toHaveValue("MALE");
    expect(screen.getAllByText("from record")).toHaveLength(2);
    expect(screen.getByLabelText(/^Diabetes/)).toBeChecked();
    expect(screen.getByLabelText(/^Current smoker/)).not.toBeChecked();
    expect(screen.getByText(/suggested by the record: please confirm/)).toBeInTheDocument();
  });

  test("sends numbers as numbers and every flag as a boolean", () => {
    const onSubmit = vi.fn();
    render(<CalculatorForm calculator={calculator} prefill={{}} hints={{}} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText(/^Age/), { target: { value: "61" } });
    fireEvent.change(screen.getByLabelText(/^Sex/), { target: { value: "FEMALE" } });
    fireEvent.click(screen.getByLabelText(/^Current smoker/));
    fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
    expect(onSubmit).toHaveBeenCalledWith({ age: 61, sex: "FEMALE", diabetes: false, smoker: true });
  });

  test("lets the doctor override a prefilled value", () => {
    const onSubmit = vi.fn();
    render(<CalculatorForm calculator={calculator} prefill={{ age: 54, sex: "MALE" }} hints={{}} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText(/^Age/), { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ age: 60, sex: "MALE" });
  });
});

describe("DoctorCalculatorsPage", () => {
  const catalogue = {
    calculators: [
      { id: "bmi", name: "Body mass index", description: "Weight status.", inputs: [
        { name: "weightKg", label: "Weight", type: "number", unit: "kg", min: 2, max: 500, required: true },
        { name: "heightCm", label: "Height", type: "number", unit: "cm", min: 50, max: 260, required: true },
      ] },
    ],
  };
  const renderPage = () => render(<MemoryRouter><DoctorCalculatorsPage /></MemoryRouter>);

  beforeEach(() => api.listCalculators.mockResolvedValue(catalogue));

  test("runs a calculator and shows the result with its notes and source", async () => {
    api.runCalculator.mockResolvedValue({ result: { id: "bmi", value: 22.9, unit: "kg/m2", category: "Normal weight", interpretation: "BMI 22.9 kg/m2: Normal weight.", notes: ["BMI does not distinguish muscle from fat."], basis: "WHO 2000" } });
    renderPage();
    await chooseCalculator("bmi");
    fireEvent.change(screen.getByLabelText(/^Weight/), { target: { value: "70" } });
    fireEvent.change(screen.getByLabelText(/^Height/), { target: { value: "175" } });
    fireEvent.click(screen.getByRole("button", { name: "Calculate" }));

    expect(await screen.findByText("22.9")).toBeInTheDocument();
    expect(screen.getByText("Normal weight", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText(/does not distinguish muscle from fat/)).toBeInTheDocument();
    expect(screen.getByText(/Source: WHO 2000/)).toBeInTheDocument();
    expect(api.runCalculator).toHaveBeenCalledWith("t", "bmi", { weightKg: 70, heightCm: 175 });
  });

  test("starts the form from the chosen patient's record", async () => {
    api.getCalculatorInputs.mockResolvedValue({ inputs: { weightKg: 82, heightCm: 178 }, hints: {}, note: "Values come from the latest records." });
    renderPage();
    await chooseCalculator("bmi");
    fireEvent.change(screen.getByLabelText(/Start from a patient/), { target: { value: "5" } });
    expect(await screen.findByDisplayValue("82")).toBeInTheDocument();
    expect(screen.getByDisplayValue("178")).toBeInTheDocument();
    expect(screen.getByText("Values come from the latest records.")).toBeInTheDocument();
    expect(api.getCalculatorInputs).toHaveBeenCalledWith("t", "5");
  });

  test("a failed record read still allows manual entry", async () => {
    api.getCalculatorInputs.mockRejectedValue(new Error("You can only access your assigned patients"));
    renderPage();
    await chooseCalculator("bmi");
    fireEvent.change(screen.getByLabelText(/Start from a patient/), { target: { value: "5" } });
    expect(await screen.findByText(/You can only access your assigned patients/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Weight/)).toHaveValue(null);
  });

  test("shows the server's validation message for a bad value", async () => {
    // the browser already stops out-of-range numbers (min/max), so the server message is for what gets past it
    api.runCalculator.mockRejectedValue(new Error("Height must be between 50 and 260 cm"));
    renderPage();
    await chooseCalculator("bmi");
    fireEvent.change(screen.getByLabelText(/^Weight/), { target: { value: "70" } });
    fireEvent.change(screen.getByLabelText(/^Height/), { target: { value: "175" } });
    fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
    expect(await screen.findByText("Height must be between 50 and 260 cm")).toBeInTheDocument();
  });

  test("a slow reply for an earlier calculator never appears under the current one", async () => {
    let finishFirst;
    api.runCalculator.mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }));
    api.listCalculators.mockResolvedValue({
      calculators: [
        ...catalogue.calculators,
        { id: "other", name: "Other", description: "d", inputs: [{ name: "x", label: "X value", type: "number", unit: "", min: 0, max: 10, required: true }] },
      ],
    });
    renderPage();
    await chooseCalculator("bmi");
    fireEvent.change(screen.getByLabelText(/^Weight/), { target: { value: "70" } });
    fireEvent.change(screen.getByLabelText(/^Height/), { target: { value: "175" } });
    fireEvent.click(screen.getByRole("button", { name: "Calculate" }));

    fireEvent.change(screen.getByLabelText("Calculator"), { target: { value: "other" } });
    await act(async () => finishFirst({ result: { id: "bmi", value: 22.9, unit: "kg/m2", category: "Normal weight", interpretation: "stale", notes: [], basis: "WHO" } }));
    expect(screen.queryByText("22.9")).toBeNull();
    expect(screen.queryByText("stale")).toBeNull();
    expect(screen.getByLabelText(/^X value/)).toBeInTheDocument();
  });

  test("the result is announced through a region that already exists before the result does", async () => {
    api.runCalculator.mockResolvedValue({ result: { id: "bmi", value: 22.9, unit: "kg/m2", category: "Normal weight", interpretation: "ok", notes: [], basis: "WHO" } });
    renderPage();
    await chooseCalculator("bmi");
    const region = screen.getByRole("status", { name: "Calculation result" });
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toBeEmptyDOMElement();

    fireEvent.change(screen.getByLabelText(/^Weight/), { target: { value: "70" } });
    fireEvent.change(screen.getByLabelText(/^Height/), { target: { value: "175" } });
    fireEvent.click(screen.getByRole("button", { name: "Calculate" }));

    await within(region).findByText("22.9");
    expect(screen.getByRole("status", { name: "Calculation result" })).toBe(region);
  });

  test("clears an old result when the calculator changes", async () => {
    api.runCalculator.mockResolvedValue({ result: { id: "bmi", value: 22.9, unit: "kg/m2", category: "Normal weight", interpretation: "ok", notes: [], basis: "WHO" } });
    renderPage();
    await chooseCalculator("bmi");
    fireEvent.change(screen.getByLabelText(/^Weight/), { target: { value: "70" } });
    fireEvent.change(screen.getByLabelText(/^Height/), { target: { value: "175" } });
    fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
    await screen.findByText("22.9");
    fireEvent.change(screen.getByLabelText("Calculator"), { target: { value: "" } });
    expect(screen.queryByText("22.9")).toBeNull();
  });
});

describe("DoctorGuidelinesPage", () => {
  const renderPage = () => render(<MemoryRouter><DoctorGuidelinesPage /></MemoryRouter>);

  beforeEach(() =>
    api.listGuidelines.mockResolvedValue({ guidelines: [{ id: "cap", name: "Community-acquired pneumonia", category: "Respiratory", summary: "s" }], reviewStatus }),
  );

  test("needs both a patient and a condition, then shows the plan", async () => {
    api.getTreatmentPlan.mockResolvedValue({ plan: plan() });
    renderPage();
    expect(await screen.findByText("Choose both to see the plan.")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("not yet reviewed by a clinician");

    fireEvent.change(screen.getByLabelText("Patient"), { target: { value: "5" } });
    expect(api.getTreatmentPlan).not.toHaveBeenCalled();
    fireEvent.change(await screen.findByLabelText("Condition"), { target: { value: "cap" } });

    expect(await screen.findByText("Assess severity first.")).toBeInTheDocument();
    expect(api.getTreatmentPlan).toHaveBeenCalledWith("t", "5", { conditionId: "cap" });
  });

  test("shows a failure instead of a stale plan", async () => {
    api.getTreatmentPlan.mockRejectedValue(new Error("You can only access your assigned patients"));
    renderPage();
    fireEvent.change(await screen.findByLabelText("Condition"), { target: { value: "cap" } });
    fireEvent.change(screen.getByLabelText("Patient"), { target: { value: "5" } });
    expect(await screen.findByText("You can only access your assigned patients")).toBeInTheDocument();
  });
});

describe("useRequest", () => {
  function Probe({ id, fetcher }) {
    const { data, isLoading } = useRequest(id === null ? null : `k${id}`, fetcher);
    return <div>{isLoading ? "loading" : data ?? "idle"}</div>;
  }

  test("never shows an older answer after the key changed", async () => {
    let resolveSlow;
    const slow = new Promise((r) => {
      resolveSlow = r;
    });
    const fetcher = vi.fn().mockReturnValueOnce(slow).mockResolvedValueOnce("second");
    const { rerender } = render(<Probe id={1} fetcher={fetcher} />);
    rerender(<Probe id={2} fetcher={fetcher} />);
    expect(await screen.findByText("second")).toBeInTheDocument();
    await act(async () => resolveSlow("first"));
    expect(screen.getByText("second")).toBeInTheDocument();
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  });

  test("a null key loads nothing", () => {
    const fetcher = vi.fn();
    render(<Probe id={null} fetcher={fetcher} />);
    expect(fetcher).not.toHaveBeenCalled();
    expect(screen.getByText("idle")).toBeInTheDocument();
  });
});
