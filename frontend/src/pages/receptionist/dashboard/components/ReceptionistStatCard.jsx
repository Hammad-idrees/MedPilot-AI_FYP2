function IconPatients() {
  return (
    <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="9" cy="7" r="4" stroke="currentColor" strokeWidth="2" />
      <path
        d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconDoctors() {
  return (
    <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 3v6a6 6 0 0 0 12 0V3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9 3v1a3 3 0 0 0 6 0V3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="18" cy="13" r="2.5" stroke="currentColor" strokeWidth="2" />
      <circle cx="6" cy="13" r="2.5" stroke="currentColor" strokeWidth="2" />
      <path
        d="M12 9v4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ReceptionistStatCard({ label, value, variant = "patients" }) {
  const isPatients = variant === "patients";
  const icon = isPatients ? <IconPatients /> : <IconDoctors />;

  return (
    <div
      className={[
        "group relative overflow-hidden rounded-2xl border p-6 shadow-sm transition",
        "hover:-translate-y-0.5 hover:shadow-md",
        isPatients
          ? "border-blue-100 bg-white bg-linear-to-br from-white via-blue-50/40 to-sky-50/50"
          : "border-indigo-100 bg-white bg-linear-to-br from-white via-indigo-50/35 to-blue-50/50",
      ].join(" ")}
    >
      <div
        className={[
          "pointer-events-none absolute -right-8 -top-8 h-36 w-36 rounded-full opacity-40 blur-2xl transition-opacity group-hover:opacity-60",
          isPatients ? "bg-sky-300/50" : "bg-indigo-300/50",
        ].join(" ")}
        aria-hidden="true"
      />
      <div className="relative flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            {label}
          </p>
          <p className="mt-3 text-4xl font-bold tracking-tight text-slate-900 tabular-nums md:text-[2.5rem]">
            {value ?? "—"}
          </p>
          <p className="mt-2 text-xs text-slate-500">
            {isPatients
              ? "Registered in MedPilot AI"
              : "Available for assignment"}
          </p>
        </div>
        <div
          className={[
            "flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-white shadow-md ring-2 ring-white/50",
            isPatients
              ? "bg-linear-to-br from-[#2563EB] to-[#0EA5E9]"
              : "bg-linear-to-br from-[#1E40AF] to-[#2563EB]",
          ].join(" ")}
        >
          {icon}
        </div>
      </div>
      <div
        className={[
          "pointer-events-none absolute bottom-0 left-0 right-0 h-1 rounded-b-2xl opacity-90",
          isPatients
            ? "bg-linear-to-r from-sky-400 to-blue-600"
            : "bg-linear-to-r from-indigo-500 to-blue-600",
        ].join(" ")}
        aria-hidden="true"
      />
    </div>
  );
}
