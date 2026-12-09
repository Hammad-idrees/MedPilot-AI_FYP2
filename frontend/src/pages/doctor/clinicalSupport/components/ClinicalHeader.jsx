import { Link } from "react-router-dom";
import { Check, ChevronRight, HeartPulse, RefreshCw, ShieldCheck } from "lucide-react";

// The page header: where the doctor is, what the page does, the two steps (case -> report) and the page actions.
function Step({ n, label, state }) {
  const done = state === "done";
  const active = state === "active";
  return (
    <div className="flex items-center gap-2" aria-current={active ? "step" : undefined}>
      <span
        className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${
          done ? "bg-emerald-500 text-white" : active ? "bg-blue-600 text-white ring-4 ring-blue-100" : "bg-slate-200 text-slate-500"
        }`}
      >
        {done ? <Check size={13} aria-hidden="true" /> : n}
      </span>
      <span className={`text-xs font-semibold ${active ? "text-slate-900" : done ? "text-emerald-700" : "text-slate-400"}`}>{label}</span>
    </div>
  );
}

export function ClinicalHeader({ onRefresh, loadingPatients, patientId, stage = "case" }) {
  const medSafetyTo = patientId ? `/doctor/medication-safety?patient=${encodeURIComponent(patientId)}` : "/doctor/medication-safety";
  const steps = [
    { n: 1, label: "Case details", state: stage === "case" ? "active" : "done" },
    { n: 2, label: "Diagnosis report", state: stage === "report" ? "active" : stage === "running" ? "active" : "todo" },
  ];

  return (
    <header className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 py-5">
        <div className="flex items-start gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/30">
            <HeartPulse size={22} aria-hidden="true" />
          </span>
          <div>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[11px] font-medium text-slate-400">
              <Link to="/dashboard/doctor" className="hover:text-slate-600">
                Doctor
              </Link>
              <ChevronRight size={11} aria-hidden="true" />
              <span className="text-slate-500">Clinical support</span>
            </nav>
            <h1 className="mt-0.5 text-xl font-bold tracking-tight text-slate-900">Differential Diagnosis Assistant</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              Enter the presentation and any lab reports. You get ranked diagnoses with probabilities, red flags, tests and a management plan.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={medSafetyTo}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
          >
            <ShieldCheck size={16} className="text-emerald-600" aria-hidden="true" />
            Medication safety &amp; Rx
          </Link>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loadingPatients}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw size={15} className={loadingPatients ? "animate-spin" : ""} aria-hidden="true" />
            {loadingPatients ? "Loading…" : "Refresh patients"}
          </button>
        </div>
      </div>
      <ol className="flex items-center gap-3 border-t border-slate-100 px-6 py-3" aria-label="Progress">
        {steps.map((s, i) => (
          <li key={s.n} className="flex items-center gap-3">
            <Step {...s} />
            {i < steps.length - 1 ? <span className="h-px w-10 bg-slate-200" aria-hidden="true" /> : null}
          </li>
        ))}
      </ol>
    </header>
  );
}
