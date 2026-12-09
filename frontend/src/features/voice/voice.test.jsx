import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { useAuth } from "../auth/context/AuthContext";
import { createVitals } from "../clinicalData/services/clinicalDataService";
import { runClinicalDiagnosis } from "../clinicalSupport/services/clinicalSupportService";
import { runSafetyCheck } from "../medicationSafety/services/medicationSafetyService";
import { fetchTriage, runAssessment } from "../predictive/services/predictiveService";
import { PriorityList } from "./components/PriorityList";
import { VoiceView } from "./components/VoiceViews";
import { VoiceProvider } from "./context/VoiceProvider";
import { useVoice } from "./context/voiceContext";
import { runTool, saveRiskAssessment, saveVitals } from "./tools/registry";

vi.mock("../clinicalData/services/clinicalDataService", () => ({ createVitals: vi.fn() }));
vi.mock("../clinicalSupport/services/clinicalSupportService", () => ({ runClinicalDiagnosis: vi.fn() }));
vi.mock("../medicationSafety/services/medicationSafetyService", () => ({ runSafetyCheck: vi.fn() }));
vi.mock("../auth/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("./services/voiceService", () => ({ fetchVoiceConfig: vi.fn(async () => ({ provider: "grok" })), fetchVoiceToken: vi.fn(), askAssistant: vi.fn() }));
vi.mock("./hooks/useChatVoiceAgent", () => ({
  useChatVoiceAgent: () => ({ status: "idle", error: null, caption: { who: null, text: "" }, start: vi.fn(), stop: vi.fn(), notify: vi.fn(), send: vi.fn(), canListen: true, language: "en", setLanguage: vi.fn(), languages: { en: { label: "English" } } }),
}));
vi.mock("./hooks/useVoiceAgent", () => ({
  useVoiceAgent: () => ({ status: "idle", error: null, caption: { who: null, text: "" }, start: vi.fn(), stop: vi.fn(), notify: vi.fn() }),
}));
vi.mock("../predictive/services/predictiveService", () => ({ fetchTriage: vi.fn(), runAssessment: vi.fn() }));

const patient = { id: 7, name: "Ahmed Khan" };
const ranked = [
  { id: 7, fullName: "Ahmed Khan", age: 62, gender: "MALE", score: 65, components: [{ key: "risk", label: "Latest risk assessment: high", points: 40 }] },
];

const deps = (extra = {}) => ({
  token: "t",
  show: vi.fn(),
  getPatient: () => patient,
  getPriority: () => ranked,
  setPriority: vi.fn(),
  openPatient: vi.fn(),
  ...extra,
});

beforeEach(() => vi.clearAllMocks());

describe("voice tools", () => {
  test("morning_round gives the model reasons and scores but no names", async () => {
    fetchTriage.mockResolvedValue({ patients: ranked });
    const d = deps();
    const result = await runTool("morning_round", {}, d);
    expect(result.patients[0]).toMatchObject({ rank: 1, score: 65, reasons: ["Latest risk assessment: high"] });
    expect(JSON.stringify(result)).not.toContain("Ahmed");
    expect(d.setPriority).toHaveBeenCalledWith(ranked);
  });

  test("open_priority_patient opens the ranked patient and refuses an unknown rank", async () => {
    const d = deps();
    await runTool("open_priority_patient", { rank: 1 }, d);
    expect(d.openPatient).toHaveBeenCalledWith(patient);
    expect((await runTool("open_priority_patient", { rank: 3 }, d)).error).toBeTruthy();
  });

  test("patient tools ask for a patient first and call nothing", async () => {
    for (const name of ["check_medication", "run_diagnosis", "record_vitals", "assess_risk"]) {
      const result = await runTool(name, {}, deps({ getPatient: () => null }));
      expect(result.error).toMatch(/No patient/);
    }
    expect(runSafetyCheck).not.toHaveBeenCalled();
    expect(runClinicalDiagnosis).not.toHaveBeenCalled();
  });

  test("check_medication never calls an unchecked drug safe", async () => {
    runSafetyCheck.mockResolvedValue({ result: { summary: { critical: 0, warning: 0, safe: false, unrecognised: ["Zzz"] }, flags: [] } });
    const result = await runTool("check_medication", { drugs: [{ drugName: "Zzz" }] }, deps());
    expect(runSafetyCheck).toHaveBeenCalledWith("t", { patientId: 7, prescription: [{ drugName: "Zzz", dose: "", frequency: "" }] });
    expect(result.fullyChecked).toBe(false);
    expect(result.verdict).toMatch(/cannot be called safe/);
  });

  test("run_diagnosis sends the symptoms and returns the ranking", async () => {
    runClinicalDiagnosis.mockResolvedValue({ differentials: [{ diagnosis: "Dengue", probability: 0.62, urgency: "urgent" }] });
    const result = await runTool("run_diagnosis", { chiefComplaint: "fever", symptoms: ["fever", "headache"], daysOfIllness: 3 }, deps());
    expect(runClinicalDiagnosis).toHaveBeenCalledWith("t", { patientId: 7, chiefComplaint: "fever", symptoms: ["fever", "headache"], daysOfIllness: 3 });
    expect(result.differentials[0]).toEqual({ diagnosis: "Dengue", probability: "62%", urgency: "urgent" });
  });

  test("run_diagnosis tells the doctor when the model is not confident enough to rank anything", async () => {
    runClinicalDiagnosis.mockResolvedValue({ differentials: [], statisticalModel: { available: true, status: "uncertain", message: "Not confident: add more symptoms." } });
    const result = await runTool("run_diagnosis", { chiefComplaint: "fever", symptoms: ["fever"] }, deps());
    expect(result).toEqual({ differentials: [], message: "Not confident: add more symptoms." });
  });

  test("record_vitals converts Fahrenheit, rejects impossible values and saves nothing", async () => {
    const d = deps();
    const result = await runTool("record_vitals", { systolicBp: 140, diastolicBp: 90, temperatureF: 101 }, d);
    expect(result.status).toBe("waiting_for_doctor");
    expect(result.values).toEqual({ systolicBp: 140, diastolicBp: 90, temperatureC: 38.3 });
    expect((await runTool("record_vitals", { systolicBp: 900 }, d)).error).toMatch(/between 40 and 300/);
    expect(createVitals).not.toHaveBeenCalled();
  });

  test("assess_risk runs the model only after Save", async () => {
    const result = await runTool("assess_risk", {}, deps());
    expect(result.status).toBe("waiting_for_doctor");
    expect(runAssessment).not.toHaveBeenCalled();
    runAssessment.mockResolvedValue({ conditions: [{ key: "diabetes", label: "Diabetes", category: "high", probability: 0.4 }] });
    const saved = await saveRiskAssessment("t", patient);
    expect(saved.summary).toContain("Diabetes: high (40%)");
  });

  test("a failed request is shown and reported, not thrown", async () => {
    runSafetyCheck.mockRejectedValue(new Error("Patient not assigned to you"));
    const d = deps();
    const result = await runTool("check_medication", { drugs: [{ drugName: "Ibuprofen" }] }, d);
    expect(result.error).toBeTruthy();
    expect(d.show).toHaveBeenCalledWith(expect.objectContaining({ kind: "error", message: "Patient not assigned to you" }));
  });

  test("saveVitals sends only the checked values", async () => {
    await saveVitals("t", patient, { heartRate: "80", weightKg: "" });
    expect(createVitals).toHaveBeenCalledWith("t", { patientId: 7, heartRate: 80 });
  });
});

describe("voice cards", () => {
  test("the vitals card writes only when Save is pressed, with the edited value", async () => {
    createVitals.mockResolvedValue({});
    const agent = { notify: vi.fn() };
    const view = { kind: "vitals", patient, values: { heartRate: 80 } };
    render(<VoiceView view={view} token="t" onView={vi.fn()} agent={agent} />);
    expect(createVitals).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Heart rate"), { target: { value: "82" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(createVitals).toHaveBeenCalledWith("t", { patientId: 7, heartRate: 82 }));
    await vi.waitFor(() => expect(agent.notify).toHaveBeenCalled());
  });

  test("the priority list shows reasons and an empty state", () => {
    const onOpen = vi.fn();
    const { rerender } = render(<PriorityList patients={ranked} onOpen={onOpen} />);
    expect(screen.getByText(/Latest risk assessment: high/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith(patient);
    rerender(<PriorityList patients={[]} onOpen={onOpen} />);
    expect(screen.getByText(/No assigned adult patients/)).toBeInTheDocument();
  });
});

describe("voice patient", () => {
  const seen = { current: null };
  const Probe = () => {
    const value = useVoice();
    useEffect(() => {
      seen.current = value;
    });
    return null;
  };
  const mount = (role) => {
    useAuth.mockReturnValue({ token: "t", user: { id: 1, role } });
    return render(
      <MemoryRouter>
        <VoiceProvider>
          <Probe />
        </VoiceProvider>
      </MemoryRouter>,
    );
  };

  test("a page choosing a patient sets the voice patient, and changing patient closes the open card", async () => {
    fetchTriage.mockResolvedValue({ patients: ranked });
    mount("DOCTOR");
    await act(async () => {
      seen.current.selectPatient({ id: 7, name: "Ahmed Khan" });
    });
    expect(screen.getByText(/Voice patient: Ahmed Khan #7/)).toBeInTheDocument();

    await act(async () => {
      await seen.current.callTool("morning_round");
    });
    expect(screen.getByLabelText("Voice result")).toBeInTheDocument();

    await act(async () => {
      seen.current.selectPatient({ id: 9, name: "Sara Noor" });
    });
    expect(screen.getByText(/Voice patient: Sara Noor #9/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Voice result")).not.toBeInTheDocument();
  });

  test("the dashboard button loads the list without opening the floating voice card", async () => {
    fetchTriage.mockResolvedValue({ patients: ranked });
    mount("DOCTOR");
    await act(async () => {
      await seen.current.loadPriority();
    });
    expect(seen.current.priority).toHaveLength(1);
    expect(screen.queryByLabelText("Voice result")).not.toBeInTheDocument();
  });

  test("clearing the patient removes the label, and other roles get no voice assistant", async () => {
    mount("DOCTOR");
    await act(async () => seen.current.selectPatient({ id: 7, name: "Ahmed Khan" }));
    await act(async () => seen.current.selectPatient(null));
    expect(screen.queryByText(/Voice patient/)).not.toBeInTheDocument();
  });

  test("a receptionist sees no mic button", () => {
    mount("RECEPTIONIST");
    expect(screen.queryByRole("button", { name: /Talk to MedPilot/ })).not.toBeInTheDocument();
    expect(seen.current.selectPatient?.()).toBeUndefined(); // the default context does nothing and does not throw
  });
});
