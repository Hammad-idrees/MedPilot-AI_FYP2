// The result and confirmation cards shown above the mic button.
import { useState } from "react";
import { saveRiskAssessment, saveVitals } from "../tools/registry";
import { VITAL_FIELDS } from "../tools/vitals";
import { InterviewSummary } from "../../interview/components/InterviewSummary";
import { PriorityList } from "./PriorityList";

const SEVERITY = {
  critical: "border-red-300 bg-red-50 text-red-900",
  warning: "border-amber-300 bg-amber-50 text-amber-900",
  info: "border-slate-200 bg-slate-50 text-slate-700",
};

function Medication({ view }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="text-slate-600">{view.prescription.map((d) => [d.drugName, d.dose, d.frequency].filter(Boolean).join(" ")).join(", ")}</p>
      {view.flags.map((f) => (
        <p key={f.id} className={`rounded-lg border px-3 py-2 ${SEVERITY[f.severity] || SEVERITY.info}`}>
          <strong className="capitalize">{f.severity}:</strong> {f.message}
        </p>
      ))}
      {!view.fullyChecked && (
        <p className={`rounded-lg border px-3 py-2 ${SEVERITY.warning}`}>
          Not everything could be checked. Open Medication safety and verify before prescribing.
        </p>
      )}
      {view.summary.safe && (
        <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-emerald-900">No problem was found by the rules.</p>
      )}
    </div>
  );
}

function Diagnosis({ view }) {
  const { differentials, report, symptoms } = view;
  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-slate-500">Symptoms heard: {symptoms.join(", ")}</p>
      {(report.urgentFlags || []).map((flag) => (
        <p key={flag} className={`rounded-lg border px-3 py-2 ${SEVERITY.critical}`}>
          {flag}
        </p>
      ))}
      {differentials.map((d) => (
        <p key={d.diagnosis} className="flex justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
          <span className="font-semibold text-slate-800">{d.diagnosis}</span>
          {Number.isFinite(d.probability) && <span className="text-slate-600">{Math.round(d.probability * 100)}%</span>}
        </p>
      ))}
      {!differentials.length && <p className="text-slate-600">{report.explanation || report.statisticalModel?.message || report.statisticalModel?.reason}</p>}
      <p className="text-xs text-slate-500">{report.disclaimer}</p>
    </div>
  );
}

// Vital signs and risk assessments are saved only from here, on the doctor's click.
function Confirm({ view, token, onView, agent }) {
  const [values, setValues] = useState(view.values || {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const isVitals = view.kind === "vitals";

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = isVitals ? await saveVitals(token, view.patient, values) : await saveRiskAssessment(token, view.patient);
      // if the doctor moved on while it was saving, do not bring the old patient's card back
      onView((current) => (current === view ? done.view : current));
      agent.notify(done.summary);
    } catch (err) {
      setError(err?.message || "Could not save");
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 text-sm">
      {isVitals ? (
        <div className="grid grid-cols-2 gap-2">
          {VITAL_FIELDS.filter((f) => f.key in view.values).map((f) => (
            <label key={f.key} className="text-xs text-slate-600">
              {f.label}
              <input
                type="number"
                step="any"
                value={values[f.key] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-900"
              />
            </label>
          ))}
        </div>
      ) : (
        <p className="text-slate-600">The risk models run on this patient's record and the result is added to their history.</p>
      )}
      {error && <p className={`rounded-lg border px-3 py-2 ${SEVERITY.critical}`}>{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          disabled={busy}
          onClick={save}
        >
          {busy ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          disabled={busy}
          onClick={() => onView(null)}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function Risk({ view }) {
  return (
    <div className="space-y-2 text-sm">
      {view.conditions.map((c) => (
        <p key={c.key} className="flex justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
          <span className="font-semibold text-slate-800">{c.label}</span>
          <span className="capitalize text-slate-600">
            {c.category || "not available"}
            {Number.isFinite(c.probability) ? ` · ${Math.round(c.probability * 100)}%` : ""}
          </span>
        </p>
      ))}
      <p className="text-xs text-slate-500">Open Predictive Analytics for the factors behind each result.</p>
    </div>
  );
}

const SOURCE = { vitals: "Vitals", labs: "Labs", alerts: "Alert", "follow-ups": "Follow-up", priority: "Priority", system: "Note" };

// A read-only summary of the stored record, most serious first. Nothing here can be saved.
function Briefing({ view }) {
  const { items, counts, lastVisit } = view.briefing;
  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-slate-500">
        {counts.critical} critical, {counts.warning} to watch · Last visit: {lastVisit || "not recorded"}
      </p>
      {items.length === 0 && <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-emerald-900">Nothing needs attention in the stored record.</p>}
      {items.map((item, i) => (
        <p key={`${item.source}-${i}`} className={`rounded-lg border px-3 py-2 ${SEVERITY[item.level] || SEVERITY.info}`}>
          <strong>{SOURCE[item.source] || "Note"}:</strong> {item.text}
        </p>
      ))}
      <p className="text-xs text-slate-500">From the stored record, ranked by rules. It is not a diagnosis. Anything not shown is not recorded.</p>
    </div>
  );
}

// Progress of the guided interview: each question that applies, what was heard, and which is asked next.
function Interview({ view }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-slate-500">
        {view.complaint} · {view.answered} of {view.total} answered. Say a correction at any time.
      </p>
      <ul className="space-y-1">
        {view.rows.map((row) => (
          <li key={row.id} className={`rounded-lg border px-3 py-2 ${row.id === view.nextId ? "border-blue-300 bg-blue-50" : "border-slate-200"}`}>
            <p className="text-slate-700">{row.text}</p>
            <p className={row.answer ? "font-semibold text-slate-900" : "text-xs text-slate-400"}>{row.answer || (row.skipped ? "Skipped" : row.id === view.nextId ? "Asking now" : "Not asked yet")}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function VoiceView({ view, token, onView, onOpenPatient, onUseInterview, agent }) {
  switch (view.kind) {
    case "priority":
      return <PriorityList patients={view.patients} onOpen={onOpenPatient} />;
    case "interview":
      return <Interview view={view} />;
    case "interview-summary":
      return <InterviewSummary summary={view.summary} onUse={() => onUseInterview?.(view.summary)} onRestart={() => onView(null)} />;
    case "briefing":
      return <Briefing view={view} />;
    case "medication":
      return <Medication view={view} />;
    case "diagnosis":
      return <Diagnosis view={view} />;
    case "vitals":
    case "risk-confirm":
      return <Confirm view={view} token={token} onView={onView} agent={agent} />;
    case "risk":
      return <Risk view={view} />;
    case "error":
      return <p className={`rounded-lg border px-3 py-2 text-sm ${SEVERITY.critical}`}>{view.message}</p>;
    default:
      return null;
  }
}
