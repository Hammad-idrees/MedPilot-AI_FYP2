import { useRef, useState } from "react";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useMyAssignedPatients } from "../../../features/patients/hooks/useMyAssignedPatients";
import { getCalculatorInputs, listCalculators, runCalculator } from "../../../features/decisionSupport/services/decisionSupportService";
import { useRequest } from "../../../features/decisionSupport/hooks/useRequest";
import { CalculatorForm } from "../../../features/decisionSupport/components/CalculatorForm";
import { CalculatorResult } from "../../../features/decisionSupport/components/CalculatorResult";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";

const fieldClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

export function DoctorCalculatorsPage() {
  const { user, token, logout } = useAuth();
  const { patients } = useMyAssignedPatients();
  const catalogue = useRequest("calculators", listCalculators);

  const [calculatorId, setCalculatorId] = useState("");
  const [patientId, setPatientId] = useState("");
  const [outcome, setOutcome] = useState({ result: null, error: null, busy: false });
  // a reply for an earlier calculator or patient must never appear under the current form
  const latest = useRef(0);

  const prefill = useRequest(patientId ? `inputs|${patientId}` : null, (t) => getCalculatorInputs(t, patientId));
  const calculators = catalogue.data?.calculators ?? [];
  const calculator = calculators.find((c) => c.id === calculatorId) ?? null;

  const choose = (setter) => (e) => {
    setter(e.target.value);
    latest.current += 1;
    setOutcome({ result: null, error: null, busy: false });
  };

  const calculate = async (inputs) => {
    const request = (latest.current += 1);
    setOutcome({ result: null, error: null, busy: true });
    try {
      const res = await runCalculator(token, calculator.id, inputs);
      if (request === latest.current) setOutcome({ result: res.result, error: null, busy: false });
    } catch (error) {
      if (request === latest.current) setOutcome({ result: null, error, busy: false });
    }
  };

  // wait for the record values before showing the form, so they start in the fields
  const waitingForRecord = Boolean(patientId) && prefill.isLoading;

  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />
      <main className="mx-auto w-full max-w-3xl space-y-5 px-4 py-7 md:px-8">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Clinical calculators</h1>
          <p className="mt-1 text-sm text-slate-500">
            Scores computed by tested rules. They support your judgement and do not replace it; each result names its source and limits.
          </p>
        </div>

        {catalogue.error ? (
          <Alert tone="error" title="Could not load the calculators">
            {catalogue.error.message || "Request failed"}
          </Alert>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-[12px] font-medium text-slate-600">Calculator</span>
            <select className={fieldClass} value={calculatorId} onChange={choose(setCalculatorId)}>
              <option value="">Choose a calculator</option>
              {calculators.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[12px] font-medium text-slate-600">Start from a patient&apos;s record (optional)</span>
            <select className={fieldClass} value={patientId} onChange={choose(setPatientId)}>
              <option value="">No patient</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </select>
          </label>
        </div>

        {calculator ? <p className="text-sm text-slate-600">{calculator.description}</p> : null}
        {prefill.error ? (
          <Alert tone="warning" title="Could not read the patient's record">
            {prefill.error.message || "Request failed"} You can still enter values by hand.
          </Alert>
        ) : null}
        {prefill.data ? <p className="text-xs text-slate-500">{prefill.data.note}</p> : null}

        {calculator && !waitingForRecord ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <CalculatorForm
              key={`${calculator.id}|${patientId}|${prefill.data ? "loaded" : "empty"}`}
              calculator={calculator}
              prefill={prefill.data?.inputs}
              hints={prefill.data?.hints}
              busy={outcome.busy}
              onSubmit={calculate}
            />
          </div>
        ) : null}
        {waitingForRecord ? <p className="text-sm text-slate-500">Reading the patient&apos;s record...</p> : null}

        {outcome.error ? (
          <Alert tone="error" title="Could not calculate">
            {outcome.error.message || "Request failed"}
          </Alert>
        ) : null}
        {/* a live region is only announced if it exists before its content does, so it is always rendered */}
        <div role="status" aria-live="polite" aria-label="Calculation result">
          {outcome.result ? <CalculatorResult result={outcome.result} /> : null}
        </div>
      </main>
    </div>
  );
}
