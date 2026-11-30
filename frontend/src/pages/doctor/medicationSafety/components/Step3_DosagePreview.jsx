import { useEffect } from "react";
import { SEVERITY_META } from "./constants";

const HEPATIC_OPTIONS = ["Normal", "Mild impairment", "Moderate impairment", "Severe impairment"];
const RECHECK_DELAY_MS = 500;

function calcAge(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 ? age : null;
}

function StatusPill({ status }) {
  const styles = {
    ok: ["bg-emerald-100 text-emerald-700", "Within range"],
    high: ["bg-red-100 text-red-700", "Above max"],
    low: ["bg-amber-100 text-amber-700", "Below min"],
    "adult-only": ["bg-slate-100 text-slate-600", "Adult range only"],
    "high-per-kg": ["bg-red-100 text-red-700", "Above per-kg max"],
  };
  const [cls, label] = styles[status] || ["bg-slate-100 text-slate-500", "No reference"];
  return <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${cls}`}>{label}</span>;
}

function DrugFlags({ flags }) {
  if (flags.length === 0) return null;
  return (
    <div className="space-y-1.5 border-t border-slate-100 px-4 py-3">
      {flags.map((f) => {
        const meta = SEVERITY_META[f.severity] || SEVERITY_META.info;
        return (
          <p key={f.id} className={`rounded-lg border px-3 py-1.5 text-xs ${meta.card}`}>
            <span className={`mr-2 rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase ${meta.pill}`}>{meta.label}</span>
            {f.message}
          </p>
        );
      })}
    </div>
  );
}

function DrugDosageRow({ item, row, flags, adjustments, onAdjust }) {
  const currentAdj = adjustments[item.id] ?? item.dose;
  const status = row?.status || "unknown";
  // A dose that is inside the adult range can still be too high per kg: show that, not "within range".
  const pillStatus = row?.perKg?.status === "high" && status !== "high" ? "high-per-kg" : status;
  // No suggested dose for a patient under 18 (it would be an adult dose) or for a drug dosed by weight (an adult-range
  // suggestion could push the dose over the per-kg maximum, or be given when the weight is missing).
  const suggestion =
    row && !row.ageNote && !("perKg" in row) && (status === "high" || status === "low")
      ? `${status === "high" ? row.recommended.max : row.recommended.min} ${row.unit}`
      : null;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-3">
        <div>
          <p className="text-sm font-extrabold text-slate-900">{item.drugName}</p>
          <p className="text-xs text-slate-500">
            {item.route} · {item.frequency} · {item.duration}
          </p>
        </div>
        <StatusPill status={pillStatus} />
      </div>
      <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Proposed Dose</p>
          <p className="mt-1 text-xl font-extrabold text-slate-900">{item.dose}</p>
        </div>

        <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">{row?.ageNote ? "Adult Range (reference)" : "Recommended Range"}</p>
          {row ? (
            <>
              <p className="mt-1 text-xl font-extrabold text-emerald-700">
                {row.recommended.min}–{row.recommended.max} {row.unit}
              </p>
              <p className="mt-0.5 text-[11px] text-emerald-600">
                {row.renalAdjusted ? "Adjusted for renal function. " : ""}
                {row.note}
              </p>
              {row.ageNote && (
                <p data-testid="age-note" className="mt-1 text-[11px] font-semibold text-amber-700">
                  {row.ageNote}
                </p>
              )}
              {row.perKg && (
                <p
                  data-testid="per-kg"
                  className={`mt-1 text-[11px] font-semibold ${row.perKg.status === "high" ? "text-red-700" : row.perKg.status === "low" ? "text-amber-700" : "text-emerald-800"}`}
                >
                  About {row.perKg.mgPerKgDaily} mg/kg a day for {row.perKg.weightKg} kg (usual adult range {row.perKg.min}–{row.perKg.max} mg/kg a day).
                  {row.perKg.weightAsOf ? ` Weight recorded ${row.perKg.weightAsOf}.` : ""}
                </p>
              )}
            </>
          ) : (
            <p className="mt-1 text-sm text-slate-500">No reference data available</p>
          )}
        </div>

        <div className="rounded-xl border border-blue-100 bg-blue-50/50 px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-blue-600">Adjusted Dose</p>
          <input
            type="text"
            value={currentAdj}
            onChange={(e) => onAdjust(item.id, e.target.value)}
            className="mt-1 w-full rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-sm font-bold text-slate-900 outline-none focus:border-blue-400"
          />
          {suggestion && (
            <button
              type="button"
              onClick={() => onAdjust(item.id, suggestion)}
              className="mt-1.5 text-[11px] font-semibold text-blue-600 hover:underline"
            >
              Suggested: {suggestion} — Apply
            </button>
          )}
        </div>
      </div>
      <DrugFlags flags={flags} />
    </div>
  );
}

export function Step3_DosagePreview({
  prescription,
  patient,
  adjustments,
  onAdjust,
  overrides,
  safety,
  onRun,
  renalInputs,
  onRenalInputs,
  onBack,
  onNext,
}) {
  // Any change to a dose, the GFR or the hepatic status is re-checked by the server.
  useEffect(() => {
    const timer = setTimeout(onRun, RECHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [onRun]);

  const result = safety.result;
  const age = calcAge(patient?.dateOfBirth);
  const derived = result?.renal?.source === "lab" ? result.renal.crcl : null;

  // A dose change can raise a critical flag that Step 2 never showed.
  const unacknowledged = (result?.flags || []).filter((f) => f.severity === "critical" && !overrides[f.id]);
  const blocked = safety.isLoading || safety.stale || !result || unacknowledged.length > 0;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-4">
        <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
          <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Age</p>
          <div className="mt-1 text-sm font-bold text-slate-800">{age != null ? `${age} yrs` : "—"}</div>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
          <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Weight</p>
          <div className="mt-1 text-sm font-bold text-slate-800">{patient?.weight ? `${patient.weight} kg` : "—"}</div>
        </div>
        <label className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
          <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Creatinine clearance (mL/min)</p>
          <input
            type="number"
            min={0}
            max={250}
            value={renalInputs.gfr}
            onChange={(e) => onRenalInputs({ ...renalInputs, gfr: e.target.value })}
            placeholder={derived != null ? `${derived} (from labs)` : "Enter if known"}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm font-bold text-slate-800 outline-none focus:border-blue-400"
          />
        </label>
        <label className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
          <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Hepatic status</p>
          <select
            value={renalInputs.hepaticStatus}
            onChange={(e) => onRenalInputs({ ...renalInputs, hepaticStatus: e.target.value })}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm font-bold text-slate-800 outline-none focus:border-blue-400"
          >
            {HEPATIC_OPTIONS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </label>
      </div>

      {patient?.gender && patient.gender !== "MALE" && (
        <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm">
          <input
            type="checkbox"
            checked={renalInputs.isPregnant}
            onChange={(e) => onRenalInputs({ ...renalInputs, isPregnant: e.target.checked })}
            className="h-4 w-4 accent-blue-600"
          />
          Patient is pregnant (applies pregnancy contraindications)
        </label>
      )}

      {safety.error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          Dose review failed: {safety.error.message}
        </p>
      )}
      {(safety.isLoading || safety.stale) && <p className="text-xs font-semibold text-slate-500">Updating dose review…</p>}
      {unacknowledged.length > 0 && !safety.isLoading && !safety.stale && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {unacknowledged.length} critical flag{unacknowledged.length > 1 ? "s are" : " is"} not acknowledged. Go back to the
          Safety Check step to acknowledge {unacknowledged.length > 1 ? "them" : "it"} with a clinical reason.
        </p>
      )}

      <div className="space-y-4">
        {prescription.map((item, index) => (
          <DrugDosageRow
            key={item.id}
            item={item}
            row={result?.dosing.find((r) => r.index === index)}
            flags={(result?.doseFlags || []).filter((f) => f.drug === item.drugName)}
            adjustments={adjustments}
            onAdjust={onAdjust}
          />
        ))}
      </div>

      <div className="flex items-center justify-between pt-2">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
        >
          Back
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={blocked}
          className="flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-200 hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
        >
          Generate Prescription
        </button>
      </div>
    </div>
  );
}
