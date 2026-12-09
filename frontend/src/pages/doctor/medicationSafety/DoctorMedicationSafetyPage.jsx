import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ShieldCheck } from "lucide-react";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useMyAssignedPatients } from "../../../features/patients/hooks/useMyAssignedPatients";
import { useSafetyCheck } from "../../../features/medicationSafety/hooks/useSafetyCheck";
import { useVoice } from "../../../features/voice/context/voiceContext";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";
import { StepIndicator } from "./components/StepIndicator";
import { Step1_PrescriptionEntry } from "./components/Step1_PrescriptionEntry";
import { Step2_SafetyCheck } from "./components/Step2_SafetyCheck";
import { Step3_DosagePreview } from "./components/Step3_DosagePreview";
import { Step4_GeneratePrescription } from "./components/Step4_GeneratePrescription";
import { uncheckedItems } from "../../../features/medicationSafety/utils/uncheckedItems";

const INITIAL_RENAL_INPUTS = { gfr: "", hepaticStatus: "Normal", isPregnant: false };

const STEP_TITLES = {
  1: { title: "Prescription & Medication Entry", sub: "Select a patient and build the new prescription." },
  2: { title: "Safety Check",                   sub: "Review drug interactions, allergy conflicts, contraindications and duplicate therapy." },
  3: { title: "Dosage Review",                  sub: "Compare proposed doses against recommended ranges and adjust if needed." },
  4: { title: "Generate Prescription",          sub: "Preview, approve, and save the finalised prescription." },
};

export function DoctorMedicationSafetyPage() {
  const { user, logout } = useAuth();
  const { patients, isLoading: loadingPatients } = useMyAssignedPatients();
  const [searchParams] = useSearchParams();
  const { selectPatient } = useVoice();
  const [queryApplied, setQueryApplied] = useState(false);

  /* ── Step state ── */
  const [step, setStep] = useState(1);

  /* ── Step 1 state ── */
  const [patientId, setPatientId]     = useState("");
  const [prescription, setPrescription] = useState([]);   // drugs being prescribed

  /* Deep link from clinical diagnosis: ?patient=123 */
  if (!loadingPatients && !queryApplied) {
    const q = searchParams.get("patient");
    if (q && patients.some((p) => String(p.id) === String(q))) {
      setQueryApplied(true);
      setPatientId(String(q));
      const linked = patients.find((p) => String(p.id) === String(q));
      selectPatient?.({ id: linked.id, name: linked.fullName });
    }
  }

  const selectedPatient = useMemo(
    () => patients.find((p) => String(p.id) === patientId) || null,
    [patients, patientId],
  );

  // Parse the patient's saved currentMedications string (comma-separated drug names)
  // into the [{drugName, dose, frequency}] shape the panels and safety checker expect.
  const existingMeds = useMemo(() => {
    const raw = selectedPatient?.currentMedications;
    if (!raw) return [];
    return raw
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ drugName: name, dose: "", frequency: "" }));
  }, [selectedPatient]);

  const handlePatientChange = (val) => {
    setPatientId(val);
    // the voice assistant acts on the patient shown here
    const chosen = patients.find((p) => String(p.id) === String(val));
    selectPatient?.(chosen ? { id: chosen.id, name: chosen.fullName } : null);
    setPrescription([]);
    setOverrides({});
    setAdjustments({});
    setRenalInputs(INITIAL_RENAL_INPUTS);
    setAiDrugCheck(null);
    setAiResolution({});
    safety.reset();
    setStep(1);
  };

  const addDrug    = (drug) => setPrescription((p) => [...p, drug]);
  const removeDrug = (id)   => setPrescription((p) => p.filter((d) => d.id !== id));

  /* ── Step 2 state ── */
  const [overrides, setOverrides] = useState({});
  // AI drug check: its answer, and the brand -> generic names the rules then check (sent with every check and the save)
  const [aiDrugCheck, setAiDrugCheck] = useState(null);
  const [aiResolution, setAiResolution] = useState({});
  const handleOverride = (flagId, reason) => setOverrides((o) => ({ ...o, [flagId]: reason }));

  /* ── Step 3 state ── */
  const [adjustments, setAdjustments] = useState({});
  const handleAdjust = (drugId, val) => setAdjustments((a) => ({ ...a, [drugId]: val }));
  const [renalInputs, setRenalInputs] = useState(INITIAL_RENAL_INPUTS);

  /* ── Server-side safety check, shared by steps 2 and 3 ── */
  const safety = useSafetyCheck();
  const { check: runCheck } = safety;

  // What will actually be prescribed: original doses with any Step 3 adjustments applied.
  const effectivePrescription = useMemo(
    () =>
      prescription.map(({ drugName, dose, frequency, id }) => ({
        drugName,
        frequency,
        dose: adjustments[id] ?? dose,
      })),
    [prescription, adjustments],
  );

  const requestPayload = useMemo(
    () =>
      patientId && effectivePrescription.length > 0
        ? {
            patientId: Number(patientId),
            prescription: effectivePrescription,
            gfr: renalInputs.gfr === "" ? undefined : Number(renalInputs.gfr),
            hepaticStatus: renalInputs.hepaticStatus,
            isPregnant: renalInputs.isPregnant,
            ...(Object.keys(aiResolution).length ? { aiResolution } : {}),
          }
        : null,
    [patientId, effectivePrescription, renalInputs, aiResolution],
  );

  const handleAiDrugCheck = (answer) => {
    setAiDrugCheck(answer);
    setAiResolution((current) => ({ ...current, ...(answer?.aiResolution ?? {}) }));
  };

  const runSafetyCheck = useCallback(() => {
    if (requestPayload) runCheck(requestPayload);
  }, [runCheck, requestPayload]);

  // The steps must not advance on a result computed for doses or inputs that have since changed.
  const safetyView = useMemo(
    () => ({ ...safety, stale: !!requestPayload && safety.resultKey !== JSON.stringify(requestPayload) }),
    [safety, requestPayload],
  );

  const nav = {
    next: () => setStep((s) => Math.min(4, s + 1)),
    back: () => setStep((s) => Math.max(1, s - 1)),
  };

  const { title, sub } = STEP_TITLES[step];

  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-5xl px-4 py-8 md:px-8">

        {/* Page header */}
        <motion.div
          initial={{ opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: "easeOut" }}
          className="mb-6 relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-600 px-7 py-6 shadow-lg shadow-blue-500/20"
        >
          {/* Decorative blobs */}
          <div className="pointer-events-none absolute -right-12 -top-12 h-52 w-52 rounded-full bg-white/5 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-10 left-1/3 h-40 w-40 rounded-full bg-indigo-500/20 blur-2xl" />

          <div className="relative flex flex-wrap items-start justify-between gap-4">
            {/* Left — icon + text */}
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white ring-1 ring-white/20">
                <ShieldCheck size={23} />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-blue-200">
                  Clinical Safety · AI-Assisted
                </p>
                <h1 className="mt-0.5 text-xl font-extrabold leading-tight text-white">
                  Medication Safety Checker
                </h1>
                <p className="mt-1 text-sm leading-relaxed text-blue-100/80">
                  {title} — {sub}
                </p>
              </div>
            </div>

            {/* Step indicator */}
            <StepIndicator current={step} />
          </div>
        </motion.div>

        {/* Step content */}
        {step === 1 && (
          <Step1_PrescriptionEntry
            patients={patients}
            loadingPatients={loadingPatients}
            patientId={patientId}
            onPatientChange={handlePatientChange}
            selectedPatient={selectedPatient}
            existingMeds={existingMeds}
            loadingMeds={false}
            prescription={prescription}
            onAddDrug={addDrug}
            onRemoveDrug={removeDrug}
            onNext={nav.next}
          />
        )}

        {step === 2 && (
          <Step2_SafetyCheck
            prescription={prescription}
            existingMeds={existingMeds}
            safety={safetyView}
            onRun={runSafetyCheck}
            overrides={overrides}
            onOverride={handleOverride}
            requestPayload={requestPayload}
            aiDrugCheck={aiDrugCheck}
            onAiDrugCheck={handleAiDrugCheck}
            onBack={nav.back}
            onNext={nav.next}
          />
        )}

        {step === 3 && (
          <Step3_DosagePreview
            prescription={prescription}
            patient={selectedPatient}
            adjustments={adjustments}
            onAdjust={handleAdjust}
            overrides={overrides}
            safety={safetyView}
            onRun={runSafetyCheck}
            renalInputs={renalInputs}
            onRenalInputs={setRenalInputs}
            onBack={nav.back}
            onNext={nav.next}
          />
        )}

        {step === 4 && (
          <Step4_GeneratePrescription
            prescription={prescription}
            patient={selectedPatient}
            adjustments={adjustments}
            overrides={overrides}
            renalInputs={renalInputs}
            doctorName={user?.fullName}
            unchecked={uncheckedItems(safety.result?.summary)}
            aiResolution={aiResolution}
            onBack={nav.back}
          />
        )}
      </main>
    </div>
  );
}
