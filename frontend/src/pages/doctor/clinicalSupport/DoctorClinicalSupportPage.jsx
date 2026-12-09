import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useMyAssignedPatients } from "../../../features/patients/hooks/useMyAssignedPatients";
import { useVoice } from "../../../features/voice/context/voiceContext";
import { usePatientLabReports } from "../../../features/clinicalData/hooks/usePatientLabReports";
import { useRunClinicalDiagnosis } from "../../../features/clinicalSupport/hooks/useRunClinicalDiagnosis";
import { useAiExplanation, useAiExplanationStatus } from "../../../features/clinicalSupport/hooks/useAiExplanation";
import { useEvidenceReview } from "../../../features/clinicalSupport/hooks/useEvidenceReview";
import { useOutbreakCities, useOutbreakRadar } from "../../../features/clinicalSupport/hooks/useOutbreakRadar";
import { useSaveDiagnosis } from "../../../features/patientRecords/hooks/useSaveDiagnosis";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";
import { ClinicalHeader } from "./components/ClinicalHeader";
import { DiagnosisResultsPanel } from "./components/DiagnosisResultsPanel";
import { PatientPresentationForm } from "./components/PatientPresentationForm";
import { calculateAge } from "./components/constants";

export function DoctorClinicalSupportPage() {
  const { user, logout } = useAuth();
  const {
    patients,
    isLoading: loadingPatients,
    error: patientsError,
    refresh,
  } = useMyAssignedPatients();
  const { support, isLoading: running, error, runDiagnosis, reset } = useRunClinicalDiagnosis();
  const ai = useAiExplanation();
  const aiStatus = useAiExplanationStatus();
  const evidence = useEvidenceReview();
  // The case exactly as it was diagnosed, so the optional AI explanation reads the same input.
  const [lastCase, setLastCase] = useState(null);
  const { save: saveDiag, saving: savingDiag, saved: savedDiag, reportId: savedReportId, error: saveError, reset: resetSave } = useSaveDiagnosis();

  // The guided interview hands over what it collected through router state.
  const prefill = useLocation().state?.interview;

  const { selectPatient } = useVoice();
  const [patientId, setPatientId] = useState("");
  const [age, setAge] = useState("");
  const [gender, setGender] = useState("");
  const [chiefComplaint, setChiefComplaint] = useState(prefill?.chiefComplaint ?? "");
  const [symptomsText, setSymptomsText] = useState(prefill?.symptomsText ?? "");
  const [vitals, setVitals] = useState("");
  const [additionalNotes, setAdditionalNotes] = useState(prefill?.additionalNotes ?? "");
  // optional, for the severity of each diagnosis
  const [daysOfIllness, setDaysOfIllness] = useState("");
  const [dangerSigns, setDangerSigns] = useState([]);
  // Lab reports the doctor chose to include: none by default. Every result in them is used by the model.
  const [selectedLabReportIds, setSelectedLabReportIds] = useState([]);
  const labReports = usePatientLabReports(patientId);

  // Local disease activity: the city the patient is seen in (the clinic's city by default; the choice is remembered)
  const outbreakCities = useOutbreakCities();
  const [cityChoice, setCityChoice] = useState(() => {
    try {
      return localStorage.getItem("medpilot.outbreakCity") || "";
    } catch {
      return "";
    }
  });
  const city = cityChoice || outbreakCities.defaultCity;
  const setCity = (value) => {
    setCityChoice(value);
    try {
      localStorage.setItem("medpilot.outbreakCity", value);
    } catch {
      /* the choice is only a convenience */
    }
  };
  const radar = useOutbreakRadar(outbreakCities.enabled ? city : "");
  const cityOptions = useMemo(
    () => (outbreakCities.enabled ? outbreakCities.cities.map((c) => ({ value: c.key, label: `${c.name} (${c.province})` })) : []),
    [outbreakCities],
  );

  // The report sits below the form: bring it into view when a run starts and when its answer arrives.
  const reportRef = useRef(null);
  useEffect(() => {
    if (running || support || error) reportRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [running, support, error]);

  const patientOptions = useMemo(
    () =>
      patients.map((p) => ({
        value: String(p.id),
        label: `${p.fullName} • ${p.gender || "N/A"} • ${p.bloodGroup || "N/A"}`,
      })),
    [patients],
  );

  const selectedPatient = useMemo(
    () => patients.find((p) => String(p.id) === patientId) || null,
    [patients, patientId],
  );

  const onPatientChange = (value) => {
    setPatientId(value);
    const patient = patients.find((p) => String(p.id) === value);
    // the voice assistant acts on the patient shown here
    selectPatient?.(patient ? { id: patient.id, name: patient.fullName } : null);
    setAge(patient ? calculateAge(patient.dateOfBirth) : "");
    setGender(patient?.gender || "");
    setSelectedLabReportIds([]);
    setDangerSigns([]);
    setDaysOfIllness("");
    reset();
    resetSave();
    ai.reset();
    evidence.reset();
    setLastCase(null);
  };

  const handleSaveDiagnosis = () => {
    if (!support || !patientId) return;
    saveDiag({
      patientId:     Number(patientId),
      chiefComplaint,
      symptomsText,
      vitals,
      differentials:  support.differentials  || [],
      urgentFlags:    support.urgentFlags     || [],
      notes:          additionalNotes,
    });
  };

  const canRun = Boolean(
    patientId &&
      age &&
      gender &&
      chiefComplaint.trim() &&
      symptomsText.split(",").map((s) => s.trim()).filter(Boolean).length,
  );

  const onSubmit = async (e) => {
    e.preventDefault();
    const symptoms = symptomsText.split(",").map((s) => s.trim()).filter(Boolean);
    const caseInput = {
      patientId: Number(patientId),
      age: Number(age),
      gender,
      chiefComplaint: chiefComplaint.trim(),
      symptoms,
      vitals: vitals.trim(),
      additionalNotes: additionalNotes.trim(),
      labReportIds: selectedLabReportIds,
      ...(daysOfIllness !== "" ? { daysOfIllness: Number(daysOfIllness) } : {}),
      dangerSigns,
      ...(city ? { city } : {}),
    };
    ai.reset();
    evidence.reset();
    resetSave();
    setLastCase(caseInput);
    await runDiagnosis(caseInput);
  };

  const onRunAi = () => {
    if (lastCase) ai.run(lastCase);
  };

  // Diagnosis 2.0 follow-up questions: each answer re-runs the model on the same case with the answers so far.
  const rerunWithAnswers = async (answers) => {
    if (!lastCase) return;
    const caseInput = { ...lastCase, answers };
    ai.reset();
    evidence.reset();
    resetSave();
    setLastCase(caseInput);
    await runDiagnosis(caseInput);
  };
  const onAnswer = (symptomId, yes) => rerunWithAnswers({ ...(lastCase?.answers || {}), [symptomId]: yes });
  const onClearAnswers = () => rerunWithAnswers({});
  const onRunEvidenceReview = () => {
    if (lastCase) evidence.run(lastCase);
  };

  return (
    <div className="min-h-screen bg-(--bg)">
      <DoctorTopNavbar user={user} onLogout={logout} />
      <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 md:px-8 md:py-8">
        <ClinicalHeader onRefresh={refresh} loadingPatients={loadingPatients} patientId={patientId} stage={running ? "running" : support ? "report" : "case"} />

        {patientsError ? (
          <Alert tone="error" title="Could not load assigned patients">
            {patientsError.message || "Request failed"}
          </Alert>
        ) : null}

        <PatientPresentationForm
          patientOptions={patientOptions}
          patientId={patientId}
          selectedPatient={selectedPatient}
          onPatientChange={onPatientChange}
          age={age}
          setAge={setAge}
          gender={gender}
          setGender={setGender}
          chiefComplaint={chiefComplaint}
          setChiefComplaint={setChiefComplaint}
          symptomsText={symptomsText}
          setSymptomsText={setSymptomsText}
          vitals={vitals}
          setVitals={setVitals}
          additionalNotes={additionalNotes}
          setAdditionalNotes={setAdditionalNotes}
          daysOfIllness={daysOfIllness}
          setDaysOfIllness={setDaysOfIllness}
          dangerSigns={dangerSigns}
          setDangerSigns={setDangerSigns}
          labReports={labReports}
          selectedLabReportIds={selectedLabReportIds}
          setSelectedLabReportIds={setSelectedLabReportIds}
          onSubmit={onSubmit}
          canRun={canRun}
          running={running}
          city={city}
          setCity={setCity}
          cityOptions={cityOptions}
          radar={radar}
        />

        <div ref={reportRef} className="scroll-mt-6">
          <DiagnosisResultsPanel
            running={running}
            error={error}
            support={support}
            patientId={patientId}
            patientName={selectedPatient?.fullName}
            onSave={handleSaveDiagnosis}
            saving={savingDiag}
            saved={savedDiag}
            savedReportId={savedReportId}
            saveError={saveError}
            aiStatus={aiStatus}
            aiExplanation={ai.explanation}
            aiLoading={ai.isLoading}
            aiError={ai.error}
            onRunAi={onRunAi}
            answers={lastCase?.answers || {}}
            onAnswer={onAnswer}
            onClearAnswers={onClearAnswers}
            evidenceReview={evidence.review}
            evidenceLoading={evidence.isLoading}
            evidenceError={evidence.error}
            onRunEvidenceReview={onRunEvidenceReview}
          />
        </div>
      </main>
    </div>
  );
}
