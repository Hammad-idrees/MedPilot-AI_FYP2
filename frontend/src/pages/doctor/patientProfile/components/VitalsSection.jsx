import { useState } from "react";
import { useAuth } from "../../../../features/auth/context/AuthContext";
import { createVitals } from "../../../../features/clinicalData/services/clinicalDataService";
import { ErrorLine, GhostButton, PrimaryButton, Section, fieldCls } from "./clinicalDataUi";
import { fmtDateTime } from "./clinicalDataFormat";

const FIELDS = [
  { key: "systolicBp", label: "Systolic BP", unit: "mmHg" },
  { key: "diastolicBp", label: "Diastolic BP", unit: "mmHg" },
  { key: "heartRate", label: "Heart rate", unit: "bpm" },
  { key: "respiratoryRate", label: "Resp. rate", unit: "/min" },
  { key: "temperatureC", label: "Temperature", unit: "°C" },
  { key: "spo2", label: "SpO₂", unit: "%" },
  { key: "glucoseMgDl", label: "Glucose", unit: "mg/dL" },
  { key: "weightKg", label: "Weight", unit: "kg" },
];

const EMPTY = Object.fromEntries(FIELDS.map((f) => [f.key, ""]));

const show = (value, unit) => (value == null ? "—" : `${value}${unit ? ` ${unit}` : ""}`);

function VitalsForm({ patientId, onSaved, onCancel }) {
  const { token } = useAuth();
  const [values, setValues] = useState(EMPTY);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    const measured = FIELDS.filter((f) => values[f.key] !== "");
    if (measured.length === 0) {
      setError("Enter at least one measurement");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const body = Object.fromEntries(measured.map((f) => [f.key, Number(values[f.key])]));
      await createVitals(token, { patientId, ...body, notes: notes.trim() || undefined });
      onSaved();
    } catch (err) {
      setError(err.data?.errors?.[0]?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/40 p-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {FIELDS.map((f) => (
          <label key={f.key} className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            {f.label} <span className="font-medium normal-case text-slate-500">({f.unit})</span>
            <input
              type="number"
              step="any"
              className={`${fieldCls} mt-1`}
              value={values[f.key]}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            />
          </label>
        ))}
      </div>
      <input
        className={fieldCls}
        placeholder="Notes (optional)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
      <ErrorLine message={error} />
      <div className="flex gap-2">
        <PrimaryButton type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save vitals"}
        </PrimaryButton>
        <GhostButton onClick={onCancel}>Cancel</GhostButton>
      </div>
    </form>
  );
}

export function VitalsSection({ patientId, vitals, onChanged }) {
  const [adding, setAdding] = useState(false);

  return (
    <Section
      title={`Vitals (${vitals.length})`}
      action={!adding && <GhostButton onClick={() => setAdding(true)}>+ Record vitals</GhostButton>}
    >
      {adding && (
        <VitalsForm
          patientId={patientId}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            onChanged();
          }}
        />
      )}
      {vitals.length === 0 ? (
        <p className="py-4 text-center text-xs text-slate-500">No vitals recorded yet</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-2 pr-3">Recorded</th>
                <th className="pr-3">BP</th>
                <th className="pr-3">HR</th>
                <th className="pr-3">Temp</th>
                <th className="pr-3">SpO₂</th>
                <th className="pr-3">RR</th>
                <th className="pr-3">Glucose</th>
                <th>Weight</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {vitals.map((v) => (
                <tr key={v.id}>
                  <td className="py-2 pr-3 font-semibold">{fmtDateTime(v.recordedAt)}</td>
                  <td className="pr-3">
                    {v.systolicBp != null || v.diastolicBp != null
                      ? `${v.systolicBp ?? "?"}/${v.diastolicBp ?? "?"}`
                      : "—"}
                  </td>
                  <td className="pr-3">{show(v.heartRate)}</td>
                  <td className="pr-3">{show(v.temperatureC, "°C")}</td>
                  <td className="pr-3">{show(v.spo2, "%")}</td>
                  <td className="pr-3">{show(v.respiratoryRate)}</td>
                  <td className="pr-3">{show(v.glucoseMgDl)}</td>
                  <td>{show(v.weightKg, "kg")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
