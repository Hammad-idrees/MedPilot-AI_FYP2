function calcAge(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 ? age : null;
}

function Chip({ label, value, accent = "slate" }) {
  const colors = {
    slate:   "border-slate-200 bg-slate-50 text-slate-700",
    red:     "border-red-200 bg-red-50 text-red-700",
    amber:   "border-amber-200 bg-amber-50 text-amber-700",
    blue:    "border-blue-200 bg-blue-50 text-blue-700",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-700",
  };
  return (
    <div className={`rounded-xl border px-3 py-2 ${colors[accent]}`}>
      <div className="text-[9px] font-bold uppercase tracking-widest opacity-60">{label}</div>
      <div className="mt-0.5 text-sm font-bold">{value || "—"}</div>
    </div>
  );
}

export function PatientProfileSnapshot({ patient }) {
  if (!patient) return null;
  const age = calcAge(patient.dateOfBirth);

  const allergyList = patient.allergies
    ? patient.allergies.split(",").map((a) => a.trim()).filter(Boolean)
    : [];

  const conditionList = patient.chronicDiseases
    ? patient.chronicDiseases.split(",").map((c) => c.trim()).filter(Boolean)
    : [];

  return (
    <div className="rounded-2xl border border-blue-100 bg-linear-to-br from-blue-50/60 to-indigo-50/40 p-4 shadow-sm">
      {/* Name row */}
      <div className="mb-3 flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-extrabold text-white shadow">
          {(patient.fullName || "P").split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("")}
        </div>
        <div>
          <p className="text-sm font-extrabold text-slate-900">{patient.fullName}</p>
          <p className="text-[11px] text-slate-500">ID #{patient.id} · {patient.gender || "—"} · {patient.bloodGroup || "—"}</p>
        </div>
      </div>

      {/* Quick chips */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Chip label="Age"       value={age != null ? `${age} yrs` : "—"}   accent="blue" />
        <Chip label="Weight"    value={patient.weight ? `${patient.weight} kg` : "—"} accent="blue" />
        <Chip label="GFR / Kidney"   value={patient.gfr ?? patient.kidneyFunction ?? "Not recorded"} accent={patient.gfr < 30 ? "red" : "slate"} />
        <Chip label="Hepatic"   value={patient.hepaticStatus ?? patient.liverFunction ?? "Not recorded"} accent="slate" />
      </div>

      {/* Allergies */}
      {allergyList.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-red-600">Known Allergies</p>
          <div className="flex flex-wrap gap-1.5">
            {allergyList.map((a) => (
              <span key={a} className="rounded-full border border-red-200 bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                {a}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Chronic conditions */}
      {conditionList.length > 0 && (
        <div className="mt-2.5">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-amber-600">Chronic Conditions</p>
          <div className="flex flex-wrap gap-1.5">
            {conditionList.map((c) => (
              <span key={c} className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                {c}
              </span>
            ))}
          </div>
        </div>
      )}

      {allergyList.length === 0 && conditionList.length === 0 && (
        <p className="mt-2 text-xs text-slate-500">No known allergies or chronic conditions on record.</p>
      )}
    </div>
  );
}
