import { useState } from "react";
import { useAuth } from "../../../../features/auth/context/AuthContext";
import { createLabReport } from "../../../../features/clinicalData/services/clinicalDataService";
import { ErrorLine, GhostButton, PrimaryButton, fieldCls } from "./clinicalDataUi";
import { todayLocalIso } from "../../../../utils/dates";

const blankRow = () => ({ key: crypto.randomUUID(), testCode: "", value: "", unit: "", testName: "" });
const today = todayLocalIso;

export function LabEntryForm({ patientId, tests, onSaved, onCancel }) {
  const { token } = useAuth();
  const [reportDate, setReportDate] = useState(today());
  const [labName, setLabName] = useState("");
  const [rows, setRows] = useState([blankRow()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const known = new Map(tests.map((t) => [t.testCode, t]));
  const isKnown = (code) => known.has(code.trim().toUpperCase());

  const update = (key, patch) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const submit = async (e) => {
    e.preventDefault();
    const filled = rows.filter((r) => r.testCode.trim() && r.value !== "");
    if (filled.length === 0) {
      setError("Add at least one test with a value");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createLabReport(token, {
        patientId,
        reportDate,
        labName: labName.trim() || undefined,
        results: filled.map((r) => ({
          testCode: r.testCode.trim(),
          value: Number(r.value),
          ...(isKnown(r.testCode) ? {} : { unit: r.unit.trim(), testName: r.testName.trim() || undefined }),
        })),
      });
      onSaved();
    } catch (err) {
      setError(err.data?.errors?.[0]?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/40 p-4">
      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
          Report date
          <input type="date" max={today()} className={`${fieldCls} mt-1`} value={reportDate} onChange={(e) => setReportDate(e.target.value)} required />
        </label>
        <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
          Laboratory (optional)
          <input className={`${fieldCls} mt-1`} value={labName} onChange={(e) => setLabName(e.target.value)} />
        </label>
      </div>

      <datalist id="lab-test-codes">
        {tests.map((t) => (
          <option key={t.testCode} value={t.testCode}>
            {t.testName} ({t.unit || "no unit"})
          </option>
        ))}
      </datalist>

      <div className="space-y-2">
        {rows.map((row) => {
          const match = known.get(row.testCode.trim().toUpperCase());
          return (
            <div key={row.key} className="grid grid-cols-12 items-center gap-2">
              <input
                list="lab-test-codes"
                className={`${fieldCls} col-span-4`}
                placeholder="Test code (e.g. HB)"
                value={row.testCode}
                onChange={(e) => update(row.key, { testCode: e.target.value })}
              />
              <input
                type="number"
                step="any"
                className={`${fieldCls} col-span-3`}
                placeholder="Value"
                value={row.value}
                onChange={(e) => update(row.key, { value: e.target.value })}
              />
              {match ? (
                <p className="col-span-4 truncate text-xs text-slate-500">
                  {match.testName} · {match.unit || "no unit"}
                </p>
              ) : (
                <input
                  className={`${fieldCls} col-span-4`}
                  placeholder={row.testCode ? "Unit (custom test)" : "Unit"}
                  value={row.unit}
                  onChange={(e) => update(row.key, { unit: e.target.value })}
                />
              )}
              <button
                type="button"
                aria-label="Remove row"
                className="col-span-1 text-slate-500 hover:text-red-600 disabled:opacity-30"
                disabled={rows.length === 1}
                onClick={() => setRows((rs) => rs.filter((r) => r.key !== row.key))}
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-slate-500">
        Abnormal and critical flags are calculated automatically from the patient's age and sex. Tests that are not in the
        reference table are saved with no flag.
      </p>
      <ErrorLine message={error} />
      <div className="flex gap-2">
        <GhostButton onClick={() => setRows((rs) => [...rs, blankRow()])}>+ Add test</GhostButton>
        <PrimaryButton type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save lab report"}
        </PrimaryButton>
        <GhostButton onClick={onCancel}>Cancel</GhostButton>
      </div>
    </form>
  );
}
