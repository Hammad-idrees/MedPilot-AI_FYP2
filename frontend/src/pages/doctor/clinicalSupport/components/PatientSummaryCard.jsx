import { AlertTriangle } from "lucide-react";

function Fact({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-semibold text-slate-800">{value || "—"}</dd>
    </div>
  );
}

// The selected patient at a glance. Allergies stand out because they change what can be prescribed.
export function PatientSummaryCard({ patient, age }) {
  if (!patient) return null;
  const allergies = (patient.allergies || "").trim();
  const chronic = (patient.chronicDiseases || "").trim();
  const initials = (patient.fullName || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
  const sex = patient.gender ? patient.gender.charAt(0) + patient.gender.slice(1).toLowerCase() : null;

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-3 bg-linear-to-r from-blue-50 to-white px-4 py-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-blue-600 to-indigo-600 text-sm font-bold text-white shadow-sm">
          {initials}
        </span>
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-slate-900">{patient.fullName}</p>
          <p className="text-xs text-slate-500">Patient #{patient.id}</p>
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-4 px-4 py-3">
        <Fact label="Age" value={age ? `${age} years` : null} />
        <Fact label="Sex" value={sex} />
        <Fact label="Blood group" value={patient.bloodGroup} />
        <div className="col-span-3">
          <Fact label="Chronic conditions" value={chronic || "None recorded"} />
        </div>
      </dl>
      {allergies ? (
        <div className="flex items-start gap-2 border-t border-rose-100 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose-600" aria-hidden="true" />
          <span>
            <span className="font-semibold">Allergies:</span> {allergies}
          </span>
        </div>
      ) : (
        <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">No allergies recorded</p>
      )}
    </div>
  );
}
