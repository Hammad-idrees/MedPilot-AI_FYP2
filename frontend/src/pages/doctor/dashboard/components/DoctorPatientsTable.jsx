import { Link } from "react-router-dom";

function getInitials(name) {
  return (name || "P")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

function calculateAge(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age >= 0 ? age : null;
}

const BLOOD_COLORS = {
  "A+": "bg-red-50 text-red-700 ring-red-100",
  "A-": "bg-red-50 text-red-700 ring-red-100",
  "B+": "bg-blue-50 text-blue-700 ring-blue-100",
  "B-": "bg-blue-50 text-blue-600 ring-blue-100",
  "AB+": "bg-purple-50 text-purple-700 ring-purple-100",
  "AB-": "bg-purple-50 text-purple-600 ring-purple-100",
  "O+": "bg-emerald-50 text-emerald-700 ring-emerald-100",
  "O-": "bg-emerald-50 text-emerald-700 ring-emerald-100",
};

function BloodBadge({ value }) {
  const cls = BLOOD_COLORS[value] || "bg-slate-50 text-slate-600 ring-slate-100";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${cls}`}>
      {value || "—"}
    </span>
  );
}

function ActionLink({ to, label, color }) {
  const cls = {
    blue: "border-blue-100 bg-blue-50 text-blue-700 hover:bg-blue-100",
    indigo: "border-indigo-100 bg-indigo-50 text-indigo-700 hover:bg-indigo-100",
    emerald: "border-emerald-100 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
  }[color] || "border-slate-100 bg-slate-50 text-slate-600 hover:bg-slate-100";

  return (
    <Link
      to={to}
      className={`inline-flex min-h-[2rem] items-center rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition sm:py-1 ${cls}`}
    >
      {label}
    </Link>
  );
}

function PatientRow({ patient }) {
  const age = calculateAge(patient.dateOfBirth);
  const hasAllergies = Boolean((patient.allergies || "").trim());
  const hasChronic = Boolean((patient.chronicDiseases || "").trim());

  return (
    <tr className="group border-b border-slate-100 transition-colors hover:bg-blue-50/30">
      {/* Avatar + Name */}
      <td className="py-3 pl-4 pr-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-cyan-100 to-blue-100 text-xs font-bold text-blue-700">
            {getInitials(patient.fullName)}
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900">{patient.fullName}</div>
            <div className="text-[10px] text-slate-500">ID #{patient.id}</div>
          </div>
        </div>
      </td>

      {/* Age / Gender */}
      <td className="px-3 py-3 text-xs text-slate-600">
        <span className="font-medium text-slate-800">{age != null ? `${age} yrs` : "—"}</span>
        <span className="ml-1.5 text-slate-500">{patient.gender || "—"}</span>
      </td>

      {/* Blood group */}
      <td className="px-3 py-3">
        <BloodBadge value={patient.bloodGroup} />
      </td>

      {/* Flags */}
      <td className="px-3 py-3">
        <div className="flex flex-wrap gap-1.5">
          {hasAllergies && (
            <span
              className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-100"
              title={patient.allergies}
            >
              ⚠ Allergies
            </span>
          )}
          {hasChronic && (
            <span
              className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-100"
              title={patient.chronicDiseases}
            >
              ♥ Chronic
            </span>
          )}
          {!hasAllergies && !hasChronic && (
            <span className="text-[10px] text-slate-500">None flagged</span>
          )}
        </div>
      </td>

      {/* Quick actions */}
      <td className="py-3 pl-3 pr-4">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-1.5">
          <ActionLink to="/doctor/patients/assigned" label="View" color="blue" />
          <ActionLink to="/doctor/clinical-support" label="Diagnose" color="indigo" />
          <ActionLink to="/doctor/medication-safety" label="Med Check" color="emerald" />
        </div>
      </td>
    </tr>
  );
}

function SkeletonRow() {
  return (
    <tr className="border-b border-slate-100">
      {[240, 100, 60, 120, 200].map((w, i) => (
        <td key={i} className="px-3 py-3">
          <div
            className="animate-pulse rounded bg-slate-100"
            style={{ height: 14, width: w }}
          />
        </td>
      ))}
    </tr>
  );
}

export function DoctorPatientsTable({ patients = [], isLoading }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-2 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">Patients at a glance</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            All assigned patients with quick-launch actions
          </p>
        </div>
        <span className="w-fit shrink-0 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 ring-1 ring-blue-100">
          {patients.length} total
        </span>
      </div>

      <div className="-mx-px overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[640px] text-left">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/60">
              {["Patient", "Age / Sex", "Blood", "Flags", "Actions"].map((h) => (
                <th
                  key={h}
                  className="px-3 py-2.5 text-[10px] font-bold uppercase tracking-widest text-slate-500 first:pl-4 last:pr-4"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              [0, 1, 2].map((i) => <SkeletonRow key={i} />)
            ) : patients.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                  No assigned patients yet.
                </td>
              </tr>
            ) : (
              patients.map((p) => <PatientRow key={p.id} patient={p} />)
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
