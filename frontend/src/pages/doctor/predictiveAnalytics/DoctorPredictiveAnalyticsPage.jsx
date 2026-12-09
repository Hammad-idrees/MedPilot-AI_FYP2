import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../../../features/auth/context/AuthContext";
import {
  useCareGaps,
  useCohortTriage,
  useMedicationRisks,
  usePatientRiskInputs,
  usePatientTrajectories,
  usePublishedScores,
  useRiskAssessment,
  useRiskCohort,
  useRiskHistory,
  useRiskProfile,
} from "../../../features/predictive/hooks/usePredictive";
import { useVoice } from "../../../features/voice/context/voiceContext";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";
import { Step1_PatientInput } from "./components/Step1_PatientInput";
import { Step2_RiskResults } from "./components/Step2_RiskResults";
import { Step3_Intervention } from "./components/Step3_Intervention";
import { ModelPerformancePanel } from "./components/ModelPerformancePanel";
import { ClinicOverview } from "../../../features/predictive/components/ClinicOverview";

const STEPS_META = [
  { n: 1, label: "Data Input", sub: "Patient selection and the values the models will use" },
  { n: 2, label: "Risk Results", sub: "Scores, guideline status and what drove each result" },
  { n: 3, label: "Intervention", sub: "Suggested next steps and assessment history" },
];

const VIEWS = [
  { key: "patient", label: "Assess a patient" },
  { key: "overview", label: "Clinic overview" },
];

function ViewToggle({ view, onChange }) {
  return (
    <div role="group" aria-label="Predictive analytics view" className="mb-5 inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm font-semibold shadow-sm">
      {VIEWS.map((v) => (
        <button
          key={v.key}
          type="button"
          onClick={() => onChange(v.key)}
          aria-pressed={view === v.key}
          className={`rounded-md px-4 py-1.5 transition-colors ${view === v.key ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}

function StepIndicator({ step }) {
  return (
    <div className="flex items-center gap-0">
      {STEPS_META.map((s, i) => {
        const done = step > s.n;
        const active = step === s.n;
        return (
          <div key={s.n} className="flex items-center">
            {i > 0 && <div className={`h-px w-8 transition-colors md:w-14 ${done ? "bg-white/70" : active ? "bg-white/40" : "bg-white/20"}`} />}
            <div className="flex flex-col items-center gap-1.5">
              <div
                className={[
                  "flex h-9 w-9 items-center justify-center rounded-full text-xs font-extrabold transition-all duration-200",
                  done ? "bg-emerald-400 text-white shadow-md shadow-emerald-500/40" : "",
                  active ? "bg-white text-blue-700 shadow-lg shadow-black/20 ring-4 ring-white/30" : "",
                  !done && !active ? "bg-white/15 text-white/70 ring-1 ring-white/20" : "",
                ].join(" ")}
              >
                {done ? "✓" : s.n}
              </div>
              <span className={`hidden whitespace-nowrap text-[10px] font-semibold md:block ${active ? "text-white" : done ? "text-emerald-300" : "text-white/70"}`}>{s.label}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function DoctorPredictiveAnalyticsPage() {
  const [searchParams] = useSearchParams();
  const { user, logout } = useAuth();
  const { selectPatient } = useVoice();

  const [view, setView] = useState("patient");
  const [step, setStep] = useState(1);
  const [patientId, setPatientId] = useState(searchParams.get("patient") || "");
  const [edited, setEdited] = useState({});

  const cohort = useRiskCohort();
  const inputs = usePatientRiskInputs(patientId);
  const history = useRiskHistory(patientId);
  const riskProfile = useRiskProfile(patientId);
  const publishedScores = usePublishedScores(patientId);
  const refreshPublishedScores = publishedScores.refresh;
  // Saving the profile changes the published scores, so they are read again once it is saved.
  const profile = {
    ...riskProfile,
    save: async (changes) => {
      const saved = await riskProfile.save(changes);
      if (saved) refreshPublishedScores();
      return saved;
    },
  };
  const trajectories = usePatientTrajectories(patientId);
  const careGaps = useCareGaps(patientId);
  const medicationRisks = useMedicationRisks(patientId);
  const [mode, setMode] = useState("risk");
  const triage = useCohortTriage(mode === "priority");
  const { result: latestResult, isLoading: isRunning, error: runError, assess, reset } = useRiskAssessment();

  // An assessment is only shown under the patient it was run for, however the selection changed meanwhile.
  const assessment = latestResult && String(latestResult.patientId) === String(patientId) ? latestResult : null;
  const visibleStep = step > 1 && !assessment ? 1 : step;
  const assessedPatient = assessment ? cohort.patients.find((p) => p.id === assessment.patientId) : null;

  // the voice assistant acts on the patient shown here (also when the page was opened with ?patient=)
  useEffect(() => {
    const shown = cohort.patients.find((p) => String(p.id) === String(patientId));
    if (shown) selectPatient?.({ id: shown.id, name: shown.fullName }); // an empty page keeps the voice patient it was opened with
  }, [patientId, cohort.patients, selectPatient]);

  const handlePatientChange = (id) => {
    setPatientId(id);
    setEdited({});
    reset();
  };

  const handleEdit = useCallback((key, value) => {
    setEdited((current) => {
      const next = { ...current };
      if (value == null || Number.isNaN(value)) delete next[key];
      else next[key] = value;
      return next;
    });
  }, []);

  const handleRun = async () => {
    const result = await assess(patientId, edited);
    if (result) {
      setStep(2);
      history.refresh();
      cohort.refresh();
      if (mode === "priority") triage.refresh();
    }
  };

  const handleNewAssessment = () => {
    reset();
    setStep(1);
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-5xl px-4 py-8 md:px-8">
        <div className="relative mb-6 overflow-hidden rounded-2xl bg-linear-to-r from-blue-700 via-blue-600 to-indigo-600 px-6 py-6 shadow-lg shadow-blue-500/25">
          <div className="pointer-events-none absolute -right-12 -top-12 h-52 w-52 rounded-full bg-white/5 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-10 left-1/3 h-40 w-40 rounded-full bg-indigo-400/20 blur-2xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-6">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-blue-200">Predictive Analytics · Module 4</p>
              <h1 className="mt-0.5 text-xl font-extrabold leading-tight text-white">Predictive Risk Analytics</h1>
              <p className="mt-1 text-sm text-blue-100/80">{view === "overview" ? "How the clinic's patients are doing, from structured results" : STEPS_META[visibleStep - 1].sub}</p>
            </div>
            {view === "patient" ? <StepIndicator step={visibleStep} /> : null}
          </div>
        </div>

        <ViewToggle view={view} onChange={setView} />

        {view === "overview" && <ClinicOverview />}

        {view === "patient" && visibleStep === 1 && (
          <Step1_PatientInput
            cohort={cohort}
            patientId={patientId}
            onPatientChange={handlePatientChange}
            inputs={inputs}
            edited={edited}
            onEdit={handleEdit}
            onRun={handleRun}
            isRunning={isRunning}
            runError={runError}
            profile={profile}
            publishedScores={publishedScores}
            trajectories={trajectories}
            careGaps={careGaps}
            medicationRisks={medicationRisks}
            mode={mode}
            onModeChange={setMode}
            triage={triage}
          />
        )}

        {view === "patient" && visibleStep === 2 && <Step2_RiskResults assessment={assessment} patient={assessedPatient} onBack={() => setStep(1)} onNext={() => setStep(3)} />}

        {view === "patient" && visibleStep === 3 && (
          <Step3_Intervention
            assessment={assessment}
            patient={assessedPatient}
            history={history}
            onBack={() => setStep(2)}
            onNewAssessment={handleNewAssessment}
          />
        )}

        <ModelPerformancePanel />
      </main>
    </div>
  );
}
