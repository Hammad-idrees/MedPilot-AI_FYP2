import { useState } from "react";
import { Button } from "../../../components/ui/Button";
import { FollowUpForm } from "./FollowUpForm";

const SEVERITY_STYLES = {
  CRITICAL: { chip: "bg-rose-700 text-white", edge: "border-l-rose-600", label: "Critical" },
  WARNING: { chip: "bg-amber-700 text-white", edge: "border-l-amber-500", label: "Warning" },
  INFO: { chip: "bg-slate-500 text-white", edge: "border-l-slate-400", label: "Info" },
};

const TYPE_LABELS = {
  CRITICAL_LAB: "Critical lab result",
  DRUG_CONFLICT: "Drug safety",
  HIGH_RISK: "High risk",
  FOLLOW_UP_DUE: "Follow-up overdue",
};

const fmt = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function AlertCard({ alert, busy, onAcknowledge, onResolve, onCreateFollowUp }) {
  const [showForm, setShowForm] = useState(false);
  const style = SEVERITY_STYLES[alert.severity] || SEVERITY_STYLES.INFO;
  const unread = !alert.acknowledgedAt;
  const patientName = alert.patient?.fullName ?? `patient ${alert.patientId}`;

  return (
    <article
      className={`rounded-xl border border-slate-200 border-l-4 ${style.edge} p-4 shadow-sm ${unread ? "bg-white" : "bg-slate-50"}`}
      aria-label={`${style.label} alert for ${alert.patient?.fullName ?? "patient"}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${style.chip}`}>{style.label}</span>
        <span className="text-xs font-semibold text-slate-500">{TYPE_LABELS[alert.type] ?? alert.type}</span>
        {unread ? <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">New</span> : null}
        {alert.occurrences > 1 ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Seen {alert.occurrences} times</span>
        ) : null}
        <span className="ml-auto text-xs text-slate-500">{fmt(alert.lastRaisedAt)}</span>
      </div>

      <p className="mt-2 text-sm font-medium text-slate-900">{alert.message}</p>
      <p className="mt-0.5 text-xs text-slate-500">Patient: {alert.patient?.fullName ?? `#${alert.patientId}`}</p>

      <div className="mt-3 flex flex-wrap gap-2">
        {unread ? (
          <Button variant="secondary" disabled={busy} aria-label={`Acknowledge alert for ${patientName}`} onClick={() => onAcknowledge(alert.id)}>
            Acknowledge
          </Button>
        ) : null}
        <Button variant="secondary" disabled={busy} aria-label={`Create follow-up for ${patientName}`} onClick={() => setShowForm((v) => !v)}>
          Create follow-up
        </Button>
        <Button variant="secondary" disabled={busy} aria-label={`Resolve alert for ${patientName}`} onClick={() => onResolve(alert.id)}>
          Resolve
        </Button>
      </div>

      {showForm ? (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <FollowUpForm
            fixedPatient={{ id: alert.patientId, fullName: alert.patient?.fullName }}
            source={{ sourceType: "alert", sourceId: alert.id }}
            busy={busy}
            onSubmit={async (payload) => {
              const created = await onCreateFollowUp(payload);
              if (created) setShowForm(false);
            }}
            onCancel={() => setShowForm(false)}
          />
        </div>
      ) : null}
    </article>
  );
}
