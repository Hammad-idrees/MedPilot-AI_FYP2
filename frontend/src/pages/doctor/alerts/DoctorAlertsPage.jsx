import { useState } from "react";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useMyAssignedPatients } from "../../../features/patients/hooks/useMyAssignedPatients";
import { useAlertsAndFollowUps } from "../../../features/alerts/hooks/useAlertsAndFollowUps";
import { AlertCard } from "../../../features/alerts/components/AlertCard";
import { FollowUpForm } from "../../../features/alerts/components/FollowUpForm";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";

const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

function FollowUpRow({ followUp, busy, onComplete, onCancel }) {
  return (
    <li className="flex flex-wrap items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-slate-900">{followUp.task}</div>
        <div className="mt-0.5 text-xs text-slate-500">
          {followUp.patient?.fullName ?? `Patient #${followUp.patientId}`} · due {fmtDate(followUp.dueDate)}
          {followUp.overdue ? <span className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">Overdue</span> : null}
        </div>
      </div>
      <div className="flex gap-2">
        <Button disabled={busy} onClick={() => onComplete(followUp.id)}>
          Done
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => onCancel(followUp.id)}>
          Cancel
        </Button>
      </div>
    </li>
  );
}

const TABS = [
  { id: "alerts", label: "Alerts" },
  { id: "followUps", label: "Follow-ups" },
];

export function DoctorAlertsPage() {
  const { user, logout } = useAuth();
  const { patients } = useMyAssignedPatients();
  const data = useAlertsAndFollowUps();
  const [tab, setTab] = useState("alerts");
  const [showNew, setShowNew] = useState(false);

  const unread = data.alerts.filter((a) => !a.acknowledgedAt).length;
  const overdue = data.followUps.filter((f) => f.overdue).length;
  const counts = { alerts: unread, followUps: overdue };
  const error = data.actionError || data.error;

  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />
      <main className="mx-auto w-full max-w-4xl space-y-5 px-4 py-7 md:px-8">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Alerts and follow-ups</h1>
          <p className="mt-1 text-sm text-slate-500">
            Critical lab values, drug-safety overrides, high-risk assessments and overdue follow-ups for your patients.
          </p>
        </div>

        {error ? (
          <Alert tone="error" title="Something went wrong">
            {error.message || "Request failed"}
          </Alert>
        ) : null}

        <div role="tablist" className="flex gap-2 border-b border-slate-200">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              role="tab"
              id={`tab-${id}`}
              type="button"
              aria-selected={tab === id}
              aria-controls={tab === id ? `panel-${id}` : undefined}
              onClick={() => setTab(id)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold transition ${
                tab === id ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              {label}
              {counts[id] > 0 ? (
                <span className="ml-2 rounded-full bg-rose-700 px-1.5 py-0.5 text-[11px] font-bold text-white">{counts[id]}</span>
              ) : null}
            </button>
          ))}
        </div>

        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="space-y-6">
        {!data.loaded ? <p className="text-sm text-slate-500">Loading...</p> : null}

        {data.truncated && tab === "alerts" ? (
          <Alert tone="warning" title="Showing the first 100 alerts">
            Unread and most severe come first. Resolve or acknowledge some to see the rest.
          </Alert>
        ) : null}

        {data.loaded && tab === "alerts" ? (
          data.alerts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
              Nothing needs your attention.
            </div>
          ) : (
            <div className="space-y-3">
              {data.alerts.map((alert) => (
                <AlertCard
                  key={alert.id}
                  alert={alert}
                  busy={data.busy}
                  onAcknowledge={data.acknowledge}
                  onResolve={data.resolve}
                  onCreateFollowUp={data.createFollowUp}
                />
              ))}
            </div>
          )
        ) : null}

        {data.loaded && tab === "followUps" ? (
          <div className="space-y-4">
            {showNew ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <FollowUpForm
                  patients={patients}
                  busy={data.busy}
                  onSubmit={async (payload) => {
                    if (await data.createFollowUp(payload)) setShowNew(false);
                  }}
                  onCancel={() => setShowNew(false)}
                />
              </div>
            ) : (
              <Button onClick={() => setShowNew(true)}>New follow-up</Button>
            )}

            {data.followUps.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                No open follow-ups.
              </div>
            ) : (
              <ul className="space-y-3">
                {data.followUps.map((f) => (
                  <FollowUpRow key={f.id} followUp={f} busy={data.busy} onComplete={data.completeFollowUp} onCancel={data.cancelFollowUp} />
                ))}
              </ul>
            )}
          </div>
        ) : null}
        </div>
      </main>
    </div>
  );
}
