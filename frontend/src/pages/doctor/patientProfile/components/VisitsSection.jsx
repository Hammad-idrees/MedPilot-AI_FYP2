import { useState } from "react";
import { useAuth } from "../../../../features/auth/context/AuthContext";
import { createVisit } from "../../../../features/clinicalData/services/clinicalDataService";
import { ErrorLine, GhostButton, PrimaryButton, Section, fieldCls } from "./clinicalDataUi";
import { fmtDateTime } from "./clinicalDataFormat";

function VisitForm({ patientId, onSaved, onCancel }) {
  const { token } = useAuth();
  const [summary, setSummary] = useState("");
  const [plan, setPlan] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createVisit(token, { patientId, summary, plan: plan.trim() || undefined });
      onSaved();
    } catch (err) {
      setError(err.data?.errors?.[0]?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/40 p-4">
      <textarea
        className={fieldCls}
        rows={3}
        required
        placeholder="Visit summary — complaint, findings, assessment"
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
      />
      <textarea
        className={fieldCls}
        rows={2}
        placeholder="Plan / follow-up (optional)"
        value={plan}
        onChange={(e) => setPlan(e.target.value)}
      />
      <ErrorLine message={error} />
      <div className="flex gap-2">
        <PrimaryButton type="submit" disabled={saving || !summary.trim()}>
          {saving ? "Saving…" : "Save visit"}
        </PrimaryButton>
        <GhostButton onClick={onCancel}>Cancel</GhostButton>
      </div>
    </form>
  );
}

export function VisitsSection({ patientId, visits, onChanged }) {
  const [adding, setAdding] = useState(false);

  return (
    <Section
      title={`Visit summaries (${visits.length})`}
      action={!adding && <GhostButton onClick={() => setAdding(true)}>+ Add visit</GhostButton>}
    >
      {adding && (
        <VisitForm
          patientId={patientId}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            onChanged();
          }}
        />
      )}
      {visits.length === 0 ? (
        <p className="py-4 text-center text-xs text-slate-500">No visits recorded yet</p>
      ) : (
        <ol className="space-y-3 border-l-2 border-blue-100 pl-4">
          {visits.map((v) => (
            <li key={v.id} className="relative">
              <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-blue-500 ring-4 ring-white" />
              <p className="text-xs font-bold text-slate-800">
                {fmtDateTime(v.visitDate)} <span className="font-medium text-slate-500">· Dr. {v.doctor?.fullName}</span>
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{v.summary}</p>
              {v.plan && (
                <p className="mt-1 whitespace-pre-wrap text-xs text-slate-500">
                  <b className="text-slate-600">Plan:</b> {v.plan}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
